import React from 'react';
import type { Point2D } from '../../shared/types';
import type { RouteMeasurements, SceneId } from '../../shared/engine';

const DIM_ACTIVE = '#1F2A22';
const INK = '#1F211C';

export const SCENE_IMAGE_PATH: Record<SceneId, string> = {
  DOORWAY: '/assets/fit-scenes/doorway.webp',
  ELEVATOR: '/assets/fit-scenes/elevator.webp',
  L_CORRIDOR: '/assets/fit-scenes/l-corridor.webp',
  T_JUNCTION: '/assets/fit-scenes/t-junction.webp',
  STAIR: '/assets/fit-scenes/stair.webp',
};

export const SCENE_GUIDE_SUBTITLE: Record<SceneId, string> = {
  DOORWAY: '沿门框最窄内沿量 ① 宽与 ② 高',
  ELEVATOR: '区分外侧梯门 ①② 与内部轿厢 ③④⑤',
  L_CORRIDOR: '量转弯前后两段最窄廊宽与顶高',
  T_JUNCTION: '量主走廊宽、支路入口宽与进深',
  STAIR: '量上下梯宽、垂直净空与平台宽深',
};

export const STAIR_IMAGE_BY_TURN: Record<RouteMeasurements['stair']['turnType'], string> = {
  STRAIGHT: '/assets/fit-scenes/stair-straight.webp',
  QUARTER_90: '/assets/fit-scenes/stair.webp',
  HALF_180: '/assets/fit-scenes/stair-180.webp',
};

export const STAIR_SUBTITLE_BY_TURN: Record<RouteMeasurements['stair']['turnType'], string> = {
  STRAIGHT: '直跑无转弯 · 量上下梯宽、垂直净空与中间平台',
  QUARTER_90: '90° 直角转弯 · 量上下梯宽、垂直净空与转角平台宽深',
  HALF_180: '180° 折返平台 · 量上下梯宽、垂直净空与折返平台宽深',
};

export const STAIR_TURN_LABELS: Record<RouteMeasurements['stair']['turnType'], string> = {
  STRAIGHT: '直跑无转弯',
  QUARTER_90: '90° 直角转弯',
  HALF_180: '180° 折返平台',
};

export function getSceneImagePath(
  sceneId: SceneId,
  stairTurnType: RouteMeasurements['stair']['turnType'] = 'QUARTER_90',
): string {
  if (sceneId === 'STAIR') {
    return STAIR_IMAGE_BY_TURN[stairTurnType];
  }
  return SCENE_IMAGE_PATH[sceneId];
}

export function getSceneGuideSubtitle(
  sceneId: SceneId,
  stairTurnType: RouteMeasurements['stair']['turnType'] = 'QUARTER_90',
): string {
  if (sceneId === 'STAIR') {
    return STAIR_SUBTITLE_BY_TURN[stairTurnType];
  }
  return SCENE_GUIDE_SUBTITLE[sceneId];
}

export function fmtCmVal(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '待填';
  return `${Number.isInteger(v) ? v : v.toFixed(1)} cm`;
}

function estimateBadgeWidth(text: string): number {
  let units = 0;
  for (const ch of text) {
    units += ch.charCodeAt(0) > 127 ? 11.2 : 6.7;
  }
  return Math.max(76, Math.ceil(units + 30));
}

export interface PhotoMeasureCallout {
  readonly fieldKey: string;
  readonly indexNum: string; // '1'..'5'
  readonly shortLabel: string;
  readonly valueCm: number | null;
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
  readonly badgeX: number;
  readonly badgeY: number;
  /** Optional extension ticks from real surface corner to arrow endpoint */
  readonly ext1?: readonly [number, number];
  readonly ext2?: readonly [number, number];
  /** Draw a slim leader from badge to arrow midpoint */
  readonly leader?: boolean;
  /** Override leader anchor point on the arrow (defaults to midpoint) */
  readonly anchor?: readonly [number, number];
}

