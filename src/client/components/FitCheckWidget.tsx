import React, { useState } from 'react';
import * as Slider from '@radix-ui/react-slider';
import { Camera } from 'lucide-react';
import { BUILDING_PRESETS } from '../../shared/engine';
import type {
  BuildingPathParams,
  CorridorTurnEvaluation,
  ElevatorEntryEvaluation,
  RouteFitSummary,
} from '../../shared/types';

interface FitCheckWidgetProps {
  readonly building: BuildingPathParams;
  readonly carryMode: 'WHOLE_TABLE' | 'SPLIT_CARTONS';
  readonly inspectAngleDeg: number;
  readonly routeFit: RouteFitSummary;
  readonly detachableLegs: boolean;
  readonly onSelectPreset: (presetId: string) => void;
  readonly onUpdateBuilding: (patch: Partial<BuildingPathParams>) => void;
  readonly onChangeCarryMode: (mode: 'WHOLE_TABLE' | 'SPLIT_CARTONS') => void;
  readonly onChangeInspectAngle: (deg: number) => void;
  readonly onOpenPhotoCalibrator: (scene: 'ELEVATOR_FLOOR' | 'CORRIDOR_CORNER') => void;
}

/**
 * Architectural L-Corridor Top-Down Plan Drawing
 * Matches approved comp `v2_showroom_fit_pass.png`.
 */
