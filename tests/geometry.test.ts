import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  BUILDING_PRESETS, CLIENT_CATALOG_TEMPLATE_JSON,
  computeSweptEnvelopeRings, computeWallOverlapViaPolygonClipping,
  createInitialCatalog, evaluateAllMarkets, evaluateCorridorTurn,
  evaluateElevatorEntry, evaluateRouteFit, parseImportedCatalogJson,
} from '../src/shared/engine';
import type { Point2D } from '../src/shared/types';

const path = BUILDING_PRESETS[0];
const { masters, services, listings } = createInitialCatalog();
const small = masters[0];
const largeImported = parseImportedCatalogJson(JSON.stringify([{
  sku: 'TEST-LARGE-240',
  designNameZh: '客户长餐桌 240 测试样件',
  lengthCm: 240,
  widthCm: 80,
  heightCm: 75,
  detachableLegs: true,
  cartons: [
    { id: 'A', labelZh: 'A 箱 · 桌面', lengthCm: 248, widthCm: 86, heightCm: 14, weightKg: 42 },
    { id: 'B', labelZh: 'B 箱 · 桌腿', lengthCm: 78, widthCm: 24, heightCm: 18, weightKg: 11 },
  ],
}]));
const large = largeImported.masters[0];
const allServices = [...services, ...largeImported.services];
const allListings = [...listings, ...largeImported.listings];
const gates = evaluateAllMarkets(small, allServices, allListings);
const dim = fc.integer({ min: 5, max: 300 });
const width = fc.integer({ min: 60, max: 180 });
const growth = fc.integer({ min: 1, max: 50 });
function area(poly: readonly Point2D[]) {
  return Math.abs(poly.reduce((acc, [x, y], i) => {
    const [u, v] = poly[(i + 1) % poly.length];
    return acc + (x + u) * (v - y) / 2;
  }, 0));
}

