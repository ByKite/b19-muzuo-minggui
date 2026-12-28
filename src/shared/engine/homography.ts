import type { PhotoCalibrationInput, PhotoCalibrationResult, Point2D } from '../types';
import {
  detectPassageSpanDeep,
  detectReferenceQuadDeep,
  type GroundPlaneContext,
  type PassageSceneHint,
  type PassageSpanResult,
} from './quadDetector';
export type { GroundPlaneContext, PassageSceneHint, PassageSpanResult } from './quadDetector';

type Quad = NonNullable<PhotoCalibrationInput['refCornersPx']>;
type Matrix = readonly (readonly number[])[];
type Segment = PhotoCalibrationInput['primarySegmentPx'];
type Roi = { x: number; y: number; w: number; h: number };
type CalibrationInput = PhotoCalibrationInput & {
  readonly orientationOverride?: 'AUTO' | 'LANDSCAPE' | 'PORTRAIT';
  readonly distortionK1?: number;
};
type CalibrationOutput = PhotoCalibrationResult & {
  readonly detectedOrientation?: 'LANDSCAPE' | 'PORTRAIT';
  readonly orientationAmbiguous?: boolean;
  readonly qualityTier?: 'HIGH' | 'WIDE_UNCERTAINTY' | 'REVIEW';
};
const unitSquare: Quad = [[0, 0], [1, 0], [1, 1], [0, 1]];
const distance = (a: Point2D, b: Point2D) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const cross = (a: Point2D, b: Point2D, c: Point2D) =>
  (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);

function solve(rows: number[][]) {
  const n = rows.length;
  for (let i = 0; i < n; i++) {
    let pivot = i;
    for (let j = i + 1; j < n; j++) if (Math.abs(rows[j][i]) > Math.abs(rows[pivot][i])) pivot = j;
    [rows[i], rows[pivot]] = [rows[pivot], rows[i]];
    const divisor = rows[i][i];
    if (!Number.isFinite(divisor) || Math.abs(divisor) < 1e-12) throw new Error('标定矩阵奇异');
    for (let j = i; j <= n; j++) rows[i][j] /= divisor;
    for (let k = 0; k < n; k++) {
      if (k === i) continue;
      const factor = rows[k][i];
      for (let j = i; j <= n; j++) rows[k][j] -= factor * rows[i][j];
    }
  }
  return rows.map(r => r[n]);
}

function multiply(a: Matrix, b: Matrix) {
  return a.map(row => b[0].map((_, j) => row.reduce((sum, v, k) => sum + v * b[k][j], 0)));
}

function normalize(pts: readonly Point2D[]) {
  if (pts.length !== 4) throw new Error('需要四角坐标');
  const x = pts.reduce((s, p) => s + p[0], 0) / 4, y = pts.reduce((s, p) => s + p[1], 0) / 4;
  const scale = 4 * Math.SQRT2 / pts.reduce((s, p) => s + distance(p, [x, y]), 0);
  const points = pts.map(([u, v]): Point2D => [(u - x) * scale, (v - y) * scale]);
  const turns = points.map((p, i) => cross(p, points[(i + 1) % 4], points[(i + 2) % 4]));
  if (!turns.every(t => t > 1e-7) && !turns.every(t => t < -1e-7)) throw new Error('四角必须按顺序围成凸四边形');
  return { points, transform: [[scale, 0, -scale * x], [0, scale, -scale * y], [0, 0, 1]],
    inverse: [[1 / scale, 0, x], [0, 1 / scale, y], [0, 0, 1]] };
}

export function solvePlanarHomography(srcPts: readonly Point2D[], dstPts: readonly Point2D[]) {
  const src = normalize(srcPts), dst = normalize(dstPts);
  const h = solve(src.points.flatMap(([x, y], i) => {
    const [u, v] = dst.points[i];
    return [[x, y, 1, 0, 0, 0, -u * x, -u * y, u], [0, 0, 0, x, y, 1, -v * x, -v * y, v]];
  }));
  const H = multiply(multiply(dst.inverse, [h.slice(0, 3), h.slice(3, 6), [h[6], h[7], 1]]), src.transform);
  const scale = Math.abs(H[2][2]) > 1e-12 ? H[2][2] : Math.hypot(...H.flat());
  return H.map(row => row.map(v => v / scale));
}

function dot(row: readonly number[], [x, y]: Point2D) {
  return row[0] * x + row[1] * y + row[2];
}

export function projectHomographyPoint(H: Matrix, pt: Point2D): Point2D {
  const d = dot(H[2], pt);
  if (!Number.isFinite(d) || Math.abs(d) < 1e-10) throw new Error('测量点位于消失线上');
  return [dot(H[0], pt) / d, dot(H[1], pt) / d];
}

function span(H: Matrix, [a, b]: Segment) {
  if (dot(H[2], a) * dot(H[2], b) <= 0) throw new Error('测量线穿过消失线');
  const value = distance(projectHomographyPoint(H, a), projectHomographyPoint(H, b));
  if (!Number.isFinite(value) || value <= 0) throw new Error('测量线无效');
  return value;
}

/** Brown–Conrady radial projection in pixel coordinates. */
export function distortPoint(pt: Point2D, w: number, h: number, fPx: number, k1: number, k2 = 0): Point2D {
  if (!(w > 0 && h > 0 && fPx > 0) || ![...pt, k1, k2].every(Number.isFinite)) throw new Error('畸变参数无效');
  const x = (pt[0] - w / 2) / fPx, y = (pt[1] - h / 2) / fPx;
  const r2 = x * x + y * y, radial = 1 + k1 * r2 + k2 * r2 * r2;
  return [w / 2 + fPx * x * radial, h / 2 + fPx * y * radial];
}

