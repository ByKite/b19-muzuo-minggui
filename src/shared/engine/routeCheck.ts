import polygonClipping from 'polygon-clipping';
import type {
  CorridorTurnEvaluation, DimensionsMm, ElevatorEntryEvaluation, FurnitureMaster, Point2D,
} from '../types';
import { area, evaluateCorridorTurn, rectangle, solveElevator } from './geometry';
import { BUILDING_PRESETS } from './presets';

export type SceneId = 'DOORWAY' | 'ELEVATOR' | 'L_CORRIDOR' | 'T_JUNCTION' | 'STAIR' | 'PLACEMENT';
export type AccessMode = 'ELEVATOR' | 'STAIR' | 'GROUND_FLOOR';
export type MeasurementSource = 'preset' | 'manual' | 'photo';
export type StageStatus = 'UNKNOWN' | 'PASS' | 'TIGHT' | 'REVIEW' | 'BLOCKED';

export interface FieldMeasurement {
  readonly valueCm: number | null;
  readonly source: MeasurementSource;
  readonly uncertaintyCm: number | null;
}

export interface RouteMeasurements {
  readonly templateId: string | null;
  readonly templateLabelZh: string;
  readonly accessMode: AccessMode;
  readonly doorway: {
    readonly widthCm: FieldMeasurement;
    readonly heightCm: FieldMeasurement;
    readonly corridorBeforeCm: FieldMeasurement;
    readonly hallAfterCm: FieldMeasurement;
  };
  readonly elevator: {
    readonly doorWidthCm: FieldMeasurement;
    readonly doorHeightCm: FieldMeasurement;
    readonly cabinWidthCm: FieldMeasurement;
    readonly cabinDepthCm: FieldMeasurement;
    readonly cabinHeightCm: FieldMeasurement;
  };
  readonly lCorridor: {
    readonly width1Cm: FieldMeasurement;
    readonly width2Cm: FieldMeasurement;
    readonly ceilingHeightCm: FieldMeasurement;
    readonly inspectMode: 'START' | 'CRITICAL' | 'COLLISION';
  };
  readonly tJunction: {
    readonly mainWidthCm: FieldMeasurement;
    readonly branchWidthCm: FieldMeasurement;
    readonly leftRunCm: FieldMeasurement;
    readonly rightRunCm: FieldMeasurement;
    readonly branchDepthCm: FieldMeasurement;
    readonly ceilingHeightCm: FieldMeasurement;
    readonly entrySide: 'LEFT' | 'RIGHT';
  };
  readonly stair: {
    readonly lowerWidthCm: FieldMeasurement;
    readonly upperWidthCm: FieldMeasurement;
    readonly stepRiseCm: FieldMeasurement;
    readonly stepRunCm: FieldMeasurement;
    readonly landingWidthCm: FieldMeasurement;
    readonly landingDepthCm: FieldMeasurement;
    readonly headroomCm: FieldMeasurement;
    readonly turnType: 'STRAIGHT' | 'QUARTER_90' | 'HALF_180';
  };
  readonly placement: {
    readonly roomLengthCm: FieldMeasurement;
    readonly roomWidthCm: FieldMeasurement;
    readonly clearanceSideCm: FieldMeasurement;
    readonly clearanceEndCm: FieldMeasurement;
  };
}

export interface CustomRouteItem {
  readonly labelZh: string;
  readonly measurementBasis: 'BARE_FURNITURE' | 'PACKED_SINGLE' | 'SPLIT_CARTONS';
  readonly lengthCm: number | null;
  readonly widthCm: number | null;
  readonly heightCm: number | null;
  readonly secondBoxLengthCm?: number | null;
  readonly secondBoxWidthCm?: number | null;
  readonly secondBoxHeightCm?: number | null;
}