const CorridorPlanSvg: React.FC<{
  readonly elevatorDoorCm: number;
  readonly w1: number;
  readonly w2: number;
  readonly evalItem: CorridorTurnEvaluation;
}> = ({ elevatorDoorCm, w1, w2, evalItem }) => {
  const blocked = evalItem.status === 'BLOCKED' || evalItem.status === 'REVIEW';
  const lenText = `${Math.round(evalItem.lengthCm)} × ${Math.round(evalItem.thicknessCm)} cm`;

  // Map dynamic corridor widths into clean architectural proportions
  const hHall = Math.max(44, Math.min(72, Math.round(w1 * 0.58)));
  const vHall = Math.max(44, Math.min(76, Math.round(w2 * 0.58)));
  const outerTop = 38;
  const outerRight = 342;
  const innerTop = outerTop + hHall;
  const innerLeft = outerRight - vHall;
  const leftStart = 66;
  const bottomEnd = 194;

  return (
    <svg
      viewBox="0 0 410 212"
      className="block h-[178px] w-full sm:h-[192px]"
      role="img"
      aria-label="L型直角楼道俯视几何包络图"
    >
      {/* Top max turning length CAD dimension arrow (e.g. 244.7 cm) */}
      <line x1={leftStart} y1="12" x2={leftStart} y2={outerTop - 4} stroke="#23529A" strokeWidth="0.9" />
      <line x1={outerRight} y1="12" x2={outerRight} y2={outerTop - 4} stroke="#23529A" strokeWidth="0.9" />
      <line x1={leftStart + 3} y1="18" x2={outerRight - 3} y2="18" stroke="#23529A" strokeWidth="1" />
      <polygon points={`${leftStart},18 ${leftStart + 5},15.8 ${leftStart + 5},20.2`} fill="#23529A" />
      <polygon points={`${outerRight},18 ${outerRight - 5},15.8 ${outerRight - 5},20.2`} fill="#23529A" />
      <rect x={(leftStart + outerRight) / 2 - 32} y="9" width="64" height="14" fill="#FFFFFF" />
      <text
        x={(leftStart + outerRight) / 2}
        y="20"
        textAnchor="middle"
        fontSize="11"
        fontFamily="var(--font-mono)"
        fontWeight="600"
        fill="#23529A"
      >
        {evalItem.maxAllowedLengthCm.toFixed(1)} cm
      </text>

      {/* Left Lift Entry Width Dimension */}
      <line x1="36" y1={outerTop} x2={leftStart - 3} y2={outerTop} stroke="#23529A" strokeWidth="0.8" />
      <line x1="36" y1={innerTop} x2={leftStart - 3} y2={innerTop} stroke="#23529A" strokeWidth="0.8" />
      <line x1="48" y1={outerTop + 3} x2="48" y2={innerTop - 3} stroke="#23529A" strokeWidth="1" />
      <polygon points={`48,${outerTop} 45.8,${outerTop + 5} 50.2,${outerTop + 5}`} fill="#23529A" />
      <polygon points={`48,${innerTop} 45.8,${innerTop - 5} 50.2,${innerTop - 5}`} fill="#23529A" />
      <text x="22" y={(outerTop + innerTop) / 2 - 3} textAnchor="middle" fontSize="10" fontWeight="600" fill="#23529A">
        Lift
      </text>
      <text
        x="22"
        y={(outerTop + innerTop) / 2 + 10}
        textAnchor="middle"
        fontSize="10"
        fontFamily="var(--font-mono)"
        fontWeight="600"
        fill="#23529A"
      >
        {elevatorDoorCm} cm
      </text>

      {/* Right W1 Corridor Width Dimension */}
      <line x1={outerRight + 5} y1={outerTop} x2="372" y2={outerTop} stroke="#23529A" strokeWidth="0.8" />
      <line x1={outerRight + 5} y1={innerTop} x2="372" y2={innerTop} stroke="#23529A" strokeWidth="0.8" />
      <line x1="364" y1={outerTop + 3} x2="364" y2={innerTop - 3} stroke="#23529A" strokeWidth="1" />
      <polygon points={`364,${outerTop} 361.8,${outerTop + 5} 366.2,${outerTop + 5}`} fill="#23529A" />
      <polygon points={`364,${innerTop} 361.8,${innerTop - 5} 366.2,${innerTop - 5}`} fill="#23529A" />
      <text
        x="388"
        y={(outerTop + innerTop) / 2 + 4}
        textAnchor="middle"
        fontSize="10.5"
        fontFamily="var(--font-mono)"
        fontWeight="600"
        fill="#23529A"
      >
        {w1} cm
      </text>

      {/* Bottom W2 Corridor Width Dimension */}
      <line x1={innerLeft} y1={bottomEnd + 3} x2={innerLeft} y2="206" stroke="#23529A" strokeWidth="0.8" />
      <line x1={outerRight} y1={bottomEnd + 3} x2={outerRight} y2="206" stroke="#23529A" strokeWidth="0.8" />
      <line x1={innerLeft + 3} y1="201" x2={outerRight - 3} y2="201" stroke="#23529A" strokeWidth="1" />
      <polygon points={`${innerLeft},201 ${innerLeft + 5},198.8 ${innerLeft + 5},203.2`} fill="#23529A" />
      <polygon points={`${outerRight},201 ${outerRight - 5},198.8 ${outerRight - 5},203.2`} fill="#23529A" />
      <rect x={(innerLeft + outerRight) / 2 - 18} y="194" width="36" height="13" fill="#FFFFFF" />
      <text
        x={(innerLeft + outerRight) / 2}
        y="204"
        textAnchor="middle"
        fontSize="10"
        fontFamily="var(--font-mono)"
        fontWeight="600"
        fill="#23529A"
      >
        {w2} cm
      </text>

      {/* Swept Trajectory Soft Ribbon */}
      <path
        d={`M ${leftStart + 4} ${(outerTop + innerTop) / 2} L ${innerLeft + vHall * 0.36} ${(outerTop + innerTop) / 2} Q ${(innerLeft + outerRight) / 2} ${(outerTop + innerTop) / 2} ${(innerLeft + outerRight) / 2} ${innerTop + 18} L ${(innerLeft + outerRight) / 2} ${bottomEnd - 6}`}
        fill="none"
        stroke={blocked ? 'rgba(194, 54, 43, 0.14)' : 'rgba(35, 82, 154, 0.12)'}
        strokeWidth={Math.min(34, hHall - 12)}
        strokeLinecap="round"
      />

      {/* Double-Line Architectural Corridor Walls */}
      {/* Top & Right Outer Wall */}
      <polygon
        points={`${leftStart},${outerTop - 6} ${outerRight + 6},${outerTop - 6} ${outerRight + 6},${bottomEnd} ${outerRight},${bottomEnd} ${outerRight},${outerTop} ${leftStart},${outerTop}`}
        fill="#D5D8D4"
        stroke="#222624"
        strokeWidth="1.2"
      />
      {/* Bottom-Left Inner Corner Wall */}
      <polygon
        points={`${leftStart},${innerTop} ${innerLeft},${innerTop} ${innerLeft},${bottomEnd} ${innerLeft - 6},${bottomEnd} ${innerLeft - 6},${innerTop + 6} ${leftStart},${innerTop + 6}`}
        fill="#D5D8D4"
        stroke="#222624"
        strokeWidth="1.2"
      />

      {!blocked ? (
        <g>
          {/* Flow arrow */}
          <line
            x1={leftStart + 10}
            y1={(outerTop + innerTop) / 2}
            x2={leftStart + 32}
            y2={(outerTop + innerTop) / 2}
            stroke="#23529A"
            strokeWidth="1.2"
          />
          <polygon
            points={`${leftStart + 35},${(outerTop + innerTop) / 2} ${leftStart + 29},${(outerTop + innerTop) / 2 - 2.6} ${leftStart + 29},${(outerTop + innerTop) / 2 + 2.6}`}
            fill="#23529A"
          />

          {/* Horizontal Carton A */}
          <rect
            x={leftStart + 42}
            y={(outerTop + innerTop) / 2 - 8}
            width="112"
            height="16"
            fill="#FFFFFF"
            stroke="#141615"
            strokeWidth="1.3"
          />
          <text
            x={leftStart + 98}
            y={(outerTop + innerTop) / 2 + 3.5}
            textAnchor="middle"
            fontSize="9.5"
            fontFamily="var(--font-mono)"
            fontWeight="600"
            fill="#141615"
          >
            A ({lenText})
          </text>

          {/* Dashed 45-deg Turning Ghost */}
          <g transform={`translate(${innerLeft + vHall * 0.42}, ${outerTop + hHall * 0.58}) rotate(42)`}>
            <rect
              x="-38"
              y="-6.5"
              width="76"
              height="13"
              fill="none"
              stroke="#23529A"
              strokeWidth="1.1"
              strokeDasharray="3.5 2.5"
            />
          </g>

          {/* Vertical Exited Carton A */}
          <rect
            x={(innerLeft + outerRight) / 2 - 8}
            y={innerTop + 12}
            width="16"
            height="78"
            fill="#FFFFFF"
            stroke="#141615"
            strokeWidth="1.3"
          />
          <text
            x={(innerLeft + outerRight) / 2 + 3.5}
            y={innerTop + 51}
            textAnchor="middle"
            fontSize="9"
            fontFamily="var(--font-mono)"
            fontWeight="600"
            fill="#141615"
            transform={`rotate(-90 ${(innerLeft + outerRight) / 2 + 3.5} ${innerTop + 51})`}
          >
            A ({lenText})
          </text>
        </g>
      ) : (
        <g>
          {/* Blocked Whole-Table / Oversized Carton Wedged Across Inner Corner */}
          <g transform={`translate(${innerLeft - 4}, ${innerTop - 4}) rotate(36)`}>
            <rect
              x="-58"
              y="-20"
              width="124"
              height="40"
              fill="rgba(194, 54, 43, 0.14)"
              stroke="#C2362B"
              strokeWidth="1.6"
            />
            <text
              x="4"
              y="3"
              textAnchor="middle"
              fontSize="9.5"
              fontFamily="var(--font-mono)"
              fontWeight="600"
              fill="#C2362B"
            >
              {lenText}
            </text>
          </g>
          {/* Inner corner collision highlight dot & callout */}
          <circle cx={innerLeft} cy={innerTop} r="5" fill="#C2362B" />
          <rect x={innerLeft - 118} y={innerTop + 14} width="108" height="20" rx="2" fill="#FFF5F4" stroke="#C2362B" strokeWidth="1" />
          <text
            x={innerLeft - 64}
            y={innerTop + 27.5}
            textAnchor="middle"
            fontSize="9.5"
            fontFamily="var(--font-mono)"
            fontWeight="600"
            fill="#C2362B"
          >
            θ={evalItem.firstCollisionAngleDeg?.toFixed(1) ?? '16.4'}° 触内拐角
          </text>
        </g>
      )}
    </svg>
  );
};