/** Invert radial distortion with safeguarded Newton steps on the monotone branch. */
export function undistortPoint(pt: Point2D, w: number, h: number, fPx: number, k1: number, k2 = 0): Point2D {
  if (!(w > 0 && h > 0 && fPx > 0) || ![...pt, k1, k2].every(Number.isFinite)) throw new Error('畸变参数无效');
  const xd = (pt[0] - w / 2) / fPx, yd = (pt[1] - h / 2) / fPx;
  const rd = Math.hypot(xd, yd);
  if (rd < 1e-12 || (k1 === 0 && k2 === 0)) return pt;
  const radial = (r: number) => r * (1 + k1 * r * r + k2 * r ** 4);
  const derivative = (r: number) => 1 + 3 * k1 * r * r + 5 * k2 * r ** 4;
  let lo = 0, hi = Math.max(1, rd * 2);
  for (let i = 0; i < 32 && derivative(hi) > 1e-8; i++) hi *= 2;
  if (derivative(hi) <= 1e-8) {
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      if (derivative(mid) > 1e-8) lo = mid; else hi = mid;
    }
    hi = lo;
  } else {
    hi = Math.max(hi, rd * 2 + 1);
  }
  const maxRd = radial(hi);
  const target = Math.min(rd, maxRd);
  lo = 0;
  let ru = Math.min(target, hi);
  for (let i = 0; i < 6; i++) {
    const error = radial(ru) - target, slope = derivative(ru);
    if (Math.abs(error) < 1e-12 || !(slope > 1e-8)) break;
    if (error > 0) hi = ru; else lo = ru;
    const next = ru - error / slope;
    ru = next > lo && next < hi ? next : (lo + hi) / 2;
  }
  const factor = ru / rd;
  return [w / 2 + fPx * xd * factor, h / 2 + fPx * yd * factor];
}

// 单位正方形的两个消失方向。用竖线或正交约束消除透视缩短，再判定纸张方向。
function resolvedZoom(input: PhotoCalibrationInput) {
  const z = input.zoomFactor;
  return typeof z === 'number' && Number.isFinite(z) && z > 0 ? z : 1;
}

function resolvedFocal35mm(input: PhotoCalibrationInput) {
  if (typeof input.focal35mmEquiv === 'number' && Number.isFinite(input.focal35mmEquiv)) {
    return input.focal35mmEquiv;
  }
  return 26 * resolvedZoom(input);
}

function reference(input: CalibrationInput, q: Quad, forcedFocal?: number, forcedOrientation?: 'LANDSCAPE' | 'PORTRAIT') {
  const H = solvePlanarHomography(unitSquare, q);
  const cx = input.imageWidthPx / 2, cy = input.imageHeightPx / 2;
  const g = H[2][0], h = H[2][1];
  const a = H[0][0] - cx * g, b = H[0][1] - cx * h;
  const d = H[1][0] - cy * g, e = H[1][1] - cy * h;
  const focal35 = resolvedFocal35mm(input);
  const f0 = forcedFocal ?? focal35 / 36 * Math.max(input.imageWidthPx, input.imageHeightPx);
  const etaOrth = Math.abs(g * h) / Math.max(1e-20, g * g + h * h);
  let f2 = etaOrth >= 0.08 ? -(a * b + d * e) / (g * h) : NaN;
  if (input.verticalTopPx) {
    const [x, y] = input.primarySegmentPx[0], [u, v] = input.verticalTopPx;
    const line = (y - v) * (d * h - g * e) + (u - x) * (g * b - a * h);
    const verticalF2 = -((x - cx) * (v - cy) - (y - cy) * (u - cx)) * (a * e - b * d) / line;
    if (Number.isFinite(verticalF2) && verticalF2 > 0) f2 = verticalF2;
  }
  const hasExplicitFocal = input.focal35mmEquiv !== undefined || input.zoomFactor !== undefined;
  const f = (input.verticalTopPx || !hasExplicitFocal) && f2 > 0.1 * f0 ** 2 && f2 < 60 * f0 ** 2 ? Math.sqrt(f2) : f0;
  const [long, short] = input.refType === 'A4_PAPER' ? [29.7, 21] : [8.56, 5.4];
  const orientation = forcedOrientation ?? (Math.hypot(a, d, f * g) >= Math.hypot(b, e, f * h) ? 'LANDSCAPE' : 'PORTRAIT');
  const [width, height] = orientation === 'LANDSCAPE' ? [long, short] : [short, long];
  const dst: Quad = [[0, 0], [width, 0], [width, height], [0, height]];
  const ratio = width / height;
  const denominator = g * g - ratio ** 2 * h * h;
  const etaR = Math.abs(denominator) / Math.max(1e-20, g * g + ratio ** 2 * h * h);
  const metricF2 = etaR >= 0.08
    ? (ratio ** 2 * (b * b + e * e) - a * a - d * d) / denominator
    : NaN;
  const rawMetricF = Number.isFinite(metricF2) && metricF2 > 0.1 * f0 ** 2 && metricF2 < 60 * f0 ** 2 ? Math.sqrt(metricF2) : null;
  // On phone photos with known zoomFactor and no vertical line, bound metricF around f0 so
  // near-parallel paper poses never degrade SE(3) rigid-plane projection with noisy vanishing points.
  const metricF = forcedFocal ?? (
    hasExplicitFocal && !input.verticalTopPx
      ? (rawMetricF !== null && rawMetricF >= 0.88 * f0 && rawMetricF <= 1.12 * f0 ? rawMetricF : f0)
      : rawMetricF ?? f
  );
  const fitF = metricF ?? f;
  const preferredOrientation = Math.hypot(a, d, f * g) >= Math.hypot(b, e, f * h) ? 'LANDSCAPE' : 'PORTRAIT';
  return { dst, H, cx, cy, fitF, f0, f, metricF, etaR, etaOrth, orientation, preferredOrientation, rawMetricF };
}

function verticalHeight(input: PhotoCalibrationInput, q: Quad, ref: ReturnType<typeof reference>) {
  if (!input.verticalTopPx) return null;
  const { cx, cy, f0: f, dst } = ref;
  const H = solvePlanarHomography(dst, q);
  const col = (j: number) => [(H[0][j] - cx * H[2][j]) / f, (H[1][j] - cy * H[2][j]) / f, H[2][j]];
  const u = col(0), v = col(1);
  const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const norm = Math.hypot(...n);
  const foot = input.primarySegmentPx[0], top = input.verticalTopPx;
  const ground = projectHomographyPoint(solvePlanarHomography(q, dst), foot);
  const z = dot(H[2], ground) * 2 / (Math.hypot(...u) + Math.hypot(...v));
  const dx = (n[0] * f - (top[0] - cx) * n[2]) / norm, dy = (n[1] * f - (top[1] - cy) * n[2]) / norm;
  const height = Math.abs(z * ((top[0] - foot[0]) * dx + (top[1] - foot[1]) * dy) / (dx * dx + dy * dy));
  return Number.isFinite(height) && height > 0 ? height : null;
}

// 小卡片外推时，自由八参数会把一角的像素误差放大为非物理剪切。
// 将扰动投影到刚性矩形的六自由度重投影雅可比列空间，固定标称焦距。
function rigidJacobian(q: Quad, { H, cx, cy, fitF: f }: ReturnType<typeof reference>) {
  return q.flatMap(([u, v], i) => {
    const x = (u - cx) / f, y = (v - cy) / f, iz = 1 / dot(H[2], unitSquare[i]);
    return [[iz, 0, -x * iz, -x * y, 1 + x * x, -y], [0, iz, -y * iz, -1 - y * y, x * y, x]];
  });
}

