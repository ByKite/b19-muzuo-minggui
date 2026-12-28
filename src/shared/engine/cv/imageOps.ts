import type { Point2D } from '../../types';

export type Quad = readonly [Point2D, Point2D, Point2D, Point2D];
export type Roi = { x: number; y: number; w: number; h: number };

export interface GroundPlaneContext {
  readonly width: number;
  readonly height: number;
  readonly fPx: number;
  readonly cx: number;
  readonly cy: number;
  readonly k1: number;
  readonly zoomFactor: number;
  readonly refType: 'A4_PAPER' | 'ID1_ACCESS_CARD';
  readonly orientation: 'LANDSCAPE' | 'PORTRAIT';
  readonly refDimsCm: readonly [number, number];
  readonly H_pxToCm: readonly (readonly number[])[];
  readonly H_cmToPx: readonly (readonly number[])[];
  readonly originCm: Point2D;
  readonly rightDirCm: Point2D;
  readonly fwdDirCm: Point2D;
  readonly upVecCam: readonly [number, number, number];
  readonly R: readonly (readonly number[])[];
  readonly t: readonly [number, number, number];
  readonly undistort: (pt: Point2D) => Point2D;
  readonly distort: (pt: Point2D) => Point2D;
  readonly pxToCorridorCm: (pt: Point2D) => Point2D | null;
  readonly corridor3DToPx: (latCm: number, fwdCm: number, heightUpCm?: number) => Point2D | null;
}

export const dist = (a: Point2D, b: Point2D) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const cross = (a: Point2D, b: Point2D, c: Point2D) =>
  (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);

export const dot3 = (a: readonly number[], b: readonly number[]) =>
  a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
export const norm3 = (a: readonly number[]) => Math.hypot(a[0]!, a[1]!, a[2]!);
export const cross3 = (a: readonly number[], b: readonly number[]): [number, number, number] => [
  a[1]! * b[2]! - a[2]! * b[1]!,
  a[2]! * b[0]! - a[0]! * b[2]!,
  a[0]! * b[1]! - a[1]! * b[0]!,
];

// Fast sRGB [0..255] -> linear LUT for perceptual CIE Lab conversion
const SRGB_LIN_LUT = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  const c = i / 255;
  SRGB_LIN_LUT[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}
const labF = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);

/** Convert sRGB [0..255] to CIE L*a*b* (D65). */
export function rgbToLab(r: number, g: number, b: number): [number, number, number] {
  const rl = SRGB_LIN_LUT[Math.max(0, Math.min(255, Math.round(r)))]!;
  const gl = SRGB_LIN_LUT[Math.max(0, Math.min(255, Math.round(g)))]!;
  const bl = SRGB_LIN_LUT[Math.max(0, Math.min(255, Math.round(b)))]!;
  const x = (0.4124564 * rl + 0.3575761 * gl + 0.1804375 * bl) / 0.95047;
  const y = 0.2126729 * rl + 0.7151522 * gl + 0.0721750 * bl;
  const z = (0.0193339 * rl + 0.1191920 * gl + 0.9503041 * bl) / 1.08883;
  const fx = labF(x);
  const fy = labF(y);
  const fz = labF(z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

/** Perceptual Euclidean distance in CIE Lab space (ΔE76). */
export function labDist(a: readonly [number, number, number], b: readonly [number, number, number]): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

export function quadAreaPx(q: Quad): number {
  return Math.abs(cross(q[0], q[1], q[2]) + cross(q[0], q[2], q[3])) / 2;
}

/** Order 4 convex points clockwise starting from top-left (min x + y). */
export function orderQuadCW(pts: readonly Point2D[]): Quad {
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
export function boundaryToQuad(boundary: Point2D[]): Quad | null {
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
export function morphOpen4(src: Uint8Array, dw: number, dh: number, yStart: number, yEnd: number): Uint8Array {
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

export function sampleRgbAvg(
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
export function sampleRgbBilinear(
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
export function morphClose4(src: Uint8Array, dw: number, dh: number, yStart: number, yEnd: number): Uint8Array {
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

export function medianOf(values: number[]): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

/** Fit an infinite line a*x + b*y + c = 0 (a^2 + b^2 = 1) using deterministic RANSAC + TLS refit. */
export function fitLineRansac(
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
