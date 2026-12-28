import { describe, expect, it } from 'vitest';
import {
  autoDetectPassageSpan, autoDetectReferenceQuad, CALIBRATION_SAMPLE_SCENES, calibrateFloorPhoto,
  findCalibrationSample, findCalibrationSampleForScene, projectHomographyPoint, snapQuadInRoi, solvePlanarHomography,
} from '../src/shared/engine';
import { distortPoint, undistortPoint } from '../src/shared/engine/homography';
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
      expect(result.primaryUncertaintyCm).toBeGreaterThan(1.0);
      expect(result.primaryUncertaintyCm).toBeLessThan(2.5);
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

  it('Brown-Conrady 径向映射往返稳定，零系数保持像素坐标不变', () => {
    const point: Point2D = [1110, 180];
    for (const [k1, k2] of [[-0.1, 0], [-0.075, 0.012], [0.04, -0.003]]) {
      const roundTrip = undistortPoint(distortPoint(point, 1280, 960, 920, k1, k2), 1280, 960, 920, k1, k2);
      expect(Math.hypot(roundTrip[0] - point[0], roundTrip[1] - point[1])).toBeLessThan(1e-6);
    }
    expect(undistortPoint(point, 1280, 960, 920, 0)).toEqual(point);
  });

  it('方向可由用户锁定；自动方向与锁定结果均给出质量标记', () => {
    const input = { ...samples[0], refCornersPx: samples[0].defaultRefCornersPx, distortionK1: 0 };
    const landscape = calibrateFloorPhoto({ ...input, orientationOverride: 'LANDSCAPE' });
    const portrait = calibrateFloorPhoto({ ...input, orientationOverride: 'PORTRAIT' });
    const automatic = calibrateFloorPhoto({ ...input, orientationOverride: 'AUTO' });
    expect(landscape.detectedOrientation).toBe('LANDSCAPE');
    expect(portrait.detectedOrientation).toBe('PORTRAIT');
    expect(automatic.detectedOrientation).toBeDefined();
    expect(automatic.qualityTier).toMatch(/HIGH|WIDE_UNCERTAINTY|REVIEW/);
    expect(landscape.primarySpanCm).not.toBeCloseTo(portrait.primarySpanCm!, 1);
  });

  it('45° 近退化姿态与穿过消失线的副测量均不会抛出或丢失主测量', () => {
    const w = 960, h = 1280, f = 1280 * 26 / 36, pitch = Math.PI / 4;
    const project = (x: number, z: number): Point2D => {
      const yc = 120 * Math.cos(pitch) - z * Math.sin(pitch);
      const zc = 120 * Math.sin(pitch) + z * Math.cos(pitch);
      return [w / 2 + f * x / zc, h / 2 + f * yc / zc];
    };
    const q: PhotoCalibrationInput['refCornersPx'] = [
      project(-10.5, 170), project(10.5, 170), project(10.5, 140.3), project(-10.5, 140.3),
    ];
    const stable = calibrateFloorPhoto({
      ...samples[0], imageWidthPx: w, imageHeightPx: h, refCornersPx: q,
      primarySegmentPx: [project(-40, 190), project(40, 190)], secondarySegmentPx: null,
      verticalTopPx: null, focal35mmEquiv: 26, distortionK1: 0, orientationOverride: 'PORTRAIT',
    });
    expect(stable.status).toBe('CALIBRATED');
    expect(Number.isFinite(stable.primarySpanCm)).toBe(true);

    const dst: Point2D[] = [[0, 0], [21, 0], [21, 29.7], [0, 29.7]];
    const imageToFloor = solvePlanarHomography(q!, dst);
    const horizonY = -(imageToFloor[2][0] * (w / 2) + imageToFloor[2][2]) / imageToFloor[2][1];
    const isolated = calibrateFloorPhoto({
      ...samples[0], imageWidthPx: w, imageHeightPx: h, refCornersPx: q,
      primarySegmentPx: [project(-40, 190), project(40, 190)],
      secondarySegmentPx: [[w / 2, horizonY - 10], [w / 2, horizonY + 10]],
      verticalTopPx: null, focal35mmEquiv: 26, distortionK1: 0, orientationOverride: 'PORTRAIT',
    });
    expect(isolated.primarySpanCm).toBeGreaterThan(0);
    expect(isolated.secondarySpanCm).toBeNull();
    expect(isolated.secondaryUncertaintyCm).toBeNull();

    const malformedSecondary = calibrateFloorPhoto({
      ...samples[0], imageWidthPx: w, imageHeightPx: h, refCornersPx: q,
      primarySegmentPx: [project(-40, 190), project(40, 190)],
      secondarySegmentPx: [[Number.NaN, horizonY], [w / 2, horizonY + 10]] as unknown as [Point2D, Point2D],
      verticalTopPx: null, focal35mmEquiv: 26, distortionK1: 0, orientationOverride: 'PORTRAIT',
    });
    expect(malformedSecondary.status).toBe('CALIBRATED');
    expect(malformedSecondary.primarySpanCm).toBeGreaterThan(0);
    expect(malformedSecondary.secondarySpanCm).toBeNull();
    expect(malformedSecondary.secondaryUncertaintyCm).toBeNull();
  });

  it('明显不符合刚性矩形的参照角点拒绝标定', () => {
    const q = samples[0].refCornersPx!.map((p, i) => i === 2 ? [p[0] + 15, p[1] - 15] as Point2D : p) as unknown as NonNullable<PhotoCalibrationInput['refCornersPx']>;
    expect(calibrateFloorPhoto({ ...samples[0], refCornersPx: q, distortionK1: 0 }).status).toBe('REJECTED_DEGENERATE');
  });

  it('焦距扰动不会把主测量误差截回标称值的 6%', () => {
    const result = calibrateFloorPhoto({
      ...samples[0],
      refCornersPx: [
        [418.9817, 768.6867], [574.1273, 780.6529], [575.4057, 899.0038], [407.2145, 893.7482],
      ],
      primarySegmentPx: [[395.6526, 315.2422], [575.1160, 315.2422]],
      secondarySegmentPx: null,
      verticalTopPx: null,
      focal35mmEquiv: 26,
      zoomFactor: 1,
      distortionK1: 0,
    });
    expect(result.status).toBe('CALIBRATED');
    expect(result.primaryUncertaintyCm).toBeGreaterThan(result.primarySpanCm! * 0.06);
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

describe('全图自动识别、0.6× 广角与无参照粗估', () => {
  it('覆盖全部 (场景 × 标定物) 匹配示例，选择的标定物与样图一致', () => {
    for (const sceneType of ['ELEVATOR_FLOOR', 'CORRIDOR_CORNER'] as const) {
      for (const refType of ['A4_PAPER', 'ID1_ACCESS_CARD', 'NONE'] as const) {
        const s = findCalibrationSample(sceneType, refType);
        expect(s.sceneType).toBe(sceneType);
        expect(s.refType).toBe(refType);
        if (refType === 'NONE') {
          expect(s.defaultRefCornersPx).toBeNull();
        } else {
          expect(s.defaultRefCornersPx).toHaveLength(4);
        }
      }
    }
  });

  it('按具体入户场景与楼梯转弯形式返回对应专属样图，且所有带参照物样图均可通过标定', () => {
    const cases = [
      ['DOORWAY', undefined, 'calib-doorway-'],
      ['ELEVATOR', undefined, 'calib-elevator-'],
      ['L_CORRIDOR', undefined, 'calib-corridor-'],
      ['T_JUNCTION', undefined, 'calib-tjunction-'],
      ['STAIR', 'STRAIGHT', 'calib-stair-straight-'],
      ['STAIR', 'QUARTER_90', 'calib-stair-90-'],
      ['STAIR', 'HALF_180', 'calib-stair-180-'],
    ] as const;

    for (const [sceneId, turnType, prefix] of cases) {
      for (const refType of ['A4_PAPER', 'ID1_ACCESS_CARD', 'NONE'] as const) {
        const sample = findCalibrationSampleForScene(sceneId, refType, turnType);
        expect(sample.assetUrl).toContain(prefix);
        expect(sample.refType).toBe(refType);
        if (refType === 'A4_PAPER') {
          expect(sample.defaultRefCornersPx).toHaveLength(4);
          const cal = calibrateFloorPhoto({
            sceneType: sample.sceneType,
            refType,
            imageWidthPx: sample.imageWidthPx,
            imageHeightPx: sample.imageHeightPx,
            refCornersPx: sample.defaultRefCornersPx,
            primarySegmentPx: sample.primarySegmentPx,
            zoomFactor: 1.0,
          });
          expect(cal.status).toBe('CALIBRATED');
          expect(cal.primarySpanCm).toBeGreaterThan(60);
        }
      }
    }
  });

  it('0.6× 超广角手机镜头支持更大视野并在真值透视下精确收敛', () => {
    const zoom = 0.6;
    const f = 1280 * (26 * zoom) / 36;
    const point = (x: number, z: number, h = 0): Point2D => [480 + f * x / z, 640 + f * (110 - h) / z];
    const result = calibrateFloorPhoto({
      sceneType: 'ELEVATOR_FLOOR',
      refType: 'A4_PAPER',
      imageWidthPx: 960,
      imageHeightPx: 1280,
      refCornersPx: [point(-10.5, 139.7), point(10.5, 139.7), point(10.5, 110), point(-10.5, 110)],
      primarySegmentPx: [point(-42.5, 180), point(42.5, 180)],
      secondarySegmentPx: [point(0, 180), point(0, 320)],
      verticalTopPx: point(-42.5, 180, 205),
      zoomFactor: zoom,
    });
    expect(result.status).toBe('CALIBRATED');
    expect(result.isWideAngle).toBe(true);
    expect(result.effectiveZoom).toBeCloseTo(0.6, 2);
    expect(result.primarySpanCm).toBeCloseTo(85, 1);
    expect(result.secondarySpanCm).toBeCloseTo(140, 1);
    expect(result.estimatedVerticalHeightCm).toBeCloseTo(205, 1);
  });

  it('无参照物开启粗估模式返回 ESTIMATED_NO_REF（非拦截）且响应 0.6× 与 1.0× 视场差异', () => {
    const s = findCalibrationSample('CORRIDOR_CORNER', 'NONE');
    const est1x = calibrateFloorPhoto({
      ...s,
      refCornersPx: null,
      zoomFactor: 1.0,
      allowCoarseNoRef: true,
    });
    const est06x = calibrateFloorPhoto({
      ...s,
      refCornersPx: null,
      zoomFactor: 0.6,
      allowCoarseNoRef: true,
    });
    expect(est1x.status).toBe('ESTIMATED_NO_REF');
    expect(est06x.status).toBe('ESTIMATED_NO_REF');
    expect(est1x.primarySpanCm!).toBeGreaterThan(50);
    expect(est06x.primarySpanCm!).toBeGreaterThan(est1x.primarySpanCm!);
    expect(est06x.primaryUncertaintyCm!).toBeGreaterThan(15);
  });

  it('自动全图识别在纯灰地面上检出白色 A4 与绿色门禁卡，空白地面返回 null', () => {
    const w = 320, h = 420;
    const makeCanvas = (quad: Point2D[] | null, fg: [number, number, number]) => {
      const pixels = new Uint8ClampedArray(w * h * 4);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const isInside = quad ? quad.every(([u, v], i) => {
            const [s, t] = quad[(i + 1) % 4];
            return (s - u) * (y - v) - (t - v) * (x - u) >= 0;
          }) : false;
          pixels.set(isInside ? [...fg, 255] : [175, 172, 168, 255], 4 * (w * y + x));
        }
      }
      return pixels;
    };

    const a4Quad: Point2D[] = [[120, 270], [200, 270], [205, 330], [115, 330]];
    const cardQuad: Point2D[] = [[135, 320], [185, 320], [187, 352], [133, 352]];

    const detA4 = autoDetectReferenceQuad(makeCanvas(a4Quad, [252, 251, 249]), w, h, 'A4_PAPER');
    expect(detA4).not.toBeNull();
    a4Quad.forEach(([x, y], i) => expect(Math.hypot(detA4![i][0] - x, detA4![i][1] - y)).toBeLessThan(6));

    const detCard = autoDetectReferenceQuad(makeCanvas(cardQuad, [32, 92, 70]), w, h, 'ID1_ACCESS_CARD');
    expect(detCard).not.toBeNull();
    cardQuad.forEach(([x, y], i) => expect(Math.hypot(detCard![i][0] - x, detCard![i][1] - y)).toBeLessThan(6));

    const empty = makeCanvas(null, [252, 251, 249]);
    expect(autoDetectReferenceQuad(empty, w, h, 'A4_PAPER')).toBeNull();
    expect(autoDetectReferenceQuad(empty, w, h, 'ID1_ACCESS_CARD')).toBeNull();
  });

  it('逆光偏暗木地板、暖黄室内光与远距小占比 A4 纸可稳健检出，同时拒绝柔和反光斑', () => {
    const w = 480, h = 640;
    // 1. Backlit dim warm-wood doorway photo: paper lum ~172 (well below old 202 floor!), area ~0.25%
    const wood = new Uint8ClampedArray(w * h * 4);
    const smallA4: Point2D[] = [[218, 395], [272, 392], [278, 422], [216, 426]];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const inside = smallA4.every(([u, v], i) => {
          const [s, t] = smallA4[(i + 1) % 4];
          return (s - u) * (y - v) - (t - v) * (x - u) >= 0;
        });
        // Warm indoor lighting: paper slightly warm off-white (182, 174, 152), wood floor (136, 108, 78)
        wood.set(inside ? [182, 174, 152, 255] : [136, 108, 78, 255], 4 * (w * y + x));
      }
    }
    const detBacklit = autoDetectReferenceQuad(wood, w, h, 'A4_PAPER');
    expect(detBacklit).not.toBeNull();
    smallA4.forEach(([x, y], i) => expect(Math.hypot(detBacklit![i][0] - x, detBacklit![i][1] - y)).toBeLessThan(6));

    // 2. Soft ceiling-light glare blob on empty grey floor (smooth Gaussian gradient, no sharp edges) -> must reject
    const glare = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const r2 = ((x - 240) ** 2 + (y - 440) ** 2) / (42 * 42);
        const boost = Math.round(45 * Math.exp(-r2));
        glare.set([168 + boost, 166 + boost, 162 + boost, 255], 4 * (w * y + x));
      }
    }
    expect(autoDetectReferenceQuad(glare, w, h, 'A4_PAPER')).toBeNull();
  });

  it('窄幅竖屏手机实拍（795×1280）A4 纸靠门框一侧摆放时，整扇门洞跨越测宽保持尺度不变且稳定通过', () => {
    const k = 1280 / 902;
    const w = Math.round(560 * k), h = 1280;
    const s = (x: number, y: number): Point2D => [x * k, y * k];
    const res = calibrateFloorPhoto({
      sceneType: 'ELEVATOR_FLOOR',
      refType: 'A4_PAPER',
      imageWidthPx: w,
      imageHeightPx: h,
      refCornersPx: [s(289, 743), s(390, 743), s(401, 787), s(288, 783)],
      primarySegmentPx: [s(124, 765), s(402, 765)],
      secondarySegmentPx: null,
      zoomFactor: 1.0,
    });
    expect(res.status).toBe('CALIBRATED');
    expect(res.primarySpanCm!).toBeGreaterThan(84);
    expect(res.primarySpanCm!).toBeLessThan(94);
    expect(res.primaryUncertaintyCm!).toBeLessThan(5.5);
  });

  it('斜拍 A4 纸紧邻浅灰门槛时（粗分割发生粘连），强对比通道与像素面积约束仍精准检出 A4 四角', () => {
    const w = 480, h = 640;
    const pixels = new Uint8ClampedArray(w * h * 4);
    const a4: Point2D[] = [[230, 505], [292, 495], [310, 530], [242, 542]];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const insideA4 = a4.every(([u, v], i) => {
          const [s, t] = a4[(i + 1) % 4];
          return (s - u) * (y - v) - (t - v) * (x - u) >= 0;
        });
        // Surrounding dark doorway + adjacent light grey sill strip immediately left of A4 (x=150..240, y=500..545)
        const inSill = x >= 150 && x <= 245 && y >= 500 && y <= 545;
        const rgb: [number, number, number] = insideA4
          ? [212, 214, 216]
          : inSill
            ? [144, 134, 124]
            : [96, 90, 84];
        pixels.set([...rgb, 255], 4 * (w * y + x));
      }
    }
    const det = autoDetectReferenceQuad(pixels, w, h, 'A4_PAPER');
    expect(det).not.toBeNull();
    a4.forEach(([x, y], i) => expect(Math.hypot(det![i][0] - x, det![i][1] - y)).toBeLessThan(5));
  });

  it('深度压力套件：半阴影遮挡、浅米地砖、零亮度差暖木地板、45° 旋转噪点与海报/方砖干扰项全通过', () => {
    const w = 480, h = 640;
    const inPoly = (x: number, y: number, poly: readonly Point2D[]) =>
      poly.every(([u, v], i) => {
        const [s, t] = poly[(i + 1) % poly.length]!;
        return (s - u) * (y - v) - (t - v) * (x - u) >= 0;
      });
    const centerOf = (q: readonly Point2D[]) => [
      (q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4,
      (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4,
    ] as const;

    // Case 1: Half-shadowed A4 sheet (diagonal doorframe shadow cuts across paper: lit 228 vs shadow 148)
    {
      const px = new Uint8ClampedArray(w * h * 4);
      const a4: Point2D[] = [[185, 420], [295, 418], [305, 492], [175, 496]];
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const inShadow = x + y * 0.45 > 455;
          const inside = inPoly(x, y, a4);
          const rgb: [number, number, number] = inside
            ? (inShadow ? [150, 151, 154] : [228, 229, 230])
            : (inShadow ? [82, 76, 70] : [132, 122, 110]);
          px.set([...rgb, 255], 4 * (w * y + x));
        }
      }
      const det = autoDetectReferenceQuad(px, w, h, 'A4_PAPER');
      expect(det).not.toBeNull();
      const [cx, cy] = centerOf(det!);
      expect(Math.hypot(cx - 240, cy - 456)).toBeLessThan(12);
    }

    // Case 2: White A4 on bright beige marble tile (low lum contrast +20, clear neutrality contrast)
    {
      const px = new Uint8ClampedArray(w * h * 4);
      const a4: Point2D[] = [[190, 440], [292, 438], [300, 508], [182, 512]];
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const inside = inPoly(x, y, a4);
          const rgb: [number, number, number] = inside ? [236, 236, 235] : [214, 198, 174];
          px.set([...rgb, 255], 4 * (w * y + x));
        }
      }
      const det = autoDetectReferenceQuad(px, w, h, 'A4_PAPER');
      expect(det).not.toBeNull();
      const [cx, cy] = centerOf(det!);
      expect(Math.hypot(cx - 241, cy - 475)).toBeLessThan(8);
    }

    // Case 3: Zero luminance difference — cool shadowed white A4 (lum=151, sat=4) on sunlit warm oak (lum=151, sat=74)
    {
      const px = new Uint8ClampedArray(w * h * 4);
      const a4: Point2D[] = [[186, 430], [294, 428], [302, 498], [178, 502]];
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const inside = inPoly(x, y, a4);
          const rgb: [number, number, number] = inside ? [150, 151, 154] : [178, 146, 104];
          px.set([...rgb, 255], 4 * (w * y + x));
        }
      }
      const det = autoDetectReferenceQuad(px, w, h, 'A4_PAPER');
      expect(det).not.toBeNull();
      const [cx, cy] = centerOf(det!);
      expect(Math.hypot(cx - 240, cy - 465)).toBeLessThan(8);
    }

    // Case 4: 45° rotated A4 on noisy terrazzo floor
    {
      const px = new Uint8ClampedArray(w * h * 4);
      const a4: Point2D[] = [[240, 392], [312, 444], [262, 512], [190, 460]];
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const inside = inPoly(x, y, a4);
          const grain = (((x * 73 + y * 137) ^ (x * 19)) & 15) - 7;
          const rgb: [number, number, number] = inside
            ? [235 + (grain >> 2), 236 + (grain >> 2), 235 + (grain >> 2)]
            : [148 + grain, 142 + grain, 134 + grain];
          px.set([...rgb, 255], 4 * (w * y + x));
        }
      }
      const det = autoDetectReferenceQuad(px, w, h, 'A4_PAPER');
      expect(det).not.toBeNull();
      const [cx, cy] = centerOf(det!);
      expect(Math.hypot(cx - 251, cy - 452)).toBeLessThan(8);
    }

    // Case 5: Distractor torture — bright striped poster on left wall + real A4 on floor -> must pick real A4
    {
      const px = new Uint8ClampedArray(w * h * 4);
      const poster: Point2D[] = [[24, 240], [134, 240], [134, 410], [24, 410]];
      const a4: Point2D[] = [[220, 480], [316, 476], [326, 540], [212, 545]];
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          let rgb: [number, number, number] = [125, 118, 110];
          if (inPoly(x, y, poster)) {
            // High-texture printed poster with alternating dark text/red graphic bands
            const stripe = ((y >> 3) % 2 === 0) && ((x >> 3) % 3 !== 0);
            rgb = stripe ? [242, 240, 236] : [185, 48, 42];
          } else if (inPoly(x, y, a4)) {
            rgb = [234, 236, 238];
          }
          px.set([...rgb, 255], 4 * (w * y + x));
        }
      }
      const det = autoDetectReferenceQuad(px, w, h, 'A4_PAPER');
      expect(det).not.toBeNull();
      const [cx, cy] = centerOf(det!);
      expect(Math.hypot(cx - 268, cy - 510)).toBeLessThan(10);
    }

    // Case 6: Soft blurred sunlight trapezoid on empty floor -> must reject (null)
    {
      const px = new Uint8ClampedArray(w * h * 4);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const dx = Math.max(0, Math.abs(x - 240) - 42);
          const dy = Math.max(0, Math.abs(y - 460) - 28);
          const blur = Math.exp(-(dx * dx + dy * dy) / (22 * 22));
          const boost = Math.round(55 * blur);
          px.set([138 + boost, 134 + boost, 128 + boost, 255], 4 * (w * y + x));
        }
      }
      expect(autoDetectReferenceQuad(px, w, h, 'A4_PAPER')).toBeNull();
    }

    // Case 7: Bright-floor half-shadowed A4 (shadowed paper 165 < lit floor 182, so global threshold fails)
    {
      const px = new Uint8ClampedArray(w * h * 4);
      const a4: Point2D[] = [[185, 420], [295, 418], [305, 492], [175, 496]];
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const inShadow = x + y * 0.45 > 455;
          const inside = inPoly(x, y, a4);
          const rgb: [number, number, number] = inside
            ? (inShadow ? [165, 166, 169] : [245, 246, 247])
            : (inShadow ? [102, 96, 88] : [182, 172, 158]);
          px.set([...rgb, 255], 4 * (w * y + x));
        }
      }
      const det = autoDetectReferenceQuad(px, w, h, 'A4_PAPER');
      expect(det).not.toBeNull();
      const [cx, cy] = centerOf(det!);
      expect(Math.hypot(cx - 240, cy - 456)).toBeLessThan(12);
    }
  });

  it('同门洞远近双机位自动对齐内门框与 1.0× 焦距防翻转：两距离测算误差 ≤ 3.5 cm 且空走廊返回 null', () => {
    const w = 480, h = 640;
    const f = (26 / 36) * Math.max(w, h);
    const cx = w / 2, cy = h / 2;

    // 3D projective doorway: 84 cm clear opening (X in [-42, +42]), 12 cm dark outer casing,
    // closed light-beige double doors with 1px center seam, landscape A4 paper (29.7 x 21 cm) on floor
    const renderDoorwayShot = (distCm: number, a4ShiftXCm: number) => {
      const pitch = 24 * (Math.PI / 180);
      const camH = 128;
      const cp = Math.cos(pitch), sp = Math.sin(pitch);
      const proj = (X: number, Y: number, Z: number): Point2D => {
        const dy = camH - Y;
        const yc = dy * cp - Z * sp;
        const zc = dy * sp + Z * cp;
        return [cx + (f * X) / zc, cy + (f * yc) / zc];
      };

      const a4Corners: [Point2D, Point2D, Point2D, Point2D] = [
        proj(a4ShiftXCm - 14.85, 0, distCm - 2),
        proj(a4ShiftXCm + 14.85, 0, distCm - 2),
        proj(a4ShiftXCm + 14.85, 0, distCm - 23),
        proj(a4ShiftXCm - 14.85, 0, distCm - 23),
      ];
      const doorTL = proj(-42, 200, distCm), doorTR = proj(42, 200, distCm);
      const doorBL = proj(-42, 0, distCm), doorBR = proj(42, 0, distCm);
      const outerTL = proj(-54, 200, distCm), outerTR = proj(54, 200, distCm);
      const outerBL = proj(-54, 0, distCm), outerBR = proj(54, 0, distCm);
      const seamTop = proj(0, 200, distCm), seamBot = proj(0, 0, distCm);

      const inQuad = (x: number, y: number, poly: readonly Point2D[]) =>
        poly.every(([u, v], i) => {
          const [s, t] = poly[(i + 1) % poly.length]!;
          return (s - u) * (y - v) - (t - v) * (x - u) >= 0;
        });

      const px = new Uint8ClampedArray(w * h * 4);
      const floorY = (doorBL[1] + doorBR[1]) / 2;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          let rgb: [number, number, number] = y >= floorY ? [146, 140, 132] : [206, 203, 198];
          if (y < floorY) {
            if (inQuad(x, y, [outerTL, outerTR, outerBR, outerBL])) rgb = [34, 34, 38];
            if (inQuad(x, y, [doorTL, doorTR, doorBR, doorBL])) {
              rgb = [212, 206, 192];
              const seamX = seamTop[0] + ((y - seamTop[1]) / (seamBot[1] - seamTop[1])) * (seamBot[0] - seamTop[0]);
              if (Math.abs(x - seamX) <= 0.8) rgb = [80, 76, 70];
            }
          }
          if (inQuad(x, y, a4Corners)) rgb = [242, 243, 244];
          px.set([...rgb, 255], 4 * (w * y + x));
        }
      }
      return { px, a4Corners };
    };

    const far = renderDoorwayShot(175, 0);
    const close = renderDoorwayShot(135, 16);

    const qFar = autoDetectReferenceQuad(far.px, w, h, 'A4_PAPER', 1.0);
    const qClose = autoDetectReferenceQuad(close.px, w, h, 'A4_PAPER', 1.0);
    expect(qFar).not.toBeNull();
    expect(qClose).not.toBeNull();

    const spanFar = autoDetectPassageSpan(far.px, w, h, qFar!, 'A4_PAPER', 1.0);
    const spanClose = autoDetectPassageSpan(close.px, w, h, qClose!, 'A4_PAPER', 1.0);
    expect(spanFar).not.toBeNull();
    expect(spanClose).not.toBeNull();
    // Both far centered shot and close off-center shot must recover the true 84 cm inner clear opening
    expect(Math.abs(spanFar!.spanCm - 84)).toBeLessThan(4.5);
    expect(Math.abs(spanClose!.spanCm - 84)).toBeLessThan(4.5);
    expect(Math.abs(spanFar!.spanCm - spanClose!.spanCm)).toBeLessThan(3.5);

    // Open blank floor without vertical doorway jambs -> must cleanly return null (falls back to manual align)
    const blank = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < blank.length; i += 4) {
      blank[i] = 150; blank[i + 1] = 146; blank[i + 2] = 140; blank[i + 3] = 255;
    }
    expect(autoDetectPassageSpan(blank, w, h, qFar!, 'A4_PAPER', 1.0)).toBeNull();
  });

  it('复杂实拍回归：印字A4/贴黑地垫竖放A4/黑白格瓷砖/带芯片蓝卡/半开门扇/玻璃细边框/歪拍门洞', () => {
    const w = 480, h = 640;
    const f = (26 / 36) * Math.max(w, h);
    const cx = w / 2, cy = h / 2;

    const inPoly = (x: number, y: number, poly: readonly Point2D[]) => {
      let inside = false;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const [xi, yi] = poly[i]!;
        const [xj, yj] = poly[j]!;
        if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
      }
      return inside;
    };

    const centerOf = (q: readonly Point2D[]): Point2D => [
      (q[0]![0] + q[1]![0] + q[2]![0] + q[3]![0]) / 4,
      (q[0]![1] + q[1]![1] + q[2]![1] + q[3]![1]) / 4,
    ];

    const makeProjector = (camH: number, pitchDeg: number, yawDeg = 0, rollDeg = 0) => {
      const cp = Math.cos(pitchDeg * Math.PI / 180), sp = Math.sin(pitchDeg * Math.PI / 180);
      const cyw = Math.cos(yawDeg * Math.PI / 180), syw = Math.sin(yawDeg * Math.PI / 180);
      const cr = Math.cos(rollDeg * Math.PI / 180), sr = Math.sin(rollDeg * Math.PI / 180);
      return (X: number, Y: number, Z: number): Point2D => {
        const x1 = X * cyw - Z * syw;
        const z1 = X * syw + Z * cyw;
        const dy = camH - Y;
        const y2 = dy * cp - z1 * sp;
        const z2 = dy * sp + z1 * cp;
        const xr = x1 * cr - y2 * sr;
        const yr = x1 * sr + y2 * cr;
        return [cx + (f * xr) / z2, cy + (f * yr) / z2];
      };
    };

    // 1. Printed A4 invoice (black text lines + table grid inside white paper margin)
    {
      const proj = makeProjector(128, 25);
      const a4: [Point2D, Point2D, Point2D, Point2D] = [
        proj(-14.85, 0, 152), proj(14.85, 0, 152), proj(14.85, 0, 131), proj(-14.85, 0, 131),
      ];
      const px = new Uint8ClampedArray(w * h * 4);
      const [acx, acy] = centerOf(a4);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          let rgb: [number, number, number] = [148, 126, 100];
          if (inPoly(x, y, a4)) {
            const inner = Math.abs(x - acx) < 28 && Math.abs(y - acy) < 12;
            const isText = inner && ((y % 4 === 0 && (x % 9 < 6)) || x === Math.round(acx));
            rgb = isText ? [58, 56, 54] : [238, 237, 234];
          }
          px.set([...rgb, 255], 4 * (w * y + x));
        }
      }
      const det = autoDetectReferenceQuad(px, w, h, 'A4_PAPER', 1.0);
      expect(det).not.toBeNull();
      const [dcx, dcy] = centerOf(det!);
      expect(Math.hypot(dcx - acx, dcy - acy)).toBeLessThan(3);
    }

    // 2. Portrait A4 closely bordering a black doormat on gray sill (must not jump onto doormat)
    {
      const proj = makeProjector(128, 25);
      const a4: [Point2D, Point2D, Point2D, Point2D] = [
        proj(-10.5, 0, 165), proj(10.5, 0, 165), proj(10.5, 0, 135.3), proj(-10.5, 0, 135.3),
      ];
      const mat: [Point2D, Point2D, Point2D, Point2D] = [
        proj(-36, 0, 132), proj(36, 0, 132), proj(36, 0, 96), proj(-36, 0, 96),
      ];
      const px = new Uint8ClampedArray(w * h * 4);
      const [acx, acy] = centerOf(a4);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          let rgb: [number, number, number] = [176, 174, 170];
          if (inPoly(x, y, mat)) rgb = [38, 38, 40];
          if (inPoly(x, y, a4)) rgb = [242, 243, 244];
          px.set([...rgb, 255], 4 * (w * y + x));
        }
      }
      const det = autoDetectReferenceQuad(px, w, h, 'A4_PAPER', 1.0);
      expect(det).not.toBeNull();
      const [dcx, dcy] = centerOf(det!);
      expect(Math.hypot(dcx - acx, dcy - acy)).toBeLessThan(2.5);
    }

    // 3. Checkerboard black-and-white tiles with A4 spanning across a tile boundary (must not grab square white tile)
    {
      const proj = makeProjector(128, 26);
      const a4: [Point2D, Point2D, Point2D, Point2D] = [
        proj(-14.85, 0, 152), proj(14.85, 0, 152), proj(14.85, 0, 131), proj(-14.85, 0, 131),
      ];
      const [acx, acy] = centerOf(a4);
      const px = new Uint8ClampedArray(w * h * 4);
      // Pre-compute inverse ground ray for 35 cm checkerboard tiles
      const cp = Math.cos(26 * Math.PI / 180), sp = Math.sin(26 * Math.PI / 180);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const rx = (x - cx) / f;
          const ry = (y - cy) / f;
          const wy = -(ry * cp + sp);
          let rgb: [number, number, number] = [208, 206, 200];
          if (wy < -0.02) {
            const t = -128 / wy;
            const gx = rx * t;
            const gz = (-ry * sp + cp) * t;
            const dark = ((Math.floor(gx / 35) + Math.floor(gz / 35)) & 1) === 0;
            rgb = dark ? [56, 58, 62] : [206, 206, 204];
          }
          if (inPoly(x, y, a4)) rgb = [242, 243, 244];
          px.set([...rgb, 255], 4 * (w * y + x));
        }
      }
      const det = autoDetectReferenceQuad(px, w, h, 'A4_PAPER', 1.0);
      expect(det).not.toBeNull();
      const [dcx, dcy] = centerOf(det!);
      expect(Math.hypot(dcx - acx, dcy - acy)).toBeLessThan(3);
    }

    // 4. Small blue ID-1 access card with a bright gold IC chip hole on light tile
    {
      const proj = makeProjector(120, 28);
      const card: [Point2D, Point2D, Point2D, Point2D] = [
        proj(-4.28, 0, 118), proj(4.28, 0, 118), proj(4.28, 0, 112.6), proj(-4.28, 0, 112.6),
      ];
      const chip: [Point2D, Point2D, Point2D, Point2D] = [
        proj(-2.6, 0, 116.2), proj(-1.0, 0, 116.2), proj(-1.0, 0, 114.6), proj(-2.6, 0, 114.6),
      ];
      const [ccx, ccy] = centerOf(card);
      const px = new Uint8ClampedArray(w * h * 4);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          let rgb: [number, number, number] = [212, 210, 206];
          if (inPoly(x, y, card)) rgb = inPoly(x, y, chip) ? [222, 192, 92] : [36, 98, 178];
          px.set([...rgb, 255], 4 * (w * y + x));
        }
      }
      const det = autoDetectReferenceQuad(px, w, h, 'ID1_ACCESS_CARD', 1.0);
      expect(det).not.toBeNull();
      const [dcx, dcy] = centerOf(det!);
      expect(Math.hypot(dcx - ccx, dcy - ccy)).toBeLessThan(2);
    }

    // 5. Tilted doorway (yaw 12 deg, roll 4 deg) with narrow 4 cm glass-door mullions (GT = 92 cm)
    {
      const proj = makeProjector(128, 24, 12, 4);
      const dist = 175;
      const a4: [Point2D, Point2D, Point2D, Point2D] = [
        proj(-14.85, 0, dist - 8), proj(14.85, 0, dist - 8), proj(14.85, 0, dist - 29), proj(-14.85, 0, dist - 29),
      ];
      const lFrame: Point2D[] = [proj(-50, 205, dist), proj(-46, 205, dist), proj(-46, 0, dist), proj(-50, 0, dist)];
      const rFrame: Point2D[] = [proj(46, 205, dist), proj(50, 205, dist), proj(50, 0, dist), proj(46, 0, dist)];
      const glass: Point2D[] = [proj(-46, 205, dist), proj(46, 205, dist), proj(46, 0, dist), proj(-46, 0, dist)];
      const floorPoly: Point2D[] = [proj(-180, 0, dist), proj(180, 0, dist), proj(180, 0, 40), proj(-180, 0, 40)];

      const px = new Uint8ClampedArray(w * h * 4);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          let rgb: [number, number, number] = [208, 210, 214];
          if (inPoly(x, y, glass)) rgb = [188, 198, 208];
          if (inPoly(x, y, lFrame) || inPoly(x, y, rFrame)) rgb = [42, 46, 52];
          if (inPoly(x, y, floorPoly)) rgb = [152, 148, 142];
          if (inPoly(x, y, a4)) rgb = [242, 243, 244];
          px.set([...rgb, 255], 4 * (w * y + x));
        }
      }
      const det = autoDetectReferenceQuad(px, w, h, 'A4_PAPER', 1.0);
      expect(det).not.toBeNull();
      const span = autoDetectPassageSpan(px, w, h, det!, 'A4_PAPER', 1.0);
      expect(span).not.toBeNull();
      expect(Math.abs(span!.spanCm - 92)).toBeLessThan(3.0);
    }
  });

  it('样本外通用通道回归：楼梯（木踏板+绳索护栏+白墙）、2700K暖光直走廊、单侧开放空地拒识', () => {
    const w = 480, h = 640;
    const f = (26 / 36) * Math.max(w, h);
    const cx = w / 2, cy = h / 2;
    const pitch = 26 * (Math.PI / 180);
    const camH = 122;
    const cp = Math.cos(pitch), sp = Math.sin(pitch);

    const rayDir = (u: number, v: number): [number, number, number] => {
      const ux = u - cx, uy = v - cy;
      const dy = uy * cp + f * sp;
      const z = -uy * sp + f * cp;
      const inv = 1 / Math.hypot(ux, -dy, z);
      return [ux * inv, -dy * inv, z * inv];
    };

    // 1. Wooden staircase with vertical rope railing on left & white sidewall on right (GT = 84 cm)
    {
      const halfW = 42;
      const stairZ0 = 112;
      const rise = 18, run = 28;
      const px = new Uint8ClampedArray(w * h * 4);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const [dx, dy, dz] = rayDir(x + 0.5, y + 0.5);
          let bestT = 1e9;
          let rgb: [number, number, number] = [165, 160, 152];
          const hit = (t: number, col: [number, number, number]) => {
            if (t > 10 && t < bestT) { bestT = t; rgb = col; }
          };
          if (dx > 1e-4) {
            const t = halfW / dx;
            const pz = dz * t;
            if (pz >= stairZ0 - 30 && pz <= stairZ0 + 8 * run + 50) hit(t, [212, 212, 210]);
          }
          for (let k = 0; k < 7; k++) {
            const yS = k * rise, zF = stairZ0 + k * run, zB = zF + run;
            if (dy < -1e-4) {
              const t = (yS - camH) / dy;
              const wx = dx * t, wz = dz * t;
              if (wx >= -halfW && wx <= halfW && wz >= zF && wz <= zB) {
                const onA4 = k === 0 && Math.abs(wx) <= 14.85 && Math.abs(wz - (stairZ0 + 14)) <= 10.5;
                hit(t, onA4 ? [238, 240, 242] : [110, 86, 64]);
              }
            }
            if (dz > 1e-4) {
              const t = zF / dz;
              const wx = dx * t, wy = camH + dy * t;
              if (wx >= -halfW && wx <= halfW && wy >= yS - rise && wy <= yS) hit(t, [192, 196, 200]);
            }
          }
          if (dx < -1e-4) {
            const t = (-halfW - 1.5) / dx;
            const pz = dz * t;
            if (pz >= stairZ0 - 20 && pz <= stairZ0 + 7 * run && (((pz % 5.5) + 5.5) % 5.5) < 2.0) {
              hit(t, [122, 98, 72]);
            }
          }
          px.set([...rgb, 255], 4 * (w * y + x));
        }
      }
      const det = autoDetectReferenceQuad(px, w, h, 'A4_PAPER', 1.0);
      expect(det).not.toBeNull();
      // Must auto-snap accurately both under STAIR hint AND default DOORWAY hint
      for (const hint of ['STAIR', 'DOORWAY'] as const) {
        const span = autoDetectPassageSpan(px, w, h, det!, 'A4_PAPER', 1.0, hint);
        expect(span).not.toBeNull();
        expect(Math.abs(span!.spanCm - 84)).toBeLessThan(3.5);
      }
    }

    // 2. Warm 2700K dim straight corridor (GT = 104 cm) — tests relSat warm-light A4 + converging walls
    {
      const halfW = 52;
      const px = new Uint8ClampedArray(w * h * 4);
      const tint = [1.02, 0.92, 0.78] as const;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const [dx, dy, dz] = rayDir(x + 0.5, y + 0.5);
          let bestT = 1e9;
          let rgb: [number, number, number] = [190, 184, 174];
          const hit = (t: number, col: [number, number, number]) => {
            if (t > 10 && t < bestT) { bestT = t; rgb = col; }
          };
          if (dy < -1e-4) {
            const t = -camH / dy;
            const wx = dx * t, wz = dz * t;
            if (wz > 20 && wz < 600) {
              const onA4 = Math.abs(wx) <= 14.85 && Math.abs(wz - 150) <= 10.5;
              hit(t, onA4 ? [240, 241, 243] : [108, 102, 96]);
            }
          }
          if (dx < -1e-4) {
            const t = -halfW / dx;
            const pz = dz * t, py = camH + dy * t;
            if (pz > 20 && pz < 550 && py >= 0) hit(t, [206, 198, 186]);
          }
          if (dx > 1e-4) {
            const t = halfW / dx;
            const pz = dz * t, py = camH + dy * t;
            if (pz > 20 && pz < 550 && py >= 0) hit(t, [202, 194, 182]);
          }
          px.set([
            Math.min(255, Math.round(rgb[0] * tint[0])),
            Math.min(255, Math.round(rgb[1] * tint[1])),
            Math.min(255, Math.round(rgb[2] * tint[2])),
            255,
          ], 4 * (w * y + x));
        }
      }
      const det = autoDetectReferenceQuad(px, w, h, 'A4_PAPER', 1.0);
      expect(det).not.toBeNull();
      const span = autoDetectPassageSpan(px, w, h, det!, 'A4_PAPER', 1.0, 'L_CORRIDOR');
      expect(span).not.toBeNull();
      expect(Math.abs(span!.spanCm - 104)).toBeLessThan(3.5);
    }

    // 3. Open floor with only a left wall (no right boundary) -> must return null without hallucinating
    {
      const px = new Uint8ClampedArray(w * h * 4);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const [dx, dy, dz] = rayDir(x + 0.5, y + 0.5);
          let bestT = 1e9;
          let rgb: [number, number, number] = [218, 216, 212];
          const hit = (t: number, col: [number, number, number]) => {
            if (t > 10 && t < bestT) { bestT = t; rgb = col; }
          };
          if (dy < -1e-4) {
            const t = -camH / dy;
            const wx = dx * t, wz = dz * t;
            if (wz > 20 && wz < 400) {
              const onA4 = Math.abs(wx) <= 14.85 && Math.abs(wz - 150) <= 10.5;
              hit(t, onA4 ? [242, 243, 244] : [152, 148, 142]);
            }
          }
          if (dx < -1e-4) {
            const t = -75 / dx;
            const pz = dz * t, py = camH + dy * t;
            if (pz > 20 && pz < 350 && py >= 0) hit(t, [224, 222, 216]);
          }
          px.set([...rgb, 255], 4 * (w * y + x));
        }
      }
      const det = autoDetectReferenceQuad(px, w, h, 'A4_PAPER', 1.0);
      expect(det).not.toBeNull();
      expect(autoDetectPassageSpan(px, w, h, det!, 'A4_PAPER', 1.0, 'L_CORRIDOR')).toBeNull();
    }
  });

  it('3D 平面法向与抗误检回归：拒绝立面电梯门/拼缝方砖/棋盘格/斜射阳光斑，同时抗地面聚光反光并锁定卡片朝向', () => {
    const w = 480;
    const h = 640;
    const fx = (26 / 36) * h;
    const cx = w / 2;
    const cy = h / 2;
    const camH = 148;
    const pitch = (28 * Math.PI) / 180;
    const cp = Math.cos(pitch);
    const sp = Math.sin(pitch);
    const rayDir = (px: number, py: number): [number, number, number] => {
      const x = (px - cx) / fx;
      const y = (py - cy) / fx;
      return [x, -y * cp - sp, -y * sp + cp];
    };

    // 1. Vertical closed metallic elevator door with no floor reference -> must return null
    {
      const px = new Uint8ClampedArray(w * h * 4);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const [dx, dy, dz] = rayDir(x + 0.5, y + 0.5);
          let rgb: [number, number, number] = [142, 138, 132];
          const tFloor = dy < -1e-4 ? -camH / dy : 1e9;
          const tDoor = dz > 1e-4 ? 190 / dz : 1e9;
          if (tDoor < tFloor && tDoor > 10) {
            const wx = dx * tDoor;
            const wy = camH + dy * tDoor;
            if (Math.abs(wx) <= 45 && wy >= 0 && wy <= 210) {
              // Bright rectangular vertical door leaf facing camera
              rgb = Math.abs(wx) < 0.8 ? [45, 45, 48] : [224, 226, 228];
            } else if (Math.abs(wx) <= 56 && wy >= 0 && wy <= 220) {
              rgb = [52, 54, 58];
            }
          } else if (tFloor > 10 && tFloor < 1e8) {
            const wx = dx * tFloor;
            const wz = dz * tFloor;
            const tileGrout = Math.abs(((wx % 60) + 60) % 60) < 1.2 || Math.abs(((wz % 60) + 60) % 60) < 1.2;
            rgb = tileGrout ? [96, 94, 90] : [132, 128, 124];
          }
          px.set([...rgb, 255], 4 * (w * y + x));
        }
      }
      expect(autoDetectReferenceQuad(px, w, h, 'A4_PAPER', 1.0)).toBeNull();
    }

    // 2. Grout-bounded bright tile grid + sheared warm sunlight parallelogram (no paper) -> must return null
    {
      const px = new Uint8ClampedArray(w * h * 4);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const [dx, dy, dz] = rayDir(x + 0.5, y + 0.5);
          let rgb: [number, number, number] = [188, 184, 176];
          if (dy < -1e-4) {
            const t = -camH / dy;
            const wx = dx * t;
            const wz = dz * t;
            if (wz > 30 && wz < 500) {
              const grout = Math.abs(((wx % 32) + 32) % 32) < 1.4 || Math.abs(((wz % 32) + 32) % 32) < 1.4;
              // Sheared warm sunlight patch on floor
              const u = wx - 0.55 * (wz - 170);
              const inSun = Math.abs(u) <= 16 && Math.abs(wz - 170) <= 13;
              const base: [number, number, number] = grout ? [112, 108, 102] : [172, 162, 148];
              rgb = inSun
                ? [Math.min(255, base[0] + 46), Math.min(255, base[1] + 42), Math.min(255, base[2] + 34)]
                : base;
            }
          }
          px.set([...rgb, 255], 4 * (w * y + x));
        }
      }
      expect(autoDetectReferenceQuad(px, w, h, 'A4_PAPER', 1.0)).toBeNull();
    }

    // 3. White A4 paper touching a bright warm circular floor spotlight glare -> recovers crisp A4 quad
    {
      const px = new Uint8ClampedArray(w * h * 4);
      const gtPts: Point2D[] = [];
      const proj = (wx: number, wz: number): Point2D => {
        const yCam = -camH;
        const yp = yCam * cp + wz * sp;
        const zp = -yCam * sp + wz * cp;
        return [cx + (wx / zp) * fx, cy - (yp / zp) * fx];
      };
      gtPts.push(proj(-14.85, 165.5), proj(14.85, 165.5), proj(14.85, 144.5), proj(-14.85, 144.5));
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const [dx, dy, dz] = rayDir(x + 0.5, y + 0.5);
          let rgb: [number, number, number] = [170, 162, 148];
          if (dy < -1e-4) {
            const t = -camH / dy;
            const wx = dx * t;
            const wz = dz * t;
            if (wz > 20 && wz < 500) {
              const onA4 = Math.abs(wx) <= 14.85 && Math.abs(wz - 155) <= 10.5;
              if (onA4) {
                rgb = [226, 226, 224];
              } else {
                // Warm circular spotlight immediately touching the left edge of the A4 paper
                const r2 = ((wx + 24) ** 2 + (wz - 154) ** 2) / (15 * 15);
                const boost = Math.exp(-r2);
                rgb = [
                  Math.min(255, Math.round(168 + 68 * boost)),
                  Math.min(255, Math.round(156 + 62 * boost)),
                  Math.min(255, Math.round(138 + 50 * boost)),
                ];
              }
            }
          }
          px.set([...rgb, 255], 4 * (w * y + x));
        }
      }
      const det = autoDetectReferenceQuad(px, w, h, 'A4_PAPER', 1.0);
      expect(det).not.toBeNull();
      const dcx = (det![0][0] + det![1][0] + det![2][0] + det![3][0]) / 4;
      const gcx = (gtPts[0][0] + gtPts[1][0] + gtPts[2][0] + gtPts[3][0]) / 4;
      expect(Math.abs(dcx - gcx)).toBeLessThan(6);
    }

    // 4. Tiny horizontal ID-1 card with 1.8px corner noise must remain LANDSCAPE (grazing anti-flip)
    {
      const res = calibrateFloorPhoto({
        sceneType: 'ELEVATOR_FLOOR',
        refType: 'ID1_ACCESS_CARD',
        imageWidthPx: 540,
        imageHeightPx: 720,
        refCornersPx: [[270.6, 501.0], [303.1, 501.3], [303.5, 515.5], [268.2, 515.4]],
        primarySegmentPx: [[110, 508], [430, 508]],
        secondarySegmentPx: null,
        zoomFactor: 1.0,
      });
      expect(res.status).toBe('CALIBRATED');
      expect(res.detectedOrientation).toBe('LANDSCAPE');
      expect(res.primarySpanCm!).toBeGreaterThan(75);
      expect(res.primarySpanCm!).toBeLessThan(90);
    }

    // 5. Deep recessed multi-bevel bronze elevator casing (84 cm inner opening, 30 cm deep recess,
    //    108 cm front outer double-groove trim against yellow lobby wall) must lock onto 84 cm inner door
    {
      const ew = 600;
      const eh = 800;
      const efx = (26 / 36) * eh;
      const ecx = ew / 2;
      const ecy = eh / 2;
      const ePitch = (24 * Math.PI) / 180;
      const ecp = Math.cos(ePitch);
      const esp = Math.sin(ePitch);
      const eRay = (px: number, py: number): [number, number, number] => {
        const x = (px - ecx) / efx;
        const y = (py - ecy) / efx;
        return [x, -y * ecp - esp, -y * esp + ecp];
      };
      const px = new Uint8ClampedArray(ew * eh * 4);
      const zFront = 190;
      const zDoor = 220;
      const halfInner = 42; // 84 cm true elevator opening
      const halfOuter = 54; // 108 cm front splayed bronze trim
      for (let y = 0; y < eh; y++) {
        for (let x = 0; x < ew; x++) {
          const [dx, dy, dz] = eRay(x + 0.5, y + 0.5);
          let bestT = 1e9;
          let rgb: [number, number, number] = [235, 178, 36]; // yellow lobby wall
          const hit = (t: number, col: [number, number, number]) => {
            if (t > 10 && t < bestT) {
              bestT = t;
              rgb = col;
            }
          };
          // Floor (z <= zDoor) with portrait A4 paper right in front of sill
          if (dy < -1e-4) {
            const t = -camH / dy;
            const wx = dx * t;
            const wz = dz * t;
            if (wz > 20 && wz <= zDoor) {
              const onA4 = Math.abs(wx) <= 10.5 && wz >= zDoor - 30.7 && wz <= zDoor - 1.0;
              hit(t, onA4 ? [226, 228, 224] : [192, 188, 178]);
            }
          }
          // Front lobby wall + multi-bevel bronze trim at z = zFront (outside [-halfOuter, halfOuter])
          if (dz > 1e-4) {
            const t = zFront / dz;
            const wx = dx * t;
            const wy = camH + dy * t;
            if (wy >= 0 && wy <= 230 && Math.abs(wx) >= halfOuter) {
              const ax = Math.abs(wx);
              let col: [number, number, number] = wy < 38 ? [228, 226, 220] : [238, 180, 32];
              if (ax < halfOuter + 8) {
                col = ax < halfOuter + 2.5 ? [82, 54, 24] : ax < halfOuter + 5.0 ? [156, 114, 66] : [96, 66, 30];
              }
              hit(t, col);
            }
          }
          // Splayed left & right bronze return walls connecting (halfOuter, zFront) -> (halfInner, zDoor)
          for (const sgn of [-1, 1] as const) {
            const ax0 = sgn * halfOuter;
            const ax1 = sgn * halfInner;
            // Plane: (x - ax0) * (zDoor - zFront) - (z - zFront) * (ax1 - ax0) = 0
            const nx = zDoor - zFront;
            const nz = -(ax1 - ax0);
            const den = dx * nx + dz * nz;
            if (Math.abs(den) > 1e-5) {
              const t = (ax0 * nx + zFront * nz) / den;
              const wz = dz * t;
              const wy = camH + dy * t;
              if (t > 10 && wz >= zFront && wz <= zDoor && wy >= 0 && wy <= 220) {
                hit(t, sgn < 0 ? [112, 92, 68] : [146, 128, 106]);
              }
            }
          }
          // Back closed elevator door leaf at z = zDoor
          if (dz > 1e-4) {
            const t = zDoor / dz;
            const wx = dx * t;
            const wy = camH + dy * t;
            if (Math.abs(wx) <= halfInner && wy >= 0 && wy <= 215) {
              const seam = Math.abs(wx) < 0.7;
              hit(t, seam ? [75, 78, 82] : wy < 120 ? [184, 186, 188] : [118, 134, 152]);
            }
          }
          px.set([...rgb, 255], 4 * (ew * y + x));
        }
      }
      const det = autoDetectReferenceQuad(px, ew, eh, 'A4_PAPER', 1.0);
      expect(det).not.toBeNull();
      const span = autoDetectPassageSpan(px, ew, eh, det!, 'A4_PAPER', 1.0, 'ELEVATOR');
      expect(span).not.toBeNull();
      expect(Math.abs(span!.spanCm - 84)).toBeLessThan(4.0);
    }

    // 6. Flat/shallow (2 cm) double-bevel elevator casing must still step past outer trim groove
    //    to the 84 cm inner opening, while a closed mirror-steel door with vertical reflection
    //    stripes must stay locked on the 86 cm inner jamb (no false inward pull).
    {
      const ew = 600;
      const eh = 800;
      const efx = (26 / 36) * eh;
      const ecx = ew / 2;
      const ecy = eh / 2;
      const ePitch = (24 * Math.PI) / 180;
      const ecp = Math.cos(ePitch);
      const esp = Math.sin(ePitch);
      const eRay = (px: number, py: number): [number, number, number] => {
        const x = (px - ecx) / efx;
        const y = (py - ecy) / efx;
        return [x, -y * ecp - esp, -y * esp + ecp];
      };
      // 6a: Flat (zFront=200, zDoor=202) 14 cm dark casing with 2.8 cm outer bevel groove -> 84 cm
      {
        const px = new Uint8ClampedArray(ew * eh * 4);
        const zFront = 200;
        const zDoor = 202;
        const halfInner = 42; // 84 cm
        for (let y = 0; y < eh; y++) {
          for (let x = 0; x < ew; x++) {
            const [dx, dy, dz] = eRay(x + 0.5, y + 0.5);
            let bestT = 1e9;
            let rgb: [number, number, number] = [218, 212, 200];
            const hit = (t: number, col: [number, number, number]) => {
              if (t > 10 && t < bestT) { bestT = t; rgb = col; }
            };
            if (dy < -1e-4) {
              const t = -camH / dy;
              const wx = dx * t;
              const wz = dz * t;
              if (wz > 20 && wz <= zDoor) {
                const onA4 = Math.abs(wx) <= 10.5 && wz >= zDoor - 32 && wz <= zDoor - 2.3;
                hit(t, onA4 ? [242, 244, 245] : [148, 144, 138]);
              }
            }
            if (dz > 1e-4) {
              const t = zFront / dz;
              const wx = dx * t;
              const wy = camH + dy * t;
              const ax = Math.abs(wx);
              if (wy >= 0 && wy <= 225 && ax >= halfInner) {
                let col: [number, number, number] = [218, 212, 200];
                if (ax < halfInner + 14) {
                  // Outer decorative double-bevel groove at 11.2..14 cm outside inner jamb
                  col = ax > halfInner + 11.2 ? [42, 34, 26] : ax > halfInner + 9.2 ? [136, 108, 74] : [82, 66, 48];
                }
                hit(t, col);
              }
            }
            if (dz > 1e-4) {
              const t = zDoor / dz;
              const wx = dx * t;
              const wy = camH + dy * t;
              if (Math.abs(wx) <= halfInner && wy >= 0 && wy <= 215) {
                hit(t, Math.abs(wx) < 0.7 ? [60, 62, 66] : [202, 204, 206]);
              }
            }
            px.set([...rgb, 255], 4 * (ew * y + x));
          }
        }
        const det = autoDetectReferenceQuad(px, ew, eh, 'A4_PAPER', 1.0);
        expect(det).not.toBeNull();
        const span = autoDetectPassageSpan(px, ew, eh, det!, 'A4_PAPER', 1.0, 'ELEVATOR');
        expect(span).not.toBeNull();
        expect(Math.abs(span!.spanCm - 84)).toBeLessThan(4.0);
      }

      // 6b: Closed mirror-steel elevator door (86 cm) with strong vertical specular reflection stripes
      {
        const px = new Uint8ClampedArray(ew * eh * 4);
        const zDoor = 200;
        const halfInner = 43; // 86 cm
        for (let y = 0; y < eh; y++) {
          for (let x = 0; x < ew; x++) {
            const [dx, dy, dz] = eRay(x + 0.5, y + 0.5);
            let bestT = 1e9;
            let rgb: [number, number, number] = [212, 206, 196];
            const hit = (t: number, col: [number, number, number]) => {
              if (t > 10 && t < bestT) { bestT = t; rgb = col; }
            };
            if (dy < -1e-4) {
              const t = -camH / dy;
              const wx = dx * t;
              const wz = dz * t;
              if (wz > 20 && wz <= zDoor) {
                const onA4 = Math.abs(wx) <= 10.5 && wz >= zDoor - 32 && wz <= zDoor - 2.3;
                hit(t, onA4 ? [242, 244, 245] : [136, 134, 130]);
              }
            }
            if (dz > 1e-4) {
              const t = zDoor / dz;
              const wx = dx * t;
              const wy = camH + dy * t;
              const ax = Math.abs(wx);
              if (wy >= 0 && wy <= 220) {
                if (ax < halfInner) {
                  const refl = Math.sin(wx * 0.24) * 34 + Math.cos(wx * 0.09) * 16;
                  const v = Math.max(40, Math.min(235, Math.round(148 + refl)));
                  hit(t, ax < 0.7 ? [34, 34, 38] : [v, v + 2, v + 5]);
                } else if (ax < halfInner + 11) {
                  hit(t, [48, 50, 56]);
                } else {
                  hit(t, [212, 206, 196]);
                }
              }
            }
            px.set([...rgb, 255], 4 * (ew * y + x));
          }
        }
        const det = autoDetectReferenceQuad(px, ew, eh, 'A4_PAPER', 1.0);
        expect(det).not.toBeNull();
        const span = autoDetectPassageSpan(px, ew, eh, det!, 'A4_PAPER', 1.0, 'ELEVATOR');
        expect(span).not.toBeNull();
        expect(Math.abs(span!.spanCm - 86)).toBeLessThan(4.0);
      }
    }
  });
});