export interface StageCheckResult {
  readonly sceneId: SceneId;
  readonly labelZh: string;
  readonly activeInRoute: boolean;
  readonly status: StageStatus;
  readonly marginCm: number | null;
  readonly safeMarginCm: number | null;
  readonly headlineZh: string;
  readonly detailZh: string;
  readonly limitingItemZh: string | null;
  readonly requiredValueZh: string | null;
  readonly observedValueZh: string | null;
  readonly missingFieldsZh: readonly string[];
  readonly corridorDetail?: CorridorTurnEvaluation;
  readonly elevatorDetail?: ElevatorEntryEvaluation;
  readonly doorwayDetail?: {
    readonly doorWidthCm: number;
    readonly doorHeightCm: number;
    readonly itemProjWidthCm: number;
    readonly itemProjHeightCm: number;
    readonly poseLabelZh: string;
    readonly widthMarginCm: number;
    readonly heightMarginCm: number;
  };
  readonly tJunctionDetail?: {
    readonly mainWidthCm: number;
    readonly branchWidthCm: number;
    readonly leftRunCm: number;
    readonly rightRunCm: number;
    readonly branchDepthCm: number;
    readonly itemLengthCm: number;
    readonly itemThicknessCm: number;
    readonly entrySide: 'LEFT' | 'RIGHT';
    readonly sampleAngleDeg: number;
    readonly boxCorners: readonly Point2D[];
    readonly overlapRings: readonly (readonly Point2D[])[];
    readonly overlapAreaCm2: number;
    readonly canTurnProved: boolean;
  };
  readonly stairDetail?: {
    readonly slopeDeg: number;
    readonly normalHeadroomCm: number;
    readonly requiredNormalCm: number;
    readonly landingMinCm: number;
    readonly diagonalCm: number;
    readonly widthMarginCm: number;
    readonly headroomMarginCm: number;
    readonly pivotMarginCm: number;
    readonly turnType: 'STRAIGHT' | 'QUARTER_90' | 'HALF_180';
  };
  readonly placementDetail?: {
    readonly roomLengthCm: number;
    readonly roomWidthCm: number;
    readonly tableLengthCm: number;
    readonly tableWidthCm: number;
    readonly rotated90: boolean;
    readonly minChairClearanceCm: number;
    readonly requiredLengthCm: number;
    readonly requiredWidthCm: number;
    readonly bareFits: boolean;
  };
}

export interface FullRouteReport {
  readonly overallStatus: StageStatus;
  readonly overallHeadlineZh: string;
  readonly overallSubZh: string;
  readonly bottleneckScene: SceneId | null;
  readonly blockedScenes: readonly SceneId[];
  readonly reviewScenes: readonly SceneId[];
  readonly tightScenes: readonly SceneId[];
  readonly unknownScenes: readonly SceneId[];
  readonly stages: Record<SceneId, StageCheckResult>;
  readonly wholeFlatMarginCm: number | null;
  readonly wholeSideMarginCm: number | null;
  readonly wholeBestMarginCm: number | null;
  readonly splitWorstMarginCm: number | null;
  readonly wholeOverallStatus: StageStatus;
  readonly splitOverallStatus: StageStatus | null;
  readonly hasUserMeasurements: boolean;
  readonly basisNoticeZh: string | null;
}

export interface RouteTemplate {
  readonly id: string;
  readonly labelZh: string;
  readonly summaryZh: string;
  readonly accessMode: AccessMode;
}

export const ROUTE_TEMPLATES: readonly RouteTemplate[] = [
  { id: 'sg-hdb', labelZh: '新加坡组屋示例', summaryZh: '85 cm 梯门，95 cm 直角楼道', accessMode: 'ELEVATOR' },
  { id: 'cn-highrise', labelZh: '国内高层住宅示例', summaryZh: '90 cm 梯门，105 cm 直角楼道', accessMode: 'ELEVATOR' },
  { id: 'old-walkup', labelZh: '老式步梯住宅', summaryZh: '88 cm 窄楼道，半转平台', accessMode: 'STAIR' },
  { id: 'sg-bca', labelZh: '新加坡无障碍大梯示例', summaryZh: '90 cm 梯门，120 cm 走廊', accessMode: 'ELEVATOR' },
  { id: 'cn-stretcher', labelZh: '大进深担架梯示例', summaryZh: '轿厢进深 210 cm', accessMode: 'ELEVATOR' },
  { id: 'ground-villa', labelZh: '一层直入示例', summaryZh: '无垂直运输，120 cm 入户门', accessMode: 'GROUND_FLOOR' },
];

const preset = (valueCm: number): FieldMeasurement => ({ valueCm, source: 'preset', uncertaintyCm: 0 });
const buildingIds: Record<string, string> = {
  'sg-hdb': 'hdb-85-95', 'cn-highrise': 'cn-std-90-105', 'old-walkup': 'walkup-narrow-88',
  'sg-bca': 'sg-bca-accessible', 'cn-stretcher': 'cn-gb50096-stretcher', 'ground-villa': 'cn-std-90-105',
};

