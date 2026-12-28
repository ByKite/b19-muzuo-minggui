import type { Point2D } from '../../types';
import { type GroundPlaneContext, type Quad, medianOf, orderQuadCW, rgbToLab, labDist, sampleRgbBilinear } from './imageOps';
import type { PassageSpanResult } from './index';

export function detectConvergingPassageSpan(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  refQuad: Quad,
  measureSpanCm: (segment: readonly [Point2D, Point2D]) => number | null,
  groundCtx?: GroundPlaneContext | null,
): PassageSpanResult | null {
  const q = orderQuadCW(refQuad);
  const refMinX = Math.min(q[0][0], q[1][0], q[2][0], q[3][0]);
  const refMaxX = Math.max(q[0][0], q[1][0], q[2][0], q[3][0]);
  const refTopY = Math.min(q[0][1], q[1][1], q[2][1], q[3][1]);
  const refBotY = Math.max(q[0][1], q[1][1], q[2][1], q[3][1]);
  const refH = refBotY - refTopY;
  const refW = refMaxX - refMinX;
  const refCy = (refTopY + refBotY) / 2;
  if (refH < 10 || refW < 14) return null;

  const rgbAt = (x: number, y: number): readonly [number, number, number] => {
    const ix = Math.max(0, Math.min(width - 1, Math.round(x)));
    const iy = Math.max(0, Math.min(height - 1, Math.round(y)));
    const p = (iy * width + ix) * 4;
    return [rgba[p]!, rgba[p + 1]!, rgba[p + 2]!];
  };

  const rgbDiff = (a: readonly [number, number, number], b: readonly [number, number, number]) =>
    Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

  // 3D flat coplanar landing solver (wall + wall OR wall + spindle/glass railing).
  // Runs FIRST only when centerline floor continuity confirms a deep flat landing (>= 48 cm,
  // distinguishing flat landings from ~28 cm narrow rising stair treads), and also acts as Case 4
  // fallback. Strict bilateral 3D wall/railing verification keeps OpenFP = 0.
  const solveFlatLanding3D = (): { result: PassageSpanResult; isFlatLanding: boolean } | null => {
    if (!groundCtx) return null;
    const refPoints = refQuad
      .map((p) => groundCtx.pxToCorridorCm(p))
      .filter((p): p is Point2D => p !== null);
    if (refPoints.length < 4) return null;

    const refMinLat = Math.min(...refPoints.map((p) => p[0]));
    const refMaxLat = Math.max(...refPoints.map((p) => p[0]));
    const refMinFwd = Math.min(...refPoints.map((p) => p[1]));
    const refMaxFwd = Math.max(...refPoints.map((p) => p[1]));
    const refFwd = (refMinFwd + refMaxFwd) / 2;

    const sampleLab = (lat: number, fwd: number, up = 0): readonly [number, number, number] | null => {
      const p = groundCtx.corridor3DToPx(lat, fwd, up);
      if (!p || p[0] < 5 || p[0] >= width - 5 || p[1] < 5 || p[1] >= height - 5) return null;
      return rgbToLab(...sampleRgbBilinear(rgba, width, height, p[0], p[1]));
    };

    const sampleLabSmooth = (lat: number, fwd: number, up = 0): readonly [number, number, number] | null => {
      const c0 = sampleLab(lat, fwd, up);
      if (!c0) return null;
      const cm = sampleLab(lat, fwd - 1.5, up);
      const cp = sampleLab(lat, fwd + 1.5, up);
      let l = c0[0], a = c0[1], b = c0[2], n = 1;
      if (cm) { l += cm[0]; a += cm[1]; b += cm[2]; n++; }
      if (cp) { l += cp[0]; a += cp[1]; b += cp[2]; n++; }
      return [l / n, a / n, b / n];
    };

    const flL: number[] = [];
    const flA: number[] = [];
    const flB: number[] = [];
    const selfD: number[] = [];
    const pushFl = (lat: number, fwd: number) => {
      if (lat >= refMinLat - 3.5 && lat <= refMaxLat + 3.5 && fwd >= refMinFwd - 3.5 && fwd <= refMaxFwd + 3.5) {
        return;
      }
      const c = sampleLabSmooth(lat, fwd, 0);
      if (!c) return;
      flL.push(c[0]);
      flA.push(c[1]);
      flB.push(c[2]);
      const c2 = sampleLabSmooth(lat + 4, fwd, 0);
      if (c2) selfD.push(labDist(c, c2));
    };
    const flLats = [refMinLat - 12, refMinLat - 6, 0, refMaxLat + 6, refMaxLat + 12];
    for (let df = -18; df <= 26; df += 6) {
      for (const dl of flLats) pushFl(dl, refFwd + df);
    }
    if (flL.length < 8) return null;

    const floorLab: readonly [number, number, number] = [medianOf(flL), medianOf(flA), medianOf(flB)];
    const rawNoise = Math.max(0.5, Math.min(10, medianOf(selfD)));
    const floorNoise = Math.max(1.8, rawNoise);
    const floorTol = Math.max(6.0, floorNoise * 2.5);

    // Measure continuous flat floor extent forward & backward along centerline to stop cleanly
    // BEFORE a landing back wall (e.g. dark back baseboard at fwd=+38..+50 cm) AND distinguish
    // flat coplanar landings (depth >= 48 cm) from narrow ~28 cm stair treads!
    const isCenterFloor = (fwd: number): boolean => {
      let ok = 0;
      let vis = 0;
      for (const lat of [-8, 0, 8]) {
        const c = sampleLabSmooth(lat, fwd, 0);
        if (!c) continue;
        vis++;
        if (labDist(c, floorLab) <= floorTol * 1.4) ok++;
      }
      return vis >= 2 && ok / vis >= 0.65;
    };

    let fwdMax = refMaxFwd + 2;
    let missFwd = 0;
    for (let f = refMaxFwd + 4; f <= refFwd + 100; f += 4) {
      if (isCenterFloor(f)) {
        fwdMax = f;
        missFwd = 0;
      } else {
        missFwd++;
        if (missFwd >= 2) break;
      }
    }
    let fwdMin = refMinFwd - 2;
    let missBack = 0;
    for (let f = refMinFwd - 4; f >= refFwd - 42; f -= 4) {
      if (isCenterFloor(f)) {
        fwdMin = f;
        missBack = 0;
      } else {
        missBack++;
        if (missBack >= 2) break;
      }
    }

    // Distinguish truly flat coplanar landings from rising staircases (whose treads & risers create
    // repeated coherent horizontal step-nosing luminance jumps across lat = -14..+14 cm ahead of A4).
    let strongStepEdges = 0;
    let maxRowGrad = 0;
    for (let f = refMaxFwd + 2; f <= refMaxFwd + 54; f += 2) {
      const dLs: number[] = [];
      for (const l of [-14, -7, 0, 7, 14]) {
        const a = sampleLab(l, f - 2, 0);
        const b = sampleLab(l, f + 2, 0);
        if (a && b) dLs.push(b[0] - a[0]);
      }
      if (dLs.length >= 4) {
        const meanDL = dLs.reduce((s, v) => s + v, 0) / dLs.length;
        const absM = Math.abs(meanDL);
        const sameSign = dLs.filter((v) => v * meanDL > 0).length;
        if (sameSign >= 4 && absM > maxRowGrad) maxRowGrad = absM;
        if (sameSign >= 4 && absM >= 6.0) strongStepEdges++;
      }
    }
    const noRisingSteps = !(strongStepEdges >= 3 && maxRowGrad >= 10.0);

    const flatDepthCm = fwdMax - fwdMin;
    const isFlatLanding = flatDepthCm >= 46 && fwdMax >= refMaxFwd + 14 && noRisingSteps;
    if (flatDepthCm < 28) return null;

    const stStart = fwdMin + 2;
    const stEnd = Math.min(fwdMax - 4, refFwd + 74);
    if (stEnd - stStart < 24) return null;
    const stations: number[] = [];
    for (let k = 0; k < 16; k++) stations.push(stStart + (k / 15) * (stEnd - stStart));

    const evalSide = (side: -1 | 1) => {
      const startAbs = Math.max(20, Math.ceil((side < 0 ? Math.abs(refMinLat) : Math.abs(refMaxLat)) + 4));
      interface Cand {
        readonly lat: number;
        readonly score: number;
      }
      const prof: (Cand | null)[] = [];
      for (let a = startAbs; a <= 155; a += 2) {
        const lat = side * a;
        let valid = 0;
        let inOk = 0;
        let outOff = 0;
        let structOk = 0;
        const steps: number[] = [];
        let sumDL = 0;
        let sumDA = 0;
        let sumDB = 0;
        let sumAbs = 0;

        for (const fwd of stations) {
          const pIn = sampleLabSmooth(lat - side * 5, fwd, 0);
          const pOut1 = sampleLabSmooth(lat + side * 4, fwd, 0);
          const pOut2 = sampleLabSmooth(lat + side * 12, fwd, 0);
          if (!pIn || !pOut1 || !pOut2) continue;
          const pEdge1 = groundCtx.corridor3DToPx(lat + side * 6, fwd, 0);
          const pEdge2 = groundCtx.corridor3DToPx(lat + side * 12, fwd, 0);
          if (
            !pEdge1 || !pEdge2 ||
            pEdge1[0] < 12 || pEdge1[0] > width - 13 ||
            pEdge2[0] < 10 || pEdge2[0] > width - 11
          ) {
            continue;
          }
          valid++;
          if (labDist(pIn, floorLab) <= floorTol * 1.45) inOk++;
          const d1 = labDist(pOut1, floorLab);
          const d2 = labDist(pOut2, floorLab);
          const s1 = labDist(pIn, pOut1);
          const s2 = labDist(pIn, pOut2);
          const step = Math.max(s1, s2);
          steps.push(step);
          const refOut = s2 >= s1 ? pOut2 : pOut1;
          sumDL += refOut[0] - pIn[0];
          sumDA += refOut[1] - pIn[1];
          sumDB += refOut[2] - pIn[2];
          sumAbs += Math.max(1e-3, labDist(pIn, refOut));
          if (
            d1 >= Math.max(4.8, floorNoise * 1.5) &&
            d2 >= Math.max(5.0, floorNoise * 1.55) &&
            s2 >= Math.max(5.0, floorNoise * 1.55)
          ) {
            outOff++;
          }
          const w1 = sampleLabSmooth(lat + side * 2, fwd, 18);
          const w2 = sampleLabSmooth(lat + side * 2, fwd, 42);
          const w3 = sampleLabSmooth(lat + side * 2, fwd, 65);
          if (w1 && w2) {
            const wallUniform = labDist(w1, w2) < 16 && (!w3 || labDist(w2, w3) < 18);
            const wallMatch =
              wallUniform &&
              Math.min(labDist(pOut2, w1), labDist(pOut2, w2)) < d2 * 1.15 + 3.0 &&
              (labDist(w1, floorLab) >= 4.8 || labDist(w2, floorLab) >= 4.8);
            const railTex =
              Math.abs(w1[0] - w2[0]) >= 6.0 &&
              labDist(pIn, w1) >= 6.0 &&
              labDist(w1, floorLab) >= 5.0;
            if (wallMatch || railTex) structOk++;
          }
        }
        const minValid = Math.max(8, Math.floor(stations.length * 0.5));
        if (valid < minValid) { prof.push(null); continue; }
        const coh = Math.hypot(sumDL, sumDA, sumDB) / Math.max(1e-3, sumAbs);
        const med = medianOf(steps);
        if (
          inOk / valid < 0.58 ||
          outOff / valid < 0.62 ||
          structOk / valid < 0.50 ||
          coh < 0.62 ||
          med < Math.max(5.2, floorNoise * 1.6)
        ) {
          prof.push(null);
          continue;
        }
        const sc = Math.tanh(med / 18) * 20 * coh * (outOff / valid) * (structOk / valid);
        prof.push({ lat, score: sc });
      }

      const peaks: Cand[] = [];
      for (let i = 0; i < prof.length; i++) {
        const cur = prof[i];
        if (!cur) continue;
        let isPeak = true;
        for (let j = Math.max(0, i - 3); j <= Math.min(prof.length - 1, i + 3); j++) {
          const nb = prof[j];
          if (nb && nb.score > cur.score) { isPeak = false; break; }
        }
        if (isPeak) peaks.push(cur);
      }
      if (peaks.length === 0) return null;

      // Pick INNERMOST strong peak so a wall behind a spindle railing never overrides the railing edge
      const maxSc = Math.max(...peaks.map((p) => p.score));
      const chosen = peaks.find((p) => p.score >= maxSc * 0.72) ?? peaks[0]!;

      // Walk inward continuously against floorLab to the exact floor-to-wall / railing foot
      const offTh = Math.max(4.4, floorNoise * 1.55);
      let footAbs = Math.abs(chosen.lat);
      for (let a = Math.abs(chosen.lat) - 1; a >= startAbs; a -= 1) {
        const lat = side * a;
        let valid = 0;
        let off = 0;
        for (const fwd of stations) {
          const pOut = sampleLabSmooth(lat + side * 1.5, fwd, 0);
          const pMid = sampleLabSmooth(lat + side * 4.5, fwd, 0);
          if (!pOut || !pMid) continue;
          valid++;
          if (labDist(pOut, floorLab) >= offTh && labDist(pMid, floorLab) >= offTh * 0.85) {
            off++;
          }
        }
        if (valid >= 5 && off / valid >= 0.58) footAbs = a;
        else break;
      }
      const footInit = side * footAbs;

      // Per-station sub-cm edge localization + robust yaw slope fit
      const rowPts: { fwd: number; lat: number }[] = [];
      for (const fwd of stations) {
        let bestL = footInit;
        let bestG = 0;
        for (let d = -3.0; d <= 3.5; d += 0.5) {
          const lat = footInit + side * d;
          const pIn = sampleLab(lat - side * 2.5, fwd, 0);
          const pOut1 = sampleLab(lat + side * 2.0, fwd, 0);
          const pOut2 = sampleLab(lat + side * 5.0, fwd, 0);
          if (!pIn || !pOut1 || !pOut2) continue;
          if (labDist(pIn, floorLab) > floorTol * 1.5) continue;
          const g1 = labDist(pIn, pOut1);
          const g2 = labDist(pIn, pOut2);
          if (g1 < offTh * 0.78 || g2 < offTh * 0.75) continue;
          if (g1 > bestG) { bestG = g1; bestL = lat; }
        }
        if (bestG >= offTh * 0.85) rowPts.push({ fwd, lat: bestL });
      }
      let slope = 0;
      let bestLat = footInit;
      if (rowPts.length >= 5) {
        const slopes: number[] = [];
        for (let i = 0; i < rowPts.length; i++) {
          for (let j = i + 1; j < rowPts.length; j++) {
            const df = rowPts[j]!.fwd - rowPts[i]!.fwd;
            if (Math.abs(df) >= 14) slopes.push((rowPts[j]!.lat - rowPts[i]!.lat) / df);
          }
        }
        slope = slopes.length > 0 ? Math.max(-0.30, Math.min(0.30, medianOf(slopes))) : 0;
        bestLat = medianOf(rowPts.map((pt) => pt.lat - slope * (pt.fwd - refFwd)));
      }
      return { lat: bestLat, slope, score: chosen.score };
    };

    const lSide = evalSide(-1);
    const rSide = evalSide(1);
    if (!lSide || !rSide) return null;
    const rawW = rSide.lat - lSide.lat;
    if (rawW < 55 || rawW > 185) return null;

    // On a truly coplanar flat landing, left & right boundaries stay parallel in ground-plane coords.
    // On rising stair treads, elevated steps appear to converge rapidly inward (rSide.slope < lSide.slope).
    const parallelLanding = Math.abs(lSide.slope - rSide.slope) <= 0.16;
    const mAvg =
      parallelLanding
        ? Math.max(-0.28, Math.min(0.28, (lSide.slope + rSide.slope) * 0.5))
        : 0;
    const cosTh = 1 / Math.hypot(1, mAvg);
    const halfPerp = rawW * cosTh * 0.5;
    const midLat = (lSide.lat + rSide.lat) * 0.5;
    const dLat = halfPerp * cosTh;
    const dFwd = -halfPerp * mAvg * cosTh;
    const pL = groundCtx.corridor3DToPx(midLat - dLat, refFwd - dFwd, 0);
    const pR = groundCtx.corridor3DToPx(midLat + dLat, refFwd + dFwd, 0);
    if (!pL || !pR) return null;
    const cm = measureSpanCm([pL, pR]);
    if (cm === null || cm < 55 || cm > 185) return null;
    return {
      isFlatLanding: isFlatLanding && parallelLanding,
      result: {
        segment: [
          [Math.round(pL[0] * 10) / 10, Math.round(pL[1] * 10) / 10],
          [Math.round(pR[0] * 10) / 10, Math.round(pR[1] * 10) / 10],
        ],
        spanCm: cm,
        leftSlope: lSide.slope,
        rightSlope: rSide.slope,
        kind: 'passage',
      },
    };
  };

  // On verified deep flat coplanar landings (no rising stair nosings ahead of A4), prefer the
  // calibrated 3D landing solver directly (immune to terrazzo speckle & spindle-railing overshoot).
  const landing3D = solveFlatLanding3D();
  if (landing3D && landing3D.isFlatLanding) {
    return landing3D.result;
  }

  /** Compute exact [xMin, xMax] horizontal intersection of row `y` with the ordered refQuad. */
  const refRowSpan = (y: number): readonly [number, number] => {
    let xLo = refMinX;
    let xHi = refMaxX;
    const xs: number[] = [];
    for (let i = 0; i < 4; i++) {
      const [x1, y1] = q[i]!;
      const [x2, y2] = q[(i + 1) % 4]!;
      if ((y1 <= y && y2 > y) || (y2 <= y && y1 > y)) {
        xs.push(x1 + ((y - y1) * (x2 - x1)) / (y2 - y1));
      }
    }
    if (xs.length >= 2) {
      xLo = Math.min(...xs);
      xHi = Math.max(...xs);
    }
    return [xLo, xHi];
  };

  /** Local horizontal roughness over a 12px outward window starting at (x, y). */
  const outwardRoughness = (x: number, y: number, dir: -1 | 1): number => {
    let sum = 0;
    let cnt = 0;
    for (let k = 0; k <= 12; k += 2) {
      const px = x + dir * k;
      if (px < 3 || px > width - 4) break;
      const a = rgbAt(px - 2, y);
      const b = rgbAt(px + 2, y);
      sum += rgbDiff(a, b);
      cnt++;
    }
    return cnt > 0 ? sum / cnt : 0;
  };

  // Sample median floor/tread RGB immediately flanking left & right of the A4 quad
  const sampleFlank = (dir: -1 | 1): { rgb: readonly [number, number, number]; rough: number; ok: boolean } => {
    const rs: number[] = [];
    const gs: number[] = [];
    const bs: number[] = [];
    const roughs: number[] = [];
    const padMin = Math.max(5, Math.round(refW * 0.06));
    const padMax = Math.max(16, Math.round(refW * 0.22));
    for (let r = 0; r < 5; r++) {
      const y = refTopY + (0.14 + r * 0.18) * refH;
      const [xLo, xHi] = refRowSpan(y);
      const anchor = dir < 0 ? xLo : xHi;
      for (let d = padMin; d <= padMax; d += 3) {
        const x = anchor + dir * d;
        if (x < 6 || x > width - 7) continue;
        const c = rgbAt(x, y);
        rs.push(c[0]);
        gs.push(c[1]);
        bs.push(c[2]);
        roughs.push(rgbDiff(rgbAt(x - 2, y), rgbAt(x + 2, y)));
      }
    }
    if (rs.length < 6) return { rgb: [128, 128, 128], rough: 99, ok: false };
    const rough = medianOf(roughs);
    return { rgb: [medianOf(rs), medianOf(gs), medianOf(bs)], rough, ok: rough < 22 };
  };

  const flankL = sampleFlank(-1);
  const flankR = sampleFlank(1);
  const fallbackRgb: readonly [number, number, number] = flankL.ok
    ? flankL.rgb
    : flankR.ok
      ? flankR.rgb
      : [128, 128, 128];
  const baseRoughL = flankL.ok ? flankL.rough : flankR.ok ? flankR.rough : 8;
  const baseRoughR = flankR.ok ? flankR.rough : flankL.ok ? flankL.rough : 8;
  const initRgbL = flankL.ok ? flankL.rgb : fallbackRgb;
  const initRgbR = flankR.ok ? flankR.rgb : fallbackRgb;

  // Signal A: Multi-row ground-plane floor/tread termination walk
  interface FloorBoundaryFit {
    readonly xAtMid: number;
    readonly slope: number;
    readonly mad: number;
    readonly inliers: number;
    readonly meanStep: number;
  }

  const walkFloorSide = (dir: -1 | 1): FloorBoundaryFit | null => {
    const initRgb = dir < 0 ? initRgbL : initRgbR;
    const rough0 = Math.max(4, Math.min(18, dir < 0 ? baseRoughL : baseRoughR));
    const curThresh = Math.max(32, rough0 * 3.0);
    const initThresh = Math.max(44, rough0 * 3.5);
    const roughThresh = Math.max(22, rough0 * 3.2);
    const lookMin = Math.max(6, Math.round(width * 0.01));
    const lookMax = Math.max(18, Math.round(width * 0.032));
    const margin = Math.max(5, Math.round(width * 0.009));

    const hits: { x: number; y: number; step: number }[] = [];
    const nRows = 9;
    for (let k = 0; k < nRows; k++) {
      const y = refTopY + (0.06 + (k / (nRows - 1)) * 0.88) * refH;
      const [xLo, xHi] = refRowSpan(y);
      const startX = Math.round((dir < 0 ? xLo : xHi) + dir * 5);
      let cR = initRgb[0];
      let cG = initRgb[1];
      let cB = initRgb[2];

      let hitX = -1;
      let hitStep = 0;
      const xLim = dir < 0 ? margin : width - 1 - margin;

      for (let x = startX; dir < 0 ? x >= xLim : x <= xLim; x += dir) {
        const c = rgbAt(x, y);
        const dCur = Math.hypot(c[0] - cR, c[1] - cG, c[2] - cB);
        const dInit = rgbDiff(c, initRgb);
        const stepNear = rgbDiff(
          sampleRgbBilinear(rgba, width, height, x + 1.5 * dir, y),
          sampleRgbBilinear(rgba, width, height, x - 1.5 * dir, y),
        );
        const localR = outwardRoughness(x, y, dir);

        const offColor = dCur > curThresh || dInit > initThresh;
        // Require the current pixel itself to cross a sharp edge or color shift before using
        // outward roughness so the 12px lookahead window never pre-triggers 3–4px before a wall.
        const offTex = localR > roughThresh && (stepNear > 18 || dCur > curThresh * 0.6);

        if (offColor || offTex) {
          // Anti-grout / anti-plank-seam lookahead: ignore narrow 1–4 px seams that return to floor
          // (including seams lying 5–10 px before a wall, where [6..18 px] lands on the wall itself)
          let nearFloorCnt = 0;
          for (let m = 2; m <= 5; m++) {
            const px = x + dir * m;
            if (px < 2 || px > width - 3) break;
            if (rgbDiff(rgbAt(px, y), initRgb) <= initThresh * 0.82) nearFloorCnt++;
          }
          if (nearFloorCnt >= 3 && localR <= roughThresh) {
            continue;
          }
          let returnCnt = 0;
          let probeCnt = 0;
          for (let m = lookMin; m <= lookMax; m += 2) {
            const px = x + dir * m;
            if (px < 2 || px > width - 3) break;
            probeCnt++;
            const pc = rgbAt(px, y);
            const pDiff = rgbDiff(pc, initRgb);
            const pStep = rgbDiff(rgbAt(px - 2, y), rgbAt(px + 2, y));
            if (pDiff <= initThresh * 0.90 && pStep <= roughThresh * 0.85) {
              returnCnt++;
            }
          }
          if (probeCnt >= 4 && returnCnt / probeCnt >= 0.55) {
            continue;
          }

          // Sub-pixel centered edge peak refinement within [-2..+4 px] outward along `dir`
          let bestX = x;
          let bestS = stepNear;
          for (let dd = -2; dd <= 4; dd++) {
            const rx = x + dd * dir;
            if (rx < 4 || rx > width - 5) continue;
            const s = rgbDiff(
              sampleRgbBilinear(rgba, width, height, rx + 1.5 * dir, y),
              sampleRgbBilinear(rgba, width, height, rx - 1.5 * dir, y),
            );
            if (s > bestS) {
              bestS = s;
              bestX = rx;
            }
          }
          hitX = bestX;
          hitStep = Math.max(bestS, localR);
          break;
        }

        if (dCur < curThresh * 0.65 && localR < roughThresh * 0.7) {
          cR = cR * 0.93 + c[0] * 0.07;
          cG = cG * 0.93 + c[1] * 0.07;
          cB = cB * 0.93 + c[2] * 0.07;
        }
      }

      // Reject hits right on the image frame edge (indicates open floor going off-screen)
      if (hitX >= margin + 2 && hitX <= width - 1 - margin - 2) {
        hits.push({ x: hitX, y, step: hitStep });
      }
    }

    if (hits.length < 4) return null;

    // RANSAC consensus linear fit x(y) = xAtMid + slope * (y - refCy) so localized mid-row
    // obstructions (shadows, stains, floor markers) on 2–3 rows never skew the true boundary line.
    const tol = Math.max(5.5, width * 0.014);
    let bestInliers: { x: number; y: number; step: number }[] = [];
    let bestSlope = 0;
    let bestXAtMid = 0;
    let bestErrSum = Infinity;

    for (let i = 0; i < hits.length; i++) {
      for (let j = i + 1; j < hits.length; j++) {
        const dy = hits[j]!.y - hits[i]!.y;
        if (Math.abs(dy) < refH * 0.18) continue;
        const candSlope = Math.max(-1.4, Math.min(1.4, (hits[j]!.x - hits[i]!.x) / dy));
        const candXMid = hits[i]!.x - candSlope * (hits[i]!.y - refCy);
        const curInliers: { x: number; y: number; step: number }[] = [];
        let errSum = 0;
        for (const h of hits) {
          const r = Math.abs(h.x - (candXMid + candSlope * (h.y - refCy)));
          if (r <= tol) {
            curInliers.push(h);
            errSum += r;
          }
        }
        if (
          curInliers.length > bestInliers.length ||
          (curInliers.length === bestInliers.length && errSum < bestErrSum)
        ) {
          bestInliers = curInliers;
          bestSlope = candSlope;
          bestXAtMid = candXMid;
          bestErrSum = errSum;
        }
      }
    }

    if (bestInliers.length < 4) return null;

    // Refine slope and intercept using median over consensus inliers
    const inlierSlopes: number[] = [];
    for (let i = 0; i < bestInliers.length; i++) {
      for (let j = i + 1; j < bestInliers.length; j++) {
        const dy = bestInliers[j]!.y - bestInliers[i]!.y;
        if (Math.abs(dy) >= refH * 0.18) {
          inlierSlopes.push((bestInliers[j]!.x - bestInliers[i]!.x) / dy);
        }
      }
    }
    const slope = inlierSlopes.length > 0 ? Math.max(-1.4, Math.min(1.4, medianOf(inlierSlopes))) : bestSlope;
    const xAtMid = medianOf(bestInliers.map((h) => h.x - slope * (h.y - refCy)));
    const inlierResids = bestInliers.map((h) => Math.abs(h.x - (xAtMid + slope * (h.y - refCy))));
    const mad = medianOf(inlierResids);
    if (mad > tol) return null;

    const meanStep = bestInliers.reduce((s, h) => s + h.step, 0) / bestInliers.length;
    return { xAtMid, slope, mad, inliers: bestInliers.length, meanStep };
  };

  const floorL = walkFloorSide(-1);
  const floorR = walkFloorSide(1);

  // Signal B: Upward-converging sidewall / stair-stringer / baseboard Radon trace from y = refCy upward
  const yBase = refCy;
  const yTopLimit = Math.max(height * 0.10, refTopY - height * 0.58);
  const scanSpanY = yBase - yTopLimit;
  const nStepsY = 26;
  const stepX = Math.max(3, Math.round(width / 170));

  interface ConvergeRay {
    readonly xBase: number;
    readonly slope: number;
    readonly score: number;
    readonly reachFrac: number;
  }

  const scoreConvergingRay = (xBase: number, slope: number, side: -1 | 1): ConvergeRay => {
    const outDir = side;
    const inDir = -side as -1 | 1;
    let sumScore = 0;
    let strongCnt = 0;
    let earlyStrong = 0;
    let validCnt = 0;
    let missStreak = 0;
    let maxReach = 0;

    for (let k = 0; k < nStepsY; k++) {
      const frac = k / (nStepsY - 1);
      const y = yBase - frac * scanSpanY;
      const x = xBase + slope * (y - yBase);
      // Stop once the converging ray approaches image edge or crosses past passage centerline
      if (x < 14 || x > width - 15) break;
      if (side < 0 && x > width * 0.62) break;
      if (side > 0 && x < width * 0.38) break;

      validCnt++;
      // Sample inward vs outward patches (wall/baseboard color contrast) + outward texture (railings/ropes)
      const inA = rgbAt(x + inDir * 4, y);
      const inB = rgbAt(x + inDir * 10, y);
      const inC = rgbAt(x + inDir * 15, y);
      const outA = rgbAt(x + outDir * 4, y);
      const outB = rgbAt(x + outDir * 10, y);
      const outC = rgbAt(x + outDir * 15, y);

      const inM: readonly [number, number, number] = [
        (inA[0] + inB[0] + inC[0]) / 3,
        (inA[1] + inB[1] + inC[1]) / 3,
        (inA[2] + inB[2] + inC[2]) / 3,
      ];
      const outM: readonly [number, number, number] = [
        (outA[0] + outB[0] + outC[0]) / 3,
        (outA[1] + outB[1] + outC[1]) / 3,
        (outA[2] + outB[2] + outC[2]) / 3,
      ];
      const patchDiff = rgbDiff(inM, outM);
      const nearStep = rgbDiff(rgbAt(x + outDir * 3, y), rgbAt(x + inDir * 3, y));
      let wallStep = Math.min(patchDiff, nearStep * 1.35 + 10);

      const outR = outwardRoughness(x + outDir * 2, y, outDir);
      const inR = outwardRoughness(x + inDir * 2, y, inDir);
      let texStep = Math.max(0, outR - inR * 1.35) * 1.45;

      // Reject thin diagonal tile grout lines / narrow floor shadows: a single 2px dark grout
      // inside [x+2..x+14] spikes `outR` to ~25-35 even on a flat open tile floor, yet beyond
      // the grout at [+18..+32 px] the floor returns cleanly to smooth `inM`.
      const xFar1 = x + outDir * 18;
      const xFar2 = x + outDir * 24;
      const xFar3 = x + outDir * 32;
      if (xFar1 >= 4 && xFar1 <= width - 5 && xFar3 >= 4 && xFar3 <= width - 5) {
        const f1 = rgbAt(xFar1, y);
        const f2 = rgbAt(xFar2, y);
        const f3 = rgbAt(xFar3, y);
        const farM: readonly [number, number, number] = [
          (f1[0] + f2[0] + f3[0]) / 3,
          (f1[1] + f2[1] + f3[1]) / 3,
          (f1[2] + f2[2] + f3[2]) / 3,
        ];
        const farR = outwardRoughness(xFar1, y, outDir);
        if (rgbDiff(inM, farM) < 16 && farR < 11) {
          wallStep = 0;
          texStep = 0;
        }
      }

      const eff = Math.max(wallStep, texStep);

      if (eff >= 22) {
        sumScore += Math.tanh(eff / 58) * 100;
        strongCnt++;
        if (k <= 5) earlyStrong++;
        missStreak = 0;
        maxReach = frac;
      } else {
        missStreak++;
        // Stop cleanly once ray hits corridor back wall above the floor baseboard
        if (k >= 4 && missStreak >= 4) break;
      }
    }

    // Require genuine support near the ground-plane baseline (yBase) so rays starting on open floor
    // and only grazing a distant shadow or back wall cannot fire false positives.
    if (strongCnt < 6 || earlyStrong < 2 || maxReach < 0.24 || validCnt < 7) {
      return { xBase, slope, score: 0, reachFrac: 0 };
    }
    const contRatio = strongCnt / Math.max(1, Math.round(maxReach * (nStepsY - 1)) + 1);
    if (contRatio < 0.52) return { xBase, slope, score: 0, reachFrac: 0 };

    const score = (sumScore / nStepsY) * (0.55 + 0.45 * contRatio) * (0.65 + 0.35 * maxReach);
    return { xBase, slope, score, reachFrac: maxReach };
  };

  const leftConvSlopes = [-0.08, -0.14, -0.20, -0.28, -0.36, -0.46, -0.58, -0.72, -0.88, -1.05];
  const rightConvSlopes = [0.08, 0.14, 0.20, 0.28, 0.36, 0.46, 0.58, 0.72, 0.88, 1.05];

  const findConvergingPeaks = (xStart: number, xEnd: number, slopes: readonly number[], side: -1 | 1): ConvergeRay[] => {
    if (xEnd <= xStart) return [];
    const prof: ConvergeRay[] = [];
    for (let x = xStart; x <= xEnd; x += stepX) {
      let best: ConvergeRay = { xBase: x, slope: 0, score: 0, reachFrac: 0 };
      for (const s of slopes) {
        const r = scoreConvergingRay(x, s, side);
        if (r.score > best.score) best = r;
      }
      prof.push(best);
    }
    const rad = Math.max(3, Math.round((width * 0.03) / stepX));
    return prof.filter((p, i) => {
      if (p.score < 14) return false;
      for (let j = Math.max(0, i - rad); j <= Math.min(prof.length - 1, i + rad); j++) {
        if (prof[j]!.score > p.score) return false;
        if (prof[j]!.score === p.score && j < i) return false;
      }
      return true;
    });
  };

  const convLeft = findConvergingPeaks(
    Math.round(width * 0.03),
    Math.round(Math.min(width * 0.75, refMinX - 4)),
    leftConvSlopes,
    -1,
  );
  const convRight = findConvergingPeaks(
    Math.round(Math.max(width * 0.25, refMaxX + 4)),
    Math.round(width * 0.97),
    rightConvSlopes,
    1,
  );

  // Verify that a converging ray without ground-plane `floorL`/`floorR` confirmation actually
  // separates floor from a non-floor boundary at baseline yBase AND stays off-floor past [+18..+32 px]
  // (rejects open single-wall tile floors where a 2px grout line sits near xBase).
  const hasBaselineBoundary = (xBase: number, slope: number, side: -1 | 1): boolean => {
    const outDir = side;
    const inDir = -side as -1 | 1;
    const diffs: number[] = [];
    const farDiffs: number[] = [];
    const farRoughs: number[] = [];
    for (let k = -2; k <= 2; k++) {
      const y = Math.max(6, Math.min(height - 7, yBase + k * refH * 0.18));
      const x = xBase + slope * (y - yBase);
      if (x < 34 || x > width - 35) continue;
      const i1 = rgbAt(x + inDir * 6, y);
      const i2 = rgbAt(x + inDir * 12, y);
      const i3 = rgbAt(x + inDir * 18, y);
      const o1 = rgbAt(x + outDir * 6, y);
      const o2 = rgbAt(x + outDir * 12, y);
      const o3 = rgbAt(x + outDir * 18, y);
      const o4 = rgbAt(x + outDir * 24, y);
      const f1 = rgbAt(x + outDir * 18, y);
      const f2 = rgbAt(x + outDir * 25, y);
      const f3 = rgbAt(x + outDir * 32, y);
      const inM: readonly [number, number, number] = [
        (i1[0] + i2[0] + i3[0]) / 3,
        (i1[1] + i2[1] + i3[1]) / 3,
        (i1[2] + i2[2] + i3[2]) / 3,
      ];
      const outM: readonly [number, number, number] = [
        (o1[0] + o2[0] + o3[0] + o4[0]) / 4,
        (o1[1] + o2[1] + o3[1] + o4[1]) / 4,
        (o1[2] + o2[2] + o3[2] + o4[2]) / 4,
      ];
      const farM: readonly [number, number, number] = [
        (f1[0] + f2[0] + f3[0]) / 3,
        (f1[1] + f2[1] + f3[1]) / 3,
        (f1[2] + f2[2] + f3[2]) / 3,
      ];
      diffs.push(rgbDiff(inM, outM));
      farDiffs.push(rgbDiff(inM, farM));
      farRoughs.push(outwardRoughness(x + outDir * 18, y, outDir));
    }
    if (diffs.length < 3) return false;
    if (medianOf(farDiffs) < 16 && medianOf(farRoughs) < 11) return false;
    return medianOf(diffs) >= 16 || medianOf(farRoughs) >= 12;
  };

  // Case 1 & Case 2: Fuse converging sidewall pairs with exact ground-plane floor/tread endpoints
  interface ConvPair {
    readonly xL: number;
    readonly xR: number;
    readonly sL: number;
    readonly sR: number;
    readonly cm: number;
    readonly score: number;
    readonly bothFloorAgreed: boolean;
  }

  const pairs: ConvPair[] = [];
  for (const L of convLeft) {
    for (const R of convRight) {
      if (R.xBase - L.xBase < width * 0.24) continue;
      // Converging walls must narrow going upward without crossing in the visible corridor/stair span
      const yCheck = yBase - Math.min(L.reachFrac, R.reachFrac) * scanSpanY;
      const xLTop = L.xBase + L.slope * (yCheck - yBase);
      const xRTop = R.xBase + R.slope * (yCheck - yBase);
      if (xRTop - xLTop < width * 0.08) continue;
      if (Math.abs(L.slope + R.slope) > 0.55) continue;

      // Prefer exact ground-plane floor/tread walk endpoints when they agree with the converging rays,
      // AND never let a converging background edge behind a rope/spindle/glass railing override a
      // crisp inner tread boundary (`floorL` / `floorR`).
      const crispFloorL = !!floorL && floorL.inliers >= 6 && floorL.mad <= Math.max(5.0, width * 0.012) && floorL.meanStep >= 24;
      const crispFloorR = !!floorR && floorR.inliers >= 6 && floorR.mad <= Math.max(5.0, width * 0.012) && floorR.meanStep >= 24;
      const agreeL = Boolean(floorL && Math.abs(floorL.xAtMid - L.xBase) <= width * 0.14);
      const agreeR = Boolean(floorR && Math.abs(floorR.xAtMid - R.xBase) <= width * 0.14);
      const clampL = crispFloorL && L.xBase < floorL!.xAtMid - width * 0.04 && refMinX - floorL!.xAtMid >= refW * 0.25;
      const clampR = crispFloorR && R.xBase > floorR!.xAtMid + width * 0.04 && floorR!.xAtMid - refMaxX >= refW * 0.25;
      if (!agreeL && !clampL && !hasBaselineBoundary(L.xBase, L.slope, -1)) continue;
      if (!agreeR && !clampR && !hasBaselineBoundary(R.xBase, R.slope, 1)) continue;
      const xL = agreeL || clampL ? floorL!.xAtMid : L.xBase;
      const xR = agreeR || clampR ? floorR!.xAtMid : R.xBase;
      if (xL < width * 0.02 || xR > width * 0.98 || xR - xL < width * 0.22) continue;

      const cm = measureSpanCm([
        [xL, yBase],
        [xR, yBase],
      ]);
      if (cm === null || cm < 52 || cm > 220) continue;

      const floorBonus = (agreeL ? 1.45 : 0.85) * (agreeR ? 1.45 : 0.85);
      const symBonus = 1 / (1 + Math.abs(L.slope + R.slope) * 2.2);
      pairs.push({
        xL,
        xR,
        sL: L.slope,
        sR: R.slope,
        cm,
        score: Math.sqrt(L.score * R.score) * floorBonus * symBonus,
        bothFloorAgreed: agreeL && agreeR,
      });
    }
  }

  if (pairs.length > 0) {
    pairs.sort((a, b) => b.score - a.score);
    const best = pairs[0]!;
    // When one side lacked ground-plane walk confirmation (e.g. speckled terrazzo landing beside
    // a spindle railing where the converging ray drifted to a background wall), prefer the
    // calibrated 3D flat-landing solver instead.
    if (!best.bothFloorAgreed && landing3D && landing3D.isFlatLanding) {
      return landing3D.result;
    }
    return {
      segment: [
        [Math.round(best.xL * 10) / 10, Math.round(yBase * 10) / 10],
        [Math.round(best.xR * 10) / 10, Math.round(yBase * 10) / 10],
      ],
      spanCm: best.cm,
      leftSlope: best.sL,
      rightSlope: best.sR,
      kind: 'passage',
    };
  }

  // Case 3: Crisp bilateral floor/tread boundaries (e.g., close-up steep stair tread or short hall)
  if (
    floorL &&
    floorR &&
    floorL.inliers >= 5 &&
    floorR.inliers >= 5 &&
    floorL.mad <= Math.max(4.0, width * 0.010) &&
    floorR.mad <= Math.max(4.0, width * 0.010) &&
    floorL.meanStep >= 28 &&
    floorR.meanStep >= 28 &&
    floorL.slope <= 0.06 &&
    floorR.slope >= -0.06 &&
    floorR.xAtMid - floorL.xAtMid >= width * 0.24
  ) {
    const cm = measureSpanCm([
      [floorL.xAtMid, yBase],
      [floorR.xAtMid, yBase],
    ]);
    if (cm !== null && cm >= 52 && cm <= 220) {
      return {
        segment: [
          [Math.round(floorL.xAtMid * 10) / 10, Math.round(yBase * 10) / 10],
          [Math.round(floorR.xAtMid * 10) / 10, Math.round(yBase * 10) / 10],
        ],
        spanCm: cm,
        leftSlope: floorL.slope,
        rightSlope: floorR.slope,
        kind: 'passage',
      };
    }
  }

  // Case 4: Coplanar stair landing fallback (when flat depth was moderate 28..45 cm)
  if (landing3D) {
    return landing3D.result;
  }

  return null;
}
