import React, { useMemo, useState } from 'react';
import * as Slider from '@radix-ui/react-slider';
import * as Switch from '@radix-ui/react-switch';
import {
  AlertTriangle,
  Camera,
  Check,
  MessageSquarePlus,
  Ruler,
  SlidersHorizontal,
} from 'lucide-react';
import {
  BUILDING_PRESETS,
  computeSweptEnvelopeRings,
  CUSTOM_FURNITURE_PRESETS,
  evaluateRouteFit,
} from '../../shared/engine';
import type {
  BuildingPathParams,
  CorridorTurnEvaluation,
  ElevatorEntryEvaluation,
  FurnitureMaster,
  Market,
  MarketGateEvaluation,
  Point2D,
  RouteFitSummary,
} from '../../shared/types';
import { cn } from '../lib/utils';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { SegmentedControl } from './ui/segmented-control';

interface FitCheckWidgetProps {
  readonly masters: readonly FurnitureMaster[];
  readonly master: FurnitureMaster;
  readonly market: Market;
  readonly activeEval: MarketGateEvaluation;
  readonly building: BuildingPathParams;
  readonly carryMode: 'WHOLE_TABLE' | 'SPLIT_CARTONS';
  readonly inspectAngleDeg: number;
  readonly routeFit: RouteFitSummary;
  readonly wholeMarginCm: number;
  readonly splitMarginCm: number;
  readonly onSelectSku: (sku: string) => void;
  readonly onSelectPreset: (presetId: string) => void;
  readonly onUpdateBuilding: (patch: Partial<BuildingPathParams>) => void;
  readonly onChangeCarryMode: (mode: 'WHOLE_TABLE' | 'SPLIT_CARTONS') => void;
  readonly onChangeInspectAngle: (deg: number) => void;
  readonly onOpenPhotoCalibrator: (scene: 'ELEVATOR_FLOOR' | 'CORRIDOR_CORNER') => void;
  readonly onTriggerCta: () => void;
  readonly onLogBuyerQuestion: (
    category: 'FIT' | 'MATERIAL' | 'DELIVERY',
    questionZh: string,
  ) => void;
}

interface CustomItemDraft {
  readonly presetId: string;
  readonly labelZh: string;
  readonly lengthCm: number;
  readonly widthCm: number;
  readonly heightCm: number;
  readonly detachable: boolean;
}

function buildSyntheticMaster(custom: CustomItemDraft): FurnitureMaster {
  const l = Math.max(40, Math.min(320, Math.round(custom.lengthCm || 140)));
  const w = Math.max(20, Math.min(160, Math.round(custom.widthCm || 80)));
  const h = Math.max(20, Math.min(220, Math.round(custom.heightCm || 75)));
  const foundPreset = CUSTOM_FURNITURE_PRESETS.find((p) => p.id === custom.presetId);
  const usePresetBoxes =
    foundPreset &&
    foundPreset.lengthCm === l &&
    foundPreset.widthCm === w &&
    foundPreset.heightCm === h &&
    foundPreset.detachable === custom.detachable;

  const boxA = usePresetBoxes
    ? {
        lengthMm: foundPreset.boxACm[0] * 10,
        widthMm: foundPreset.boxACm[1] * 10,
        heightMm: foundPreset.boxACm[2] * 10,
      }
    : custom.detachable
      ? { lengthMm: (l + 6) * 10, widthMm: (w + 6) * 10, heightMm: 140 }
      : { lengthMm: (l + 6) * 10, widthMm: (w + 6) * 10, heightMm: (h + 6) * 10 };

  const cartons: FurnitureMaster['cartons'] = custom.detachable
    ? [
        {
          id: 'A',
          labelZh: 'A 箱 · 主体扁箱',
          labelEn: 'Carton A',
          partIds: ['TOP'],
          outerDimensions: boxA,
          weightKg: null,
        },
        {
          id: 'B',
          labelZh: 'B 箱 · 支撑配件',
          labelEn: 'Carton B',
          partIds: ['LEGS'],
          outerDimensions:
            usePresetBoxes && foundPreset.boxBCm
              ? {
                  lengthMm: foundPreset.boxBCm[0] * 10,
                  widthMm: foundPreset.boxBCm[1] * 10,
                  heightMm: foundPreset.boxBCm[2] * 10,
                }
              : { lengthMm: Math.min(h + 4, 90) * 10, widthMm: 260, heightMm: 180 },
          weightKg: null,
        },
      ]
    : [
        {
          id: 'A',
          labelZh: '整装单箱',
          labelEn: 'Single Carton',
          partIds: ['TOP', 'LEGS'],
          outerDimensions: boxA,
          weightKg: null,
        },
      ];

  return {
    sku: 'CUSTOM',
    revision: 1,
    muyeTier: '然',
    designNameZh: custom.labelZh || '自定义家具尺寸',
    designNameEn: 'Custom Furniture Fit Check',
    heroImage: '/assets/table-140.webp',
    spaceSceneZh: '按自定义实测尺寸执行几何通关验算。',
    finished: { lengthMm: l * 10, widthMm: w * 10, heightMm: h * 10 },
    displayUnit: 'cm',
    materials: [],
    detachablePartsZh: custom.detachable ? '支持拆腿扁箱分装' : '整装不可拆',
    detachableLegs: custom.detachable,
    cartons,
    careNotesZh: '实测尺寸已含外箱护角估算余量（约 +6 cm）。',
    approval: 'APPROVED',
    evidenceDoc: '自定义入户验算',
  };
}

/**
 * True-scale L-Corridor Plan Drawing powered by `mfogel/polygon-clipping`:
 * - Exact metric scale for corridor (W1, W2) and furniture (L × b)
 * - True 0°–90° swept-path union polygon via polygon-clipping
 * - True rotated pose at inspectAngleDeg + exact red wall-overlap collision polygon
 */