export function createMeasurementsFromTemplate(templateId: string): RouteMeasurements {
  const template = ROUTE_TEMPLATES.find(t => t.id === templateId);
  const p = BUILDING_PRESETS.find(b => b.presetId === buildingIds[templateId]);
  if (!template || !p) throw new RangeError(`未知路线模板：${templateId}`);
  const { labelZh: templateLabelZh, accessMode } = template;
  const ground = accessMode === 'GROUND_FLOOR';
  const walkup = accessMode === 'STAIR';
  return {
    templateId, templateLabelZh, accessMode,
    doorway: {
      widthCm: preset(ground ? 120 : p.roomDoorWidthCm), heightCm: preset(210),
      corridorBeforeCm: preset(280), hallAfterCm: preset(300),
    },
    elevator: {
      doorWidthCm: preset(p.elevatorDoorWidthCm), doorHeightCm: preset(p.elevatorDoorHeightCm),
      cabinWidthCm: preset(p.cabinWidthCm), cabinDepthCm: preset(p.cabinDepthCm), cabinHeightCm: preset(p.cabinHeightCm),
    },
    lCorridor: {
      width1Cm: preset(ground ? 160 : p.corridorWidth1Cm), width2Cm: preset(ground ? 160 : p.corridorWidth2Cm),
      ceilingHeightCm: preset(240), inspectMode: 'CRITICAL',
    },
    tJunction: {
      mainWidthCm: preset(ground ? 160 : 120), branchWidthCm: preset(ground ? 160 : 120),
      leftRunCm: preset(320), rightRunCm: preset(320), branchDepthCm: preset(300),
      ceilingHeightCm: preset(240), entrySide: 'LEFT',
    },
    stair: {
      lowerWidthCm: preset(walkup ? 88 : 110), upperWidthCm: preset(walkup ? 88 : 110),
      stepRiseCm: preset(17), stepRunCm: preset(28), headroomCm: preset(210),
      landingWidthCm: preset(190), landingDepthCm: preset(walkup ? 105 : 160),
      turnType: walkup ? 'HALF_180' : 'QUARTER_90',
    },
    placement: {
      roomLengthCm: preset(400), roomWidthCm: preset(300), clearanceSideCm: preset(75), clearanceEndCm: preset(60),
    },
  };
}

const valid = (v: number | null | undefined): v is number => v != null && Number.isFinite(v) && v > 0;
const groups = ['doorway', 'elevator', 'lCorridor', 'tJunction', 'stair', 'placement'] as const;

export function applyTemplateToMeasurements(current: RouteMeasurements, templateId: string,
  mode: 'REPLACE_ALL' | 'FILL_EMPTY'): RouteMeasurements {
  const next = createMeasurementsFromTemplate(templateId);
  if (mode === 'REPLACE_ALL') return next;
  // 只填空值，已选路线、检查角度和测量来源都保留。
  const merged = { ...current, templateId, templateLabelZh: next.templateLabelZh };
  for (const key of groups) {
    const fields: Record<string, FieldMeasurement | string> = { ...current[key] };
    for (const [name, field] of Object.entries(next[key])) {
      const old = fields[name];
      if (typeof old !== 'string' && !valid(old.valueCm)) fields[name] = field;
    }
    Object.assign(merged, { [key]: fields });
  }
  return merged;
}

const EPS = 1e-8;
const RAD = Math.PI / 180;
type Group = typeof groups[number];
type Values<K extends Group> = {
  [P in keyof RouteMeasurements[K]]: RouteMeasurements[K][P] extends FieldMeasurement ? number : RouteMeasurements[K][P];
};
const fieldsZh: Record<string, string> = {
  widthCm: '门洞净宽', heightCm: '门洞净高', corridorBeforeCm: '门前进深', hallAfterCm: '门后进深',
  doorWidthCm: '梯门净宽', doorHeightCm: '梯门净高', cabinWidthCm: '轿厢净宽', cabinDepthCm: '轿厢进深',
  cabinHeightCm: '轿厢净高', width1Cm: '转角前净宽', width2Cm: '转角后净宽', ceilingHeightCm: '顶面净高',
  mainWidthCm: '主走廊净宽', branchWidthCm: '支路净宽', leftRunCm: '左侧长度', rightRunCm: '右侧长度',
  branchDepthCm: '支路进深', lowerWidthCm: '下梯段净宽', upperWidthCm: '上梯段净宽', stepRiseCm: '踏步高度',
  stepRunCm: '踏步进深', landingWidthCm: '平台净宽', landingDepthCm: '平台进深', headroomCm: '梯段垂直净空',
  roomLengthCm: '房间净长', roomWidthCm: '房间净宽', clearanceSideCm: '桌侧预留', clearanceEndCm: '桌端预留',
};

