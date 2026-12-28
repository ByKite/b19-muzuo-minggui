import fc from 'fast-check';
import polygonClipping from 'polygon-clipping';
import { describe, expect, it } from 'vitest';
import {
  applyTemplateToMeasurements, BUILDING_PRESETS, createInitialCatalog, createMeasurementsFromTemplate,
  evaluateCorridorTurn, evaluateFullRoute, parseImportedCatalogJson, ROUTE_TEMPLATES,
  type CustomRouteItem, type FieldMeasurement, type RouteMeasurements, type SceneId,
} from '../src/shared/engine';
import type { Point2D } from '../src/shared/types';

const sg = createMeasurementsFromTemplate('sg-hdb');
const small = createInitialCatalog().masters[0];
const large = parseImportedCatalogJson(JSON.stringify([{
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
}])).masters[0];
const measure = (valueCm: number | null, uncertaintyCm = 0): FieldMeasurement =>
  ({ valueCm, source: uncertaintyCm ? 'photo' : 'manual', uncertaintyCm });
const item = (lengthCm: number, widthCm: number, heightCm: number): CustomRouteItem =>
  ({ labelZh: '桌板', measurementBasis: 'BARE_FURNITURE', lengthCm, widthCm, heightCm });
const board = item(140, 70, 20);
const report = (m: RouteMeasurements, target: CustomRouteItem = board) => evaluateFullRoute(target, m, 'WHOLE_TABLE');
const withLift = (fields: Partial<RouteMeasurements['elevator']>) =>
  evaluateFullRoute(large, { ...sg, elevator: { ...sg.elevator, doorWidthCm: measure(88), ...fields } }, 'SPLIT_CARTONS');
const turn = (fields: Partial<RouteMeasurements['tJunction']>, target = board) =>
  report({ ...sg, tJunction: { ...sg.tJunction, ...fields } }, target).stages.T_JUNCTION;
const stairs = (fields: Partial<RouteMeasurements['stair']>, target = board) =>
  report({ ...sg, accessMode: 'STAIR', stair: { ...sg.stair, ...fields } }, target).stages.STAIR;

describe('模板、来源与测量缺失', () => {
  it('六套示例可直接测算，步梯与一层的路线标志独立', () => {
    const templates = ROUTE_TEMPLATES.map(t => createMeasurementsFromTemplate(t.id));
    expect(templates.map(t => t.templateId)).toEqual(expect.arrayContaining([
      'sg-hdb', 'cn-highrise', 'old-walkup', 'sg-bca', 'cn-stretcher', 'ground-villa',
    ]));
    for (const m of templates) {
      expect(report(m)).toMatchObject({ hasUserMeasurements: false, unknownScenes: [] });
    }
    expect(createMeasurementsFromTemplate('ground-villa').accessMode).toBe('GROUND_FLOOR');
    expect(createMeasurementsFromTemplate('old-walkup').accessMode).toBe('STAIR');
    expect(createMeasurementsFromTemplate('cn-stretcher').elevator.cabinDepthCm.valueCm).toBe(210);
  });

  it('未知模板不能悄悄改成另一栋楼', () => {
    expect(() => createMeasurementsFromTemplate('invalid')).toThrow(RangeError);
  });

  it('仅填空值时保留实测来源、误差、非空预设与检查选项，原输入不变', () => {
    const current = { ...sg, doorway: { ...sg.doorway, widthCm: measure(84, 2), heightCm: measure(null) } };
    const next = applyTemplateToMeasurements(current, 'old-walkup', 'FILL_EMPTY');
    expect(next.doorway.widthCm).toEqual(measure(84, 2));
    expect(next.doorway.heightCm).toMatchObject({ valueCm: 210, source: 'preset' });
    expect(next.accessMode).toBe('ELEVATOR');
    expect(next.lCorridor).toEqual(sg.lCorridor);
    expect(current.doorway.heightCm.valueCm).toBeNull();
    expect(report(next).hasUserMeasurements).toBe(true);
    expect(applyTemplateToMeasurements(current, 'old-walkup', 'REPLACE_ALL'))
      .toEqual(createMeasurementsFromTemplate('old-walkup'));
  });

  it.each([null, 0, -1, NaN, Infinity])('净宽 %s 与空门高均如实列为缺失', value => {
    const result = report({ ...sg, doorway: { ...sg.doorway, widthCm: measure(value), heightCm: measure(null) } });
    expect(result).toMatchObject({ overallStatus: 'UNKNOWN', unknownScenes: ['DOORWAY'], bottleneckScene: 'DOORWAY' });
    expect(result.stages.DOORWAY).toMatchObject({ status: 'UNKNOWN', missingFieldsZh: ['门洞净宽', '门洞净高'],
      marginCm: null, safeMarginCm: null });
    expect(result.stages.DOORWAY.doorwayDetail).toBeUndefined();
  });

  it('五场景逐字段清空只影响对应阶段，未选路线不进缺失列表', () => {
    const scenes = {
      doorway: 'DOORWAY', elevator: 'ELEVATOR', lCorridor: 'L_CORRIDOR',
      tJunction: 'T_JUNCTION', stair: 'STAIR',
    } as const;
    for (const group of Object.keys(scenes) as (keyof typeof scenes)[]) {
      for (const [key, value] of Object.entries(sg[group])) {
        if (typeof value === 'string') continue;
        const r = report({ ...sg, [group]: { ...sg[group], [key]: measure(null) } });
        const stage = r.stages[scenes[group]];
        expect(stage.status, key).toBe('UNKNOWN');
        expect(stage.missingFieldsZh[0], key).toBeTruthy();
        expect(r.unknownScenes).toEqual(stage.activeInRoute ? [stage.sceneId] : []);
      }
    }
  });
});

