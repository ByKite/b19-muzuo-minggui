import type { PhotoCalibrationInput, Point2D } from '../../types';
import type { Roi } from './imageOps';
import {
  type Quad,
  dist,
  cross,
  cross3,
  dot3,
  norm3,
  medianOf,
  orderQuadCW,
  sampleRgbAvg,
  sampleRgbBilinear,
  fitLineRansac,
  boundaryToQuad,
  quadAreaPx,
  morphOpen4,
  morphClose4,
  rgbToLab,
  labDist,
} from './imageOps';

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
    return dist(p, hull[i]) < 3 ? p : hull[i];
  }
  return [corner(0), corner(1), corner(2), corner(3)];
}

// Printed text makes small dark holes in the paper mask. Fill only enclosed small regions so
// separate floor highlights remain separate candidates.
function fillEnclosedHoles(mask: Uint8Array, dw: number, dh: number, yStart: number, yEnd: number): Uint8Array {
  const seen = new Uint8Array(mask.length);
  const queue = new Int32Array(dw * dh);
  const maxHole = Math.max(8, Math.round(dw * dh * 0.015));
  for (let y = yStart + 1; y < yEnd - 1; y++) {
    for (let x = 1; x < dw - 1; x++) {
      const start = y * dw + x;
      if (mask[start] || seen[start]) continue;
      let head = 0, tail = 0, touches = false;
      queue[tail++] = start;
      seen[start] = 1;
      while (head < tail) {
        const i = queue[head++];
        const cx = i % dw;
        const cy = Math.floor(i / dw);
        if (cx === 0 || cx === dw - 1 || cy === yStart || cy === yEnd - 1) {
          touches = true;
          continue;
        }
        if (!mask[i-1] && !seen[i-1]) { seen[i-1] = 1; queue[tail++] = i-1; }
        if (!mask[i+1] && !seen[i+1]) { seen[i+1] = 1; queue[tail++] = i+1; }
        if (!mask[i-dw] && !seen[i-dw]) { seen[i-dw] = 1; queue[tail++] = i-dw; }
        if (!mask[i+dw] && !seen[i+dw]) { seen[i+dw] = 1; queue[tail++] = i+dw; }
      }
      if (!touches && tail <= maxHole) {
        for (let i = 0; i < tail; i++) mask[queue[i]!] = 1;
      }
    }
  }
  return mask;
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
  const stride = w + 2;
  let mask: Uint8Array = new Uint8Array(stride * (h + 2));
  for (let y = 0; y < h; y++) {
    let p = rgb(0, y);
    for (let k = (y + 1) * stride + 1, end = k + w; k < end; k++, p += 4) {
      if ((rgba[p] - color[0]) * dr + (rgba[p + 1] - color[1]) * dg + (rgba[p + 2] - color[2]) * db > contrast * 0.55) {
        mask[k] = 1;
      }
    }
  }
  mask = fillEnclosedHoles(morphClose4(mask, stride, h + 2, 0, h + 2), stride, h + 2, 0, h + 2);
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
  minCosTilt = 0.968,
): Quad {
  const q = orderQuadCW(q0);
  const edges = q.map((p, i) => dist(p, q[(i + 1) % 4]!));
  const minEdge = Math.min(...edges);
  const searchHalf =
    refType === 'ID1_ACCESS_CARD'
      ? Math.max(3, Math.min(8, Math.round(minEdge * 0.22)))
      : Math.max(4, Math.min(12, Math.round(minEdge * 0.14)));
  const d2Probe =
    refType === 'ID1_ACCESS_CARD' ? Math.min(2.4, Math.max(1.4, minEdge * 0.12)) : 2.4;
  const qcx = (q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4;
  const qcy = (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4;
  const minPeak = refType === 'A4_PAPER' ? 11 : 14;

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
      // Use the bright tail of several points just inside the edge. A single anchor landing on
      // printed text or a shadow seam used to make the fitter jump to the paper's midline.
      const anchors = [];
      for (let k = -2; k <= 2; k++) {
        const depth = anchorDepth + k * 0.8;
        const rgb = sampleRgbBilinear(rgba, width, height, bx - nx * depth + ex / eLen * k, by - ny * depth + ey / eLen * k);
        anchors.push({ rgb, lum: 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2] });
      }
      anchors.sort((a, b) => a.lum - b.lum);
      const glareSpread = anchors[4]!.lum - anchors[1]!.lum > 35;
      const { rgb: anc, lum: ancLum } =
        anchors[refType === 'A4_PAPER' && !glareSpread ? 3 : 2]!;

      let bestD = 0;
      let bestScore = -1;
      const scores = new Float32Array(2 * searchHalf + 1);

      for (let d = -searchHalf; d <= searchHalf; d++) {
        const px = bx + nx * d;
        const py = by + ny * d;
        // Centered bilinear derivative (±1.0 px) eliminates the wide-box flat plateau that caused
        // systematic 1–2 px inward shrinkage, paired with ±d2Probe px region-step confirmation.
        const in1 = sampleRgbBilinear(rgba, width, height, px - nx * 1.0, py - ny * 1.0);
        const out1 = sampleRgbBilinear(rgba, width, height, px + nx * 1.0, py + ny * 1.0);
        const in2 = sampleRgbBilinear(rgba, width, height, px - nx * d2Probe, py - ny * d2Probe);
        const out2 = sampleRgbBilinear(rgba, width, height, px + nx * d2Probe, py + ny * d2Probe);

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
            // A printed stroke is a narrow dip: the outer sample returns to paper white.
            sc = 0.65 * nearSc + 0.35 * midSc;
            if (out2Lum > out1Lum + 12 && out2Lum > ancLum - 14) sc *= 0.15;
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
        const prox = 1 / (1 + 0.055 * d * d);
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

    const fitted = fitLineRansac(samples, Math.max(1, Math.min(1.8, minEdge * 0.025)));
    if (fitted) {
      const cosTilt = Math.abs(nx * fitted[0] + ny * fitted[1]);
      if (cosTilt >= minCosTilt) {
        lines.push(fitted);
        refinedCount++;
      } else if (samples.length >= 4) {
        const offs = samples.map((sp) => nx * (sp.x - pA[0]) + ny * (sp.y - pA[1]));
        const medOff = medianOf(offs);
        lines.push([nx, ny, -(nx * pA[0] + ny * pA[1] + medOff)]);
        refinedCount++;
      } else {
        lines.push(fallbackLine);
      }
    } else {
      lines.push(fallbackLine);
    }
  }

  if (refinedCount < 2) return q;

  const corners: Point2D[] = [];
  const maxShift =
    refType === 'ID1_ACCESS_CARD'
      ? Math.max(4, minEdge * 0.30)
      : Math.max(10, minEdge * 0.24);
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

function expandQuad(q: Quad, factor: number): Quad {
  const cx = (q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4;
  const cy = (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4;
  return [
    [cx + (q[0][0] - cx) * factor, cy + (q[0][1] - cy) * factor],
    [cx + (q[1][0] - cx) * factor, cy + (q[1][1] - cy) * factor],
    [cx + (q[2][0] - cx) * factor, cy + (q[2][1] - cy) * factor],
    [cx + (q[3][0] - cx) * factor, cy + (q[3][1] - cy) * factor],
  ];
}

function extendQuadOneEdge(q: Quad, edgeIdx: number, frac: number): Quad {
  const out: [Point2D, Point2D, Point2D, Point2D] = [
    [q[0][0], q[0][1]],
    [q[1][0], q[1][1]],
    [q[2][0], q[2][1]],
    [q[3][0], q[3][1]],
  ];
  const iA = edgeIdx;
  const iB = (edgeIdx + 1) % 4;
  const iPrev = (edgeIdx + 3) % 4;
  const iNext = (edgeIdx + 2) % 4;
  out[iA] = [
    q[iA][0] + frac * (q[iA][0] - q[iPrev][0]),
    q[iA][1] + frac * (q[iA][1] - q[iPrev][1]),
  ];
  out[iB] = [
    q[iB][0] + frac * (q[iB][0] - q[iNext][0]),
    q[iB][1] + frac * (q[iB][1] - q[iNext][1]),
  ];
  return out;
}

function findNeutralOutwardEdges(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  qRaw: Quad,
): number[] {
  const q = orderQuadCW(qRaw);
  const qcx = (q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4;
  const qcy = (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4;
  const scored: { i: number; sc: number }[] = [];
  for (let i = 0; i < 4; i++) {
    const pA = q[i]!;
    const pB = q[(i + 1) % 4]!;
    const ex = pB[0] - pA[0];
    const ey = pB[1] - pA[1];
    const eLen = Math.hypot(ex, ey);
    if (eLen < 12) continue;
    let nx = -ey / eLen;
    let ny = ex / eLen;
    const mx = (pA[0] + pB[0]) / 2;
    const my = (pA[1] + pB[1]) / 2;
    if (nx * (qcx - mx) + ny * (qcy - my) > 0) {
      nx = -nx;
      ny = -ny;
    }
    const probeD = Math.max(5, Math.min(16, eLen * 0.14));
    let sumLum = 0;
    let sumSat = 0;
    let n = 0;
    for (let k = 1; k <= 5; k++) {
      const t = k / 6;
      const px = pA[0] + ex * t + nx * probeD;
      const py = pA[1] + ey * t + ny * probeD;
      if (px < 2 || py < 2 || px >= width - 2 || py >= height - 2) continue;
      const rgb = sampleRgbAvg(rgba, width, height, px, py);
      sumLum += 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2];
      sumSat += Math.max(rgb[0], rgb[1], rgb[2]) - Math.min(rgb[0], rgb[1], rgb[2]);
      n++;
    }
    if (n < 3) continue;
    const avgLum = sumLum / n;
    const avgSat = sumSat / n;
    if (avgLum >= 75 && avgSat <= 44) {
      scored.push({ i, sc: avgLum - 1.5 * avgSat });
    }
  }
  scored.sort((a, b) => b.sc - a.sc);
  return scored.slice(0, 2).map((s) => s.i);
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
  strictPass2 = false,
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

  // Recover the two physical in-plane basis vectors from K^-1 H. Their dot product rejects
  // sheared sunlit patches; the plane normal rejects vertical doors, walls and posters.
  const cx = width / 2;
  const cy = height / 2;
  const zf = Number.isFinite(zoomFactor) && zoomFactor >= 0.4 && zoomFactor <= 4 ? zoomFactor : 1;
  const f0 = ((26 * zf) / 36) * Math.max(width, height);
  const g = H[2]![0]!;
  const h = H[2]![1]!;
  const h1 = [(H[0]![0]! - cx * g) / f0, (H[1]![0]! - cy * g) / f0, g];
  const h2 = [(H[0]![1]! - cx * h) / f0, (H[1]![1]! - cy * h) / f0, h];
  const n1 = norm3(h1);
  const n2 = norm3(h2);
  if (!(n1 > 1e-8 && n2 > 1e-8)) return null;
  const cosOrth = Math.abs(dot3(h1, h2)) / (n1 * n2);
  const tinyCardPose = refType === 'ID1_ACCESS_CARD' && minE < 28 * scale;
  if (cosOrth > (tinyCardPose ? 0.38 : 0.24)) return null;
  const n = cross3(h1, h2);
  const nNorm = norm3(n);
  if (!(nNorm > 1e-8)) return null;
  const nx3 = Math.abs(n[0] / nNorm);
  const ny3 = Math.abs(n[1] / nNorm);
  const nz3 = Math.abs(n[2] / nNorm);
  const bh = Math.max(...quad.map((p) => p[1])) - Math.min(...quad.map((p) => p[1]));
  // Pure orthographic top-down synthetic views have g≈0, h≈0 (no perspective foreshortening).
  // Real handheld perspective photos NEVER have g=h=0, so this never admits vertical elevator doors/walls.
  const exactTopDownTest = Math.hypot(g, h) < 1e-4 && cosOrth < 0.05;
  const minNy3 = tinyCardPose && bh / height < 0.045 ? 0.35 : 0.50;
  if (!exactTopDownTest && (ny3 < minNy3 || ny3 < 1.20 * nx3)) return null;
  // Reject vertical door panels, cabin walls, and posters facing the camera (high |n_z|, tall bbox).
  if (!exactTopDownTest && bh / height >= 0.09 && ny3 < 0.72 * nz3) return null;
  // A horizontal floor plane viewed from above always converges upward toward the horizon, so
  // n_y and n_z share the same sign (n_y * n_z > 0). Inverted perspective (n_y * n_z < -0.05)
  // rejects cropped vertical stair risers, ceiling planes, and skewed glare trapezoids.
  const nyzProd = (n[1] * n[2]) / (nNorm * nNorm);
  if (!exactTopDownTest && !tinyCardPose && nyzProd < -0.05) return null;
  // Reject physically impossible grazing horizontal A4 hypotheses (camera pitch < 5.7°),
  // which arise when one corner bleeds into adjacent floor glare and pulls the vanishing point flat.
  if (refType === 'A4_PAPER' && !exactTopDownTest && nz3 < 0.10) return null;

  const r3d = Math.max(n1, n2) / Math.min(n1, n2);
  if (refType === 'A4_PAPER') {
    if ((r3d < 1.13 || r3d > 1.94) && !(exactTopDownTest && r3d >= 0.95 && r3d <= 1.12)) {
      return null;
    }
  } else {
    if (r3d < (tinyCardPose ? 1.18 : 1.25) || r3d > 3.30 || area / imgArea > 0.026) return null;
  }

  const sampleAt = (u: number, v: number) => {
    const den = H[2]![0]! * u + H[2]![1]! * v + H[2]![2]!;
    if (Math.abs(den) < 1e-8) return null;
    const px = (H[0]![0]! * u + H[0]![1]! * v + H[0]![2]!) / den;
    const py = (H[1]![0]! * u + H[1]![1]! * v + H[1]![2]!) / den;
    if (px < 0 || py < 0 || px >= width || py >= height) return null;
    return sampleRgbAvg(rgba, width, height, px, py);
  };

  const G = 7;
  const gridLum = new Float32Array(G * G);
  const allLums: number[] = [];
  const rimLums: number[] = [];
  let sumLum = 0, sumLum2 = 0, sumSat = 0;
  let rimSatSum = 0;
  for (let gy = 0; gy < G; gy++) {
    const v = 0.055 + (gy / (G - 1)) * 0.89;
    for (let gx = 0; gx < G; gx++) {
      const u = 0.055 + (gx / (G - 1)) * 0.89;
      const rgb = sampleAt(u, v);
      if (!rgb) return null;
      const [r, g, b] = rgb;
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
    // A checkerboard tile has opposite-tone axial neighbours AND same-tone diagonal neighbours
    // on BOTH top and bottom sides (requiring >= 3 diagonals or both bottom diagonals avoids
    // rejecting real A4 paper sitting in front of a bright elevator door or bright wall!).
    const centerRgb = sampleAt(0.5, 0.5);
    const axial = [[1.5, 0.5], [-0.5, 0.5], [0.5, 1.5], [0.5, -0.5]];
    const diagTop = [[1.5, -0.5], [-0.5, -0.5]];
    const diagBot = [[1.5, 1.5], [-0.5, 1.5]];
    if (centerRgb) {
      const centerLab = rgbToLab(...centerRgb);
      const centerL = centerLab[0];
      const axialLabs = axial.map(([u, v]) => sampleAt(u, v)).filter((p): p is [number, number, number] => !!p).map(p => rgbToLab(...p));
      const topLabs = diagTop.map(([u, v]) => sampleAt(u, v)).filter((p): p is [number, number, number] => !!p).map(p => rgbToLab(...p));
      const botLabs = diagBot.map(([u, v]) => sampleAt(u, v)).filter((p): p is [number, number, number] => !!p).map(p => rgbToLab(...p));
      if (axialLabs.length >= 3 && botLabs.length >= 1) {
        const darkAxial = axialLabs.filter(lab => centerL - lab[0] >= 19).length;
        const sameTop = topLabs.filter(lab => labDist(centerLab, lab) <= 12).length;
        const sameBot = botLabs.filter(lab => labDist(centerLab, lab) <= 12).length;
        const sameDiagonal = sameTop + sameBot;
        if (darkAxial >= 3 && (sameDiagonal >= 3 || (sameDiagonal >= 2 && (r3d <= 1.26 || sameBot >= 1)))) {
          return null;
        }
      }
    }

    const intRelSat = intSat / Math.max(1, intLum);
    // Relative chroma (sat / lum) is invariant under warm 2700K–3000K tungsten hallway lighting,
    // where white paper inherits the lamp's warm color temperature (relSat up to ~0.39).
    // Final comparison against outer floor relative chroma happens after edge sampling below.
    const blankOk =
      intLum >= 78 &&
      intLumStd <= 54 &&
      intTexture <= 22 &&
      (intSat <= 62 || (intSat <= 86 && intRelSat <= 0.42));
    const printedDocOk =
      intP75Lum >= 115 &&
      intRelSat <= 0.44 &&
      rimSat <= 78 &&
      rimP50Lum >= 110 &&
      rimBrightFrac >= 0.42 &&
      rimLumStd <= 60 &&
      intLumStd <= 86 &&
      intTexture <= 68;
    if (!blankOk && !printedDocOk) return null;
  } else {
    if (intLumStd > 68 || intTexture > 48) return null;
  }

  // 2. 4-Edge perpendicular sharp step verification + ramp-ratio glare rejection
  const dNear = Math.max(2, Math.round(3 * scale));
  const dFar = Math.max(4, Math.round(5.5 * scale));
  const dWide = Math.max(8, Math.round(11 * scale));

  const edgeLumSteps: number[] = [];
  const edgeRgbSteps: number[] = [];
  const edgeSatDrops: number[] = [];
  const edgeSharpRatios: number[] = [];
  const edgeLocalSharp: number[] = [];
  let additiveEdges = 0;
  let groutTileEdges = 0;
  let passEdges = 0;
  let strongA4Edges = 0;
  let weakEdges = 0;
  let glareEdges = 0;
  let washedGlareEdges = 0;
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
    let additiveCount = 0;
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
      // Warm sunlight patch brightens a floor AND increases relative chroma (iS/iL > oS/oL),
      // whereas white paper under warm 2700K ambient lighting always keeps iS/iL <= oS/oL!
      const dr = iR - oR, dg = iG - oG, db = iB - oB;
      const spread = Math.max(dr, dg, db) - Math.min(dr, dg, db);
      const labIn = rgbToLab(iR, iG, iB);
      const labOut = rgbToLab(oR, oG, oB);
      const chromaDist = Math.hypot(labIn[1] - labOut[1], labIn[2] - labOut[2]);
      const iRel = iS / Math.max(1, iL);
      const oRel = oS / Math.max(1, oL);
      const rr = iR / Math.max(12, oR);
      const rg = iG / Math.max(12, oG);
      const rb = iB / Math.max(12, oB);
      const rSp = Math.max(rr, rg, rb) - Math.min(rr, rg, rb);
      const isMultiplicativeLight =
        iL - oL >= 18 &&
        iL - oL <= 82 &&
        spread <= 16 &&
        rSp <= 0.065 &&
        chromaDist <= 9 &&
        iS >= 11 &&
        iS > oS + 3 &&
        iRel >= oRel - 0.01;
      const isPureAdditiveLight =
        iL - oL >= 32 &&
        iL - oL <= 82 &&
        spread <= 10 &&
        rSp <= 0.048 &&
        chromaDist <= 4.5 &&
        iS >= 11 &&
        iS >= oS - 4 &&
        iRel >= oRel - 0.03;
      const isWarmAdditiveLight =
        iL - oL >= 24 &&
        iL - oL <= 95 &&
        spread <= 22 &&
        chromaDist <= 11 &&
        iS > oS + 3 &&
        iS > 14 &&
        iRel > oRel + 0.018;
      if (isMultiplicativeLight || isPureAdditiveLight || isWarmAdditiveLight) {
        additiveCount++;
      }
      eOutLum += oL;
      eOutSat += oS;
      eOutN++;
    }

    const medLum = medianOf(lumSamples);
    const medRgb = medianOf(rgbSamples);
    const medSatDrop = medianOf(satDropSamples);
    const medWideRgb = medianOf(wideRgbSamples);
    // Reject grout-bounded floor tiles: a dark 2-3 px tile grout line gives a strong step at ±dNear,
    // but 11 px out (`outW`) lands on an identical adjacent floor tile (`medWideRgb` drops near 0!).
    if (medRgb >= 12 && medWideRgb <= Math.min(14, medRgb * 0.42)) {
      groutTileEdges++;
    }
    const wideSharp = medWideRgb > 8 ? medRgb / medWideRgb : 0.35;
    const localSharp = medianOf(localSharpSamples);
    const sharpRatio = medRgb >= 22 ? Math.max(wideSharp, localSharp * 0.85) : wideSharp;
    edgeLocalSharp.push(localSharp);
    if (additiveCount >= 8) additiveEdges++;

    if (refType === 'A4_PAPER') {
      const passLum = medLum >= 10 && medRgb >= 18;
      const passChroma = medRgb >= 22 && medSatDrop >= 12 && medLum >= -26;
      if (passLum || passChroma) {
        passEdges++;
      } else if (localSharp >= 0.55 && medLum >= 5 && medRgb >= 9) {
        weakEdges++;
      } else if (medRgb >= 4 && medLum >= -16 && (localSharp >= 0.35 || medRgb < 12)) {
        glareEdges++;
      } else if (medRgb >= 0 && medLum >= -6) {
        glareEdges++;
        washedGlareEdges++;
      } else {
        return null;
      }
      if ((medLum >= 14 && medRgb >= 24) || (medRgb >= 28 && medSatDrop >= 16 && medLum >= -26)) {
        strongA4Edges++;
      }
    } else {
      if (medRgb < 14 || localSharp < 0.50) return null;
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
  const outerRelSat = outerSat / Math.max(1, outerLum);
  const intRelSatFinal = intSat / Math.max(1, intLum);

  if (refType === 'A4_PAPER') {
    // Reject grout-bounded floor tiles (adjacent identical tile color on >= 2 sides)
    if (groutTileEdges >= 2) return null;
    // Reject sheared sunlight patches (high cosOrth) while keeping cropped sharp white sheets
    if (cosOrth > 0.14 && !(ny3 >= 0.75 && meanEdgeRgb >= 35 && medSharpRatio >= 0.65 && intSat <= 32)) {
      return null;
    }
    // Reject warm colored surfaces / sunlight patches that are MORE chromatically saturated than the floor
    if (intSat > 56 && intRelSatFinal > Math.max(0.30, outerRelSat + 0.04)) return null;
    if (intSat > 38 && intRelSatFinal > outerRelSat + 0.09 && meanEdgeSatDrop < -4) return null;

    const lowContrastRigid =
      outerLum >= 158 &&
      ny3 >= 0.58 &&
      cosOrth <= 0.12 &&
      r3d >= 1.20 &&
      r3d <= 1.70 &&
      Math.min(...edgeLocalSharp) >= 0.58 &&
      Math.min(...edgeRgbSteps) >= 9 &&
      Math.min(...edgeLumSteps) >= 4;
    if (additiveEdges >= 3) return null;
    if (strictPass2 && (glareEdges > 0 || weakEdges > 0 || strongA4Edges < 3 || passEdges < 4)) {
      return null;
    }
    if (weakEdges && !lowContrastRigid && !(weakEdges === 1 && strongA4Edges >= 2 && passEdges >= 3)) {
      return null;
    }
    if (
      glareEdges &&
      (glareEdges > 1 ||
        strongA4Edges < 2 ||
        passEdges < 2 ||
        minE < 18 * scale ||
        (strongA4Edges === 2 && minE < 28 * scale) ||
        ny3 < 0.54 ||
        cosOrth > 0.15)
    ) {
      return null;
    }
    if (washedGlareEdges && (strongA4Edges < 3 || ny3 < 0.65 || cosOrth > 0.10 || r3d < 1.25 || r3d > 1.65)) {
      return null;
    }
    if (
      strongA4Edges < 2 &&
      !lowContrastRigid &&
      !(passEdges >= 3 && meanEdgeRgb >= 26 && medSharpRatio >= 0.60 && ny3 >= 0.62)
    ) {
      return null;
    }
    if (
      !lowContrastRigid &&
      meanEdgeLum < 12 &&
      !(meanEdgeRgb >= 26 && meanEdgeSatDrop >= 14 && meanEdgeLum >= -20)
    ) {
      return null;
    }
    if (medSharpRatio < 0.45) return null;
    const lumContrast = Math.max(intLum, rimP50Lum) - outerLum;
    const satGain = outerSat - intSat;
    if (
      !lowContrastRigid &&
      lumContrast < 8 &&
      !(lumContrast >= -20 && satGain >= 14 && meanEdgeRgb >= 26)
    ) {
      return null;
    }
  } else {
    if (tinyCardPose) {
      if (cosOrth > 0.32 && meanEdgeRgb < 60) return null;
      if (meanEdgeRgb < 24 || medSharpRatio < 0.46) return null;
    } else {
      if (cosOrth > 0.16 && !(ny3 >= 0.72 && meanEdgeRgb >= 40)) return null;
      if (meanEdgeRgb < 20 || medSharpRatio < 0.46) return null;
    }
  }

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

  const pitchBonus = exactTopDownTest || nz3 >= 0.24 ? 1 : Math.max(0.18, (nz3 / 0.24) ** 2);
  const poseBonus =
    (refType === 'ID1_ACCESS_CARD'
      ? (1 / (1 + 2.0 * cosOrth)) * (ny3 >= 0.50 ? 1.0 : 0.78)
      : 1) * pitchBonus;

  const score =
    edgeScore *
    flatScore *
    (0.08 + 0.92 * ratioScore) *
    whiteScore *
    centerPrior *
    floorPrior *
    areaScore *
    poseBonus;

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
  readonly source: string;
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
  const maxFrac = refType === 'A4_PAPER' ? 0.24 : 0.026;
  const queue = new Int32Array(dw * dh);

  const collectFromMask = (mask: Uint8Array, extractHullQuad: boolean, source: string) => {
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
      if (bw < 5 || bh < (refType === 'ID1_ACCESS_CARD' ? 3 : 4)) continue;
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
        const lumOk = lumJump >= (extractHullQuad ? 7 : 10) && ringContrast >= 15;
        const chromaOk = lumJump >= -24 && satDrop >= 12 && ringContrast >= 22;
        if (!lumOk && !chromaOk) continue;
        // Compare relative chroma (sat / lum) so white paper under warm 2700K tungsten lighting
        // isn't rejected when its relative chroma matches or stays below the surrounding floor.
        const satTooHigh =
          compSat > 86 ||
          (compSat > 62 && compRelSat > Math.max(0.32, ringRelSat + 0.04)) ||
          (compSat > 36 && compSat > ringSat - 4 && compRelSat > ringRelSat + 0.04);
        if (compLum < 78 || satTooHigh) continue;
        if (lumStd > (compSat <= 38 && compLum >= 115 ? 72 : 56)) continue;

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
          source,
        });
      } else {
        if (ringContrast < (extractHullQuad ? 18 : 20)) continue;
        const centerBias = 1 - Math.abs((minX + maxX) / (2 * dw) - 0.5) * 0.45;
        const lowerBias = 0.7 + 0.6 * ((minY + maxY) / (2 * dh));
        const sizeBonus = frac <= 0.006 ? 1.35 : 0.85;
        const score = ringContrast * fillRatio * centerBias * lowerBias * sizeBonus;
        candidates.push({
          x0: minX * step,
          y0: minY * step,
          x1: (maxX + 1) * step,
          y1: (maxY + 1) * step,
          pixelArea: count * step * step,
          score,
          initQuad,
          source,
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
    const maskLabWhite = new Uint8Array(dw * dh);

    for (let y = yStart; y < yEnd; y++) {
      for (let x = xMargin; x < dw - xMargin; x++) {
        const gi = y * dw + x;
        const lum = lumGrid[gi]!;
        const sat = satGrid[gi]!;
        const relSat = sat / Math.max(1, lum);
        if (lum >= 78 && (sat <= 72 || (sat <= 86 && relSat <= 0.42))) {
          const localLum = boxMean(intLum, x, y, rWide);
          const localSat = boxMean(intSat, x, y, rWide);
          const dLum = lum - localLum;
          const dSat = localSat - sat;
          const localRelSat = localSat / Math.max(1, localLum);
          const relOk = relSat <= Math.max(0.30, localRelSat + 0.03);
          if (lum >= 100 && (sat <= 54 || relOk) && dLum >= 24) {
            maskStrong[gi] = 1;
          }
          if (
            lum >= 82 &&
            dLum + 0.55 * Math.max(0, dSat) >= 13 &&
            (sat <= 52 || dSat >= 6 || relOk)
          ) {
            maskPercept[gi] = 1;
          }
          if (sat <= 48 || relOk) {
            const fineLum = boxMean(intLum, x, y, rFine);
            const dFine = lum - fineLum;
            if (dFine >= 10 || (dFine >= 5 && dSat >= 10)) {
              maskFine[gi] = 1;
            }
          }
        }
        // Lab chroma is more stable than RGB saturation under warm/dim phone white balance.
        // Keep a low-contrast achromatic channel for white paper on white tile or marble.
        if (lum >= 70) {
          const r = rGrid[gi]!;
          const g = gGrid[gi]!;
          const b = bGrid[gi]!;
          const lab = rgbToLab(r, g, b);
          const chroma = Math.hypot(lab[1], lab[2]);
          const localLum = boxMean(intLum, x, y, rFine);
          const localR = boxMean(intR, x, y, rFine);
          const localG = boxMean(intG, x, y, rFine);
          const localB = boxMean(intB, x, y, rFine);
          const localLab = rgbToLab(localR, localG, localB);
          if (
            chroma <= 32 &&
            labDist(lab, localLab) >= 5 &&
            (lum - localLum >= 6 || lab[0] - localLab[0] >= 4)
          ) {
            maskLabWhite[gi] = 1;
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
    const maskStrongNoEdge = new Uint8Array(dw * dh);
    const maskPerceptNoEdge = new Uint8Array(dw * dh);
    const maskChromaPaper = new Uint8Array(dw * dh);
    const maskPeakNoEdge = new Uint8Array(dw * dh);
    const peakCutThresh = Math.max(210, Math.min(234, p90 - 4));
    for (let y = yStart; y < yEnd; y++) {
      for (let x = xMargin; x < dw - xMargin; x++) {
        const gi = y * dw + x;
        const gm = gradGrid[gi]!;
        const lum = lumGrid[gi]!;
        const sat = satGrid[gi]!;
        if (maskStrong[gi] && gm < 24) maskStrongNoEdge[gi] = 1;
        if (maskPercept[gi] && gm < 22) maskPerceptNoEdge[gi] = 1;
        // Chroma-neutral flat white paper channel: separates neutral white A4 (sat<=14)
        // from touching warm/colored floor spotlight glare (sat 16..32) and brushed steel sills.
        if (lum >= 115 && sat <= 14 && gm < 16) {
          const localSat = boxMean(intSat, x, y, rWide);
          const fineLum = boxMean(intLum, x, y, rFine);
          if (localSat - sat >= 4 || (lum - fineLum >= 18 && sat <= 12)) {
            maskChromaPaper[gi] = 1;
          }
        }
        if (lum >= peakCutThresh && sat <= 15 && gm < 16) {
          maskPeakNoEdge[gi] = 1;
        }
      }
    }
    const maskDocClosed = fillEnclosedHoles(
      morphClose4(morphClose4(maskStrong, dw, dh, yStart, yEnd), dw, dh, yStart, yEnd),
      dw,
      dh,
      yStart,
      yEnd,
    );
    const maskPerceptClosed = fillEnclosedHoles(
      morphClose4(maskPercept, dw, dh, yStart, yEnd),
      dw,
      dh,
      yStart,
      yEnd,
    );
    const maskPerceptDocClosed = fillEnclosedHoles(
      morphClose4(morphClose4(maskPercept, dw, dh, yStart, yEnd), dw, dh, yStart, yEnd),
      dw,
      dh,
      yStart,
      yEnd,
    );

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
    const maskShadowHealFine = new Uint8Array(dw * dh);
    const maskWarmLowCon = new Uint8Array(dw * dh);
    for (let y = yStart; y < yEnd; y++) {
      for (let x = xMargin; x < dw - xMargin; x++) {
        const gi = y * dw + x;
        const lum = lumGrid[gi]!;
        const sat = satGrid[gi]!;
        const relSat = sat / Math.max(1, lum);
        const localLumW = boxMean(intLum, x, y, rWide);
        const localSat = boxMean(intSat, x, y, rWide);
        const localRelSatW = localSat / Math.max(1, localLumW);
        // Warm / low-contrast white tile mask: white paper stays <= local floor relative saturation
        if (lum >= 76 && relSat <= Math.max(0.28, localRelSatW + 0.02)) {
          const fineLum = boxMean(intLum, x, y, rFine);
          if (lum - fineLum >= 6 || lum - localLumW >= 8) {
            maskWarmLowCon[gi] = 1;
          }
        }
        const neutralOk = sat <= 42 && (localSat < 12 || sat <= localSat + 2);
        if (!neutralOk) continue;
        if (maskPercept[gi]) {
          maskShadowHeal[gi] = 1;
          maskShadowHealFine[gi] = 1;
          continue;
        }
        if (lum >= 82) {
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
            if (lum - sum / cnt >= 12) {
              maskShadowHeal[gi] = 1;
            }
          }
          // Fine-radius background healing stays inside the shadowed side of a cast shadow line
          // so shadowed paper corners (L~145 vs shadowed floor L~118) merge cleanly with the lit half.
          const fx0 = Math.max(xMargin, x - rFine);
          const fy0 = Math.max(yStart, y - rFine);
          const fx1 = Math.min(dw - xMargin - 1, x + rFine);
          const fy1 = Math.min(yEnd - 1, y + rFine);
          const fcnt =
            intBgCnt[(fy1 + 1) * intW + (fx1 + 1)]! -
            intBgCnt[fy0 * intW + (fx1 + 1)]! -
            intBgCnt[(fy1 + 1) * intW + fx0]! +
            intBgCnt[fy0 * intW + fx0]!;
          if (fcnt > 10) {
            const fsum =
              intBgLum[(fy1 + 1) * intW + (fx1 + 1)]! -
              intBgLum[fy0 * intW + (fx1 + 1)]! -
              intBgLum[(fy1 + 1) * intW + fx0]! +
              intBgLum[fy0 * intW + fx0]!;
            if (lum - fsum / fcnt >= 11 && sat <= 24) {
              maskShadowHealFine[gi] = 1;
            }
          }
        }
      }
    }

    collectFromMask(maskStrong, false, 'strong');
    collectFromMask(maskStrongNoEdge, false, 'strong-noedge');
    collectFromMask(maskChromaPaper, false, 'chroma-paper');
    collectFromMask(maskPeakNoEdge, false, 'peak-noedge');
    collectFromMask(maskDocClosed, false, 'closed');
    collectFromMask(maskPerceptDocClosed, false, 'percept-doc-closed');
    collectFromMask(maskLabWhite, false, 'lab');
    collectFromMask(maskPeakWhite, false, 'peak');
    collectFromMask(maskPeakOpened, false, 'peak-open');
    collectFromMask(maskOpened, false, 'percept-open');
    collectFromMask(maskPerceptNoEdge, false, 'percept-noedge');
    collectFromMask(maskShadowHeal, false, 'shadow');
    collectFromMask(maskShadowHealFine, false, 'shadow-fine');
    collectFromMask(fillEnclosedHoles(morphClose4(maskShadowHeal, dw, dh, yStart, yEnd), dw, dh, yStart, yEnd), false, 'shadow-close');
    collectFromMask(fillEnclosedHoles(morphClose4(maskShadowHealFine, dw, dh, yStart, yEnd), dw, dh, yStart, yEnd), false, 'shadow-fine-close');
    collectFromMask(maskWarmLowCon, false, 'warm-lowcon');
    collectFromMask(maskPerceptClosed, false, 'percept');
    collectFromMask(maskFine, false, 'fine');
    collectFromMask(maskGlobal, false, 'global');
  } else {
    const rCard = Math.max(5, Math.round(Math.min(dw, dh) * 0.032));
    const rCardSmall = Math.max(4, Math.round(Math.min(dw, dh) * 0.02));
    const maskLocalColor = new Uint8Array(dw * dh);
    const maskLocalHigh = new Uint8Array(dw * dh);
    const maskGlobalCard = new Uint8Array(dw * dh);
    const maskChromaCard = new Uint8Array(dw * dh);
    const maskCardTight = new Uint8Array(dw * dh);
    const maskCardTightHigh = new Uint8Array(dw * dh);
    const maskCardNoEdge = new Uint8Array(dw * dh);
    const maskCardBright = new Uint8Array(dw * dh);
    for (let y = yStart; y < yEnd; y++) {
      for (let x = xMargin; x < dw - xMargin; x++) {
        const gi = y * dw + x;
        const r = rGrid[gi]!;
        const g = gGrid[gi]!;
        const b = bGrid[gi]!;
        const sat = satGrid[gi]!;
        const lum = lumGrid[gi]!;
        const sDist = Math.hypot(
          r - boxMean(intR, x, y, rCardSmall),
          g - boxMean(intG, x, y, rCardSmall),
          b - boxMean(intB, x, y, rCardSmall),
        );
        const tDist = Math.hypot(
          r - boxMean(intR, x, y, rCard),
          g - boxMean(intG, x, y, rCard),
          b - boxMean(intB, x, y, rCard),
        );
        const lDist = Math.hypot(
          r - boxMean(intR, x, y, rFine),
          g - boxMean(intG, x, y, rFine),
          b - boxMean(intB, x, y, rFine),
        );
        const wDist = Math.hypot(
          r - boxMean(intR, x, y, rWide),
          g - boxMean(intG, x, y, rWide),
          b - boxMean(intB, x, y, rWide),
        );
        const dMax = Math.max(tDist, lDist, wDist);
        // Tight neighborhood contrast isolates small ID-1 cards on narrow wood stair treads,
        // including dark/charcoal cards, white cards, and colored access cards.
        if (tDist >= 22) maskCardTight[gi] = 1;
        if (tDist >= 42) maskCardTightHigh[gi] = 1;
        if ((tDist >= 22 || sDist >= 20) && gradGrid[gi]! < 42) maskCardNoEdge[gi] = 1;
        if (lum >= 214 && sat <= 38 && (tDist >= 32 || sDist >= 28)) maskCardBright[gi] = 1;
        if (dMax >= 24 && (sat >= 10 || lum >= 145)) maskLocalColor[gi] = 1;
        if (dMax >= 44) maskLocalHigh[gi] = 1;
        if (sat >= 42 && tDist >= 28) maskChromaCard[gi] = 1;

        const dr = r - meanR, dg = g - meanG, db = b - meanB;
        const dist2 = dr * dr + dg * dg + db * db;
        if ((sat >= 26 && dist2 >= 2400) || (dist2 >= 16000 && sat >= 14)) {
          maskGlobalCard[gi] = 1;
        }
      }
    }
    collectFromMask(maskCardBright, false, 'card-bright');
    collectFromMask(maskCardNoEdge, false, 'card-noedge');
    collectFromMask(maskCardTight, false, 'card-tight');
    collectFromMask(maskCardTightHigh, false, 'card-tight-high');
    collectFromMask(morphClose4(maskLocalColor, dw, dh, yStart, yEnd), false, 'card-local');
    collectFromMask(morphClose4(maskLocalHigh, dw, dh, yStart, yEnd), false, 'card-high');
    collectFromMask(maskChromaCard, false, 'card-chroma');
    collectFromMask(morphOpen4(maskLocalColor, dw, dh, yStart, yEnd), false, 'card-open');
    collectFromMask(morphOpen4(maskLocalHigh, dw, dh, yStart, yEnd), false, 'card-high-open');
    collectFromMask(maskGlobalCard, false, 'card-global');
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
    collectFromMask(interior, true, `edge-${mult}`);
  }

  // Deduplicate near-identical candidates across generators (keep distinct overlapping hypotheses
  // like shadow-healed full sheet vs lit-only half, and preserve peak-white candidates even on
  // high-contrast checkerboard tile floors where many square tiles have higher coarse scores).
  candidates.sort((a, b) => b.score - a.score);
  const unique: CoarseCandidate[] = [];
  const sourceCounts = new Map<string, number>();
  const maxPerSource = refType === 'ID1_ACCESS_CARD' ? 28 : 18;
  const maxUnique = refType === 'ID1_ACCESS_CARD' ? 150 : 145;
  for (const cand of candidates) {
    const sourceCount = sourceCounts.get(cand.source) ?? 0;
    if (sourceCount >= maxPerSource) continue;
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
    if (!dup) {
      unique.push(cand);
      sourceCounts.set(cand.source, sourceCount + 1);
    }
    if (unique.length >= maxUnique) break;
  }

  // Stage 2 & 3: Full-res dual refinement + holistic physical verification & global best selection
  // Strict 2-pass architecture:
  // - Pass 1 evaluates ONLY natural hull/snapped/expanded quads across all candidates so crisp
  //   true sheets are never outscored by hallucinated bbox/extended glare or tile hypotheses.
  // - Pass 2 (half-shadow / mirror-spike A4 rescue) runs ONLY when Pass 1 found nothing, using
  //   strictly verified bbox & 1-edge neutral extensions.
  let best: VerifiedCandidate | null = null;

  const evalCandidateQuad = (
    cand: CoarseCandidate,
    q0: Quad,
    minCosTilt: number,
    weight: number,
    allowUnrefinedFallback = true,
    strictPass2 = false,
  ) => {
    const qRefined = refineQuadByGradient(
      rgba,
      width,
      height,
      q0,
      refType,
      deps.normalizeQuad,
      minCosTilt,
    );
    const qArea = quadAreaPx(qRefined);
    let verified: VerifiedCandidate | null = null;
    if (qArea >= Math.max(width * height * minFrac * 0.5, cand.pixelArea * 0.22)) {
      verified = verifyAndScoreQuad(
        rgba,
        width,
        height,
        qRefined,
        refType,
        zoomFactor,
        minFrac,
        maxFrac,
        deps,
        strictPass2,
      );
    }
    if (!verified && allowUnrefinedFallback) {
      const q0Area = quadAreaPx(q0);
      if (q0Area >= Math.max(width * height * minFrac * 0.5, cand.pixelArea * 0.22)) {
        const v0 = verifyAndScoreQuad(
          rgba,
          width,
          height,
          q0,
          refType,
          zoomFactor,
          minFrac,
          maxFrac,
          deps,
          strictPass2,
        );
        if (v0) verified = { quad: v0.quad, score: v0.score * 0.94 };
      }
    }
    if (verified) {
      const weighted = { quad: verified.quad, score: verified.score * weight };
      if (!best || weighted.score > best.score) {
        best = weighted;
      }
    }
  };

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

    if (cand.initQuad) {
      evalCandidateQuad(cand, cand.initQuad, 0.968, 1.0);
      if (refType === 'A4_PAPER') {
        evalCandidateQuad(cand, expandQuad(cand.initQuad, 1.16), 0.968, 1.0);
        evalCandidateQuad(cand, expandQuad(cand.initQuad, 1.32), 0.968, 0.98);
      }
    }
    if (refType === 'ID1_ACCESS_CARD') {
      evalCandidateQuad(
        cand,
        [
          [cand.x0, cand.y0],
          [cand.x1, cand.y0],
          [cand.x1, cand.y1],
          [cand.x0, cand.y1],
        ],
        0.945,
        1.0,
      );
    }
    const snapped = deps.snapQuadInRoi(rgba, width, height, roi);
    if (snapped) evalCandidateQuad(cand, snapped, 0.968, 1.0);
  }

  // Pass 2: Half-shadow / beveled-corner A4 rescue ONLY when Pass 1 found no valid reference
  if (!best && refType === 'A4_PAPER') {
    for (const cand of unique) {
      if (!cand.initQuad) continue;
      const bw = cand.x1 - cand.x0;
      const bh = cand.y1 - cand.y0;
      const aspect = Math.max(bw, bh) / Math.max(1, Math.min(bw, bh));
      const boxFill = cand.pixelArea / Math.max(1, bw * bh);
      if (aspect > 2.8 || boxFill < 0.42) continue;
      // Extend tilted hull quad along neutral/shadowed outward edges (handles rotated half-shadow A4)
      const initExtEdges = findNeutralOutwardEdges(rgba, width, height, cand.initQuad);
      for (const eIdx of initExtEdges) {
        evalCandidateQuad(cand, extendQuadOneEdge(cand.initQuad, eIdx, 0.30), 0.925, 0.94, false, true);
        evalCandidateQuad(cand, extendQuadOneEdge(cand.initQuad, eIdx, 0.58), 0.925, 0.92, false, true);
        evalCandidateQuad(cand, extendQuadOneEdge(cand.initQuad, eIdx, 0.88), 0.925, 0.90, false, true);
      }
      const bboxQuad: Quad = [
        [cand.x0, cand.y0],
        [cand.x1, cand.y0],
        [cand.x1, cand.y1],
        [cand.x0, cand.y1],
      ];
      // Require gradient-refined fit & 4 crisp real edges so non-rectangular glare/posters never pass
      evalCandidateQuad(cand, bboxQuad, 0.925, 0.96, false, true);
      const extEdges = findNeutralOutwardEdges(rgba, width, height, bboxQuad);
      for (const eIdx of extEdges) {
        evalCandidateQuad(cand, extendQuadOneEdge(bboxQuad, eIdx, 0.24), 0.925, 0.92, false, true);
        evalCandidateQuad(cand, extendQuadOneEdge(bboxQuad, eIdx, 0.48), 0.925, 0.90, false, true);
      }
    }
  }

  const finalBest = best as VerifiedCandidate | null;
  return finalBest ? finalBest.quad : null;
}