function readings<K extends Group>(group: RouteMeasurements[K]) {
  const missing: string[] = [];
  const raw: Record<string, number | string> = {};
  const safe: Record<string, number | string> = {};
  let changed = false;
  for (const [key, field] of Object.entries<FieldMeasurement | string>(group)) {
    if (typeof field === 'string') {
      raw[key] = safe[key] = field;
      continue;
    }
    const error = field.uncertaintyCm ?? 0;
    if (!valid(field.valueCm) || !Number.isFinite(error) || error < 0) {
      missing.push(fieldsZh[key]);
      continue;
    }
    // 踏步升高、抽椅预留增大才是不利方向，其余净尺寸取下界。
    const increase = key === 'stepRiseCm' || key === 'clearanceSideCm' || key === 'clearanceEndCm';
    raw[key] = field.valueCm;
    safe[key] = Math.max(0, field.valueCm + (increase ? error : -error));
    changed ||= error > 0;
  }
  return { raw: raw as Values<K>, safe: safe as Values<K>, changed, missing };
}

type Item = { label: string; dims: ElevatorEntryEvaluation['dimsCm'] };
type Solution = Pick<StageCheckResult, 'detailZh' | 'requiredValueZh' | 'observedValueZh' |
  'doorwayDetail' | 'elevatorDetail' | 'corridorDetail' | 'tJunctionDetail' | 'stairDetail' | 'placementDetail'> & {
  marginCm: number;
  review?: boolean;
};
const cm = (...values: number[]) => values.map(v => +v.toFixed(2)).join(' × ') + ' cm';

function doorway({ dims }: Item, p: Values<'doorway'>): Solution {
  const [length, width, height] = dims;
  const { widthCm: dw, heightCm: dh } = p;
  // 正放、侧立之间，两轴余量各自为凸函数，较小值的最大值只可能在端点或交点。
  const poses = [0, Math.PI / 2];
  const ratio = (dw - dh) / (width - height);
  if (Math.abs(ratio) < 1) poses.push(Math.acos(ratio / Math.SQRT2) - Math.PI / 4);
  const best = poses.map(t => {
    const x = width * Math.cos(t) + height * Math.sin(t);
    const z = width * Math.sin(t) + height * Math.cos(t);
    return { t, x, z, margin: Math.min(dw - x, dh - z) };
  }).reduce((a, b) => a.margin >= b.margin ? a : b);
  const { t, x, z, margin } = best;
  const poseLabelZh = t === 0 ? '正放' : t === Math.PI / 2 ? '侧立' : `面内倾斜 ${(t / RAD).toFixed(1)}°`;
  const depthMargin = Math.min(p.corridorBeforeCm, p.hallAfterCm) - length;
  const review = margin >= -EPS && depthMargin < 0;
  return {
    marginCm: margin < -EPS ? margin : Math.min(margin, depthMargin), review,
    detailZh: `${poseLabelZh}截面 ${cm(x, z)}。` + (review ? `直推需 ${cm(length)}，请复核门前后转身空间。` : ''),
    requiredValueZh: cm(x, z), observedValueZh: cm(dw, dh),
    doorwayDetail: { doorWidthCm: dw, doorHeightCm: dh, itemProjWidthCm: x, itemProjHeightCm: z,
      poseLabelZh, widthMarginCm: dw - x, heightMarginCm: dh - z },
  };
}

function elevator(item: Item, p: Values<'elevator'>): Solution {
  // 与 evaluateElevatorEntry 共用求解器，保留实际穿门姿态的宽、高联合约束。
  const { evaluation: lift, jointMargin } = solveElevator(item.label, item.dims, {
    ...BUILDING_PRESETS[0], elevatorDoorWidthCm: p.doorWidthCm, elevatorDoorHeightCm: p.doorHeightCm,
    cabinWidthCm: p.cabinWidthCm, cabinDepthCm: p.cabinDepthCm, cabinHeightCm: p.cabinHeightCm,
  });
  return {
    marginCm: jointMargin, elevatorDetail: lift,
    detailZh: `${lift.explanationZh} 轿厢余量 ${cm(lift.cabinStaticMarginCm)}。`,
    requiredValueZh: `门宽 ${cm(lift.minRequiredDoorWidthCm)}，厢深高 ${cm(lift.cabinDepthExtentCm, lift.cabinHeightExtentCm)}`,
    observedValueZh: `门 ${cm(p.doorWidthCm, p.doorHeightCm)}，轿厢 ${cm(p.cabinWidthCm, p.cabinDepthCm, p.cabinHeightCm)}`,
  };
}

function turns(item: Item, p: Values<'lCorridor'>) {
  const [a, w, h] = item.dims;
  const path = { ...BUILDING_PRESETS[0], corridorWidth1Cm: p.width1Cm, corridorWidth2Cm: p.width2Cm };
  return [[w, h], [h, w]].map(([b, height]) => {
    const turn = evaluateCorridorTurn(item.label, a, b, height, path);
    const angle = p.inspectMode === 'START' ? 5 : p.inspectMode === 'COLLISION'
      ? turn.firstCollisionAngleDeg ?? turn.criticalAngleDeg : turn.criticalAngleDeg;
    const detail = angle === 45 ? turn : evaluateCorridorTurn(item.label, a, b, height, path, angle);
    return { detail, margin: Math.min(turn.corridorWidthMarginCm, p.ceilingHeightCm - height) };
  });
}