describe('L 型楼道', () => {
  it('整桌双姿态受阻，拆成更长的薄箱通过', () => {
    const whole = evaluateRouteFit(small, path, 'WHOLE_TABLE', gates.SG);
    const [flat, side] = whole.corridorEvaluations;
    expect(whole).toMatchObject({ overallStatus: 'BLOCKED', bottleneckStage: 'L_CORRIDOR', ctaAction: { kind: 'ADD_SPLIT_CARTONS' } });
    expect(flat.status).toBe('BLOCKED');
    expect(flat.criticalAngleDeg).toBe(45);
    expect(flat.maxAllowedLengthCm).toBeCloseTo(108.70, 2);
    expect(flat.lengthMarginCm).toBeCloseTo(-31.30, 2);
    expect(flat.corridorWidthMarginCm).toBeCloseTo(-11.07, 2);
    expect(flat.firstCollisionAngleDeg).toBeCloseTo(16.44, 2);
    expect(side.corridorWidthMarginCm).toBeCloseTo(-7.53, 2);
    const split = evaluateRouteFit(small, path, 'SPLIT_CARTONS', gates.SG);
    const [a, b] = split.corridorEvaluations;
    expect(split).toMatchObject({ overallStatus: 'PASS', ctaAction: { kind: 'ADD_TO_CART' } });
    expect(a.lengthCm).toBe(146);
    expect(a.maxAllowedLengthCm).toBeCloseTo(244.70, 2);
    expect(a.lengthMarginCm).toBeCloseTo(98.70, 2);
    expect(a.corridorWidthMarginCm).toBeCloseTo(34.90, 2);
    expect(b.corridorWidthMarginCm).toBeCloseTo(54.69, 2);
    expect(a.firstCollisionAngleDeg).toBeNull();
  });

  it('连续碰撞角与半平面裁剪一致，干涉面积向 45° 单调增加', () => {
    let last = 0;
    for (let angle = 0; angle <= 45; angle += 0.5) {
      const result = evaluateCorridorTurn('整桌', 140, 80, 75, path, angle);
      const { collisionPolygon, collisionAreaCm2 } = result.poseAtAngle;
      expect(collisionAreaCm2).toBeGreaterThanOrEqual(last);
      expect(collisionAreaCm2 > 0).toBe(angle > result.firstCollisionAngleDeg!);
      for (const [x, y] of collisionPolygon) {
        expect(x).toBeGreaterThanOrEqual(95 - 1e-8);
        expect(y).toBeGreaterThanOrEqual(95 - 1e-8);
      }
      expect(collisionAreaCm2).toBeCloseTo(area(collisionPolygon), 7);
      last = collisionAreaCm2;
    }
    expect(last).toBeCloseTo(244.91347, 4);
  });

  it('不等宽解析解与独立角度穷举一致，测量误差覆盖净宽时待复测', () => {
    const test = evaluateCorridorTurn('A', 146, 12, 86, { ...path, corridorWidth2Cm: 125 });
    let limit = Infinity;
    for (let i = 1; i < 9000; i++) {
      const t = i * Math.PI / 18000;
      limit = Math.min(limit, 95 / Math.sin(t) + 125 / Math.cos(t) - 12 / Math.sin(t) / Math.cos(t));
    }
    expect(test.maxAllowedLengthCm).toBeCloseTo(limit, 4);
    expect(evaluateCorridorTurn('A', 146, 12, 86, { ...path, measurementUncertaintyCm: 35 }).status).toBe('REVIEW');
    expect(evaluateCorridorTurn('A', 2 * Math.SQRT2 * 95 - 24, 12, 86, path).status).toBe('TOUCH');
  });

  it('楼道加宽不会减小净宽余量或增加干涉', () => {
    fc.assert(fc.property(width, width, growth, growth, dim, fc.integer({ min: 5, max: 59 }), (w1, w2, d1, d2, l, b) => {
      const turn = (x: number, y: number) => evaluateCorridorTurn('A', l + b, b, 80, {
        ...path, corridorWidth1Cm: x, corridorWidth2Cm: y,
      });
      const old = turn(w1, w2), wider = turn(w1 + d1, w2 + d2);
      expect(wider.corridorWidthMarginCm).toBeGreaterThanOrEqual(old.corridorWidthMarginCm);
      expect(wider.maxAllowedLengthCm).toBeGreaterThanOrEqual(old.maxAllowedLengthCm);
      expect(wider.poseAtAngle.collisionAreaCm2).toBeLessThanOrEqual(old.poseAtAngle.collisionAreaCm2 + 1e-7);
      expect(Math.sign(old.lengthMarginCm)).toBe(Math.sign(old.corridorWidthMarginCm));
    }), { numRuns: 150 });
  });

  it('刚体旋转面积守恒且同时贴合两外墙', () => {
    fc.assert(fc.property(dim, dim, fc.integer({ min: 0, max: 900 }), (a, b, deg) => {
      const turn = evaluateCorridorTurn('A', a, b, 80, path, deg / 10);
      expect(turn.sweptEnvelopePolygons).toHaveLength(19);
      for (const box of [turn.poseAtAngle.corners, ...turn.sweptEnvelopePolygons]) {
        expect(area(box)).toBeCloseTo(a * b, 7);
        expect(Math.min(...box.map(p => p[0]))).toBe(0);
        expect(Math.min(...box.map(p => p[1]))).toBe(0);
      }
    }), { numRuns: 120 });
  });
});