export const PhotoMeasureOverlayItem: React.FC<{
  readonly item: PhotoMeasureCallout;
  readonly active: boolean;
  readonly showValue?: boolean;
  readonly pillScale?: number;
  readonly muted?: boolean;
  readonly filterId?: string;
  readonly onHighlightField?: (fieldKey: string | null) => void;
  readonly onSelectField?: (fieldKey: string) => void;
}> = ({
  item,
  active,
  showValue = true,
  pillScale = 1,
  muted = false,
  filterId = 'fit-pill-shadow',
  onHighlightField,
  onSelectField,
}) => {
  const { x1, y1, x2, y2, badgeX, badgeY, ext1, ext2, leader, anchor } = item;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const px = -uy;
  const py = ux;

  const headLen = Math.min(9.5, Math.max(5.5, len * 0.22)) * (active && pillScale > 1 ? 1.15 : 1);
  const headHalfW = (len < 42 ? 3.2 : 4) * (active && pillScale > 1 ? 1.15 : 1);
  const a1Tip = `${x1.toFixed(1)},${y1.toFixed(1)}`;
  const a1L = `${(x1 + ux * headLen + px * headHalfW).toFixed(1)},${(y1 + uy * headLen + py * headHalfW).toFixed(1)}`;
  const a1R = `${(x1 + ux * headLen - px * headHalfW).toFixed(1)},${(y1 + uy * headLen - py * headHalfW).toFixed(1)}`;

  const a2Tip = `${x2.toFixed(1)},${y2.toFixed(1)}`;
  const a2L = `${(x2 - ux * headLen + px * headHalfW).toFixed(1)},${(y2 - uy * headLen + py * headHalfW).toFixed(1)}`;
  const a2R = `${(x2 - ux * headLen - px * headHalfW).toFixed(1)},${(y2 - uy * headLen - py * headHalfW).toFixed(1)}`;

  const tickHalf = 6 * (active && pillScale > 1 ? 1.15 : 1);
  const t1a: Point2D = [x1 + px * tickHalf, y1 + py * tickHalf];
  const t1b: Point2D = [x1 - px * tickHalf, y1 - py * tickHalf];
  const t2a: Point2D = [x2 + px * tickHalf, y2 + py * tickHalf];
  const t2b: Point2D = [x2 - px * tickHalf, y2 - py * tickHalf];

  const strokeColor = active ? DIM_ACTIVE : '#8A5A32';
  const lineWidth = (active ? 2.6 : 1.9) * (active && pillScale > 1 ? 1.2 : 1);
  const haloWidth = (active ? 5.6 : 4.4) * (active && pillScale > 1 ? 1.15 : 1);

  const anchorX = anchor ? anchor[0] : (x1 + x2) / 2;
  const anchorY = anchor ? anchor[1] : (y1 + y2) / 2;

  const valText = fmtCmVal(item.valueCm);
  const labelText = showValue ? `${item.shortLabel} ${valText}` : item.shortLabel;
  const basePillW = estimateBadgeWidth(labelText);
  const pillW = basePillW * pillScale;
  const pillH = 24 * pillScale;
  const clampedBx = Math.max(pillW / 2 + 6, Math.min(594 - pillW / 2, badgeX));
  const clampedBy = Math.max(pillH / 2 + 5, Math.min(395 - pillH / 2, badgeY));
  const interactive = Boolean(onHighlightField || onSelectField);

  return (
    <g
      style={{
        cursor: interactive ? 'pointer' : 'default',
        opacity: muted ? 0.38 : 1,
      }}
      onMouseEnter={onHighlightField ? () => onHighlightField(item.fieldKey) : undefined}
      onMouseLeave={onHighlightField ? () => onHighlightField(null) : undefined}
      onClick={onSelectField ? () => onSelectField(item.fieldKey) : undefined}
      role={interactive ? 'button' : undefined}
      tabIndex={interactive ? 0 : undefined}
      aria-label={interactive ? `${item.shortLabel} ${valText}，点击切换` : undefined}
      onKeyDown={
        onSelectField
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onSelectField(item.fieldKey);
              }
            }
          : undefined
      }
    >
      {ext1 && (
        <>
          <line
            x1={ext1[0]}
            y1={ext1[1]}
            x2={x1}
            y2={y1}
            stroke="#FFFDF7"
            strokeWidth={3.2}
            strokeOpacity={0.82}
          />
          <line
            x1={ext1[0]}
            y1={ext1[1]}
            x2={x1}
            y2={y1}
            stroke={strokeColor}
            strokeWidth={1.15}
            strokeDasharray="3 2.5"
            strokeOpacity={0.88}
          />
        </>
      )}
      {ext2 && (
        <>
          <line
            x1={ext2[0]}
            y1={ext2[1]}
            x2={x2}
            y2={y2}
            stroke="#FFFDF7"
            strokeWidth={3.2}
            strokeOpacity={0.82}
          />
          <line
            x1={ext2[0]}
            y1={ext2[1]}
            x2={x2}
            y2={y2}
            stroke={strokeColor}
            strokeWidth={1.15}
            strokeDasharray="3 2.5"
            strokeOpacity={0.88}
          />
        </>
      )}

      <line
        x1={t1a[0]}
        y1={t1a[1]}
        x2={t1b[0]}
        y2={t1b[1]}
        stroke="#FFFDF7"
        strokeWidth={4}
        strokeOpacity={0.88}
        strokeLinecap="round"
      />
      <line
        x1={t2a[0]}
        y1={t2a[1]}
        x2={t2b[0]}
        y2={t2b[1]}
        stroke="#FFFDF7"
        strokeWidth={4}
        strokeOpacity={0.88}
        strokeLinecap="round"
      />
      <line
        x1={t1a[0]}
        y1={t1a[1]}
        x2={t1b[0]}
        y2={t1b[1]}
        stroke={strokeColor}
        strokeWidth={1.8}
        strokeLinecap="round"
      />
      <line
        x1={t2a[0]}
        y1={t2a[1]}
        x2={t2b[0]}
        y2={t2b[1]}
        stroke={strokeColor}
        strokeWidth={1.8}
        strokeLinecap="round"
      />

      <line
        x1={x1 + ux * 3}
        y1={y1 + uy * 3}
        x2={x2 - ux * 3}
        y2={y2 - uy * 3}
        stroke="#FFFDF7"
        strokeWidth={haloWidth}
        strokeOpacity={0.9}
        strokeLinecap="round"
      />
      <line
        x1={x1 + ux * 3}
        y1={y1 + uy * 3}
        x2={x2 - ux * 3}
        y2={y2 - uy * 3}
        stroke={strokeColor}
        strokeWidth={lineWidth}
        strokeLinecap="round"
      />

      <polygon
        points={`${a1Tip} ${a1L} ${a1R}`}
        fill={strokeColor}
        stroke="#FFFDF7"
        strokeWidth={0.8}
        strokeLinejoin="round"
      />
      <polygon
        points={`${a2Tip} ${a2L} ${a2R}`}
        fill={strokeColor}
        stroke="#FFFDF7"
        strokeWidth={0.8}
        strokeLinejoin="round"
      />

      {leader && (
        <>
          <line
            x1={anchorX}
            y1={anchorY}
            x2={clampedBx}
            y2={clampedBy}
            stroke="#FFFDF7"
            strokeWidth={3.2}
            strokeOpacity={0.86}
          />
          <line
            x1={anchorX}
            y1={anchorY}
            x2={clampedBx}
            y2={clampedBy}
            stroke={strokeColor}
            strokeWidth={1.3}
            strokeDasharray="3.5 2.5"
          />
          <circle
            cx={anchorX}
            cy={anchorY}
            r={3.2}
            fill={strokeColor}
            stroke="#FFFDF7"
            strokeWidth={1.4}
          />
        </>
      )}

      <g filter={`url(#${filterId})`}>
        <rect
          x={clampedBx - pillW / 2}
          y={clampedBy - pillH / 2}
          width={pillW}
          height={pillH}
          rx={12 * pillScale}
          fill={active ? DIM_ACTIVE : '#FFFDF7'}
          fillOpacity={active ? 0.98 : 0.95}
          stroke={active ? DIM_ACTIVE : '#C6B8A3'}
          strokeWidth={active ? 1.6 : 1.15}
        />
        <circle
          cx={clampedBx - pillW / 2 + 13 * pillScale}
          cy={clampedBy}
          r={8 * pillScale}
          fill={active ? '#D9B482' : '#7C5D43'}
        />
        <text
          x={clampedBx - pillW / 2 + 13 * pillScale}
          y={clampedBy + 3.6 * pillScale}
          textAnchor="middle"
          fontSize={10.5 * pillScale}
          fontWeight="700"
          fontFamily="var(--sans)"
          fill={active ? '#1F2A22' : '#FFFDF7'}
        >
          {item.indexNum}
        </text>
        <text
          x={clampedBx - pillW / 2 + 26 * pillScale}
          y={clampedBy + 3.8 * pillScale}
          textAnchor="start"
          fontSize={11.2 * pillScale}
          fontWeight="600"
          fontFamily="var(--sans)"
          fill={active ? '#FFFDF7' : INK}
        >
          {labelText}
        </text>
      </g>
    </g>
  );
};