function corridor(item: Item, p: Values<'lCorridor'>): Solution {
  const [flat, side] = turns(item, p);
  const { detail, margin } = flat.margin >= side.margin ? flat : side;
  return {
    marginCm: margin, corridorDetail: detail,
    detailZh: `临界角 ${detail.criticalAngleDeg.toFixed(1)}°，净宽余量 ${cm(detail.corridorWidthMarginCm)}，` +
      `净高余量 ${cm(p.ceilingHeightCm - detail.heightCm)}。`,
    requiredValueZh: `转弯平面 ${cm(detail.lengthCm, detail.thicknessCm)}，立高 ${cm(detail.heightCm)}`,
    observedValueZh: `两侧净宽 ${cm(p.width1Cm, p.width2Cm)}，净高 ${cm(p.ceilingHeightCm)}`,
  };
}

function stair({ dims }: Item, p: Values<'stair'>): Solution {
  const [a, mid, thin] = [...dims].sort((x, y) => y - x);
  const slope = Math.atan2(p.stepRiseCm, p.stepRunCm);
  const normalHeadroomCm = p.headroomCm * Math.cos(slope);
  const width = Math.min(p.lowerWidthCm, p.upperWidthCm);
  const landingMinCm = Math.min(p.landingWidthCm, p.landingDepthCm);
  const turning = p.turnType !== 'STRAIGHT';
  // 两种顺坡姿态的横宽和法向厚度必须配对，不能把最薄边同时用在两个方向。
  const options = [[thin, mid], [mid, thin]].map(([b, thickness]) => {
    const diagonalCm = Math.hypot(a, b);
    const widthMarginCm = width - b, headroomMarginCm = normalHeadroomCm - thickness;
    const pivotMarginCm = landingMinCm - diagonalCm;
    const flight = Math.min(widthMarginCm, headroomMarginCm);
    const margin = turning ? Math.min(flight, pivotMarginCm) : flight;
    return { b, flight, margin, detail: { slopeDeg: slope / RAD, normalHeadroomCm, requiredNormalCm: thickness,
      landingMinCm, diagonalCm, widthMarginCm, headroomMarginCm, pivotMarginCm, turnType: p.turnType } };
  });
  const viable = options.filter(o => o.flight >= -EPS);
  const best = viable.length ? viable.reduce((a, b) => a.margin >= b.margin ? a : b)
    : options.reduce((a, b) => a.flight >= b.flight ? a : b);
  const review = viable.length > 0 && best.margin < -EPS;
  return {
    marginCm: viable.length ? best.margin : best.flight, review, stairDetail: best.detail,
    detailZh: `坡度 ${best.detail.slopeDeg.toFixed(1)}°，法向净空 ${cm(normalHeadroomCm)}。` +
      (review ? '平台不足以原地旋转，需借用上下梯段复核。' : viable.length ? '' : '梯段净宽或法向净空不足。'),
    requiredValueZh: `横宽与厚度 ${cm(best.b, best.detail.requiredNormalCm)}` +
      (turning ? `，旋转需 ${cm(best.detail.diagonalCm)}` : ''),
    observedValueZh: `梯宽 ${cm(width)}` + (turning ? `，平台短边 ${cm(landingMinCm)}` : ''),
  };
}

function placement({ dims: [tableLengthCm, tableWidthCm] }: Item, p: Values<'placement'>): Solution {
  const { roomLengthCm, roomWidthCm } = p;
  const options = [false, true].map(rotated90 => {
    const [l, w] = rotated90 ? [tableWidthCm, tableLengthCm] : [tableLengthCm, tableWidthCm];
    const requiredLengthCm = l + 2 * (rotated90 ? p.clearanceSideCm : p.clearanceEndCm);
    const requiredWidthCm = w + 2 * (rotated90 ? p.clearanceEndCm : p.clearanceSideCm);
    const bare = Math.min(roomLengthCm - l, roomWidthCm - w);
    const margin = Math.min(roomLengthCm - requiredLengthCm, roomWidthCm - requiredWidthCm);
    return { margin, bare, detail: { roomLengthCm, roomWidthCm, tableLengthCm, tableWidthCm, rotated90,
      minChairClearanceCm: bare / 2, requiredLengthCm, requiredWidthCm, bareFits: bare >= 0 } };
  });
  const fits = options.filter(o => o.detail.bareFits);
  const { margin, bare, detail } = fits.length ? fits.reduce((a, b) => a.margin >= b.margin ? a : b)
    : options.reduce((a, b) => a.bare >= b.bare ? a : b);
  return {
    marginCm: detail.bareFits ? margin : bare, placementDetail: detail,
    detailZh: !detail.bareFits ? '两种摆向均放不下裸桌。' :
      `${detail.rotated90 ? '旋转 90°' : '正向'}摆放，${margin < 0 ? '抽椅空间偏紧' : '满足抽椅预留'}。`,
    requiredValueZh: `含预留 ${cm(detail.requiredLengthCm, detail.requiredWidthCm)}`,
    observedValueZh: cm(roomLengthCm, roomWidthCm),
  };
}

