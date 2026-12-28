import polygonClipping from 'polygon-clipping';
import type {
  BuildingPathParams, CorridorTurnEvaluation, ElevatorEntryEvaluation, FurnitureMaster,
  MarketGateEvaluation, Point2D, RouteFitSummary,
} from '../types';
import { axes } from './presets';

const POLY_GRID_SCALE = 1000;

function toClosedRing(poly: readonly Point2D[], quantize = false): [number, number][] {
  if (poly.length < 3) return [];
  const ring: [number, number][] = poly.map(([x, y]) =>
    quantize ? [Math.round(x * POLY_GRID_SCALE), Math.round(y * POLY_GRID_SCALE)] : [x, y],
  );
  const [fx, fy] = ring[0]!;
  const [lx, ly] = ring[ring.length - 1]!;
  if (fx !== lx || fy !== ly) ring.push([fx, fy]);
  return ring;
}

/**
 * Independent 2D boolean polygon intersection via `mfogel/polygon-clipping` (Martinez-Rueda-Feito).
 * Computes exact overlap polygons & total interference area between the furniture OBB and inner corner wall.
 */
export function computeWallOverlapViaPolygonClipping(
  corners: readonly Point2D[],
  w1: number,
  w2: number,
): { readonly rings: readonly (readonly Point2D[])[]; readonly areaCm2: number } {
  const itemRing = toClosedRing(corners);
  if (itemRing.length < 4) return { rings: [], areaCm2: 0 };
  const extent = Math.max(w1, w2) + 2000;
  const innerWallRing: [number, number][] = [
    [w2, w1],
    [extent, w1],
    [extent, extent],
    [w2, extent],
    [w2, w1],
  ];
  try {
    const clipped = polygonClipping.intersection([itemRing], [innerWallRing]);
    const rings: Point2D[][] = [];
    let totalArea = 0;
    for (const poly of clipped) {
      const outer = poly[0];
      if (!outer || outer.length < 4) continue;
      const pts: Point2D[] = outer.slice(0, -1).map(([x, y]) => [x, y]);
      rings.push(pts);
      totalArea += area(pts);
    }
    return { rings, areaCm2: totalArea };
  } catch {
    const fallback = clip(clip(corners, 0, w2), 1, w1);
    const a = area(fallback);
    return a > eps ? { rings: [fallback], areaCm2: a } : { rings: [], areaCm2: 0 };
  }
}

/**
 * Exact 2D swept-path union polygon across all turning poses via `mfogel/polygon-clipping`.
 * Quantizes coordinates onto a 0.001 cm integer grid and reduces pairwise to avoid
 * floating-point collinear ring degeneracies in Martinez-Rueda-Feito sweep lines.
 */
export function computeSweptEnvelopeRings(
  sweptPolygons: readonly (readonly Point2D[])[],
): readonly (readonly Point2D[])[] {
  const valid = sweptPolygons.map((p) => toClosedRing(p, true)).filter((r) => r.length >= 4);
  if (valid.length === 0) return [];
  try {
    let acc: polygonClipping.MultiPolygon = [[valid[0]!]];
    for (let i = 1; i < valid.length; i++) {
      acc = polygonClipping.union(acc, [[valid[i]!]]);
    }
    return acc
      .map((poly) => poly[0])
      .filter((ring): ring is [number, number][] => Boolean(ring && ring.length >= 4))
      .map((ring) =>
        ring.slice(0, -1).map(([x, y]): Point2D => [x / POLY_GRID_SCALE, y / POLY_GRID_SCALE]),
      );
  } catch {
    return sweptPolygons;
  }
}

const rad = Math.PI / 180;
const halfPi = Math.PI / 2;
const eps = 1e-8;
type Quad = CorridorTurnEvaluation['poseAtAngle']['corners'];
type Dims = ElevatorEntryEvaluation['dimsCm'];

function status(margin: number, uncertainty: number): CorridorTurnEvaluation['status'] {
  return margin < -eps ? 'BLOCKED' : margin <= eps ? 'TOUCH' : margin <= uncertainty ? 'REVIEW' : 'PASS';
}

function minimum(f: (t: number) => number, lo: number, hi: number) {
  const k = (Math.sqrt(5) - 1) / 2;
  for (let i = 0; i < 70; i++) {
    const l = hi - k * (hi - lo), r = lo + k * (hi - lo);
    if (f(l) < f(r)) hi = r;
    else lo = l;
  }
  return (lo + hi) / 2;
}

