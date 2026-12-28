import type { Point2D } from '../../types';
import {
  type GroundPlaneContext,
  type Quad,
  sampleRgbAvg,
  sampleRgbBilinear,
  fitLineRansac,
  medianOf,
  orderQuadCW,
} from './imageOps';
import type { PassageSpanResult } from './index';

function rgbDist(a: readonly [number, number, number], b: readonly [number, number, number]): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

export function detectDoorJambSpan(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  refQuad: Quad,
  measureSpanCm: (segment: readonly [Point2D, Point2D]) => number | null,
  groundCtx?: GroundPlaneContext | null,
  scene: 'DOORWAY' | 'ELEVATOR' | 'T_JUNCTION' = 'DOORWAY',
): PassageSpanResult | null {
  if (width < 80 || height < 80 || rgba.length < width * height * 4) return null;

  const hasDist = !!groundCtx && groundCtx.k1 !== 0;
  const q = hasDist ? orderQuadCW(refQuad.map(groundCtx!.undistort)) : orderQuadCW(refQuad);
  const refMinX = Math.min(q[0][0], q[1][0], q[2][0], q[3][0]);
  const refMaxX = Math.max(q[0][0], q[1][0], q[2][0], q[3][0]);
  const refTopY = Math.min(q[0][1], q[1][1], q[2][1], q[3][1]);
  const refBotY = Math.max(q[0][1], q[1][1], q[2][1], q[3][1]);
  const refMidY = (refTopY + refBotY) / 2;
  const refW = Math.max(10, refMaxX - refMinX);
  const refCenterX = (refMinX + refMaxX) / 2;

  // Top two vertices of reference quad (closest to doorway depth, avoids near-edge perspective flare)
  const qByY = [...q].sort((a, b) => a[1] - b[1]);
  const refTopMinX = Math.min(qByY[0]![0], qByY[1]![0]);
  const refTopMaxX = Math.max(qByY[0]![0], qByY[1]![0]);

  const toRaw = (x: number, y: number): Point2D => (hasDist ? groundCtx!.distort([x, y]) : [x, y]);

  let refLatMin = -Infinity;
  let refLatMax = Infinity;
  let hasRefLat = false;
  let fwdSign = 1;
  if (groundCtx) {
    const lats: number[] = [];
    for (const pt of refQuad) {
      const cor = groundCtx.pxToCorridorCm(pt);
      if (cor && Number.isFinite(cor[0])) lats.push(cor[0]);
    }
    if (lats.length === 4) {
      refLatMin = Math.min(...lats);
      refLatMax = Math.max(...lats);
      hasRefLat = true;
    }
    const cRefTop = groundCtx.pxToCorridorCm(toRaw(refCenterX, refTopY));
    const cRefUp = groundCtx.pxToCorridorCm(toRaw(refCenterX, Math.max(4, refTopY - height * 0.05)));
    if (
      cRefTop &&
      cRefUp &&
      Number.isFinite(cRefTop[1]) &&
      Number.isFinite(cRefUp[1]) &&
      cRefUp[1] < cRefTop[1] - 1
    ) {
      fwdSign = -1;
    }
  }

  const sampleAvgAt = hasDist
    ? (x: number, y: number) => {
        const p = groundCtx!.distort([x, y]);
        return sampleRgbAvg(rgba, width, height, p[0], p[1]);
      }
    : (x: number, y: number) => sampleRgbAvg(rgba, width, height, x, y);
  const sampleBilinearAt = hasDist
    ? (x: number, y: number) => {
        const p = groundCtx!.distort([x, y]);
        return sampleRgbBilinear(rgba, width, height, p[0], p[1]);
      }
    : (x: number, y: number) => sampleRgbBilinear(rgba, width, height, x, y);

  const yRef = refTopY;
  const yBotScan = Math.max(height * 0.25, refTopY - height * 0.05);
  const yTopScan = Math.max(height * 0.06, yBotScan - height * 0.50);
  if (yBotScan - yTopScan < height * 0.16) return null;

  const nY = 26;
  const offNear = Math.max(2, Math.round(width * 0.005));
  const offFar = Math.max(5, Math.round(width * 0.014));
  const offSeam = Math.max(offNear + 2, Math.round(width * 0.010));
  const stepX = Math.max(2, Math.round(width / 220));

  const edgeStepAt = (x: number, y: number) => {
    const l1 = sampleAvgAt(x - offNear, y);
    const l2 = sampleAvgAt(x - offFar, y);
    const r1 = sampleAvgAt(x + offNear, y);
    const r2 = sampleAvgAt(x + offFar, y);
    const lR = (l1[0] + l2[0]) * 0.5;
    const lG = (l1[1] + l2[1]) * 0.5;
    const lB = (l1[2] + l2[2]) * 0.5;
    const rR = (r1[0] + r2[0]) * 0.5;
    const rG = (r1[1] + r2[1]) * 0.5;
    const rB = (r1[2] + r2[2]) * 0.5;
    const stepRgb = Math.hypot(rR - lR, rG - lG, rB - lB);
    const nearRgb = Math.hypot(r1[0] - l1[0], r1[1] - l1[1], r1[2] - l1[2]);
    const farRgb = Math.hypot(r2[0] - l2[0], r2[1] - l2[1], r2[2] - l2[2]);
    let eff = Math.min(stepRgb, nearRgb * 1.15, farRgb * 1.25);
    const dLum = 0.299 * rR + 0.587 * rG + 0.114 * rB - (0.299 * lR + 0.587 * lG + 0.114 * lB);
    // Suppress narrow center-split cracks on closed elevator double doors (identical door color
    // just ±offSeam away with a sharp dark trough at x), without crossing narrow casings onto walls.
    if (scene === 'ELEVATOR' && eff >= 18) {
      if (x - offSeam >= 2 && x + offSeam <= width - 3) {
        const ls = sampleAvgAt(x - offSeam, y);
        const rs = sampleAvgAt(x + offSeam, y);
        const seamFlankRgb = rgbDist(ls, rs);
        const mid = sampleAvgAt(x, y);
        const cLum = 0.299 * mid[0] + 0.587 * mid[1] + 0.114 * mid[2];
        const lLum = 0.299 * ls[0] + 0.587 * ls[1] + 0.114 * ls[2];
        const rLum = 0.299 * rs[0] + 0.587 * rs[1] + 0.114 * rs[2];
        const darkNotch = cLum < Math.min(lLum, rLum) - 18;
        if (seamFlankRgb < Math.min(20, eff * 0.28) && darkNotch) {
          eff *= 0.15;
        }
      }
    }
    return { eff, nearRgb, dLum };
  };

  const scoreRay = (x0: number, slope: number) => {
    let strongCount = 0;
    let sumStep = 0;
    let signedLum = 0;
    let valid = 0;
    for (let k = 0; k < nY; k++) {
      const y = yTopScan + (k / (nY - 1)) * (yBotScan - yTopScan);
      const x = x0 + slope * (y - yRef);
      if (x < offFar + 2 || x > width - offFar - 3) continue;
      valid++;
      const { eff, nearRgb, dLum } = edgeStepAt(x, y);
      if (eff >= 19) strongCount++;
      const peaked = 0.65 * eff + 0.35 * nearRgb;
      sumStep += 140 * Math.tanh(peaked / 110);
      signedLum += dLum;
    }
    if (valid < nY * 0.7) {
      return { score: 0, support: 0, meanStep: 0, signedLum: 0 };
    }
    const support = strongCount / valid;
    const meanStep = sumStep / valid;
    return {
      score: support >= 0.58 ? meanStep * support * support : 0,
      support,
      meanStep,
      signedLum: signedLum / valid,
    };
  };

  /** Sub-pixel refinement of a vertical jamb ray using centered bilinear gradient peaks + RANSAC TLS. */
  const refineJambRay = (
    x0Init: number,
    slopeInit: number,
    baseSignedLum: number,
    yEndLimit: number,
    tightRadius = false,
  ): { x0: number; slope: number } => {
    const sign = Math.sign(baseSignedLum);
    const searchR = tightRadius
      ? Math.max(4, Math.round(width * 0.0085))
      : Math.max(5, Math.round(width * 0.011));
    const yLo = Math.max(yTopScan + height * 0.12, Math.min(yBotScan, yEndLimit - 4));
    const nSt = 24;
    const pts: { x: number; y: number; w: number }[] = [];
    for (let k = 0; k < nSt; k++) {
      const y = yTopScan + (k / (nSt - 1)) * (yLo - yTopScan);
      const xPred = x0Init + slopeInit * (y - yRef);
      if (xPred < searchR + 4 || xPred > width - searchR - 5) continue;
      let bestDx = 0;
      let bestSc = -1;
      const scArr = new Float32Array(2 * searchR + 1);
      for (let dx = -searchR; dx <= searchR; dx++) {
        const x = xPred + dx;
        const l1 = sampleBilinearAt(x - 1.2, y);
        const r1 = sampleBilinearAt(x + 1.2, y);
        const l2 = sampleBilinearAt(x - 3.0, y);
        const r2 = sampleBilinearAt(x + 3.0, y);
        const dLum =
          0.299 * (r1[0] + r2[0] - l1[0] - l2[0]) * 0.5 +
          0.587 * (r1[1] + r2[1] - l1[1] - l2[1]) * 0.5 +
          0.114 * (r1[2] + r2[2] - l1[2] - l2[2]) * 0.5;
        if (Math.abs(baseSignedLum) >= 14 && dLum * sign <= 0) {
          scArr[dx + searchR] = 0;
          continue;
        }
        const gNear = rgbDist(r1, l1);
        const gMid = rgbDist(r2, l2);
        const val = (0.7 * gNear + 0.3 * gMid) * (1 - 0.10 * (Math.abs(dx) / searchR));
        scArr[dx + searchR] = val;
        if (val > bestSc) {
          bestSc = val;
          bestDx = dx;
        }
      }
      if (bestSc >= 16) {
        let subDx = bestDx;
        const idx = bestDx + searchR;
        if (idx > 0 && idx < scArr.length - 1) {
          const sl = scArr[idx - 1]!;
          const sc = scArr[idx]!;
          const sr = scArr[idx + 1]!;
          const denom = sl - 2 * sc + sr;
          if (Math.abs(denom) > 1e-4) {
            subDx = bestDx + Math.max(-0.5, Math.min(0.5, (0.5 * (sl - sr)) / denom));
          }
        }
        pts.push({ x: xPred + subDx, y, w: bestSc });
      }
    }
    const line = fitLineRansac(pts, 2.2);
    if (!line || Math.abs(line[0]) < 0.5) return { x0: x0Init, slope: slopeInit };
    const [a, b, c] = line;
    const slope = -b / a;
    const x0 = -(b * yRef + c) / a;
    if (!Number.isFinite(slope) || !Number.isFinite(x0)) return { x0: x0Init, slope: slopeInit };
    if (Math.abs(slope - slopeInit) > 0.08 || Math.abs(x0 - x0Init) > searchR + 3) {
      return { x0: x0Init, slope: slopeInit };
    }
    return { x0, slope };
  };

  interface FootTraceResult {
    readonly yFoot: number;
    readonly isDiagonalReveal: boolean;
    readonly flankExtended: boolean;
  }

  /**
   * Trace a refined vertical jamb ray to locate its true floor termination pixel `yFoot`:
   * 1. Walk downward from yBotScan (or upward if the edge ended above yBotScan) using bilinear step.
   * 2. If the cross-edge dies early because the outer flank switched to a baseboard or dark interior
   *    floor while the solid inward member (casing / half-open door leaf) stays uniform, continue
   *    along the inward flank until it meets the true floor/threshold.
   * 3. On open-doorway / open-cabin back-reveal corners, measure the wall-side transition at dx=1.2
   *    vs dx=3.2 and extrapolate to dx=0 so diagonal floor-reveal junctions never overshoot downward.
   */
  const traceRayFootY = (
    x0: number,
    slope: number,
    baseMeanStep: number,
    baseSignedLum: number,
    side: 'L' | 'R',
  ): FootTraceResult => {
    const sign = Math.sign(baseSignedLum) || 1;
    const outerDir = side === 'L' ? -1 : 1;
    const inwardDir = side === 'L' ? 1 : -1;
    const yMax = Math.min(height - 6, refMidY + height * 0.04);
    const thresh = Math.max(13, baseMeanStep * 0.30);
    const dxFine = Math.max(2, Math.round(width * 0.0045));
    const dFlank = Math.max(3, Math.round(width * 0.007));

    const evalCross = (y: number, dx = dxFine, localSnap = true): boolean => {
      const xPred = x0 + slope * (y - yRef);
      if (xPred < dx + 3 || xPred > width - dx - 4) return false;
      const offsets = localSnap ? [0, -1, 1] : [0];
      for (const ox of offsets) {
        const x = xPred + ox;
        const l1 = sampleBilinearAt(x - dx, y);
        const r1 = sampleBilinearAt(x + dx, y);
        const eff = rgbDist(r1, l1);
        if (eff < thresh) continue;
        const dLum =
          0.299 * (r1[0] - l1[0]) + 0.587 * (r1[1] - l1[1]) + 0.114 * (r1[2] - l1[2]);
        const samePolarity = Math.abs(baseSignedLum) < 14 || dLum * sign > 0;
        if (samePolarity) return true;
        // Allow background polarity flip (e.g. bright upper window/wall -> darker lower room behind
        // glass mullions) when at least one vertical surface flank stays consistent.
        if (hasFlanks && eff >= Math.max(18, thresh * 1.1)) {
          const cOut = side === 'L' ? l1 : r1;
          const cIn = side === 'L' ? r1 : l1;
          if (rgbDist(cOut, flankOut) < 28 || rgbDist(cIn, flankIn) < 24) return true;
        }
      }
      return false;
    };

    // Estimate clean upper-body flank colors (immune to handles/glare via median)
    const outRs: number[] = [], outGs: number[] = [], outBs: number[] = [];
    const inRs: number[] = [], inGs: number[] = [], inBs: number[] = [];
    const inSamples: [number, number, number][] = [];
    let hasFlanks = false;
    let flankOut: [number, number, number] = [0, 0, 0];
    let flankIn: [number, number, number] = [0, 0, 0];
    for (let k = 0; k < 14; k++) {
      const y = yTopScan + (k / 13) * 0.72 * (yBotScan - yTopScan);
      const x = x0 + slope * (y - yRef);
      if (x < dFlank + 3 || x > width - dFlank - 4) continue;
      if (!evalCross(y, dxFine, false)) continue;
      const cOut = sampleBilinearAt(x + outerDir * dFlank, y);
      const cIn = sampleBilinearAt(x + inwardDir * dFlank, y);
      outRs.push(cOut[0]); outGs.push(cOut[1]); outBs.push(cOut[2]);
      inRs.push(cIn[0]); inGs.push(cIn[1]); inBs.push(cIn[2]);
      inSamples.push(cIn);
    }
    hasFlanks = inSamples.length >= 5;
    if (hasFlanks) {
      flankOut = [medianOf(outRs), medianOf(outGs), medianOf(outBs)];
      flankIn = [medianOf(inRs), medianOf(inGs), medianOf(inBs)];
    }
    const flankSpread = hasFlanks
      ? medianOf(inSamples.map((c) => rgbDist(c, flankIn)))
      : 99;
    const flankContrast = hasFlanks ? rgbDist(flankOut, flankIn) : 0;

    // Phase 1: Standard cross-edge walk (immune to 1-2 px floor speckles and tilted tracks)
    let botHits = 0;
    for (const dy of [-8, -4, 0, 4]) {
      if (evalCross(yBotScan + dy, dxFine, false)) botHits++;
    }
    const aliveAtBot =
      botHits >= 2 &&
      (evalCross(yBotScan, dxFine, false) || evalCross(yBotScan - 3, dxFine, false));

    let yCross: number;
    if (aliveAtBot) {
      let lastStrongY = yBotScan;
      let missStreak = 0;
      let recoveryHits = 0;
      for (let y = yBotScan; y <= yMax; y += 1) {
        if (evalCross(y)) {
          if (missStreak >= 2) {
            recoveryHits++;
            if (recoveryHits >= 3) {
              lastStrongY = y;
              missStreak = 0;
              recoveryHits = 0;
            }
          } else {
            lastStrongY = y;
            missStreak = 0;
            recoveryHits = 0;
          }
        } else {
          recoveryHits = 0;
          missStreak++;
          if (missStreak >= 4) break;
        }
      }
      yCross = lastStrongY;
    } else {
      const yUpMin = yTopScan + 0.30 * (yBotScan - yTopScan);
      yCross = yUpMin;
      let hitStreak = 0;
      for (let y = yBotScan; y >= yUpMin; y -= 1) {
        if (evalCross(y, dxFine, false)) {
          hitStreak++;
          if (hitStreak >= 3) {
            yCross = y + 2;
            break;
          }
        } else {
          hitStreak = 0;
        }
      }
    }

    // Phase 2: Baseboard continuity rescue on outer wall->casing edges.
    // Guarded against open-doorway back-reveals & floor continuations by requiring:
    // (a) horizontal baseboard consistency further outward (dOutFar), vetoing diagonal reveal walls;
    // (b) bounded baseboard height (<= 6% image height);
    // (c) clean floor termination jump immediately below lastContY.
    let yFoot = yCross;
    let flankExtended = false;
    if (hasFlanks && flankSpread < 16 && flankContrast >= 30 && yCross < yMax - 4) {
      const dOutFar = Math.max(12, Math.round(width * 0.024));
      let inMatchProbe = 0;
      let outChangedProbe = 0;
      let outFarChangedProbe = 0;
      const outBelowR: number[] = [], outBelowG: number[] = [], outBelowB: number[] = [];
      const outFarSamples: [number, number, number][] = [];
      for (let dy = 3; dy <= 9; dy += 2) {
        const y = Math.min(yMax, yCross + dy);
        const x = x0 + slope * (y - yRef);
        if (x < dOutFar + 3 || x > width - dOutFar - 4) continue;
        const cIn = sampleBilinearAt(x + inwardDir * dFlank, y);
        const cOut = sampleBilinearAt(x + outerDir * dFlank, y);
        const cOutFar = sampleBilinearAt(x + outerDir * dOutFar, y);
        if (rgbDist(cIn, flankIn) < 18) inMatchProbe++;
        if (rgbDist(cOut, flankOut) > 24) {
          outChangedProbe++;
          outBelowR.push(cOut[0]); outBelowG.push(cOut[1]); outBelowB.push(cOut[2]);
        }
        if (rgbDist(cOutFar, flankOut) > 22) {
          outFarChangedProbe++;
          outFarSamples.push(cOutFar);
        }
      }
      if (inMatchProbe >= 3 && outChangedProbe >= 3 && outFarChangedProbe >= 3) {
        const outBelow: [number, number, number] = [
          medianOf(outBelowR),
          medianOf(outBelowG),
          medianOf(outBelowB),
        ];
        const farHorizMatch =
          medianOf(outFarSamples.map((c) => rgbDist(c, outBelow))) < 30;
        if (farHorizMatch) {
          const yBaseMax = Math.min(yMax, yCross + Math.round(height * 0.062));
          let lastContY = yCross;
          let miss = 0;
          for (let y = yCross + 1; y <= yBaseMax; y += 1) {
            const x = x0 + slope * (y - yRef);
            if (x < dFlank + 3 || x > width - dFlank - 4) break;
            const cIn = sampleBilinearAt(x + inwardDir * dFlank, y);
            const cOut = sampleBilinearAt(x + outerDir * dFlank, y);
            const inStillSolid = rgbDist(cIn, flankIn) < 20;
            const mergedIntoFloor = rgbDist(cOut, outBelow) > 24 && rgbDist(cIn, cOut) < 18;
            if (inStillSolid && !mergedIntoFloor) {
              lastContY = y;
              miss = 0;
            } else {
              miss++;
              if (miss >= 4) break;
            }
          }
          // Verify clean floor transition immediately below lastContY
          if (lastContY > yCross + 3 && lastContY < yBaseMax - 1) {
            const yCheck = Math.min(height - 4, lastContY + 5);
            const xCheck = x0 + slope * (yCheck - yRef);
            if (xCheck >= dFlank + 3 && xCheck <= width - dFlank - 4) {
              const cInBelow = sampleBilinearAt(xCheck + inwardDir * dFlank, yCheck);
              const cOutBelow = sampleBilinearAt(xCheck + outerDir * dFlank, yCheck);
              const endedAtFloor =
                rgbDist(cInBelow, flankIn) >= 24 &&
                rgbDist(cOutBelow, outBelow) >= 22 &&
                rgbDist(cInBelow, cOutBelow) < 34;
              if (endedAtFloor) {
                yFoot = lastContY;
                flankExtended = true;
              }
            }
          }
        }
      }
    }

    // Phase 3: Diagonal-reveal zero-offset corner extrapolation.
    // On open doorways / open cabins, the reveal floor line slopes diagonally outward from the back
    // corner, so sampling at outerDir * 3.3 overshoots 7-10 px below the true back corner whereas
    // outerDir * 1.1 hits the floor close to the corner. Flat front jambs have yOuter3 ~= yOuter1.
    let isDiagonalReveal = false;
    if (!flankExtended && hasFlanks && flankContrast >= 35 && yFoot > yTopScan + 16 && yFoot < yMax - 2) {
      const scanWallEnd = (dOut: number): number => {
        const yStart = Math.max(yTopScan + 8, yFoot - 20);
        const yEnd = Math.min(yMax, yFoot + 4);
        let lastWallY = yStart;
        const wallThresh = Math.max(15, baseMeanStep * 0.28);
        for (let y = yStart; y <= yEnd; y += 1) {
          const x = x0 + slope * (y - yRef);
          if (x < dOut + 3 || x > width - dOut - 4) break;
          const cWall = sampleBilinearAt(x + outerDir * dOut, y);
          const cOpen = sampleBilinearAt(x + inwardDir * 2.8, y);
          const step = rgbDist(cOpen, cWall);
          const dLum =
            0.299 * (cOpen[0] - cWall[0]) +
            0.587 * (cOpen[1] - cWall[1]) +
            0.114 * (cOpen[2] - cWall[2]);
          const lumOk =
            Math.abs(baseSignedLum) < 14 ||
            dLum * (side === 'L' ? sign : -sign) > 0;
          if (step >= wallThresh && lumOk && rgbDist(cWall, flankOut) < Math.max(36, flankContrast * 0.42)) {
            lastWallY = y;
          }
        }
        return lastWallY;
      };
      const y1 = scanWallEnd(1.1);
      const y3 = scanWallEnd(3.3);
      const dyReveal = y3 - y1;
      if (dyReveal >= 2.8 && dyReveal <= 16 && y1 >= yFoot - 16 && y1 <= yFoot) {
        isDiagonalReveal = true;
        yFoot = Math.max(yTopScan + 10, y1 - Math.min(4.5, dyReveal * 0.5));
      }
    }

    return { yFoot, isDiagonalReveal, flankExtended };
  };

  const leftSlopes = [
    -0.08, -0.05, -0.02, 0.01, 0.04, 0.07, 0.10, 0.13, 0.16, 0.19, 0.22, 0.25, 0.28, 0.32, 0.36,
  ];
  const rightSlopes = [
    0.08, 0.05, 0.02, -0.01, -0.04, -0.07, -0.10, -0.13, -0.16, -0.19, -0.22, -0.25, -0.28, -0.32, -0.36,
  ];

  interface Peak {
    readonly x: number;
    readonly slope: number;
    readonly score: number;
    readonly meanStep: number;
    readonly signedLum: number;
    readonly rawY: number;
    readonly xFoot: number;
    readonly fwdCm: number | null;
    readonly latCm: number | null;
    readonly isDiagonalReveal: boolean;
    readonly flankExtended: boolean;
  }

  const findPeaks = (xStart: number, xEnd: number, slopes: readonly number[], side: 'L' | 'R'): Peak[] => {
    if (xEnd <= xStart) return [];
    const posProf: { x: number; slope: number; score: number; meanStep: number; signedLum: number }[] = [];
    const negProf: { x: number; slope: number; score: number; meanStep: number; signedLum: number }[] = [];
    for (let x = xStart; x <= xEnd; x += stepX) {
      let bestPos = { x, slope: 0, score: 0, meanStep: 0, signedLum: 0 };
      let bestNeg = { x, slope: 0, score: 0, meanStep: 0, signedLum: 0 };
      for (const s of slopes) {
        const res = scoreRay(x, s);
        if (res.score <= 0) continue;
        if (res.signedLum >= 0) {
          if (res.score > bestPos.score) {
            bestPos = { x, slope: s, score: res.score, meanStep: res.meanStep, signedLum: res.signedLum };
          }
        } else {
          if (res.score > bestNeg.score) {
            bestNeg = { x, slope: s, score: res.score, meanStep: res.meanStep, signedLum: res.signedLum };
          }
        }
      }
      posProf.push(bestPos);
      negProf.push(bestNeg);
    }
    const rad = Math.max(2, Math.round((width * 0.010) / stepX));
    const nms = (profile: typeof posProf) =>
      profile.filter((p, i) => {
        if (p.score < 17) return false;
        for (let j = Math.max(0, i - rad); j <= Math.min(profile.length - 1, i + rad); j++) {
          if (profile[j]!.score > p.score) return false;
          if (profile[j]!.score === p.score && j < i) return false;
        }
        return true;
      });

    // Refine every peak ray BEFORE tracing its foot so discrete slope error never truncates rawY
    const rawMerged = [...nms(posProf), ...nms(negProf)];
    const refinedList: {
      x: number;
      slope: number;
      score: number;
      meanStep: number;
      signedLum: number;
    }[] = [];
    const yMid = (yTopScan + yBotScan) * 0.5;
    const dedupTolPx = Math.max(4, width * 0.008);

    for (const p of rawMerged) {
      const ref = refineJambRay(p.x, p.slope, p.signedLum, yBotScan, true);
      const rescored = scoreRay(ref.x0, ref.slope);
      const useRescored = rescored.score > p.score * 0.85 && rescored.signedLum * p.signedLum > 0;
      const cand = {
        x: ref.x0,
        slope: ref.slope,
        score: useRescored ? Math.max(p.score, rescored.score) : p.score,
        meanStep: useRescored ? Math.max(p.meanStep, rescored.meanStep) : p.meanStep,
        signedLum: useRescored ? rescored.signedLum : p.signedLum,
      };
      const xMidCand = cand.x + cand.slope * (yMid - yRef);
      const dupIdx = refinedList.findIndex((e) => {
        if (e.signedLum * cand.signedLum <= 0) return false;
        const xMidE = e.x + e.slope * (yMid - yRef);
        return Math.abs(xMidE - xMidCand) < dedupTolPx && Math.abs(e.slope - cand.slope) < 0.045;
      });
      if (dupIdx >= 0) {
        if (cand.score > refinedList[dupIdx]!.score) refinedList[dupIdx] = cand;
      } else {
        refinedList.push(cand);
      }
    }

    return refinedList.map((p) => {
      const trace = traceRayFootY(p.x, p.slope, p.meanStep, p.signedLum, side);
      const rawY = trace.yFoot;
      const xFoot = p.x + p.slope * (rawY - yRef);
      const cor = groundCtx?.pxToCorridorCm(toRaw(xFoot, rawY)) ?? null;
      return {
        ...p,
        rawY,
        xFoot,
        latCm: cor ? cor[0] : null,
        fwdCm: cor ? cor[1] : null,
        isDiagonalReveal: trace.isDiagonalReveal,
        flankExtended: trace.flankExtended,
      };
    });
  };

  // Search windows respect perspective foreshortening of off-center reference quads
  const leftSearchMax = Math.round(
    Math.min(
      refCenterX - 6,
      Math.min(width * 0.78, Math.max(refMinX, refTopMinX) + Math.min(refW * 0.35, 28)),
    ),
  );
  const rightSearchMin = Math.round(
    Math.max(
      refCenterX + 6,
      Math.max(width * 0.22, Math.min(refMaxX, refTopMaxX) - Math.min(refW * 0.35, 28)),
    ),
  );

  const leftPeaks = findPeaks(Math.round(width * 0.025), leftSearchMax, leftSlopes, 'L');
  const rightPeaks = findPeaks(rightSearchMin, Math.round(width * 0.975), rightSlopes, 'R');

  const rayLatAtY = (pk: Peak, yTarget: number): number | null => {
    if (!groundCtx) return pk.latCm;
    const xAt = pk.x + pk.slope * (yTarget - yRef);
    const cor = groundCtx.pxToCorridorCm(toRaw(xAt, yTarget));
    return cor ? cor[0] : pk.latCm;
  };

  const maxOuterPeakGapCm = (pk: Peak, all: readonly Peak[], side: 'L' | 'R'): number => {
    let maxGap = 0;
    for (const o of all) {
      if (o === pk) continue;
      if (o.score < pk.score * 0.50) continue;
      // Ignore near-zero-luminance chromatic wall-shadow ripples adjacent to an outer trim
      if (Math.abs(o.signedLum) < 10 && o.meanStep < 32) continue;
      const dxPx = side === 'L' ? pk.xFoot - o.xFoot : o.xFoot - pk.xFoot;
      if (dxPx < width * 0.010 || dxPx > width * 0.18) continue;
      const oLat = rayLatAtY(o, pk.rawY);
      const outCm =
        oLat !== null && pk.latCm !== null
          ? side === 'L'
            ? pk.latCm - oLat
            : oLat - pk.latCm
          : (dxPx / width) * 140;
      if (outCm < 1.8 || outCm > 26) continue;
      if (o.fwdCm !== null && pk.fwdCm !== null && o.fwdCm > pk.fwdCm + 30) continue;
      if (outCm > maxGap) maxGap = outCm;
    }
    return maxGap;
  };

  const hasStrongOuterPeak = (pk: Peak, all: readonly Peak[], side: 'L' | 'R'): boolean =>
    maxOuterPeakGapCm(pk, all, side) >= 1.8;

  const samplePanelAndOpeningColors = (
    innerPk: Peak,
    outerPk: Peak,
    side: 'L' | 'R',
  ): { medBand: [number, number, number]; medOpen: [number, number, number]; dist: number } | null => {
    const inDir = side === 'L' ? 1 : -1;
    const dIn = Math.max(4, Math.round(width * 0.012));
    const bandSamples: [number, number, number][] = [];
    const innerSamples: [number, number, number][] = [];
    const nS = 10;
    for (let k = 0; k < nS; k++) {
      const y = yTopScan + ((k + 0.5) / nS) * (yBotScan - yTopScan);
      const xIn = innerPk.x + innerPk.slope * (y - yRef);
      const xOut = outerPk.x + outerPk.slope * (y - yRef);
      const xBand = (xIn + xOut) * 0.5;
      const xOpen = xIn + inDir * dIn;
      if (xBand < 4 || xBand > width - 5 || xOpen < 4 || xOpen > width - 5) continue;
      bandSamples.push(sampleAvgAt(xBand, y));
      innerSamples.push(sampleAvgAt(xOpen, y));
    }
    if (bandSamples.length < 5) return null;
    const medBand: [number, number, number] = [
      medianOf(bandSamples.map((c) => c[0])),
      medianOf(bandSamples.map((c) => c[1])),
      medianOf(bandSamples.map((c) => c[2])),
    ];
    const medOpen: [number, number, number] = [
      medianOf(innerSamples.map((c) => c[0])),
      medianOf(innerSamples.map((c) => c[1])),
      medianOf(innerSamples.map((c) => c[2])),
    ];
    return { medBand, medOpen, dist: rgbDist(medBand, medOpen) };
  };

  const isReturnPanelDistinctFromOpening = (innerPk: Peak, outerPk: Peak, side: 'L' | 'R'): boolean => {
    const s = samplePanelAndOpeningColors(innerPk, outerPk, side);
    return s !== null && s.dist >= 24;
  };

  const hasSymmetricDistinctCasingBands = (
    pL: Peak,
    cL: Peak,
    pR: Peak,
    cR: Peak,
    minDist = 28,
  ): boolean => {
    const sL = samplePanelAndOpeningColors(pL, cL, 'L');
    const sR = samplePanelAndOpeningColors(pR, cR, 'R');
    if (!sL || !sR) return false;
    return sL.dist >= minDist && sR.dist >= minDist && rgbDist(sL.medBand, sR.medBand) <= 52;
  };

  interface PairCand {
    readonly L: Peak;
    readonly R: Peak;
    readonly xL: number;
    readonly xR: number;
    readonly yFootL: number;
    readonly yFootR: number;
    readonly cm: number;
    readonly pairScore: number;
    readonly depthGapCm: number;
    readonly yGapPx: number;
    readonly oppositePolarity: boolean;
  }

  const minPxSpan = Math.max(22, width * 0.08);
  const minSpanCm = scene === 'ELEVATOR' ? 58 : 50;
  const maxSpanCm = scene === 'ELEVATOR' ? 175 : 185;
  const yMinClamp = refTopY - height * 0.14;
  const yMaxClamp = refMidY + height * 0.04;

  const allValidPairs: PairCand[] = [];
  for (const L of leftPeaks) {
    for (const R of rightPeaks) {
      if (R.x - L.x < minPxSpan) continue;
      if (L.xFoot >= refCenterX - 4 || R.xFoot <= refCenterX + 4) continue;
      if (hasRefLat && L.latCm !== null && R.latCm !== null) {
        if (L.latCm > refLatMin + 5.0 || R.latCm < refLatMax - 5.0) continue;
      } else {
        if (L.xFoot > Math.max(refMinX, refTopMinX) + 18 || R.xFoot < Math.min(refMaxX, refTopMaxX) - 18) {
          continue;
        }
      }
      if (L.slope - R.slope < -0.04) continue;
      if (Math.abs(L.slope + R.slope) > 0.34) continue;

      const yGapPx = Math.abs(L.rawY - R.rawY);
      if (yGapPx > height * 0.14) continue;

      const yFootL = Math.max(yMinClamp, Math.min(yMaxClamp, L.rawY));
      const yFootR = Math.max(yMinClamp, Math.min(yMaxClamp, R.rawY));
      const xL = L.x + L.slope * (yFootL - yRef);
      const xR = R.x + R.slope * (yFootR - yRef);
      if (xL < width * 0.01 || xR > width * 0.99 || xR - xL < minPxSpan) continue;

      const depthGapCm =
        L.fwdCm !== null && R.fwdCm !== null ? Math.abs(L.fwdCm - R.fwdCm) : (yGapPx / height) * 350;
      if (depthGapCm > 50) continue;

      const pointL = toRaw(xL, yFootL);
      const pointR = toRaw(xR, yFootR);
      let cm: number | null = null;
      if (groundCtx) {
        const cL = groundCtx.pxToCorridorCm(pointL);
        const cR = groundCtx.pxToCorridorCm(pointR);
        if (cL && cR && Number.isFinite(cL[0]) && Number.isFinite(cR[0])) {
          cm = Math.hypot(cR[0] - cL[0], cR[1] - cL[1]);
        }
      } else {
        cm = measureSpanCm([pointL, pointR]);
      }
      if (cm === null || cm < minSpanCm || cm > maxSpanCm) continue;

      const oppositePolarity = L.signedLum * R.signedLum < -60;
      const polarityBonus = oppositePolarity ? 1.55 : 0.85;
      const tiltSym = 1 / (1 + Math.abs(L.slope + R.slope) * 4.5);
      const centerSym = 1 - Math.abs((xL + xR) / (2 * width) - 0.5) * 0.32;
      const coplanarBonus = 1 / (1 + (depthGapCm / 26) ** 2);
      allValidPairs.push({
        L,
        R,
        xL,
        xR,
        yFootL,
        yFootR,
        cm,
        depthGapCm,
        yGapPx,
        oppositePolarity,
        pairScore: Math.sqrt(L.score * R.score) * polarityBonus * tiltSym * centerSym * coplanarBonus,
      });
    }
  }
  if (allValidPairs.length === 0) return null;

  // Elevator openings are structurally symmetric (opposite L/R polarity); filter out mismatched
  // outer+inner and mirror-stripe pairs whenever valid opposite-polarity pairs exist.
  const oppPairs = allValidPairs.filter((p) => p.oppositePolarity);
  const validPairs = scene === 'ELEVATOR' && oppPairs.length > 0 ? oppPairs : allValidPairs;

  validPairs.sort((a, b) => b.pairScore - a.pairScore);
  let chosen = validPairs[0]!;

  // Remember outer-casing front threshold depth in case an open-reveal inner pair needs
  // front-threshold re-projection to pass homography extrapolation uncertainty bounds.
  let frontAnchorFwdL: number | null = !chosen.L.isDiagonalReveal ? chosen.L.fwdCm : null;
  let frontAnchorFwdR: number | null = !chosen.R.isDiagonalReveal ? chosen.R.fwdCm : null;

  // Stage 1: Step inward from outer casing to true symmetric inner jamb (supports both opposite-polarity
  // dark-frame -> bright-opening AND symmetric step-down light-wall -> casing -> darker reveal).
  const computeInsets = (base: PairCand, p: PairCand) => {
    const insetPxL = p.xL - base.xL;
    const insetPxR = base.xR - p.xR;
    const baseLatLAtP = rayLatAtY(base.L, p.L.rawY);
    const baseLatRAtP = rayLatAtY(base.R, p.R.rawY);
    const insetCmL =
      p.L.latCm !== null && baseLatLAtP !== null ? p.L.latCm - baseLatLAtP : (insetPxL / width) * 140;
    const insetCmR =
      p.R.latCm !== null && baseLatRAtP !== null ? baseLatRAtP - p.R.latCm : (insetPxR / width) * 140;
    return { insetPxL, insetPxR, insetCmL, insetCmR };
  };

  for (let pass = 0; pass < 2; pass++) {
    const outerGapL = maxOuterPeakGapCm(chosen.L, leftPeaks, 'L');
    const outerGapR = maxOuterPeakGapCm(chosen.R, rightPeaks, 'R');
    const chosenHasOuterL = outerGapL >= 1.8;
    const chosenHasOuterR = outerGapR >= 1.8;
    const bothAlreadyInner = chosenHasOuterL && chosenHasOuterR;
    const maxStepCm = scene === 'ELEVATOR' && bothAlreadyInner ? 7.5 : 26;

    let bestInward: PairCand | null = null;
    for (const p of validPairs) {
      if (p === chosen) continue;
      const { insetPxL, insetPxR, insetCmL, insetCmR } = computeInsets(chosen, p);
      const strictlyNarrower =
        p.xL >= chosen.xL - 6 &&
        p.xR <= chosen.xR + 6 &&
        p.xR - p.xL < chosen.xR - chosen.xL - width * 0.010;
      if (!strictlyNarrower) continue;

      const movedL = insetPxL > width * 0.005 && insetCmL >= 1.8;
      const movedR = insetPxR > width * 0.005 && insetCmR >= 1.8;
      const sameL = Math.abs(insetPxL) <= width * 0.015;
      const sameR = Math.abs(insetPxR) <= width * 0.015;
      if (!(movedL || sameL) || !(movedR || sameR) || !(movedL || movedR)) continue;

      const symmetricStep = movedL && movedR;
      const oppPolL = movedL && p.L.signedLum * chosen.L.signedLum < 0;
      const oppPolR = movedR && p.R.signedLum * chosen.R.signedLum < 0;

      const deltaFwdL =
        p.L.fwdCm !== null && chosen.L.fwdCm !== null ? (p.L.fwdCm - chosen.L.fwdCm) * fwdSign : 0;
      const deltaFwdR =
        p.R.fwdCm !== null && chosen.R.fwdCm !== null ? (p.R.fwdCm - chosen.R.fwdCm) * fwdSign : 0;
      const groundInsetCmL =
        p.L.latCm !== null && chosen.L.latCm !== null ? p.L.latCm - chosen.L.latCm : insetCmL;
      const groundInsetCmR =
        p.R.latCm !== null && chosen.R.latCm !== null ? chosen.R.latCm - p.R.latCm : insetCmR;

      // Deep recessed elevator/doorway casing (e.g. multi-bevel bronze/titanium front frame):
      // front ornamental molding may have both + and - bevel lines (so polarity may or may not flip),
      // yet the true inner door opening sits BOTH symmetrically inward AND physically deeper in the recess
      // behind distinct return-wall panels on both sides.
      const symmetricRecessStep =
        symmetricStep &&
        p.oppositePolarity &&
        insetCmL >= 4.5 &&
        insetCmR >= 4.5 &&
        insetCmL <= 26 &&
        insetCmR <= 26 &&
        deltaFwdL >= 8 &&
        deltaFwdR >= 8 &&
        deltaFwdL <= 44 &&
        deltaFwdR <= 44 &&
        p.L.rawY < chosen.L.rawY - height * 0.018 &&
        p.R.rawY < chosen.R.rawY - height * 0.018 &&
        p.pairScore >= chosen.pairScore * 0.52 &&
        ((oppPolL && oppPolR) ||
          (isReturnPanelDistinctFromOpening(p.L, chosen.L, 'L') &&
            isReturnPanelDistinctFromOpening(p.R, chosen.R, 'R')));

      // Flat/shallow multi-bevel casing (e.g. wide titanium/dark elevator trim with a narrow 2-4.5 cm
      // outer molding groove): outer lip triggered chosenHasOuter, yet a symmetric opposite-polarity
      // inner door opening sits behind matched solid casing bands distinct from the door leaf.
      // Mirror-steel door reflections fail both outerGap<=4.5 (real casing is wider) and distinct-band color match.
      const shallowMultiTrimStep =
        symmetricStep &&
        p.oppositePolarity &&
        outerGapL <= 4.8 &&
        outerGapR <= 4.8 &&
        insetCmL >= 4.5 &&
        insetCmR >= 4.5 &&
        insetCmL <= 22 &&
        insetCmR <= 22 &&
        Math.abs(insetCmL - insetCmR) <= 6.5 &&
        Math.abs(deltaFwdL) <= 32 &&
        Math.abs(deltaFwdR) <= 32 &&
        p.L.score >= Math.max(42, chosen.L.score * 0.50) &&
        p.R.score >= Math.max(42, chosen.R.score * 0.50) &&
        p.pairScore >= chosen.pairScore * 0.52 &&
        hasSymmetricDistinctCasingBands(p.L, chosen.L, p.R, chosen.R, 28);

      const symmetricCasingStep = symmetricRecessStep || shallowMultiTrimStep;

      // Asymmetric casing repair (ELEVATOR only): one side is already at the inner jamb (has a wide
      // >= 7.5 cm outer casing outside it) while the other side is stuck on a front outer trim groove
      // (< 6 cm outer lip), and a strong opposite-polarity inner jamb sits behind a solid return panel.
      const asymRepairL =
        scene === 'ELEVATOR' &&
        !symmetricStep &&
        movedL &&
        sameR &&
        p.oppositePolarity &&
        outerGapR >= 7.5 &&
        outerGapL < 6.0 &&
        insetCmL >= 6.5 &&
        insetCmL <= 25 &&
        Math.abs(insetCmL - outerGapR) <= 13 &&
        p.L.score >= Math.max(48, chosen.L.score * 0.50) &&
        (Math.abs(p.L.signedLum) >= 18 || p.L.meanStep >= 38) &&
        Math.abs(deltaFwdL) <= 38 &&
        p.depthGapCm <= Math.max(24, chosen.depthGapCm + 12) &&
        p.pairScore >= chosen.pairScore * 0.52 &&
        isReturnPanelDistinctFromOpening(p.L, chosen.L, 'L');
      const asymRepairR =
        scene === 'ELEVATOR' &&
        !symmetricStep &&
        movedR &&
        sameL &&
        p.oppositePolarity &&
        outerGapL >= 7.5 &&
        outerGapR < 6.0 &&
        insetCmR >= 6.5 &&
        insetCmR <= 25 &&
        Math.abs(insetCmR - outerGapL) <= 13 &&
        p.R.score >= Math.max(48, chosen.R.score * 0.50) &&
        (Math.abs(p.R.signedLum) >= 18 || p.R.meanStep >= 38) &&
        Math.abs(deltaFwdR) <= 38 &&
        p.depthGapCm <= Math.max(24, chosen.depthGapCm + 12) &&
        p.pairScore >= chosen.pairScore * 0.52 &&
        isReturnPanelDistinctFromOpening(p.R, chosen.R, 'R');
      const asymRepairStep = asymRepairL || asymRepairR;

      const effMaxStepCm = symmetricCasingStep || asymRepairStep ? 26 : maxStepCm;
      if (insetCmL > effMaxStepCm || insetCmR > effMaxStepCm) continue;

      // Same-polarity step-down (wall -> casing -> darker inner reveal) is symmetric on both sides
      const monoStepL =
        symmetricStep &&
        movedL &&
        !oppPolL &&
        !chosenHasOuterL &&
        insetCmL <= 20 &&
        p.L.rawY >= chosen.L.rawY - height * 0.025;
      const monoStepR =
        symmetricStep &&
        movedR &&
        !oppPolR &&
        !chosenHasOuterR &&
        insetCmR <= 20 &&
        p.R.rawY >= chosen.R.rawY - height * 0.025;

      const validStepL = sameL || oppPolL || monoStepL || symmetricCasingStep || asymRepairL;
      const validStepR = sameR || oppPolR || monoStepR || symmetricCasingStep || asymRepairR;
      if (!validStepL || !validStepR) continue;

      // On elevators, never allow a single-sided step into an already-inner side or mismatched polarity
      if (scene === 'ELEVATOR') {
        if (!p.oppositePolarity) continue;
        if (
          !symmetricStep &&
          !asymRepairStep &&
          ((movedL && chosenHasOuterL && insetCmL > 7.5) || (movedR && chosenHasOuterR && insetCmR > 7.5))
        ) {
          continue;
        }
      }

      // Per-side depth & ground-plane lateral comparison (immune to camera yaw between L and R!):
      // allow stepping from outer casing to inner back-reveal (~14-32 cm), and allow an
      // already-inner front bevel to step straight back along the SAME vertical reveal wall
      // (ground lateral shift <= 4.5 cm), while blocking lateral/deep jumps off a half-open
      // door leaf into its rear edge.
      const maxDeltaFwd = symmetricRecessStep ? 44 : symmetricStep ? 38 : 32;
      if (movedL && !symmetricCasingStep && !asymRepairL) {
        if (deltaFwdL > maxDeltaFwd) continue;
        if (chosenHasOuterL && (groundInsetCmL > 4.5 || deltaFwdL > 26)) continue;
      }
      if (movedR && !symmetricCasingStep && !asymRepairR) {
        if (deltaFwdR > maxDeltaFwd) continue;
        if (chosenHasOuterR && (groundInsetCmR > 4.5 || deltaFwdR > 26)) continue;
      }

      // On non-symmetric doorway steps into same L/R polarity (e.g. one side is a bright half-open
      // door leaf while the other side steps off an outer casing to its opposite-polarity reveal),
      // require stepping off an outer edge with strong contrast; allow lower pairScore ratio since
      // pairing a front door leaf with an opposite back-reveal loses both polarity & coplanar bonuses.
      let leafRevealStep = false;
      if (!p.oppositePolarity) {
        const steppedPeak = movedL ? p.L : p.R;
        const basePeak = movedL ? chosen.L : chosen.R;
        const steppedHasOuter = movedL ? chosenHasOuterL : chosenHasOuterR;
        const steppedDeltaFwd = movedL ? deltaFwdL : deltaFwdR;
        if (symmetricStep) continue;
        if (steppedPeak.score < Math.max(38, basePeak.score * 0.40)) continue;
        if (movedL && !oppPolL) continue;
        if (movedR && !oppPolR) continue;
        if (steppedHasOuter && steppedDeltaFwd > 14) continue;
        if (!steppedHasOuter && steppedPeak.score >= Math.max(55, basePeak.score * 0.55)) {
          leafRevealStep = true;
        }
      }

      // Prevent a second-pass jump into weak interior clutter when both sides are already inner jambs
      const minRatio = symmetricStep
        ? oppPolL && oppPolR
          ? 0.22
          : 0.20
        : bothAlreadyInner
          ? 0.42
          : leafRevealStep
            ? 0.14
            : 0.30;
      if (p.pairScore < chosen.pairScore * minRatio) continue;

      // Among valid inward steps, prefer symmetric inner-opening pairs over one-sided partial steps
      if (
        !bestInward ||
        (symmetricStep && !(bestInward.xL > chosen.xL + width * 0.005 && bestInward.xR < chosen.xR - width * 0.005)) ||
        (symmetricStep ===
          (bestInward.xL > chosen.xL + width * 0.005 && bestInward.xR < chosen.xR - width * 0.005) &&
          p.pairScore > bestInward.pairScore)
      ) {
        bestInward = p;
      }
    }
    if (!bestInward) break;
    if (frontAnchorFwdL === null && !chosen.L.isDiagonalReveal && chosen.L.fwdCm !== null) {
      frontAnchorFwdL = chosen.L.fwdCm;
    }
    if (frontAnchorFwdR === null && !chosen.R.isDiagonalReveal && chosen.R.fwdCm !== null) {
      frontAnchorFwdR = chosen.R.fwdCm;
    }
    chosen = bestInward;
  }

  // Stage 2 (DOORWAY only): Check for a protruding half-open door leaf INSIDE the chosen inner jamb
  // on ONE side:
  // (A) Front vertical leaf edge reaching the front threshold (opposite polarity to jamb reveal);
  // (B) Inward-swinging dark leaf whose front edge is partially masked by lower wainscoting/shadow,
  //     confirmed by BOTH an opposite-polarity upper front face AND a deeper same-polarity rear edge.
  let pickedLeaf = false;
  if (scene === 'DOORWAY') {
    let bestLeaf: PairCand | null = null;
    for (const p of allValidPairs) {
      if (p === chosen) continue;
      const { insetPxL, insetPxR, insetCmL, insetCmR } = computeInsets(chosen, p);
      const movedL = insetPxL > width * 0.008 && insetCmL >= 4.0 && insetCmL <= 20;
      const movedR = insetPxR > width * 0.008 && insetCmR >= 4.0 && insetCmR <= 20;
      const sameL = Math.abs(insetPxL) <= width * 0.012;
      const sameR = Math.abs(insetPxR) <= width * 0.012;
      if (!((movedL && sameR) || (movedR && sameL))) continue;

      const leafPeak = movedL ? p.L : p.R;
      const jambPeak = movedL ? chosen.L : chosen.R;
      // Front edge of a half-open door leaf flips polarity relative to the jamb reveal behind it,
      // has strong vertical contrast, and reaches forward to the front threshold (NEVER deeper!).
      if (leafPeak.signedLum * jambPeak.signedLum >= 0) continue;
      if (leafPeak.score < Math.max(40, jambPeak.score * 0.38)) continue;
      const leafDeltaFwd =
        leafPeak.fwdCm !== null && jambPeak.fwdCm !== null ? (leafPeak.fwdCm - jambPeak.fwdCm) * fwdSign : 0;
      if (leafDeltaFwd > 10) continue;
      if (leafPeak.rawY < jambPeak.rawY - height * 0.015 && !leafPeak.flankExtended) continue;
      if (!bestLeaf || leafPeak.score > (movedL ? bestLeaf.L.score : bestLeaf.R.score)) {
        bestLeaf = p;
      }
    }
    if (bestLeaf) {
      chosen = bestLeaf;
      pickedLeaf = true;
    } else if (chosen.oppositePolarity && chosen.L.isDiagonalReveal && chosen.R.isDiagonalReveal) {
      const yMidCheck = (yTopScan + yBotScan) * 0.5;
      const hasInwardRearLeaf = (side: 'L' | 'R') => {
        const jamb = side === 'L' ? chosen.L : chosen.R;
        const sidePeaks = side === 'L' ? leftPeaks : rightPeaks;
        const xJambMid = jamb.x + jamb.slope * (yMidCheck - yRef);
        let bestRear: PairCand | null = null;
        for (const p of allValidPairs) {
          if (p === chosen) continue;
          const { insetPxL, insetPxR } = computeInsets(chosen, p);
          const isThisSide =
            side === 'L'
              ? insetPxL > width * 0.015 && Math.abs(insetPxR) <= width * 0.012
              : insetPxR > width * 0.015 && Math.abs(insetPxL) <= width * 0.012;
          if (!isThisSide) continue;
          const rear = side === 'L' ? p.L : p.R;
          if (rear.signedLum * jamb.signedLum <= 0) continue;
          if (rear.score < Math.max(36, jamb.score * 0.35)) continue;
          const gInset =
            rear.latCm !== null && jamb.latCm !== null
              ? side === 'L'
                ? rear.latCm - jamb.latCm
                : jamb.latCm - rear.latCm
              : 0;
          const dFwd =
            rear.fwdCm !== null && jamb.fwdCm !== null ? (rear.fwdCm - jamb.fwdCm) * fwdSign : 0;
          if (gInset < 5.0 || gInset > 22.0 || dFwd < 14 || dFwd > 48) continue;
          const xRearMid = rear.x + rear.slope * (yMidCheck - yRef);
          const hasUpperFrontFace = sidePeaks.some((fp) => {
            if (fp === jamb || fp === rear) return false;
            if (fp.signedLum * jamb.signedLum >= 0) return false;
            if (fp.score < 35) return false;
            const xFpMid = fp.x + fp.slope * (yMidCheck - yRef);
            return side === 'L'
              ? xFpMid > xJambMid + 2 && xFpMid < xRearMid - 4
              : xFpMid < xJambMid - 2 && xFpMid > xRearMid + 4;
          });
          if (!hasUpperFrontFace) continue;
          if (!bestRear || rear.score > (side === 'L' ? bestRear.L.score : bestRear.R.score)) {
            bestRear = p;
          }
        }
        return bestRear;
      };
      const rearL = hasInwardRearLeaf('L');
      const rearR = hasInwardRearLeaf('R');
      if (rearL && !rearR) {
        chosen = rearL;
        pickedLeaf = true;
      } else if (rearR && !rearL) {
        chosen = rearR;
        pickedLeaf = true;
      }
    }
  }

  // When a noisy reference quad yields an inverted depth gradient (∂fwd/∂y > 0 above the ref),
  // measuring at a recessed back-reveal shrinks cm/px instead of expanding it; prefer the symmetric
  // front-threshold inner bevel pair right at the ref plane whenever present inside outer casings.
  if (fwdSign < 0 && !pickedLeaf && chosen.L.isDiagonalReveal && chosen.R.isDiagonalReveal) {
    let bestFrontBevel: PairCand | null = null;
    for (const p of validPairs) {
      if (p === chosen || !p.oppositePolarity) continue;
      if (p.L.rawY < chosen.L.rawY + height * 0.025 || p.R.rawY < chosen.R.rawY + height * 0.025) {
        continue;
      }
      const dxL = chosen.xL - p.xL;
      const dxR = p.xR - chosen.xR;
      if (dxL < 3 || dxL > width * 0.08 || dxR < 3 || dxR > width * 0.08) continue;
      if (!hasStrongOuterPeak(p.L, leftPeaks, 'L') || !hasStrongOuterPeak(p.R, rightPeaks, 'R')) {
        continue;
      }
      if (!bestFrontBevel || p.pairScore > bestFrontBevel.pairScore) {
        bestFrontBevel = p;
      }
    }
    if (bestFrontBevel) {
      chosen = bestFrontBevel;
    }
  }

  // Final sub-pixel ray polish & foot trace
  const refL = refineJambRay(chosen.L.x, chosen.L.slope, chosen.L.signedLum, chosen.L.rawY, true);
  const refR = refineJambRay(chosen.R.x, chosen.R.slope, chosen.R.signedLum, chosen.R.rawY, true);
  const footL = traceRayFootY(refL.x0, refL.slope, chosen.L.meanStep, chosen.L.signedLum, 'L');
  const footR = traceRayFootY(refR.x0, refR.slope, chosen.R.meanStep, chosen.R.signedLum, 'R');

  const yL = Math.max(yMinClamp, Math.min(yMaxClamp, footL.yFoot));
  const yR = Math.max(yMinClamp, Math.min(yMaxClamp, footR.yFoot));
  const xL = refL.x0 + refL.slope * (yL - yRef);
  const xR = refR.x0 + refR.slope * (yR - yRef);
  let pointL = toRaw(xL, yL);
  let pointR = toRaw(xR, yR);

  const corridorFloorToPx = (latCm: number, fwdCm: number): Point2D | null => {
    if (!groundCtx) return null;
    const ox = groundCtx.originCm[0] + latCm * groundCtx.rightDirCm[0] + fwdCm * groundCtx.fwdDirCm[0];
    const oy = groundCtx.originCm[1] + latCm * groundCtx.rightDirCm[1] + fwdCm * groundCtx.fwdDirCm[1];
    const H = groundCtx.H_cmToPx;
    const den = H[2][0] * ox + H[2][1] * oy + H[2][2];
    if (Number.isFinite(den) && Math.abs(den) > 1e-8) {
      const u = (H[0][0] * ox + H[0][1] * oy + H[0][2]) / den;
      const v = (H[1][0] * ox + H[1][1] * oy + H[1][2]) / den;
      const raw = groundCtx.distort([u, v]);
      if (Number.isFinite(raw[0]) && Number.isFinite(raw[1])) return raw;
    }
    return groundCtx.corridor3DToPx(latCm, fwdCm, 0);
  };

  // On DOORWAY only: if ONE side landed on a recessed back-reveal while the OTHER side is at a
  // different depth (half-open door leaf + opposite jamb), project onto their common nearer depth
  // so we measure perpendicular clear width without flattening genuinely yawed flat doorways.
  if (scene === 'DOORWAY' && groundCtx) {
    const corL = groundCtx.pxToCorridorCm(pointL);
    const corR = groundCtx.pxToCorridorCm(pointR);
    const asymmetricReveal = footL.isDiagonalReveal !== footR.isDiagonalReveal || pickedLeaf;
    if (
      corL &&
      corR &&
      asymmetricReveal &&
      Math.abs(corL[1] - corR[1]) > 16 &&
      Math.abs(corL[1] - corR[1]) < 55
    ) {
      const commonFwd = fwdSign >= 0 ? Math.min(corL[1], corR[1]) : Math.max(corL[1], corR[1]);
      const pLFixed = corridorFloorToPx(corL[0], commonFwd);
      const pRFixed = corridorFloorToPx(corR[0], commonFwd);
      if (pLFixed && pRFixed) {
        pointL = pLFixed;
        pointR = pRFixed;
      }
    }
  }

  let refinedCm =
    xL < refCenterX && xR > refCenterX && xR - xL >= minPxSpan ? measureSpanCm([pointL, pointR]) : null;

  // If a true recessed inner pair failed calibration stability (e.g. slightly higher extrapolation
  // uncertainty behind the front casing), re-project its lateral width onto the front threshold
  // plane anchored by the outer casing feet and re-validate.
  if (
    refinedCm === null &&
    groundCtx &&
    frontAnchorFwdL !== null &&
    frontAnchorFwdR !== null
  ) {
    const corL = groundCtx.pxToCorridorCm(pointL);
    const corR = groundCtx.pxToCorridorCm(pointR);
    if (
      corL &&
      corR &&
      corL[1] - frontAnchorFwdL >= 4 &&
      corL[1] - frontAnchorFwdL <= 42 &&
      corR[1] - frontAnchorFwdR >= 4 &&
      corR[1] - frontAnchorFwdR <= 42
    ) {
      const pLFront = corridorFloorToPx(corL[0], frontAnchorFwdL);
      const pRFront = corridorFloorToPx(corR[0], frontAnchorFwdR);
      if (pLFront && pRFront) {
        const frontCm = measureSpanCm([pLFront, pRFront]);
        if (frontCm !== null && frontCm >= minSpanCm && frontCm <= maxSpanCm) {
          pointL = pLFront;
          pointR = pRFront;
          refinedCm = frontCm;
        }
      }
    }
  }

  if (refinedCm !== null && refinedCm >= minSpanCm && refinedCm <= maxSpanCm) {
    return {
      segment: [
        [Math.round(pointL[0] * 10) / 10, Math.round(pointL[1] * 10) / 10],
        [Math.round(pointR[0] * 10) / 10, Math.round(pointR[1] * 10) / 10],
      ],
      spanCm: refinedCm,
      leftSlope: refL.slope,
      rightSlope: refR.slope,
      kind: 'jamb',
    };
  }

  const left = toRaw(chosen.xL, chosen.yFootL);
  const right = toRaw(chosen.xR, chosen.yFootR);
  const fallbackCm = measureSpanCm([left, right]);
  if (fallbackCm === null || fallbackCm < minSpanCm || fallbackCm > maxSpanCm) return null;
  return {
    segment: [
      [Math.round(left[0] * 10) / 10, Math.round(left[1] * 10) / 10],
      [Math.round(right[0] * 10) / 10, Math.round(right[1] * 10) / 10],
    ],
    spanCm: fallbackCm,
    leftSlope: chosen.L.slope,
    rightSlope: chosen.R.slope,
    kind: 'jamb',
  };
}