function jitter(q: Quad, axis: number, delta: number, J: Matrix | null): Quad {
  let movement = Array.from({ length: 8 }, (_, i) => i === axis ? delta : 0);
  if (J) {
    const transpose = J[0].map((_, i) => J.map(r => r[i]));
    const system = multiply(transpose, J);
    const twist = solve(system.map((r, i) => [...r, J[axis][i] * delta]));
    movement = J.map(row => row.reduce((s, v, i) => s + v * twist[i], 0));
  }
  const shift = (i: number): Point2D => [q[i][0] + movement[2 * i], q[i][1] + movement[2 * i + 1]];
  return [shift(0), shift(1), shift(2), shift(3)];
}

function rodrigues(wx: number, wy: number, wz: number): number[][] {
  const theta = Math.hypot(wx, wy, wz);
  if (theta < 1e-12) return [[1, -wz, wy], [wz, 1, -wx], [-wy, wx, 1]];
  const kx = wx / theta, ky = wy / theta, kz = wz / theta;
  const c = Math.cos(theta), s = Math.sin(theta), v = 1 - c;
  return [
    [c + kx * kx * v, kx * ky * v - kz * s, kx * kz * v + ky * s],
    [ky * kx * v + kz * s, c + ky * ky * v, ky * kz * v - kx * s],
    [kz * kx * v - ky * s, kz * ky * v + kx * s, c + kz * kz * v],
  ];
}

// 消除靠边放置与角点微噪声引入的非物理剪切，将四角投影到 SE(3) 刚性矩形流形。
function refineRigidQuad(q: Quad, ref: ReturnType<typeof reference>, scale: number, scoreOnly = false): Quad {
  const f = ref.metricF;
  if (!f) return q;
  try {
    const { dst, cx, cy } = ref;
    const H = solvePlanarHomography(dst, q);
    let h1 = [(H[0][0] - cx * H[2][0]) / f, (H[1][0] - cy * H[2][0]) / f, H[2][0]];
    let h2 = [(H[0][1] - cx * H[2][1]) / f, (H[1][1] - cy * H[2][1]) / f, H[2][1]];
    let h3 = [(H[0][2] - cx * H[2][2]) / f, (H[1][2] - cy * H[2][2]) / f, H[2][2]];
    const xc = dst.reduce((s, p) => s + p[0], 0) / 4, yc = dst.reduce((s, p) => s + p[1], 0) / 4;
    if (h1[2] * xc + h2[2] * yc + h3[2] < 0) {
      h1 = h1.map(v => -v); h2 = h2.map(v => -v); h3 = h3.map(v => -v);
    }
    const n1 = Math.hypot(...h1), n2 = Math.hypot(...h2);
    let t = h3.map(v => v * 2 / (n1 + n2));
    const a = h1.map(v => v / n1), b = h2.map(v => v / n2);
    const add = a.map((v, i) => v + b[i]), sub = a.map((v, i) => v - b[i]);
    const na = Math.hypot(...add), ns = Math.hypot(...sub);
    if (na < 1e-9 || ns < 1e-9) return q;
    const e1 = add.map(v => v / na), e2 = sub.map(v => v / ns);
    const r1 = e1.map((v, i) => (v + e2[i]) / Math.SQRT2);
    const r2 = e1.map((v, i) => (v - e2[i]) / Math.SQRT2);
    const r3 = [r1[1] * r2[2] - r1[2] * r2[1], r1[2] * r2[0] - r1[0] * r2[2], r1[0] * r2[1] - r1[1] * r2[0]];
    let R = [[r1[0], r2[0], r3[0]], [r1[1], r2[1], r3[1]], [r1[2], r2[2], r3[2]]];
    const project = (Rm: number[][], tv: number[]) => {
      const pts: Point2D[] = [];
      let err2 = 0;
      for (let i = 0; i < 4; i++) {
        const [ox, oy] = dst[i];
        const X = Rm[0][0] * ox + Rm[0][1] * oy + tv[0];
        const Y = Rm[1][0] * ox + Rm[1][1] * oy + tv[1];
        const Z = Rm[2][0] * ox + Rm[2][1] * oy + tv[2];
        if (!(Z > 1e-6)) return null;
        const u = cx + f * X / Z, v = cy + f * Y / Z;
        pts.push([u, v]);
        err2 += (q[i][0] - u) ** 2 + (q[i][1] - v) ** 2;
      }
      return { quad: [pts[0], pts[1], pts[2], pts[3]] as Quad, err2 };
    };
    let cur = project(R, t), lambda = 1e-3;
    if (!cur) return q;
    for (let iter = 0; iter < 15; iter++) {
      const A = Array.from({ length: 6 }, () => new Array<number>(7).fill(0));
      for (let i = 0; i < 4; i++) {
        const [ox, oy] = dst[i];
        const X = R[0][0] * ox + R[0][1] * oy + t[0];
        const Y = R[1][0] * ox + R[1][1] * oy + t[1];
        const Z = R[2][0] * ox + R[2][1] * oy + t[2];
        const x = X / Z, y = Y / Z, iz = 1 / Z;
        const ru = q[i][0] - (cx + f * x), rv = q[i][1] - (cy + f * y);
        const ju = [-f * x * y, f * (1 + x * x), -f * y, f * iz, 0, -f * x * iz];
        const jv = [-f * (1 + y * y), f * x * y, f * x, 0, f * iz, -f * y * iz];
        for (let r = 0; r < 6; r++) {
          A[r][6] += ju[r] * ru + jv[r] * rv;
          for (let c = 0; c < 6; c++) A[r][c] += ju[r] * ju[c] + jv[r] * jv[c];
        }
      }
      for (let r = 0; r < 6; r++) A[r][r] += lambda * Math.max(1, A[r][r]);
      let step: number[];
      try { step = solve(A); } catch { lambda *= 10; continue; }
      const dR = rodrigues(step[0], step[1], step[2]);
      const nextR = multiply(dR, R);
      const nextT = [0, 1, 2].map(r => dR[r][0] * t[0] + dR[r][1] * t[1] + dR[r][2] * t[2] + step[3 + r]);
      const cand = project(nextR, nextT);
      if (cand && cand.err2 < cur.err2) {
        const gain = cur.err2 - cand.err2;
        R = nextR; t = nextT; cur = cand;
        lambda = Math.max(1e-7, lambda * 0.3);
        if (gain < 1e-12) break;
      } else lambda *= 5;
    }
    const rmsPx = Math.sqrt(cur.err2 / 4);
    if (!scoreOnly && (rmsPx > 1.5 * scale || cur.quad.some((p, i) => distance(p, q[i]) > 3 * scale))) return q;
    normalize(cur.quad);
    return cur.quad;
  } catch {
    return q;
  }
}