export function rectangle(a: number, b: number, t: number): Quad {
  const s = Math.sin(t), c = Math.cos(t);
  return [[0, a * s], [a * c, 0], [a * c + b * s, b * c], [b * s, a * s + b * c]];
}

function clip(poly: readonly Point2D[], axis: 0 | 1, bound: number): Point2D[] {
  const out: Point2D[] = [];
  let prev = poly[poly.length - 1];
  for (const p of poly) {
    if ((prev[axis] >= bound) !== (p[axis] >= bound)) {
      const r = (bound - prev[axis]) / (p[axis] - prev[axis]);
      out.push([prev[0] + r * (p[0] - prev[0]), prev[1] + r * (p[1] - prev[1])]);
    }
    if (p[axis] >= bound) out.push(p);
    prev = p;
  }
  return out;
}

export function area(poly: readonly Point2D[]) {
  return Math.abs(poly.reduce((sum, p, i) => {
    const q = poly[(i + 1) % poly.length];
    return sum + p[0] * q[1] - p[1] * q[0];
  }, 0)) / 2;
}

export function evaluateCorridorTurn(itemLabelZh: string, lengthCm: number, thicknessCm: number,
  heightCm: number, path: BuildingPathParams, angleDeg = 45): CorridorTurnEvaluation {
  const { corridorWidth1Cm: w1, corridorWidth2Cm: w2, measurementUncertaintyCm, secondaryUncertaintyCm } = path;
  const effUncertainty = Math.max(measurementUncertaintyCm, secondaryUncertaintyCm ?? 0);
  const a = lengthCm, b = thicknessCm;
  const limit = (t: number) => (w1 * Math.cos(t) + w2 * Math.sin(t) - b) / (Math.sin(t) * Math.cos(t));
  const gap = (t: number) => w1 * Math.cos(t) + w2 * Math.sin(t) - a * Math.sin(t) * Math.cos(t) - b;
  const critical = w1 === w2 ? Math.PI / 4 : minimum(limit, 0.01, halfPi - 0.01);
  const maxAllowedLengthCm = w1 === w2 ? 2 * Math.SQRT2 * w1 - 2 * b : limit(critical);
  // 两侧各减去同一净宽，直到某个角度的内侧长边恰好碰到墙角。
  const reserve = (t: number) => gap(t) / (Math.sin(t) + Math.cos(t));
  const tightest = w1 === w2 ? critical : minimum(reserve, 0, halfPi);
  const margin = w1 === w2 ? w1 - Math.max(b, (a + 2 * b) / (2 * Math.SQRT2))
    : Math.min(reserve(tightest), w1 - b, w2 - b);
  let firstCollisionAngleDeg: number | null = null;
  if (margin < -eps) {
    let lo = 0, hi = tightest;
    for (let i = 0; i < 60; i++) {
      const t = (lo + hi) / 2;
      if (gap(t) >= 0) lo = t;
      else hi = t;
    }
    firstCollisionAngleDeg = gap(0) <= 0 ? 0 : hi / rad;
  }
  const theta = Math.max(0, Math.min(90, angleDeg)) * rad;
  const corners = rectangle(a, b, theta);
  const polygon = clip(clip(corners, 0, w2), 1, w1);
  const collisionAreaCm2 = area(polygon);
  return {
    itemLabelZh, lengthCm, thicknessCm, heightCm, status: status(margin, effUncertainty),
    criticalAngleDeg: critical / rad, maxAllowedLengthCm, lengthMarginCm: maxAllowedLengthCm - a,
    corridorWidthMarginCm: margin, firstCollisionAngleDeg,
    poseAtAngle: { angleDeg: theta / rad, corners, collisionPolygon: collisionAreaCm2 > eps ? polygon : [],
      collisionAreaCm2, gapCm: gap(theta) },
    sweptEnvelopePolygons: Array.from({ length: 19 }, (_, i) => rectangle(a, b, i * 5 * rad)),
  };
}