describe('门洞与直通道', () => {
  const door = (w: number, h: number, target = board) => report({
    ...sg, doorway: { ...sg.doorway, widthCm: measure(w), heightCm: measure(h) },
  }, target).stages.DOORWAY;

  it('正放以宽高联合余量为准', () => {
    expect(door(90, 30)).toMatchObject({ status: 'PASS', marginCm: 10,
      doorwayDetail: { itemProjWidthCm: 70, itemProjHeightCm: 20, poseLabelZh: '正放' } });
  });
  it('侧立把宽面转向门高', () => {
    const d = door(30, 100);
    expect(d.doorwayDetail?.poseLabelZh).toBe('侧立');
    expect(d.marginCm).toBeCloseTo(10);
  });
  it('两边各能放下薄边仍可能无法同时容纳整个截面', () => {
    expect(door(40, 40).status).toBe('BLOCKED');
  });
  it('门太矮不允许用最薄边穿过', () => {
    expect(door(120, 19).status).toBe('BLOCKED');
  });
  it('面内倾斜的非整数角可同时满足两轴净空', () => {
    const d = door(80, 85, item(160, 100, 10));
    expect(d.status).toBe('PASS');
    expect(d.doorwayDetail!.poseLabelZh).toContain('倾斜');
    expect(d.doorwayDetail!.widthMarginCm).toBeCloseTo(d.doorwayDetail!.heightMarginCm, 8);
  });
  it.each(['corridorBeforeCm', 'hallAfterCm'] as const)('%s 太短时需要借位复核', key => {
    const d = report({ ...sg, doorway: { ...sg.doorway, [key]: measure(60) } }).stages.DOORWAY;
    expect(d.status).toBe('REVIEW');
    expect(d.detailZh).toContain('直推');
  });
  it('属性：截面解析最大余量不低于逐度穷举，差值不超过角度离散误差', () => {
    const span = fc.integer({ min: 10, max: 150 });
    fc.assert(fc.property(span, span, span, span, (w, h, dw, dh) => {
      const result = door(dw, dh, item(160, w, h)).doorwayDetail!;
      const best = Math.min(result.widthMarginCm, result.heightMarginCm);
      let scan = -Infinity;
      for (let i = 0; i <= 90; i++) {
        const t = i * Math.PI / 180;
        scan = Math.max(scan, Math.min(dw - w * Math.cos(t) - h * Math.sin(t), dh - w * Math.sin(t) - h * Math.cos(t)));
      }
      expect(best).toBeGreaterThanOrEqual(scan - 1e-7);
      expect(best - scan).toBeLessThanOrEqual(Math.hypot(w, h) * Math.PI / 360 + 1e-7);
    }), { numRuns: 60 });
  });
});

