import type { PhotoCalibrationInput, Point2D } from '../types';

export type Quad = readonly [Point2D, Point2D, Point2D, Point2D];
export type Roi = { x: number; y: number; w: number; h: number };

export interface QuadDetectorDeps {
  readonly solvePlanarHomography: (
    srcPts: readonly Point2D[],
    dstPts: readonly Point2D[],
  ) => readonly (readonly number[])[];
  readonly normalizeQuad: (pts: readonly Point2D[]) => unknown;
  readonly snapQuadInRoi: (
    rgba: Uint8ClampedArray | Uint8Array,
    width: number,
    height: number,
    roi: Roi,
  ) => Quad | null;
}

const UNIT_SQUARE: Quad = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
];

const dist = (a: Point2D, b: Point2D) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const cross = (a: Point2D, b: Point2D, c: Point2D) =>
  (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);

function quadAreaPx(q: Quad): number {
  return Math.abs(cross(q[0], q[1], q[2]) + cross(q[0], q[2], q[3])) / 2;
}

/** Order 4 convex points clockwise starting from top-left (min x + y). */
function orderQuadCW(pts: readonly Point2D[]): Quad {
  const cx = (pts[0]![0] + pts[1]![0] + pts[2]![0] + pts[3]![0]) / 4;
  const cy = (pts[0]![1] + pts[1]![1] + pts[2]![1] + pts[3]![1]) / 4;
  const sorted = [...pts].sort(
    (a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx),
  );
  // Ensure clockwise in image coords (y down): cross(p0, p1, p2) > 0
  if (cross(sorted[0]!, sorted[1]!, sorted[2]!) < 0) {
    sorted.reverse();
  }
  let bestIdx = 0;
  let bestSum = Infinity;
  for (let i = 0; i < 4; i++) {
    const s = sorted[i]![0] + sorted[i]![1];
    if (s < bestSum) {
      bestSum = s;
      bestIdx = i;
    }
  }
  return [
    sorted[bestIdx % 4]!,
    sorted[(bestIdx + 1) % 4]!,
    sorted[(bestIdx + 2) % 4]!,
    sorted[(bestIdx + 3) % 4]!,
  ];
}

/** Reduce a set of 2D boundary points to a 4-vertex convex quadrilateral via minimum-area drop. */
function boundaryToQuad(boundary: Point2D[]): Quad | null {
  if (boundary.length < 4) return null;
  const pts = [...boundary].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const buildChain = (arr: Point2D[]) => {
    const hull: Point2D[] = [];
    for (const p of arr) {
      while (hull.length >= 2 && cross(hull[hull.length - 2]!, hull[hull.length - 1]!, p) <= 0) {
        hull.pop();
      }
      hull.push(p);
    }
    return hull.slice(0, -1);
  };
  const hull = buildChain(pts).concat(buildChain([...pts].reverse()));
  if (hull.length < 4) return null;
  while (hull.length > 4) {
    const n = hull.length;
    let minCost = Infinity;
    let dropIdx = 0;
    for (let i = 0; i < n; i++) {
      const cost = Math.abs(cross(hull[(i + n - 1) % n]!, hull[i]!, hull[(i + 1) % n]!));
      if (cost < minCost) {
        minCost = cost;
        dropIdx = i;
      }
    }
    hull.splice(dropIdx, 1);
  }
  if (hull.length !== 4) return null;
  return orderQuadCW(hull);
}

/** 4-connected morphological opening (erode then dilate): severs thin bridges to adjacent sills/tiles. */
function morphOpen4(src: Uint8Array, dw: number, dh: number, yStart: number, yEnd: number): Uint8Array {
  const eroded = new Uint8Array(dw * dh);
  for (let y = yStart + 1; y < yEnd - 1; y++) {
    const row = y * dw;
    for (let x = 1; x < dw - 1; x++) {
      const i = row + x;
      if (src[i] && src[i - 1] && src[i + 1] && src[i - dw] && src[i + dw]) {
        eroded[i] = 1;
      }
    }
  }
  const opened = new Uint8Array(dw * dh);
  for (let y = yStart + 1; y < yEnd - 1; y++) {
    const row = y * dw;
    for (let x = 1; x < dw - 1; x++) {
      const i = row + x;
      if (eroded[i] || eroded[i - 1] || eroded[i + 1] || eroded[i - dw] || eroded[i + dw]) {
        opened[i] = 1;
      }
    }
  }
  return opened;
}

function sampleRgbAvg(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  x: number,
  y: number,
): [number, number, number] {
  const cx = Math.max(0, Math.min(width - 1, Math.round(x)));
  const cy = Math.max(0, Math.min(height - 1, Math.round(y)));
  const p = 4 * (cy * width + cx);
  return [rgba[p]!, rgba[p + 1]!, rgba[p + 2]!];
}

/** Bilinearly interpolated RGB sample for unbiased sub-pixel edge localization. */
function sampleRgbBilinear(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  x: number,
  y: number,
): [number, number, number] {
  const fx = Math.max(0, Math.min(width - 1.001, x));
  const fy = Math.max(0, Math.min(height - 1.001, y));
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const x1 = Math.min(width - 1, x0 + 1);
  const y1 = Math.min(height - 1, y0 + 1);
  const wx = fx - x0;
  const wy = fy - y0;
  const w00 = (1 - wx) * (1 - wy);
  const w10 = wx * (1 - wy);
  const w01 = (1 - wx) * wy;
  const w11 = wx * wy;
  const p00 = 4 * (y0 * width + x0);
  const p10 = 4 * (y0 * width + x1);
  const p01 = 4 * (y1 * width + x0);
  const p11 = 4 * (y1 * width + x1);
  return [
    rgba[p00]! * w00 + rgba[p10]! * w10 + rgba[p01]! * w01 + rgba[p11]! * w11,
    rgba[p00 + 1]! * w00 + rgba[p10 + 1]! * w10 + rgba[p01 + 1]! * w01 + rgba[p11 + 1]! * w11,
    rgba[p00 + 2]! * w00 + rgba[p10 + 2]! * w10 + rgba[p01 + 2]! * w01 + rgba[p11 + 2]! * w11,
  ];
}

/** 4-connected morphological closing (dilate then erode): seals internal IC chips/print marks on cards. */
function morphClose4(src: Uint8Array, dw: number, dh: number, yStart: number, yEnd: number): Uint8Array {
  const dilated = new Uint8Array(dw * dh);
  for (let y = yStart + 1; y < yEnd - 1; y++) {
    const row = y * dw;
    for (let x = 1; x < dw - 1; x++) {
      const i = row + x;
      if (src[i] || src[i - 1] || src[i + 1] || src[i - dw] || src[i + dw]) {
        dilated[i] = 1;
      }
    }
  }
  const closed = new Uint8Array(dw * dh);
  for (let y = yStart + 1; y < yEnd - 1; y++) {
    const row = y * dw;
    for (let x = 1; x < dw - 1; x++) {
      const i = row + x;
      if (dilated[i] && dilated[i - 1] && dilated[i + 1] && dilated[i - dw] && dilated[i + dw]) {
        closed[i] = 1;
      }
    }
  }
  return closed;
}

function medianOf(values: number[]): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

/** Fit an infinite line a*x + b*y + c = 0 (a^2 + b^2 = 1) using deterministic RANSAC + TLS refit. */
function fitLineRansac(
  pts: readonly { x: number; y: number; w: number }[],
  inlierThreshPx: number,
): readonly [number, number, number] | null {
  const n = pts.length;
  if (n < 6) return null;

  let bestScore = -1;
  let bestLine: [number, number, number] | null = null;

  // Deterministic pair sampling (stride keeps runtime O(1) even for 24 points)
  for (let i = 0; i < n; i++) {
    const p1 = pts[i]!;
    for (let j = i + 2; j < n; j += 2) {
      const p2 = pts[j]!;
      const dx = p2.x - p1.x;
      const dy = p2.y - p1.y;
      const len = Math.hypot(dx, dy);
      if (len < 4) continue;
      const a = -dy / len;
      const b = dx / len;
      const c = -(a * p1.x + b * p1.y);
      let score = 0;
      let count = 0;
      for (let k = 0; k < n; k++) {
        const pk = pts[k]!;
        const d = Math.abs(a * pk.x + b * pk.y + c);
        if (d <= inlierThreshPx) {
          score += pk.w * (1 - d / (inlierThreshPx * 1.5));
          count++;
        }
      }
      if (count >= Math.max(5, Math.floor(n * 0.48)) && score > bestScore) {
        bestScore = score;
        bestLine = [a, b, c];
      }
    }
  }
  if (!bestLine) return null;

  // Weighted total least squares refit on all inliers
  const [a0, b0, c0] = bestLine;
  let sw = 0, mx = 0, my = 0;
  const inliers: { x: number; y: number; w: number }[] = [];
  for (const pk of pts) {
    if (Math.abs(a0 * pk.x + b0 * pk.y + c0) <= inlierThreshPx) {
      inliers.push(pk);
      sw += pk.w;
      mx += pk.w * pk.x;
      my += pk.w * pk.y;
    }
  }
  if (inliers.length < 5 || sw <= 0) return bestLine;
  mx /= sw;
  my /= sw;
  let sxx = 0, sxy = 0, syy = 0;
  for (const pk of inliers) {
    const ux = pk.x - mx;
    const uy = pk.y - my;
    sxx += pk.w * ux * ux;
    sxy += pk.w * ux * uy;
    syy += pk.w * uy * uy;
  }
  // Normal direction = eigenvector of smallest eigenvalue of covariance [[sxx, sxy], [sxy, syy]]
  const angle = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  const nx = -Math.sin(angle);
  const ny = Math.cos(angle);
  const nc = -(nx * mx + ny * my);
  return [nx, ny, nc];
}

/**
 * Refine all 4 edges of an initial quad at full resolution via perpendicular gradient-peak
 * scanning + RANSAC straight-line fitting. Recovers true straight paper boundaries even when
 * partial shadows, floor cracks, or adjacent light-colored sills perturbed the coarse blob.
 */