function orientationHypothesis(input: CalibrationInput, q: Quad, orientation: 'LANDSCAPE' | 'PORTRAIT', scale: number) {
  const ref = reference(input, q, undefined, orientation);
  const fitted = refineRigidQuad(q, ref, scale, true);
  const rms = Math.sqrt(q.reduce((sum, p, i) => sum + distance(p, fitted[i]) ** 2, 0) / 4);
  const H = solvePlanarHomography(ref.dst, q);
  const a = [(H[0][0] - ref.cx * H[2][0]) / ref.fitF, (H[1][0] - ref.cy * H[2][0]) / ref.fitF, H[2][0]];
  const b = [(H[0][1] - ref.cx * H[2][1]) / ref.fitF, (H[1][1] - ref.cy * H[2][1]) / ref.fitF, H[2][1]];
  const na = Math.hypot(...a), nb = Math.hypot(...b);
  const lengthMismatch = Math.abs(Math.log(Math.max(1e-12, na) / Math.max(1e-12, nb)));
  const orthogonality = Math.abs(a.reduce((sum, v, i) => sum + v * b[i], 0)) / Math.max(1e-12, na * nb);
  const focalMismatch = Math.abs(Math.log(ref.fitF / ref.f));
  let grazingPenalty = 0;
  const isOrtho = Math.hypot(H[2][0], H[2][1]) < 1e-4;
  if (!isOrtho && !input.verticalTopPx) {
    try {
      const Hfit = solvePlanarHomography(ref.dst, fitted);
      const af = [(Hfit[0][0] - ref.cx * Hfit[2][0]) / ref.fitF, (Hfit[1][0] - ref.cy * Hfit[2][0]) / ref.fitF, Hfit[2][0]];
      const bf = [(Hfit[0][1] - ref.cx * Hfit[2][1]) / ref.fitF, (Hfit[1][1] - ref.cy * Hfit[2][1]) / ref.fitF, Hfit[2][1]];
      const nf = [af[1] * bf[2] - af[2] * bf[1], af[2] * bf[0] - af[0] * bf[2], af[0] * bf[1] - af[1] * bf[0]];
      const nfNorm = Math.hypot(...nf);
      const nzFit = nfNorm > 1e-12 ? Math.abs(nf[2] / nfNorm) : 1;
      // Floor photos taken by a standing user pitch downward >= ~14° (|n_z| >= 0.24).
      // Corner noise that pulls the vanishing point near grazing horizontal causes 90° flips.
      if (nzFit < 0.24) grazingPenalty = (0.24 - nzFit) * 28;
    } catch { /* ignore */ }
  }
  const score = rms / Math.max(1, scale) + 3 * lengthMismatch + 2 * orthogonality + 0.25 * focalMismatch
    + (orientation === ref.preferredOrientation ? 0 : 1.5) + grazingPenalty;
  return { ref, fitted, score, rms };
}

function coarseEstimateNoRef(
  input: PhotoCalibrationInput,
  effectiveZoom: number,
  effectiveFocal: number,
): PhotoCalibrationResult {
  const { primarySegmentPx, secondarySegmentPx, imageWidthPx, imageHeightPx, sceneType } = input;
  const fPx = (effectiveFocal / 36) * Math.max(imageWidthPx, imageHeightPx);
  const primaryPx = distance(primarySegmentPx[0], primarySegmentPx[1]);
  if (!(fPx > 0) || !(primaryPx > 4)) {
    return {
      status: 'REJECTED_DEGENERATE',
      minRefEdgePx: 0,
      primarySpanCm: null,
      secondarySpanCm: null,
      conservativePrimaryCm: null,
      primaryUncertaintyCm: null,
      secondaryUncertaintyCm: null,
      estimatedVerticalHeightCm: null,
      verticalUncertaintyCm: null,
      effectiveZoom,
      effectiveFocal35mm: effectiveFocal,
      isWideAngle: effectiveZoom < 0.85,
      messageZh: '测量线过短，请拖动两端点对准通道最窄两侧。',
    };
  }
  // Typical handheld standing camera-to-threshold distance (cm): ~132 cm for elevator sill, ~168 cm for corridor corner
  const assumedFloorDistCm = sceneType === 'CORRIDOR_CORNER' ? 168 : 132;
  const rawPrimaryCm = (primaryPx * assumedFloorDistCm) / fPx;
  const primarySpanCm = Math.round(Math.max(30, Math.min(350, rawPrimaryCm)) * 10) / 10;
  // Wide uncertainty band because absolute scale without reference object depends on shooting distance
  const relErr = effectiveZoom < 0.85 ? 0.2 : 0.18;
  const primaryUncertaintyCm = Math.round(Math.max(14, primarySpanCm * relErr) * 10) / 10;

  let secondarySpanCm: number | null = null;
  let secondaryUncertaintyCm: number | null = null;
  if (secondarySegmentPx) {
    const secPx = distance(secondarySegmentPx[0], secondarySegmentPx[1]);
    if (secPx > 4) {
      // Secondary segment typically recedes in depth; apply modest foreshortening multiplier for elevator cabin depth
      const depthGain = sceneType === 'ELEVATOR_FLOOR' ? 2.85 : 1.0;
      const rawSecCm = (secPx * assumedFloorDistCm * depthGain) / fPx;
      secondarySpanCm = Math.round(Math.max(35, Math.min(360, rawSecCm)) * 10) / 10;
      secondaryUncertaintyCm = Math.round(Math.max(16, secondarySpanCm * (relErr + 0.04)) * 10) / 10;
    }
  }

  return {
    status: 'ESTIMATED_NO_REF',
    minRefEdgePx: 0,
    primarySpanCm,
    primaryUncertaintyCm,
    conservativePrimaryCm: Math.round(Math.max(10, primarySpanCm - primaryUncertaintyCm) * 10) / 10,
    secondarySpanCm,
    secondaryUncertaintyCm,
    estimatedVerticalHeightCm: null,
    verticalUncertaintyCm: null,
    effectiveZoom,
    effectiveFocal35mm: effectiveFocal,
    isWideAngle: effectiveZoom < 0.85,
    messageZh: `未放置参照物，当前按 ${effectiveZoom}× 镜头视场粗略估算（误差约 ±${primaryUncertaintyCm.toFixed(0)} cm，仅供参考）；如需精确值建议地面平放 A4 纸或用卷尺复核。`,
  };
}