function junction({ dims }: Item, p: Values<'tJunction'>): Solution {
  const { mainWidthCm: main, branchWidthCm: branch, leftRunCm: left, rightRunCm: right,
    branchDepthCm: depth, entrySide, ceilingHeightCm: ceiling } = p;
  const [a, mid, thin] = [...dims].sort((x, y) => y - x);
  const [b, height] = ceiling >= mid ? [thin, mid] : [mid, thin];
  const direction = entrySide === 'LEFT' ? 1 : -1;
  const run = direction === 1 ? left : right;
  const anchor = Math.min(branch / 2, direction === 1 ? right : left);
  const diagonal = Math.hypot(a, b);

  // 在主道远墙和支路外墙贴角转入。直推段在各自凸矩形内，旋转段还须避开内角。
  // g(t) 为内角到箱体内长边的有向距离；g'' <= 2a，线性插值至多高估 a·Δt²/4。
  const step = RAD;
  let gap = Infinity;
  for (let i = 0; i <= 90; i++) {
    const s = Math.sin(i * step), c = Math.cos(i * step);
    gap = Math.min(gap, main * c + (branch / 2 + anchor) * s - a * s * c - b);
  }
  const reserve = (gap - a * step ** 2 / 4) / Math.SQRT2;
  const margin = Math.min(ceiling - height, main - b, branch - b, depth - a, run + anchor - diagonal,
    main + depth - diagonal, reserve);
  // 若 45° 时最靠支路外侧的角已在主道以下，借用对侧主道也无法越过支路外墙。
  const forced45 = a / Math.SQRT2 > main && (main + branch) / Math.SQRT2 < a / 2 + b - EPS;
  const blocked = forced45 || Math.min(ceiling - height, main - b, branch - b, depth - b, left + right - a,
    Math.max(left + right, branch) - diagonal, main + depth - diagonal) < -EPS;
  let sampleAngleDeg = 45;
  const inset = Math.max(0, margin / 4);
  const corners = (angle: number, x0 = anchor - inset, y0 = main - inset) =>
    rectangle(a, b, angle * RAD).map(([x, y]): [number, number] => [direction * (x0 - x), y0 - y]);
  let boxCorners = corners(sampleAngleDeg);
  let overlapRings: Point2D[][] = [];
  let overlapAreaCm2 = 0;
  let verified = false;
  try {
    const free = polygonClipping.union(
      [[[-left, 0], [right, 0], [right, main], [-left, main], [-left, 0]]],
      [[[-branch / 2, 0], [-branch / 2, -depth], [branch / 2, -depth], [branch / 2, 0], [-branch / 2, 0]]],
    );
    // 直推段连同入口、终点一起验证。两端留出同样的净距，避免把贴墙接触算成余量。
    const scan = Array.from({ length: 19 }, (_, i) => ({ angle: i * 5, box: corners(i * 5) }));
    scan.unshift({ angle: 0, box: corners(0, a - run + inset) });
    scan.push({ angle: 90, box: corners(90, anchor - inset, a - depth + inset) });
    for (const { angle, box } of scan) {
      const outside = polygonClipping.difference([[...box, box[0]]], free);
      const rings = outside.flatMap(poly => poly.map(ring => ring.slice(0, -1)));
      const overlap = outside.reduce((sum, poly) => sum + area(poly[0]) -
        poly.slice(1).reduce((holes, ring) => holes + area(ring), 0), 0);
      if (overlap > overlapAreaCm2) {
        overlapAreaCm2 = overlap;
        sampleAngleDeg = angle;
        boxCorners = box;
        overlapRings = rings;
      }
    }
    verified = true;
  } catch {
    // 布尔运算退化时不签发通过结论。
  }
  const canTurnProved = verified && !blocked && margin > EPS && overlapAreaCm2 <= EPS;
  return {
    marginCm: margin, review: !blocked && !canTurnProved,
    detailZh: blocked ? '有限走廊的宽度、进深或净高不足，无法完成转入。'
      : canTurnProved ? '可沿主道直推、贴角转入，再推入支路。'
      : '未证实连续无碰撞路径，需现场复核借位和倒退空间。',
    requiredValueZh: `平面 ${cm(a, b)}，立高 ${cm(height)}`, observedValueZh: `主道与支路 ${cm(main, branch)}`,
    tJunctionDetail: { mainWidthCm: main, branchWidthCm: branch, leftRunCm: left, rightRunCm: right,
      branchDepthCm: depth, itemLengthCm: a, itemThicknessCm: b, entrySide, sampleAngleDeg, boxCorners,
      overlapRings, overlapAreaCm2, canTurnProved },
  };
}