// 在一个旋转平面内，以 0.5° 网格扫描 + 局部黄金分割求极大值 + 解析临界点覆盖，
// 确保所有单轴旋转姿态的轿厢与过门联合余量关于门洞/轿厢尺寸严格单调不减。
function elevatorPoses(dims: Dims, p: BuildingPathParams) {
  const capacity = [p.cabinWidthCm, p.cabinDepthCm, p.cabinHeightCm];
  const door = [p.elevatorDoorWidthCm, Infinity, p.elevatorDoorHeightCm];
  type Pose = {
    fixed: number;
    t: number;
    extent: number[];
    width: number;
    height: number;
    cabin: number;
    headroom: number;
    margin: number;
  };
  const poses: Pose[] = [];
  const stepRad = 0.5 * rad;
  const gridCount = 180;
  const phi = (Math.sqrt(5) - 1) / 2;

  const maximizeInBracket = (
    evalObjective: (t: number) => number,
    loInit: number,
    hiInit: number,
  ): number => {
    let lo = Math.max(0, loInit);
    let hi = Math.min(halfPi, hiInit);
    for (let iter = 0; iter < 32; iter++) {
      const l = hi - phi * (hi - lo);
      const r = lo + phi * (hi - lo);
      if (evalObjective(l) > evalObjective(r)) hi = r;
      else lo = l;
    }
    return (lo + hi) / 2;
  };

  for (const fixed of [0, 1, 2]) {
    const [i, j] = [[1, 2], [0, 2], [0, 1]][fixed];
    for (let k = 0; k < 3; k++) {
      const [long, short] = dims.filter((_, n) => n !== k);
      const radius = Math.hypot(long, short);

      function pose(t: number): Pose {
        const s = Math.sin(t), c = Math.cos(t);
        const extent = [0, 0, 0];
        extent[fixed] = dims[k];
        extent[i] = long * s + short * c;
        extent[j] = long * c + short * s;
        const width = fixed === 2 ? Math.min(long / Math.max(s, 1e-12), short / Math.max(c, 1e-12)) : extent[0];
        const height = fixed === 0 ? Math.min(long / Math.max(c, 1e-12), short / Math.max(s, 1e-12)) : extent[2];
        const cabin = Math.min(capacity[0] - extent[0], capacity[1] - extent[1], capacity[2] - extent[2]);
        const headroom = door[2] - height;
        return { fixed, t, extent, width, height, cabin, headroom, margin: Math.min(cabin, headroom, door[0] - width) };
      }

      // 1. 解析特征点与可行域端点
      const angles: number[] = [0, halfPi];
      for (const axis of [i, j]) {
        const a = axis === i ? long : short, b = axis === i ? short : long;
        const phase = Math.atan2(a, b);
        for (const cap of [capacity[axis], door[axis]]) {
          if (cap < radius) {
            const delta = Math.acos(cap / radius);
            angles.push(phase - delta, phase + delta);
          }
        }
        if (fixed !== 1 && axis !== 1) {
          if (door[axis] >= a) angles.push(Math.asin(a / door[axis]));
          if (door[axis] >= b) angles.push(Math.acos(b / door[axis]));
        }
      }
      if (long > short) {
        const delta = (capacity[i] - capacity[j]) / ((long - short) * Math.SQRT2);
        if (Math.abs(delta) <= 1) angles.push(Math.PI / 4 + Math.asin(delta));
      }

      // 2. 0.5° 均匀稠密扫描
      const grid: Pose[] = [];
      for (let g = 0; g <= gridCount; g++) {
        const pCur = pose(g * stepRad);
        grid.push(pCur);
        poses.push(pCur);
      }

      // 3. 对三个单调目标（联合余量、轿厢静态余量、门高余量）及可行穿门最窄宽度的局部极值做黄金分割精修
      const refinePeak = (fn: (o: Pose) => number, objective: (t: number) => number) => {
        let bestIdx = 0;
        let bestVal = -Infinity;
        for (let g = 0; g <= gridCount; g++) {
          const v = fn(grid[g]!);
          if (v > bestVal) {
            bestVal = v;
            bestIdx = g;
          }
          if (g > 0 && g < gridCount && v >= fn(grid[g - 1]!) && v >= fn(grid[g + 1]!)) {
            const tStar = maximizeInBracket(objective, (g - 1) * stepRad, (g + 1) * stepRad);
            poses.push(pose(tStar));
          }
        }
        const tBest = maximizeInBracket(objective, (bestIdx - 1) * stepRad, (bestIdx + 1) * stepRad);
        poses.push(pose(tBest));
      };

      refinePeak((o) => o.margin, (t) => pose(t).margin);
      refinePeak((o) => o.cabin, (t) => pose(t).cabin);
      refinePeak((o) => o.headroom, (t) => pose(t).headroom);
      // 约束在轿厢与门高可行域内最小化穿门宽度
      refinePeak(
        (o) => (o.cabin >= -eps && o.headroom >= -eps ? -o.width : -1e6 + Math.min(o.cabin, o.headroom)),
        (t) => {
          const o = pose(t);
          return o.cabin >= -eps && o.headroom >= -eps ? -o.width : -1e6 + Math.min(o.cabin, o.headroom);
        },
      );

      for (const t of angles) {
        if (t >= 0 && t <= halfPi) poses.push(pose(t));
      }
    }
  }
  return poses;
}

