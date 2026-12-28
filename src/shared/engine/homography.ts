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

function reference(input: PhotoCalibrationInput, q: Quad) {
  const H = solvePlanarHomography(unitSquare, q);
  const cx = input.imageWidthPx / 2, cy = input.imageHeightPx / 2;
  const g = H[2][0], h = H[2][1];
  const a = H[0][0] - cx * g, b = H[0][1] - cx * h;
  const d = H[1][0] - cy * g, e = H[1][1] - cy * h;
  const focal35 = resolvedFocal35mm(input);
  const f0 = focal35 / 36 * Math.max(input.imageWidthPx, input.imageHeightPx);
  let f2 = -(a * b + d * e) / (g * h);
  if (input.verticalTopPx) {
    const [x, y] = input.primarySegmentPx[0], [u, v] = input.verticalTopPx;
    const line = (y - v) * (d * h - g * e) + (u - x) * (g * b - a * h);
    const verticalF2 = -((x - cx) * (v - cy) - (y - cy) * (u - cx)) * (a * e - b * d) / line;
    if (Number.isFinite(verticalF2) && verticalF2 > 0) f2 = verticalF2;
  }
  const hasExplicitFocal = input.focal35mmEquiv !== undefined || (input.zoomFactor !== undefined && input.zoomFactor !== 1);
  const f = (input.verticalTopPx || !hasExplicitFocal) && f2 > 0.1 * f0 ** 2 && f2 < 60 * f0 ** 2 ? Math.sqrt(f2) : f0;
  const wide = Math.hypot(a, d, f * g) >= Math.hypot(b, e, f * h);
  const [long, short] = input.refType === 'A4_PAPER' ? [29.7, 21] : [8.56, 5.4];
  const [width, height] = wide ? [long, short] : [short, long];
  const dst: Quad = [[0, 0], [width, 0], [width, height], [0, height]];
  const ratio = width / height;
  const metricF2 = (ratio ** 2 * (b * b + e * e) - a * a - d * d) / (g * g - ratio ** 2 * h * h);
  const metricF = metricF2 > 0.1 * f0 ** 2 && metricF2 < 60 * f0 ** 2 ? Math.sqrt(metricF2) : null;
  const fitF = metricF ?? f;
  return { dst, H, cx, cy, fitF, f0, metricF };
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
function refineRigidQuad(q: Quad, ref: ReturnType<typeof reference>, scale: number): Quad {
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
    if (rmsPx > 1.5 * scale || cur.quad.some((p, i) => distance(p, q[i]) > 3 * scale)) return q;
    normalize(cur.quad);
    return cur.quad;
  } catch {
    return q;
  }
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

export function calibrateFloorPhoto(input: PhotoCalibrationInput): PhotoCalibrationResult {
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
    normalize(q);
    minRefEdgePx = Math.min(...q.map((p, i) => distance(p, q[(i + 1) % 4])));
    if (minRefEdgePx < 18 * scale) return reject('REJECTED_TOO_SMALL', '参照物短边像素不足，请靠近或使用 0.6× 广角后重拍。');
    const ref = reference(input, q);
    const activeQ = refineRigidQuad(q, ref, scale);
    const J = input.refType === 'ID1_ACCESS_CARD' ? rigidJacobian(activeQ, ref) : null;
    const measure = (points: Quad) => {
      const H = solvePlanarHomography(points, ref.dst);
      return [span(H, primarySegmentPx), secondarySegmentPx ? span(H, secondarySegmentPx) : null,
        verticalHeight(input, points, ref)] as const;
    };
    const base = measure(activeQ), errors = [0, 0, 0];
    const jitterPx = 1.5 * scale;
    for (let i = 0; i < 8; i++) for (const delta of [-jitterPx, jitterPx]) {
      const perturbed = measure(jitter(activeQ, i, delta, J));
      base.forEach((v, j) => {
        if (v !== null) errors[j] = Math.max(errors[j], Math.abs((perturbed[j] ?? 0) - v));
      });
    }
    // Ultra-wide lenses (< 0.85×, e.g. 0.5× / 0.6×) exhibit radial barrel distortion toward image edges.
    // Add a calibrated wide-angle radial uncertainty margin proportional to segment edge eccentricity.
    if (isWideAngle) {
      const cx = imageWidthPx / 2, cy = imageHeightPx / 2;
      const maxR = Math.hypot(cx, cy) || 1;
      const segEcc = (seg: Segment) =>
        Math.max(distance(seg[0], [cx, cy]), distance(seg[1], [cx, cy])) / maxR;
      const wideStrength = Math.min(1, (0.85 - effectiveZoom) / 0.35);
      errors[0] += base[0] * (0.012 + 0.018 * wideStrength * segEcc(primarySegmentPx));
      if (base[1] !== null && secondarySegmentPx) {
        errors[1] += base[1] * (0.015 + 0.022 * wideStrength * segEcc(secondarySegmentPx));
      }
    }
    const maxAllowedErr = isWideAngle ? 7.5 : 5.5;
    const uncertain = errors[0] > maxAllowedErr;
    return {
      status: uncertain ? 'REJECTED_TOO_SMALL' : 'CALIBRATED', minRefEdgePx, primarySpanCm: base[0],
      primaryUncertaintyCm: errors[0], conservativePrimaryCm: base[0] - errors[0],
      secondarySpanCm: base[1], secondaryUncertaintyCm: base[1] === null ? null : errors[1],
      estimatedVerticalHeightCm: base[2], verticalUncertaintyCm: base[2] === null ? null : errors[2],
      effectiveZoom, effectiveFocal35mm: effectiveFocal, isWideAngle,
      messageZh: uncertain ? `误差超过 ${maxAllowedErr.toFixed(1)} cm，请靠近地面参照物重拍。`
        : isWideAngle ? `已按 ${effectiveZoom}× 广角（等效 ${effectiveFocal.toFixed(1)} mm）自动标定，并计入广角边缘畸变余量。`
        : J ? '已自动识别地面门禁卡，按 6-DoF 刚性平面完成测算。' : '已自动识别地面 A4 纸，请按保守净宽复核。',
    };
  } catch {
    return reject('REJECTED_DEGENERATE', '无法识别有效地面透视平面，请保持地面标定物完整入镜。');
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

/**
 * Fully automatic floor reference object detection (A4 sheet or ID-1 access card).
 * Eliminates manual box drawing and manual corner tweaking:
 * 1. Downsample floor region and build O(1) 2D integral luminance & saturation maps.
 * 2. Run complementary local-contrast + global-relative passes (robust to backlit rooms,
 *    warm indoor tungsten light, shadows, uneven floor gradients, and doorway-distance framing).
 * 3. Score interior rectangular blobs by whiteness, luminance uniformity, surrounding floor contrast & solidity.
 * 4. Refine top deduplicated candidates at full resolution via `snapQuadInRoi` sub-pixel edge fitting.
 */
export function autoDetectReferenceQuad(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  refType: PhotoCalibrationInput['refType'],
): Quad | null {
  if (refType === 'NONE' || width < 40 || height < 40 || rgba.length < width * height * 4) {
    return null;
  }

  const step = Math.max(1, Math.floor(Math.max(width, height) / 480));
  const dw = Math.floor(width / step);
  const dh = Math.floor(height / step);
  const yStart = Math.floor(dh * 0.28);
  const yEnd = Math.floor(dh * 0.985);
  const xMargin = Math.max(2, Math.floor(dw * 0.015));

  // Downsample floor channels + build 2D integral tables for O(1) local illumination estimation
  const lumGrid = new Float32Array(dw * dh);
  const satGrid = new Uint8Array(dw * dh);
  const intW = dw + 1;
  const intLum = new Float64Array(intW * (dh + 1));
  const intSat = new Float64Array(intW * (dh + 1));

  const lumHist = new Uint32Array(256);
  let floorPixels = 0;
  let sumR = 0, sumG = 0, sumB = 0;

  for (let y = 0; y < dh; y++) {
    let rowLum = 0;
    let rowSat = 0;
    const rowOff = (y + 1) * intW;
    const prevOff = y * intW;
    for (let x = 0; x < dw; x++) {
      const p = 4 * (y * step * width + x * step);
      const r = rgba[p]!, g = rgba[p + 1]!, b = rgba[p + 2]!;
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      const sat = Math.max(r, g, b) - Math.min(r, g, b);
      const gi = y * dw + x;
      lumGrid[gi] = lum;
      satGrid[gi] = sat;
      rowLum += lum;
      rowSat += sat;
      intLum[rowOff + x + 1] = intLum[prevOff + x + 1]! + rowLum;
      intSat[rowOff + x + 1] = intSat[prevOff + x + 1]! + rowSat;

      if (y >= yStart && y < yEnd && x >= xMargin && x < dw - xMargin) {
        lumHist[Math.min(255, Math.round(lum))]++;
        sumR += r; sumG += g; sumB += b;
        floorPixels++;
      }
    }
  }
  if (floorPixels < 200) return null;

  let acc = 0, p75 = 175;
  for (let i = 0; i < 256; i++) {
    acc += lumHist[i]!;
    if (acc >= floorPixels * 0.75) {
      p75 = i;
      break;
    }
  }
  const meanR = sumR / floorPixels;
  const meanG = sumG / floorPixels;
  const meanB = sumB / floorPixels;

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

  type Candidate = { x0: number; y0: number; x1: number; y1: number; pixelArea: number; score: number };
  const candidates: Candidate[] = [];
  const totalArea = dw * dh;
  const minFrac = refType === 'A4_PAPER' ? 0.0007 : 0.00035;
  const maxFrac = refType === 'A4_PAPER' ? 0.22 : 0.055;
  const queue = new Int32Array(dw * dh);

  const collectFromMask = (mask: Uint8Array) => {
    for (let start = yStart * dw; start < yEnd * dw; start++) {
      if (mask[start] !== 1) continue;
      let head = 0, tail = 0;
      queue[tail++] = start;
      mask[start] = 2;
      let count = 0;
      let minX = dw, maxX = 0, minY = dh, maxY = 0;
      let touchesBoundary = false;
      let cR = 0, cG = 0, cB = 0, cLum = 0, cLum2 = 0, cSat = 0;

      while (head < tail) {
        const idx = queue[head++];
        const cx = idx % dw;
        const cy = Math.floor(idx / dw);
        count++;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;
        if (cy <= yStart + 1 || cy >= yEnd - 2 || cx <= xMargin + 1 || cx >= dw - xMargin - 2) {
          touchesBoundary = true;
        }
        const p = 4 * (cy * step * width + cx * step);
        const r = rgba[p]!, g = rgba[p + 1]!, b = rgba[p + 2]!;
        const lum = lumGrid[idx]!;
        cR += r; cG += g; cB += b;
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
      if (fillRatio < (refType === 'A4_PAPER' ? 0.4 : 0.36)) continue;
      const aspect = Math.max(bw, bh) / Math.min(bw, bh);
      if (aspect > (refType === 'A4_PAPER' ? 3.5 : 5.2)) continue;

      // Surrounding floor ring contrast (object must be isolated on the floor!)
      const pad = Math.max(4, Math.round(Math.min(bw, bh) * 0.25));
      let bgR = 0, bgG = 0, bgB = 0, bgLum = 0, bgSat = 0, bgN = 0;
      const rx0 = Math.max(0, minX - pad), rx1 = Math.min(dw - 1, maxX + pad);
      const ry0 = Math.max(0, minY - pad), ry1 = Math.min(dh - 1, maxY + pad);
      for (let y = ry0; y <= ry1; y++) {
        for (let x = rx0; x <= rx1; x++) {
          if (x >= minX - 1 && x <= maxX + 1 && y >= minY - 1 && y <= maxY + 1) continue;
          const gi = y * dw + x;
          const p = 4 * (y * step * width + x * step);
          bgR += rgba[p]!; bgG += rgba[p + 1]!; bgB += rgba[p + 2]!;
          bgLum += lumGrid[gi]!;
          bgSat += satGrid[gi]!;
          bgN++;
        }
      }
      if (bgN < 12) continue;

      const compLum = cLum / count;
      const compSat = cSat / count;
      const lumVar = Math.max(0, cLum2 / count - compLum * compLum);
      const lumStd = Math.sqrt(lumVar);
      const ringLum = bgLum / bgN;
      const ringSat = bgSat / bgN;
      const dr = cR / count - bgR / bgN;
      const dg = cG / count - bgG / bgN;
      const db = cB / count - bgB / bgN;
      const ringContrast = Math.hypot(dr, dg, db);

      if (refType === 'A4_PAPER') {
        const lumJump = compLum - ringLum;
        if (lumJump < 14 || ringContrast < 22) continue;
        if (compSat > 54 || (compSat > 32 && compSat > ringSat - 5)) continue;
        if (lumStd > 28) continue;

        const centerBias = 1 - Math.abs((minX + maxX) / (2 * dw) - 0.5) * 0.45;
        const lowerBias = 0.65 + 0.7 * ((minY + maxY) / (2 * dh));
        const whiteBonus = 1 / (1 + compSat / 24);
        const uniformBonus = 1 / (1 + lumStd / 20);
        const score =
          (lumJump + 0.55 * ringContrast) *
          fillRatio *
          whiteBonus *
          uniformBonus *
          centerBias *
          lowerBias *
          Math.pow(count, 0.45);
        candidates.push({
          x0: minX * step,
          y0: minY * step,
          x1: (maxX + 1) * step,
          y1: (maxY + 1) * step,
          pixelArea: count * step * step,
          score,
        });
      } else {
        if (ringContrast < 34) continue;
        const centerBias = 1 - Math.abs((minX + maxX) / (2 * dw) - 0.5) * 0.5;
        const lowerBias = 0.7 + 0.6 * ((minY + maxY) / (2 * dh));
        const score = ringContrast * fillRatio * centerBias * lowerBias * Math.sqrt(count);
        candidates.push({
          x0: minX * step,
          y0: minY * step,
          x1: (maxX + 1) * step,
          y1: (maxY + 1) * step,
          pixelArea: count * step * step,
          score,
        });
      }
    }
  };

  if (refType === 'A4_PAPER') {
    const rWide = Math.max(18, Math.round(Math.min(dw, dh) * 0.11));
    const rFine = Math.max(12, Math.round(Math.min(dw, dh) * 0.065));
    const globalThresh = Math.max(138, Math.min(238, p75 + 18));

    // Pass 1a: Strong local contrast (isolates bright A4 sheets cleanly from adjacent light-grey concrete sills/tiles)
    const maskStrong = new Uint8Array(dw * dh);
    // Pass 1b: Local integral illumination contrast (nails backlit/shadowed/warm-lit indoor A4 sheets)
    const maskLocal = new Uint8Array(dw * dh);
    // Pass 2: Fine local neutral whiteness (nails smaller distant sheets & lighter floors)
    const maskFine = new Uint8Array(dw * dh);
    // Pass 3: Floor-relative global brightness (nails large close-up A4 sheets filling the local box)
    const maskGlobal = new Uint8Array(dw * dh);

    for (let y = yStart; y < yEnd; y++) {
      for (let x = xMargin; x < dw - xMargin; x++) {
        const gi = y * dw + x;
        const lum = lumGrid[gi]!;
        const sat = satGrid[gi]!;

        if (lum >= 105 && sat <= 64) {
          const localLum = boxMean(intLum, x, y, rWide);
          const localSat = boxMean(intSat, x, y, rWide);
          if (lum >= 115 && sat <= 50 && lum - localLum >= 28) {
            maskStrong[gi] = 1;
          }
          if (lum - localLum >= 16 && (sat <= 48 || sat <= localSat - 6)) {
            maskLocal[gi] = 1;
          }
        }
        if (lum >= 120 && sat <= 36) {
          const fineLum = boxMean(intLum, x, y, rFine);
          if (lum - fineLum >= 12) {
            maskFine[gi] = 1;
          }
        }
        if (lum >= globalThresh && sat <= 44) {
          maskGlobal[gi] = 1;
        }
      }
    }
    collectFromMask(maskStrong);
    collectFromMask(maskLocal);
    collectFromMask(maskFine);
    collectFromMask(maskGlobal);
  } else {
    // ID-1 access / transit card: stands out on neutral floor by saturation OR strong local contrast
    const maskCard = new Uint8Array(dw * dh);
    for (let y = yStart; y < yEnd; y++) {
      for (let x = xMargin; x < dw - xMargin; x++) {
        const gi = y * dw + x;
        const p = 4 * (y * step * width + x * step);
        const r = rgba[p]!, g = rgba[p + 1]!, b = rgba[p + 2]!;
        const sat = satGrid[gi]!;
        const dr = r - meanR, dg = g - meanG, db = b - meanB;
        const dist2 = dr * dr + dg * dg + db * db;
        if ((sat >= 26 && dist2 >= 2800) || (dist2 >= 18000 && sat >= 14)) {
          maskCard[gi] = 1;
        }
      }
    }
    collectFromMask(maskCard);
  }

  // Deduplicate overlapping boxes from multi-pass search while preserving top scores
  candidates.sort((a, b) => b.score - a.score);
  const unique: Candidate[] = [];
  for (const cand of candidates) {
    const dup = unique.some((u) => {
      const ix0 = Math.max(u.x0, cand.x0), iy0 = Math.max(u.y0, cand.y0);
      const ix1 = Math.min(u.x1, cand.x1), iy1 = Math.min(u.y1, cand.y1);
      if (ix1 <= ix0 || iy1 <= iy0) return false;
      const inter = (ix1 - ix0) * (iy1 - iy0);
      const a1 = (u.x1 - u.x0) * (u.y1 - u.y0);
      const a2 = (cand.x1 - cand.x0) * (cand.y1 - cand.y0);
      return inter / Math.max(1, a1 + a2 - inter) > 0.45;
    });
    if (!dup) unique.push(cand);
    if (unique.length >= 10) break;
  }

  for (const cand of unique) {
    const bw = cand.x1 - cand.x0;
    const bh = cand.y1 - cand.y0;
    const padX = Math.max(12, Math.round(bw * 0.26));
    const padY = Math.max(12, Math.round(bh * 0.26));
    const roi: Roi = {
      x: Math.max(0, cand.x0 - padX),
      y: Math.max(0, cand.y0 - padY),
      w: Math.min(width, cand.x1 + padX) - Math.max(0, cand.x0 - padX),
      h: Math.min(height, cand.y1 + padY) - Math.max(0, cand.y0 - padY),
    };
    const quad = snapQuadInRoi(rgba, width, height, roi);
    if (!quad) continue;
    try {
      normalize(quad);
      const edges = quad.map((p, i) => distance(p, quad[(i + 1) % 4]));
      const minE = Math.min(...edges);
      const maxE = Math.max(...edges);
      const scale = Math.min(width, height) / 960;
      if (minE < 14 * scale) continue;
      if (maxE / minE > (refType === 'A4_PAPER' ? 3.4 : 4.5)) continue;
      // Reject skewed wall/shadow slivers: opposite edges of a perspective rectangle must stay balanced
      const oppRatio1 = Math.max(edges[0]!, edges[2]!) / Math.max(1e-6, Math.min(edges[0]!, edges[2]!));
      const oppRatio2 = Math.max(edges[1]!, edges[3]!) / Math.max(1e-6, Math.min(edges[1]!, edges[3]!));
      if (oppRatio1 > 1.65 || oppRatio2 > 1.65) continue;
      // Ensure snapped quad covers a meaningful fraction of the actual candidate pixels (NOT inflated AABB of tilted/bridged blobs)
      const quadArea =
        Math.abs(cross(quad[0]!, quad[1]!, quad[2]!) + cross(quad[0]!, quad[2]!, quad[3]!)) / 2;
      if (quadArea < Math.max(width * height * minFrac * 0.55, cand.pixelArea * 0.25)) continue;
      // Verify all 4 interior corner angles lie in [32°, 148°]
      let anglesValid = true;
      for (let i = 0; i < 4; i++) {
        const prev = quad[(i + 3) % 4]!;
        const curr = quad[i]!;
        const next = quad[(i + 1) % 4]!;
        const ux = prev[0] - curr[0], uy = prev[1] - curr[1];
        const vx = next[0] - curr[0], vy = next[1] - curr[1];
        const cosA = (ux * vx + uy * vy) / (Math.hypot(ux, uy) * Math.hypot(vx, vy) || 1);
        const deg = Math.acos(Math.max(-1, Math.min(1, cosA))) * (180 / Math.PI);
        if (deg < 32 || deg > 148) {
          anglesValid = false;
          break;
        }
      }
      if (!anglesValid) continue;

      // Verify sharp physical step contrast across ALL 4 straight edges (rejects soft floor glare & wall-adjacent tiles!)
      const qcx = (quad[0]![0] + quad[1]![0] + quad[2]![0] + quad[3]![0]) / 4;
      const qcy = (quad[0]![1] + quad[1]![1] + quad[2]![1] + quad[3]![1]) / 4;
      const dNear = Math.max(2, Math.round(3 * scale));
      const dFar = Math.max(4, Math.round(5.5 * scale));
      let sharpEdgesValid = true;
      for (let i = 0; i < 4; i++) {
        const [x1, y1] = quad[i]!;
        const [x2, y2] = quad[(i + 1) % 4]!;
        const ex = x2 - x1, ey = y2 - y1;
        const eLen = Math.hypot(ex, ey);
        if (eLen < 6) { sharpEdgesValid = false; break; }
        let nx = -ey / eLen, ny = ex / eLen;
        const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
        if (nx * (qcx - mx) + ny * (qcy - my) > 0) { nx = -nx; ny = -ny; }
        let inR = 0, inG = 0, inB = 0, outR = 0, outG = 0, outB = 0, nSamples = 0;
        for (let k = 1; k <= 10; k++) {
          const t = 0.1 + (k / 11) * 0.8;
          const px = x1 + ex * t, py = y1 + ey * t;
          for (const d of [dNear, dFar]) {
            const ix = Math.round(px - nx * d), iy = Math.round(py - ny * d);
            const ox = Math.round(px + nx * d), oy = Math.round(py + ny * d);
            if (ix >= 0 && ix < width && iy >= 0 && iy < height && ox >= 0 && ox < width && oy >= 0 && oy < height) {
              const pi = 4 * (iy * width + ix);
              const po = 4 * (oy * width + ox);
              inR += rgba[pi]!; inG += rgba[pi + 1]!; inB += rgba[pi + 2]!;
              outR += rgba[po]!; outG += rgba[po + 1]!; outB += rgba[po + 2]!;
              nSamples++;
            }
          }
        }
        if (nSamples < 6) { sharpEdgesValid = false; break; }
        inR /= nSamples; inG /= nSamples; inB /= nSamples;
        outR /= nSamples; outG /= nSamples; outB /= nSamples;
        const inLum = 0.299 * inR + 0.587 * inG + 0.114 * inB;
        const outLum = 0.299 * outR + 0.587 * outG + 0.114 * outB;
        const rgbStep = Math.hypot(inR - outR, inG - outG, inB - outB);
        if (refType === 'A4_PAPER') {
          if (inLum - outLum < 14 || rgbStep < 24) { sharpEdgesValid = false; break; }
        } else {
          if (rgbStep < 22) { sharpEdgesValid = false; break; }
        }
      }
      if (!sharpEdgesValid) continue;
      return quad;
    } catch {
      continue;
    }
  }
  return null;
}