describe('连续过门与送装决策', () => {
  it('248×86×14 轿厢可容，连续过门差 1 cm', () => {
    const result = evaluateRouteFit(large, path, 'SPLIT_CARTONS', evaluateAllMarkets(large, allServices, allListings).SG);
    const a = result.elevatorEvaluations[0];
    expect(a).toMatchObject({ status: 'BLOCKED', cabinStaticFits: true, minRequiredDoorWidthCm: 86, doorWidthMarginCm: -1 });
    expect(a.cabinStaticTiltDeg).toBeCloseTo(31, 1);
    expect(a.cabinStaticMarginCm).toBeCloseTo(0.23, 2);
    expect(a.cabinDepthExtentCm).toBeCloseTo(139.77, 2);
    expect(a.cabinHeightExtentCm).toBeCloseTo(219.77, 2);
    expect(a.thinEdgeTowardsDoorNoteZh).toMatch(/14 cm.*201\.4.*256\.[89].*140.*220/);
    expect(result.ctaAction.kind).toBe('BOOK_WALKUP_ASSESSMENT');
    expect(result.deliveryDecision.triggerPreConfirmTicket).toBe(true);
    expect(evaluateElevatorEntry('A', [14, 248, 86], { ...path, elevatorDoorWidthCm: 86 }).status).toBe('TOUCH');
    expect(evaluateElevatorEntry('A', [248, 86, 14], { ...path, elevatorDoorWidthCm: 88 }).status).toBe('PASS');
    expect(evaluateElevatorEntry('A', [248, 86, 14], { ...path, elevatorDoorWidthCm: 88, measurementUncertaintyCm: 1 }).status).toBe('REVIEW');
  });

  it('单轴主平面 0.05° 独立穷举预言机验证 248×86×14 最小穿门宽度下界为 86.0 cm', () => {
    const dims = [248, 86, 14];
    const cap = [path.cabinWidthCm, path.cabinDepthCm, path.cabinHeightCm];
    let oracleMinWidth = Infinity;
    for (const fixed of [0, 1, 2]) {
      const [i, j] = [[1, 2], [0, 2], [0, 1]][fixed];
      for (let k = 0; k < 3; k++) {
        const [long, short] = dims.filter((_, n) => n !== k);
        for (let step = 0; step <= 1800; step++) {
          const t = (step * Math.PI) / 3600;
          const s = Math.sin(t), c = Math.cos(t);
          const ext = [0, 0, 0];
          ext[fixed] = dims[k];
          ext[i] = long * s + short * c;
          ext[j] = long * c + short * s;
          if (ext[0] > cap[0] + 1e-7 || ext[1] > cap[1] + 1e-7 || ext[2] > cap[2] + 1e-7) continue;
          const doorHeightNeed = fixed === 0 ? Math.min(long / (c || 1e-9), short / (s || 1e-9)) : ext[2];
          if (doorHeightNeed > path.elevatorDoorHeightCm + 1e-7) continue;
          const doorWidthNeed = fixed === 2 ? Math.min(long / (s || 1e-9), short / (c || 1e-9)) : ext[0];
          oracleMinWidth = Math.min(oracleMinWidth, doorWidthNeed);
        }
      }
    }
    const solved = evaluateElevatorEntry('A', [248, 86, 14], path);
    expect(oracleMinWidth).toBeCloseTo(86, 5);
    expect(solved.minRequiredDoorWidthCm).toBeCloseTo(oracleMinWidth, 5);
  });

  it('电梯门、轿厢任意单轴增大严格单调不减（含 cabinHeight 233→234 cm 临界回归）', () => {
    const baseLift = { ...path, elevatorDoorWidthCm: 85, elevatorDoorHeightCm: 205, cabinWidthCm: 145, cabinDepthCm: 140, cabinHeightCm: 233 };
    const r233 = evaluateElevatorEntry('A', [248, 86, 14], baseLift);
    const r234 = evaluateElevatorEntry('A', [248, 86, 14], { ...baseLift, cabinHeightCm: 234 });
    expect(r234.cabinStaticMarginCm).toBeGreaterThanOrEqual(r233.cabinStaticMarginCm - 1e-6);

    fc.assert(fc.property(dim, dim, dim, width, width, width, growth, (a, b, c, w, d, h, delta) => {
      const smallLift = { ...path, cabinWidthCm: w, cabinDepthCm: d, cabinHeightCm: h + 80 };
      const before = evaluateElevatorEntry('A', [a, b, c], smallLift);
      const after = evaluateElevatorEntry('A', [a, b, c], { ...smallLift, cabinWidthCm: w + delta,
        cabinDepthCm: d + delta, cabinHeightCm: h + 80 + delta, elevatorDoorWidthCm: 85 + delta,
        elevatorDoorHeightCm: 205 + delta });
      if (before.cabinStaticFits) expect(after.cabinStaticFits).toBe(true);
      if (before.status === 'PASS') {
        expect(after.status).toBe('PASS');
        expect(after.minRequiredDoorWidthCm).toBeLessThanOrEqual(before.minRequiredDoorWidthCm + 1e-7);
      }
      // 单轴放大也必须单调不降
      const taller = evaluateElevatorEntry('A', [a, b, c], { ...smallLift, cabinHeightCm: smallLift.cabinHeightCm + 1 });
      expect(taller.cabinStaticMarginCm).toBeGreaterThanOrEqual(before.cabinStaticMarginCm - 1e-4);
    }), { numRuns: 200 });
  });

  it('轿厢容得下、门高不足时使用真实截面差值', () => {
    const fit = evaluateRouteFit(small, { ...path, elevatorDoorHeightCm: 8 }, 'SPLIT_CARTONS', gates.SG);
    expect(fit).toMatchObject({ overallStatus: 'BLOCKED', bottleneckStage: 'ELEVATOR_DOOR' });
    expect(fit.worstWidthMarginCm).toBeCloseTo(-10);
    expect(fit.elevatorEvaluations[1].cabinStaticFits).toBe(true);
    expect(fit.elevatorEvaluations[1].explanationZh).toContain('门洞高度不足');
  });

  it('合规优先、分区询价、房门卡点、误差与复核成本', () => {
    const fit = (roomDoorWidthCm: number, measurementUncertaintyCm = 0) =>
      evaluateRouteFit(small, { ...path, roomDoorWidthCm, measurementUncertaintyCm }, 'SPLIT_CARTONS', gates.SG);
    expect(evaluateRouteFit(small, path, 'SPLIT_CARTONS', { ...gates.SG, publishAllowed: false }).ctaAction.kind).toBe('BLOCKED_BY_COMPLIANCE');
    expect(evaluateRouteFit(small, path, 'SPLIT_CARTONS', gates.TH).ctaAction.kind).toBe('CONFIRM_DELIVERY_ZONE');
    expect(fit(17)).toMatchObject({ overallStatus: 'BLOCKED', bottleneckStage: 'ROOM_DOOR' });
    expect(fit(20, 2).overallStatus).toBe('REVIEW');
    expect(fit(20).overallStatus).toBe('WARN_TIGHT');
    expect(fit(21).deliveryDecision.triggerPreConfirmTicket).toBe(false);
    const decision = fit(20).deliveryDecision;
    expect(decision.triggerPreConfirmTicket).toBe(true);
    expect(fit(20).ctaAction.kind).toBe('BOOK_WALKUP_ASSESSMENT');
    // 待核配送区域（如 MY 240 长桌）始终优先显示确认配送分区，不跳过分区核验
    const largeGates = evaluateAllMarkets(large, allServices, allListings);
    expect(evaluateRouteFit(large, path, 'SPLIT_CARTONS', largeGates.MY).ctaAction.kind).toBe('CONFIRM_DELIVERY_ZONE');
    // 次轴进深误差过大时不得误判 PASS
    expect(evaluateRouteFit(large, { ...BUILDING_PRESETS[1], elevatorDoorWidthCm: 95, cabinDepthCm: 142.7,
      measurementUncertaintyCm: 3.2, secondaryUncertaintyCm: 25.6 }, 'SPLIT_CARTONS', largeGates.SG).overallStatus).toBe('REVIEW');
    expect(decision.smoothedSuccessRate).toBe((decision.historicalSuccessCount + 1) / (decision.sampleOrders + 2));
    expect(decision.netSavingPerOrderSgd).toBeCloseTo(180 * (1 - decision.smoothedSuccessRate) - 12);
  });
});