export function calibrateFloorPhoto(input: CalibrationInput): CalibrationOutput {
  const { refCornersPx: q, primarySegmentPx, secondarySegmentPx, imageWidthPx, imageHeightPx } = input;
  const effectiveZoom = resolvedZoom(input);
  const effectiveFocal = resolvedFocal35mm(input);
  const isWideAngle = effectiveZoom < 0.85;
  let minRefEdgePx = 0;
  const reject = (status: PhotoCalibrationResult['status'], messageZh: string): PhotoCalibrationResult => ({
    status, messageZh, minRefEdgePx, primarySpanCm: null, secondarySpanCm: null, conservativePrimaryCm: null,
    primaryUncertaintyCm: null, secondaryUncertaintyCm: null, estimatedVerticalHeightCm: null, verticalUncertaintyCm: null,
    effectiveZoom, effectiveFocal35mm: effectiveFocal, isWideAngle,
  });
  if (input.refType === 'NONE' || !q) {
    if (input.allowCoarseNoRef && input.refType === 'NONE') {
      return coarseEstimateNoRef(input, effectiveZoom, effectiveFocal);
    }
    return reject('REJECTED_NO_REF', '请在地面放置 A4 纸或标准门禁卡。');
  }
  const scale = Math.min(imageWidthPx, imageHeightPx) / 960;
  try {
    if (!(scale > 0) || !Number.isFinite(scale) || effectiveFocal <= 0) throw new Error('图像参数无效');
    const fPx = (effectiveFocal / 36) * Math.max(imageWidthPx, imageHeightPx);
    const k1 = input.distortionK1 ?? (isWideAngle && !input.verticalTopPx
      ? -0.10 * Math.min(1, (0.85 - effectiveZoom) / 0.35) : 0);
    const undistort = (p: Point2D): Point2D => undistortPoint(p, imageWidthPx, imageHeightPx, fPx, k1);
    const correctedQ = q.map(undistort) as unknown as Quad;
    const correctedPrimary = input.primarySegmentPx.map(undistort) as unknown as Segment;
    let correctedSecondary: Segment | null | undefined = input.secondarySegmentPx;
    if (input.secondarySegmentPx) {
      try {
        correctedSecondary = input.secondarySegmentPx.map(undistort) as unknown as Segment;
      } catch {
        correctedSecondary = null;
      }
    }
    let correctedVertical: Point2D | null = null;
    if (input.verticalTopPx) {
      try { correctedVertical = undistort(input.verticalTopPx); } catch { correctedVertical = null; }
    }
    const correctedInput: CalibrationInput = {
      ...input,
      refCornersPx: correctedQ,
      primarySegmentPx: correctedPrimary,
      secondarySegmentPx: correctedSecondary,
      verticalTopPx: correctedVertical,
    };
    normalize(correctedQ);
    minRefEdgePx = Math.min(...correctedQ.map((p, i) => distance(p, correctedQ[(i + 1) % 4])));
    if (minRefEdgePx < 18 * scale) return reject('REJECTED_TOO_SMALL', '参照物短边像素不足，请靠近或使用 0.6× 广角后重拍。');
    const forcedOrientation = input.orientationOverride === 'LANDSCAPE' || input.orientationOverride === 'PORTRAIT'
      ? input.orientationOverride : null;
    const hypotheses = forcedOrientation
      ? [orientationHypothesis(correctedInput, correctedQ, forcedOrientation, scale)]
      : (['LANDSCAPE', 'PORTRAIT'] as const).map(o => orientationHypothesis(correctedInput, correctedQ, o, scale));
    hypotheses.sort((a, b) => a.score - b.score);
    const best = hypotheses[0]!;
    const second = hypotheses[1];
    const orientationAmbiguous = !!second && Math.abs(second.score - best.score) < 0.035;
    const ref = best.ref;
    const maxRmsPx = Math.max(1.8, 1.5 * scale);
    const maxCornerPx = Math.max(2.6, 3 * scale);
    if (best.rms > maxRmsPx && correctedQ.some((p, i) => distance(p, best.fitted[i]) > maxCornerPx)) {
      return reject('REJECTED_DEGENERATE', '参照物角点与矩形几何不一致，请重新标注或更换参照物。');
    }
    const activeQ = refineRigidQuad(correctedQ, ref, scale);
    const J = input.refType === 'ID1_ACCESS_CARD' ? rigidJacobian(activeQ, ref) : null;
    const measure = (points: Quad) => {
      const H = solvePlanarHomography(points, ref.dst);
      let secondary: number | null = null;
      if (correctedSecondary) {
        const denominator = (p: Point2D) => dot(H[2], p);
        const isNearHorizon = (p: Point2D) => {
          const norm = Math.abs(H[2][0] * p[0]) + Math.abs(H[2][1] * p[1]) + Math.abs(H[2][2]);
          return Math.abs(denominator(p)) < 1e-5 * Math.max(norm, 1e-12);
        };
        try {
          if (!correctedSecondary.some(isNearHorizon)) secondary = span(H, correctedSecondary);
        } catch { secondary = null; }
      }
      return [span(H, correctedPrimary), secondary, verticalHeight(correctedInput, points, ref)] as const;
    };
    const base = measure(activeQ), errors = [0, 0, 0];
    const jitterPx = 1.5 * scale;
    for (let i = 0; i < 8; i++) for (const delta of [-jitterPx, jitterPx]) {
      const perturbed = measure(jitter(activeQ, i, delta, J));
      base.forEach((v, j) => {
        if (v !== null) errors[j] = Math.max(errors[j], Math.abs((perturbed[j] ?? 0) - v));
      });
    }
    const endpointError = (seg: Segment | null | undefined, which: number) => {
      if (!seg) return;
      const len = distance(seg[0], seg[1]);
      if (len < 1e-8) return;
      const dx = ((seg[1][0] - seg[0][0]) / len) * jitterPx;
      const dy = ((seg[1][1] - seg[0][1]) / len) * jitterPx;
      let worst = 0;
      for (const da of [-1, 1]) for (const db of [-1, 1]) {
        const moved: Segment = [[seg[0][0] + da * dx, seg[0][1] + da * dy], [seg[1][0] + db * dx, seg[1][1] + db * dy]];
        try { worst = Math.max(worst, Math.abs(span(solvePlanarHomography(activeQ, ref.dst), moved) - base[which]!)); } catch { worst = Math.max(worst, base[which]!); }
      }
      errors[which] += worst;
    };
    endpointError(correctedPrimary, 0);
    endpointError(correctedSecondary, 1);
    for (const delta of [-0.06, 0.06]) {
      const focalInput = { ...correctedInput, focal35mmEquiv: effectiveFocal * (1 + delta), zoomFactor: effectiveZoom };
      try {
        const focalRef = reference(focalInput, activeQ, ref.fitF * (1 + delta), best.ref.orientation);
        const focalQ = refineRigidQuad(activeQ, focalRef, scale);
        const focalH = solvePlanarHomography(focalQ, focalRef.dst);
        errors[0] = Math.max(errors[0], Math.abs(span(focalH, correctedPrimary) - base[0]));
        if (correctedSecondary) {
          try { errors[1] = Math.max(errors[1], Math.abs(span(focalH, correctedSecondary) - (base[1] ?? base[0]))); } catch { /* isolated below */ }
        }
        const focalHeight = verticalHeight(focalInput, focalQ, focalRef);
        if (focalHeight !== null && base[2] !== null) errors[2] = Math.max(errors[2], Math.abs(focalHeight - base[2]));
      } catch { errors[0] = Math.max(errors[0], base[0] * 0.06); }
    }
    // Ultra-wide residual uncertainty remains after the conservative prior correction.
    if (isWideAngle) {
      const cx = imageWidthPx / 2, cy = imageHeightPx / 2;
      const maxR = Math.hypot(cx, cy) || 1;
      const segEcc = (seg: Segment) =>
        Math.max(distance(seg[0], [cx, cy]), distance(seg[1], [cx, cy])) / maxR;
      const wideStrength = Math.min(1, (0.85 - effectiveZoom) / 0.35);
      errors[0] += base[0] * (0.008 + 0.012 * wideStrength * segEcc(correctedPrimary));
      if (base[1] !== null && correctedSecondary) {
        errors[1] += base[1] * (0.01 + 0.015 * wideStrength * segEcc(correctedSecondary));
      }
    }
    const maxAllowedErr = isWideAngle ? 7.5 : Math.max(5.5, Math.min(7.2, base[0] * 0.048));
    const uncertain = errors[0] > maxAllowedErr;
    return {
      status: uncertain ? 'REJECTED_TOO_SMALL' : 'CALIBRATED', minRefEdgePx, primarySpanCm: base[0],
      primaryUncertaintyCm: errors[0], conservativePrimaryCm: base[0] - errors[0],
      secondarySpanCm: base[1], secondaryUncertaintyCm: base[1] === null ? null : errors[1],
      estimatedVerticalHeightCm: base[2], verticalUncertaintyCm: base[2] === null ? null : errors[2],
      effectiveZoom, effectiveFocal35mm: effectiveFocal, isWideAngle,
      detectedOrientation: ref.orientation,
      orientationAmbiguous,
      qualityTier: orientationAmbiguous ? 'REVIEW' : isWideAngle || errors[0] / base[0] > 0.03 ? 'WIDE_UNCERTAINTY' : 'HIGH',
      messageZh: uncertain ? `误差超过 ${maxAllowedErr.toFixed(1)} cm，请靠近地面参照物重拍。`
        : isWideAngle ? `已按 ${effectiveZoom}× 广角（等效 ${effectiveFocal.toFixed(1)} mm）自动标定，并计入广角边缘畸变余量。`
        : J ? '已自动识别地面门禁卡，按 6-DoF 刚性平面完成测算。' : '已自动识别地面 A4 纸，请按保守净宽复核。',
    };
  } catch {
    return reject('REJECTED_DEGENERATE', '无法识别有效地面透视平面，请保持地面标定物完整入镜。');
  }
}