// 两套路线汇总共用穿门解；同一姿态的门高余量不能从最小门宽反推。
export function solveElevator(itemLabelZh: string, dimsCm: Dims, path: BuildingPathParams) {
  const [l, w, h] = [...dimsCm].sort((a, b) => b - a);
  const poses = elevatorPoses([l, w, h], path);
  const fits = poses.filter(o => o.cabin >= -eps);
  const entry = fits.filter(o => o.headroom >= -eps);
  const candidates = entry.length ? entry : fits.length ? fits : poses;
  const minWidth = Math.min(...candidates.map(o => o.width));
  const doorMargin = path.elevatorDoorWidthCm - minWidth;
  const best = candidates.reduce((a, b) => {
    const diff = !fits.length ? b.cabin - a.cabin : !entry.length ? b.headroom - a.headroom : b.margin - a.margin;
    if (Math.abs(diff) > eps) return diff > 0 ? b : a;
    return b.cabin > a.cabin + eps ? b : a;
  });
  const tilt = Math.round(best.t / rad * 10) / 10;
  const s = Math.sin(best.t), c = Math.cos(best.t);
  const thinDepth = l * s + w * c, thinHeight = l * c + w * s;
  const { cabinDepthCm: cd, cabinHeightCm: ch, elevatorDoorWidthCm: dw } = path;
  const cabinStaticMarginCm = Math.max(...candidates.map(o => o.cabin));
  const depthUsedCm = best.extent[1];
  const heightUsedCm = best.extent[2];
  const depthUncertainty = path.secondaryUncertaintyCm ?? path.measurementUncertaintyCm;
  const depthSafeSlack = (cd - depthUsedCm) - depthUncertainty;
  const doorClearance = Math.min(dw - best.width, best.headroom);
  const margin = Math.min(best.cabin, doorClearance);
  const rawStatus = status(margin, path.measurementUncertaintyCm);
  const evalStatus: ElevatorEntryEvaluation['status'] =
    rawStatus === 'PASS' && depthSafeSlack <= eps ? 'REVIEW' : rawStatus;
  const pose = ['绕宽轴向轿厢深处倾斜', '在门面内旋转', '水平转向'][best.fixed];
  const explanationZh = !fits.length ? '各正交和单轴倾斜姿态均超出轿厢。'
    : !entry.length ? `门洞高度不足，截面至少需要 ${best.height.toFixed(2)} cm。`
    : `轿厢可容，连续穿门所需最小净宽 ${minWidth.toFixed(2)} cm，门宽${doorMargin < -eps ? '缺' : '余'} ${Math.abs(doorMargin).toFixed(2)} cm。`;
  const lower = (n: number) => (Math.floor(n * 10) / 10).toFixed(1);
  let thinEdgeTowardsDoorNoteZh = `${h} cm 薄边朝门，${w} cm 宽面转入深高平面，${tilt}° 时至少需 ` +
    `${lower(thinDepth)} × ${lower(thinHeight)} cm，${thinDepth > cd || thinHeight > ch ? '超出' : '未超出'}轿厢 ${cd} × ${ch} cm。`;
  if (best.fixed === 0 && best.width === w && h <= dw && dw < w) {
    const roll = Math.atan2(h, w) + Math.acos(dw / Math.hypot(w, h));
    const rolledHeight = l * c + (w * Math.sin(roll) + h * Math.cos(roll)) * s;
    thinEdgeTowardsDoorNoteZh += `绕长轴滚转至投影宽 ${dw} cm，高度${rolledHeight > ch ? '超限，' : ''}达 ${rolledHeight.toFixed(1)} cm。`;
  }
  const evaluation: ElevatorEntryEvaluation = {
    itemLabelZh, dimsCm: [l, w, h], status: evalStatus,
    cabinStaticFits: !!fits.length, cabinStaticTiltDeg: fits.length ? best.t / rad : null,
    cabinStaticMarginCm, cabinDepthExtentCm: depthUsedCm,
    cabinHeightExtentCm: heightUsedCm, minRequiredDoorWidthCm: minWidth,
    doorWidthMarginCm: dw - minWidth, recommendedPoseZh: fits.length ? `${pose} ${tilt}°` : '请复核搬运路线',
    explanationZh, thinEdgeTowardsDoorNoteZh,
  };
  // 联合余量全局取所有姿态的最大值，确保关于门洞与轿厢任意尺寸严格单调不减。
  const jointMargin = Math.max(...poses.map(p => p.margin));
  return { evaluation, doorClearance, jointMargin };
}