describe('polygon-clipping 布尔几何交叉核验与建筑标准预设', () => {
  it('mfogel/polygon-clipping 布尔交集面积与 Sutherland-Hodgman 半平面裁剪误差 < 1e-6 cm²', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 70, max: 160 }),
        fc.integer({ min: 70, max: 160 }),
        fc.integer({ min: 60, max: 260 }),
        fc.integer({ min: 10, max: 90 }),
        fc.integer({ min: 5, max: 85 }),
        (w1, w2, l, b, deg) => {
          const turn = evaluateCorridorTurn('布尔核验', l, b, 75, {
            ...path,
            corridorWidth1Cm: w1,
            corridorWidth2Cm: w2,
          }, deg);
          const boolOverlap = computeWallOverlapViaPolygonClipping(turn.poseAtAngle.corners, w1, w2);
          expect(Math.abs(boolOverlap.areaCm2 - turn.poseAtAngle.collisionAreaCm2)).toBeLessThan(1e-6);
          if (turn.poseAtAngle.collisionAreaCm2 > 1e-4) {
            expect(boolOverlap.rings.length).toBeGreaterThanOrEqual(1);
          } else {
            expect(boolOverlap.areaCm2).toBeLessThan(1e-6);
          }
        },
      ),
      { numRuns: 150 },
    );
  });

  it('polygon-clipping 0°–90° 连续扫掠并集输出闭合非退化外轮廓环', () => {
    const blocked = evaluateCorridorTurn('整桌', 140, 80, 75, path, 45);
    const pass = evaluateCorridorTurn('拆箱A', 146, 12, 86, path, 45);
    for (const turn of [blocked, pass]) {
      const rings = computeSweptEnvelopeRings(turn.sweptEnvelopePolygons);
      expect(rings).toHaveLength(1);
      expect(rings[0]!.length).toBeGreaterThanOrEqual(8);
      const envArea = area(rings[0]!);
      expect(envArea).toBeGreaterThan(turn.lengthCm * turn.thicknessCm);
    }
    fc.assert(
      fc.property(fc.integer({ min: 40, max: 260 }), fc.integer({ min: 8, max: 110 }), (l, b) => {
        const turn = evaluateCorridorTurn('随机扫掠', Math.max(l, b), Math.min(l, b), 75, path, 45);
        const rings = computeSweptEnvelopeRings(turn.sweptEnvelopePolygons);
        expect(rings.length).toBe(1);
        expect(area(rings[0]!)).toBeGreaterThanOrEqual(l * b - 1);
      }),
      { numRuns: 50 },
    );
  });

  it('内置新加坡 BCA 无障碍电梯与国标 GB 50096 担架梯标准，且支持客户导入主档的几何验算', () => {
    const bca = BUILDING_PRESETS.find((p) => p.presetId === 'sg-bca-accessible');
    const gb = BUILDING_PRESETS.find((p) => p.presetId === 'cn-gb50096-stretcher');
    expect(bca).toBeDefined();
    expect(gb).toBeDefined();
    expect(bca!.elevatorDoorWidthCm).toBe(90);
    expect(gb!.cabinDepthCm).toBe(210);
    const imported = parseImportedCatalogJson(CLIENT_CATALOG_TEMPLATE_JSON);
    for (const m of imported.masters) {
      const l = m.finished.lengthMm / 10, w = m.finished.widthMm / 10, h = m.finished.heightMm / 10;
      const turn = evaluateCorridorTurn(m.designNameZh, l, w, h, bca!, 45);
      const lift = evaluateElevatorEntry(m.designNameZh, [l, w, h], gb!);
      expect(Number.isFinite(turn.corridorWidthMarginCm)).toBe(true);
      expect(Number.isFinite(lift.doorWidthMarginCm)).toBe(true);
    }
  });
});