describe('整桌、分箱与全程汇总', () => {
  it('140 款直角楼道平搬、侧立、拆腿对比独立于当前模式', () => {
    for (const mode of ['WHOLE_TABLE', 'SPLIT_CARTONS'] as const) {
      const r = evaluateFullRoute(small, sg, mode);
      expect(r.wholeFlatMarginCm).toBeCloseTo(-11.07, 2);
      expect(r.wholeSideMarginCm).toBeCloseTo(-7.53, 2);
      expect(r.wholeBestMarginCm).toBe(r.wholeSideMarginCm);
      expect(r.splitWorstMarginCm).toBeCloseTo(34.90, 2);
      expect(r.wholeOverallStatus).toBe('BLOCKED');
      expect(r.splitOverallStatus).toBe('PASS');
      expect(r.overallStatus).toBe(mode === 'WHOLE_TABLE' ? 'BLOCKED' : 'PASS');
    }
  });
  it('240 款梯门 88 cm：轿厢余量 0.23 cm，楼道仍差 2.58 cm，全程受阻', () => {
    const r = withLift({});
    expect(r.stages.ELEVATOR.marginCm).toBeCloseTo(0.23, 2);
    expect(r.stages.ELEVATOR.elevatorDetail?.doorWidthMarginCm).toBe(2);
    expect(r.stages.ELEVATOR.status).toBe('TIGHT');
    expect(r.stages.L_CORRIDOR.marginCm).toBeCloseTo(-2.58, 2);
    expect(r).toMatchObject({ overallStatus: 'BLOCKED', bottleneckScene: 'L_CORRIDOR',
      blockedScenes: ['L_CORRIDOR'], tightScenes: ['ELEVATOR'] });
  });
  it('梯门未放宽时同时列出两处受阻', () => {
    expect(withLift({ doorWidthCm: measure(85) }).blockedScenes).toEqual(['ELEVATOR', 'L_CORRIDOR']);
  });
  it('已知受阻不会因另一处待补测而消失', () => {
    expect(withLift({ doorWidthCm: measure(null) })).toMatchObject({
      overallStatus: 'BLOCKED', unknownScenes: ['ELEVATOR'], blockedScenes: ['L_CORRIDOR'],
    });
  });
  it('梯门高度受限时取实际穿门截面的缺口', () => {
    const r = evaluateFullRoute(small, { ...sg, elevator: { ...sg.elevator, doorHeightCm: measure(8) } }, 'SPLIT_CARTONS');
    expect(r.stages.ELEVATOR.marginCm).toBeCloseTo(-10);
    expect(r.stages.ELEVATOR.limitingItemZh).toContain('B 箱');
    expect(r.overallStatus).toBe('BLOCKED');
  });
  it.each(['STAIR', 'GROUND_FLOOR', 'ELEVATOR'] as const)('%s 只纳入选中的垂直通道', accessMode => {
    const r = report({ ...sg, accessMode, elevator: { ...sg.elevator, cabinHeightCm: measure(1) },
      stair: { ...sg.stair, lowerWidthCm: measure(1) } });
    expect(r.stages.STAIR.activeInRoute).toBe(accessMode === 'STAIR');
    expect(r.stages.ELEVATOR.activeInRoute).toBe(accessMode === 'ELEVATOR');
    expect(r.blockedScenes).toEqual(accessMode === 'GROUND_FLOOR' ? [] : [accessMode]);
    expect(r.overallStatus).toBe(accessMode === 'GROUND_FLOOR' ? 'PASS' : 'BLOCKED');
  });
  it('主档缺桌腿箱数据时不能只按桌面出具通过结论', () => {
    const cartons = [small.cartons[0], { ...small.cartons[1], outerDimensions: null }];
    const r = evaluateFullRoute({ ...small, cartons }, sg, 'SPLIT_CARTONS');
    expect(r.overallStatus).toBe('UNKNOWN');
    expect(r.splitWorstMarginCm).toBeNull();
    expect(r.stages.DOORWAY.missingFieldsZh[0]).toContain('B 箱');
  });
});

