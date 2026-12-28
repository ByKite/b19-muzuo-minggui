import React, { useState } from 'react';
import * as Slider from '@radix-ui/react-slider';
import { AlertTriangle, ArrowLeft, Camera, MessageSquarePlus } from 'lucide-react';
import { BUILDING_PRESETS } from '../../shared/engine';
import type {
  BuildingPathParams,
  CorridorTurnEvaluation,
  ElevatorEntryEvaluation,
  FurnitureMaster,
  Market,
  RouteFitSummary,
} from '../../shared/types';

interface FitCheckWidgetProps {
  readonly master: FurnitureMaster;
  readonly market: Market;
  readonly building: BuildingPathParams;
  readonly carryMode: 'WHOLE_TABLE' | 'SPLIT_CARTONS';
  readonly inspectAngleDeg: number;
  readonly routeFit: RouteFitSummary;
  readonly wholeMarginCm: number;
  readonly splitMarginCm: number;
  readonly detachableLegs: boolean;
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
  readonly onBackToShowroom: () => void;
}

/**
 * Architectural L-Corridor Top-Down Plan Drawing (MUYE Warm Paper & Walnut CAD Style)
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

  const hHall = Math.max(44, Math.min(72, Math.round(w1 * 0.58)));
  const vHall = Math.max(44, Math.min(76, Math.round(w2 * 0.58)));
  const outerTop = 38;
  const outerRight = 342;
  const innerTop = outerTop + hHall;
  const innerLeft = outerRight - vHall;
  const leftStart = 66;
  const bottomEnd = 194;

  const clampedAngle = Math.max(5, Math.min(85, inspectAngleDeg));
  const poseBlocked = evalItem.poseAtAngle.gapCm < 0;

  return (
    <svg
      viewBox="0 0 410 214"
      className="block h-[200px] w-full sm:h-[232px]"
      role="img"
      aria-label="L型直角楼道俯视几何包络图"
    >
      {/* Top max turning length CAD dimension arrow */}
      <line x1={leftStart} y1="12" x2={leftStart} y2={outerTop - 4} stroke="#7C5D43" strokeWidth="0.9" />
      <line x1={outerRight} y1="12" x2={outerRight} y2={outerTop - 4} stroke="#7C5D43" strokeWidth="0.9" />
      <line x1={leftStart + 3} y1="18" x2={outerRight - 3} y2="18" stroke="#7C5D43" strokeWidth="1" />
      <polygon points={`${leftStart},18 ${leftStart + 5},15.8 ${leftStart + 5},20.2`} fill="#7C5D43" />
      <polygon points={`${outerRight},18 ${outerRight - 5},15.8 ${outerRight - 5},20.2`} fill="#7C5D43" />
      <rect x={(leftStart + outerRight) / 2 - 34} y="9" width="68" height="14" fill="#FFFDF7" />
      <text
        x={(leftStart + outerRight) / 2}
        y="20"
        textAnchor="middle"
        fontSize="11"
        fontFamily="var(--sans)"
        fontWeight="600"
        fill="#7C5D43"
      >
        {evalItem.maxAllowedLengthCm.toFixed(1)} cm
      </text>

      {/* Left Lift Entry Width Dimension */}
      <line x1="36" y1={outerTop} x2={leftStart - 3} y2={outerTop} stroke="#7C5D43" strokeWidth="0.8" />
      <line x1="36" y1={innerTop} x2={leftStart - 3} y2={innerTop} stroke="#7C5D43" strokeWidth="0.8" />
      <line x1="48" y1={outerTop + 3} x2="48" y2={innerTop - 3} stroke="#7C5D43" strokeWidth="1" />
      <polygon points={`48,${outerTop} 45.8,${outerTop + 5} 50.2,${outerTop + 5}`} fill="#7C5D43" />
      <polygon points={`48,${innerTop} 45.8,${innerTop - 5} 50.2,${innerTop - 5}`} fill="#7C5D43" />
      <text x="21" y={(outerTop + innerTop) / 2 - 3} textAnchor="middle" fontSize="10" fontFamily="var(--sans)" fontWeight="600" fill="#7C5D43">
        梯门
      </text>
      <text
        x="21"
        y={(outerTop + innerTop) / 2 + 10}
        textAnchor="middle"
        fontSize="10"
        fontFamily="var(--sans)"
        fontWeight="600"
        fill="#7C5D43"
      >
        {elevatorDoorCm} cm
      </text>

      {/* Right W1 Corridor Width Dimension */}
      <line x1={outerRight + 5} y1={outerTop} x2="372" y2={outerTop} stroke="#7C5D43" strokeWidth="0.8" />
      <line x1={outerRight + 5} y1={innerTop} x2="372" y2={innerTop} stroke="#7C5D43" strokeWidth="0.8" />
      <line x1="364" y1={outerTop + 3} x2="364" y2={innerTop - 3} stroke="#7C5D43" strokeWidth="1" />
      <polygon points={`364,${outerTop} 361.8,${outerTop + 5} 366.2,${outerTop + 5}`} fill="#7C5D43" />
      <polygon points={`364,${innerTop} 361.8,${innerTop - 5} 366.2,${innerTop - 5}`} fill="#7C5D43" />
      <text
        x="388"
        y={(outerTop + innerTop) / 2 + 4}
        textAnchor="middle"
        fontSize="10.5"
        fontFamily="var(--sans)"
        fontWeight="600"
        fill="#7C5D43"
      >
        {w1} cm
      </text>

      {/* Bottom W2 Corridor Width Dimension */}
      <line x1={innerLeft} y1={bottomEnd + 3} x2={innerLeft} y2="208" stroke="#7C5D43" strokeWidth="0.8" />
      <line x1={outerRight} y1={bottomEnd + 3} x2={outerRight} y2="208" stroke="#7C5D43" strokeWidth="0.8" />
      <line x1={innerLeft + 3} y1="203" x2={outerRight - 3} y2="203" stroke="#7C5D43" strokeWidth="1" />
      <polygon points={`${innerLeft},203 ${innerLeft + 5},200.8 ${innerLeft + 5},205.2`} fill="#7C5D43" />
      <polygon points={`${outerRight},203 ${outerRight - 5},200.8 ${outerRight - 5},205.2`} fill="#7C5D43" />
      <rect x={(innerLeft + outerRight) / 2 - 20} y="196" width="40" height="13" fill="#FFFDF7" />
      <text
        x={(innerLeft + outerRight) / 2}
        y="206"
        textAnchor="middle"
        fontSize="10"
        fontFamily="var(--sans)"
        fontWeight="600"
        fill="#7C5D43"
      >
        {w2} cm
      </text>

      {/* Swept Trajectory Soft Ribbon */}
      <path
        d={`M ${leftStart + 4} ${(outerTop + innerTop) / 2} L ${innerLeft + vHall * 0.36} ${(outerTop + innerTop) / 2} Q ${(innerLeft + outerRight) / 2} ${(outerTop + innerTop) / 2} ${(innerLeft + outerRight) / 2} ${innerTop + 18} L ${(innerLeft + outerRight) / 2} ${bottomEnd - 6}`}
        fill="none"
        stroke={blocked ? 'rgba(184, 53, 43, 0.14)' : 'rgba(124, 93, 67, 0.14)'}
        strokeWidth={Math.min(34, hHall - 12)}
        strokeLinecap="round"
      />

      {/* Double-Line Architectural Corridor Walls */}
      <polygon
        points={`${leftStart},${outerTop - 6} ${outerRight + 6},${outerTop - 6} ${outerRight + 6},${bottomEnd} ${outerRight},${bottomEnd} ${outerRight},${outerTop} ${leftStart},${outerTop}`}
        fill="#E0D9CA"
        stroke="#1F211C"
        strokeWidth="1.2"
      />
      <polygon
        points={`${leftStart},${innerTop} ${innerLeft},${innerTop} ${innerLeft},${bottomEnd} ${innerLeft - 6},${bottomEnd} ${innerLeft - 6},${innerTop + 6} ${leftStart},${innerTop + 6}`}
        fill="#E0D9CA"
        stroke="#1F211C"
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
            stroke="#7C5D43"
            strokeWidth="1.2"
          />
          <polygon
            points={`${leftStart + 35},${(outerTop + innerTop) / 2} ${leftStart + 29},${(outerTop + innerTop) / 2 - 2.6} ${leftStart + 29},${(outerTop + innerTop) / 2 + 2.6}`}
            fill="#7C5D43"
          />

          {/* Horizontal Carton A */}
          <rect
            x={leftStart + 42}
            y={(outerTop + innerTop) / 2 - 8}
            width="112"
            height="16"
            fill="#FFFDF7"
            stroke="#1F211C"
            strokeWidth="1.3"
          />
          <text
            x={leftStart + 98}
            y={(outerTop + innerTop) / 2 + 3.5}
            textAnchor="middle"
            fontSize="9.5"
            fontFamily="var(--sans)"
            fontWeight="600"
            fill="#1F211C"
          >
            A ({lenText})
          </text>

          {/* Interactive Angle Turning Ghost */}
          <g transform={`translate(${innerLeft + vHall * 0.42}, ${outerTop + hHall * 0.58}) rotate(${clampedAngle})`}>
            <rect
              x="-38"
              y="-6.5"
              width="76"
              height="13"
              fill="rgba(35, 83, 58, 0.08)"
              stroke="#23533A"
              strokeWidth="1.2"
              strokeDasharray="3.5 2.5"
            />
          </g>

          {/* Vertical Exited Carton A */}
          <rect
            x={(innerLeft + outerRight) / 2 - 8}
            y={innerTop + 12}
            width="16"
            height="78"
            fill="#FFFDF7"
            stroke="#1F211C"
            strokeWidth="1.3"
          />
          <text
            x={(innerLeft + outerRight) / 2 + 3.5}
            y={innerTop + 51}
            textAnchor="middle"
            fontSize="9"
            fontFamily="var(--sans)"
            fontWeight="600"
            fill="#1F211C"
            transform={`rotate(-90 ${(innerLeft + outerRight) / 2 + 3.5} ${innerTop + 51})`}
          >
            A ({lenText})
          </text>
        </g>
      ) : (
        <g>
          {/* Blocked Whole-Table / Oversized Carton Rotated at Interactive Angle */}
          <g transform={`translate(${innerLeft - 4}, ${innerTop - 4}) rotate(${clampedAngle})`}>
            <rect
              x="-58"
              y="-20"
              width="124"
              height="40"
              fill={poseBlocked ? 'rgba(184, 53, 43, 0.16)' : 'rgba(154, 91, 19, 0.14)'}
              stroke={poseBlocked ? '#B8352B' : '#9A5B13'}
              strokeWidth="1.6"
            />
            <text
              x="4"
              y="3"
              textAnchor="middle"
              fontSize="9.5"
              fontFamily="var(--sans)"
              fontWeight="600"
              fill={poseBlocked ? '#B8352B' : '#9A5B13'}
            >
              {lenText}
            </text>
          </g>
          <circle cx={innerLeft} cy={innerTop} r="5" fill="#B8352B" />
          <rect
            x={innerLeft - 122}
            y={innerTop + 14}
            width="114"
            height="22"
            rx="2"
            fill="#FDF2F0"
            stroke="#B8352B"
            strokeWidth="1"
          />
          <text
            x={innerLeft - 65}
            y={innerTop + 28.5}
            textAnchor="middle"
            fontSize="9.5"
            fontFamily="var(--sans)"
            fontWeight="600"
            fill="#B8352B"
          >
            θ={evalItem.firstCollisionAngleDeg?.toFixed(1) ?? '16.4'}° 触内拐角
          </text>
        </g>
      )}
    </svg>
  );
};