const labels: Record<SceneId, string> = {
  DOORWAY: '入户门洞', ELEVATOR: '电梯', L_CORRIDOR: '直角楼道', T_JUNCTION: '丁字走廊',
  STAIR: '步梯与平台', PLACEMENT: '餐厅落位',
};
const verdict: Record<StageStatus, string> = {
  BLOCKED: '受阻', UNKNOWN: '待补测', REVIEW: '需复核', TIGHT: '余量偏紧', PASS: '通过',
};
const priority: Record<StageStatus, number> = { BLOCKED: 4, UNKNOWN: 3, REVIEW: 2, TIGHT: 1, PASS: 0 };

function worst(a: StageCheckResult, b: StageCheckResult) {
  if (a.status !== b.status) return priority[a.status] > priority[b.status] ? a : b;
  const key = a.status === 'BLOCKED' ? 'marginCm' : 'safeMarginCm';
  return (a[key] ?? Infinity) <= (b[key] ?? Infinity) ? a : b;
}

function classify(raw: Solution, safe: Solution): StageStatus {
  if (raw.placementDetail) {
    if (!raw.placementDetail.bareFits) return 'BLOCKED';
    if (!safe.placementDetail?.bareFits) return 'REVIEW';
    return safe.marginCm < 0 ? 'TIGHT' : 'PASS';
  }
  if (!raw.review && raw.marginCm < -EPS) return 'BLOCKED';
  if (raw.review || safe.review || safe.marginCm < -EPS || (raw.marginCm > EPS && safe.marginCm <= EPS)) return 'REVIEW';
  return Math.min(raw.marginCm, safe.marginCm) < 3 ? 'TIGHT' : 'PASS';
}

type Load = { items: Item[]; missing: string[] };

function evaluateLoad(load: Load, finished: Load, m: RouteMeasurements) {
  function stage<K extends Group>(sceneId: SceneId, key: K, solve: (item: Item, p: Values<K>) => Solution,
    activeInRoute = true): StageCheckResult {
    const { items, missing } = sceneId === 'PLACEMENT' ? finished : load;
    const data = readings<K>(m[key]);
    const labelZh = labels[sceneId];
    const missingFieldsZh = [...missing, ...data.missing];
    const base = { sceneId, labelZh, activeInRoute, missingFieldsZh };
    if (missingFieldsZh.length || !items.length) {
      return { ...base, status: 'UNKNOWN', marginCm: null, safeMarginCm: null, limitingItemZh: null,
        headlineZh: `${labelZh}待补测`, detailZh: `请补充：${missingFieldsZh.join('、')}。`,
        requiredValueZh: null, observedValueZh: null };
    }
    const results = items.map((item): StageCheckResult => {
      const raw = solve(item, data.raw);
      const safe = data.changed ? solve(item, data.safe) : raw;
      const status = classify(raw, safe);
      const { review, ...detail } = raw;
      const safeMarginCm = Math.min(raw.marginCm, safe.marginCm);
      const note = data.changed ? ` 按各项误差保守计算，余量 ${cm(safeMarginCm)}。` : '';
      return { ...base, ...detail, status, safeMarginCm, limitingItemZh: item.label,
        headlineZh: labelZh + verdict[status], detailZh: raw.detailZh + note };
    });
    // 借位复核的缺口不能冒充另一箱的硬性阻挡，图形、尺寸和余量均指向同一箱。
    return results.reduce(worst);
  }
  const stages = {
    DOORWAY: stage('DOORWAY', 'doorway', doorway),
    ELEVATOR: stage('ELEVATOR', 'elevator', elevator, m.accessMode === 'ELEVATOR'),
    L_CORRIDOR: stage('L_CORRIDOR', 'lCorridor', corridor),
    T_JUNCTION: stage('T_JUNCTION', 'tJunction', junction),
    STAIR: stage('STAIR', 'stair', stair, m.accessMode === 'STAIR'),
    PLACEMENT: stage('PLACEMENT', 'placement', placement, false),
  };
  const route = Object.values(stages).filter(s => s.activeInRoute);
  const scenes = (status: StageStatus) => route.filter(s => s.status === status).map(s => s.sceneId);
  const bottleneck = route.reduce(worst);
  const overallStatus = bottleneck.status;
  const placementNote = stages.PLACEMENT.status === 'BLOCKED' ? ' 餐厅放不下成品，请另核落位。' : '';
  return {
    stages, overallStatus, overallHeadlineZh: `搬运路线${verdict[overallStatus]}`,
    overallSubZh: `${bottleneck.labelZh}：${bottleneck.detailZh}${placementNote}`,
    bottleneckScene: bottleneck.sceneId, blockedScenes: scenes('BLOCKED'), reviewScenes: scenes('REVIEW'),
    tightScenes: scenes('TIGHT'), unknownScenes: scenes('UNKNOWN'),
  };
}