export function evaluateElevatorEntry(itemLabelZh: string, dimsCm: Dims, path: BuildingPathParams): ElevatorEntryEvaluation {
  return solveElevator(itemLabelZh, dimsCm, path).evaluation;
}

type Mode = RouteFitSummary['mode'];
type Stage = RouteFitSummary['bottleneckStage'];
type Action = RouteFitSummary['ctaAction'];

function route(master: FurnitureMaster, path: BuildingPathParams, mode: Mode, angleDeg: number) {
  const split = mode === 'SPLIT_CARTONS';
  const items = split ? master.cartons.flatMap(c => c.outerDimensions ? [{ label: c.labelZh, dims: c.outerDimensions }] : [])
    : [{ label: '整桌', dims: master.finished }];
  const corridorEvaluations: CorridorTurnEvaluation[] = [];
  const elevatorEvaluations: ElevatorEntryEvaluation[] = [];
  const checks: { stage: Stage; margin: number; safe: number }[] = [];
  const missing = split && (!master.detachableLegs || !items.length || items.length !== master.cartons.length);
  const uPrimary = path.measurementUncertaintyCm;
  const uSecondary = path.secondaryUncertaintyCm ?? uPrimary;
  const uCorridor = Math.max(uPrimary, path.secondaryUncertaintyCm ?? 0);
  for (const item of items) {
    const [a, b, c] = axes(item.dims).map(n => n / 10);
    const { evaluation: lift, doorClearance } = solveElevator(item.label, [a, b, c], path);
    elevatorEvaluations.push(lift);
    const [length, mid, thin] = lift.dimsCm;
    const turns = split ? [evaluateCorridorTurn(item.label, length, thin, mid, path, angleDeg)]
      : [evaluateCorridorTurn('整桌平放', a, b, c, path, angleDeg), evaluateCorridorTurn('整桌侧立', a, c, b, path, angleDeg)];
    corridorEvaluations.push(...turns);
    const bestCorridorMargin = Math.max(...turns.map(t => t.corridorWidthMarginCm));
    const cabinDepthSafe = (path.cabinDepthCm - lift.cabinDepthExtentCm) - uSecondary;
    checks.push(
      { stage: 'ELEVATOR_CABIN', margin: lift.cabinStaticMarginCm, safe: Math.min(lift.cabinStaticMarginCm - uPrimary, cabinDepthSafe) },
      { stage: 'ELEVATOR_DOOR', margin: doorClearance, safe: doorClearance - uPrimary },
      { stage: 'L_CORRIDOR', margin: bestCorridorMargin, safe: bestCorridorMargin - uCorridor },
      { stage: 'ROOM_DOOR', margin: path.roomDoorWidthCm - thin, safe: path.roomDoorWidthCm - thin - uPrimary },
    );
  }
  const worst = checks.reduce((a, b) => b.margin < a.margin ? b : a, { stage: 'NONE' as Stage, margin: Infinity, safe: Infinity });
  const worstSafe = checks.reduce((a, b) => b.safe < a.safe ? b : a, { stage: 'NONE' as Stage, margin: Infinity, safe: Infinity });
  const worstWidthMarginCm = checks.length ? worst.margin : 0;
  const safeMarginCm = checks.length ? worstSafe.safe : 0;
  const bottleneckStage = worst.margin < -eps ? worst.stage : worstSafe.stage;
  const overallStatus: RouteFitSummary['overallStatus'] = worstWidthMarginCm < -eps ? 'BLOCKED'
    : missing || safeMarginCm <= eps ? 'REVIEW' : safeMarginCm < 3 ? 'WARN_TIGHT' : 'PASS';
  return { mode, overallStatus, bottleneckStage, worstWidthMarginCm, safeMarginCm,
    corridorEvaluations, elevatorEvaluations };
}