/**
 * Dual-Elevation Architectural Elevator Drawing (MUYE Warm Paper & Walnut CAD Style)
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
        <div className="mb-1.5 w-full text-left text-[12.5px] font-semibold text-[#1F211C]">
          轿厢侧立面 · {evalItem.itemLabelZh}{' '}
          <span className="font-mono-tech font-normal text-[#5C5E55]">
            ({building.cabinWidthCm}×{building.cabinDepthCm}×{building.cabinHeightCm} cm)
          </span>
        </div>
        <svg
          viewBox="0 0 240 182"
          className="block h-[176px] w-full"
          role="img"
          aria-label="电梯轿厢侧立面斜放几何图"
        >
          {/* Top width callout */}
          <line x1="66" y1="14" x2="184" y2="14" stroke="#7C5D43" strokeWidth="0.9" />
          <polygon points="64,14 69,12 69,16" fill="#7C5D43" />
          <polygon points="186,14 181,12 181,16" fill="#7C5D43" />
          <rect x="101" y="6" width="48" height="13" fill="#FFFDF7" />
          <text x="125" y="16" textAnchor="middle" fontSize="10" fontFamily="var(--sans)" fill="#7C5D43">
            {building.cabinWidthCm} cm
          </text>

          {/* Left height callout */}
          <line x1="42" y1="26" x2="42" y2="150" stroke="#7C5D43" strokeWidth="0.9" />
          <polygon points="42,24 40,29 44,29" fill="#7C5D43" />
          <polygon points="42,152 40,147 44,147" fill="#7C5D43" />
          <text x="20" y="92" textAnchor="middle" fontSize="10" fontFamily="var(--sans)" fill="#7C5D43">
            {building.cabinHeightCm} cm
          </text>

          {/* Double-wall elevator cabin section */}
          <rect x="60" y="24" width="6" height="128" fill="#E8E3D8" stroke="#1F211C" strokeWidth="1.2" />
          <rect x="184" y="24" width="6" height="128" fill="#E8E3D8" stroke="#1F211C" strokeWidth="1.2" />
          <rect x="66" y="24" width="118" height="128" fill="#FFFDF7" stroke="#1F211C" strokeWidth="1.3" />

          {/* Floor ground hatching */}
          <line x1="50" y1="152" x2="200" y2="152" stroke="#1F211C" strokeWidth="1.2" />
          {[56, 68, 80, 92, 104, 116, 128, 140, 152, 164, 176, 188].map((hx) => (
            <line key={hx} x1={hx} y1="152" x2={hx - 6} y2="159" stroke="#7C5D43" strokeWidth="0.8" />
          ))}

          {/* Tilted diagonal carton inside cabin */}
          <polygon
            points="70,146 172,27 181,35 79,151"
            fill={cabinFits ? '#F3F0E8' : '#FDF2F0'}
            stroke={cabinFits ? '#1F211C' : '#B8352B'}
            strokeWidth="1.3"
          />
          <line
            x1="75"
            y1="148"
            x2="176"
            y2="31"
            stroke="#7C5D43"
            strokeWidth="0.9"
            strokeDasharray="3.5 2.5"
          />
          <g transform="translate(126, 88) rotate(-49)">
            <rect
              x="-24"
              y="-8.5"
              width="48"
              height="12"
              fill={cabinFits ? '#F3F0E8' : '#FDF2F0'}
            />
            <text
              x="0"
              y="1.5"
              textAnchor="middle"
              fontSize="10"
              fontFamily="var(--sans)"
              fontWeight="600"
              fill="#7C5D43"
            >
              {Math.round(L)} cm
            </text>
          </g>

          {/* Angle arc */}
          {tilt > 0 ? (
            <>
              <path d="M 104 152 A 28 28 0 0 0 95 131" fill="none" stroke="#7C5D43" strokeWidth="1" />
              <text x="115" y="143" fontSize="10" fontFamily="var(--sans)" fontWeight="600" fill="#7C5D43">
                {tilt.toFixed(0)}°
              </text>
            </>
          ) : (
            <text x="125" y="143" textAnchor="middle" fontSize="9.5" fontFamily="var(--sans)" fontWeight="600" fill="#23533A">
              平放 0° 可入
            </text>
          )}

          {/* Bottom depth callout */}
          <line x1="68" y1="170" x2="182" y2="170" stroke="#7C5D43" strokeWidth="0.9" />
          <polygon points="66,170 71,168 71,172" fill="#7C5D43" />
          <polygon points="184,170 179,168 179,172" fill="#7C5D43" />
          <rect x="101" y="162" width="48" height="13" fill="#FFFDF7" />
          <text x="125" y="172" textAnchor="middle" fontSize="10" fontFamily="var(--sans)" fill="#7C5D43">
            {building.cabinDepthCm} cm
          </text>
        </svg>

        <div
          className={`mt-1.5 w-full px-3 py-1.5 text-center text-[12px] font-medium ${
            cabinFits ? 'bg-[#EDF4EF] text-[#23533A]' : 'bg-[#F9E4E1] text-[#B8352B]'
          }`}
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
          className="block h-[176px] w-full"
          role="img"
          aria-label="电梯门洞正立面净宽干涉图"
        >
          {/* Outer Elevator Wall Surround */}
          <rect x="44" y="16" width="152" height="136" fill="#F3F0E8" stroke="#7C5D43" strokeWidth="0.9" />
          {/* Lintel Header & Jamb Frame */}
          <rect x="70" y="28" width="96" height="6" fill="#E8E3D8" stroke="#1F211C" strokeWidth="1.2" />
          <rect x="74" y="34" width="88" height="118" fill="#FFFDF7" stroke="#1F211C" strokeWidth="1.3" />
          {/* Center-parting elevator door seam */}
          <line x1="118" y1="34" x2="118" y2="152" stroke="#BFB8A9" strokeWidth="1" />

          {/* Elevator Call Button Panel */}
          <rect x="176" y="78" width="11" height="24" rx="1" fill="#FFFDF7" stroke="#1F211C" strokeWidth="1" />
          <polygon points="181.5,83 179,87 184,87" fill="none" stroke="#1F211C" strokeWidth="0.9" />
          <polygon points="181.5,97 179,93 184,93" fill="none" stroke="#1F211C" strokeWidth="0.9" />

          {/* Red Jamb Interference Strips when Carton Width > Door Width */}
          {doorBlocked && (
            <g>
              <rect x="71" y="34" width="4.5" height="118" fill="rgba(184, 53, 43, 0.35)" stroke="#B8352B" strokeWidth="1" />
              <rect x="160.5" y="34" width="4.5" height="118" fill="rgba(184, 53, 43, 0.35)" stroke="#B8352B" strokeWidth="1" />
            </g>
          )}

          {/* Clear Door Width Arrow Inside Opening */}
          <line x1="77" y1="88" x2="159" y2="88" stroke="#7C5D43" strokeWidth="1" />
          <polygon points="75,88 80,86 80,90" fill="#7C5D43" />
          <polygon points="161,88 156,86 156,90" fill="#7C5D43" />
          <rect x="94" y="76" width="48" height="12" fill="#FFFDF7" />
          <text
            x="118"
            y="85.5"
            textAnchor="middle"
            fontSize="10.5"
            fontFamily="var(--sans)"
            fontWeight="600"
            fill="#7C5D43"
          >
            {building.elevatorDoorWidthCm.toFixed(1)} cm
          </text>

          {/* Floor sill */}
          <line x1="34" y1="152" x2="206" y2="152" stroke="#1F211C" strokeWidth="1.2" />

          {/* Bottom Required Width Arrow */}
          <line x1="71" y1="154" x2="71" y2="173" stroke="#5C5E55" strokeWidth="0.8" />
          <line x1="165" y1="154" x2="165" y2="173" stroke="#5C5E55" strokeWidth="0.8" />
          <line x1="74" y1="168" x2="162" y2="168" stroke="#7C5D43" strokeWidth="1" />
          <polygon points="71,168 76,166 76,170" fill="#7C5D43" />
          <polygon points="165,168 160,166 160,170" fill="#7C5D43" />
          <rect x="94" y="160" width="48" height="13" fill="#FFFDF7" />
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
          className={`mt-1.5 w-full px-3 py-1.5 text-center text-[12px] font-medium ${
            doorBlocked ? 'bg-[#F9E4E1] text-[#B8352B]' : 'bg-[#EDF4EF] text-[#23533A]'
          }`}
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
  master,
  market,
  building,
  carryMode,
  inspectAngleDeg,
  routeFit,
  wholeMarginCm,
  splitMarginCm,
  detachableLegs,
  onSelectPreset,
  onUpdateBuilding,
  onChangeCarryMode,
  onChangeInspectAngle,
  onOpenPhotoCalibrator,
  onTriggerCta,
  onLogBuyerQuestion,
  onBackToShowroom,
}) => {
  const [manualView, setManualView] = useState<'AUTO' | 'CORRIDOR' | 'ELEVATOR'>('AUTO');

  const fmtCm = (mm: number) => Math.round(mm / 10);
  const lCm = fmtCm(master.finished.lengthMm);
  const wCm = fmtCm(master.finished.widthMm);
  const hCm = fmtCm(master.finished.heightMm);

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
    ? 'text-[#B8352B]'
    : activeItemWarn
      ? 'text-[#9A5B13]'
      : 'text-[#23533A]';

  const statusSurface = activeItemBlocked
    ? 'bg-[#FDF2F0] border-[#B8352B]/40'
    : activeItemWarn
      ? 'bg-[#FBF4E6] border-[#9A5B13]/40'
      : 'bg-[#EDF4EF] border-[#23533A]/35';

  const isRouteBlocked =
    routeFit.overallStatus === 'BLOCKED' || routeFit.overallStatus === 'REVIEW';

  const nodes = [
    { id: 'UNLOAD', label: '卸货点', sub: 'Drop-off', blocked: false, target: null as 'CORRIDOR' | 'ELEVATOR' | null },
    {
      id: 'ELEVATOR',
      label: `电梯 ${building.elevatorDoorWidthCm}cm`,
      sub: 'Lift',
      blocked: elevatorHasBlock,
      target: 'ELEVATOR' as const,
    },
    {
      id: 'CORRIDOR',
      label: `拐角 ${building.corridorWidth1Cm}cm`,
      sub: 'L-Corridor',
      blocked: corridorHasBlock,
      target: 'CORRIDOR' as const,
    },
    {
      id: 'ROOM',
      label: `入室 ${building.roomDoorWidthCm}cm`,
      sub: 'Dining',
      blocked: isRouteBlocked && routeFit.bottleneckStage === 'ROOM_DOOR',
      target: null as 'CORRIDOR' | 'ELEVATOR' | null,
    },
  ] as const;

  const formatSigned = (v: number) => (v >= 0 ? `+${v.toFixed(1)}` : `−${Math.abs(v).toFixed(1)}`);

  return (
    <main
      role="tabpanel"
      aria-label="入户测算 Room & Lift Fit Check"
      className="min-w-0 flex-1 bg-[#F3F0E8] px-4 py-4 sm:px-6 sm:py-6 lg:px-10 lg:py-7"
    >
      <div className="mx-auto max-w-[1040px]">
        {/* Top Header: Title + 1-Tap Phone Photo Calibration + Back Link */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="font-serif-muye m-0 text-[22px] leading-tight font-semibold text-[#1F211C] sm:text-[26px]">
              入户与电梯测算
            </h1>
            <p className="mt-0.5 mb-0 truncate text-[12.5px] text-[#5C5E55] sm:text-[13px]">
              <span className="hidden sm:inline">{master.sku} · {master.designNameZh}（</span>
              成品 {lCm} × {wCm} × {hCm} cm · {master.cartons.length} 箱
              <span className="hidden sm:inline">）</span>
            </p>
          </div>

          <div className="flex w-full items-center gap-2 sm:w-auto">
            <button
              type="button"
              onClick={() =>
                onOpenPhotoCalibrator(showElevator ? 'ELEVATOR_FLOOR' : 'CORRIDOR_CORNER')
              }
              className="btn-press inline-flex min-h-[42px] flex-1 items-center justify-center gap-2 rounded-full bg-[#1F2A22] px-4 text-[13px] font-medium tracking-[0.03em] text-[#FFFDF7] hover:bg-[#2B3A2F] sm:flex-initial"
            >
              <Camera className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>拍照标定测宽</span>
            </button>

            <button
              type="button"
              onClick={onBackToShowroom}
              className="btn-press inline-flex min-h-[42px] shrink-0 items-center gap-1.5 border border-[#BFB8A9] bg-[#FFFDF7] px-3.5 text-[13px] font-medium text-[#1F211C] hover:border-[#1F211C]"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">返回展厅</span>
              <span className="sm:hidden">展厅</span>
            </button>
          </div>
        </div>

        {/* Dedicated Controls Bar (Touch-First: 42px height, zero cramped wrapping on mobile) */}
        <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-12">
          {/* Corridor vs Elevator Mode Toggle */}
          <div className="grid grid-cols-2 border border-[#D6D0C3] bg-[#E8E3D8]/65 p-0.5 sm:col-span-4">
            <button
              type="button"
              onClick={() => setManualView('CORRIDOR')}
              className={`btn-press min-h-[40px] px-2 text-[13px] transition-colors ${
                !showElevator
                  ? 'bg-[#FFFDF7] font-semibold text-[#1F2A22] shadow-[0_1px_2px_rgba(31,33,28,0.06)]'
                  : 'text-[#5C5E55]'
              }`}
            >
              楼道拐角 · Room
            </button>
            <button
              type="button"
              onClick={() => setManualView('ELEVATOR')}
              className={`btn-press min-h-[40px] px-2 text-[13px] transition-colors ${
                showElevator
                  ? 'bg-[#FFFDF7] font-semibold text-[#1F2A22] shadow-[0_1px_2px_rgba(31,33,28,0.06)]'
                  : 'text-[#5C5E55]'
              }`}
            >
              电梯门轿厢 · Lift
            </button>
          </div>

          {/* Whole Table vs Split Cartons Toggle */}
          {detachableLegs && (
            <div className="grid grid-cols-2 border border-[#D6D0C3] bg-[#E8E3D8]/65 p-0.5 sm:col-span-4">
              <button
                type="button"
                onClick={() => onChangeCarryMode('WHOLE_TABLE')}
                className={`btn-press flex min-h-[40px] items-center justify-center gap-1.5 px-2 text-[13px] transition-colors ${
                  carryMode === 'WHOLE_TABLE'
                    ? 'bg-[#FFFDF7] font-semibold text-[#1F211C] shadow-[0_1px_2px_rgba(31,33,28,0.06)]'
                    : 'text-[#5C5E55]'
                }`}
              >
                <span>整桌搬运</span>
                <span
                  className={`font-mono-tech text-[11.5px] ${
                    wholeMarginCm < 0 ? 'text-[#B8352B]' : 'text-[#23533A]'
                  }`}
                >
                  {formatSigned(wholeMarginCm)}
                </span>
              </button>
              <button
                type="button"
                onClick={() => onChangeCarryMode('SPLIT_CARTONS')}
                className={`btn-press flex min-h-[40px] items-center justify-center gap-1.5 px-2 text-[13px] transition-colors ${
                  carryMode === 'SPLIT_CARTONS'
                    ? 'bg-[#FFFDF7] font-semibold text-[#1F211C] shadow-[0_1px_2px_rgba(31,33,28,0.06)]'
                    : 'text-[#5C5E55]'
                }`}
              >
                <span>拆腿两箱</span>
                <span
                  className={`font-mono-tech text-[11.5px] ${
                    splitMarginCm < 0 ? 'text-[#B8352B]' : 'text-[#23533A]'
                  }`}
                >
                  {formatSigned(splitMarginCm)}
                </span>
              </button>
            </div>
          )}

          {/* Building Preset Dropdown */}
          <div className={detachableLegs ? 'sm:col-span-4' : 'sm:col-span-8'}>
            <select
              aria-label="选择户型建筑预设"
              value={building.presetId}
              onChange={(e) => {
                setManualView('AUTO');
                onSelectPreset(e.target.value);
              }}
              className="min-h-[42px] w-full border border-[#BFB8A9] bg-[#FFFDF7] px-3 text-[16px] font-medium text-[#1F211C] sm:text-[13px]"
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

        {/* Main Drafting Sheet */}
        <section
          aria-label="几何包络与余量测算图纸"
          className="mt-4 border border-[#D6D0C3] bg-[#FFFDF7] p-4 sm:p-6"
        >
          {/* 4-Stage Interactive Route Node Bar */}
          <div className="relative mx-auto mb-5 max-w-[700px] px-1 sm:px-4" aria-label="入户四段路径状态">
            <div className="absolute top-[7px] right-8 left-8 h-[1.5px] bg-[#7C5D43]/40" />
            <div className="relative flex items-start justify-between">
              {nodes.map((nd) => {
                const interactive = nd.target !== null;
                const inner = (
                  <>
                    <span
                      className={`block h-3.5 w-3.5 rounded-full border-2 ${
                        nd.blocked
                          ? 'border-[#B8352B] bg-[#B8352B]'
                          : 'border-[#1F2A22] bg-[#FFFDF7]'
                      }`}
                    />
                    <span
                      className={`font-mono-tech text-[11.5px] sm:text-[12.5px] ${
                        nd.blocked ? 'font-semibold text-[#B8352B]' : 'text-[#1F211C]'
                      }`}
                    >
                      {nd.label}
                    </span>
                  </>
                );
                return interactive ? (
                  <button
                    key={nd.id}
                    type="button"
                    onClick={() => setManualView(nd.target!)}
                    className="flex flex-col items-center gap-1 text-center hover:opacity-80"
                  >
                    {inner}
                  </button>
                ) : (
                  <div key={nd.id} className="flex flex-col items-center gap-1 text-center">
                    {inner}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Mobile Quick Verdict Strip (<768px): Instant readout above the CAD drawing */}
          <div className={`mb-4 flex items-center justify-between gap-3 border px-3.5 py-2.5 md:hidden ${statusSurface}`}>
            <div>
              <div className={`font-mono-tech text-[28px] leading-none font-bold ${statusColor}`}>
                {formatSigned(activeMargin)} cm
              </div>
              <div className="mt-1 text-[12px] text-[#5C5E55]">
                {showElevator
                  ? `电梯门净宽余量（需 ${primaryElevator.minRequiredDoorWidthCm.toFixed(1)} cm）`
                  : `楼道拐角净宽余量（限长 ${primaryCorridor.maxAllowedLengthCm.toFixed(1)} cm）`}
              </div>
            </div>
            {carryMode === 'WHOLE_TABLE' && detachableLegs && wholeMarginCm < 0 && splitMarginCm >= 0 && (
              <button
                type="button"
                onClick={() => onChangeCarryMode('SPLIT_CARTONS')}
                className="btn-press min-h-[38px] shrink-0 bg-[#1F2A22] px-3 text-[12px] font-medium text-[#FFFDF7]"
              >
                切拆腿两箱
              </button>
            )}
          </div>

          {/* Desktop 8:4 Architectural Drawing + Quantitative Verdict */}
          <div className="grid grid-cols-1 items-center gap-6 md:grid-cols-12">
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

              {/* Touch-Friendly Sliders */}
              <div className="mt-4 space-y-3 border-t border-[#E8E3D8] pt-3.5">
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
                    <Slider.Track className="relative h-1.5 grow rounded-full bg-[#DFD9CC]">
                      <Slider.Range className="absolute h-full rounded-full bg-[#7C5D43]" />
                    </Slider.Track>
                    <Slider.Thumb className="block h-5 w-5 cursor-grab rounded-full border-2 border-[#FFFDF7] bg-[#1F2A22] shadow-sm" />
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
                      max={180}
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
                      <Slider.Track className="relative h-1.5 grow rounded-full bg-[#DFD9CC]">
                        <Slider.Range className="absolute h-full rounded-full bg-[#7C5D43]/75" />
                      </Slider.Track>
                      <Slider.Thumb className="block h-5 w-5 cursor-grab rounded-full border-2 border-[#FFFDF7] bg-[#7C5D43] shadow-sm" />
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
                      <Slider.Track className="relative h-1.5 grow rounded-full bg-[#DFD9CC]">
                        <Slider.Range className="absolute h-full rounded-full bg-[#7C5D43]/75" />
                      </Slider.Track>
                      <Slider.Thumb className="block h-5 w-5 cursor-grab rounded-full border-2 border-[#FFFDF7] bg-[#7C5D43] shadow-sm" />
                    </Slider.Root>
                    <span className="font-mono-tech w-16 shrink-0 text-right text-[13px] font-semibold text-[#1F211C]">
                      {inspectAngleDeg}°
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* Right Quantitative Verdict Column (Desktop) + Action CTA (All viewports) */}
            <div className="flex flex-col justify-center border-t border-[#DFD9CC] pt-4 md:col-span-4 md:border-t-0 md:border-l md:pt-0 md:pl-6">
              <div className="hidden md:block">
                <div className="text-[12px] tracking-[0.04em] text-[#7C5D43]">
                  {showElevator ? '电梯穿门与轿厢验算' : 'L 型直角楼道包络验算'}
                </div>
                <div className={`font-mono-tech mt-1.5 text-[40px] leading-none font-semibold ${statusColor}`}>
                  {formatSigned(activeMargin)} cm
                </div>
                <div className="mt-2 text-[13px] text-[#5C5E55]">
                  {showElevator
                    ? `电梯门净宽余量（需 ${primaryElevator.minRequiredDoorWidthCm.toFixed(1)} cm）`
                    : `走廊净宽余量（限长 ${primaryCorridor.maxAllowedLengthCm.toFixed(1)} cm）`}
                </div>
              </div>

              {!showElevator && (
                <div className="font-mono-tech mt-2 text-[12px] text-[#5C5E55]">
                  当前 {inspectAngleDeg}° 角净隙：{formatSigned(primaryCorridor.poseAtAngle.gapCm)} cm
                </div>
              )}

              {showElevator && (
                <p className="mt-2 mb-0 text-[12.5px] leading-relaxed text-[#5C5E55]">
                  {primaryElevator.explanationZh}
                </p>
              )}

              {building.measurementUncertaintyCm > 0 && (
                <div className="font-mono-tech mt-2 border border-[#9A5B13]/35 bg-[#FBF4E6] px-2.5 py-1.5 text-[12px] text-[#9A5B13]">
                  已计入实拍误差带 ±{building.measurementUncertaintyCm.toFixed(1)} cm
                </div>
              )}

              {routeFit.ctaAction.subNoteZh && (
                <div className="mt-3 flex items-start gap-1.5 text-[12.5px] text-[#B8352B]">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{routeFit.ctaAction.subNoteZh}</span>
                </div>
              )}

              <div className="mt-4 space-y-2">
                <button
                  type="button"
                  disabled={routeFit.ctaAction.kind === 'BLOCKED_BY_COMPLIANCE'}
                  onClick={onTriggerCta}
                  className={`btn-press flex min-h-[44px] w-full items-center justify-center px-4 text-[13px] font-medium tracking-[0.03em] ${
                    routeFit.ctaAction.kind === 'BLOCKED_BY_COMPLIANCE'
                      ? 'cursor-not-allowed border border-[#B8352B] bg-[#FDF2F0] text-[#B8352B]'
                      : 'bg-[#1F2A22] text-[#FFFDF7] hover:bg-[#2B3A2F]'
                  }`}
                >
                  <span>{routeFit.ctaAction.labelZh}</span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    onLogBuyerQuestion(
                      'FIT',
                      `${market} 买家就 ${master.sku} 入户通道 (${building.presetLabelZh}) 发起人工核宽`,
                    )
                  }
                  className="btn-press flex min-h-[38px] w-full items-center justify-center gap-1.5 border border-[#BFB8A9] bg-[#F3F0E8] px-3 text-[12.5px] font-medium text-[#1F211C] hover:border-[#1F211C]"
                >
                  <MessageSquarePlus className="h-3.5 w-3.5 text-[#7C5D43]" aria-hidden="true" />
                  <span>记入售前入户追问台账</span>
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* Bottom Quiet Architectural Summary: Dining Space + Delivery Risk Decision */}
        <div className="mt-5 grid grid-cols-1 gap-4 border-t border-[#D6D0C3] pt-5 sm:grid-cols-2 sm:gap-8">
          <div>
            <h2 className="font-serif-muye m-0 text-[15px] font-semibold text-[#1F211C]">
              餐厅建议落位空间
            </h2>
            <div className="font-mono-tech mt-1 text-[16px] font-semibold text-[#1F211C]">
              ≥ {lCm + 160} × {wCm + 160} cm
              <span className="ml-2 text-[12.5px] font-normal text-[#5C5E55]">
                （成品 {lCm} × {wCm} cm，四周各留 80 cm 抽椅位）
              </span>
            </div>
          </div>

          <div>
            <h2 className="font-serif-muye m-0 text-[15px] font-semibold text-[#1F211C]">
              送装前置止损判断
            </h2>
            <p className="mt-1 mb-0 text-[13px] text-[#5C5E55]">
              {routeFit.deliveryDecision.cohortLabelZh} · 首次成功率{' '}
              <span className="font-mono-tech font-semibold text-[#1F211C]">
                {(routeFit.deliveryDecision.smoothedSuccessRate * 100).toFixed(1)}%
              </span>
              ，
              {routeFit.deliveryDecision.triggerPreConfirmTicket ? (
                <span className="font-medium text-[#B8352B]">
                  建议提前确认拆装/搬楼（单均净止损 +S${routeFit.deliveryDecision.netSavingPerOrderSgd.toFixed(1)}）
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