function addItem(load: Load, label: string, l?: number | null, w?: number | null, h?: number | null) {
  if (valid(l) && valid(w) && valid(h)) {
    load.items.push({ label, dims: [l, w, h] });
    return;
  }
  if (!valid(l)) load.missing.push(`${label}长度`);
  if (!valid(w)) load.missing.push(`${label}宽度`);
  if (!valid(h)) load.missing.push(`${label}高度`);
}

function addSpec(load: Load, label: string, d: DimensionsMm | null) {
  if (!d) load.missing.push(`${label}外箱尺寸`);
  else addItem(load, label, d.lengthMm / 10, d.widthMm / 10, d.heightMm / 10);
}

export function evaluateFullRoute(target: FurnitureMaster | CustomRouteItem, measurements: RouteMeasurements,
  carryMode: 'WHOLE_TABLE' | 'SPLIT_CARTONS'): FullRouteReport {
  const whole: Load = { items: [], missing: [] };
  const split: Load = { items: [], missing: [] };
  let finished = whole;
  let basisNoticeZh: string | null = null;
  let useSplit = carryMode === 'SPLIT_CARTONS';
  let hasSplit = false;
  if ('finished' in target) {
    addSpec(whole, '整桌', target.finished);
    hasSplit = target.detachableLegs;
    if (!hasSplit || target.cartons.length < 2) split.missing.push('分箱规格');
    else for (const carton of target.cartons) addSpec(split, carton.labelZh, carton.outerDimensions);
  } else {
    // 自定义项以实际填写的尺寸口径为准，不能从外箱推回成品或从成品推算分箱。
    hasSplit = useSplit = target.measurementBasis === 'SPLIT_CARTONS';
    addItem(useSplit ? split : whole, useSplit ? `${target.labelZh}第一箱` : target.labelZh,
      target.lengthCm, target.widthCm, target.heightCm);
    if (target.measurementBasis === 'BARE_FURNITURE') {
      basisNoticeZh = '当前按裸件尺寸测算，尚未包含运输外箱';
    } else {
      finished = { items: [], missing: ['成品尺寸'] };
      basisNoticeZh = '按外箱尺寸测算，餐厅落位需另填成品尺寸。';
      if (useSplit) {
        whole.missing.push('整件尺寸');
        addItem(split, `${target.labelZh}第二箱`, target.secondBoxLengthCm, target.secondBoxWidthCm, target.secondBoxHeightCm);
        if (split.missing.length) basisNoticeZh = `分箱尺寸不完整：${split.missing.join('、')}。`;
      }
    }
  }
  const wholeReport = evaluateLoad(whole, finished, measurements);
  const splitReport = hasSplit || useSplit ? evaluateLoad(split, finished, measurements) : null;
  const l = readings<'lCorridor'>(measurements.lCorridor);
  const pair = whole.items.length && !l.missing.length ? turns(whole.items[0], l.raw) : null;
  return {
    ...(useSplit && splitReport ? splitReport : wholeReport), basisNoticeZh,
    wholeFlatMarginCm: pair?.[0].margin ?? null,
    wholeSideMarginCm: pair?.[1].margin ?? null,
    wholeBestMarginCm: wholeReport.stages.L_CORRIDOR.marginCm,
    splitWorstMarginCm: splitReport?.stages.L_CORRIDOR.marginCm ?? null,
    wholeOverallStatus: wholeReport.overallStatus, splitOverallStatus: splitReport?.overallStatus ?? null,
    hasUserMeasurements: groups.some(key => Object.values(measurements[key]).some(
      field => typeof field !== 'string' && field.source !== 'preset' && valid(field.valueCm))),
  };
}