function refineQuadByGradient(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  q0: Quad,
  refType: PhotoCalibrationInput['refType'],
  normalizeQuad: QuadDetectorDeps['normalizeQuad'],
): Quad {
  const q = orderQuadCW(q0);
  const edges = q.map((p, i) => dist(p, q[(i + 1) % 4]!));
  const minEdge = Math.min(...edges);
  const searchHalf = Math.max(4, Math.min(12, Math.round(minEdge * 0.14)));
  const qcx = (q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4;
  const qcy = (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4;
  const minPeak = refType === 'A4_PAPER' ? 16 : 20;

  const lines: (readonly [number, number, number])[] = [];
  let refinedCount = 0;

  for (let i = 0; i < 4; i++) {
    const pA = q[i]!;
    const pB = q[(i + 1) % 4]!;
    const ex = pB[0] - pA[0];
    const ey = pB[1] - pA[1];
    const eLen = Math.hypot(ex, ey);
    if (eLen < 8) return q;

    let nx = -ey / eLen;
    let ny = ex / eLen;
    const mx = (pA[0] + pB[0]) / 2;
    const my = (pA[1] + pB[1]) / 2;
    // Outward unit normal
    if (nx * (qcx - mx) + ny * (qcy - my) > 0) {
      nx = -nx;
      ny = -ny;
    }

    const fallbackLine: readonly [number, number, number] = [nx, ny, -(nx * pA[0] + ny * pA[1])];
    const samples: { x: number; y: number; w: number }[] = [];
    const nStations = 20;

    for (let s = 0; s < nStations; s++) {
      const t = 0.12 + (s / (nStations - 1)) * 0.76;
      const bx = pA[0] + ex * t;
      const by = pA[1] + ey * t;

      // Local interior anchor strictly inside the initial edge: prevents jumping off white paper
      // onto a nearby dark doormat/tile grout, or jumping off a colored card onto an internal IC chip,
      // while staying naturally adaptive across half-shadowed sheets.
      const anchorDepth = Math.max(2.5, Math.min(5.0, minEdge * 0.16));
      const anc = sampleRgbBilinear(rgba, width, height, bx - nx * anchorDepth, by - ny * anchorDepth);
      const ancLum = 0.299 * anc[0] + 0.587 * anc[1] + 0.114 * anc[2];

      let bestD = 0;
      let bestScore = -1;
      const scores = new Float32Array(2 * searchHalf + 1);

      for (let d = -searchHalf; d <= searchHalf; d++) {
        const px = bx + nx * d;
        const py = by + ny * d;
        // Centered bilinear derivative (±1.0 px) eliminates the wide-box flat plateau that caused
        // systematic 1–2 px inward shrinkage, paired with ±2.4 px region-step confirmation.
        const in1 = sampleRgbBilinear(rgba, width, height, px - nx * 1.0, py - ny * 1.0);
        const out1 = sampleRgbBilinear(rgba, width, height, px + nx * 1.0, py + ny * 1.0);
        const in2 = sampleRgbBilinear(rgba, width, height, px - nx * 2.4, py - ny * 2.4);
        const out2 = sampleRgbBilinear(rgba, width, height, px + nx * 2.4, py + ny * 2.4);

        const in1Lum = 0.299 * in1[0] + 0.587 * in1[1] + 0.114 * in1[2];
        const out1Lum = 0.299 * out1[0] + 0.587 * out1[1] + 0.114 * out1[2];
        const in2Lum = 0.299 * in2[0] + 0.587 * in2[1] + 0.114 * in2[2];
        const out2Lum = 0.299 * out2[0] + 0.587 * out2[1] + 0.114 * out2[2];

        const nearRgb = Math.hypot(in1[0] - out1[0], in1[1] - out1[1], in1[2] - out1[2]);
        const midRgb = Math.hypot(in2[0] - out2[0], in2[1] - out2[1], in2[2] - out2[2]);

        let sc: number;
        if (refType === 'A4_PAPER') {
          const iLum = 0.5 * (in1Lum + in2Lum);
          const oLum = 0.5 * (out1Lum + out2Lum);
          // Reject outward jumps whose interior side (`in2`, 2.4 px inside) has already left the
          // paper onto a light floor tile or sill (prevents teleporting onto black tile seams/doormats).
          const leftPaper =
            ancLum >= 115 &&
            ((d > 1 &&
              (in2Lum < ancLum - 22 ||
                Math.hypot(in2[0] - anc[0], in2[1] - anc[1], in2[2] - anc[2]) > 38)) ||
              (d > 2 && in1Lum < ancLum - 22));
          if (leftPaper || iLum < 72 || iLum < oLum - 12) {
            sc = 0;
          } else {
            const nearSc = Math.max(0, in1Lum - out1Lum) + 0.45 * nearRgb;
            const midSc = Math.max(0, in2Lum - out2Lum) + 0.45 * midRgb;
            sc = 0.65 * nearSc + 0.35 * midSc;
          }
        } else {
          const ancDist = Math.hypot(in2[0] - anc[0], in2[1] - anc[1], in2[2] - anc[2]);
          if (Math.abs(d) > 1 && ancDist > 68) {
            sc = 0;
          } else {
            sc = 0.65 * nearRgb + 0.35 * midRgb;
          }
        }
        // Light proximity prior so true sharp edges at ±1..2 px overcome coarse mask erosion
        const prox = 1 - 0.08 * (Math.abs(d) / Math.max(1, searchHalf));
        const val = sc * prox;
        scores[d + searchHalf] = val;
        if (val > bestScore) {
          bestScore = val;
          bestD = d;
        }
      }

      if (bestScore >= minPeak) {
        // Parabolic 3-point sub-pixel refinement around bestD
        let subD = bestD;
        const idx = bestD + searchHalf;
        if (idx > 0 && idx < scores.length - 1) {
          const sl = scores[idx - 1]!;
          const sc = scores[idx]!;
          const sr = scores[idx + 1]!;
          const denom = sl - 2 * sc + sr;
          if (Math.abs(denom) > 1e-4) {
            const delta = Math.max(-0.5, Math.min(0.5, 0.5 * (sl - sr) / denom));
            subD = bestD + delta;
          }
        }
        // Cap station weight so high-contrast dark tiles along half an edge never outweigh valid
        // low-contrast light-tile stations on the other half by 6:1 during RANSAC/TLS line fitting.
        samples.push({ x: bx + nx * subD, y: by + ny * subD, w: Math.min(60, bestScore) });
      }
    }

    const fitted = fitLineRansac(samples, Math.max(1.6, minEdge * 0.035));
    if (fitted) {
      lines.push(fitted);
      refinedCount++;
    } else {
      lines.push(fallbackLine);
    }
  }

  if (refinedCount < 2) return q;

  const corners: Point2D[] = [];
  const maxShift = Math.max(10, minEdge * 0.24);
  for (let i = 0; i < 4; i++) {
    const [a1, b1, c1] = lines[(i + 3) % 4]!;
    const [a2, b2, c2] = lines[i]!;
    const det = a1 * b2 - a2 * b1;
    if (Math.abs(det) < 1e-6) return q;
    const x = (b1 * c2 - b2 * c1) / det;
    const y = (c1 * a2 - c2 * a1) / det;
    if (
      !Number.isFinite(x) ||
      !Number.isFinite(y) ||
      x < 0 ||
      x > width ||
      y < 0 ||
      y > height ||
      dist([x, y], q[i]!) > maxShift
    ) {
      return q;
    }
    corners.push([x, y]);
  }

  try {
    const refined = orderQuadCW(corners);
    normalizeQuad(refined);
    return refined;
  } catch {
    return q;
  }
}

interface VerifiedCandidate {
  readonly quad: Quad;
  readonly score: number;
}

/**
 * Physically verify & score a refined full-resolution quadrilateral candidate:
 * - Hard convex / perspective / angle / size / floor-region geometry
 * - Rectified 7×7 interior flatness & texture check (rejects printed posters, mats, vents)
 * - 4-edge perpendicular sharp step verification with ramp-ratio anti-glare test
 * - 3D rectified aspect-ratio match (A4: 1.414, ID-1 card: 1.585)
 */
function verifyAndScoreQuad(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  rawQuad: Quad,
  refType: PhotoCalibrationInput['refType'],
  zoomFactor: number,
  minFrac: number,
  maxFrac: number,
  deps: QuadDetectorDeps,
): VerifiedCandidate | null {
  let quad: Quad;
  try {
    quad = orderQuadCW(rawQuad);
    deps.normalizeQuad(quad);
  } catch {
    return null;
  }

  const edges = quad.map((p, i) => dist(p, quad[(i + 1) % 4]!));
  const minE = Math.min(...edges);
  const maxE = Math.max(...edges);
  const scale = Math.min(width, height) / 960;
  if (minE < 14 * scale) return null;
  if (maxE / minE > (refType === 'A4_PAPER' ? 3.8 : 4.8)) return null;

  const opp1 = Math.max(edges[0]!, edges[2]!) / Math.max(1e-6, Math.min(edges[0]!, edges[2]!));
  const opp2 = Math.max(edges[1]!, edges[3]!) / Math.max(1e-6, Math.min(edges[1]!, edges[3]!));
  if (opp1 > 1.75 || opp2 > 1.75) return null;

  const area = quadAreaPx(quad);
  const imgArea = width * height;
  if (area < imgArea * minFrac * 0.5 || area > imgArea * maxFrac * 1.15) return null;

  const qcx = (quad[0][0] + quad[1][0] + quad[2][0] + quad[3][0]) / 4;
  const qcy = (quad[0][1] + quad[1][1] + quad[2][1] + quad[3][1]) / 4;
  const minY = Math.min(quad[0][1], quad[1][1], quad[2][1], quad[3][1]);
  const minCenterFrac = refType === 'ID1_ACCESS_CARD' ? 0.42 : 0.28;
  if (qcy < height * minCenterFrac || minY < height * 0.14) return null;

  for (let i = 0; i < 4; i++) {
    const prev = quad[(i + 3) % 4]!;
    const curr = quad[i]!;
    const next = quad[(i + 1) % 4]!;
    const ux = prev[0] - curr[0];
    const uy = prev[1] - curr[1];
    const vx = next[0] - curr[0];
    const vy = next[1] - curr[1];
    const cosA = (ux * vx + uy * vy) / (Math.hypot(ux, uy) * Math.hypot(vx, vy) || 1);
    const deg = Math.acos(Math.max(-1, Math.min(1, cosA))) * (180 / Math.PI);
    if (deg < 30 || deg > 150) return null;
  }

  // 1. Perspective-rectified 7×7 interior flatness, whiteness & texture check
  let H: readonly (readonly number[])[];
  try {
    H = deps.solvePlanarHomography(UNIT_SQUARE, quad);
  } catch {
    return null;
  }

  const G = 7;
  const gridLum = new Float32Array(G * G);
  const allLums: number[] = [];
  const rimLums: number[] = [];
  let sumLum = 0, sumLum2 = 0, sumSat = 0;
  let rimSatSum = 0;
  for (let gy = 0; gy < G; gy++) {
    const v = 0.10 + (gy / (G - 1)) * 0.80;
    for (let gx = 0; gx < G; gx++) {
      const u = 0.10 + (gx / (G - 1)) * 0.80;
      const denom = H[2]![0]! * u + H[2]![1]! * v + H[2]![2]!;
      if (Math.abs(denom) < 1e-8) return null;
      const px = (H[0]![0]! * u + H[0]![1]! * v + H[0]![2]!) / denom;
      const py = (H[1]![0]! * u + H[1]![1]! * v + H[1]![2]!) / denom;
      const [r, g, b] = sampleRgbAvg(rgba, width, height, px, py);
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      const sat = Math.max(r, g, b) - Math.min(r, g, b);
      gridLum[gy * G + gx] = lum;
      allLums.push(lum);
      sumLum += lum;
      sumLum2 += lum * lum;
      sumSat += sat;
      if (gx === 0 || gx === G - 1 || gy === 0 || gy === G - 1) {
        rimLums.push(lum);
        rimSatSum += sat;
      }
    }
  }
  const nGrid = G * G;
  const intLum = sumLum / nGrid;
  const intLumStd = Math.sqrt(Math.max(0, sumLum2 / nGrid - intLum * intLum));
  const intSat = sumSat / nGrid;
  const sortedLums = [...allLums].sort((a, b) => a - b);
  const intP75Lum = sortedLums[Math.floor(sortedLums.length * 0.75)] ?? intLum;
  const rimP50Lum = medianOf(rimLums);
  const rimSat = rimSatSum / Math.max(1, rimLums.length);
  const rimMean = rimLums.reduce((s, v) => s + v, 0) / Math.max(1, rimLums.length);
  const rimLumStd = Math.sqrt(
    rimLums.reduce((s, v) => s + (v - rimMean) ** 2, 0) / Math.max(1, rimLums.length),
  );
  const rimBrightFrac =
    rimLums.filter((v) => v >= Math.max(115, intP75Lum - 35)).length / Math.max(1, rimLums.length);

  // Interior texture / busy-pattern check (rejects colorful posters & patterned rugs while allowing
  // real printed A4 documents/invoices that have an achromatic white paper margin ring).
  let intDiffSum = 0;
  let intDiffN = 0;
  for (let gy = 0; gy < G; gy++) {
    for (let gx = 0; gx < G; gx++) {
      const c = gridLum[gy * G + gx]!;
      if (gx + 1 < G) { intDiffSum += Math.abs(c - gridLum[gy * G + gx + 1]!); intDiffN++; }
      if (gy + 1 < G) { intDiffSum += Math.abs(c - gridLum[(gy + 1) * G + gx]!); intDiffN++; }
    }
  }
  const intTexture = intDiffSum / Math.max(1, intDiffN);

  if (refType === 'A4_PAPER') {
    const intRelSat = intSat / Math.max(1, intLum);
    // Relative chroma (sat / lum) is invariant under warm 2700K–3000K tungsten hallway lighting,
    // where bright white paper (lum ~225, sat ~55) still has low relSat (~0.24) while colored
    // posters, wood grain, and warm sunlight patches have relSat >= 0.36.
    const blankOk =
      intLum >= 85 &&
      intLumStd <= 52 &&
      intTexture <= 20 &&
      (intSat <= 58 || (intSat <= 74 && intRelSat <= 0.29));
    const printedDocOk =
      intP75Lum >= 125 &&
      intSat <= 28 &&
      rimSat <= 28 &&
      rimP50Lum >= 120 &&
      rimBrightFrac >= 0.72 &&
      rimLumStd <= 58 &&
      intLumStd <= 74 &&
      intTexture <= 58;
    if (!blankOk && !printedDocOk) return null;
  } else {
    if (intLumStd > 64 || intTexture > 44) return null;
  }

  // 2. 4-Edge perpendicular sharp step verification + ramp-ratio glare rejection
  const dNear = Math.max(2, Math.round(3 * scale));
  const dFar = Math.max(4, Math.round(5.5 * scale));
  const dWide = Math.max(8, Math.round(11 * scale));

  const edgeLumSteps: number[] = [];
  const edgeRgbSteps: number[] = [];
  const edgeSatDrops: number[] = [];
  const edgeSharpRatios: number[] = [];
  let strongA4Edges = 0;
  let outerLumSum = 0;
  let outerSatSum = 0;

  for (let i = 0; i < 4; i++) {
    const [x1, y1] = quad[i]!;
    const [x2, y2] = quad[(i + 1) % 4]!;
    const ex = x2 - x1;
    const ey = y2 - y1;
    const eLen = Math.hypot(ex, ey);
    if (eLen < 6) return null;
    let nx = -ey / eLen;
    let ny = ex / eLen;
    const mx = (x1 + x2) / 2;
    const my = (y1 + y2) / 2;
    if (nx * (qcx - mx) + ny * (qcy - my) > 0) {
      nx = -nx;
      ny = -ny;
    }

    const lumSamples: number[] = [];
    const rgbSamples: number[] = [];
    const satDropSamples: number[] = [];
    const wideRgbSamples: number[] = [];
    const localSharpSamples: number[] = [];
    let eOutLum = 0;
    let eOutSat = 0;
    let eOutN = 0;

    for (let k = 1; k <= 12; k++) {
      const t = 0.08 + (k / 13) * 0.84;
      const px = x1 + ex * t;
      const py = y1 + ey * t;
      const inA = sampleRgbBilinear(rgba, width, height, px - nx * dNear, py - ny * dNear);
      const inB = sampleRgbBilinear(rgba, width, height, px - nx * dFar, py - ny * dFar);
      const outA = sampleRgbBilinear(rgba, width, height, px + nx * dNear, py + ny * dNear);
      const outB = sampleRgbBilinear(rgba, width, height, px + nx * dFar, py + ny * dFar);
      const outW = sampleRgbBilinear(rgba, width, height, px + nx * dWide, py + ny * dWide);

      const iR = (inA[0] + inB[0]) * 0.5;
      const iG = (inA[1] + inB[1]) * 0.5;
      const iB = (inA[2] + inB[2]) * 0.5;
      const oR = (outA[0] + outB[0]) * 0.5;
      const oG = (outA[1] + outB[1]) * 0.5;
      const oB = (outA[2] + outB[2]) * 0.5;

      const iL = 0.299 * iR + 0.587 * iG + 0.114 * iB;
      const oL = 0.299 * oR + 0.587 * oG + 0.114 * oB;
      const iS = Math.max(iR, iG, iB) - Math.min(iR, iG, iB);
      const oS = Math.max(oR, oG, oB) - Math.min(oR, oG, oB);

      const nearStepRgb = Math.hypot(inA[0] - outA[0], inA[1] - outA[1], inA[2] - outA[2]);
      const farStepRgb = Math.hypot(inB[0] - outB[0], inB[1] - outB[1], inB[2] - outB[2]);
      lumSamples.push(iL - oL);
      rgbSamples.push(Math.hypot(iR - oR, iG - oG, iB - oB));
      satDropSamples.push(oS - iS);
      wideRgbSamples.push(Math.hypot(iR - outW[0], iG - outW[1], iB - outW[2]));
      localSharpSamples.push(farStepRgb > 8 ? nearStepRgb / farStepRgb : 1);
      eOutLum += oL;
      eOutSat += oS;
      eOutN++;
    }

    const medLum = medianOf(lumSamples);
    const medRgb = medianOf(rgbSamples);
    const medSatDrop = medianOf(satDropSamples);
    const medWideRgb = medianOf(wideRgbSamples);
    // Sharpness: real paper edge jumps cleanly across ±dNear (localSharp ≈ 1.0 even if a dark tile
    // or mat sits dWide px away), whereas soft Gaussian glare ramps slowly across BOTH ±dNear..dFar
    // and dWide (both wideSharp and localSharp stay low).
    const wideSharp = medWideRgb > 6 ? medRgb / medWideRgb : 1;
    const localSharp = medianOf(localSharpSamples);
    const sharpRatio = medRgb >= 22 ? Math.max(wideSharp, localSharp * 0.85) : wideSharp;

    if (refType === 'A4_PAPER') {
      const passLum = medLum >= 10 && medRgb >= 18;
      const passChroma = medRgb >= 26 && medSatDrop >= 12 && medLum >= -4;
      if (!passLum && !passChroma) return null;
      if ((medLum >= 14 && medRgb >= 24) || (medRgb >= 34 && medSatDrop >= 18 && medLum >= -4)) {
        strongA4Edges++;
      }
    } else {
      if (medRgb < 20) return null;
    }

    edgeLumSteps.push(medLum);
    edgeRgbSteps.push(medRgb);
    edgeSatDrops.push(medSatDrop);
    edgeSharpRatios.push(sharpRatio);
    outerLumSum += eOutLum / Math.max(1, eOutN);
    outerSatSum += eOutSat / Math.max(1, eOutN);
  }

  const meanEdgeLum = edgeLumSteps.reduce((s, v) => s + v, 0) / 4;
  const meanEdgeRgb = edgeRgbSteps.reduce((s, v) => s + v, 0) / 4;
  const meanEdgeSatDrop = edgeSatDrops.reduce((s, v) => s + v, 0) / 4;
  const medSharpRatio = medianOf(edgeSharpRatios);
  const outerLum = outerLumSum / 4;
  const outerSat = outerSatSum / 4;

  if (refType === 'A4_PAPER') {
    if (strongA4Edges < 3) return null;
    if (meanEdgeLum < 15 && !(meanEdgeRgb >= 36 && meanEdgeSatDrop >= 18 && meanEdgeLum >= -4)) {
      return null;
    }
    if (medSharpRatio < 0.45) return null;
    const lumContrast = intLum - outerLum;
    const satGain = outerSat - intSat;
    if (lumContrast < 10 && !(lumContrast >= -4 && satGain >= 18 && meanEdgeRgb >= 36)) return null;
  } else {
    if (meanEdgeRgb < 28 || medSharpRatio < 0.48) return null;
  }

  // 3. 3D Perspective Rectified Aspect Ratio consistency (A4 = 1.414, ID-1 = 1.585)
  const cx = width / 2;
  const cy = height / 2;
  const zf = Number.isFinite(zoomFactor) && zoomFactor >= 0.4 && zoomFactor <= 4 ? zoomFactor : 1;
  const f0 = ((26 * zf) / 36) * Math.max(width, height);
  const g = H[2]![0]!;
  const h = H[2]![1]!;
  const a = H[0]![0]! - cx * g;
  const b = H[0]![1]! - cx * h;
  const d = H[1]![0]! - cy * g;
  const e = H[1]![1]! - cy * h;
  const lenX = Math.hypot(a, d, f0 * g);
  const lenY = Math.hypot(b, e, f0 * h);
  const r3d = Math.max(lenX, lenY) / Math.max(1e-6, Math.min(lenX, lenY));
  if (r3d > (refType === 'A4_PAPER' ? 2.65 : 3.2)) return null;

  const targetRatio = refType === 'A4_PAPER' ? 29.7 / 21 : 8.56 / 5.4;
  // Steep 3D aspect-ratio discrimination prevents 1:1 square floor tiles (r3d ≈ 1.0)
  // from outscoring a true 1.414:1 A4 sheet on bright-tile or checkerboard floors.
  const ratioScore = Math.exp(-9.5 * Math.log(r3d / targetRatio) ** 2);

  // 4. Composite confidence score (picks true A4 sheet over square tiles/posters!)
  // Smoothly saturate edge strength so black-and-white checkerboard tiles (contrast 150) cannot
  // drown out a true white A4 paper sitting on light/mixed tiles (contrast 35–55), while preserving
  // sensitivity to sharper sub-pixel edge alignment among candidates on the same sheet.
  const minEdgeRgb = Math.min(...edgeRgbSteps);
  const edgeScore =
    (Math.tanh(meanEdgeRgb / 80) + 0.55 * Math.tanh(minEdgeRgb / 48)) *
    Math.min(1.2, 0.5 + 0.7 * medSharpRatio);
  const flatScore =
    (1 / (1 + Math.min(intLumStd, rimLumStd) / 22)) * (1 / (1 + Math.min(intTexture, 24) / 16));
  const whiteScore =
    refType === 'A4_PAPER'
      ? (1 / (1 + intSat / 18)) *
        (0.65 + 0.35 * Math.min(1, intP75Lum / 238)) *
        (1 + 0.35 * Math.tanh(Math.max(0, meanEdgeLum) / 55))
      : 1;
  const centerPrior = 1 - Math.abs(qcx / width - 0.5) * 0.35;
  const floorPrior = 0.55 + 0.75 * Math.min(1, qcy / height);
  const areaScore = Math.pow(Math.min(area / imgArea, 0.032), 0.22);

  const score =
    edgeScore *
    flatScore *
    (0.08 + 0.92 * ratioScore) *
    whiteScore *
    centerPrior *
    floorPrior *
    areaScore;

  return { quad, score };
}

interface CoarseCandidate {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
  readonly pixelArea: number;
  readonly score: number;
  readonly initQuad?: Quad;
}

/**
 * Deep multi-engine floor reference quadrilateral detector (A4 paper & ID-1 card).
 *
 * Combines 3 orthogonal computer-vision stages (< 40 ms pure local TS):
 * 1. Multi-scale illumination + chroma-neutrality masks with 4-connected morphological opening
 *    (handles backlit warm wood, light concrete sills, dim shadows, and close-ups).
 * 2. Illumination-invariant Color-Sobel closed-quadrilateral contour finder
 *    (handles half-shadowed sheets and low-luminance-contrast light-on-light floors).
 * 3. Full-resolution dual-fit + perpendicular sub-pixel gradient-peak RANSAC edge refinement
 *    followed by holistic physical verification (7×7 rectified flatness, 4-edge anti-glare
 *    ramp ratio, and 3D rectified aspect-ratio scoring — picking the global best quad).
 */
export function detectReferenceQuadDeep(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  refType: PhotoCalibrationInput['refType'],
  zoomFactor: number,
  deps: QuadDetectorDeps,
): Quad | null {
  if (refType === 'NONE' || width < 40 || height < 40 || rgba.length < width * height * 4) {
    return null;
  }

  const step = Math.max(1, Math.round(Math.max(width, height) / 420));
  const dw = Math.floor(width / step);
  const dh = Math.floor(height / step);
  if (dw < 24 || dh < 24) return null;

  const yStart = Math.floor(dh * 0.22);
  const yEnd = Math.floor(dh * 0.99);
  const xMargin = Math.max(2, Math.floor(dw * 0.015));

  // Stage 0: Perceptual feature maps + 2D integral tables
  const rGrid = new Uint8Array(dw * dh);
  const gGrid = new Uint8Array(dw * dh);
  const bGrid = new Uint8Array(dw * dh);
  const lumGrid = new Float32Array(dw * dh);
  const satGrid = new Uint8Array(dw * dh);

  const intW = dw + 1;
  const intLum = new Float64Array(intW * (dh + 1));
  const intSat = new Float64Array(intW * (dh + 1));
  const intR = new Float64Array(intW * (dh + 1));
  const intG = new Float64Array(intW * (dh + 1));
  const intB = new Float64Array(intW * (dh + 1));

  const lumHist = new Uint32Array(256);
  let floorPixels = 0;
  let sumR = 0, sumG = 0, sumB = 0;

  for (let y = 0; y < dh; y++) {
    let rowLum = 0, rowSat = 0, rowR = 0, rowG = 0, rowB = 0;
    const rowOff = (y + 1) * intW;
    const prevOff = y * intW;
    for (let x = 0; x < dw; x++) {
      const p = 4 * (y * step * width + x * step);
      const r = rgba[p]!;
      const g = rgba[p + 1]!;
      const b = rgba[p + 2]!;
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      const sat = Math.max(r, g, b) - Math.min(r, g, b);
      const gi = y * dw + x;
      rGrid[gi] = r;
      gGrid[gi] = g;
      bGrid[gi] = b;
      lumGrid[gi] = lum;
      satGrid[gi] = sat;

      rowLum += lum;
      rowSat += sat;
      rowR += r;
      rowG += g;
      rowB += b;
      intLum[rowOff + x + 1] = intLum[prevOff + x + 1]! + rowLum;
      intSat[rowOff + x + 1] = intSat[prevOff + x + 1]! + rowSat;
      intR[rowOff + x + 1] = intR[prevOff + x + 1]! + rowR;
      intG[rowOff + x + 1] = intG[prevOff + x + 1]! + rowG;
      intB[rowOff + x + 1] = intB[prevOff + x + 1]! + rowB;

      if (y >= yStart && y < yEnd && x >= xMargin && x < dw - xMargin) {
        lumHist[Math.min(255, Math.round(lum))]++;
        sumR += r;
        sumG += g;
        sumB += b;
        floorPixels++;
      }
    }
  }
  if (floorPixels < 200) return null;

  let acc = 0;
  let p75 = 175;
  let p90 = 205;
  let gotP75 = false;
  for (let i = 0; i < 256; i++) {
    acc += lumHist[i]!;
    if (!gotP75 && acc >= floorPixels * 0.75) {
      p75 = i;
      gotP75 = true;
    }
    if (acc >= floorPixels * 0.90) {
      p90 = i;
      break;
    }
  }
  const meanR = sumR / floorPixels;
  const meanG = sumG / floorPixels;
  const meanB = sumB / floorPixels;

  // Color-Sobel gradient magnitude map + gradient integral table (for Generator B)
  const gradGrid = new Float32Array(dw * dh);
  const intGrad = new Float64Array(intW * (dh + 1));
  const gradHist = new Uint32Array(256);

  for (let y = 1; y < dh - 1; y++) {
    let rowGrad = 0;
    const rowOff = (y + 1) * intW;
    const prevOff = y * intW;
    for (let x = 1; x < dw - 1; x++) {
      const i = y * dw + x;
      const gxR =
        rGrid[i - dw + 1]! + 2 * rGrid[i + 1]! + rGrid[i + dw + 1]! -
        (rGrid[i - dw - 1]! + 2 * rGrid[i - 1]! + rGrid[i + dw - 1]!);
      const gyR =
        rGrid[i + dw - 1]! + 2 * rGrid[i + dw]! + rGrid[i + dw + 1]! -
        (rGrid[i - dw - 1]! + 2 * rGrid[i - dw]! + rGrid[i - dw + 1]!);
      const gxG =
        gGrid[i - dw + 1]! + 2 * gGrid[i + 1]! + gGrid[i + dw + 1]! -
        (gGrid[i - dw - 1]! + 2 * gGrid[i - 1]! + gGrid[i + dw - 1]!);
      const gyG =
        gGrid[i + dw - 1]! + 2 * gGrid[i + dw]! + gGrid[i + dw + 1]! -
        (gGrid[i - dw - 1]! + 2 * gGrid[i - dw]! + gGrid[i - dw + 1]!);
      const gxB =
        bGrid[i - dw + 1]! + 2 * bGrid[i + 1]! + bGrid[i + dw + 1]! -
        (bGrid[i - dw - 1]! + 2 * bGrid[i - 1]! + bGrid[i + dw - 1]!);
      const gyB =
        bGrid[i + dw - 1]! + 2 * bGrid[i + dw]! + bGrid[i + dw + 1]! -
        (bGrid[i - dw - 1]! + 2 * bGrid[i - dw]! + bGrid[i - dw + 1]!);

      const gMag =
        Math.max(Math.hypot(gxR, gyR), Math.hypot(gxG, gyG), Math.hypot(gxB, gyB)) * 0.25;
      gradGrid[i] = gMag;
      rowGrad += gMag;
      intGrad[rowOff + x + 1] = intGrad[prevOff + x + 1]! + rowGrad;
      if (y >= yStart && y < yEnd && x >= xMargin && x < dw - xMargin) {
        gradHist[Math.min(255, Math.round(gMag))]++;
      }
    }
  }

  let gAcc = 0;
  let gradP82 = 24;
  for (let i = 0; i < 256; i++) {
    gAcc += gradHist[i]!;
    if (gAcc >= floorPixels * 0.82) {
      gradP82 = i;
      break;
    }
  }

  const boxMean = (table: Float64Array, cx: number, cy: number, radius: number) => {
    const x0 = Math.max(xMargin, cx - radius);
    const y0 = Math.max(yStart, cy - radius);
    const x1 = Math.min(dw - xMargin - 1, cx + radius);
    const y1 = Math.min(yEnd - 1, cy + radius);
    const areaPx = (x1 - x0 + 1) * (y1 - y0 + 1);
    if (areaPx <= 0) return 0;
    const total =
      table[(y1 + 1) * intW + (x1 + 1)]! -
      table[y0 * intW + (x1 + 1)]! -
      table[(y1 + 1) * intW + x0]! +
      table[y0 * intW + x0]!;
    return total / areaPx;
  };

  const candidates: CoarseCandidate[] = [];
  const totalArea = dw * dh;
  const minFrac = refType === 'A4_PAPER' ? 0.00065 : 0.00032;
  const maxFrac = refType === 'A4_PAPER' ? 0.24 : 0.06;
  const queue = new Int32Array(dw * dh);

  const collectFromMask = (mask: Uint8Array, extractHullQuad: boolean) => {
    for (let start = yStart * dw; start < yEnd * dw; start++) {
      if (mask[start] !== 1) continue;
      let head = 0;
      let tail = 0;
      queue[tail++] = start;
      mask[start] = 2;
      let count = 0;
      let minX = dw;
      let maxX = 0;
      let minY = dh;
      let maxY = 0;
      let touchesBoundary = false;
      let cR = 0, cG = 0, cB = 0, cLum = 0, cLum2 = 0, cSat = 0;
      const rowMinX = new Int16Array(dh).fill(-1);
      const rowMaxX = new Int16Array(dh).fill(-1);

      while (head < tail) {
        const idx = queue[head++];
        const cx = idx % dw;
        const cy = Math.floor(idx / dw);
        count++;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;
        if (rowMinX[cy] === -1 || cx < rowMinX[cy]!) rowMinX[cy] = cx;
        if (cx > rowMaxX[cy]!) rowMaxX[cy] = cx;
        if (cy <= yStart + 1 || cy >= yEnd - 2 || cx <= xMargin + 1 || cx >= dw - xMargin - 2) {
          touchesBoundary = true;
        }
        const lum = lumGrid[idx]!;
        cR += rGrid[idx]!;
        cG += gGrid[idx]!;
        cB += bGrid[idx]!;
        cLum += lum;
        cLum2 += lum * lum;
        cSat += satGrid[idx]!;

        const n1 = idx - 1, n2 = idx + 1, n3 = idx - dw, n4 = idx + dw;
        if (cx > 0 && mask[n1] === 1) { mask[n1] = 2; queue[tail++] = n1; }
        if (cx + 1 < dw && mask[n2] === 1) { mask[n2] = 2; queue[tail++] = n2; }
        if (cy > 0 && mask[n3] === 1) { mask[n3] = 2; queue[tail++] = n3; }
        if (cy + 1 < dh && mask[n4] === 1) { mask[n4] = 2; queue[tail++] = n4; }
      }

      if (touchesBoundary) continue;
      const frac = count / totalArea;
      if (frac < minFrac || frac > maxFrac) continue;
      const bw = maxX - minX + 1;
      const bh = maxY - minY + 1;
      if (bw < 5 || bh < 4) continue;
      const fillRatio = count / (bw * bh);
      if (fillRatio < (refType === 'A4_PAPER' ? 0.30 : 0.34)) continue;
      const aspect = Math.max(bw, bh) / Math.min(bw, bh);
      if (aspect > (refType === 'A4_PAPER' ? 3.8 : 5.4)) continue;

      let initQuad: Quad | undefined;
      const bPts: Point2D[] = [];
      for (let y = minY; y <= maxY; y++) {
        if (rowMinX[y]! >= 0) {
          bPts.push([rowMinX[y]!, y]);
          if (rowMaxX[y]! !== rowMinX[y]!) bPts.push([rowMaxX[y]!, y]);
        }
      }
      const qDown = boundaryToQuad(bPts);
      const hullArea = qDown ? quadAreaPx(qDown) : 0;
      const hullSolidity = hullArea > 0 ? count / hullArea : 0;
      if (extractHullQuad && (!qDown || hullSolidity < 0.68)) continue;
      if (qDown && hullSolidity >= 0.62) {
        initQuad = [
          [(qDown[0][0] + 0.5) * step, (qDown[0][1] + 0.5) * step],
          [(qDown[1][0] + 0.5) * step, (qDown[1][1] + 0.5) * step],
          [(qDown[2][0] + 0.5) * step, (qDown[2][1] + 0.5) * step],
          [(qDown[3][0] + 0.5) * step, (qDown[3][1] + 0.5) * step],
        ];
      }

      // Immediate surrounding ring contrast
      const pad = Math.max(4, Math.round(Math.min(bw, bh) * 0.25));
      let bgR = 0, bgG = 0, bgB = 0, bgLum = 0, bgSat = 0, bgN = 0;
      const rx0 = Math.max(0, minX - pad), rx1 = Math.min(dw - 1, maxX + pad);
      const ry0 = Math.max(0, minY - pad), ry1 = Math.min(dh - 1, maxY + pad);
      for (let y = ry0; y <= ry1; y++) {
        for (let x = rx0; x <= rx1; x++) {
          if (x >= minX - 1 && x <= maxX + 1 && y >= minY - 1 && y <= maxY + 1) continue;
          const gi = y * dw + x;
          bgR += rGrid[gi]!;
          bgG += gGrid[gi]!;
          bgB += bGrid[gi]!;
          bgLum += lumGrid[gi]!;
          bgSat += satGrid[gi]!;
          bgN++;
        }
      }
      if (bgN < 12) continue;

      const compLum = cLum / count;
      const compSat = cSat / count;
      const lumStd = Math.sqrt(Math.max(0, cLum2 / count - compLum * compLum));
      const ringLum = bgLum / bgN;
      const ringSat = bgSat / bgN;
      const ringContrast = Math.hypot(
        cR / count - bgR / bgN,
        cG / count - bgG / bgN,
        cB / count - bgB / bgN,
      );

      if (refType === 'A4_PAPER') {
        const lumJump = compLum - ringLum;
        const satDrop = ringSat - compSat;
        const compRelSat = compSat / Math.max(1, compLum);
        const ringRelSat = ringSat / Math.max(1, ringLum);
        const lumOk = lumJump >= (extractHullQuad ? 8 : 12) && ringContrast >= 18;
        const chromaOk = lumJump >= -4 && satDrop >= 14 && ringContrast >= 26;
        if (!lumOk && !chromaOk) continue;
        // Compare relative chroma (sat / lum) so bright white paper on a dark floor under 2700K
        // warm lighting isn't rejected for having higher raw R-B than the darker floor.
        const satTooHigh =
          compSat > 74 ||
          (compSat > 58 && compRelSat > 0.29) ||
          (compSat > 36 && compSat > ringSat - 4 && compRelSat > ringRelSat + 0.03);
        if (compLum < 85 || satTooHigh) continue;
        if (lumStd > (compSat <= 32 && compLum >= 120 ? 68 : 52)) continue;

        const centerBias = 1 - Math.abs((minX + maxX) / (2 * dw) - 0.5) * 0.4;
        const lowerBias = 0.65 + 0.7 * ((minY + maxY) / (2 * dh));
        const whiteBonus = 1 / (1 + compSat / 24);
        const uniformBonus = 1 / (1 + lumStd / 20);
        const score =
          (Math.max(0, lumJump) + 0.55 * ringContrast + 0.4 * Math.max(0, satDrop)) *
          fillRatio *
          whiteBonus *
          uniformBonus *
          centerBias *
          lowerBias *
          Math.pow(count, 0.42);
        candidates.push({
          x0: minX * step,
          y0: minY * step,
          x1: (maxX + 1) * step,
          y1: (maxY + 1) * step,
          pixelArea: count * step * step,
          score,
          initQuad,
        });
      } else {
        if (ringContrast < (extractHullQuad ? 26 : 32)) continue;
        const centerBias = 1 - Math.abs((minX + maxX) / (2 * dw) - 0.5) * 0.45;
        const lowerBias = 0.7 + 0.6 * ((minY + maxY) / (2 * dh));
        const score = ringContrast * fillRatio * centerBias * lowerBias * Math.sqrt(count);
        candidates.push({
          x0: minX * step,
          y0: minY * step,
          x1: (maxX + 1) * step,
          y1: (maxY + 1) * step,
          pixelArea: count * step * step,
          score,
          initQuad,
        });
      }
    }
  };

  // Stage 1A: Multi-scale illumination + chroma-neutrality masks with morphological opening
  const rWide = Math.max(16, Math.round(Math.min(dw, dh) * 0.11));
  const rFine = Math.max(10, Math.round(Math.min(dw, dh) * 0.06));

  if (refType === 'A4_PAPER') {
    const globalThresh = Math.max(135, Math.min(238, p75 + 16));
    const peakWhiteThresh = Math.max(224, Math.min(244, p90 + 6));
    const maskStrong = new Uint8Array(dw * dh);
    const maskPercept = new Uint8Array(dw * dh);
    const maskFine = new Uint8Array(dw * dh);
    const maskGlobal = new Uint8Array(dw * dh);
    const maskPeakWhite = new Uint8Array(dw * dh);

    for (let y = yStart; y < yEnd; y++) {
      for (let x = xMargin; x < dw - xMargin; x++) {
        const gi = y * dw + x;
        const lum = lumGrid[gi]!;
        const sat = satGrid[gi]!;
        if (lum >= 85 && (sat <= 66 || (sat <= 76 && sat / Math.max(1, lum) <= 0.30))) {
          const localLum = boxMean(intLum, x, y, rWide);
          const localSat = boxMean(intSat, x, y, rWide);
          const dLum = lum - localLum;
          const dSat = localSat - sat;
          const relSat = sat / Math.max(1, lum);
          const localRelSat = localSat / Math.max(1, localLum);
          if (lum >= 110 && (sat <= 52 || relSat <= 0.27) && dLum >= 26) {
            maskStrong[gi] = 1;
          }
          if (
            lum >= 90 &&
            dLum + 0.55 * Math.max(0, dSat) >= 15 &&
            (sat <= 50 || dSat >= 6 || relSat <= localRelSat + 0.02)
          ) {
            maskPercept[gi] = 1;
          }
          if (sat <= 46 || relSat <= 0.26) {
            const fineLum = boxMean(intLum, x, y, rFine);
            const dFine = lum - fineLum;
            if (dFine >= 11 || (dFine >= 6 && dSat >= 10)) {
              maskFine[gi] = 1;
            }
          }
        }
        if (lum >= globalThresh && (sat <= 46 || sat / Math.max(1, lum) <= 0.26)) {
          maskGlobal[gi] = 1;
        }
        // High-purity white channel isolates bright A4 paper from adjacent off-white / checkerboard tiles
        if (lum >= peakWhiteThresh && sat <= 24) {
          maskPeakWhite[gi] = 1;
        }
      }
    }

    const maskOpened = morphOpen4(maskPercept, dw, dh, yStart, yEnd);
    const maskPeakOpened = morphOpen4(maskPeakWhite, dw, dh, yStart, yEnd);
    const maskDocClosed = morphClose4(maskStrong, dw, dh, yStart, yEnd);

    // 2-pass masked-background shadow healing: exclude Pass-1 foreground from local floor mean
    // so cast shadows cutting across a white A4 sheet don't create a moat inside the shadowed half.
    const intBgLum = new Float64Array(intW * (dh + 1));
    const intBgCnt = new Float64Array(intW * (dh + 1));
    for (let y = 0; y < dh; y++) {
      let rowBgL = 0;
      let rowBgC = 0;
      const rowOff = (y + 1) * intW;
      const prevOff = y * intW;
      for (let x = 0; x < dw; x++) {
        const gi = y * dw + x;
        if (!maskPercept[gi]) {
          rowBgL += lumGrid[gi]!;
          rowBgC += 1;
        }
        intBgLum[rowOff + x + 1] = intBgLum[prevOff + x + 1]! + rowBgL;
        intBgCnt[rowOff + x + 1] = intBgCnt[prevOff + x + 1]! + rowBgC;
      }
    }
    const maskShadowHeal = new Uint8Array(dw * dh);
    for (let y = yStart; y < yEnd; y++) {
      for (let x = xMargin; x < dw - xMargin; x++) {
        const gi = y * dw + x;
        const lum = lumGrid[gi]!;
        const sat = satGrid[gi]!;
        const localSat = boxMean(intSat, x, y, rWide);
        const neutralOk = sat <= 38 && (localSat < 8 || sat <= localSat - 2);
        if (!neutralOk) continue;
        if (maskPercept[gi]) {
          maskShadowHeal[gi] = 1;
          continue;
        }
        if (lum >= 88) {
          const x0 = Math.max(xMargin, x - rWide);
          const y0 = Math.max(yStart, y - rWide);
          const x1 = Math.min(dw - xMargin - 1, x + rWide);
          const y1 = Math.min(yEnd - 1, y + rWide);
          const cnt =
            intBgCnt[(y1 + 1) * intW + (x1 + 1)]! -
            intBgCnt[y0 * intW + (x1 + 1)]! -
            intBgCnt[(y1 + 1) * intW + x0]! +
            intBgCnt[y0 * intW + x0]!;
          if (cnt > 16) {
            const sum =
              intBgLum[(y1 + 1) * intW + (x1 + 1)]! -
              intBgLum[y0 * intW + (x1 + 1)]! -
              intBgLum[(y1 + 1) * intW + x0]! +
              intBgLum[y0 * intW + x0]!;
            if (lum - sum / cnt >= 20) {
              maskShadowHeal[gi] = 1;
            }
          }
        }
      }
    }

    collectFromMask(maskStrong, false);
    collectFromMask(maskDocClosed, false);
    collectFromMask(maskPeakWhite, false);
    collectFromMask(maskPeakOpened, false);
    collectFromMask(maskOpened, false);
    collectFromMask(maskShadowHeal, false);
    collectFromMask(maskPercept, false);
    collectFromMask(maskFine, false);
    collectFromMask(maskGlobal, false);
  } else {
    const maskLocalColor = new Uint8Array(dw * dh);
    const maskLocalHigh = new Uint8Array(dw * dh);
    const maskGlobalCard = new Uint8Array(dw * dh);
    for (let y = yStart; y < yEnd; y++) {
      for (let x = xMargin; x < dw - xMargin; x++) {
        const gi = y * dw + x;
        const r = rGrid[gi]!;
        const g = gGrid[gi]!;
        const b = bGrid[gi]!;
        const sat = satGrid[gi]!;
        const lDist = Math.hypot(
          r - boxMean(intR, x, y, rWide),
          g - boxMean(intG, x, y, rWide),
          b - boxMean(intB, x, y, rWide),
        );
        if (lDist >= 32 && sat >= 18) maskLocalColor[gi] = 1;
        if (lDist >= 46) maskLocalHigh[gi] = 1;

        const dr = r - meanR, dg = g - meanG, db = b - meanB;
        const dist2 = dr * dr + dg * dg + db * db;
        if ((sat >= 26 && dist2 >= 2800) || (dist2 >= 18000 && sat >= 14)) {
          maskGlobalCard[gi] = 1;
        }
      }
    }
    // Morphological closing seals internal IC chips/logos on small access cards so erosion
    // never slices off one side of the card.
    collectFromMask(morphClose4(maskLocalColor, dw, dh, yStart, yEnd), false);
    collectFromMask(morphClose4(maskLocalHigh, dw, dh, yStart, yEnd), false);
    collectFromMask(morphOpen4(maskLocalColor, dw, dh, yStart, yEnd), false);
    collectFromMask(morphOpen4(maskLocalHigh, dw, dh, yStart, yEnd), false);
    collectFromMask(maskGlobalCard, false);
  }

  // Stage 1B: Illumination-invariant Color-Sobel closed-quadrilateral contour finder (dual thresholds)
  const baseEdgeThresh = Math.max(16, Math.min(48, gradP82));
  for (const mult of [0.85, 1.25]) {
    const tEdge = baseEdgeThresh * mult;
    const edgeMask = new Uint8Array(dw * dh);
    for (let y = yStart; y < yEnd; y++) {
      for (let x = xMargin; x < dw - xMargin; x++) {
        const gi = y * dw + x;
        const gm = gradGrid[gi]!;
        if (gm >= tEdge) {
          edgeMask[gi] = 1;
        } else if (gm >= 13) {
          const localG = boxMean(intGrad, x, y, rFine);
          if (gm >= Math.max(14, localG * 1.9 * mult)) {
            edgeMask[gi] = 1;
          }
        }
      }
    }
    // Seal 1px gaps between opposite edge pixels, then invert into enclosed interior regions
    const interior = new Uint8Array(dw * dh);
    for (let y = yStart + 1; y < yEnd - 1; y++) {
      const row = y * dw;
      for (let x = xMargin + 1; x < dw - xMargin - 1; x++) {
        const i = row + x;
        if (edgeMask[i]) continue;
        const bridged =
          (edgeMask[i - 1] && edgeMask[i + 1]) || (edgeMask[i - dw] && edgeMask[i + dw]);
        if (!bridged) interior[i] = 1;
      }
    }
    collectFromMask(interior, true);
  }

  // Deduplicate near-identical candidates across generators (keep distinct overlapping hypotheses
  // like shadow-healed full sheet vs lit-only half, and preserve peak-white candidates even on
  // high-contrast checkerboard tile floors where many square tiles have higher coarse scores).
  candidates.sort((a, b) => b.score - a.score);
  const unique: CoarseCandidate[] = [];
  for (const cand of candidates) {
    const dup = unique.some((u) => {
      if (Boolean(u.initQuad) !== Boolean(cand.initQuad)) return false;
      const ix0 = Math.max(u.x0, cand.x0);
      const iy0 = Math.max(u.y0, cand.y0);
      const ix1 = Math.min(u.x1, cand.x1);
      const iy1 = Math.min(u.y1, cand.y1);
      if (ix1 <= ix0 || iy1 <= iy0) return false;
      const inter = (ix1 - ix0) * (iy1 - iy0);
      const a1 = (u.x1 - u.x0) * (u.y1 - u.y0);
      const a2 = (cand.x1 - cand.x0) * (cand.y1 - cand.y0);
      if (inter / Math.max(1, a1 + a2 - inter) <= 0.88) return false;
      if (u.initQuad && cand.initQuad) {
        const maxCornerDiff = Math.max(
          ...u.initQuad.map((p, idx) => dist(p, cand.initQuad![idx]!)),
        );
        if (maxCornerDiff > 4.5) return false;
      }
      return true;
    });
    if (!dup) unique.push(cand);
    if (unique.length >= 64) break;
  }

  // Stage 2 & 3: Full-res dual refinement + holistic physical verification & global best selection
  let best: VerifiedCandidate | null = null;

  for (const cand of unique) {
    const bw = cand.x1 - cand.x0;
    const bh = cand.y1 - cand.y0;
    const padX = Math.max(12, Math.round(bw * 0.28));
    const padY = Math.max(12, Math.round(bh * 0.28));
    const roi: Roi = {
      x: Math.max(0, cand.x0 - padX),
      y: Math.max(0, cand.y0 - padY),
      w: Math.min(width, cand.x1 + padX) - Math.max(0, cand.x0 - padX),
      h: Math.min(height, cand.y1 + padY) - Math.max(0, cand.y0 - padY),
    };

    const initialQuads: Quad[] = [];
    if (cand.initQuad) initialQuads.push(cand.initQuad);
    const snapped = deps.snapQuadInRoi(rgba, width, height, roi);
    if (snapped) initialQuads.push(snapped);

    for (const q0 of initialQuads) {
      const qRefined = refineQuadByGradient(
        rgba,
        width,
        height,
        q0,
        refType,
        deps.normalizeQuad,
      );
      const qArea = quadAreaPx(qRefined);
      if (qArea < Math.max(width * height * minFrac * 0.5, cand.pixelArea * 0.22)) continue;

      const verified = verifyAndScoreQuad(
        rgba,
        width,
        height,
        qRefined,
        refType,
        zoomFactor,
        minFrac,
        maxFrac,
        deps,
      );
      if (verified && (!best || verified.score > best.score)) {
        best = verified;
      }
    }
  }

  return best ? best.quad : null;
}

export type PassageSceneHint = 'DOORWAY' | 'ELEVATOR' | 'L_CORRIDOR' | 'T_JUNCTION' | 'STAIR';

export interface PassageSpanResult {
  readonly segment: readonly [Point2D, Point2D];
  readonly spanCm: number;
  readonly leftSlope: number;
  readonly rightSlope: number;
  readonly kind?: 'jamb' | 'passage';
}

/**
 * Detect left & right passage boundaries on non-doorway scenes: staircases (wood/stone/concrete
 * treads flanked by walls, stringers, ropes, spindles, or glass balustrades), straight corridors,
 * hallways, and booth aisles.
 *
 * Combines two complementary physical cues anchored to the detected floor reference quad:
 * 1. Multi-row ground-plane floor/tread termination walk (color departure + balustrade/railing
 *    high-frequency texture jump + anti-grout/plank-seam lookahead + slanted linear fit).
 * 2. Upward-converging sidewall/baseboard/stair-stringer Radon tracing starting at `y = refCy`
 *    and climbing upward until the corridor back wall or stair top.
 */
function detectConvergingPassageSpan(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  refQuad: Quad,
  measureSpanCm: (segment: readonly [Point2D, Point2D]) => number | null,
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
    const nRows = 7;
    for (let k = 0; k < nRows; k++) {
      const y = refTopY + (0.08 + (k / (nRows - 1)) * 0.84) * refH;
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

    // Robust slanted linear fit x(y) = xAtMid + slope * (y - refCy) using pairwise median slope
    const slopes: number[] = [];
    for (let i = 0; i < hits.length; i++) {
      for (let j = i + 1; j < hits.length; j++) {
        const dy = hits[j]!.y - hits[i]!.y;
        if (Math.abs(dy) >= refH * 0.22) {
          slopes.push((hits[j]!.x - hits[i]!.x) / dy);
        }
      }
    }
    const rawSlope = slopes.length > 0 ? medianOf(slopes) : 0;
    const slope = Math.max(-1.4, Math.min(1.4, rawSlope));
    const intercepts = hits.map((h) => h.x - slope * (h.y - refCy));
    const xAtMid = medianOf(intercepts);
    const resids = hits.map((h) => Math.abs(h.x - (xAtMid + slope * (h.y - refCy))));
    const mad = medianOf(resids);
    const tol = Math.max(5.5, width * 0.014);
    const inliers = hits.filter((_, i) => resids[i]! <= tol);
    if (inliers.length < 4 || mad > tol) return null;

    const meanStep = inliers.reduce((s, h) => s + h.step, 0) / inliers.length;
    return { xAtMid, slope, mad, inliers: inliers.length, meanStep };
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
      const wallStep = Math.min(patchDiff, nearStep * 1.35 + 10);

      const outR = outwardRoughness(x + outDir * 2, y, outDir);
      const inR = outwardRoughness(x + inDir * 2, y, inDir);
      const texStep = Math.max(0, outR - inR * 1.35) * 1.45;
      const eff = Math.max(wallStep, texStep);

      if (eff >= 22) {
        sumScore += Math.tanh(eff / 58) * 100;
        strongCnt++;
        missStreak = 0;
        maxReach = frac;
      } else {
        missStreak++;
        // Stop cleanly once ray hits corridor back wall above the floor baseboard
        if (k >= 4 && missStreak >= 4) break;
      }
    }

    if (strongCnt < 6 || maxReach < 0.24 || validCnt < 7) {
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

  // Case 1 & Case 2: Fuse converging sidewall pairs with exact ground-plane floor/tread endpoints
  interface ConvPair {
    readonly xL: number;
    readonly xR: number;
    readonly sL: number;
    readonly sR: number;
    readonly cm: number;
    readonly score: number;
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

      // Prefer exact ground-plane floor/tread walk endpoints when they agree with the converging rays
      const agreeL = floorL && Math.abs(floorL.xAtMid - L.xBase) <= width * 0.14;
      const agreeR = floorR && Math.abs(floorR.xAtMid - R.xBase) <= width * 0.14;
      const xL = agreeL ? floorL!.xAtMid : L.xBase;
      const xR = agreeR ? floorR!.xAtMid : R.xBase;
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
      });
    }
  }

  if (pairs.length > 0) {
    pairs.sort((a, b) => b.score - a.score);
    const best = pairs[0]!;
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

  return null;
}

/**
 * Automatically locate the left & right inner vertical doorway/elevator jambs at the floor
 * threshold plane above a detected floor reference quad.
 */
function detectDoorJambSpan(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  refQuad: Quad,
  measureSpanCm: (segment: readonly [Point2D, Point2D]) => number | null,
): PassageSpanResult | null {
  if (width < 80 || height < 80 || rgba.length < width * height * 4) return null;

  const refMinX = Math.min(refQuad[0][0], refQuad[1][0], refQuad[2][0], refQuad[3][0]);
  const refMaxX = Math.max(refQuad[0][0], refQuad[1][0], refQuad[2][0], refQuad[3][0]);
  const refTopY = Math.min(refQuad[0][1], refQuad[1][1], refQuad[2][1], refQuad[3][1]);
  const refBotY = Math.max(refQuad[0][1], refQuad[1][1], refQuad[2][1], refQuad[3][1]);
  const refMidY = (refTopY + refBotY) / 2;

  const yRef = refTopY;
  const yBotScan = Math.max(height * 0.25, refTopY - height * 0.05);
  const yTopScan = Math.max(height * 0.06, yBotScan - height * 0.50);
  if (yBotScan - yTopScan < height * 0.16) return null;

  const nY = 26;
  const offNear = Math.max(2, Math.round(width * 0.005));
  const offFar = Math.max(5, Math.round(width * 0.014));
  const stepX = Math.max(2, Math.round(width / 220));

  const edgeStepAt = (x: number, y: number) => {
    const l1 = sampleRgbAvg(rgba, width, height, x - offNear, y);
    const l2 = sampleRgbAvg(rgba, width, height, x - offFar, y);
    const r1 = sampleRgbAvg(rgba, width, height, x + offNear, y);
    const r2 = sampleRgbAvg(rgba, width, height, x + offFar, y);
    const lR = (l1[0] + l2[0]) * 0.5;
    const lG = (l1[1] + l2[1]) * 0.5;
    const lB = (l1[2] + l2[2]) * 0.5;
    const rR = (r1[0] + r2[0]) * 0.5;
    const rG = (r1[1] + r2[1]) * 0.5;
    const rB = (r1[2] + r2[2]) * 0.5;
    const stepRgb = Math.hypot(rR - lR, rG - lG, rB - lB);
    const nearRgb = Math.hypot(r1[0] - l1[0], r1[1] - l1[1], r1[2] - l1[2]);
    const farRgb = Math.hypot(r2[0] - l2[0], r2[1] - l2[1], r2[2] - l2[2]);
    // Require BOTH near and far bilateral region contrast so thin 1–3 px elevator center seams
    // (where l2 and r2 share the exact same door panel color) can never trigger a false jamb peak.
    const eff = Math.min(stepRgb, nearRgb * 1.15, farRgb * 1.25);
    const dLum = 0.299 * rR + 0.587 * rG + 0.114 * rB - (0.299 * lR + 0.587 * lG + 0.114 * lB);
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
      if (eff >= 20) strongCount++;
      // Smooth soft saturation avoids flat 120-clamp plateaus that shifted peaks into dark casings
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
      score: support >= 0.62 ? meanStep * support * support : 0,
      support,
      meanStep,
      signedLum: signedLum / valid,
    };
  };

  const findRayFootY = (
    x0: number,
    slope: number,
    baseMeanStep: number,
    baseSignedLum: number,
    fine = false,
  ) => {
    const sign = Math.sign(baseSignedLum) || 1;
    const yMax = Math.min(height - 6, refMidY + height * 0.04);
    const thresh = Math.max(16, baseMeanStep * (fine ? 0.36 : 0.42));
    const stepY = fine ? 1 : 2;
    const dxFine = Math.max(2, Math.round(width * 0.0045));
    let lastStrongY = yBotScan;
    let missStreak = 0;
    for (let y = yBotScan; y <= yMax; y += stepY) {
      const x = x0 + slope * (y - yRef);
      if (x < offFar + 2 || x > width - offFar - 3) break;
      let eff: number;
      let dLum: number;
      if (fine) {
        const l1 = sampleRgbBilinear(rgba, width, height, x - dxFine, y);
        const r1 = sampleRgbBilinear(rgba, width, height, x + dxFine, y);
        eff = Math.hypot(r1[0] - l1[0], r1[1] - l1[1], r1[2] - l1[2]);
        dLum =
          0.299 * r1[0] + 0.587 * r1[1] + 0.114 * r1[2] -
          (0.299 * l1[0] + 0.587 * l1[1] + 0.114 * l1[2]);
      } else {
        const s = edgeStepAt(x, y);
        eff = s.eff;
        dLum = s.dLum;
      }
      const samePolarity = Math.abs(baseSignedLum) < 14 || dLum * sign > 0;
      if (eff >= thresh && samePolarity) {
        lastStrongY = y;
        missStreak = 0;
      } else {
        missStreak++;
        if (missStreak >= (fine ? 4 : 3)) break;
      }
    }
    return lastStrongY;
  };

  /** Sub-pixel refinement of a detected vertical jamb ray using centered bilinear gradient peaks + RANSAC TLS. */
  const refineJambRay = (
    x0Init: number,
    slopeInit: number,
    baseSignedLum: number,
  ): { x0: number; slope: number } => {
    const sign = Math.sign(baseSignedLum);
    const searchR = Math.max(5, Math.round(width * 0.012));
    const nSt = 24;
    const pts: { x: number; y: number; w: number }[] = [];
    for (let k = 0; k < nSt; k++) {
      const y = yTopScan + (k / (nSt - 1)) * (yBotScan - yTopScan);
      const xPred = x0Init + slopeInit * (y - yRef);
      if (xPred < searchR + 4 || xPred > width - searchR - 5) continue;
      let bestDx = 0;
      let bestSc = -1;
      const scArr = new Float32Array(2 * searchR + 1);
      for (let dx = -searchR; dx <= searchR; dx++) {
        const x = xPred + dx;
        const l1 = sampleRgbBilinear(rgba, width, height, x - 1.2, y);
        const r1 = sampleRgbBilinear(rgba, width, height, x + 1.2, y);
        const l2 = sampleRgbBilinear(rgba, width, height, x - 3.0, y);
        const r2 = sampleRgbBilinear(rgba, width, height, x + 3.0, y);
        const dLum =
          0.299 * (r1[0] + r2[0] - l1[0] - l2[0]) * 0.5 +
          0.587 * (r1[1] + r2[1] - l1[1] - l2[1]) * 0.5 +
          0.114 * (r1[2] + r2[2] - l1[2] - l2[2]) * 0.5;
        if (Math.abs(baseSignedLum) >= 14 && dLum * sign <= 0) {
          scArr[dx + searchR] = 0;
          continue;
        }
        const gNear = Math.hypot(r1[0] - l1[0], r1[1] - l1[1], r1[2] - l1[2]);
        const gMid = Math.hypot(r2[0] - l2[0], r2[1] - l2[1], r2[2] - l2[2]);
        const val = (0.7 * gNear + 0.3 * gMid) * (1 - 0.08 * (Math.abs(dx) / searchR));
        scArr[dx + searchR] = val;
        if (val > bestSc) {
          bestSc = val;
          bestDx = dx;
        }
      }
      if (bestSc >= 18) {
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
    // line: a*x + b*y + c = 0 => x(y) = -(b*y + c)/a = x0 + slope*(y - yRef)
    const [a, b, c] = line;
    const slope = -b / a;
    const x0 = -(b * yRef + c) / a;
    if (!Number.isFinite(slope) || !Number.isFinite(x0)) return { x0: x0Init, slope: slopeInit };
    if (Math.abs(slope - slopeInit) > 0.08 || Math.abs(x0 - x0Init) > searchR + 2) {
      return { x0: x0Init, slope: slopeInit };
    }
    return { x0, slope };
  };

  // Wider slope grid supports up to ±8° handheld camera roll and strong perspective convergence
  const leftSlopes = [-0.08, -0.05, -0.02, 0.01, 0.04, 0.07, 0.10, 0.13, 0.16, 0.19, 0.22, 0.25, 0.28];
  const rightSlopes = [0.08, 0.05, 0.02, -0.01, -0.04, -0.07, -0.10, -0.13, -0.16, -0.19, -0.22, -0.25, -0.28];

  interface Peak {
    readonly x: number;
    readonly slope: number;
    readonly score: number;
    readonly meanStep: number;
    readonly signedLum: number;
  }

  const findPeaks = (xStart: number, xEnd: number, slopes: readonly number[]): Peak[] => {
    if (xEnd <= xStart) return [];
    // Track positive-polarity (dark->bright) and negative-polarity (bright->dark) profiles separately
    // so the outer edge of a narrow 2–4 cm rubber gasket or black aluminum mullion never suppresses
    // its opposite-polarity inner opening edge during NMS.
    const posProf: Peak[] = [];
    const negProf: Peak[] = [];
    for (let x = xStart; x <= xEnd; x += stepX) {
      let bestPos: Peak = { x, slope: 0, score: 0, meanStep: 0, signedLum: 0 };
      let bestNeg: Peak = { x, slope: 0, score: 0, meanStep: 0, signedLum: 0 };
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
    const rad = Math.max(3, Math.round((width * 0.020) / stepX));
    const nms = (profile: Peak[]) =>
      profile.filter((p, i) => {
        if (p.score < 20) return false;
        for (let j = Math.max(0, i - rad); j <= Math.min(profile.length - 1, i + rad); j++) {
          if (profile[j]!.score > p.score) return false;
          if (profile[j]!.score === p.score && j < i) return false;
        }
        return true;
      });
    return [...nms(posProf), ...nms(negProf)];
  };

  // Anchor search ranges to the floor reference quad (not fixed 0.48/0.52) so yawed doorways pass
  const leftPeaks = findPeaks(
    Math.round(width * 0.03),
    Math.round(Math.min(width * 0.78, refMinX + width * 0.05)),
    leftSlopes,
  );
  const rightPeaks = findPeaks(
    Math.round(Math.max(width * 0.22, refMaxX - width * 0.05)),
    Math.round(width * 0.97),
    rightSlopes,
  );

  interface PairCand {
    readonly L: Peak;
    readonly R: Peak;
    readonly xL: number;
    readonly xR: number;
    readonly yFootL: number;
    readonly yFootR: number;
    readonly cm: number;
    readonly pairScore: number;
  }

  const validPairs: PairCand[] = [];
  for (const L of leftPeaks) {
    for (const R of rightPeaks) {
      if (R.x - L.x < width * 0.24) continue;
      // Vertical doorway jambs converge downward (L.slope >= R.slope) even under camera roll
      if (L.slope - R.slope < -0.03) continue;
      if (Math.abs(L.slope + R.slope) > 0.30) continue;

      const rawYL = findRayFootY(L.x, L.slope, L.meanStep, L.signedLum, false);
      const rawYR = findRayFootY(R.x, R.slope, R.meanStep, R.signedLum, false);
      const yMinClamp = refTopY - height * 0.12;
      const yMaxClamp = refMidY + height * 0.04;
      let yFootL = Math.max(yMinClamp, Math.min(yMaxClamp, rawYL));
      let yFootR = Math.max(yMinClamp, Math.min(yMaxClamp, rawYR));
      if (Math.abs(yFootL - yFootR) > height * 0.12) {
        const mid = (yFootL + yFootR) / 2;
        yFootL = mid;
        yFootR = mid;
      }
      const xL = L.x + L.slope * (yFootL - yRef);
      const xR = R.x + R.slope * (yFootR - yRef);
      if (xL < width * 0.02 || xR > width * 0.98 || xR - xL < width * 0.20) continue;

      const cm = measureSpanCm([
        [xL, yFootL],
        [xR, yFootR],
      ]);
      if (cm === null || cm < 55 || cm > 185) continue;

      const oppositePolarity = L.signedLum * R.signedLum < -80;
      const polarityBonus = oppositePolarity ? 1.55 : 0.85;
      const tiltSym = 1 / (1 + Math.abs(L.slope + R.slope) * 4.5);
      const centerSym = 1 - Math.abs((xL + xR) / (2 * width) - 0.5) * 0.35;
      validPairs.push({
        L,
        R,
        xL,
        xR,
        yFootL,
        yFootR,
        cm,
        pairScore: Math.sqrt(L.score * R.score) * polarityBonus * tiltSym * centerSym,
      });
    }
  }
  if (validPairs.length === 0) return null;

  validPairs.sort((a, b) => b.pairScore - a.pairScore);
  let chosen = validPairs[0]!;
  // Prefer strictly inner opposite-polarity jamb opening over outer casing trim.
  // A solid doorframe casing creates an outer step and an inner step of opposite sign inset by
  // 1.2%–12% of image width; even when a half-open door lowers contrast on one inner side, the
  // opposite-sign nested pair is unambiguously the true clear inner opening.
  for (const p of validPairs) {
    const insetL = p.xL - chosen.xL;
    const insetR = chosen.xR - p.xR;
    const strictlyNarrower =
      p.xL >= chosen.xL - 6 &&
      p.xR <= chosen.xR + 6 &&
      p.xR - p.xL < chosen.xR - chosen.xL - width * 0.012;
    if (!strictlyNarrower || p.L.signedLum * p.R.signedLum >= -60) continue;

    // Supports narrow 2 cm rubber elevator gaskets (0.6% W) up to wide 15 cm wooden casings (13% W)
    const casingLikeL = insetL > width * 0.0055 && insetL < width * 0.13 && p.L.signedLum * chosen.L.signedLum < 0;
    const casingLikeR = insetR > width * 0.0055 && insetR < width * 0.13 && p.R.signedLum * chosen.R.signedLum < 0;
    const oppositeCasingPair =
      (casingLikeL || Math.abs(insetL) <= width * 0.015) &&
      (casingLikeR || Math.abs(insetR) <= width * 0.015) &&
      (casingLikeL || casingLikeR);

    const minRatio = oppositeCasingPair ? 0.32 : 0.68;
    if (p.pairScore >= chosen.pairScore * minRatio) {
      chosen = p;
    }
  }

  // Sub-pixel refinement of the winning left & right inner jamb rays + precise floor foot corners
  const refL = refineJambRay(chosen.L.x, chosen.L.slope, chosen.L.signedLum);
  const refR = refineJambRay(chosen.R.x, chosen.R.slope, chosen.R.signedLum);
  const fineYL = findRayFootY(refL.x0, refL.slope, chosen.L.meanStep, chosen.L.signedLum, true);
  const fineYR = findRayFootY(refR.x0, refR.slope, chosen.R.meanStep, chosen.R.signedLum, true);
  let yL = Math.max(refTopY - height * 0.12, Math.min(refMidY + height * 0.04, fineYL));
  let yR = Math.max(refTopY - height * 0.12, Math.min(refMidY + height * 0.04, fineYR));
  if (Math.abs(yL - yR) > height * 0.12) {
    const mid = (yL + yR) / 2;
    yL = mid;
    yR = mid;
  }
  const xL = refL.x0 + refL.slope * (yL - yRef);
  const xR = refR.x0 + refR.slope * (yR - yRef);
  const refinedCm =
    xL >= width * 0.02 && xR <= width * 0.98 && xR - xL >= width * 0.20
      ? measureSpanCm([
          [xL, yL],
          [xR, yR],
        ])
      : null;

  if (refinedCm !== null && refinedCm >= 55 && refinedCm <= 185) {
    return {
      segment: [
        [Math.round(xL * 10) / 10, Math.round(yL * 10) / 10],
        [Math.round(xR * 10) / 10, Math.round(yR * 10) / 10],
      ],
      spanCm: refinedCm,
      leftSlope: refL.slope,
      rightSlope: refR.slope,
      kind: 'jamb',
    };
  }

  return {
    segment: [
      [Math.round(chosen.xL), Math.round(chosen.yFootL)],
      [Math.round(chosen.xR), Math.round(chosen.yFootR)],
    ],
    spanCm: chosen.cm,
    leftSlope: chosen.L.slope,
    rightSlope: chosen.R.slope,
    kind: 'jamb',
  };
}

/**
 * Unified universal passage boundary detector covering all 5 real-world indoor delivery scenes:
 * - Tier 1 (`detectDoorJambSpan`): doorways, elevator frames, glass mullions, half-open door leaves.
 * - Tier 2/3 (`detectConvergingPassageSpan`): staircases (treads + walls/ropes/balusters/glass),
 *   straight corridors, hallways, L/T arms, and exhibition/office aisles.
 */
export function detectPassageSpanDeep(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  refQuad: Quad,
  measureSpanCm: (segment: readonly [Point2D, Point2D]) => number | null,
  sceneHint: PassageSceneHint = 'DOORWAY',
): PassageSpanResult | null {
  if (width < 80 || height < 80 || rgba.length < width * height * 4) return null;
  const preferConverging =
    sceneHint === 'STAIR' || sceneHint === 'L_CORRIDOR' || sceneHint === 'T_JUNCTION';
  if (preferConverging) {
    return (
      detectConvergingPassageSpan(rgba, width, height, refQuad, measureSpanCm) ??
      detectDoorJambSpan(rgba, width, height, refQuad, measureSpanCm)
    );
  }
  return (
    detectDoorJambSpan(rgba, width, height, refQuad, measureSpanCm) ??
    detectConvergingPassageSpan(rgba, width, height, refQuad, measureSpanCm)
  );
}