function refineEdges(hull: Point2D[], mask: Uint8Array, stride: number, x0: number, y0: number): Quad {
  const edges = hull.map(([x, y], i) => {
    const [u, v] = hull[(i + 1) % 4];
    const horizontal = Math.abs(u - x) > Math.abs(v - y);
    const [start, end, base, rise] = horizontal ? [x, u, y, v - y] : [y, v, x, u - x];
    const direction = Math.sign(end - start) * (horizontal ? 1 : -1);
    const step = horizontal ? stride : 1;
    let n = 0, sx = 0, sy = 0, sxx = 0, sxy = 0, syy = 0;
    for (let t = Math.min(start, end) + 1; t < Math.max(start, end); t++) {
      const predicted = base + (t - start) * rise / (end - start);
      const b = Math.round(predicted);
      for (let a = b - 2; a <= b + 2; a++) {
        const p = horizontal ? (a - y0 + 1) * stride + t - x0 + 0.5 : (t - y0 + 0.5) * stride + a - x0 + 1;
        if (direction > 0 ? !mask[p] || mask[p - step] : mask[p] || !mask[p - step]) continue;
        n++; sx += t; sy += a; sxx += t * t; sxy += t * a; syy += a * a;
        break;
      }
    }
    let slope = n >= 3 ? (n * sxy - sx * sy) / (n * sxx - sx * sx) : rise / (end - start);
    const variance = syy / n - (sy / n) ** 2;
    if (n >= 3 && variance > 0) slope *= Math.sqrt(Math.max(0, 1 - 1 / (12 * variance)));
    const intercept = n >= 3 ? (sy - slope * sx) / n : base - slope * start;
    return horizontal ? [-slope, 1, intercept] : [1, -slope, intercept];
  });
  function corner(i: number): Point2D {
    const [a, b, c] = edges[(i + 3) % 4], [d, e, f] = edges[i];
    const denom = a * e - b * d;
    const p: Point2D = [(c * e - b * f) / denom, (a * f - c * d) / denom];
    return distance(p, hull[i]) < 3 ? p : hull[i];
  }
  return [corner(0), corner(1), corner(2), corner(3)];
}

