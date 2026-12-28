import type { PhotoCalibrationInput, PhotoCalibrationResult, Point2D } from '../types';

type Quad = NonNullable<PhotoCalibrationInput['refCornersPx']>;
type Matrix = readonly (readonly number[])[];
type Segment = PhotoCalibrationInput['primarySegmentPx'];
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

// 单位正方形的两个消失方向。用竖线或正交约束消除透视缩短，再判定纸张方向。
function reference(input: PhotoCalibrationInput, q: Quad) {
  const H = solvePlanarHomography(unitSquare, q);
  const cx = input.imageWidthPx / 2, cy = input.imageHeightPx / 2;
  const g = H[2][0], h = H[2][1];
  const a = H[0][0] - cx * g, b = H[0][1] - cx * h;
  const d = H[1][0] - cy * g, e = H[1][1] - cy * h;
  const f0 = (input.focal35mmEquiv ?? 26) / 36 * Math.max(input.imageWidthPx, input.imageHeightPx);
  let f2 = -(a * b + d * e) / (g * h);
  if (input.verticalTopPx) {
    const [x, y] = input.primarySegmentPx[0], [u, v] = input.verticalTopPx;
    const line = (y - v) * (d * h - g * e) + (u - x) * (g * b - a * h);
    const verticalF2 = -((x - cx) * (v - cy) - (y - cy) * (u - cx)) * (a * e - b * d) / line;
    if (Number.isFinite(verticalF2) && verticalF2 > 0) f2 = verticalF2;
  }
  const f = (input.verticalTopPx || !input.focal35mmEquiv) && f2 > 0.1 * f0 ** 2 && f2 < 25 * f0 ** 2 ? Math.sqrt(f2) : f0;
  const wide = Math.hypot(a, d, f * g) >= Math.hypot(b, e, f * h);
  const [long, short] = input.refType === 'A4_PAPER' ? [29.7, 21] : [8.56, 5.4];
  const [width, height] = wide ? [long, short] : [short, long];
  const dst: Quad = [[0, 0], [width, 0], [width, height], [0, height]];
  const ratio = width / height;
  const metricF2 = (ratio ** 2 * (b * b + e * e) - a * a - d * d) / (g * g - ratio ** 2 * h * h);
  const fitF = !input.focal35mmEquiv && metricF2 > 0.1 * f0 ** 2 && metricF2 < 25 * f0 ** 2 ? Math.sqrt(metricF2) : f;
  return { dst, H, cx, cy, fitF, f0 };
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

export function calibrateFloorPhoto(input: PhotoCalibrationInput): PhotoCalibrationResult {
  const { refCornersPx: q, primarySegmentPx, secondarySegmentPx, imageWidthPx, imageHeightPx } = input;
  let minRefEdgePx = 0;
  const reject = (status: PhotoCalibrationResult['status'], messageZh: string): PhotoCalibrationResult => ({
    status, messageZh, minRefEdgePx, primarySpanCm: null, secondarySpanCm: null, conservativePrimaryCm: null,
    primaryUncertaintyCm: null, secondaryUncertaintyCm: null, estimatedVerticalHeightCm: null, verticalUncertaintyCm: null,
  });
  if (input.refType === 'NONE' || !q) return reject('REJECTED_NO_REF', '请在地面放置 A4 纸或标准门禁卡。');
  const scale = Math.min(imageWidthPx, imageHeightPx) / 960;
  try {
    if (!(scale > 0) || !Number.isFinite(scale) || (input.focal35mmEquiv ?? 26) <= 0) throw new Error('图像参数无效');
    normalize(q);
    minRefEdgePx = Math.min(...q.map((p, i) => distance(p, q[(i + 1) % 4])));
    if (minRefEdgePx < 18 * scale) return reject('REJECTED_TOO_SMALL', '参照物短边像素不足，请靠近后重拍。');
    const ref = reference(input, q);
    const J = input.refType === 'ID1_ACCESS_CARD' ? rigidJacobian(q, ref) : null;
    const measure = (points: Quad) => {
      const H = solvePlanarHomography(points, ref.dst);
      return [span(H, primarySegmentPx), secondarySegmentPx ? span(H, secondarySegmentPx) : null,
        verticalHeight(input, points, ref)] as const;
    };
    const base = measure(q), errors = [0, 0, 0];
    for (let i = 0; i < 8; i++) for (const delta of [-1.5, 1.5]) {
      const perturbed = measure(jitter(q, i, delta, J));
      base.forEach((v, j) => {
        if (v !== null) errors[j] = Math.max(errors[j], Math.abs((perturbed[j] ?? 0) - v));
      });
    }
    const uncertain = errors[0] > 5.5;
    return {
      status: uncertain ? 'REJECTED_TOO_SMALL' : 'CALIBRATED', minRefEdgePx, primarySpanCm: base[0],
      primaryUncertaintyCm: errors[0], conservativePrimaryCm: base[0] - errors[0],
      secondarySpanCm: base[1], secondaryUncertaintyCm: base[1] === null ? null : errors[1],
      estimatedVerticalHeightCm: base[2], verticalUncertaintyCm: base[2] === null ? null : errors[2],
      messageZh: uncertain ? '角点扰动导致测宽误差超过 5.5 cm，请靠近重拍。'
        : J ? '按刚性卡片估算，误差基于固定焦距与角点扰动。' : '已标定地面，请按保守净宽复核。',
    };
  } catch {
    return reject('REJECTED_DEGENERATE', '请检查参照物四角顺序和测量线，避免共线或跨过消失线。');
  }
}

type Roi = { x: number; y: number; w: number; h: number };

// 在像素中心之间定位前景跃迁；整条边拟合可避免短边一像素误差被远处门槛放大。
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
    // 短边接近水平或垂直时，单像素阶跃会夸大斜率，扣除均匀量化噪声方差 1/12。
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
      if ((rgba[p] - color[0]) * dr + (rgba[p + 1] - color[1]) * dg + (rgba[p + 2] - color[2]) * db > contrast * 0.55) {
        mask[k] = 1;
      }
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
    if (count > largest && count >= w * h * 0.03) {
      largest = count;
      boundary = edges;
    }
  }
  // 凸包逐次去掉面积贡献最小的顶点，保留斜放纸张的四个角。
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