describe('直角楼道', () => {
  it('短厚件无法穿过比厚度窄的等宽直道', () => {
    const result = evaluateCorridorTurn('厚件', 40, 100, 75, BUILDING_PRESETS[0]);
    expect(result).toMatchObject({ status: 'BLOCKED', corridorWidthMarginCm: -5, firstCollisionAngleDeg: 0 });
  });
  it('属性：等宽通道取直道厚度与转角要求中较大者', () => {
    const span = fc.integer({ min: 5, max: 300 });
    fc.assert(fc.property(span, span, span, (w, a, b) => {
      const r = evaluateCorridorTurn('箱体', a, b, 70, { ...BUILDING_PRESETS[0], corridorWidth1Cm: w, corridorWidth2Cm: w });
      expect(r.corridorWidthMarginCm).toBeCloseTo(Math.min(w - b, w - (a + 2 * b) / Math.sqrt(8)), 9);
    }));
  });
  it('转角两侧都够宽时仍须核对最低立高', () => {
    const r = report({ ...sg, lCorridor: { ...sg.lCorridor,
      width1Cm: measure(120), width2Cm: measure(120), ceilingHeightCm: measure(19) } });
    expect(r.stages.L_CORRIDOR).toMatchObject({ status: 'BLOCKED', marginCm: -1 });
  });
  it.each(['START', 'CRITICAL', 'COLLISION'] as const)('不等宽的 %s 姿态来自同一解析解', inspectMode => {
    const lCorridor = { ...sg.lCorridor, inspectMode, width2Cm: measure(100) };
    const d = evaluateFullRoute(small, { ...sg, lCorridor }, 'WHOLE_TABLE').stages.L_CORRIDOR.corridorDetail!;
    expect(d.criticalAngleDeg).not.toBe(45);
    expect(d.firstCollisionAngleDeg).not.toBeNull();
    expect(d.poseAtAngle.angleDeg).toBeCloseTo(inspectMode === 'START' ? 5 :
      inspectMode === 'CRITICAL' ? d.criticalAngleDeg : d.firstCollisionAngleDeg!, 8);
  });
  it('没有碰撞时展示临界角', () => {
    const d = report({ ...sg, lCorridor: { ...sg.lCorridor, inspectMode: 'COLLISION' } }).stages.L_CORRIDOR.corridorDetail!;
    expect(d.firstCollisionAngleDeg).toBeNull();
    expect(d.poseAtAngle.angleDeg).toBeCloseTo(d.criticalAngleDeg);
  });
});

function polygonArea(points: readonly Point2D[]) {
  return Math.abs(points.reduce((acc, [x, y], i) => {
    const [u, v] = points[(i + 1) % points.length];
    return acc + (x + u) * (v - y) / 2;
  }, 0));
}

describe('丁字走廊有限墙体与连续转入', () => {
  it('主道、支路充足时证实连续转入，代表姿态无墙体干涉', () => {
    const r = turn({});
    expect(r.status).toBe('PASS');
    expect(r.tJunctionDetail).toMatchObject({ canTurnProved: true, overlapAreaCm2: 0, overlapRings: [] });
    expect(polygonArea(r.tJunctionDetail!.boxCorners)).toBeCloseTo(140 * 20);
  });
  it.each(['mainWidthCm', 'branchWidthCm', 'ceilingHeightCm'] as const)('%s 连最薄边都不足时直接受阻', key => {
    const r = turn({ [key]: measure(19) });
    expect(r.status).toBe('BLOCKED');
    expect(r.tJunctionDetail?.canTurnProved).toBe(false);
  });
  it('主道两端有限时箱体穿出端墙，差集面积等于箱体面积减去两块独立交集', () => {
    const r = turn({ leftRunCm: measure(30), rightRunCm: measure(30) });
    expect(r.status).toBe('BLOCKED');
    const d = r.tJunctionDetail!;
    const box: polygonClipping.Polygon = [d.boxCorners.map(([x, y]) => [x, y])];
    const inside = (x0: number, y0: number, x1: number, y1: number) =>
      polygonClipping.intersection(box, [[[x0, y0], [x1, y0], [x1, y1], [x0, y1]]])
        .reduce((sum, poly) => sum + polygonArea(poly[0]), 0);
    const expected = 2800 - inside(-30, 0, 30, 120) - inside(-60, -300, 60, 0);
    expect(expected).toBeGreaterThan(1000);
    expect(d.overlapAreaCm2).toBeCloseTo(expected, 7);
    expect(d.overlapRings.reduce((total, ring) => total + polygonArea(ring), 0)).toBeCloseTo(expected, 7);
  });
  it('支路末端墙与主道合计高度小于旋转对角线', () => {
    const r = turn({ branchDepthCm: measure(15) });
    expect(r.status).toBe('BLOCKED');
    expect(r.tJunctionDetail!.overlapAreaCm2).toBeGreaterThan(0);
  });
  it('45° 长边必撞内角，另一侧主道再长也无法借位', () => {
    const r = turn({ mainWidthCm: measure(55), branchWidthCm: measure(55) });
    expect(r.status).toBe('BLOCKED');
    expect(r.tJunctionDetail?.sampleAngleDeg).toBe(45);
    expect(r.tJunctionDetail!.overlapAreaCm2).toBeGreaterThan(100);
  });
  it('左侧太短时保留倒退复核，换到足够长的右侧可证实转入', () => {
    const left = turn({ leftRunCm: measure(40) });
    expect(left.status).toBe('REVIEW');
    expect(left.tJunctionDetail!.overlapAreaCm2).toBeGreaterThan(0);
    expect(turn({ leftRunCm: measure(40), entrySide: 'RIGHT' }).status).toBe('PASS');
  });
  it('支路不能完全容纳箱长时，单帧无碰撞也不能放行', () => {
    const r = turn({ branchDepthCm: measure(80) });
    expect(r.status).toBe('REVIEW');
    expect(r.tJunctionDetail).toMatchObject({ canTurnProved: false, overlapAreaCm2: 0 });
  });
  it('同一通道镜像入场时，最坏干涉面积不变', () => {
    const a = turn({ leftRunCm: measure(50) }).tJunctionDetail!;
    const b = turn({ entrySide: 'RIGHT', rightRunCm: measure(50) }).tJunctionDetail!;
    expect(a.overlapAreaCm2).toBeCloseTo(b.overlapAreaCm2, 6);
    expect(a.boxCorners.map(([x, y]) => [-x, y])).toEqual(b.boxCorners);
  });
  it('属性：可证实的路径在采样点之间也不越过内角或端墙', () => {
    const span = fc.integer({ min: 50, max: 180 });
    fc.assert(fc.property(span, span, span, (w, b, run) => {
      const r = turn({ mainWidthCm: measure(w), branchWidthCm: measure(b), leftRunCm: measure(run) });
      const d = r.tJunctionDetail!;
      if (!d.canTurnProved) {
        expect(['BLOCKED', 'REVIEW']).toContain(r.status);
        return;
      }
      // 由展示姿态的最右、最高点反推旋转时的两条外侧边界。
      const x = Math.max(...d.boxCorners.map(p => p[0]));
      const y = Math.max(...d.boxCorners.map(p => p[1]));
      for (let i = 0; i <= 360; i++) {
        const t = i * Math.PI / 720, c = Math.cos(t), s = Math.sin(t);
        if (x - 140 * c - 20 * s < -run || y - 140 * s - 20 * c < -300 ||
          y * c + (x + b / 2) * s < 140 * s * c + 20) throw new Error(`越墙角度 ${i / 4}°`);
      }
    }), { numRuns: 80 });
  });
});