export function snapQuadInRoi(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number, roi: Roi): Quad | null {
  const x0 = Math.max(0, Math.floor(roi.x)), y0 = Math.max(0, Math.floor(roi.y));
  const w = Math.min(width, Math.ceil(roi.x + roi.w)) - x0, h = Math.min(height, Math.ceil(roi.y + roi.h)) - y0;
  if (!(w >= 5 && h >= 5) || rgba.length < width * height * 4) return null;
  const rgb = (x: number, y: number) => 4 * ((y0 + y) * width + x0 + x);
  const bg = [0, 0, 0], center = [0, 0, 0];
  let rim = 0, samples = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const border = !x || !y || x === w - 1 || y === h - 1;
    if (!border && (Math.abs(x - w / 2) > w / 8 || Math.abs(y - h / 2) > h / 8)) continue;
    const target = border ? bg : center;
    if (border) rim++; else samples++;
    const p = rgb(x, y);
    for (let i = 0; i < 3; i++) target[i] += rgba[p + i];
  }
  const color = bg.map(v => v / rim);
  const [dr, dg, db] = center.map((v, i) => v / samples - color[i]);
  const contrast = dr * dr + dg * dg + db * db;
  if (contrast < 144) return null;
  const stride = w + 2, mask = new Uint8Array(stride * (h + 2));
  for (let y = 0; y < h; y++) {
    let p = rgb(0, y);
    for (let k = (y + 1) * stride + 1, end = k + w; k < end; k++, p += 4) {
      if ((rgba[p] - color[0]) * dr + (rgba[p + 1] - color[1]) * dg + (rgba[p + 2] - color[2]) * db > contrast * 0.55) mask[k] = 1;
    }
  }
  const queue = new Int32Array(mask.length);
  let largest = 0, boundary: Point2D[] = [];
  for (let start = 0; start < mask.length; start++) {
    if (mask[start] !== 1) continue;
    let end = 1, count = 0;
    queue[0] = start;
    const edges: Point2D[] = [];
    for (let i = 0; i < end; i++) {
      const p = queue[i];
      if (mask[p] !== 1) continue;
      let l = p, r = p;
      while (mask[l - 1] === 1) l--;
      while (mask[r + 1] === 1) r++;
      count += r - l + 1;
      const y = Math.floor(p / stride) + y0 - 0.5;
      edges.push([l % stride + x0 - 0.5, y], [r % stride + x0 - 0.5, y]);
      for (let k = l; k <= r; k++) {
        mask[k] = 2;
        if (mask[k - stride] === 1 && (k === l || mask[k - stride - 1] !== 1)) queue[end++] = k - stride;
        if (mask[k + stride] === 1 && (k === l || mask[k + stride - 1] !== 1)) queue[end++] = k + stride;
      }
    }
    if (count > largest && count >= w * h * 0.03) { largest = count; boundary = edges; }
  }
  function chain(points: Point2D[]) {
    const hull: Point2D[] = [];
    for (const p of points) {
      while (hull.length >= 2 && cross(hull[hull.length - 2], hull[hull.length - 1], p) <= 0) hull.pop();
      hull.push(p);
    }
    return hull.slice(0, -1);
  }
  boundary.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const hull = chain(boundary).concat(chain(boundary.reverse()));
  while (hull.length > 4) {
    const n = hull.length;
    const costs = hull.map((p, i) => cross(hull[(i + n - 1) % n], p, hull[(i + 1) % n]));
    hull.splice(costs.indexOf(Math.min(...costs)), 1);
  }
  if (hull.length !== 4) return null;
  const sums = hull.map(([x, y]) => x + y);
  const i = sums.indexOf(Math.min(...sums));
  return refineEdges(hull.slice(i).concat(hull.slice(0, i)), mask, stride, x0, y0);
}

/**
 * Fully automatic floor reference object detection (A4 sheet or ID-1 access card).
 * Delegates to the deep multi-engine CV detector (multi-scale illumination + chroma-neutrality
 * with morphological opening, illumination-invariant Color-Sobel closed-quad contour finder,
 * sub-pixel gradient-peak RANSAC edge fitting, and holistic 3D aspect-ratio scoring).
 */
export function autoDetectReferenceQuad(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  refType: PhotoCalibrationInput['refType'],
  zoomFactor = 1.0,
): Quad | null {
  return detectReferenceQuadDeep(rgba, width, height, refType, zoomFactor, {
    solvePlanarHomography,
    normalizeQuad: normalize,
    snapQuadInRoi,
  });
}

/**
 * Build a calibrated 3D ground-plane frame from a detected floor reference quad.
 * Provides exact camera-aligned corridor coordinates (latCm right, fwdCm forward, heightUpCm up)
 * and distortion-aware pixel<->world projection for downstream scene passage detectors.
 */
