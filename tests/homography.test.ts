import { describe, expect, it } from 'vitest';
import {
  CALIBRATION_SAMPLE_SCENES, calibrateFloorPhoto, projectHomographyPoint,
  snapQuadInRoi, solvePlanarHomography,
} from '../src/shared/engine';
import type { PhotoCalibrationInput, Point2D } from '../src/shared/types';

const samples = CALIBRATION_SAMPLE_SCENES.map(s => ({ ...s, refCornersPx: s.defaultRefCornersPx }));

describe('参照物平面标定', () => {
  it.each([
    [0, 84.9, 0.5, 139.1, 1.5], [1, 95, 0.5, 95.1, 0.5], [2, 85, 1.5, 140, 4],
  ])('照片 %i 的地面尺寸与扰动区间', (i, p, ep, s, es) => {
    const result = calibrateFloorPhoto(samples[i]);
    expect(result.status).toBe('CALIBRATED');
    expect(Math.abs(result.primarySpanCm! - p)).toBeLessThan(ep);
    expect(Math.abs(result.secondarySpanCm! - s)).toBeLessThan(es);
    expect(result.primaryUncertaintyCm).toBeGreaterThan(0);
    expect(result.primaryUncertaintyCm).toBeLessThanOrEqual(5.5);
    expect(result.conservativePrimaryCm).toBeCloseTo(result.primarySpanCm! - result.primaryUncertaintyCm!, 8);
    if (i === 0) {
      expect(result.primaryUncertaintyCm).toBeCloseTo(1.23557, 4);
      expect(result.estimatedVerticalHeightCm).toBeGreaterThan(0);
    }
  });

  it('过远、缺参照、自交、共线和不稳定外推均拒绝', () => {
    const far = calibrateFloorPhoto(samples[3]);
    expect(far.status).toBe('REJECTED_TOO_SMALL');
    expect(far.minRefEdgePx).toBeCloseTo(10.5, 1);
    expect(calibrateFloorPhoto(samples[4]).status).toBe('REJECTED_NO_REF');
    expect(calibrateFloorPhoto({ ...samples[0], refCornersPx: null }).status).toBe('REJECTED_NO_REF');
    expect(calibrateFloorPhoto({ ...samples[0], refCornersPx: [[0, 0], [80, 80], [80, 0], [0, 80]] }).status).toBe('REJECTED_DEGENERATE');
    expect(calibrateFloorPhoto({ ...samples[0], refCornersPx: [[0, 0], [80, 0], [160, 0], [0, 80]] }).status).toBe('REJECTED_DEGENERATE');
    const noisy = calibrateFloorPhoto({ ...samples[0], refCornersPx: [[450, 700], [490, 700], [490, 732], [450, 732]],
      verticalTopPx: null, secondarySegmentPx: null });
    expect(noisy.primaryUncertaintyCm).toBeGreaterThan(5.5);
    expect(noisy.status).toBe('REJECTED_TOO_SMALL');
  });

  it('高分辨率照片按比例缩放短边门槛；显式 26 mm 焦距仍由门框竖线判定 A4 方向', () => {
    const s = samples[3];
    const double = ([x, y]: Point2D): Point2D => [2 * x, 2 * y];
    const [a, b, c, d] = s.refCornersPx!;
    expect(calibrateFloorPhoto({ ...s, imageWidthPx: 1920, imageHeightPx: 2560,
      refCornersPx: [double(a), double(b), double(c), double(d)] }).status).toBe('REJECTED_TOO_SMALL');
    expect(calibrateFloorPhoto({ ...samples[0], focal35mmEquiv: 26 }).primarySpanCm).toBeCloseTo(84.93, 2);
  });

  it('归一化 DLT 在远离原点的坐标系仍能往返投影', () => {
    const q = samples[1].refCornersPx!;
    const src = q.map(([x, y]): Point2D => [x + 100000, y - 200000]);
    const dst: Point2D[] = [[0, 0], [21, 0], [21, 29.7], [0, 29.7]];
    const h = solvePlanarHomography(src, dst);
    src.forEach((p, i) => {
      const [x, y] = projectHomographyPoint(h, p);
      expect(x).toBeCloseTo(dst[i][0], 7);
      expect(y).toBeCloseTo(dst[i][1], 7);
    });
    expect(() => solvePlanarHomography(src, [dst[0], dst[0], dst[2], dst[3]])).toThrow();
  });

  it.each([[21, 29.7], [29.7, 21], [8.56, 5.4], [5.4, 8.56]])('已知内参单视图恢复横竖方向与门高：%s × %s', (width, depth) => {
    const f = 1280 * 26 / 36;
    const point = (x: number, z: number, h = 0): Point2D => [480 + f * x / z, 640 + f * (100 - h) / z];
    const input: PhotoCalibrationInput = {
      ...samples[0], refType: width < 10 ? 'ID1_ACCESS_CARD' : 'A4_PAPER', focal35mmEquiv: 26,
      refCornersPx: [point(0, 140 + depth), point(width, 140 + depth), point(width, 140), point(0, 140)],
      primarySegmentPx: [point(-30, 160), point(30, 160)], secondarySegmentPx: null, verticalTopPx: point(-30, 160, 205),
    };
    const result = calibrateFloorPhoto(input);
    expect(result.primarySpanCm).toBeCloseTo(60, 6);
    expect(result.estimatedVerticalHeightCm).toBeCloseTo(205, 6);
  });

  it('A4 纸靠门一侧摆放含观测微噪声时，6-DoF 刚性平面细化消除单向长外推偏置（80 cm 客梯门微噪透视投影验证）', () => {
    const result = calibrateFloorPhoto({
      sceneType: 'ELEVATOR_FLOOR',
      refType: 'A4_PAPER',
      imageWidthPx: 1500,
      imageHeightPx: 2000,
      refCornersPx: [
        [776.313, 1676.481],
        [1026.019, 1687.811],
        [1055.178, 1871.597],
        [774.410, 1855.291],
      ],
      primarySegmentPx: [[357, 1655], [1029.5, 1683]],
      secondarySegmentPx: [[333, 1700], [279, 1875]],
      focal35mmEquiv: 26,
    });
    expect(result.status).toBe('CALIBRATED');
    // 合成透视真值 80.0 cm；纯 8-DoF DLT 偏高至 82.6 cm，6-DoF 刚性细化后收敛至 80.0 ± 0.5 cm
    expect(Math.abs(result.primarySpanCm! - 80)).toBeLessThan(0.5);
    expect(result.conservativePrimaryCm!).toBeLessThan(80);
  });
});

describe('局部框选四角', () => {
  it.each([[250, 249, 248], [30, 86, 67]])('在灰色地面提取前景 %i,%i,%i', (r, g, b) => {
    const pixels = new Uint8ClampedArray(240 * 180 * 4);
    const quad: Point2D[] = [[61, 30], [191, 53], [178, 144], [38, 118]];
    for (let y = 0; y < 180; y++) for (let x = 0; x < 240; x++) {
      const inside = quad.every(([u, v], i) => {
        const [s, t] = quad[(i + 1) % 4];
        return (s - u) * (y - v) - (t - v) * (x - u) >= 0;
      });
      pixels.set(inside ? [r, g, b, 255] : [184, 180, 177, 255], 4 * (240 * y + x));
    }
    const detected = snapQuadInRoi(pixels, 240, 180, { x: 25, y: 10, w: 190, h: 160 });
    expect(detected).not.toBeNull();
    quad.forEach(([x, y], i) => expect(Math.hypot(detected![i][0] - x, detected![i][1] - y)).toBeLessThan(2.5));
    expect(snapQuadInRoi(pixels, 240, 180, { x: -10, y: -10, w: 25, h: 25 })).toBeNull();
  });
});