describe('步梯斜率与转身平台', () => {
  it('踏步升高和进深为 3:4，垂直净空按 4/5 投影', () => {
    const d = stairs({ stepRiseCm: measure(18), stepRunCm: measure(24), headroomCm: measure(200) }).stairDetail!;
    expect(d.slopeDeg).toBeCloseTo(36.8699, 4);
    expect(d.normalHeadroomCm).toBeCloseTo(160);
    expect(d.headroomMarginCm).toBeCloseTo(160 - d.requiredNormalCm);
  });
  it.each(['lowerWidthCm', 'upperWidthCm', 'headroomCm'] as const)('%s 过小，平台再大也不能通过', key => {
    expect(stairs({ [key]: measure(19) }).status).toBe('BLOCKED');
  });
  it('横向、法向不能同时套用最薄边', () => {
    const r = stairs({ lowerWidthCm: measure(40), headroomCm: measure(40) });
    expect(r.status).toBe('BLOCKED');
  });
  it('净空偏低时可以用较宽一面横搬', () => {
    const r = stairs({ headroomCm: measure(40) });
    expect(r.stairDetail?.requiredNormalCm).toBe(20);
    expect(r.stairDetail?.widthMarginCm).toBe(40);
    expect(r.status).toBe('PASS');
  });
  it.each(['QUARTER_90', 'HALF_180'] as const)('%s 以平台短边与对角线作充分条件', turnType => {
    const r = stairs({ turnType, landingDepthCm: measure(150) });
    expect(r.status).toBe('PASS');
    expect(r.stairDetail?.diagonalCm).toBeCloseTo(Math.hypot(140, 20));
    expect(r.stairDetail?.pivotMarginCm).toBeCloseTo(150 - Math.hypot(140, 20));
    const tight = stairs({ turnType, landingDepthCm: measure(142) });
    expect(tight.status).toBe('TIGHT');
    const review = stairs({ turnType, landingDepthCm: measure(135) });
    expect(review.status).toBe('REVIEW');
    expect(review.detailZh).toContain('借用上下梯段');
  });
  it('直梯不强制原地转身', () => {
    const r = stairs({ turnType: 'STRAIGHT', landingDepthCm: measure(60) });
    expect(r.stairDetail!.pivotMarginCm).toBeLessThan(0);
    expect(r.status).toBe('PASS');
  });
});

