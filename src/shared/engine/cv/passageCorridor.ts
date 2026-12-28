import type { Point2D } from '../../types';
import {
  type GroundPlaneContext,
  type Quad,
  medianOf,
  rgbToLab,
  labDist,
  sampleRgbBilinear,
} from './imageOps';
import type { PassageSpanResult } from './index';
import { detectDoorJambSpan } from './passageDoorway';

type Lab = readonly [number, number, number];

/**
 * Calibrated 3D ground-plane corridor & T-junction passage width detector.
 *
 * Physics invariants used to simultaneously:
 * 1) Boost white-on-white / low-contrast marble & tile wall-floor SNR via longitudinal coherence;
 * 2) Reject longitudinal tile grout lines & floor plank seams (outward non-return test);
 * 3) Strictly reject open single-wall / open-room negatives (3D vertical wall identity:
 *    outward ground projection climbs the vertical wall and matches wallUp(18..55 cm),
 *    whereas an open side stays on the floor matching floorLab!).
 */
export function detectCorridorSpan(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  refQuad: Quad,
  measureSpanCm: (segment: readonly [Point2D, Point2D]) => number | null,
  groundCtx: GroundPlaneContext | null | undefined,
  scene: 'L_CORRIDOR' | 'T_JUNCTION',
): PassageSpanResult | null {
  if (!groundCtx || rgba.length < width * height * 4) {
    return scene === 'T_JUNCTION'
      ? detectDoorJambSpan(rgba, width, height, refQuad, measureSpanCm, groundCtx, 'T_JUNCTION')
      : null;
  }

  const refCoords = refQuad
    .map((p) => groundCtx.pxToCorridorCm(p))
    .filter((p): p is Point2D => p !== null);
  if (refCoords.length < 4) return null;

  const refMinLat = Math.min(...refCoords.map((p) => p[0]));
  const refMaxLat = Math.max(...refCoords.map((p) => p[0]));
  const refMinFwd = Math.min(...refCoords.map((p) => p[1]));
  const refMaxFwd = Math.max(...refCoords.map((p) => p[1]));
  const refMidFwd = (refMinFwd + refMaxFwd) / 2;

  const sampleLab = (lat: number, fwd: number, up = 0): Lab | null => {
    const p = groundCtx.corridor3DToPx(lat, fwd, up);
    if (!p || p[0] < 4 || p[0] >= width - 4 || p[1] < 4 || p[1] >= height - 4) return null;
    const rgb = sampleRgbBilinear(rgba, width, height, p[0], p[1]);
    return rgbToLab(rgb[0], rgb[1], rgb[2]);
  };

  // Longitudinal 3-point average along fwd (±1.5 cm) suppresses terrazzo/concrete speckle & JPEG
  // noise while preserving razor-sharp lateral wall boundaries.
  const sampleLabSmooth = (lat: number, fwd: number, up = 0): Lab | null => {
    const c0 = sampleLab(lat, fwd, up);
    if (!c0) return null;
    const cm = sampleLab(lat, fwd - 1.5, up);
    const cp = sampleLab(lat, fwd + 1.5, up);
    let l = c0[0], a = c0[1], b = c0[2], n = 1;
    if (cm) { l += cm[0]; a += cm[1]; b += cm[2]; n++; }
    if (cp) { l += cp[0]; a += cp[1]; b += cp[2]; n++; }
    return [l / n, a / n, b / n];
  };

  // Step 1: Estimate clean floor Lab distribution immediately flanking/ahead of the reference paper
  const floorLs: number[] = [];
  const floorAs: number[] = [];
  const floorBs: number[] = [];
  const floorSelfDists: number[] = [];

  const pushFloorSample = (lat: number, fwd: number) => {
    // Skip points inside the reference quad expanded by 4 cm
    if (lat >= refMinLat - 4 && lat <= refMaxLat + 4 && fwd >= refMinFwd - 4 && fwd <= refMaxFwd + 4) {
      return;
    }
    const a = sampleLabSmooth(lat, fwd, 0);
    if (!a) return;
    floorLs.push(a[0]);
    floorAs.push(a[1]);
    floorBs.push(a[2]);
    const b = sampleLabSmooth(lat + 4, fwd, 0);
    if (b) floorSelfDists.push(labDist(a, b));
  };

  // Sample left/right flanks of the paper + strip directly in front/behind the paper
  for (let df = -10; df <= 32; df += 6) {
    for (const dLat of [-22, -16, -10, -4, 4, 10, 16, 22]) {
      pushFloorSample(dLat, refMidFwd + df);
    }
  }
  for (let d = 6; d <= 18; d += 4) {
    for (let f = refMinFwd; f <= refMaxFwd; f += 6) {
      pushFloorSample(refMinLat - d, f);
      pushFloorSample(refMaxLat + d, f);
    }
  }
  if (floorLs.length < 10) return null;

  const floorLab: Lab = [medianOf(floorLs), medianOf(floorAs), medianOf(floorBs)];
  const floorNoise = Math.max(1.8, Math.min(10, medianOf(floorSelfDists)));
  const floorTol = Math.max(6.0, floorNoise * 2.5);

  interface SideCandidate {
    readonly lat: number;
    readonly slope: number;
    readonly score: number;
    readonly stepLab: number;
    readonly coherence: number;
    readonly wallMatchFrac: number;
    readonly outNonFloorFrac: number;
    readonly inFloorFrac: number;
    readonly validN: number;
  }

  /**
   * Evaluate a longitudinal wall hypothesis at `lat` over a forward range `[fwdStart, fwdEnd]`.
   * Returns null unless `lat` satisfies BOTH:
   * - Clean floor immediately inward (`lat - side * 4.5 cm`)
   * - Persistent non-floor transition outward (`lat + side * 4..17 cm`) with coherent signed Lab shift
   * - 3D vertical wall confirmation (`lat + side * 10..17, up=0` climbs the vertical wall and agrees
   *   with `lat + side * 2, up=18..65` rather than returning to floor).
   */
  const evalWallAt = (
    lat: number,
    side: -1 | 1,
    fwdStations: readonly number[],
  ): SideCandidate | null => {
    let validN = 0;
    let inFloorCnt = 0;
    let outNonFloorCnt = 0;
    let wallMatchCnt = 0;
    const steps: number[] = [];
    let sumDL = 0;
    let sumDA = 0;
    let sumDB = 0;
    let sumAbsStep = 0;

    for (const fwd of fwdStations) {
      const pIn = sampleLabSmooth(lat - side * 4.5, fwd, 0);
      const pOut1 = sampleLabSmooth(lat + side * 4.0, fwd, 0);
      const pOut2 = sampleLabSmooth(lat + side * 10.0, fwd, 0);
      const pOut3 = sampleLabSmooth(lat + side * 17.0, fwd, 0);
      if (!pIn || !pOut1 || !pOut2) continue;

      // Reject boundaries right against the image frame edge (open floor leaving the viewport)
      const pEdge = groundCtx.corridor3DToPx(lat + side * 8, fwd, 0);
      if (!pEdge || pEdge[0] < 10 || pEdge[0] > width - 11) continue;

      validN++;
      const dInFloor = labDist(pIn, floorLab);
      const dOut1Floor = labDist(pOut1, floorLab);
      const dOut2Floor = labDist(pOut2, floorLab);
      const dOut3Floor = pOut3 ? labDist(pOut3, floorLab) : dOut2Floor;

      const s1 = labDist(pIn, pOut1);
      const s2 = labDist(pIn, pOut2);
      const s3 = pOut3 ? labDist(pIn, pOut3) : s2;

      if (dInFloor <= floorTol * 1.5) inFloorCnt++;

      // Anti-grout / anti-open-floor persistence check: outward pixels must stay off floor
      // all the way to +10..17 cm (a 1-2 cm grout line returns to floor at +4..10 cm).
      const outOffFloor =
        dOut1Floor >= Math.max(4.0, floorNoise * 1.55) &&
        dOut2Floor >= Math.max(3.4, floorNoise * 1.2) &&
        dOut3Floor >= Math.max(3.0, floorNoise * 1.1) &&
        s2 >= Math.max(3.2, floorNoise * 1.2) &&
        s3 >= Math.max(3.0, floorNoise * 1.1);
      if (outOffFloor) outNonFloorCnt++;

      // 3D Vertical Wall Identity
      const w1 = sampleLabSmooth(lat + side * 2, fwd, 18);
      const w2 = sampleLabSmooth(lat + side * 2, fwd, 42);
      const w3 = sampleLabSmooth(lat + side * 2, fwd, 65);
      let matchedWall = false;
      let darkBaseboardWall = false;
      let baseboardSample: Lab | null = null;
      if (w1 && w2) {
        const wallUniform = labDist(w1, w2) < 16 && (!w3 || labDist(w2, w3) < 18);
        const outNearWall = Math.min(
          labDist(pOut2, w1),
          labDist(pOut2, w2),
          pOut3 ? labDist(pOut3, w1) : 99,
          pOut3 ? labDist(pOut3, w2) : 99,
        );
        const outCloserToWall = outNearWall < Math.min(dOut2Floor, dOut3Floor) * 1.2 + 3.5;
        const wallOffFloor = labDist(w1, floorLab) >= 3.2 || labDist(w2, floorLab) >= 3.2;
        if (wallUniform && wallOffFloor && (outCloserToWall || outNearWall <= 11)) {
          matchedWall = true;
          wallMatchCnt++;
        }
        if (
          !outOffFloor &&
          dInFloor <= floorTol * 1.5 &&
          labDist(w1, w2) < 12 &&
          (!w3 || labDist(w2, w3) < 16) &&
          (!pOut3 || Math.min(labDist(pOut3, w1), labDist(pOut3, w2)) < 16)
        ) {
          // 3D Dark-Baseboard Wall Identity: a crisp 10–12 cm tall dark stone/wood baseboard
          // beneath a light floor-colored upper wall (common in glossy-marble lobbies/wings).
          // Both the ground-projected baseboard band (+2..+4 cm) AND a vertical 3D probe at
          // up=5 cm MUST hit the same >=18 dE dark material (physically impossible on a flat
          // 1-2 cm tile grout line or open floor).
          const pB1 = sampleLabSmooth(lat + side * 2.0, fwd, 0);
          const pB2 = sampleLabSmooth(lat + side * 3.5, fwd, 0);
          const b1Ok = !!(pB1 && labDist(pB1, floorLab) >= 18 && labDist(pIn, pB1) >= 18);
          const b2Ok = !!(
            pB1 &&
            ((pB2 && labDist(pB2, floorLab) >= 16 && labDist(pIn, pB2) >= 16 && labDist(pB1, pB2) < 20) ||
              (dOut1Floor >= 16 && s1 >= 16 && labDist(pB1, pOut1) < 20))
          );
          if (b1Ok && b2Ok && pB1) {
            const bUp5a = sampleLabSmooth(lat + side * 0.5, fwd, 5.0);
            const bUp5b = sampleLabSmooth(lat + side * 1.5, fwd, 5.0);
            const upOk =
              !!(bUp5a && labDist(bUp5a, floorLab) >= 18 && labDist(bUp5a, pB1) < 20) ||
              !!(bUp5b && labDist(bUp5b, floorLab) >= 18 && labDist(bUp5b, pB1) < 20);
            if (upOk) {
              darkBaseboardWall = true;
              baseboardSample = pB1;
              if (!matchedWall) wallMatchCnt++;
            }
          }
        }
      }
      if (!outOffFloor && darkBaseboardWall) {
        outNonFloorCnt++;
      }

      const sB = baseboardSample ? labDist(pIn, baseboardSample) : 0;
      const step = Math.max(s1, s2, sB);
      steps.push(step);

      // Signed transition vector across the boundary (coherent on true walls, cancels on noise/grout)
      const refOut =
        baseboardSample && sB >= Math.max(s1, s2)
          ? baseboardSample
          : s2 >= s1
            ? pOut2
            : pOut1;
      sumDL += refOut[0] - pIn[0];
      sumDA += refOut[1] - pIn[1];
      sumDB += refOut[2] - pIn[2];
      sumAbsStep += Math.max(1e-3, labDist(pIn, refOut));
    }

    const minValid = Math.max(6, Math.floor(fwdStations.length * 0.45));
    if (validN < minValid) return null;

    const inFloorFrac = inFloorCnt / validN;
    const outNonFloorFrac = outNonFloorCnt / validN;
    const wallMatchFrac = wallMatchCnt / validN;
    const coherence = Math.hypot(sumDL, sumDA, sumDB) / Math.max(1e-3, sumAbsStep);
    const medStep = medianOf(steps);

    if (
      inFloorFrac < 0.50 ||
      outNonFloorFrac < 0.54 ||
      coherence < 0.64 ||
      wallMatchFrac < 0.45 ||
      medStep < Math.max(3.5, floorNoise * 1.2)
    ) {
      return null;
    }

    const score =
      Math.tanh(medStep / 18) *
      20 *
      coherence *
      (0.45 + 0.55 * outNonFloorFrac) *
      (0.45 + 0.55 * wallMatchFrac) *
      (0.5 + 0.5 * inFloorFrac);

    return {
      lat,
      slope: 0,
      score,
      stepLab: medStep,
      coherence,
      wallMatchFrac,
      outNonFloorFrac,
      inFloorFrac,
      validN,
    };
  };

  /**
   * Sweep outward from the reference paper on `side` (-1 left, +1 right) and locate the FIRST
   * true persistent corridor wall (preventing jumping past the corridor wall into an outer room,
   * while anti-grout persistence skips intermediate tile/plank seams).
   */
  const findWallOnSide = (
    side: -1 | 1,
    fwdStations: readonly number[],
    anchorFwd: number,
  ): SideCandidate | null => {
    const startAbs = Math.max(18, Math.ceil((side < 0 ? Math.abs(refMinLat) : Math.abs(refMaxLat)) + 3));
    const maxAbs = 160;
    const prof: (SideCandidate | null)[] = [];

    for (let a = startAbs; a <= maxAbs; a += 2) {
      prof.push(evalWallAt(side * a, side, fwdStations));
    }

    const peaks: SideCandidate[] = [];
    for (let i = 0; i < prof.length; i++) {
      const cur = prof[i];
      if (!cur) continue;
      let isPeak = true;
      for (let j = Math.max(0, i - 3); j <= Math.min(prof.length - 1, i + 3); j++) {
        const nb = prof[j];
        if (nb && nb.score > cur.score) {
          isPeak = false;
          break;
        }
      }
      if (isPeak) peaks.push(cur);
    }

    if (peaks.length === 0) return null;

    const maxScore = Math.max(...peaks.map((p) => p.score));
    const chosen = peaks.find((p) => p.score >= maxScore * 0.72) ?? peaks[0]!;

    // Stage 2: Walk INWARD from the verified 3D vertical wall (`chosen.lat`) toward the paper to
    // locate the TRUE floor-to-baseboard/wall foot against `floorLab` (eliminates baseboard-top
    // overshoot without drifting inward onto interior wood planks or floor shadows).
    const offThresh = Math.max(3.6, floorNoise * 1.45);
    let footAbs = Math.abs(chosen.lat);
    for (let a = Math.abs(chosen.lat) - 1; a >= startAbs; a -= 1) {
      const lat = side * a;
      let valid = 0;
      let offCnt = 0;
      for (const fwd of fwdStations) {
        const pOut = sampleLabSmooth(lat + side * 1.5, fwd, 0);
        const pMid = sampleLabSmooth(lat + side * 4.5, fwd, 0);
        if (!pOut || !pMid) continue;
        valid++;
        const dOut = labDist(pOut, floorLab);
        const dMid = labDist(pMid, floorLab);
        if (dOut >= offThresh && dMid >= offThresh * 0.85) {
          offCnt++;
        } else if (dOut >= 18) {
          // Dark baseboard band (~4 cm wide) under a light floor-colored upper wall
          const pB = sampleLabSmooth(lat + side * 3.0, fwd, 0);
          if (pB && labDist(pB, floorLab) >= 16) offCnt++;
        } else if (dOut >= offThresh) {
          // Low-contrast sign-flip across a baseboard (e.g. medium marble floor -> slightly darker
          // baseboard -> brighter upper wall) where pMid crosses near floor lightness
          const pFar = sampleLabSmooth(lat + side * 7.5, fwd, 0);
          if (pFar && labDist(pFar, floorLab) >= offThresh * 0.9) {
            if ((pOut[0] - floorLab[0]) * (pFar[0] - floorLab[0]) < -8) offCnt++;
          }
        }
      }
      if (valid >= 5 && offCnt / valid >= 0.58) {
        footAbs = a;
      } else {
        break;
      }
    }
    const footLatInit = side * footAbs;

    // Stage 3: Per-station sub-cm edge localization around `footLatInit` + robust yaw slope fit.
    const rowPts: { fwd: number; lat: number }[] = [];
    for (const fwd of fwdStations) {
      let bestL = footLatInit;
      let bestG = 0;
      for (let d = -3.0; d <= 4.0; d += 0.5) {
        const lat = footLatInit + side * d;
        const pIn = sampleLab(lat - side * 2.5, fwd, 0);
        const pOut1 = sampleLab(lat + side * 2.0, fwd, 0);
        const pOut2 = sampleLab(lat + side * 5.0, fwd, 0);
        if (!pIn || !pOut1 || !pOut2) continue;
        if (labDist(pIn, floorLab) > floorTol * 1.5) continue;
        // Skip baseboard-top ridge where pIn sits on a darker/lighter baseboard opposite in
        // lightness to the upper wall pOut1 (prevents snapping outward from wall foot to top)
        const dLIn = pIn[0] - floorLab[0];
        const dLOut1 = pOut1[0] - floorLab[0];
        if (dLIn * dLOut1 < -12 && Math.abs(dLIn) >= offThresh * 0.85) continue;
        const g1 = labDist(pIn, pOut1);
        const g2 = labDist(pIn, pOut2);
        let ok = g1 >= offThresh * 0.75 && g2 >= offThresh * 0.75;
        if (!ok && g1 >= 18) {
          const pB = sampleLab(lat + side * 3.5, fwd, 0);
          if (pB && labDist(pIn, pB) >= 16) ok = true;
        } else if (!ok && g1 >= offThresh * 0.85) {
          const pFar = sampleLab(lat + side * 7.5, fwd, 0);
          if (pFar && labDist(pFar, floorLab) >= offThresh * 0.85 && dLOut1 * (pFar[0] - floorLab[0]) < -8) {
            ok = true;
          }
        }
        if (!ok) continue;
        if (g1 > bestG) {
          bestG = g1;
          bestL = lat;
        }
      }
      if (bestG >= offThresh * 0.85) {
        rowPts.push({ fwd, lat: bestL });
      }
    }

    if (rowPts.length >= 5) {
      const slopes: number[] = [];
      for (let i = 0; i < rowPts.length; i++) {
        for (let j = i + 1; j < rowPts.length; j++) {
          const df = rowPts[j]!.fwd - rowPts[i]!.fwd;
          if (Math.abs(df) >= 16) {
            slopes.push((rowPts[j]!.lat - rowPts[i]!.lat) / df);
          }
        }
      }
      const rawSlope = slopes.length > 0 ? medianOf(slopes) : 0;
      const slope = Math.max(-0.32, Math.min(0.32, rawSlope));
      const intercepts = rowPts.map((pt) => pt.lat - slope * (pt.fwd - anchorFwd));
      const bestLat = medianOf(intercepts);
      return { ...chosen, lat: bestLat, slope };
    }

    // Fallback scalar 0.5 cm refinement around `footLatInit`
    let bestLat = footLatInit;
    let bestGrad = -1;
    for (let lat = footLatInit - 2.5; lat <= footLatInit + 2.5; lat += 0.5) {
      const grads: number[] = [];
      for (const fwd of fwdStations) {
        const a = sampleLab(lat - side * 2.0, fwd, 0);
        const b = sampleLab(lat + side * 2.0, fwd, 0);
        if (a && b) grads.push(labDist(a, b));
      }
      if (grads.length >= 5) {
        const g = medianOf(grads);
        if (g > bestGrad) {
          bestGrad = g;
          bestLat = lat;
        }
      }
    }

    return { ...chosen, lat: bestLat, slope: 0 };
  };

  // Close-near window stays strictly BEFORE short L-turns or side T-branch openings
  const closeNearStations: number[] = [];
  for (let k = 0; k < 16; k++) closeNearStations.push(refMidFwd - 24 + k * 4.4);

  // Near-field window handles standard straight corridors, L-turns, and T-junctions
  const nearStations: number[] = [];
  for (let k = 0; k < 16; k++) nearStations.push(refMidFwd - 10 + k * 5.5);

  // Full corridor window for longer straight approaches (extra SNR on low-contrast marble/tile)
  const fullStations: number[] = [];
  for (let k = 0; k < 20; k++) fullStations.push(refMidFwd - 6 + k * 7.5);

  // Forward branch windows (T_JUNCTION): start past the lobby mouth / near-field shadow so parallel
  // branch walls are sampled cleanly without lobby-wall contamination or excessive yaw drift
  const branchAnchorFwd = refMidFwd + 32;
  const branchStations: number[] = [];
  for (let k = 0; k < 14; k++) branchStations.push(refMidFwd + 28 + k * 4.5);

  const branchMidAnchorFwd = refMidFwd + 46;
  const branchMidStations: number[] = [];
  for (let k = 0; k < 12; k++) branchMidStations.push(refMidFwd + 42 + k * 3.8);

  const solvePair = (stations: readonly number[], anchorFwd: number) => {
    const left = findWallOnSide(-1, stations, anchorFwd);
    const right = findWallOnSide(1, stations, anchorFwd);
    if (!left || !right) return null;
    const rawWidthCm = right.lat - left.lat;
    if (rawWidthCm < 55 || rawWidthCm > 215) return null;

    // Perpendicular corridor cross-section compensating for camera yaw (`m = dLat / dFwd`)
    const mAvg =
      Math.abs(left.slope - right.slope) <= 0.18
        ? Math.max(-0.30, Math.min(0.30, (left.slope + right.slope) * 0.5))
        : 0;
    const cosTheta = 1 / Math.hypot(1, mAvg);
    const halfPerp = (rawWidthCm * cosTheta) * 0.5;
    const midLat = (left.lat + right.lat) * 0.5;
    const dLat = halfPerp * cosTheta;
    const dFwd = -halfPerp * mAvg * cosTheta;

    const pL = groundCtx.corridor3DToPx(midLat - dLat, anchorFwd - dFwd, 0);
    const pR = groundCtx.corridor3DToPx(midLat + dLat, anchorFwd + dFwd, 0);
    if (!pL || !pR) return null;
    const cm = measureSpanCm([pL, pR]);
    if (cm === null || cm < 55 || cm > 210) return null;
    return {
      result: {
        segment: [
          [Math.round(pL[0] * 10) / 10, Math.round(pL[1] * 10) / 10],
          [Math.round(pR[0] * 10) / 10, Math.round(pR[1] * 10) / 10],
        ] as readonly [Point2D, Point2D],
        spanCm: cm,
        leftSlope: left.slope,
        rightSlope: right.slope,
        kind: 'passage' as const,
      },
      score: Math.sqrt(left.score * right.score),
    };
  };

  // Prefer near-field window (immune to downstream L-turn / T-branch openings), fallback to full/closeNear
  const nearSol = solvePair(nearStations, refMidFwd);
  const fullSol = solvePair(fullStations, refMidFwd);

  let corridorBest = nearSol;
  if (fullSol && (!corridorBest || fullSol.score > corridorBest.score * 1.08)) {
    corridorBest = fullSol;
  }
  if (!corridorBest) {
    corridorBest = solvePair(closeNearStations, refMidFwd);
  }

  if (scene === 'T_JUNCTION') {
    // In T_JUNCTION branch_mouth / elevator_lobby_wing, the reference paper lies in the wide
    // lobby 14..26 cm in front of the branch opening; scanning strictly inside the branch mouth
    // recovers the true parallel branch walls without lobby-wall contamination or jamb overshoot.
    const branchSol = solvePair(branchStations, branchAnchorFwd) ?? solvePair(branchMidStations, branchMidAnchorFwd);
    if (
      branchSol &&
      (!corridorBest ||
        branchSol.score > corridorBest.score * 1.05 ||
        (corridorBest.result.spanCm - branchSol.result.spanCm >= 10 &&
          branchSol.score >= corridorBest.score * 0.72))
    ) {
      corridorBest = branchSol;
    }
    if (!corridorBest) {
      const jamb = detectDoorJambSpan(rgba, width, height, refQuad, measureSpanCm, groundCtx, 'T_JUNCTION');
      if (jamb) return jamb;
    }
  }

  return corridorBest ? corridorBest.result : null;
}