export function buildPhotoCallouts(
  sceneId: SceneId,
  measurements?: RouteMeasurements,
  stairTurnOverride?: RouteMeasurements['stair']['turnType'],
): readonly PhotoMeasureCallout[] {
  const turnType = stairTurnOverride ?? measurements?.stair.turnType ?? 'QUARTER_90';

  switch (sceneId) {
    case 'DOORWAY':
      return [
        {
          fieldKey: 'doorway.widthCm',
          indexNum: '1',
          shortLabel: '门洞宽',
          valueCm: measurements?.doorway.widthCm.valueCm ?? null,
          x1: 221,
          y1: 35,
          x2: 378,
          y2: 35,
          ext1: [221, 58],
          ext2: [378, 58],
          badgeX: 300,
          badgeY: 22,
        },
        {
          fieldKey: 'doorway.heightCm',
          indexNum: '2',
          shortLabel: '门洞高',
          valueCm: measurements?.doorway.heightCm.valueCm ?? null,
          x1: 184,
          y1: 58,
          x2: 184,
          y2: 368,
          ext1: [221, 58],
          ext2: [221, 368],
          badgeX: 102,
          badgeY: 213,
          leader: true,
        },
      ];

    case 'ELEVATOR':
      return [
        {
          fieldKey: 'elevator.doorWidthCm',
          indexNum: '1',
          shortLabel: '梯门宽',
          valueCm: measurements?.elevator.doorWidthCm.valueCm ?? null,
          x1: 105,
          y1: 36,
          x2: 495,
          y2: 36,
          ext1: [105, 50],
          ext2: [495, 50],
          badgeX: 300,
          badgeY: 24,
        },
        {
          fieldKey: 'elevator.doorHeightCm',
          indexNum: '2',
          shortLabel: '梯门高',
          valueCm: measurements?.elevator.doorHeightCm.valueCm ?? null,
          x1: 94,
          y1: 48,
          x2: 94,
          y2: 366,
          ext1: [105, 48],
          ext2: [105, 366],
          badgeX: 66,
          badgeY: 214,
          leader: true,
        },
        {
          fieldKey: 'elevator.cabinWidthCm',
          indexNum: '3',
          shortLabel: '轿厢宽',
          valueCm: measurements?.elevator.cabinWidthCm.valueCm ?? null,
          x1: 177,
          y1: 162,
          x2: 423,
          y2: 162,
          badgeX: 300,
          badgeY: 162,
        },
        {
          fieldKey: 'elevator.cabinDepthCm',
          indexNum: '4',
          shortLabel: '轿厢深',
          valueCm: measurements?.elevator.cabinDepthCm.valueCm ?? null,
          x1: 472,
          y1: 350,
          x2: 416,
          y2: 280,
          ext1: [488, 350],
          ext2: [423, 276],
          badgeX: 356,
          badgeY: 332,
          leader: true,
          anchor: [444, 315],
        },
        {
          fieldKey: 'elevator.cabinHeightCm',
          indexNum: '5',
          shortLabel: '轿厢高',
          valueCm: measurements?.elevator.cabinHeightCm.valueCm ?? null,
          x1: 414,
          y1: 108,
          x2: 414,
          y2: 276,
          ext1: [423, 108],
          ext2: [423, 276],
          badgeX: 500,
          badgeY: 194,
          leader: true,
        },
      ];

    case 'L_CORRIDOR':
      return [
        {
          fieldKey: 'lCorridor.width1Cm',
          indexNum: '1',
          shortLabel: '转弯前廊宽',
          valueCm: measurements?.lCorridor.width1Cm.valueCm ?? null,
          x1: 69,
          y1: 343,
          x2: 139,
          y2: 369,
          badgeX: 256,
          badgeY: 356,
          leader: true,
        },
        {
          fieldKey: 'lCorridor.width2Cm',
          indexNum: '2',
          shortLabel: '转弯后廊宽',
          valueCm: measurements?.lCorridor.width2Cm.valueCm ?? null,
          x1: 415,
          y1: 176,
          x2: 396,
          y2: 207,
          badgeX: 360,
          badgeY: 286,
          leader: true,
        },
        {
          fieldKey: 'lCorridor.ceilingHeightCm',
          indexNum: '3',
          shortLabel: '顶面净高',
          valueCm: measurements?.lCorridor.ceilingHeightCm.valueCm ?? null,
          x1: 235,
          y1: 20,
          x2: 236,
          y2: 98,
          badgeX: 118,
          badgeY: 59,
          leader: true,
        },
      ];

    case 'T_JUNCTION':
      return [
        {
          fieldKey: 'tJunction.mainWidthCm',
          indexNum: '1',
          shortLabel: '主走廊宽',
          valueCm: measurements?.tJunction.mainWidthCm.valueCm ?? null,
          x1: 152,
          y1: 100,
          x2: 152,
          y2: 146,
          badgeX: 152,
          badgeY: 56,
          leader: true,
          anchor: [152, 100],
        },
        {
          fieldKey: 'tJunction.branchWidthCm',
          indexNum: '2',
          shortLabel: '支路入口宽',
          valueCm: measurements?.tJunction.branchWidthCm.valueCm ?? null,
          x1: 249,
          y1: 218,
          x2: 351,
          y2: 218,
          badgeX: 124,
          badgeY: 252,
          leader: true,
          anchor: [250, 218],
        },
        {
          fieldKey: 'tJunction.branchDepthCm',
          indexNum: '3',
          shortLabel: '支路进深',
          valueCm: measurements?.tJunction.branchDepthCm.valueCm ?? null,
          x1: 382,
          y1: 149,
          x2: 392,
          y2: 381,
          ext1: [352, 149],
          ext2: [362, 381],
          badgeX: 498,
          badgeY: 265,
          leader: true,
        },
      ];

    case 'STAIR': {
      if (turnType === 'STRAIGHT') {
        return [
          {
            fieldKey: 'stair.lowerWidthCm',
            indexNum: '1',
            shortLabel: '下梯段宽',
            valueCm: measurements?.stair.lowerWidthCm.valueCm ?? null,
            x1: 132,
            y1: 296,
            x2: 172,
            y2: 314,
            badgeX: 256,
            badgeY: 326,
            leader: true,
          },
          {
            fieldKey: 'stair.upperWidthCm',
            indexNum: '2',
            shortLabel: '上梯段宽',
            valueCm: measurements?.stair.upperWidthCm.valueCm ?? null,
            x1: 422,
            y1: 138,
            x2: 464,
            y2: 147,
            badgeX: 488,
            badgeY: 224,
            leader: true,
          },
          {
            fieldKey: 'stair.headroomCm',
            indexNum: '3',
            shortLabel: '垂直净空',
            valueCm: measurements?.stair.headroomCm.valueCm ?? null,
            x1: 212,
            y1: 126,
            x2: 212,
            y2: 248,
            badgeX: 116,
            badgeY: 184,
            leader: true,
          },
          {
            fieldKey: 'stair.landingWidthCm',
            indexNum: '4',
            shortLabel: '平台宽',
            valueCm: measurements?.stair.landingWidthCm.valueCm ?? null,
            x1: 279,
            y1: 229,
            x2: 377,
            y2: 226,
            badgeX: 354,
            badgeY: 276,
            leader: true,
          },
          {
            fieldKey: 'stair.landingDepthCm',
            indexNum: '5',
            shortLabel: '平台深',
            valueCm: measurements?.stair.landingDepthCm.valueCm ?? null,
            x1: 240,
            y1: 215,
            x2: 278,
            y2: 229,
            badgeX: 326,
            badgeY: 126,
            leader: true,
          },
        ];
      }

      if (turnType === 'HALF_180') {
        return [
          {
            fieldKey: 'stair.lowerWidthCm',
            indexNum: '1',
            shortLabel: '下梯段宽',
            valueCm: measurements?.stair.lowerWidthCm.valueCm ?? null,
            x1: 266,
            y1: 286,
            x2: 271,
            y2: 344,
            badgeX: 350,
            badgeY: 368,
            leader: true,
          },
          {
            fieldKey: 'stair.upperWidthCm',
            indexNum: '2',
            shortLabel: '上梯段宽',
            valueCm: measurements?.stair.upperWidthCm.valueCm ?? null,
            x1: 288,
            y1: 126,
            x2: 288,
            y2: 170,
            badgeX: 364,
            badgeY: 66,
            leader: true,
          },
          {
            fieldKey: 'stair.headroomCm',
            indexNum: '3',
            shortLabel: '垂直净空',
            valueCm: measurements?.stair.headroomCm.valueCm ?? null,
            x1: 186,
            y1: 182,
            x2: 186,
            y2: 326,
            badgeX: 106,
            badgeY: 254,
            leader: true,
          },
          {
            fieldKey: 'stair.landingWidthCm',
            indexNum: '4',
            shortLabel: '平台宽',
            valueCm: measurements?.stair.landingWidthCm.valueCm ?? null,
            x1: 468,
            y1: 182,
            x2: 498,
            y2: 286,
            badgeX: 484,
            badgeY: 124,
            leader: true,
            anchor: [480, 224],
          },
          {
            fieldKey: 'stair.landingDepthCm',
            indexNum: '5',
            shortLabel: '平台深',
            valueCm: measurements?.stair.landingDepthCm.valueCm ?? null,
            x1: 378,
            y1: 287,
            x2: 535,
            y2: 287,
            badgeX: 484,
            badgeY: 334,
            leader: true,
            anchor: [456, 287],
          },
        ];
      }

      // QUARTER_90 (default 90° L-turn staircase)
      return [
        {
          fieldKey: 'stair.lowerWidthCm',
          indexNum: '1',
          shortLabel: '下梯段宽',
          valueCm: measurements?.stair.lowerWidthCm.valueCm ?? null,
          x1: 212,
          y1: 290,
          x2: 250,
          y2: 327,
          badgeX: 116,
          badgeY: 356,
          leader: true,
        },
        {
          fieldKey: 'stair.upperWidthCm',
          indexNum: '2',
          shortLabel: '上梯段宽',
          valueCm: measurements?.stair.upperWidthCm.valueCm ?? null,
          x1: 317,
          y1: 158,
          x2: 372,
          y2: 130,
          badgeX: 472,
          badgeY: 74,
          leader: true,
        },
        {
          fieldKey: 'stair.headroomCm',
          indexNum: '3',
          shortLabel: '垂直净空',
          valueCm: measurements?.stair.headroomCm.valueCm ?? null,
          x1: 235,
          y1: 91,
          x2: 235,
          y2: 276,
          badgeX: 122,
          badgeY: 178,
          leader: true,
        },
        {
          fieldKey: 'stair.landingWidthCm',
          indexNum: '4',
          shortLabel: '平台宽',
          valueCm: measurements?.stair.landingWidthCm.valueCm ?? null,
          x1: 401,
          y1: 242,
          x2: 506,
          y2: 248,
          badgeX: 454,
          badgeY: 300,
          leader: true,
        },
        {
          fieldKey: 'stair.landingDepthCm',
          indexNum: '5',
          shortLabel: '平台深',
          valueCm: measurements?.stair.landingDepthCm.valueCm ?? null,
          x1: 486,
          y1: 179,
          x2: 479,
          y2: 244,
          badgeX: 506,
          badgeY: 134,
          leader: true,
          anchor: [483, 211],
        },
      ];
    }
  }
}