/**
 * Dual-Elevation Architectural Elevator Drawing (Side Cabin Section + Front Doorway Jambs)
 * Matches approved comp `v2_lift_block_drawer.png`.
 */
const ElevatorDualElevationSvg: React.FC<{
  readonly building: BuildingPathParams;
  readonly evalItem: ElevatorEntryEvaluation;
}> = ({ building, evalItem }) => {
  const [L] = evalItem.dimsCm;
  const tilt = evalItem.cabinStaticTiltDeg ?? 31;
  const doorBlocked = evalItem.doorWidthMarginCm < 0;
  const cabinFits = evalItem.cabinStaticFits;

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      {/* Left: Cabin Side Section */}
      <div className="flex flex-col items-center">
        <div className="mb-1 w-full text-left text-[12px] font-semibold text-[#141615]">
          轿厢侧立面{' '}
          <span className="font-mono-tech font-normal text-[#525854]">
            {building.cabinWidthCm} × {building.cabinDepthCm} × {building.cabinHeightCm} cm
          </span>
        </div>
        <svg
          viewBox="0 0 240 182"
          className="block h-[162px] w-full"
          role="img"
          aria-label="电梯轿厢侧立面斜放几何图"
        >
          {/* Top width callout */}
          <line x1="66" y1="14" x2="184" y2="14" stroke="#23529A" strokeWidth="0.9" />
          <polygon points="64,14 69,12 69,16" fill="#23529A" />
          <polygon points="186,14 181,12 181,16" fill="#23529A" />
          <rect x="103" y="6" width="44" height="13" fill="#FFFFFF" />
          <text x="125" y="16" textAnchor="middle" fontSize="10" fontFamily="var(--font-mono)" fill="#23529A">
            {building.cabinWidthCm} cm
          </text>

          {/* Left height callout */}
          <line x1="42" y1="26" x2="42" y2="150" stroke="#23529A" strokeWidth="0.9" />
          <polygon points="42,24 40,29 44,29" fill="#23529A" />
          <polygon points="42,152 40,147 44,147" fill="#23529A" />
          <text x="21" y="92" textAnchor="middle" fontSize="10" fontFamily="var(--font-mono)" fill="#23529A">
            {building.cabinHeightCm} cm
          </text>

          {/* Double-wall elevator cabin section */}
          <rect x="60" y="24" width="6" height="128" fill="#F4F5F3" stroke="#141615" strokeWidth="1.2" />
          <rect x="184" y="24" width="6" height="128" fill="#F4F5F3" stroke="#141615" strokeWidth="1.2" />
          <rect x="66" y="24" width="118" height="128" fill="#FFFFFF" stroke="#141615" strokeWidth="1.3" />

          {/* Floor ground hatching */}
          <line x1="50" y1="152" x2="200" y2="152" stroke="#141615" strokeWidth="1.2" />
          {[56, 68, 80, 92, 104, 116, 128, 140, 152, 164, 176, 188].map((hx) => (
            <line key={hx} x1={hx} y1="152" x2={hx - 6} y2="159" stroke="#707672" strokeWidth="0.8" />
          ))}

          {/* Tilted diagonal carton inside cabin */}
          <polygon
            points="70,146 172,27 181,35 79,151"
            fill={cabinFits ? '#F4F7FC' : '#FFF5F4'}
            stroke={cabinFits ? '#141615' : '#C2362B'}
            strokeWidth="1.3"
          />
          <line
            x1="75"
            y1="148"
            x2="176"
            y2="31"
            stroke="#23529A"
            strokeWidth="0.9"
            strokeDasharray="3.5 2.5"
          />
          <g transform="translate(126, 88) rotate(-49)">
            <rect
              x="-23"
              y="-8.5"
              width="46"
              height="12"
              fill={cabinFits ? '#F4F7FC' : '#FFF5F4'}
            />
            <text
              x="0"
              y="1.5"
              textAnchor="middle"
              fontSize="10"
              fontFamily="var(--font-mono)"
              fontWeight="600"
              fill="#23529A"
            >
              {Math.round(L)} cm
            </text>
          </g>

          {/* Angle arc (31 deg) */}
          <path d="M 104 152 A 28 28 0 0 0 95 131" fill="none" stroke="#23529A" strokeWidth="1" />
          <text x="115" y="143" fontSize="10" fontFamily="var(--font-mono)" fontWeight="600" fill="#23529A">
            {tilt.toFixed(0)}°
          </text>

          {/* Bottom depth callout */}
          <line x1="68" y1="170" x2="182" y2="170" stroke="#23529A" strokeWidth="0.9" />
          <polygon points="66,170 71,168 71,172" fill="#23529A" />
          <polygon points="184,170 179,168 179,172" fill="#23529A" />
          <rect x="103" y="162" width="44" height="13" fill="#FFFFFF" />
          <text x="125" y="172" textAnchor="middle" fontSize="10" fontFamily="var(--font-mono)" fill="#23529A">
            {building.cabinDepthCm} cm
          </text>
        </svg>

        <div
          className={`mt-1 w-full rounded-[4px] px-3 py-1.5 text-center text-[12px] font-medium ${
            cabinFits ? 'bg-[#EAF1FA] text-[#1E3F66]' : 'bg-[#FDECEB] text-[#C2362B]'
          }`}
        >
          {cabinFits ? '✓ 理论静态可放 · 轿厢对角可容' : '✕ 轿厢内部静态尺寸超限'}
        </div>
      </div>

      {/* Right: Doorway Front Elevation */}
      <div className="flex flex-col items-center">
        <div className="mb-1 w-full text-left text-[12px] font-semibold text-[#141615]">
          示例楼栋门洞正立面
        </div>
        <svg
          viewBox="0 0 240 182"
          className="block h-[162px] w-full"
          role="img"
          aria-label="电梯门洞正立面净宽干涉图"
        >
          {/* Outer Elevator Wall Surround */}
          <rect x="44" y="16" width="152" height="136" fill="#F8F9F7" stroke="#707672" strokeWidth="1" />
          {/* Lintel Header & Jamb Frame */}
          <rect x="70" y="28" width="96" height="6" fill="#EAECE9" stroke="#141615" strokeWidth="1.2" />
          <rect x="74" y="34" width="88" height="118" fill="#FFFFFF" stroke="#141615" strokeWidth="1.3" />
          {/* Center-parting elevator door seam */}
          <line x1="118" y1="34" x2="118" y2="152" stroke="#9EA49F" strokeWidth="1" />

          {/* Elevator Call Button Panel on Right Wall */}
          <rect x="176" y="78" width="11" height="24" rx="1" fill="#FFFFFF" stroke="#141615" strokeWidth="1" />
          <polygon points="181.5,83 179,87 184,87" fill="none" stroke="#141615" strokeWidth="0.9" />
          <polygon points="181.5,97 179,93 184,93" fill="none" stroke="#141615" strokeWidth="0.9" />

          {/* Red Jamb Interference Strips when Carton Width > Door Width */}
          {doorBlocked && (
            <g>
              <rect x="71" y="34" width="4.5" height="118" fill="rgba(194, 54, 43, 0.35)" stroke="#C2362B" strokeWidth="1" />
              <rect x="160.5" y="34" width="4.5" height="118" fill="rgba(194, 54, 43, 0.35)" stroke="#C2362B" strokeWidth="1" />
            </g>
          )}

          {/* Clear Door Width Arrow Inside Opening (e.g. 85.0 cm) */}
          <line x1="77" y1="88" x2="159" y2="88" stroke="#23529A" strokeWidth="1" />
          <polygon points="75,88 80,86 80,90" fill="#23529A" />
          <polygon points="161,88 156,86 156,90" fill="#23529A" />
          <rect x="95" y="76" width="46" height="11" fill="#FFFFFF" />
          <text
            x="118"
            y="85"
            textAnchor="middle"
            fontSize="10.5"
            fontFamily="var(--font-mono)"
            fontWeight="600"
            fill="#23529A"
          >
            {building.elevatorDoorWidthCm.toFixed(1)} cm
          </text>

          {/* Floor sill & hatching */}
          <line x1="34" y1="152" x2="206" y2="152" stroke="#141615" strokeWidth="1.2" />

          {/* Bottom Required Width Arrow (e.g. 86.0 cm) */}
          <line x1="71" y1="154" x2="71" y2="173" stroke="#707672" strokeWidth="0.8" />
          <line x1="165" y1="154" x2="165" y2="173" stroke="#707672" strokeWidth="0.8" />
          <line x1="74" y1="168" x2="162" y2="168" stroke="#23529A" strokeWidth="1" />
          <polygon points="71,168 76,166 76,170" fill="#23529A" />
          <polygon points="165,168 160,166 160,170" fill="#23529A" />
          <rect x="95" y="160" width="46" height="13" fill="#FFFFFF" />
          <text
            x="118"
            y="170"
            textAnchor="middle"
            fontSize="10.5"
            fontFamily="var(--font-mono)"
            fontWeight="600"
            fill={doorBlocked ? '#C2362B' : '#23529A'}
          >
            {evalItem.minRequiredDoorWidthCm.toFixed(1)} cm
          </text>
        </svg>

        <div
          className={`mt-1 w-full rounded-[4px] px-3 py-1.5 text-center text-[12px] font-medium ${
            doorBlocked ? 'bg-[#FDECEB] text-[#C2362B]' : 'bg-[#EAF3EC] text-[#1E3F2B]'
          }`}
        >
          {doorBlocked
            ? `门宽差 ${Math.abs(evalItem.doorWidthMarginCm).toFixed(1)} cm · 连续搬入需 ${evalItem.minRequiredDoorWidthCm.toFixed(1)} cm`
            : `✓ 门洞净宽可过 · 余量 +${evalItem.doorWidthMarginCm.toFixed(1)} cm`}
        </div>
      </div>
    </div>
  );
};