const CorridorPlanSvg: React.FC<{
  readonly elevatorDoorCm: number;
  readonly w1: number;
  readonly w2: number;
  readonly inspectAngleDeg: number;
  readonly evalItem: CorridorTurnEvaluation;
}> = ({ elevatorDoorCm, w1, w2, inspectAngleDeg, evalItem }) => {
  const blocked = evalItem.status === 'BLOCKED' || evalItem.status === 'REVIEW';
  const lenText = `${Math.round(evalItem.lengthCm)} × ${Math.round(evalItem.thicknessCm)} cm`;

  const sweptRings = useMemo(
    () => computeSweptEnvelopeRings(evalItem.sweptEnvelopePolygons),
    [evalItem.sweptEnvelopePolygons],
  );

  // Metric viewport mapping (outer corner (0,0) -> top-right; inner pinch corner -> (w2, w1))
  // Always extend both corridor arms past the full item length so even 220–248 cm items never overlap callouts.
  const armX = Math.max(w2 + 115, evalItem.lengthCm + 28);
  const armY = Math.max(w1 + 95, evalItem.lengthCm + 24);
  const padLeft = 58;
  const padRight = 66;
  const padTop = 38;
  const padBottom = 34;
  const availW = 440 - padLeft - padRight;
  const availH = 256 - padTop - padBottom;
  const scale = Math.min(availW / armX, availH / armY);
  const drawW = armX * scale;
  const drawH = armY * scale;

  const outerRight = padLeft + (availW + drawW) / 2;
  const leftStart = outerRight - drawW;
  const outerTop = padTop;
  const bottomEnd = outerTop + drawH;

  const sx = (xCm: number) => outerRight - xCm * scale;
  const sy = (yCm: number) => outerTop + yCm * scale;
  const toSvgPoints = (pts: readonly Point2D[]) =>
    pts.map(([x, y]) => `${sx(x).toFixed(1)},${sy(y).toFixed(1)}`).join(' ');

  const innerLeft = sx(w2);
  const innerTop = sy(w1);
  const wallThick = 6;
  const poseBlocked = evalItem.poseAtAngle.gapCm < 0;
  const corners = evalItem.poseAtAngle.corners;
  const cx = corners.reduce((acc, p) => acc + sx(p[0]), 0) / 4;
  const cy = corners.reduce((acc, p) => acc + sy(p[1]), 0) / 4;

  return (
    <svg
      viewBox="0 0 440 256"
      className="block h-[224px] w-full sm:h-[256px]"
      role="img"
      aria-label="L型直角楼道真尺度几何包络与干涉图"
    >
      <defs>
        <pattern
          id="collision-hatch"
          width="6"
          height="6"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(45)"
        >
          <line x1="0" y1="0" x2="0" y2="6" stroke="#B8352B" strokeWidth="1.6" strokeOpacity="0.65" />
        </pattern>
      </defs>

      {/* Top max turning length CAD dimension arrow */}
      <line x1={leftStart} y1="10" x2={leftStart} y2={outerTop - 6} stroke="#7C5D43" strokeWidth="0.9" />
      <line x1={outerRight} y1="10" x2={outerRight} y2={outerTop - 6} stroke="#7C5D43" strokeWidth="0.9" />
      <line x1={leftStart + 3} y1="17" x2={outerRight - 3} y2="17" stroke="#7C5D43" strokeWidth="1" />
      <polygon points={`${leftStart},17 ${leftStart + 5},14.8 ${leftStart + 5},19.2`} fill="#7C5D43" />
      <polygon points={`${outerRight},17 ${outerRight - 5},14.8 ${outerRight - 5},19.2`} fill="#7C5D43" />
      <rect x={(leftStart + outerRight) / 2 - 46} y="8" width="92" height="16" rx="4" fill="#FFFDF7" />
      <text
        x={(leftStart + outerRight) / 2}
        y="20"
        textAnchor="middle"
        fontSize="10.5"
        fontFamily="var(--sans)"
        fontWeight="600"
        fill="#7C5D43"
      >
        限长 {evalItem.maxAllowedLengthCm.toFixed(1)} cm
      </text>

      {/* Left Lift Entry Width Dimension */}
      <line x1="36" y1={outerTop} x2={leftStart - 4} y2={outerTop} stroke="#7C5D43" strokeWidth="0.8" />
      <line x1="36" y1={innerTop} x2={leftStart - 4} y2={innerTop} stroke="#7C5D43" strokeWidth="0.8" />
      <line x1="48" y1={outerTop + 3} x2="48" y2={innerTop - 3} stroke="#7C5D43" strokeWidth="1" />
      <polygon points={`48,${outerTop} 45.8,${outerTop + 5} 50.2,${outerTop + 5}`} fill="#7C5D43" />
      <polygon points={`48,${innerTop} 45.8,${innerTop - 5} 50.2,${innerTop - 5}`} fill="#7C5D43" />
      <text x="22" y={(outerTop + innerTop) / 2 - 3} textAnchor="middle" fontSize="9.5" fontFamily="var(--sans)" fontWeight="600" fill="#7C5D43">
        梯门
      </text>
      <text x="22" y={(outerTop + innerTop) / 2 + 10} textAnchor="middle" fontSize="9.5" fontFamily="var(--sans)" fontWeight="600" fill="#7C5D43">
        {elevatorDoorCm} cm
      </text>

      {/* Right W1 Corridor Width Dimension */}
      <line x1={outerRight + 8} y1={outerTop} x2={outerRight + 32} y2={outerTop} stroke="#7C5D43" strokeWidth="0.8" />
      <line x1={outerRight + 8} y1={innerTop} x2={outerRight + 32} y2={innerTop} stroke="#7C5D43" strokeWidth="0.8" />
      <line x1={outerRight + 24} y1={outerTop + 3} x2={outerRight + 24} y2={innerTop - 3} stroke="#7C5D43" strokeWidth="1" />
      <polygon points={`${outerRight + 24},${outerTop} ${outerRight + 21.8},${outerTop + 5} ${outerRight + 26.2},${outerTop + 5}`} fill="#7C5D43" />
      <polygon points={`${outerRight + 24},${innerTop} ${outerRight + 21.8},${innerTop - 5} ${outerRight + 26.2},${innerTop - 5}`} fill="#7C5D43" />
      <text x={outerRight + 46} y={(outerTop + innerTop) / 2 + 4} textAnchor="middle" fontSize="10" fontFamily="var(--sans)" fontWeight="600" fill="#7C5D43">
        {w1} cm
      </text>

      {/* Bottom W2 Corridor Width Dimension */}
      <line x1={innerLeft} y1={bottomEnd + 4} x2={innerLeft} y2={bottomEnd + 22} stroke="#7C5D43" strokeWidth="0.8" />
      <line x1={outerRight} y1={bottomEnd + 4} x2={outerRight} y2={bottomEnd + 22} stroke="#7C5D43" strokeWidth="0.8" />
      <line x1={innerLeft + 3} y1={bottomEnd + 16} x2={outerRight - 3} y2={bottomEnd + 16} stroke="#7C5D43" strokeWidth="1" />
      <polygon points={`${innerLeft},${bottomEnd + 16} ${innerLeft + 5},${bottomEnd + 13.8} ${innerLeft + 5},${bottomEnd + 18.2}`} fill="#7C5D43" />
      <polygon points={`${outerRight},${bottomEnd + 16} ${outerRight - 5},${bottomEnd + 13.8} ${outerRight - 5},${bottomEnd + 18.2}`} fill="#7C5D43" />
      <rect x={(innerLeft + outerRight) / 2 - 22} y={bottomEnd + 9} width="44" height="14" rx="4" fill="#FFFDF7" />
      <text x={(innerLeft + outerRight) / 2} y={bottomEnd + 20} textAnchor="middle" fontSize="10" fontFamily="var(--sans)" fontWeight="600" fill="#7C5D43">
        {w2} cm
      </text>

      {/* Corridor Floor Subtle Tinted Area */}
      <polygon
        points={`${leftStart},${outerTop} ${outerRight},${outerTop} ${outerRight},${bottomEnd} ${innerLeft},${bottomEnd} ${innerLeft},${innerTop} ${leftStart},${innerTop}`}
        fill="#FAF7F0"
      />

      {/* Exact 0°–90° Swept-Path Envelope Union (computed via mfogel/polygon-clipping) */}
      {sweptRings.map((ring, idx) => (
        <polygon
          key={idx}
          points={toSvgPoints(ring)}
          fill={blocked ? 'rgba(184, 53, 43, 0.08)' : 'rgba(35, 83, 58, 0.09)'}
          stroke={blocked ? 'rgba(184, 53, 43, 0.25)' : 'rgba(35, 83, 58, 0.28)'}
          strokeWidth="0.9"
          strokeDasharray="3 2.5"
        />
      ))}

      {/* Double-Line Architectural Corridor Walls */}
      <polygon
        points={`${leftStart},${outerTop - wallThick} ${outerRight + wallThick},${outerTop - wallThick} ${outerRight + wallThick},${bottomEnd} ${outerRight},${bottomEnd} ${outerRight},${outerTop} ${leftStart},${outerTop}`}
        fill="#E0D9CA"
        stroke="#1F211C"
        strokeWidth="1.2"
      />
      <polygon
        points={`${leftStart},${innerTop} ${innerLeft},${innerTop} ${innerLeft},${bottomEnd} ${innerLeft - wallThick},${bottomEnd} ${innerLeft - wallThick},${innerTop + wallThick} ${leftStart},${innerTop + wallThick}`}
        fill="#E0D9CA"
        stroke="#1F211C"
        strokeWidth="1.2"
      />

      {/* Exact Furniture Footprint at inspectAngleDeg */}
      <polygon
        points={toSvgPoints(corners)}
        fill={
          poseBlocked
            ? 'rgba(184, 53, 43, 0.14)'
            : blocked
              ? 'rgba(154, 91, 19, 0.14)'
              : 'rgba(255, 253, 247, 0.92)'
        }
        stroke={poseBlocked ? '#B8352B' : blocked ? '#9A5B13' : '#1F2A22'}
        strokeWidth="1.6"
      />

      {/* Exact Wall-Corner Interference Polygon (Sutherland-Hodgman + polygon-clipping verified) */}
      {evalItem.poseAtAngle.collisionPolygon.length >= 3 && (
        <g>
          <polygon
            points={toSvgPoints(evalItem.poseAtAngle.collisionPolygon)}
            fill="url(#collision-hatch)"
            stroke="#B8352B"
            strokeWidth="1.8"
          />
          <circle cx={innerLeft} cy={innerTop} r="4.5" fill="#B8352B" />
        </g>
      )}

      {/* Furniture Dimension Callout Pill */}
      <g transform={`translate(${Math.max(leftStart + 50, Math.min(outerRight - 50, cx))}, ${Math.max(outerTop + 14, Math.min(bottomEnd - 14, cy))})`}>
        <rect
          x="-46"
          y="-10"
          width="92"
          height="20"
          rx="5"
          fill="#FFFDF7"
          fillOpacity="0.94"
          stroke={poseBlocked ? '#B8352B' : '#BFB8A9'}
          strokeWidth="1"
        />
        <text
          x="0"
          y="3.5"
          textAnchor="middle"
          fontSize="9.5"
          fontFamily="var(--sans)"
          fontWeight="600"
          fill={poseBlocked ? '#B8352B' : '#1F211C'}
        >
          {lenText}
        </text>
      </g>

      {/* Collision Callout Chip in Inner Quadrant */}
      {blocked && (
        <g>
          <rect
            x={Math.max(leftStart + 4, innerLeft - 146)}
            y={Math.min(bottomEnd - 26, innerTop + 14)}
            width="138"
            height="22"
            rx="6"
            fill="#FDF2F0"
            stroke="#B8352B"
            strokeWidth="1"
          />
          <text
            x={Math.max(leftStart + 4, innerLeft - 146) + 69}
            y={Math.min(bottomEnd - 26, innerTop + 14) + 14.5}
            textAnchor="middle"
            fontSize="9.5"
            fontFamily="var(--sans)"
            fontWeight="600"
            fill="#B8352B"
          >
            {poseBlocked
              ? `θ=${inspectAngleDeg}° 干涉 ${evalItem.poseAtAngle.collisionAreaCm2.toFixed(0)} cm²`
              : `θ=${evalItem.firstCollisionAngleDeg?.toFixed(1) ?? '16.4'}° 起触内拐角`}
          </text>
        </g>
      )}
    </svg>
  );
};