describe('自定义实测口径', () => {
  it('裸件不加包装、不凭空拆箱', () => {
    const r = report(sg);
    expect(r.basisNoticeZh).toContain('当前按裸件尺寸测算，尚未包含运输外箱');
    expect(r.splitWorstMarginCm).toBeNull();
    expect(r.splitOverallStatus).toBeNull();
    expect(r.stages.ELEVATOR.elevatorDetail?.dimsCm).toEqual([140, 70, 20]);
  });
  it('单箱尺寸只用于运输，不凭空拆箱', () => {
    const r = report(sg, { ...board, measurementBasis: 'PACKED_SINGLE' });
    expect(r.stages.ELEVATOR.elevatorDetail?.dimsCm).toEqual([140, 70, 20]);
    expect(r.basisNoticeZh).toContain('含外箱单件');
    expect(r.splitOverallStatus).toBeNull();
  });
  it('缺少第二箱宽高时逐项提示，不用第一箱代替', () => {
    const r = evaluateFullRoute({ ...board, measurementBasis: 'SPLIT_CARTONS', secondBoxLengthCm: 150 }, sg, 'SPLIT_CARTONS');
    expect(r.overallStatus).toBe('UNKNOWN');
    expect(r.stages.L_CORRIDOR.missingFieldsZh).toEqual(['桌板第二箱宽度', '桌板第二箱高度']);
    expect(r.basisNoticeZh).toContain('第二箱');
    expect(r.splitWorstMarginCm).toBeNull();
  });
  it('分箱以实际受限箱为准，整桌尺寸仍未知', () => {
    const r = evaluateFullRoute({ ...board, measurementBasis: 'SPLIT_CARTONS',
      secondBoxLengthCm: 180, secondBoxWidthCm: 90, secondBoxHeightCm: 85 }, sg, 'SPLIT_CARTONS');
    expect(r.wholeBestMarginCm).toBeNull();
    expect(r.wholeOverallStatus).toBe('UNKNOWN');
    expect(r.stages.DOORWAY).toMatchObject({ status: 'BLOCKED', limitingItemZh: '桌板第二箱' });
    expect(r.splitOverallStatus).toBe('BLOCKED');
  });
  it('第一箱的直推复核不能覆盖第二箱的门宽硬缺口', () => {
    const r = evaluateFullRoute({ ...board, measurementBasis: 'SPLIT_CARTONS',
      secondBoxLengthCm: 90, secondBoxWidthCm: 90, secondBoxHeightCm: 90 },
    { ...sg, doorway: { ...sg.doorway, corridorBeforeCm: measure(40) } }, 'SPLIT_CARTONS');
    expect(r.stages.DOORWAY).toMatchObject({ status: 'BLOCKED', limitingItemZh: '桌板第二箱', marginCm: -8 });
  });
  it('裸件长宽缺失时不可借用任何主档', () => {
    const r = report(sg, { ...board, lengthCm: null, widthCm: -1 });
    expect(r.stages.ELEVATOR.missingFieldsZh).toEqual(['桌板长度', '桌板宽度']);
    expect(r.overallStatus).toBe('UNKNOWN');
    expect(r.wholeFlatMarginCm).toBeNull();
  });
});