export const FitCheckWidget: React.FC<FitCheckWidgetProps> = ({
  building,
  carryMode,
  routeFit,
  detachableLegs,
  onSelectPreset,
  onUpdateBuilding,
  onChangeCarryMode,
  onOpenPhotoCalibrator,
}) => {
  const [manualView, setManualView] = useState<'AUTO' | 'CORRIDOR' | 'ELEVATOR'>('AUTO');

  const primaryCorridor =
    carryMode === 'WHOLE_TABLE'
      ? routeFit.corridorEvaluations.reduce((best, cur) =>
          cur.corridorWidthMarginCm > best.corridorWidthMarginCm ? cur : best,
        )
      : routeFit.corridorEvaluations.reduce((worst, cur) =>
          cur.corridorWidthMarginCm < worst.corridorWidthMarginCm ? cur : worst,
        );
  const primaryElevator = routeFit.elevatorEvaluations.reduce((worst, cur) =>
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
          (routeFit.bottleneckStage === 'ELEVATOR_DOOR' ||
            routeFit.bottleneckStage === 'ELEVATOR_CABIN'))));

  const activeMargin = showElevator
    ? primaryElevator.doorWidthMarginCm
    : primaryCorridor.corridorWidthMarginCm;

  const activeItemBlocked = showElevator ? elevatorHasBlock : corridorHasBlock;
  const activeItemWarn = showElevator ? elevatorHasWarn : corridorHasWarn;

  const statusColor = activeItemBlocked
    ? 'text-[#C2362B]'
    : activeItemWarn
      ? 'text-[#A86B14]'
      : 'text-[#1E3F2B]';

  const isRouteBlocked =
    routeFit.overallStatus === 'BLOCKED' || routeFit.overallStatus === 'REVIEW';

  const nodes = [
    { id: 'UNLOAD', label: 'Drop-off', blocked: false },
    {
      id: 'ELEVATOR',
      label: `Lift ${building.elevatorDoorWidthCm} cm`,
      blocked: elevatorHasBlock,
    },
    {
      id: 'CORRIDOR',
      label: `L-Corridor ${building.corridorWidth1Cm} cm`,
      blocked: corridorHasBlock,
    },
    {
      id: 'ROOM',
      label: 'Dining',
      blocked: isRouteBlocked && routeFit.bottleneckStage === 'ROOM_DOOR',
    },
  ] as const;

  return (
    <section
      aria-label="Room & Lift Fit Check"
      className="mt-5 border border-[#E1E3E0] bg-white p-4 sm:p-5"
    >
      {/* Top Bar: Title + Space/Lift Toggle + Building Preset + Photo Calibration */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-3">
          <h3 className="text-[16px] font-bold tracking-tight text-[#141615]">
            Room &amp; Lift Fit Check
          </h3>

          <div className="inline-flex rounded-[4px] border border-[#D4D7D3] bg-[#F8F9F7] p-0.5 text-[12px]">
            <button
              type="button"
              onClick={() => setManualView('CORRIDOR')}
              className={`btn-press rounded-[3px] px-2.5 py-1 font-medium ${
                !showElevator
                  ? 'border border-[#344E73] bg-white font-semibold text-[#1E3557]'
                  : 'text-[#525854]'
              }`}
            >
              空间 / Room
            </button>
            <button
              type="button"
              onClick={() => setManualView('ELEVATOR')}
              className={`btn-press rounded-[3px] px-2.5 py-1 font-medium ${
                showElevator
                  ? 'border border-[#344E73] bg-white font-semibold text-[#1E3557]'
                  : 'text-[#525854]'
              }`}
            >
              电梯 / Lift
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="选择户型建筑预设"
            value={building.presetId}
            onChange={(e) => {
              setManualView('AUTO');
              onSelectPreset(e.target.value);
            }}
            className="min-h-[34px] max-w-[215px] truncate border border-[#C5C9C4] bg-white px-2 text-[16px] font-medium text-[#141615] sm:max-w-none sm:text-[12px]"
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

          <button
            type="button"
            onClick={() =>
              onOpenPhotoCalibrator(showElevator ? 'ELEVATOR_FLOOR' : 'CORRIDOR_CORNER')
            }
            className="btn-press inline-flex min-h-[34px] items-center gap-1.5 border border-[#344E73] bg-[#344E73]/[0.06] px-2.5 text-[12px] font-semibold text-[#1E3557] hover:bg-[#344E73]/12"
          >
            <Camera className="h-3.5 w-3.5 shrink-0" />
            <span>拍照标定测宽</span>
          </button>
        </div>
      </div>

      {/* Connected Drafting Circle-Node Route Line (Matches v2_showroom_fit_pass.png) */}
      <div className="relative mx-auto mt-4 mb-3 max-w-[680px] px-3" aria-label="入户四段路径状态">
        <div className="absolute top-[7px] right-8 left-8 h-[1.5px] bg-[#344E73]/45" />
        <div className="relative flex items-start justify-between">
          {nodes.map((nd) => (
            <div key={nd.id} className="flex flex-col items-center gap-1 text-center">
              <span
                className={`block h-3.5 w-3.5 rounded-full border-2 ${
                  nd.blocked
                    ? 'border-[#C2362B] bg-[#C2362B]'
                    : 'border-[#344E73] bg-white'
                }`}
              />
              <span
                className={`font-mono-tech text-[11px] sm:text-[12px] ${
                  nd.blocked ? 'font-semibold text-[#C2362B]' : 'text-[#2C312E]'
                }`}
              >
                {nd.label}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Main 2-Column CAD Diagram + Quantitative Verdict */}
      <div className="mt-2 grid grid-cols-1 items-center gap-5 md:grid-cols-12">
        <div className="md:col-span-8">
          {showElevator ? (
            <ElevatorDualElevationSvg building={building} evalItem={primaryElevator} />
          ) : (
            <CorridorPlanSvg
              elevatorDoorCm={building.elevatorDoorWidthCm}
              w1={building.corridorWidth1Cm}
              w2={building.corridorWidth2Cm}
              evalItem={primaryCorridor}
            />
          )}

          {/* Clean Circular-Thumb Dimension Slider (Matches v2_showroom_fit_pass.png bottom-left) */}
          <div className="mt-2 flex items-center gap-3 px-1">
            <span className="shrink-0 text-[12px] text-[#525854]">
              {showElevator ? '门宽 Dw' : '走廊宽 W'}
            </span>
            <Slider.Root
              className="relative flex h-6 flex-1 touch-none items-center select-none"
              value={[
                showElevator ? building.elevatorDoorWidthCm : building.corridorWidth1Cm,
              ]}
              min={showElevator ? 75 : 72}
              max={showElevator ? 110 : 130}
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
              <Slider.Track className="relative h-1.5 grow rounded-full bg-[#D8DBD7]">
                <Slider.Range className="absolute h-full rounded-full bg-[#23529A]/45" />
              </Slider.Track>
              <Slider.Thumb className="block h-4 w-4 cursor-grab rounded-full bg-[#23529A] shadow-sm" />
            </Slider.Root>
            <span className="font-mono-tech w-14 shrink-0 text-right text-[12px] font-semibold text-[#141615]">
              {showElevator ? building.elevatorDoorWidthCm : building.corridorWidth1Cm} cm
            </span>
          </div>
        </div>

        {/* Right Verdict Column (Matches v2_showroom_fit_pass.png) */}
        <div className="flex flex-col justify-center border-t border-[#E6E8E5] pt-4 md:col-span-4 md:border-t-0 md:border-l md:pt-0 md:pl-6">
          {detachableLegs && (
            <div className="mb-4 grid grid-cols-2 overflow-hidden rounded-[4px] border border-[#D4D7D3] bg-[#F8F9F7] text-[13px]">
              <button
                type="button"
                onClick={() => onChangeCarryMode('WHOLE_TABLE')}
                className={`btn-press relative min-h-[38px] px-2 font-medium ${
                  carryMode === 'WHOLE_TABLE'
                    ? 'bg-white font-semibold text-[#141615] after:absolute after:inset-x-2 after:bottom-0 after:h-[2.5px] after:bg-[#141615]'
                    : 'text-[#666C68]'
                }`}
              >
                整桌搬运
              </button>
              <button
                type="button"
                onClick={() => onChangeCarryMode('SPLIT_CARTONS')}
                className={`btn-press relative min-h-[38px] border-l border-[#D4D7D3] px-2 font-medium ${
                  carryMode === 'SPLIT_CARTONS'
                    ? 'bg-white font-semibold text-[#141615] after:absolute after:inset-x-2 after:bottom-0 after:h-[2.5px] after:bg-[#141615]'
                    : 'text-[#666C68]'
                }`}
              >
                拆腿两箱
              </button>
            </div>
          )}

          <div className={`font-mono-tech text-[34px] leading-none font-bold sm:text-[38px] ${statusColor}`}>
            {activeMargin >= 0 ? `+${activeMargin.toFixed(1)}` : `−${Math.abs(activeMargin).toFixed(1)}`} cm
          </div>

          <div className="mt-2 text-[13px] text-[#525854]">
            {showElevator
              ? `电梯门洞净宽余量 (需 ${primaryElevator.minRequiredDoorWidthCm.toFixed(1)} cm)`
              : `走廊净宽余量 (限长 ${primaryCorridor.maxAllowedLengthCm.toFixed(1)} cm)`}
          </div>

          {building.measurementUncertaintyCm > 0 && (
            <div className="font-mono-tech mt-1 text-[11.5px] text-[#A86B14]">
              已计入实拍误差带 ±{building.measurementUncertaintyCm.toFixed(1)} cm
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