/**
 * Dual-Elevation Architectural Elevator Drawing (Proportional Carton + Unified Radius Chips)
 */
const ElevatorDualElevationSvg: React.FC<{
  readonly building: BuildingPathParams;
  readonly evalItem: ElevatorEntryEvaluation;
}> = ({ building, evalItem }) => {
  const [L, , H] = evalItem.dimsCm;
  const tilt = evalItem.cabinStaticTiltDeg ?? 31;
  const doorBlocked = evalItem.doorWidthMarginCm < 0;
  const cabinFits = evalItem.cabinStaticFits;

  // Proportional scale for side section inside cabin rect (66..184 = 118px, 24..152 = 128px)
  const cabPxW = 118;
  const cabPxH = 128;
  const pxScale = Math.min(cabPxW / Math.max(100, building.cabinDepthCm), cabPxH / Math.max(180, building.cabinHeightCm));
  const boxLenPx = Math.min(cabPxH * 1.18, Math.max(36, L * pxScale));
  const boxThkPx = Math.max(8, Math.min(28, H * pxScale));
  const radTilt = (tilt * Math.PI) / 180;
  const boxCx = 66 + cabPxW / 2;
  const boxCy = 152 - Math.min(cabPxH / 2, (boxLenPx * Math.cos(radTilt) + boxThkPx * Math.sin(radTilt)) / 2 + 4);

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      {/* Left: Cabin Side Section */}
      <div className="flex flex-col items-center">
        <div className="mb-1.5 w-full text-left text-[12.5px] font-semibold text-[#1F211C]">
          轿厢侧立面 · {evalItem.itemLabelZh}{' '}
          <span className="font-mono-tech font-normal text-[#5C5E55]">
            ({building.cabinWidthCm}×{building.cabinDepthCm}×{building.cabinHeightCm} cm)
          </span>
        </div>
        <svg
          viewBox="0 0 240 182"
          className="block h-[182px] w-full"
          role="img"
          aria-label="电梯轿厢侧立面斜放几何图"
        >
          <line x1="66" y1="14" x2="184" y2="14" stroke="#7C5D43" strokeWidth="0.9" />
          <polygon points="64,14 69,12 69,16" fill="#7C5D43" />
          <polygon points="186,14 181,12 181,16" fill="#7C5D43" />
          <rect x="99" y="6" width="52" height="14" rx="4" fill="#FFFDF7" />
          <text x="125" y="16" textAnchor="middle" fontSize="10" fontFamily="var(--sans)" fill="#7C5D43">
            {building.cabinWidthCm} cm
          </text>

          <line x1="42" y1="26" x2="42" y2="150" stroke="#7C5D43" strokeWidth="0.9" />
          <polygon points="42,24 40,29 44,29" fill="#7C5D43" />
          <polygon points="42,152 40,147 44,147" fill="#7C5D43" />
          <text x="20" y="92" textAnchor="middle" fontSize="10" fontFamily="var(--sans)" fill="#7C5D43">
            {building.cabinHeightCm} cm
          </text>

          <rect x="60" y="24" width="6" height="128" fill="#E8E3D8" stroke="#1F211C" strokeWidth="1.2" />
          <rect x="184" y="24" width="6" height="128" fill="#E8E3D8" stroke="#1F211C" strokeWidth="1.2" />
          <rect x="66" y="24" width="118" height="128" fill="#FAF7F0" stroke="#1F211C" strokeWidth="1.3" />

          <line x1="50" y1="152" x2="200" y2="152" stroke="#1F211C" strokeWidth="1.2" />
          {[56, 68, 80, 92, 104, 116, 128, 140, 152, 164, 176, 188].map((hx) => (
            <line key={hx} x1={hx} y1="152" x2={hx - 6} y2="159" stroke="#7C5D43" strokeWidth="0.8" />
          ))}

          {/* Proportional Carton Inside Cabin */}
          <g transform={`translate(${boxCx.toFixed(1)}, ${boxCy.toFixed(1)}) rotate(${tilt.toFixed(1)})`}>
            <rect
              x={-boxThkPx / 2}
              y={-boxLenPx / 2}
              width={boxThkPx}
              height={boxLenPx}
              rx="2"
              fill={cabinFits ? '#F3F0E8' : '#FDF2F0'}
              stroke={cabinFits ? '#1F2A22' : '#B8352B'}
              strokeWidth="1.4"
            />
          </g>

          <rect x="99" y="79" width="52" height="18" rx="5" fill="#FFFDF7" stroke="#BFB8A9" strokeWidth="0.9" />
          <text x="125" y="91.5" textAnchor="middle" fontSize="10" fontFamily="var(--sans)" fontWeight="600" fill="#7C5D43">
            {Math.round(L)} cm
          </text>

          {tilt > 0 ? (
            <text x="125" y="144" textAnchor="middle" fontSize="9.5" fontFamily="var(--sans)" fontWeight="600" fill="#7C5D43">
              斜倾 {tilt.toFixed(0)}°
            </text>
          ) : (
            <text x="125" y="144" textAnchor="middle" fontSize="9.5" fontFamily="var(--sans)" fontWeight="600" fill="#23533A">
              平放 0° 可入
            </text>
          )}

          <line x1="68" y1="170" x2="182" y2="170" stroke="#7C5D43" strokeWidth="0.9" />
          <polygon points="66,170 71,168 71,172" fill="#7C5D43" />
          <polygon points="184,170 179,168 179,172" fill="#7C5D43" />
          <rect x="99" y="162" width="52" height="14" rx="4" fill="#FFFDF7" />
          <text x="125" y="172" textAnchor="middle" fontSize="10" fontFamily="var(--sans)" fill="#7C5D43">
            {building.cabinDepthCm} cm
          </text>
        </svg>

        <div
          className={cn(
            'mt-1.5 w-full rounded-[var(--radius-md)] px-3 py-1.5 text-center text-[12px] font-medium',
            cabinFits ? 'bg-[#EDF4EF] text-[#23533A]' : 'bg-[#FDF2F0] text-[#B8352B]',
          )}
        >
          {cabinFits ? '理论静态可放 · 轿厢对角可容' : '轿厢内部静态尺寸超限'}
        </div>
      </div>

      {/* Right: Doorway Front Elevation */}
      <div className="flex flex-col items-center">
        <div className="mb-1.5 w-full text-left text-[12.5px] font-semibold text-[#1F211C]">
          楼栋门洞正立面
        </div>
        <svg
          viewBox="0 0 240 182"
          className="block h-[182px] w-full"
          role="img"
          aria-label="电梯门洞正立面净宽干涉图"
        >
          <rect x="44" y="16" width="152" height="136" rx="4" fill="#F3F0E8" stroke="#7C5D43" strokeWidth="0.9" />
          <rect x="70" y="28" width="96" height="6" fill="#E8E3D8" stroke="#1F211C" strokeWidth="1.2" />
          <rect x="74" y="34" width="88" height="118" fill="#FFFDF7" stroke="#1F211C" strokeWidth="1.3" />
          <line x1="118" y1="34" x2="118" y2="152" stroke="#BFB8A9" strokeWidth="1" />

          <rect x="176" y="78" width="11" height="24" rx="2" fill="#FFFDF7" stroke="#1F211C" strokeWidth="1" />
          <polygon points="181.5,83 179,87 184,87" fill="none" stroke="#1F211C" strokeWidth="0.9" />
          <polygon points="181.5,97 179,93 184,93" fill="none" stroke="#1F211C" strokeWidth="0.9" />

          {doorBlocked && (
            <g>
              <rect x="71" y="34" width="4.5" height="118" fill="rgba(184, 53, 43, 0.35)" stroke="#B8352B" strokeWidth="1" />
              <rect x="160.5" y="34" width="4.5" height="118" fill="rgba(184, 53, 43, 0.35)" stroke="#B8352B" strokeWidth="1" />
            </g>
          )}

          <line x1="77" y1="88" x2="159" y2="88" stroke="#7C5D43" strokeWidth="1" />
          <polygon points="75,88 80,86 80,90" fill="#7C5D43" />
          <polygon points="161,88 156,86 156,90" fill="#7C5D43" />
          <rect x="92" y="76" width="52" height="14" rx="4" fill="#FFFDF7" />
          <text x="118" y="86" textAnchor="middle" fontSize="10.5" fontFamily="var(--sans)" fontWeight="600" fill="#7C5D43">
            {building.elevatorDoorWidthCm.toFixed(1)} cm
          </text>

          <line x1="34" y1="152" x2="206" y2="152" stroke="#1F211C" strokeWidth="1.2" />

          <line x1="71" y1="154" x2="71" y2="173" stroke="#5C5E55" strokeWidth="0.8" />
          <line x1="165" y1="154" x2="165" y2="173" stroke="#5C5E55" strokeWidth="0.8" />
          <line x1="74" y1="168" x2="162" y2="168" stroke="#7C5D43" strokeWidth="1" />
          <polygon points="71,168 76,166 76,170" fill="#7C5D43" />
          <polygon points="165,168 160,166 160,170" fill="#7C5D43" />
          <rect x="92" y="160" width="52" height="14" rx="4" fill="#FFFDF7" />
          <text
            x="118"
            y="170"
            textAnchor="middle"
            fontSize="10.5"
            fontFamily="var(--sans)"
            fontWeight="600"
            fill={doorBlocked ? '#B8352B' : '#23533A'}
          >
            {evalItem.minRequiredDoorWidthCm.toFixed(1)} cm
          </text>
        </svg>

        <div
          className={cn(
            'mt-1.5 w-full rounded-[var(--radius-md)] px-3 py-1.5 text-center text-[12px] font-medium',
            doorBlocked ? 'bg-[#FDF2F0] text-[#B8352B]' : 'bg-[#EDF4EF] text-[#23533A]',
          )}
        >
          {doorBlocked
            ? `门宽差 ${Math.abs(evalItem.doorWidthMarginCm).toFixed(1)} cm · 需 ${evalItem.minRequiredDoorWidthCm.toFixed(1)} cm`
            : `门洞净宽可过 · 余量 +${evalItem.doorWidthMarginCm.toFixed(1)} cm`}
        </div>
      </div>
    </div>
  );
};