describe('逐字段保守边界与误差隔离', () => {
  it.each([
    ['doorWidthCm', 88, 3], ['doorHeightCm', 205, 198], ['cabinDepthCm', 140, 1],
    ['cabinWidthCm', 145, 60], ['cabinHeightCm', 220, 1],
  ] as const)('电梯 %s 取下界再求解，原本偏紧的姿态不再有保证', (key, value, error) => {
    const raw = withLift({});
    const safe = withLift({ [key]: measure(value, error) });
    const exact = withLift({ [key]: measure(value - error) });
    expect(safe.stages.ELEVATOR.status).toBe('REVIEW');
    expect(safe.stages.ELEVATOR.marginCm).toBe(raw.stages.ELEVATOR.marginCm);
    expect(safe.stages.ELEVATOR.safeMarginCm).toBeCloseTo(exact.stages.ELEVATOR.marginCm!, 8);
    expect(safe.stages.ELEVATOR.safeMarginCm).toBeLessThan(0);
    expect(safe.stages.L_CORRIDOR).toEqual(raw.stages.L_CORRIDOR);
  });
  it('宽裕的门高误差不直接扣减轿厢仅有的 0.23 cm 余量', () => {
    const lift = withLift({ doorHeightCm: measure(205, 10) }).stages.ELEVATOR;
    expect(lift.status).toBe('TIGHT');
    expect(lift.safeMarginCm).toBeCloseTo(0.23, 2);
  });
  it('轿厢进深减小 1 cm 时，联合余量缺口不应大于这 1 cm', () => {
    const lift = withLift({ cabinDepthCm: measure(140, 1) }).stages.ELEVATOR;
    expect(lift.safeMarginCm).toBeLessThan(0);
    expect(lift.safeMarginCm).toBeGreaterThan(-1);
  });
  it('测量误差恰好用尽旋转余量时，区别于已知净尺寸恰好贴边', () => {
    const diameter = Math.hypot(140, 20);
    expect(stairs({ landingDepthCm: measure(diameter) }).status).toBe('TIGHT');
    expect(stairs({ landingDepthCm: measure(diameter + 3, 3) }).status).toBe('REVIEW');
  });
  it('门洞宽高和进深分别取下界，进深不足只要求复核', () => {
    const d = report({ ...sg, doorway: { widthCm: measure(45, 5), heightCm: measure(100, 5),
      corridorBeforeCm: measure(150, 12), hallAfterCm: measure(260, 30) } }).stages.DOORWAY;
    expect(d).toMatchObject({ status: 'REVIEW', marginCm: 10, safeMarginCm: -2 });
  });
  it('楼道两侧误差不相等时对缩窄后的非对称转角重新求解', () => {
    const lCorridor = { ...sg.lCorridor, width1Cm: measure(95, 2), width2Cm: measure(95, 10) };
    const r = report({ ...sg, lCorridor }).stages.L_CORRIDOR;
    const expected = evaluateCorridorTurn('桌板', 140, 20, 70,
      { ...BUILDING_PRESETS[0], corridorWidth1Cm: 93, corridorWidth2Cm: 85 });
    expect(r.safeMarginCm).toBeCloseTo(expected.corridorWidthMarginCm, 7);
    expect(r.safeMarginCm).toBeGreaterThan(r.marginCm! - 10);
  });
  it('步高取上界，踏步进深和垂直净空取下界', () => {
    const r = stairs({ stepRiseCm: measure(18, 2), stepRunCm: measure(24, 4),
      headroomCm: measure(100, 10), turnType: 'STRAIGHT' }, item(140, 70, 70));
    expect(r.status).toBe('REVIEW');
    expect(r.marginCm).toBeCloseTo(10);
    expect(r.safeMarginCm).toBeCloseTo(90 / Math.SQRT2 - 70);
  });
  it('丁字走廊单侧长度误差会失去转入保证', () => {
    const r = turn({ leftRunCm: measure(100, 30) });
    expect(r.tJunctionDetail?.canTurnProved).toBe(true);
    expect(r.status).toBe('REVIEW');
    expect(r.safeMarginCm).toBeLessThan(0);
  });
  it('误差超过测量值时不能产生非有限值或通过结论', () => {
    const r = withLift({ cabinDepthCm: measure(140, 200) }).stages.ELEVATOR;
    expect(r.status).toBe('REVIEW');
    expect(Number.isFinite(r.safeMarginCm)).toBe(true);
  });
  it('无效负误差不允许反向扩大净宽', () => {
    const r = withLift({ doorWidthCm: measure(88, -2) }).stages.ELEVATOR;
    expect(r.status).toBe('UNKNOWN');
    expect(r.missingFieldsZh).toEqual(['梯门净宽']);
  });
  it('逐项注入误差时，其他四个场景的余量、状态与图形数据完全不变', () => {
    const scenes = {
      doorway: 'DOORWAY', elevator: 'ELEVATOR', lCorridor: 'L_CORRIDOR',
      tJunction: 'T_JUNCTION', stair: 'STAIR',
    } as const;
    const before = report(sg);
    for (const group of Object.keys(scenes) as (keyof typeof scenes)[]) {
      for (const [key, field] of Object.entries(sg[group])) {
        if (typeof field === 'string') continue;
        const after = report({ ...sg, [group]: { ...sg[group], [key]: measure(field.valueCm, 15) } });
        const local = after.stages[scenes[group]];
        expect(local.safeMarginCm!, key).toBeLessThanOrEqual(local.marginCm!);
        for (const id of Object.keys(before.stages) as SceneId[]) {
          if (id !== scenes[group]) expect(after.stages[id], `${group}.${key} → ${id}`).toEqual(before.stages[id]);
        }
      }
    }
  });
  it('属性：一层路线不受任意电梯、梯段尺寸与误差影响', () => {
    const span = fc.integer({ min: 1, max: 300 });
    fc.assert(fc.property(span, span, span, (width, headroom, error) => {
      const r = report({ ...sg, accessMode: 'GROUND_FLOOR',
        elevator: { ...sg.elevator, doorWidthCm: measure(width, error) },
        stair: { ...sg.stair, headroomCm: measure(headroom, error) } });
      expect(r).toMatchObject({ overallStatus: 'PASS', blockedScenes: [], reviewScenes: [], tightScenes: [] });
    }), { numRuns: 40 });
  });

  it('直梯不要求填写平台宽高，T字走廊升高净高单调不退化，跨零误差判待复核，汇总余量取真实瓶颈', () => {
    // 1. STRAIGHT stair does not mark missing landing as UNKNOWN
    const straightNoLanding = stairs({ turnType: 'STRAIGHT', landingWidthCm: measure(null), landingDepthCm: measure(null) });
    expect(straightNoLanding.status).toBe('PASS');
    expect(straightNoLanding.missingFieldsZh).toEqual([]);

    // 2. T-junction monotonicity across ceiling = mid boundary (79.9 -> 80.0 cm)
    const bigBox = item(110, 80, 20);
    const t79 = turn({ mainWidthCm: measure(160), branchWidthCm: measure(160), ceilingHeightCm: measure(79.9) }, bigBox);
    const t80 = turn({ mainWidthCm: measure(160), branchWidthCm: measure(160), ceilingHeightCm: measure(80.0) }, bigBox);
    expect(t79.status).toBe('PASS');
    expect(t80.status).toBe('PASS');
    expect(t80.marginCm!).toBeGreaterThanOrEqual(t79.marginCm! - 1e-6);

    // 3. Straddling measurement uncertainty (74 ± 3 cm vs 75 cm cargo -> REVIEW, not hard BLOCKED; 70 ± 3 -> BLOCKED)
    const straddle = report({
      ...sg,
      doorway: { ...sg.doorway, widthCm: measure(74, 3), heightCm: measure(210) },
    }, item(120, 75, 75)).stages.DOORWAY;
    expect(straddle.status).toBe('REVIEW');
    const clearBlock = report({
      ...sg,
      doorway: { ...sg.doorway, widthCm: measure(70, 3), heightCm: measure(210) },
    }, item(120, 75, 75)).stages.DOORWAY;
    expect(clearBlock.status).toBe('BLOCKED');

    // 4. splitWorstMarginCm tracks true active route bottleneck (ELEVATOR), not hardcoded L_CORRIDOR
    const liftBottleneck = evaluateFullRoute(small, {
      ...sg,
      elevator: { ...sg.elevator, doorWidthCm: measure(10) },
    }, 'SPLIT_CARTONS');
    expect(liftBottleneck.bottleneckScene).toBe('ELEVATOR');
    expect(liftBottleneck.splitWorstMarginCm!).toBeLessThan(0);

    // 5. Verified single-carton product uses carton outerDimensions instead of bare finished size
    const singleBoxMaster = parseImportedCatalogJson(JSON.stringify([{
      sku: 'TEST-SINGLE-VERIFIED',
      designNameZh: '已核验单箱实木椅',
      lengthCm: 60, widthCm: 55, heightCm: 80,
      detachableLegs: false,
      packagingStatus: 'VERIFIED',
      cartons: [{ id: 'A', labelZh: 'A 箱 · 整椅', lengthCm: 72, widthCm: 66, heightCm: 92, weightKg: 12 }],
    }])).masters[0]!;
    const singleReport = evaluateFullRoute(singleBoxMaster, {
      ...sg,
      doorway: { ...sg.doorway, widthCm: measure(60), heightCm: measure(210) },
    }, 'WHOLE_TABLE');
    expect(singleReport.stages.DOORWAY.status).toBe('BLOCKED');
    expect(singleReport.stages.DOORWAY.limitingItemZh).toContain('A 箱');
  });
});