function deliveryDecision(state: RouteFitSummary['overallStatus']): RouteFitSummary['deliveryDecision'] {
  // 演示分组，待接入门店真实送装记录；复核后按避免一次退改的收益上限估算。
  const [sampleOrders, historicalSuccessCount] = {
    BLOCKED: [20, 2], REVIEW: [30, 20], WARN_TIGHT: [50, 44], PASS: [100, 98],
  }[state];
  const smoothedSuccessRate = (historicalSuccessCount + 1) / (sampleOrders + 2);
  const failureCostSgd = 180, preCheckCostSgd = 12;
  const expectedLossWithoutCheckSgd = failureCostSgd * (1 - smoothedSuccessRate);
  return {
    cohortLabelZh: `送装样本（模拟）· ${state}`, sampleOrders, historicalSuccessCount, smoothedSuccessRate,
    failureCostSgd, preCheckCostSgd, expectedLossWithoutCheckSgd, expectedLossWithCheckSgd: preCheckCostSgd,
    netSavingPerOrderSgd: expectedLossWithoutCheckSgd - preCheckCostSgd, triggerPreConfirmTicket: state !== 'PASS',
    ticketReasonZh: { BLOCKED: '当前搬运路径受阻，需复核替代方案。', REVIEW: '净余量不足以覆盖测量误差，请实测。',
      WARN_TIGHT: '安全余量不足 3 cm，请配送主管预确认。', PASS: '安全余量充足。' }[state],
  };
}

export function evaluateRouteFit(master: FurnitureMaster, path: BuildingPathParams, mode: Mode,
  gate: MarketGateEvaluation, angleDeg = 45): RouteFitSummary {
  const result = route(master, path, mode, angleDeg);
  const blocked = result.overallStatus === 'BLOCKED' || result.overallStatus === 'REVIEW';
  const split = blocked && mode === 'WHOLE_TABLE' && master.detachableLegs &&
    ['PASS', 'WARN_TIGHT'].includes(route(master, path, 'SPLIT_CARTONS', angleDeg).overallStatus);
  const local = (cn: string, sg: string, th: string, my: string) => ({ CN: cn, SG: sg, TH: th, MY: my })[gate.market];
  let ctaAction: Action;
  if (!gate.publishAllowed || master.approval !== 'APPROVED') {
    ctaAction = { kind: 'BLOCKED_BY_COMPLIANCE', labelZh: '暂不可购买',
      labelLocal: local('暂不可购买', 'Under review', 'กำลังตรวจสอบ', 'Dalam semakan'), subNoteZh: '商品需通过审校后上架。' };
  } else if (gate.requiresZoneInquiry) {
    ctaAction = { kind: 'CONFIRM_DELIVERY_ZONE', labelZh: '确认配送分区',
      labelLocal: local('确认配送分区', 'Check delivery zone', 'ตรวจสอบพื้นที่จัดส่ง', 'Semak zon penghantaran'),
      subNoteZh: '提供邮编，确认运费与售后范围。' };
  } else if (split) {
    ctaAction = { kind: 'ADD_SPLIT_CARTONS', labelZh: '拆腿分箱加入购物车',
      labelLocal: local('拆腿分箱加入购物车', 'Add split cartons', 'แยกกล่องใส่รถเข็น', 'Tambah dalam kotak berasingan'),
      subNoteZh: '整桌无法安全通过，桌面和桌腿可分箱搬运。' };
  } else if (result.overallStatus !== 'PASS') {
    const tight = result.overallStatus === 'WARN_TIGHT';
    ctaAction = { kind: 'BOOK_WALKUP_ASSESSMENT',
      labelZh: tight ? '提交净宽预确认' : '预约搬楼评估',
      labelLocal: tight
        ? local('提交净宽预确认', 'Confirm fit clearance', 'ยืนยันระยะทางเดิน', 'Sahkan ruang laluan')
        : local('预约搬楼评估', 'Book a carry-up assessment', 'นัดประเมินการขนย้าย', 'Tempah penilaian'),
      subNoteZh: tight ? '安全余量不足 3 cm，送货前请配送主管预确认。' : '请配送主管复核现场净宽与搬运方案。' };
  } else {
    ctaAction = { kind: 'ADD_TO_CART', labelZh: '加入购物车',
      labelLocal: local('加入购物车', 'Add to cart', 'เพิ่มลงรถเข็น', 'Tambah ke troli'),
      subNoteZh: null };
  }
  return { ...result, ctaAction, deliveryDecision: deliveryDecision(result.overallStatus) };
}