export const FitCheckWidget: React.FC<FitCheckWidgetProps> = ({
  masters,
  master,
  market,
  activeEval,
  building,
  carryMode,
  inspectAngleDeg,
  routeFit,
  wholeMarginCm,
  splitMarginCm,
  onSelectSku,
  onSelectPreset,
  onUpdateBuilding,
  onChangeCarryMode,
  onChangeInspectAngle,
  onOpenPhotoCalibrator,
  onTriggerCta,
  onLogBuyerQuestion,
}) => {
  const [manualView, setManualView] = useState<'AUTO' | 'CORRIDOR' | 'ELEVATOR'>('AUTO');
  const [useCustomItem, setUseCustomItem] = useState<boolean>(false);
  const [showAdvancedDims, setShowAdvancedDims] = useState<boolean>(false);
  const [customItem, setCustomItem] = useState<CustomItemDraft>({
    presetId: CUSTOM_FURNITURE_PRESETS[0]!.id,
    labelZh: CUSTOM_FURNITURE_PRESETS[0]!.labelZh,
    lengthCm: CUSTOM_FURNITURE_PRESETS[0]!.lengthCm,
    widthCm: CUSTOM_FURNITURE_PRESETS[0]!.widthCm,
    heightCm: CUSTOM_FURNITURE_PRESETS[0]!.heightCm,
    detachable: CUSTOM_FURNITURE_PRESETS[0]!.detachable,
  });

  const syntheticMaster = useMemo(() => buildSyntheticMaster(customItem), [customItem]);
  const effectiveMaster = useCustomItem ? syntheticMaster : master;

  const cleanGateForCustom = useMemo<MarketGateEvaluation>(
    () => ({ ...activeEval, publishAllowed: true, requiresZoneInquiry: false }),
    [activeEval],
  );

  // Live per-SKU quick compatibility badges against the currently selected building
  const catalogQuickFits = useMemo(() => {
    const map: Record<string, { readonly status: RouteFitSummary['overallStatus']; readonly marginCm: number }> = {};
    for (const m of masters) {
      const mode = m.detachableLegs ? 'SPLIT_CARTONS' : 'WHOLE_TABLE';
      const summary = evaluateRouteFit(m, building, mode, cleanGateForCustom, 45);
      map[m.sku] = { status: summary.overallStatus, marginCm: summary.worstWidthMarginCm };
    }
    return map;
  }, [masters, building, cleanGateForCustom]);

  const customWholeFit = useMemo(
    () => evaluateRouteFit(syntheticMaster, building, 'WHOLE_TABLE', cleanGateForCustom, inspectAngleDeg),
    [syntheticMaster, building, cleanGateForCustom, inspectAngleDeg],
  );
  const customSplitFit = useMemo(
    () => evaluateRouteFit(syntheticMaster, building, 'SPLIT_CARTONS', cleanGateForCustom, inspectAngleDeg),
    [syntheticMaster, building, cleanGateForCustom, inspectAngleDeg],
  );

  const effectiveDetachable = effectiveMaster.detachableLegs;
  const effectiveCarryMode = effectiveDetachable ? carryMode : 'WHOLE_TABLE';
  const effectiveWholeMargin = useCustomItem ? customWholeFit.worstWidthMarginCm : wholeMarginCm;
  const effectiveSplitMargin = useCustomItem ? customSplitFit.worstWidthMarginCm : splitMarginCm;
  const effectiveRouteFit = useCustomItem
    ? effectiveCarryMode === 'SPLIT_CARTONS'
      ? customSplitFit
      : customWholeFit
    : routeFit;

  const fmtCm = (mm: number) => Math.round(mm / 10);
  const lCm = fmtCm(effectiveMaster.finished.lengthMm);
  const wCm = fmtCm(effectiveMaster.finished.widthMm);
  const hCm = fmtCm(effectiveMaster.finished.heightMm);

  const primaryCorridor =
    effectiveCarryMode === 'WHOLE_TABLE'
      ? effectiveRouteFit.corridorEvaluations.reduce((best, cur) =>
          cur.corridorWidthMarginCm > best.corridorWidthMarginCm ? cur : best,
        )
      : effectiveRouteFit.corridorEvaluations.reduce((worst, cur) =>
          cur.corridorWidthMarginCm < worst.corridorWidthMarginCm ? cur : worst,
        );
  const primaryElevator = effectiveRouteFit.elevatorEvaluations.reduce((worst, cur) =>
    cur.doorWidthMarginCm < worst.doorWidthMarginCm ? cur : worst,
  );

  const elevatorHasBlock =
    primaryElevator.status === 'BLOCKED' || primaryElevator.status === 'REVIEW';
  const elevatorHasWarn = primaryElevator.status === 'TOUCH';
  const corridorHasBlock =
    primaryCorridor.status === 'BLOCKED' || primaryCorridor.status === 'REVIEW';
  const corridorHasWarn = primaryCorridor.status === 'TOUCH';

  const showElevator =
    manualView === 'ELEVATOR' ||
    (manualView === 'AUTO' &&
      (elevatorHasBlock ||
        (!corridorHasBlock &&
          (effectiveRouteFit.bottleneckStage === 'ELEVATOR_DOOR' ||
            effectiveRouteFit.bottleneckStage === 'ELEVATOR_CABIN'))));

  const activeMargin = showElevator
    ? primaryElevator.doorWidthMarginCm
    : primaryCorridor.corridorWidthMarginCm;

  const activeItemBlocked = showElevator ? elevatorHasBlock : corridorHasBlock;
  const activeItemWarn = showElevator ? elevatorHasWarn : corridorHasWarn;

  const statusColor = activeItemBlocked
    ? 'text-[#B8352B]'
    : activeItemWarn
      ? 'text-[#9A5B13]'
      : 'text-[#23533A]';

  const statusTone = activeItemBlocked ? 'danger' : activeItemWarn ? 'warn' : 'pass';
  const statusLabelZh = activeItemBlocked
    ? showElevator
      ? '电梯通道受阻'
      : '楼道转角受阻'
    : activeItemWarn
      ? '擦边临界 · 需实测'
      : '可顺利入户';

  const isRouteBlocked =
    effectiveRouteFit.overallStatus === 'BLOCKED' || effectiveRouteFit.overallStatus === 'REVIEW';

  const nodes = [
    { id: 'UNLOAD', label: '卸货点', blocked: false, target: null as 'CORRIDOR' | 'ELEVATOR' | null },
    {
      id: 'ELEVATOR',
      label: `电梯 ${building.elevatorDoorWidthCm}cm`,
      blocked: elevatorHasBlock,
      target: 'ELEVATOR' as const,
    },
    {
      id: 'CORRIDOR',
      label: `拐角 ${building.corridorWidth1Cm}cm`,
      blocked: corridorHasBlock,
      target: 'CORRIDOR' as const,
    },
    {
      id: 'ROOM',
      label: `入室 ${building.roomDoorWidthCm}cm`,
      blocked: isRouteBlocked && effectiveRouteFit.bottleneckStage === 'ROOM_DOOR',
      target: null as 'CORRIDOR' | 'ELEVATOR' | null,
    },
  ] as const;

  const formatSigned = (v: number) => (v >= 0 ? `+${v.toFixed(1)}` : `−${Math.abs(v).toFixed(1)}`);

  return (
    <main
      role="tabpanel"
      aria-label="入户测算 Room & Lift Fit Check"
      className="min-w-0 flex-1 bg-[#F3F0E8] px-4 pt-5 pb-16 sm:px-6 sm:pt-6 lg:px-10 lg:pt-7"
    >
      <div className="mx-auto max-w-[1120px]">
        {/* Header Row: Title on left, Secondary Photo Calibration tool on right (NOT competing with Primary CTA) */}
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <h1 className="font-serif-muye m-0 text-[24px] leading-tight font-semibold text-[#1F211C] sm:text-[28px]">
              入户与电梯测算
            </h1>
            <p className="mt-1 mb-0 text-[13px] text-[#5C5E55]">
              先选家具款式，再按小区户型或实拍照片验算电梯门洞与 L 型楼道余量
            </p>
          </div>

          <Button
            variant="secondary"
            size="md"
            onClick={() =>
              onOpenPhotoCalibrator(showElevator ? 'ELEVATOR_FLOOR' : 'CORRIDOR_CORNER')
            }
            className="w-full sm:w-auto"
          >
            <Camera className="h-4 w-4 text-[#7C5D43]" aria-hidden="true" />
            <span>拍照标定测宽</span>
          </Button>
        </div>

        {/* TIER 1 · Multi-Product Selector (All MUYE SKUs + Custom Furniture Dimensions) */}
        <section aria-label="选择测算家具" className="mt-5">
          <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
            <span className="shrink-0 whitespace-nowrap text-[12.5px] font-semibold text-[#5C5E55]">
              选择家具
            </span>
            <span className="font-mono-tech min-w-0 truncate text-[12px] text-[#7C5D43]">
              已选：{effectiveMaster.designNameZh}（{lCm} × {wCm} × {hCm} cm）
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
            {masters.map((m) => {
              const selected = !useCustomItem && m.sku === master.sku;
              const quick = catalogQuickFits[m.sku];
              const mLen = fmtCm(m.finished.lengthMm);
              const mWid = fmtCm(m.finished.widthMm);
              const quickTone =
                quick?.status === 'BLOCKED'
                  ? 'danger'
                  : quick?.status === 'REVIEW' || quick?.status === 'WARN_TIGHT'
                    ? 'warn'
                    : 'pass';

              return (
                <button
                  key={m.sku}
                  type="button"
                  onClick={() => {
                    setUseCustomItem(false);
                    setManualView('AUTO');
                    onSelectSku(m.sku);
                  }}
                  aria-pressed={selected}
                  className={cn(
                    'btn-press flex items-center gap-2.5 rounded-[var(--radius-card)] border p-2.5 text-left transition-all',
                    selected
                      ? 'border-[#1F2A22] bg-[#FFFDF7] ring-1 ring-[#1F2A22] shadow-[var(--shadow-sm)]'
                      : 'border-[#D6D0C3] bg-[#FFFDF7]/65 hover:border-[#A69E8E] hover:bg-[#FFFDF7]',
                  )}
                >
                  <img
                    src={m.heroImage}
                    alt={m.designNameZh}
                    className="h-12 w-12 shrink-0 rounded-[var(--radius-md)] border border-[#E2DCCF] object-cover sm:h-13 sm:w-13"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1">
                      <span className="truncate text-[13px] font-semibold text-[#1F211C]">
                        「{m.muyeTier}」{mLen} 餐桌
                      </span>
                      {selected && (
                        <Check className="h-3.5 w-3.5 shrink-0 text-[#1F2A22]" aria-hidden="true" />
                      )}
                    </div>
                    <div className="font-mono-tech mt-0.5 text-[11.5px] text-[#5C5E55]">
                      {mLen}×{mWid} · {m.cartons.length} 箱
                    </div>
                    {quick && (
                      <Badge tone={quickTone} className="font-mono-tech mt-1 px-1.5 py-0 text-[10.5px]">
                        {quick.status === 'BLOCKED'
                          ? `受阻 ${formatSigned(quick.marginCm)}cm`
                          : `可入 ${formatSigned(quick.marginCm)}cm`}
                      </Badge>
                    )}
                  </div>
                </button>
              );
            })}

            {/* 4th Card: Custom Furniture Dimensions */}
            <button
              type="button"
              onClick={() => {
                setUseCustomItem(true);
                setManualView('AUTO');
              }}
              aria-pressed={useCustomItem}
              className={cn(
                'btn-press flex items-center gap-2.5 rounded-[var(--radius-card)] border p-2.5 text-left transition-all',
                useCustomItem
                  ? 'border-[#1F2A22] bg-[#FFFDF7] ring-1 ring-[#1F2A22] shadow-[var(--shadow-sm)]'
                  : 'border-dashed border-[#BFB8A9] bg-[#FFFDF7]/45 hover:border-[#7C5D43] hover:bg-[#FFFDF7]',
              )}
            >
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-[#E8E3D8] text-[#7C5D43] sm:h-13 sm:w-13">
                <Ruler className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-1">
                  <span className="truncate text-[13px] font-semibold text-[#1F211C]">
                    自定义家具
                  </span>
                  {useCustomItem && (
                    <Check className="h-3.5 w-3.5 shrink-0 text-[#1F2A22]" aria-hidden="true" />
                  )}
                </div>
                <div className="mt-0.5 truncate text-[11.5px] text-[#5C5E55]">
                  边柜 · 沙发 · 任意尺寸
                </div>
                <Badge tone="wood" className="mt-1 px-1.5 py-0 text-[10.5px]">
                  自由输入 cm
                </Badge>
              </div>
            </button>
          </div>

          {/* Inline Custom Dimensions Drawer (Only shown when Custom Furniture is selected) */}
          {useCustomItem && (
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-card)] border border-[#D6D0C3] bg-[#FFFDF7] p-3.5 shadow-[var(--shadow-xs)]">
              <div className="flex flex-wrap items-center gap-1.5">
                {CUSTOM_FURNITURE_PRESETS.map((p) => {
                  const isActivePreset = customItem.presetId === p.id;
                  return (
                    <Button
                      key={p.id}
                      variant={isActivePreset ? 'secondary' : 'subtle'}
                      size="xs"
                      className={
                        isActivePreset
                          ? 'border-[#1F2A22] font-semibold text-[#1F211C] ring-1 ring-[#1F2A22]'
                          : ''
                      }
                      onClick={() =>
                        setCustomItem({
                          presetId: p.id,
                          labelZh: p.labelZh,
                          lengthCm: p.lengthCm,
                          widthCm: p.widthCm,
                          heightCm: p.heightCm,
                          detachable: p.detachable,
                        })
                      }
                    >
                      {p.labelZh}
                    </Button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-2.5 text-[12.5px]">
                {(
                  [
                    ['lengthCm', '长'],
                    ['widthCm', '宽'],
                    ['heightCm', '高'],
                  ] as const
                ).map(([field, label]) => (
                  <label key={field} className="flex items-center gap-1 text-[#5C5E55]">
                    <span>{label}</span>
                    <input
                      type="number"
                      min={20}
                      max={320}
                      value={customItem[field]}
                      onChange={(e) =>
                        setCustomItem((prev) => ({
                          ...prev,
                          presetId: 'manual',
                          labelZh: '自定义实测家具',
                          [field]: Number(e.target.value) || 0,
                        }))
                      }
                      className="font-mono-tech w-[68px] rounded-[var(--radius-md)] border border-[#C6BFB1] bg-[#FFFDF7] px-2 py-1 text-right text-[14px] font-medium text-[#1F211C] sm:text-[13px]"
                    />
                  </label>
                ))}

                <label className="ml-1 flex cursor-pointer items-center gap-2 text-[#1F211C]">
                  <span>可拆扁箱</span>
                  <Switch.Root
                    checked={customItem.detachable}
                    onCheckedChange={(checked) =>
                      setCustomItem((prev) => ({ ...prev, detachable: checked }))
                    }
                    className="relative h-5 w-9 shrink-0 cursor-pointer rounded-full border border-[#B5AE9E] bg-[#E8E3D8] transition-colors data-[state=checked]:border-[#1F2A22] data-[state=checked]:bg-[#1F2A22]"
                  >
                    <Switch.Thumb className="block h-3.5 w-3.5 translate-x-0.5 rounded-full bg-[#FFFDF7] shadow-xs transition-transform data-[state=checked]:translate-x-4" />
                  </Switch.Root>
                </label>
              </div>
            </div>
          )}
        </section>

        {/* TIER 2 · Main Drafting Card (Unified 12px Radius, Clear Separation of View / Building / Decision) */}
        <section
          aria-label="几何包络与余量测算图纸"
          className="mt-4 overflow-hidden rounded-[var(--radius-card)] border border-[#D6D0C3] bg-[#FFFDF7] shadow-[var(--shadow-xs)]"
        >
          {/* Canvas Top Bar: Left = Primary View Switch, Right = Building Standard Preset */}
          <div className="flex flex-col gap-2.5 border-b border-[#EAE5D9] bg-[#FAF7F0] px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <SegmentedControl
              ariaLabel="切换测算剖面视角"
              value={showElevator ? 'ELEVATOR' : 'CORRIDOR'}
              onValueChange={(v) => setManualView(v)}
              options={[
                { value: 'CORRIDOR', label: '楼道拐角 · Room' },
                { value: 'ELEVATOR', label: '电梯门轿厢 · Lift' },
              ]}
              className="w-full sm:w-auto"
              fullWidth={false}
            />

            <div className="flex items-center gap-2">
              <label
                htmlFor="building-preset-select"
                className="hidden shrink-0 text-[12px] font-medium text-[#5C5E55] md:inline"
              >
                建筑标准
              </label>
              <select
                id="building-preset-select"
                aria-label="选择户型建筑预设"
                value={building.presetId}
                onChange={(e) => {
                  setManualView('AUTO');
                  onSelectPreset(e.target.value);
                }}
                className="ui-select min-h-[38px] w-full px-3 text-[14px] font-medium text-[#1F211C] sm:w-[300px] sm:text-[13px]"
              >
                {BUILDING_PRESETS.map((p) => (
                  <option key={p.presetId} value={p.presetId}>
                    {p.presetLabelZh}
                  </option>
                ))}
                {!BUILDING_PRESETS.some((p) => p.presetId === building.presetId) && (
                  <option value={building.presetId}>{building.presetLabelZh}</option>
                )}
              </select>
            </div>
          </div>

          <div className="p-4 sm:p-6">
            {/* 4-Stage Interactive Route Stepper */}
            <div className="relative mx-auto mb-5 max-w-[680px] px-1 sm:px-4" aria-label="入户四段路径状态">
              <div className="absolute top-[7px] right-8 left-8 h-[1.5px] bg-[#D6D0C3]" />
              <div className="relative flex items-start justify-between">
                {nodes.map((nd) => {
                  const isFocused =
                    (nd.target === 'ELEVATOR' && showElevator) ||
                    (nd.target === 'CORRIDOR' && !showElevator);
                  const inner = (
                    <>
                      <span
                        className={cn(
                          'block h-3.5 w-3.5 rounded-full border-2 transition-colors',
                          nd.blocked
                            ? 'border-[#B8352B] bg-[#B8352B]'
                            : isFocused
                              ? 'border-[#1F2A22] bg-[#1F2A22]'
                              : 'border-[#7C5D43] bg-[#FFFDF7]',
                        )}
                      />
                      <span
                        className={cn(
                          'font-mono-tech text-[11.5px] sm:text-[12.5px]',
                          nd.blocked
                            ? 'font-semibold text-[#B8352B]'
                            : isFocused
                              ? 'font-semibold text-[#1F2A22]'
                              : 'text-[#5C5E55]',
                        )}
                      >
                        {nd.label}
                      </span>
                    </>
                  );
                  return nd.target ? (
                    <button
                      key={nd.id}
                      type="button"
                      onClick={() => setManualView(nd.target!)}
                      className="flex flex-col items-center gap-1 rounded-[var(--radius-sm)] px-1.5 py-0.5 text-center transition-opacity hover:opacity-80"
                    >
                      {inner}
                    </button>
                  ) : (
                    <div key={nd.id} className="flex flex-col items-center gap-1 px-1.5 py-0.5 text-center">
                      {inner}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Mobile Quick Verdict Strip (<768px) */}
            <div
              className={cn(
                'mb-4 flex items-center justify-between gap-3 rounded-[var(--radius-lg)] border px-3.5 py-3 md:hidden',
                activeItemBlocked
                  ? 'border-[#B8352B]/35 bg-[#FDF2F0]'
                  : activeItemWarn
                    ? 'border-[#9A5B13]/35 bg-[#FBF4E6]'
                    : 'border-[#23533A]/30 bg-[#EDF4EF]',
              )}
            >
              <div>
                <div className="flex items-center gap-2">
                  <span className={cn('font-mono-tech text-[26px] leading-none font-bold', statusColor)}>
                    {formatSigned(activeMargin)} cm
                  </span>
                  <Badge tone={statusTone}>{statusLabelZh}</Badge>
                </div>
                <div className="mt-1 text-[12px] text-[#5C5E55]">
                  {showElevator
                    ? `电梯门净宽余量（需 ${primaryElevator.minRequiredDoorWidthCm.toFixed(1)} cm）`
                    : `楼道拐角净宽余量（限长 ${primaryCorridor.maxAllowedLengthCm.toFixed(1)} cm）`}
                </div>
              </div>
            </div>

            {/* Main 8:4 Split: Left = True-Scale CAD Drawing + Sliders, Right = Verdict + Carry Strategy + Single Primary CTA */}
            <div className="grid grid-cols-1 items-start gap-6 md:grid-cols-12">
              <div className="md:col-span-8">
                {showElevator ? (
                  <ElevatorDualElevationSvg building={building} evalItem={primaryElevator} />
                ) : (
                  <CorridorPlanSvg
                    elevatorDoorCm={building.elevatorDoorWidthCm}
                    w1={building.corridorWidth1Cm}
                    w2={building.corridorWidth2Cm}
                    inspectAngleDeg={inspectAngleDeg}
                    evalItem={primaryCorridor}
                  />
                )}

                {/* Quiet Interactive Sliders */}
                <div className="mt-4 flex flex-col gap-3 border-t border-[#EAE5D9] pt-4">
                  <div className="flex items-center gap-3">
                    <span className="w-[74px] shrink-0 text-[12.5px] font-medium text-[#5C5E55]">
                      {showElevator ? '门宽 Dw' : '走廊宽 W'}
                    </span>
                    <Slider.Root
                      className="relative flex h-8 flex-1 touch-none items-center select-none"
                      value={[
                        showElevator ? building.elevatorDoorWidthCm : building.corridorWidth1Cm,
                      ]}
                      min={showElevator ? 75 : 72}
                      max={showElevator ? 120 : 140}
                      step={1}
                      aria-label={showElevator ? '调节电梯门净宽' : '调节走廊双侧净宽'}
                      onValueChange={([val]) => {
                        if (val === undefined) return;
                        if (showElevator) {
                          onUpdateBuilding({
                            elevatorDoorWidthCm: val,
                            presetId: 'custom',
                            presetLabelZh: `手动调宽 (电梯 ${val}cm)`,
                          });
                        } else {
                          onUpdateBuilding({
                            corridorWidth1Cm: val,
                            corridorWidth2Cm: val,
                            presetId: 'custom',
                            presetLabelZh: `手动调宽 (楼道 ${val}cm)`,
                          });
                        }
                      }}
                    >
                      <Slider.Track className="relative h-1.5 grow rounded-full bg-[#E2DCCF]">
                        <Slider.Range className="absolute h-full rounded-full bg-[#7C5D43]" />
                      </Slider.Track>
                      <Slider.Thumb className="block size-5 cursor-grab rounded-full border-2 border-[#FFFDF7] bg-[#1F2A22] shadow-sm" />
                    </Slider.Root>
                    <span className="font-mono-tech w-16 shrink-0 text-right text-[13px] font-semibold text-[#1F211C]">
                      {showElevator ? building.elevatorDoorWidthCm : building.corridorWidth1Cm} cm
                    </span>
                  </div>

                  {showElevator ? (
                    <div className="flex items-center gap-3">
                      <span className="w-[74px] shrink-0 text-[12.5px] font-medium text-[#5C5E55]">
                        轿厢深 Cd
                      </span>
                      <Slider.Root
                        className="relative flex h-8 flex-1 touch-none items-center select-none"
                        value={[building.cabinDepthCm]}
                        min={115}
                        max={220}
                        step={1}
                        aria-label="调节电梯轿厢净深"
                        onValueChange={([val]) => {
                          if (val === undefined) return;
                          onUpdateBuilding({
                            cabinDepthCm: val,
                            presetId: 'custom',
                            presetLabelZh: `手动调深 (轿厢 ${val}cm)`,
                          });
                        }}
                      >
                        <Slider.Track className="relative h-1.5 grow rounded-full bg-[#E2DCCF]">
                          <Slider.Range className="absolute h-full rounded-full bg-[#7C5D43]/75" />
                        </Slider.Track>
                        <Slider.Thumb className="block size-5 cursor-grab rounded-full border-2 border-[#FFFDF7] bg-[#7C5D43] shadow-sm" />
                      </Slider.Root>
                      <span className="font-mono-tech w-16 shrink-0 text-right text-[13px] font-semibold text-[#1F211C]">
                        {building.cabinDepthCm} cm
                      </span>
                    </div>
                  ) : (
                    <div className="flex items-center gap-3">
                      <span className="w-[74px] shrink-0 text-[12.5px] font-medium text-[#5C5E55]">
                        转角验算 θ
                      </span>
                      <Slider.Root
                        className="relative flex h-8 flex-1 touch-none items-center select-none"
                        value={[inspectAngleDeg]}
                        min={5}
                        max={85}
                        step={1}
                        aria-label="调节楼道转弯检验角度"
                        onValueChange={([val]) => {
                          if (val !== undefined) onChangeInspectAngle(val);
                        }}
                      >
                        <Slider.Track className="relative h-1.5 grow rounded-full bg-[#E2DCCF]">
                          <Slider.Range className="absolute h-full rounded-full bg-[#7C5D43]/75" />
                        </Slider.Track>
                        <Slider.Thumb className="block size-5 cursor-grab rounded-full border-2 border-[#FFFDF7] bg-[#7C5D43] shadow-sm" />
                      </Slider.Root>
                      <span className="font-mono-tech w-16 shrink-0 text-right text-[13px] font-semibold text-[#1F211C]">
                        {inspectAngleDeg}°
                      </span>
                    </div>
                  )}

                  {/* Progressive Disclosure: Fine-tune asymmetric corridor W2 / room door / lift height */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() => setShowAdvancedDims((v) => !v)}
                      className="-ml-2 text-[#7C5D43]"
                    >
                      <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{showAdvancedDims ? '收起建筑细项' : '微调出弯宽 / 门高 / 房门'}</span>
                    </Button>
                    <span className="font-mono-tech whitespace-nowrap text-[11.5px] text-[#787870]">
                      包络求解：解析边界 + polygon-clipping
                    </span>
                  </div>

                  {showAdvancedDims && (
                    <div className="grid grid-cols-3 gap-2 rounded-[var(--radius-lg)] border border-[#E8E3D8] bg-[#FAF7F0] p-3 text-[12px]">
                      <label className="flex flex-col gap-1 text-[#5C5E55]">
                        <span>出弯走廊 W2 (cm)</span>
                        <input
                          type="number"
                          min={65}
                          max={200}
                          value={building.corridorWidth2Cm}
                          onChange={(e) =>
                            onUpdateBuilding({
                              corridorWidth2Cm: Math.max(65, Number(e.target.value) || 95),
                              presetId: 'custom',
                              presetLabelZh: '手动细调建筑参数',
                            })
                          }
                          className="font-mono-tech rounded-[var(--radius-md)] border border-[#C6BFB1] bg-[#FFFDF7] px-2.5 py-1.5 text-[13px] font-medium text-[#1F211C]"
                        />
                      </label>
                      <label className="flex flex-col gap-1 text-[#5C5E55]">
                        <span>梯门高 Dh (cm)</span>
                        <input
                          type="number"
                          min={180}
                          max={260}
                          value={building.elevatorDoorHeightCm}
                          onChange={(e) =>
                            onUpdateBuilding({
                              elevatorDoorHeightCm: Math.max(180, Number(e.target.value) || 205),
                              presetId: 'custom',
                              presetLabelZh: '手动细调建筑参数',
                            })
                          }
                          className="font-mono-tech rounded-[var(--radius-md)] border border-[#C6BFB1] bg-[#FFFDF7] px-2.5 py-1.5 text-[13px] font-medium text-[#1F211C]"
                        />
                      </label>
                      <label className="flex flex-col gap-1 text-[#5C5E55]">
                        <span>入室房门 (cm)</span>
                        <input
                          type="number"
                          min={60}
                          max={140}
                          value={building.roomDoorWidthCm}
                          onChange={(e) =>
                            onUpdateBuilding({
                              roomDoorWidthCm: Math.max(60, Number(e.target.value) || 82),
                              presetId: 'custom',
                              presetLabelZh: '手动细调建筑参数',
                            })
                          }
                          className="font-mono-tech rounded-[var(--radius-md)] border border-[#C6BFB1] bg-[#FFFDF7] px-2.5 py-1.5 text-[13px] font-medium text-[#1F211C]"
                        />
                      </label>
                    </div>
                  )}
                </div>
              </div>

              {/* Right 4-Col Decision Column: L1 Verdict -> L2 Carry Strategy -> L1 Primary CTA -> L4 Ghost */}
              <div className="flex flex-col gap-4 border-t border-[#EAE5D9] pt-4 md:col-span-4 md:border-t-0 md:border-l md:pt-0 md:pl-6">
                {/* Desktop Verdict Readout */}
                <div className="hidden md:block">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12px] font-medium text-[#7C5D43]">
                      {showElevator ? '电梯穿门与轿厢验算' : 'L 型直角楼道包络验算'}
                    </span>
                    <Badge tone={statusTone}>{statusLabelZh}</Badge>
                  </div>
                  <div className={cn('font-mono-tech mt-2 text-[38px] leading-none font-semibold', statusColor)}>
                    {formatSigned(activeMargin)} cm
                  </div>
                  <div className="mt-1.5 text-[13px] text-[#5C5E55]">
                    {showElevator
                      ? `电梯门净宽余量（需 ${primaryElevator.minRequiredDoorWidthCm.toFixed(1)} cm）`
                      : `走廊净宽余量（限长 ${primaryCorridor.maxAllowedLengthCm.toFixed(1)} cm）`}
                  </div>
                </div>

                <div className="text-[12.5px] leading-relaxed text-[#5C5E55]">
                  {!showElevator ? (
                    <span className="font-mono-tech">
                      当前 {inspectAngleDeg}° 角净隙：{formatSigned(primaryCorridor.poseAtAngle.gapCm)} cm
                    </span>
                  ) : (
                    primaryElevator.explanationZh
                  )}
                </div>

                {/* L2 Decision Sub-Panel: Carry Mode Comparison (Clearly subordinate to View Tabs, tied directly to Verdict!) */}
                {effectiveDetachable && (
                  <div className="border-t border-[#EAE5D9] pt-3.5">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-[12px] font-semibold text-[#5C5E55]">搬运方案对比</span>
                      <span className="text-[11.5px] text-[#7C5D43]">点击切换实时重算</span>
                    </div>
                    <div role="radiogroup" aria-label="搬运方案选择" className="grid grid-cols-2 gap-2">
                      {(
                        [
                          {
                            mode: 'WHOLE_TABLE' as const,
                            title: '整桌搬运',
                            margin: effectiveWholeMargin,
                            recommended: false,
                          },
                          {
                            mode: 'SPLIT_CARTONS' as const,
                            title: '拆腿两箱',
                            margin: effectiveSplitMargin,
                            recommended: effectiveWholeMargin < 0 && effectiveSplitMargin >= 0,
                          },
                        ] as const
                      ).map((opt) => {
                        const checked = effectiveCarryMode === opt.mode;
                        return (
                          <button
                            key={opt.mode}
                            type="button"
                            role="radio"
                            aria-checked={checked}
                            onClick={() => onChangeCarryMode(opt.mode)}
                            className={cn(
                              'btn-press flex flex-col items-start rounded-[var(--radius-md)] border px-3 py-2 text-left transition-all',
                              checked
                                ? 'border-[#1F2A22] bg-[#F3F0E8]/80 ring-1 ring-[#1F2A22]/20'
                                : 'border-[#E2DCCF] bg-[#FFFDF7] hover:border-[#BFB8A9]',
                            )}
                          >
                            <div className="flex w-full items-center justify-between gap-1">
                              <span
                                className={cn(
                                  'text-[12.5px]',
                                  checked ? 'font-semibold text-[#1F211C]' : 'font-medium text-[#5C5E55]',
                                )}
                              >
                                {opt.title}
                              </span>
                              {opt.recommended && (
                                <span className="rounded-[var(--radius-xs)] bg-[#23533A]/12 px-1 py-0.2 text-[10px] font-semibold text-[#23533A]">
                                  推荐
                                </span>
                              )}
                            </div>
                            <span
                              className={cn(
                                'font-mono-tech mt-0.5 text-[13px] font-semibold',
                                opt.margin < 0 ? 'text-[#B8352B]' : 'text-[#23533A]',
                              )}
                            >
                              {formatSigned(opt.margin)} cm
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {building.measurementUncertaintyCm > 0 && (
                  <div className="font-mono-tech rounded-[var(--radius-md)] border border-[#9A5B13]/30 bg-[#FBF4E6] px-3 py-2 text-[12px] text-[#9A5B13]">
                    已计入实拍误差带 ±{building.measurementUncertaintyCm.toFixed(1)} cm
                  </div>
                )}

                {effectiveRouteFit.ctaAction.subNoteZh && (
                  <div className="flex items-start gap-1.5 text-[12.5px] text-[#B8352B]">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{effectiveRouteFit.ctaAction.subNoteZh}</span>
                  </div>
                )}

                {/* Single Primary CTA + Quiet Ghost Follow-up */}
                <div className="flex flex-col gap-2 pt-1">
                  {useCustomItem ? (
                    <Button
                      variant="primary"
                      size="lg"
                      onClick={() =>
                        onLogBuyerQuestion(
                          'FIT',
                          `${market} 买家自定义家具 ${effectiveMaster.designNameZh} (${lCm}×${wCm}×${hCm}cm) 验算结果 ${formatSigned(activeMargin)}cm`,
                        )
                      }
                      className="w-full"
                    >
                      保存自测结论并提交物流复核
                    </Button>
                  ) : (
                    <>
                      <Button
                        variant={
                          effectiveRouteFit.ctaAction.kind === 'BLOCKED_BY_COMPLIANCE'
                            ? 'danger'
                            : 'primary'
                        }
                        size="lg"
                        disabled={effectiveRouteFit.ctaAction.kind === 'BLOCKED_BY_COMPLIANCE'}
                        onClick={onTriggerCta}
                        className="w-full"
                      >
                        {effectiveRouteFit.ctaAction.labelZh}
                      </Button>

                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          onLogBuyerQuestion(
                            'FIT',
                            `${market} 买家就 ${effectiveMaster.sku} 入户通道 (${building.presetLabelZh}) 发起人工核宽`,
                          )
                        }
                        className="w-full text-[#5C5E55]"
                      >
                        <MessageSquarePlus className="h-3.5 w-3.5 text-[#7C5D43]" aria-hidden="true" />
                        <span>记入售前入户追问台账</span>
                      </Button>
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* TIER 3 · Quiet Architectural Reference Footnotes */}
        <div className="mt-5 grid grid-cols-1 gap-4 border-t border-[#D6D0C3] pt-5 sm:grid-cols-2 sm:gap-8">
          <div>
            <h2 className="font-serif-muye m-0 text-[14.5px] font-semibold text-[#1F211C]">
              餐厅建议落位空间
            </h2>
            <div className="font-mono-tech mt-1 text-[15px] font-semibold text-[#1F211C]">
              ≥ {lCm + 160} × {wCm + 160} cm
              <span className="ml-2 text-[12.5px] font-normal text-[#5C5E55]">
                （成品 {lCm} × {wCm} cm，四周各留 80 cm 抽椅位）
              </span>
            </div>
          </div>

          <div>
            <h2 className="font-serif-muye m-0 text-[14.5px] font-semibold text-[#1F211C]">
              送装前置止损判断
            </h2>
            <p className="mt-1 mb-0 text-[13px] text-[#5C5E55]">
              {effectiveRouteFit.deliveryDecision.cohortLabelZh} · 首次成功率{' '}
              <span className="font-mono-tech font-semibold text-[#1F211C]">
                {(effectiveRouteFit.deliveryDecision.smoothedSuccessRate * 100).toFixed(1)}%
              </span>
              ，
              {effectiveRouteFit.deliveryDecision.triggerPreConfirmTicket ? (
                <span className="font-medium text-[#B8352B]">
                  建议提前确认拆装/搬楼（单均净止损 +S$
                  {effectiveRouteFit.deliveryDecision.netSavingPerOrderSgd.toFixed(1)}）
                </span>
              ) : (
                <span className="font-medium text-[#23533A]">绿灯直发 · 按常规配送</span>
              )}
            </p>
          </div>
        </div>
      </div>
    </main>
  );
};