export function buildGroundPlaneContext(
  width: number,
  height: number,
  refQuad: Quad,
  refType: 'A4_PAPER' | 'ID1_ACCESS_CARD',
  zoomFactor = 1.0,
  distortionK1?: number,
): GroundPlaneContext | null {
  try {
    const scale = Math.min(width, height) / 960;
    if (!(scale > 0)) return null;
    const effectiveZoom = Number.isFinite(zoomFactor) && zoomFactor > 0 ? zoomFactor : 1;
    const effectiveFocal = 26 * effectiveZoom;
    const fPx = (effectiveFocal / 36) * Math.max(width, height);
    const isWideAngle = effectiveZoom < 0.85;
    const k1 = distortionK1 ?? (isWideAngle ? -0.10 * Math.min(1, (0.85 - effectiveZoom) / 0.35) : 0);
    const undistort = (p: Point2D): Point2D => (k1 === 0 ? p : undistortPoint(p, width, height, fPx, k1));
    const distort = (p: Point2D): Point2D => (k1 === 0 ? p : distortPoint(p, width, height, fPx, k1));
    const correctedQ = refQuad.map(undistort) as unknown as Quad;
    normalize(correctedQ);
    const dummySeg: Segment = [correctedQ[0], correctedQ[1]];
    const calIn: CalibrationInput = {
      sceneType: 'ELEVATOR_FLOOR',
      refType,
      imageWidthPx: width,
      imageHeightPx: height,
      refCornersPx: correctedQ,
      primarySegmentPx: dummySeg,
      secondarySegmentPx: null,
      verticalTopPx: null,
      zoomFactor: effectiveZoom,
      distortionK1: k1,
    };
    const hyps = (['LANDSCAPE', 'PORTRAIT'] as const).map(o => orientationHypothesis(calIn, correctedQ, o, scale));
    hyps.sort((a, b) => a.score - b.score);
    const best = hyps[0]!;
    const ref = best.ref;
    const activeQ = refineRigidQuad(correctedQ, ref, scale);
    const H_pxToCm = solvePlanarHomography(activeQ, ref.dst);
    const H_cmToPx = solvePlanarHomography(ref.dst, activeQ);
    const cx = width / 2, cy = height / 2;
    const f = ref.fitF;
    let h1 = [(H_cmToPx[0][0] - cx * H_cmToPx[2][0]) / f, (H_cmToPx[1][0] - cy * H_cmToPx[2][0]) / f, H_cmToPx[2][0]];
    let h2 = [(H_cmToPx[0][1] - cx * H_cmToPx[2][1]) / f, (H_cmToPx[1][1] - cy * H_cmToPx[2][1]) / f, H_cmToPx[2][1]];
    let h3 = [(H_cmToPx[0][2] - cx * H_cmToPx[2][2]) / f, (H_cmToPx[1][2] - cy * H_cmToPx[2][2]) / f, H_cmToPx[2][2]];
    const xc = ref.dst.reduce((s, p) => s + p[0], 0) / 4;
    const yc = ref.dst.reduce((s, p) => s + p[1], 0) / 4;
    if (h1[2] * xc + h2[2] * yc + h3[2] < 0) {
      h1 = h1.map(v => -v); h2 = h2.map(v => -v); h3 = h3.map(v => -v);
    }
    const n1 = Math.hypot(...h1), n2 = Math.hypot(...h2);
    if (n1 < 1e-9 || n2 < 1e-9) return null;
    const t: [number, number, number] = [
      h3[0] * 2 / (n1 + n2),
      h3[1] * 2 / (n1 + n2),
      h3[2] * 2 / (n1 + n2),
    ];
    const a = h1.map(v => v / n1), b = h2.map(v => v / n2);
    const add = a.map((v, i) => v + b[i]), sub = a.map((v, i) => v - b[i]);
    const na = Math.hypot(...add), ns = Math.hypot(...sub);
    if (na < 1e-9 || ns < 1e-9) return null;
    const e1 = add.map(v => v / na), e2 = sub.map(v => v / ns);
    const r1 = e1.map((v, i) => (v + e2[i]) / Math.SQRT2);
    const r2 = e1.map((v, i) => (v - e2[i]) / Math.SQRT2);
    const r3 = [
      r1[1] * r2[2] - r1[2] * r2[1],
      r1[2] * r2[0] - r1[0] * r2[2],
      r1[0] * r2[1] - r1[1] * r2[0],
    ];
    const upSign = r3[1] < 0 ? 1 : -1;
    const upVecCam: [number, number, number] = [r3[0] * upSign, r3[1] * upSign, r3[2] * upSign];
    const R = [
      [r1[0], r2[0], upVecCam[0]],
      [r1[1], r2[1], upVecCam[1]],
      [r1[2], r2[2], upVecCam[2]],
    ];
    // Camera-aligned floor right (+X_cam) and forward (+Z_cam) unit vectors in paper (ox, oy) coordinates
    const rLen = Math.hypot(r1[0], r2[0]);
    if (rLen < 1e-6) return null;
    const rightDirCm: Point2D = [r1[0] / rLen, r2[0] / rLen];
    let fx = r1[2], fy = r2[2];
    const proj = fx * rightDirCm[0] + fy * rightDirCm[1];
    fx -= proj * rightDirCm[0];
    fy -= proj * rightDirCm[1];
    const fLen = Math.hypot(fx, fy);
    if (fLen < 1e-6) return null;
    const fwdDirCm: Point2D = [fx / fLen, fy / fLen];
    const originCm: Point2D = [xc, yc];
    const refCenterSign = Math.sign(dot(H_pxToCm[2], [
      (activeQ[0][0] + activeQ[1][0] + activeQ[2][0] + activeQ[3][0]) / 4,
      (activeQ[0][1] + activeQ[1][1] + activeQ[2][1] + activeQ[3][1]) / 4,
    ])) || 1;

    const pxToCorridorCm = (pt: Point2D): Point2D | null => {
      try {
        const pu = undistort(pt);
        const den = dot(H_pxToCm[2], pu);
        if (!Number.isFinite(den) || den * refCenterSign <= 1e-8) return null;
        const ox = dot(H_pxToCm[0], pu) / den;
        const oy = dot(H_pxToCm[1], pu) / den;
        const dx = ox - originCm[0];
        const dy = oy - originCm[1];
        return [dx * rightDirCm[0] + dy * rightDirCm[1], dx * fwdDirCm[0] + dy * fwdDirCm[1]];
      } catch {
        return null;
      }
    };

    const corridor3DToPx = (latCm: number, fwdCm: number, heightUpCm = 0): Point2D | null => {
      try {
        const ox = originCm[0] + latCm * rightDirCm[0] + fwdCm * fwdDirCm[0];
        const oy = originCm[1] + latCm * rightDirCm[1] + fwdCm * fwdDirCm[1];
        const X = r1[0] * ox + r2[0] * oy + upVecCam[0] * heightUpCm + t[0];
        const Y = r1[1] * ox + r2[1] * oy + upVecCam[1] * heightUpCm + t[1];
        const Z = r1[2] * ox + r2[2] * oy + upVecCam[2] * heightUpCm + t[2];
        if (!Number.isFinite(Z) || Z <= 8) return null;
        const u = cx + (f * X) / Z;
        const v = cy + (f * Y) / Z;
        const raw = distort([u, v]);
        if (!Number.isFinite(raw[0]) || !Number.isFinite(raw[1])) return null;
        return raw;
      } catch {
        return null;
      }
    };

    return {
      width,
      height,
      fPx: f,
      cx,
      cy,
      k1,
      zoomFactor: effectiveZoom,
      refType,
      orientation: ref.orientation,
      refDimsCm: [ref.dst[1][0], ref.dst[2][1]],
      H_pxToCm,
      H_cmToPx,
      originCm,
      rightDirCm,
      fwdDirCm,
      upVecCam,
      R,
      t,
      undistort,
      distort,
      pxToCorridorCm,
      corridor3DToPx,
    };
  } catch {
    return null;
  }
}

/**
 * Automatically locate passage boundary endpoints on the floor plane above/around a detected
 * reference quad (vertical doorway/elevator jambs as well as converging staircase/corridor walls).
 */
export function autoDetectPassageSpan(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  refQuad: Quad,
  refType: PhotoCalibrationInput['refType'],
  zoomFactor = 1.0,
  sceneHint: PassageSceneHint = 'DOORWAY',
): PassageSpanResult | null {
  if (refType === 'NONE') return null;
  const groundCtx = buildGroundPlaneContext(width, height, refQuad, refType, zoomFactor);
  return detectPassageSpanDeep(
    rgba,
    width,
    height,
    refQuad,
    (segment) => {
      const res = calibrateFloorPhoto({
        sceneType: 'ELEVATOR_FLOOR',
        refType,
        imageWidthPx: width,
        imageHeightPx: height,
        refCornersPx: refQuad,
        primarySegmentPx: segment,
        secondarySegmentPx: null,
        verticalTopPx: null,
        zoomFactor,
      });
      return res.status === 'CALIBRATED' ? res.primarySpanCm : null;
    },
    sceneHint,
    groundCtx,
  );
}
