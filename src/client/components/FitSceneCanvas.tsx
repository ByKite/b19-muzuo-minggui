import React, { useState } from 'react';
import type { Point2D } from '../../shared/types';
import type {
  RouteMeasurements,
  SceneId,
  StageCheckResult,
} from '../../shared/engine';
import {
  buildPhotoCallouts,
  getSceneGuideSubtitle,
  getSceneImagePath,
  PhotoMeasureOverlayItem,
} from './sceneGuideData';

interface FitSceneCanvasProps {
  readonly sceneId: SceneId;
  readonly stage: StageCheckResult;
  readonly measurements: RouteMeasurements;
  readonly highlightedField: string | null;
  readonly onHighlightField?: (fieldKey: string | null) => void;
  readonly onSelectField?: (fieldKey: string) => void;
  readonly onChangeInspectMode: (mode: 'START' | 'CRITICAL' | 'COLLISION') => void;
  readonly onChangeTEntrySide: (side: 'LEFT' | 'RIGHT') => void;
}

type CanvasViewMode = 'GUIDE' | 'CAD';

const DIM_COLOR = '#7C5D43';
const DIM_ACTIVE = '#1F2A22';
const WALL_FILL = '#E7E1D3';
const WALL_STROKE = '#47453F';
const INK = '#1F211C';
const PASS_COLOR = '#23533A';
const WARN_COLOR = '#9A5B13';
const BLOCK_COLOR = '#B8352B';

function statusStroke(status: StageCheckResult['status']) {
  if (status === 'BLOCKED') return BLOCK_COLOR;
  if (status === 'REVIEW' || status === 'TIGHT') return WARN_COLOR;
  return PASS_COLOR;
}

function statusFill(status: StageCheckResult['status']) {
  if (status === 'BLOCKED') return 'rgba(184, 53, 43, 0.14)';
  if (status === 'REVIEW' || status === 'TIGHT') return 'rgba(154, 91, 19, 0.14)';
  return 'rgba(35, 83, 58, 0.12)';
}

const DimBadge: React.FC<{
  readonly x: number;
  readonly y: number;
  readonly tag?: string;
  readonly text: string;
  readonly active?: boolean;
  readonly fieldKey?: string;
  readonly onHighlightField?: (fieldKey: string | null) => void;
  readonly onSelectField?: (fieldKey: string) => void;
}> = ({ x, y, tag, text, active = false, fieldKey, onHighlightField, onSelectField }) => {
  const label = tag ? `${tag} ${text}` : text;
  let units = 0;
  for (const ch of label) {
    units += ch.charCodeAt(0) > 127 ? 10.6 : 6.4;
  }
  const w = Math.max(66, Math.ceil(units + 16));
  const clampedX = Math.max(w / 2 + 4, Math.min(556 - w / 2, x));

  return (
    <g
      style={fieldKey ? { cursor: 'pointer' } : undefined}
      onMouseEnter={fieldKey ? () => onHighlightField?.(fieldKey) : undefined}
      onMouseLeave={fieldKey ? () => onHighlightField?.(null) : undefined}
      onClick={fieldKey ? () => onSelectField?.(fieldKey) : undefined}
    >
      <rect
        x={clampedX - w / 2}
        y={y - 10}
        width={w}
        height={20}
        rx={4}
        fill={active ? DIM_ACTIVE : '#FFFDF7'}
        stroke={active ? DIM_ACTIVE : '#D6D0C3'}
        strokeWidth={active ? 1.3 : 1}
      />
      <text
        x={clampedX}
        y={y + 3.6}
        textAnchor="middle"
        fontSize="11"
        fontWeight="600"
        fontFamily="var(--sans)"
        fill={active ? '#FFFDF7' : INK}
      >
        {label}
      </text>
    </g>
  );
};

const ModeToggle: React.FC<{
  readonly mode: CanvasViewMode;
  readonly onChange: (mode: CanvasViewMode) => void;
  readonly cadDisabled?: boolean;
}> = ({ mode, onChange, cadDisabled = false }) => (
  <div
    className="inline-flex shrink-0 items-center rounded-full border border-[#D6D0C3] bg-[#F3F0E8] p-0.5"
    role="tablist"
    aria-label="切换实景量尺指引或工程求解图"
  >
    <button
      type="button"
      role="tab"
      aria-selected={mode === 'GUIDE'}
      onClick={() => onChange('GUIDE')}
      className={`cursor-pointer rounded-full px-2.5 py-0.5 text-[11.5px] font-medium transition-colors ${
        mode === 'GUIDE'
          ? 'bg-[#1F2A22] text-[#FFFDF7] shadow-[var(--shadow-xs)]'
          : 'text-[#4E5047] hover:text-[#1F211C]'
      }`}
    >
      实景量尺指引
    </button>
    <button
      type="button"
      role="tab"
      aria-selected={mode === 'CAD'}
      disabled={cadDisabled}
      title={cadDisabled ? '先补齐左侧最窄尺寸再查看工程求解图' : '切换为实比例工程求解图'}
      onClick={() => onChange('CAD')}
      className={`rounded-full px-2.5 py-0.5 text-[11.5px] font-medium transition-colors ${
        cadDisabled
          ? 'cursor-not-allowed text-[#9B9990]'
          : mode === 'CAD'
            ? 'cursor-pointer bg-[#1F2A22] text-[#FFFDF7] shadow-[var(--shadow-xs)]'
            : 'cursor-pointer text-[#4E5047] hover:text-[#1F211C]'
      }`}
    >
      工程求解图
    </button>
  </div>
);

export const FitSceneCanvas: React.FC<FitSceneCanvasProps> = ({
  sceneId,
  stage,
  measurements,
  highlightedField,
  onHighlightField,
  onSelectField,
  onChangeInspectMode,
  onChangeTEntrySide,
}) => {
  const [viewMode, setViewMode] = useState<CanvasViewMode>('GUIDE');

  const isUnknown = stage.status === 'UNKNOWN';
  const effectiveMode: CanvasViewMode = isUnknown ? 'GUIDE' : viewMode;

  // PHOTOREALISTIC MEASUREMENT GUIDE (All 5 Scenes + Empty/Unknown Guidance)
  if (effectiveMode === 'GUIDE') {
    const callouts = buildPhotoCallouts(sceneId, measurements);
    return (
      <div className="overflow-hidden rounded-[var(--radius-card)] border border-[#D6D0C3] bg-[#FFFDF7]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EAE4D7] bg-[#FAF7F0] px-3.5 py-2 text-[12px]">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="font-medium text-[#1F211C]">
              {stage.labelZh} · 实景量尺位置
            </span>
            <span className="hidden text-[#6B6B63] sm:inline">
              {getSceneGuideSubtitle(sceneId, measurements.stair.turnType)}
            </span>
          </div>
          <ModeToggle mode="GUIDE" onChange={setViewMode} cadDisabled={isUnknown} />
        </div>

        {isUnknown && (
          <div className="border-b border-[#E8DEC8] bg-[#FBF6EA] px-3.5 py-1.5 text-[12px] text-[#7A4B16]">
            {stage.detailZh} 请参照下图 ①–{callouts.length} 标注位置量出最窄净尺寸并填入左侧。
          </div>
        )}

        <div className="relative bg-[#F7F4EC]">
          <svg
            viewBox="0 0 600 400"
            className="block aspect-[3/2] w-full select-none"
            role="img"
            aria-label={`${stage.labelZh}实景量尺参数标注图`}
          >
            <defs>
              <filter id="fit-pill-shadow" x="-15%" y="-25%" width="130%" height="160%">
                <feDropShadow dx="0" dy="1.5" stdDeviation="2.2" floodColor="#1F211C" floodOpacity="0.16" />
              </filter>
            </defs>

            <image
              href={getSceneImagePath(sceneId, measurements.stair.turnType)}
              x={0}
              y={0}
              width={600}
              height={400}
              preserveAspectRatio="xMidYMid slice"
            />

            {/* Render non-highlighted items first, active item last so it sits cleanly on top */}
            {callouts
              .filter((c) => c.fieldKey !== highlightedField)
              .map((item) => (
                <PhotoMeasureOverlayItem
                  key={item.fieldKey}
                  item={item}
                  active={false}
                  onHighlightField={onHighlightField}
                  onSelectField={onSelectField}
                />
              ))}
            {callouts
              .filter((c) => c.fieldKey === highlightedField)
              .map((item) => (
                <PhotoMeasureOverlayItem
                  key={item.fieldKey}
                  item={item}
                  active
                  onHighlightField={onHighlightField}
                  onSelectField={onSelectField}
                />
              ))}
          </svg>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EAE4D7] bg-[#FAF7F0]/90 px-3.5 py-1.5 text-[11.5px] text-[#5C5E55]">
            <span>悬停或点击图上编号标签，可高亮并定位左侧对应输入框</span>
            {!isUnknown && (
              <button
                type="button"
                onClick={() => setViewMode('CAD')}
                className="cursor-pointer font-medium text-[#7C5D43] underline decoration-[#CBBCA6] underline-offset-2 hover:text-[#1F2A22]"
              >
                切到实比例工程求解图 →
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // ENGINEERING SOLVER CAD DIAGRAMS (True-Scale 2D Verification)
  // =========================================================================

  // 1. DOORWAY: True-scale front elevation of doorway + box projection
  if (sceneId === 'DOORWAY' && stage.doorwayDetail) {
    const d = stage.doorwayDetail;
    const scale = Math.min(
      240 / Math.max(d.doorWidthCm, d.itemProjWidthCm, 60),
      210 / Math.max(d.doorHeightCm, d.itemProjHeightCm, 140),
    );
    const doorW = d.doorWidthCm * scale;
    const doorH = d.doorHeightCm * scale;
    const cx = 280;
    const floorY = 258;
    const doorX = cx - doorW / 2;
    const doorY = floorY - doorH;

    const boxW = d.itemProjWidthCm * scale;
    const boxH = d.itemProjHeightCm * scale;
    const boxX = cx - boxW / 2;
    const boxY = floorY - boxH;
    const stroke = statusStroke(stage.status);
    const fill = statusFill(stage.status);

    const wActive = highlightedField === 'doorway.widthCm';
    const hActive = highlightedField === 'doorway.heightCm';

    return (
      <div className="overflow-hidden rounded-[var(--radius-card)] border border-[#D6D0C3] bg-[#FFFDF7]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EAE4D7] bg-[#FAF7F0] px-3.5 py-2 text-[12px]">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-[#3F4139]">入户门洞正视图（实比例投影）</span>
            <span className="font-mono-tech text-[#5C5E55]">
              {d.poseLabelZh} · {d.itemProjWidthCm.toFixed(1)} × {d.itemProjHeightCm.toFixed(1)} cm
            </span>
          </div>
          <ModeToggle mode="CAD" onChange={setViewMode} />
        </div>

        <svg viewBox="0 0 560 302" className="block h-[264px] w-full sm:h-[312px]" role="img" aria-label="门洞正视图实比例测算">
          <rect x={44} y={Math.max(24, doorY - 22)} width={472} height={floorY - Math.max(24, doorY - 22)} fill={WALL_FILL} stroke="#D6D0C3" strokeWidth={1} />
          <rect x={doorX} y={doorY} width={doorW} height={doorH} fill="#FFFDF7" stroke={WALL_STROKE} strokeWidth={2} />
          <line x1={32} y1={floorY} x2={528} y2={floorY} stroke={WALL_STROKE} strokeWidth={1.8} />

          <rect x={boxX} y={boxY} width={boxW} height={boxH} fill={fill} stroke={stroke} strokeWidth={2} />
          <text
            x={cx}
            y={boxW < 76 || boxH < 24 ? Math.max(doorY + 16, boxY - 8) : Math.min(floorY - 8, boxY + boxH / 2 + 4)}
            textAnchor="middle"
            fontSize="11.5"
            fontWeight="600"
            fill={INK}
          >
            {d.itemProjWidthCm.toFixed(0)} × {d.itemProjHeightCm.toFixed(0)} cm
          </text>

          <line x1={doorX} y1={doorY - 12} x2={doorX + doorW} y2={doorY - 12} stroke={wActive ? DIM_ACTIVE : DIM_COLOR} strokeWidth={wActive ? 1.8 : 1.1} />
          <line x1={doorX} y1={doorY - 18} x2={doorX} y2={doorY - 4} stroke={wActive ? DIM_ACTIVE : DIM_COLOR} strokeWidth={1} />
          <line x1={doorX + doorW} y1={doorY - 18} x2={doorX + doorW} y2={doorY - 4} stroke={wActive ? DIM_ACTIVE : DIM_COLOR} strokeWidth={1} />
          <DimBadge x={cx} y={Math.max(16, doorY - 24)} tag="①" text={`门宽 ${d.doorWidthCm} cm`} active={wActive} fieldKey="doorway.widthCm" onHighlightField={onHighlightField} onSelectField={onSelectField} />

          <line x1={doorX - 18} y1={doorY} x2={doorX - 18} y2={floorY} stroke={hActive ? DIM_ACTIVE : DIM_COLOR} strokeWidth={hActive ? 1.8 : 1.1} />
          <line x1={doorX - 24} y1={doorY} x2={doorX - 10} y2={doorY} stroke={hActive ? DIM_ACTIVE : DIM_COLOR} strokeWidth={1} />
          <line x1={doorX - 24} y1={floorY} x2={doorX - 10} y2={floorY} stroke={hActive ? DIM_ACTIVE : DIM_COLOR} strokeWidth={1} />
          <DimBadge x={Math.max(66, doorX - 56)} y={(doorY + floorY) / 2} tag="②" text={`门高 ${d.doorHeightCm} cm`} active={hActive} fieldKey="doorway.heightCm" onHighlightField={onHighlightField} onSelectField={onSelectField} />
        </svg>
      </div>
    );
  }

  // 2. ELEVATOR: Unified true-scale dual elevation (door front + cabin side tilt)
  if (sceneId === 'ELEVATOR' && stage.elevatorDetail) {
    const el = stage.elevatorDetail;
    const dw = measurements.elevator.doorWidthCm.valueCm ?? 85;
    const dh = measurements.elevator.doorHeightCm.valueCm ?? 205;
    const cw = measurements.elevator.cabinWidthCm.valueCm ?? 145;
    const cd = measurements.elevator.cabinDepthCm.valueCm ?? 140;
    const ch = measurements.elevator.cabinHeightCm.valueCm ?? 220;

    const maxH = Math.max(dh, ch, el.cabinHeightExtentCm, 180);
    const totalW = dw + cd + 95;
    const scale = Math.min(205 / maxH, 460 / totalW);

    const floorY = 258;
    const doorW = dw * scale;
    const doorH = dh * scale;
    const doorX = 68;
    const doorY = floorY - doorH;

    const cabW = cd * scale;
    const cabH = ch * scale;
    const cabX = Math.max(doorX + doorW + 78, 290);
    const cabY = floorY - cabH;

    const stroke = statusStroke(stage.status);
    const fill = statusFill(stage.status);

    const reqDoorPx = Math.min(el.minRequiredDoorWidthCm, dw + 18) * scale;
    const itemDoorH = Math.min(el.dimsCm[0], dh) * scale;

    const sorted = [...el.dimsCm].sort((a, b) => b - a);
    const longDim = sorted[0]!;
    const thinDim = sorted[2]!;
    const tiltDeg = el.cabinStaticTiltDeg;

    const dwActive = highlightedField === 'elevator.doorWidthCm';
    const dhActive = highlightedField === 'elevator.doorHeightCm';
    const cwActive = highlightedField === 'elevator.cabinWidthCm';
    const cdActive = highlightedField === 'elevator.cabinDepthCm';
    const chActive = highlightedField === 'elevator.cabinHeightCm';

    return (
      <div className="overflow-hidden rounded-[var(--radius-card)] border border-[#D6D0C3] bg-[#FFFDF7]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EAE4D7] bg-[#FAF7F0] px-3.5 py-2 text-[12px]">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-[#3F4139]">电梯门正视与轿厢纵剖（统一实比例）</span>
            <span className="font-mono-tech text-[#5C5E55]">
              {tiltDeg !== null ? `斜放角 ${tiltDeg.toFixed(1)}°` : '无可行斜放角'}
            </span>
          </div>
          <ModeToggle mode="CAD" onChange={setViewMode} />
        </div>

        <svg viewBox="0 0 560 302" className="block h-[264px] w-full sm:h-[312px]" role="img" aria-label="电梯门与轿厢实比例剖面图">
          <line x1={26} y1={floorY} x2={534} y2={floorY} stroke={WALL_STROKE} strokeWidth={1.6} />

          {/* Left: Elevator Door Front Elevation */}
          <rect x={doorX - 18} y={doorY - 14} width={doorW + 36} height={doorH + 14} fill={WALL_FILL} stroke="#D6D0C3" strokeWidth={1} />
          <rect x={doorX} y={doorY} width={doorW} height={doorH} fill="#FFFDF7" stroke={WALL_STROKE} strokeWidth={1.8} />

          <rect
            x={doorX + (doorW - reqDoorPx) / 2}
            y={floorY - itemDoorH}
            width={reqDoorPx}
            height={itemDoorH}
            fill={el.doorWidthMarginCm < 0 ? 'rgba(184,53,43,0.16)' : fill}
            stroke={el.doorWidthMarginCm < 0 ? BLOCK_COLOR : stroke}
            strokeWidth={1.8}
          />
          {(() => {
            const doorLabelX = doorX + doorW / 2;
            const doorLabelY = Math.min(floorY - 12, floorY - itemDoorH / 2);
            const doorLabelText = `需 ${el.minRequiredDoorWidthCm.toFixed(0)} cm`;
            const doorLabelW = Math.max(60, doorLabelText.length * 7.6 + 12);
            return (
              <g>
                <rect x={doorLabelX - doorLabelW / 2} y={doorLabelY - 10} width={doorLabelW} height={19} rx={4} fill="#FFFDF7" fillOpacity={0.92} stroke="#D6D0C3" strokeWidth={0.8} />
                <text x={doorLabelX} y={doorLabelY + 3.5} textAnchor="middle" fontSize="10.5" fontWeight="600" fill={INK}>
                  {doorLabelText}
                </text>
              </g>
            );
          })()}

          <line x1={doorX} y1={doorY - 22} x2={doorX + doorW} y2={doorY - 22} stroke={dwActive ? DIM_ACTIVE : DIM_COLOR} strokeWidth={dwActive ? 1.8 : 1.1} />
          <DimBadge x={doorX + doorW / 2} y={Math.max(18, doorY - 28)} tag="①" text={`梯门宽 ${dw} cm`} active={dwActive} fieldKey="elevator.doorWidthCm" onHighlightField={onHighlightField} onSelectField={onSelectField} />

          <line x1={doorX - 24} y1={doorY} x2={doorX - 24} y2={floorY} stroke={dhActive ? DIM_ACTIVE : DIM_COLOR} strokeWidth={dhActive ? 1.8 : 1.1} />
          <DimBadge x={Math.max(46, doorX - 24)} y={(doorY + floorY) / 2} tag="②" text={`高 ${dh}`} active={dhActive} fieldKey="elevator.doorHeightCm" onHighlightField={onHighlightField} onSelectField={onSelectField} />
          <text x={doorX + doorW / 2} y={282} textAnchor="middle" fontSize="11.5" fontWeight="600" fill="#3F4139">
            电梯门洞正视
          </text>

          {/* Right: Cabin Longitudinal Elevation (Depth × Height) */}
          <rect x={cabX} y={cabY} width={cabW} height={cabH} fill="#FAF8F2" stroke={WALL_STROKE} strokeWidth={2} />

          {/* Interactive ③ Cabin Width badge cleanly anchored at top of cabin profile */}
          <DimBadge x={cabX + cabW / 2} y={Math.max(18, cabY - 16)} tag="③" text={`轿厢宽 ${cw} cm`} active={cwActive} fieldKey="elevator.cabinWidthCm" onHighlightField={onHighlightField} onSelectField={onSelectField} />

          {tiltDeg !== null ? (() => {
            const rad = (tiltDeg * Math.PI) / 180;
            const lenPx = longDim * scale;
            const thkPx = thinDim * scale;
            const dxL = lenPx * Math.sin(rad);
            const dyL = lenPx * Math.cos(rad);
            const dxT = thkPx * Math.cos(rad);
            const dyT = thkPx * Math.sin(rad);
            const extW = dxL + dxT;
            const extH = dyL + dyT;
            const leftX = cabX + Math.max(1.5, (cabW - extW) / 2);
            const bottomY = floorY - Math.max(1.5, (cabH - extH) / 2);
            const p0: Point2D = [leftX, bottomY - dyT];
            const p1: Point2D = [leftX + dxT, bottomY];
            const p2: Point2D = [leftX + dxT + dxL, bottomY - dyL];
            const p3: Point2D = [leftX + dxL, bottomY - dyL - dyT];
            const pts = [p0, p1, p2, p3].map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
            const labelX = (p0[0] + p2[0]) / 2;
            const labelY = (p0[1] + p2[1]) / 2;
            return (
              <g>
                <polygon points={pts} fill={fill} stroke={stroke} strokeWidth={2} />
                <rect x={labelX - 40} y={labelY - 10} width={80} height={19} rx={4} fill="#FFFDF7" fillOpacity={0.92} stroke="#D6D0C3" strokeWidth={0.8} />
                <text x={labelX} y={labelY + 3.5} textAnchor="middle" fontSize="10.5" fontWeight="600" fill={INK}>
                  {longDim.toFixed(0)} × {thinDim.toFixed(0)} cm
                </text>
              </g>
            );
          })() : (
            <g>
              <line x1={cabX + 6} y1={floorY - 6} x2={cabX + cabW - 6} y2={cabY + 6} stroke={BLOCK_COLOR} strokeWidth={2} strokeDasharray="6 4" />
              <rect x={cabX + cabW / 2 - 64} y={cabY + cabH / 2 - 14} width={128} height={28} rx={5} fill="#FDF2F0" stroke={BLOCK_COLOR} />
              <text x={cabX + cabW / 2} y={cabY + cabH / 2 + 4} textAnchor="middle" fontSize="11" fontWeight="600" fill={BLOCK_COLOR}>
                轿厢对角空间不足
              </text>
            </g>
          )}

          <line x1={cabX} y1={floorY + 14} x2={cabX + cabW} y2={floorY + 14} stroke={cdActive ? DIM_ACTIVE : DIM_COLOR} strokeWidth={cdActive ? 1.8 : 1.1} />
          <DimBadge x={cabX + cabW / 2} y={282} tag="④" text={`轿厢深 ${cd} cm`} active={cdActive} fieldKey="elevator.cabinDepthCm" onHighlightField={onHighlightField} onSelectField={onSelectField} />

          <line x1={cabX + cabW + 18} y1={cabY} x2={cabX + cabW + 18} y2={floorY} stroke={chActive ? DIM_ACTIVE : DIM_COLOR} strokeWidth={chActive ? 1.8 : 1.1} />
          <DimBadge x={Math.min(516, cabX + cabW + 42)} y={(cabY + floorY) / 2} tag="⑤" text={`高 ${ch}`} active={chActive} fieldKey="elevator.cabinHeightCm" onHighlightField={onHighlightField} onSelectField={onSelectField} />
        </svg>
      </div>
    );
  }

  // 3. L_CORRIDOR: True-scale unequal-width (W1, W2) L-turn plan + swept envelope + collision polygon
  if (sceneId === 'L_CORRIDOR' && stage.corridorDetail) {
    const c = stage.corridorDetail;
    const w1 = measurements.lCorridor.width1Cm.valueCm ?? 95;
    const w2 = measurements.lCorridor.width2Cm.valueCm ?? 95;
    const ceilH = measurements.lCorridor.ceilingHeightCm.valueCm ?? 240;
    const inspectMode = measurements.lCorridor.inspectMode;

    const spanX = Math.max(w2 + c.lengthCm * 0.92, 230);
    const spanY = Math.max(w1 + c.lengthCm * 0.92, 220);
    const scale = Math.min(430 / spanX, 218 / spanY);
    const ox = Math.max(68, (560 - spanX * scale) / 2);
    const oy = 46;
    const tx = (x: number) => ox + x * scale;
    const ty = (y: number) => oy + y * scale;

    const outerX = spanX;
    const outerY = spanY;
    const stroke = statusStroke(stage.status);
    const fill = statusFill(stage.status);
    const w1Active = highlightedField === 'lCorridor.width1Cm';
    const w2Active = highlightedField === 'lCorridor.width2Cm';
    const ceilActive = highlightedField === 'lCorridor.ceilingHeightCm';

    const posePts = c.poseAtAngle.corners.map(([x, y]) => `${tx(x).toFixed(1)},${ty(y).toFixed(1)}`).join(' ');
    const collPts = c.poseAtAngle.collisionPolygon
      .map(([x, y]) => `${tx(x).toFixed(1)},${ty(y).toFixed(1)}`)
      .join(' ');

    return (
      <div className="overflow-hidden rounded-[var(--radius-card)] border border-[#D6D0C3] bg-[#FFFDF7]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EAE4D7] bg-[#FAF7F0] px-3.5 py-2 text-[12px]">
          <span className="font-medium text-[#3F4139]">
            直角楼道平面图（当前角 {c.poseAtAngle.angleDeg.toFixed(1)}°）
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1" role="group" aria-label="切换查看角度">
              {(
                [
                  ['START', '起始位置'],
                  ['CRITICAL', '最窄位置'],
                  ['COLLISION', '碰撞位置'],
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => onChangeInspectMode(mode)}
                  className={`cursor-pointer rounded-[var(--radius-sm)] px-2 py-0.5 text-[11.5px] font-medium transition-colors ${
                    inspectMode === mode
                      ? 'bg-[#1F2A22] text-[#FFFDF7]'
                      : 'bg-[#ECE7DC] text-[#4E5047] hover:bg-[#DFD9CB]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <ModeToggle mode="CAD" onChange={setViewMode} />
          </div>
        </div>

        <svg viewBox="0 0 560 302" className="block h-[264px] w-full sm:h-[312px]" role="img" aria-label="直角楼道实比例平面图">
          <rect x={ox - 10} y={oy - 10} width={outerX * scale + 10} height={outerY * scale + 10} fill={WALL_FILL} />

          <polygon
            points={`${tx(0)},${ty(0)} ${tx(outerX)},${ty(0)} ${tx(outerX)},${ty(w1)} ${tx(w2)},${ty(w1)} ${tx(w2)},${ty(outerY)} ${tx(0)},${ty(outerY)}`}
            fill="#FFFDF7"
          />

          {c.sweptEnvelopePolygons.map((poly, idx) => (
            <polygon
              key={idx}
              points={poly.map(([x, y]) => `${tx(x).toFixed(1)},${ty(y).toFixed(1)}`).join(' ')}
              fill="rgba(124, 93, 67, 0.05)"
            />
          ))}

          <polyline points={`${tx(outerX)},${ty(0)} ${tx(0)},${ty(0)} ${tx(0)},${ty(outerY)}`} fill="none" stroke={WALL_STROKE} strokeWidth={2.2} />
          <polyline points={`${tx(outerX)},${ty(w1)} ${tx(w2)},${ty(w1)} ${tx(w2)},${ty(outerY)}`} fill="none" stroke={WALL_STROKE} strokeWidth={2.2} />

          <polygon points={posePts} fill={fill} stroke={stroke} strokeWidth={2} />

          {c.poseAtAngle.collisionPolygon.length >= 3 && (
            <polygon points={collPts} fill="rgba(184, 53, 43, 0.58)" stroke={BLOCK_COLOR} strokeWidth={1.6} />
          )}

          <circle cx={tx(w2)} cy={ty(w1)} r={3.5} fill={c.poseAtAngle.collisionAreaCm2 > 0 ? BLOCK_COLOR : DIM_COLOR} />

          <line x1={tx(outerX) - 18} y1={ty(0)} x2={tx(outerX) - 18} y2={ty(w1)} stroke={w1Active ? DIM_ACTIVE : DIM_COLOR} strokeWidth={w1Active ? 1.8 : 1.1} />
          <DimBadge x={Math.min(502, tx(outerX) - 24)} y={(ty(0) + ty(w1)) / 2} tag="①" text={`前廊 ${w1} cm`} active={w1Active} fieldKey="lCorridor.width1Cm" onHighlightField={onHighlightField} onSelectField={onSelectField} />

          <line x1={tx(0)} y1={ty(outerY) - 10} x2={tx(w2)} y2={ty(outerY) - 10} stroke={w2Active ? DIM_ACTIVE : DIM_COLOR} strokeWidth={w2Active ? 1.8 : 1.1} />
          <DimBadge x={(tx(0) + tx(w2)) / 2} y={Math.min(286, ty(outerY) + 12)} tag="②" text={`后廊 ${w2} cm`} active={w2Active} fieldKey="lCorridor.width2Cm" onHighlightField={onHighlightField} onSelectField={onSelectField} />

          <DimBadge x={Math.min(488, tx(w2) + 112)} y={Math.min(256, ty(w1) + 64)} tag="③" text={`顶高 ${ceilH} cm`} active={ceilActive} fieldKey="lCorridor.ceilingHeightCm" onHighlightField={onHighlightField} onSelectField={onSelectField} />

          <text x={280} y={24} textAnchor="middle" fontSize="11.5" fontWeight="600" fill="#5C5E55">
            当前楼道理论限长 {c.maxAllowedLengthCm.toFixed(1)} cm · 待测件 {c.lengthCm.toFixed(0)} × {c.thicknessCm.toFixed(0)} cm
          </text>
        </svg>
      </div>
    );
  }

  // 4. T_JUNCTION: True-scale finite T-junction walls + polygon-clipping overlap
  if (sceneId === 'T_JUNCTION' && stage.tJunctionDetail) {
    const t = stage.tJunctionDetail;
    const minX = -t.leftRunCm;
    const maxX = t.rightRunCm;
    const minY = -t.branchDepthCm;
    const maxY = t.mainWidthCm;
    const spanX = maxX - minX;
    const spanY = maxY - minY;
    const scale = Math.min(460 / Math.max(spanX, 120), 210 / Math.max(spanY, 120));
    const cx = 280 - ((minX + maxX) / 2) * scale;
    const cy = 152 + ((minY + maxY) / 2) * scale;
    const tx = (x: number) => cx + x * scale;
    const ty = (y: number) => cy - y * scale;

    const stroke = statusStroke(stage.status);
    const fill = statusFill(stage.status);
    const mainActive = highlightedField === 'tJunction.mainWidthCm';
    const branchActive = highlightedField === 'tJunction.branchWidthCm';
    const depthActive = highlightedField === 'tJunction.branchDepthCm';

    const tPoly = [
      [minX, maxY],
      [maxX, maxY],
      [maxX, 0],
      [t.branchWidthCm / 2, 0],
      [t.branchWidthCm / 2, minY],
      [-t.branchWidthCm / 2, minY],
      [-t.branchWidthCm / 2, 0],
      [minX, 0],
    ]
      .map(([x, y]) => `${tx(x).toFixed(1)},${ty(y).toFixed(1)}`)
      .join(' ');

    const boxPts = t.boxCorners.map(([x, y]) => `${tx(x).toFixed(1)},${ty(y).toFixed(1)}`).join(' ');

    return (
      <div className="overflow-hidden rounded-[var(--radius-card)] border border-[#D6D0C3] bg-[#FFFDF7]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EAE4D7] bg-[#FAF7F0] px-3.5 py-2 text-[12px]">
          <span className="font-medium text-[#3F4139]">
            丁字走廊有限墙体平面图（检核角 {t.sampleAngleDeg}°）
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1" role="group" aria-label="选择进入方向">
              {(
                [
                  ['LEFT', '从左侧进入'],
                  ['RIGHT', '从右侧进入'],
                ] as const
              ).map(([side, label]) => (
                <button
                  key={side}
                  type="button"
                  onClick={() => onChangeTEntrySide(side)}
                  className={`cursor-pointer rounded-[var(--radius-sm)] px-2 py-0.5 text-[11.5px] font-medium transition-colors ${
                    t.entrySide === side
                      ? 'bg-[#1F2A22] text-[#FFFDF7]'
                      : 'bg-[#ECE7DC] text-[#4E5047] hover:bg-[#DFD9CB]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <ModeToggle mode="CAD" onChange={setViewMode} />
          </div>
        </div>

        <svg viewBox="0 0 560 302" className="block h-[264px] w-full sm:h-[312px]" role="img" aria-label="丁字走廊实比例平面图">
          <rect x={28} y={24} width={504} height={254} rx={6} fill={WALL_FILL} />
          <polygon points={tPoly} fill="#FFFDF7" stroke={WALL_STROKE} strokeWidth={2} />

          <polygon points={boxPts} fill={fill} stroke={stroke} strokeWidth={2} />

          {t.overlapRings.map((ring, idx) => (
            <polygon
              key={idx}
              points={ring.map(([x, y]) => `${tx(x).toFixed(1)},${ty(y).toFixed(1)}`).join(' ')}
              fill="rgba(184, 53, 43, 0.58)"
              stroke={BLOCK_COLOR}
              strokeWidth={1.5}
            />
          ))}

          <line x1={tx(minX) + 14} y1={ty(0)} x2={tx(minX) + 14} y2={ty(maxY)} stroke={mainActive ? DIM_ACTIVE : DIM_COLOR} strokeWidth={mainActive ? 1.8 : 1.1} />
          <DimBadge x={Math.max(84, tx(minX) + 56)} y={(ty(0) + ty(maxY)) / 2} tag="①" text={`主廊 ${t.mainWidthCm} cm`} active={mainActive} fieldKey="tJunction.mainWidthCm" onHighlightField={onHighlightField} onSelectField={onSelectField} />

          <line x1={tx(-t.branchWidthCm / 2)} y1={ty(minY) - 14} x2={tx(t.branchWidthCm / 2)} y2={ty(minY) - 14} stroke={branchActive ? DIM_ACTIVE : DIM_COLOR} strokeWidth={branchActive ? 1.8 : 1.1} />
          <DimBadge x={tx(0)} y={Math.min(286, ty(minY) + 12)} tag="②" text={`支路 ${t.branchWidthCm} cm`} active={branchActive} fieldKey="tJunction.branchWidthCm" onHighlightField={onHighlightField} onSelectField={onSelectField} />

          <line x1={tx(t.branchWidthCm / 2) + 14} y1={ty(0)} x2={tx(t.branchWidthCm / 2) + 14} y2={ty(minY)} stroke={depthActive ? DIM_ACTIVE : DIM_COLOR} strokeWidth={depthActive ? 1.8 : 1.1} />
          <DimBadge x={Math.min(488, tx(t.branchWidthCm / 2) + 64)} y={(ty(0) + ty(minY)) / 2} tag="③" text={`进深 ${t.branchDepthCm} cm`} active={depthActive} fieldKey="tJunction.branchDepthCm" onHighlightField={onHighlightField} onSelectField={onSelectField} />
        </svg>
      </div>
    );
  }

  // 5. STAIR: Upgraded Stepped Profile (Vertical vs Normal Headroom + Tilted Item) + Connected Flight/Landing Plan
  if (sceneId === 'STAIR' && stage.stairDetail) {
    const s = stage.stairDetail;
    const lowerW = measurements.stair.lowerWidthCm.valueCm ?? 110;
    const upperW = measurements.stair.upperWidthCm.valueCm ?? 110;
    const headroomCm = measurements.stair.headroomCm.valueCm ?? 210;
    const landW = measurements.stair.landingWidthCm.valueCm ?? 190;
    const landD = measurements.stair.landingDepthCm.valueCm ?? 160;
    const stairW = Math.min(lowerW, upperW);

    const stroke = statusStroke(stage.status);
    const fill = statusFill(stage.status);

    // ---- LEFT PANEL: Stepped Staircase Longitudinal Section (x: 18..274) ----
    const rad = (s.slopeDeg * Math.PI) / 180;
    const cosA = Math.cos(rad);
    const sinA = Math.sin(rad);
    const x0 = 36;
    const y0 = 258;
    const stepCount = 6;
    const runPx = 210;
    const risePx = Math.min(126, runPx * Math.tan(rad));
    const stepDx = runPx / stepCount;
    const stepDy = risePx / stepCount;

    // Build real stepped staircase polygon (bottom-left -> treads/risers -> top landing lip -> back wall)
    const stairPts: Point2D[] = [[x0, y0]];
    for (let i = 0; i < stepCount; i++) {
      const sx = x0 + i * stepDx;
      const sy = y0 - i * stepDy;
      stairPts.push([sx, sy - stepDy]);
      stairPts.push([sx + stepDx, sy - stepDy]);
    }
    stairPts.push([x0 + runPx + 14, y0 - risePx]);
    stairPts.push([x0 + runPx + 14, y0]);
    const stairPolyStr = stairPts.map(([px, py]) => `${px.toFixed(1)},${py.toFixed(1)}`).join(' ');

    // Vertical headroom visual height (capped cleanly so it fits inside SVG)
    const vertHeadPx = Math.min(116, Math.max(76, headroomCm * 0.48));
    const normHeadPx = vertHeadPx * cosA;

    // Ceiling soffit runs parallel above the step-nose pitch line:
    // Step nose line passes through (x0, y0 - stepDy) to (x0 + runPx, y0 - risePx)
    // Using exact slope through (x0, y0 - stepDy * 0.6)
    const pitchY = (x: number) => (y0 - stepDy * 0.85) - ((x - x0) / runPx) * risePx;
    const soffitY = (x: number) => pitchY(x) - vertHeadPx;

    // Vertical ③ arrow at x = x0 + runPx * 0.20 (cleanly over lower steps, well left of normal arrow)
    const vX = x0 + runPx * 0.2;
    const vBotY = pitchY(vX);
    const vTopY = soffitY(vX);

    // Perpendicular normal headroom arrow at x = x0 + runPx * 0.72 (well right of vertical ③ badge)
    const nX = x0 + runPx * 0.72;
    const nBotY = pitchY(nX);
    const nTopX = nX - normHeadPx * sinA;
    const nTopY = nBotY - normHeadPx * cosA;

    // Tilted furniture box moving along the stair slope (thickness proportional to requiredNormalCm / normalHeadroomCm)
    const itemRatio = Math.min(1.12, Math.max(0.24, s.requiredNormalCm / Math.max(s.normalHeadroomCm, 1)));
    const itemThickPx = Math.min(normHeadPx * 0.88, normHeadPx * itemRatio);
    const itemLenPx = 82;
    const boxStartX = x0 + runPx * 0.34;
    const boxStartY = pitchY(boxStartX) - 6;
    const uxSlope = cosA;
    const uySlope = -sinA;
    const nxSlope = -sinA;
    const nySlope = -cosA;
    const b0: Point2D = [boxStartX, boxStartY];
    const b1: Point2D = [boxStartX + uxSlope * itemLenPx, boxStartY + uySlope * itemLenPx];
    const b2: Point2D = [b1[0] + nxSlope * itemThickPx, b1[1] + nySlope * itemThickPx];
    const b3: Point2D = [b0[0] + nxSlope * itemThickPx, b0[1] + nySlope * itemThickPx];
    const itemBoxPts = [b0, b1, b2, b3].map(([px, py]) => `${px.toFixed(1)},${py.toFixed(1)}`).join(' ');
    const itemCenterX = (b0[0] + b2[0]) / 2;
    const itemCenterY = (b0[1] + b2[1]) / 2;

    // ---- RIGHT PANEL: Connected Stair Flight + Landing Floorplan (x: 294..548) ----
    const lowerActive = highlightedField === 'stair.lowerWidthCm';
    const upperActive = highlightedField === 'stair.upperWidthCm';
    const headActive = highlightedField === 'stair.headroomCm';
    const landWActive = highlightedField === 'stair.landingWidthCm';
    const landDActive = highlightedField === 'stair.landingDepthCm';

    const flightStub = 48;
    const planW = s.turnType === 'QUARTER_90' ? landW + 108 : landW + 52;
    const planH = s.turnType === 'STRAIGHT' ? landD + 148 : landD + 96;
    const planScale = Math.min(168 / Math.max(planW, 120), 166 / Math.max(planH, 120));

    const lwPx = Math.max(66, Math.min(120, landW * planScale));
    const ldPx = Math.max(54, Math.min(106, landD * planScale));
    const lowerWPx = Math.max(28, Math.min(lwPx * (s.turnType === 'HALF_180' ? 0.44 : 0.78), lowerW * planScale));
    const upperWPx = Math.max(28, Math.min(
      s.turnType === 'QUARTER_90' ? ldPx * 0.84 : lwPx * (s.turnType === 'HALF_180' ? 0.44 : 0.78),
      upperW * planScale,
    ));

    // Anchor landing rect cleanly inside right panel with room for left flight & right ⑤ badge
    const lx = s.turnType === 'QUARTER_90' ? 356 : 334 + (142 - lwPx) / 2;
    const ly = s.turnType === 'STRAIGHT' ? 128 - ldPx / 2 : 68;
    const diagR = Math.min(Math.max(lwPx, ldPx) * 0.52, (s.diagonalCm * planScale) / 2);

    // Helper for crisp tread stripes inside a vertical or horizontal stair flight stub
    const renderVerticalTreads = (rx: number, ry: number, rw: number, rh: number, count = 4) =>
      Array.from({ length: count }, (_, idx) => {
        const y = ry + ((idx + 1) * rh) / (count + 1);
        return <line key={idx} x1={rx} y1={y} x2={rx + rw} y2={y} stroke="#A89F8F" strokeWidth={1} />;
      });
    const renderHorizontalTreads = (rx: number, ry: number, rw: number, rh: number, count = 4) =>
      Array.from({ length: count }, (_, idx) => {
        const x = rx + ((idx + 1) * rw) / (count + 1);
        return <line key={idx} x1={x} y1={ry} x2={x} y2={ry + rh} stroke="#A89F8F" strokeWidth={1} />;
      });

    return (
      <div className="overflow-hidden rounded-[var(--radius-card)] border border-[#D6D0C3] bg-[#FFFDF7]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EAE4D7] bg-[#FAF7F0] px-3.5 py-2 text-[12px]">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-[#3F4139]">步梯纵剖净空与平台转弯核验</span>
            <span className="font-mono-tech text-[#5C5E55]">
              坡度 {s.slopeDeg.toFixed(1)}° · 法向 {s.normalHeadroomCm.toFixed(1)} / 需 {s.requiredNormalCm.toFixed(1)} cm
            </span>
          </div>
          <ModeToggle mode="CAD" onChange={setViewMode} />
        </div>

        <svg viewBox="0 0 560 318" className="block h-[278px] w-full sm:h-[318px]" role="img" aria-label="步梯纵剖面与转弯平台工程求解图">
          {/* ============ LEFT HALF: Stepped Elevation ============ */}
          {/* Overhead sloping ceiling soffit slab */}
          <polygon
            points={`${x0},${soffitY(x0)} ${x0 + runPx},${soffitY(x0 + runPx)} ${x0 + runPx},${Math.max(14, soffitY(x0 + runPx) - 14)} ${x0},${Math.max(14, soffitY(x0) - 14)}`}
            fill="#EAE4D7"
            stroke="#B6AE9E"
            strokeWidth={1}
          />
          <line
            x1={x0}
            y1={soffitY(x0)}
            x2={x0 + runPx}
            y2={soffitY(x0 + runPx)}
            stroke={WALL_STROKE}
            strokeWidth={2}
          />
          <text x={x0 + runPx - 2} y={Math.max(16, soffitY(x0 + runPx) - 18)} textAnchor="end" fontSize="10" fontWeight="600" fill="#6B6B63">
            头顶楼板底面
          </text>

          {/* Real stepped staircase treads & risers */}
          <polygon points={stairPolyStr} fill={WALL_FILL} stroke={WALL_STROKE} strokeWidth={1.6} strokeLinejoin="miter" />
          {/* Dashed pitch reference line along step noses */}
          <line
            x1={x0}
            y1={pitchY(x0)}
            x2={x0 + runPx}
            y2={pitchY(x0 + runPx)}
            stroke="#8F8778"
            strokeWidth={1}
            strokeDasharray="3 3"
          />

          {/* Tilted furniture box moving up the staircase */}
          <polygon
            points={itemBoxPts}
            fill={s.headroomMarginCm < 0 ? 'rgba(184,53,43,0.18)' : fill}
            stroke={s.headroomMarginCm < 0 ? BLOCK_COLOR : stroke}
            strokeWidth={1.8}
          />
          <rect
            x={itemCenterX - 31}
            y={itemCenterY - 9}
            width={62}
            height={17}
            rx={3.5}
            fill="#FFFDF7"
            fillOpacity={0.92}
            stroke="#D6D0C3"
            strokeWidth={0.8}
          />
          <text x={itemCenterX} y={itemCenterY + 3.2} textAnchor="middle" fontSize="10" fontWeight="600" fill={INK}>
            需 {s.requiredNormalCm.toFixed(0)} cm
          </text>

          {/* ③ Vertical Headroom line (exact user input) */}
          <line x1={vX} y1={vTopY} x2={vX} y2={vBotY} stroke={headActive ? DIM_ACTIVE : DIM_COLOR} strokeWidth={headActive ? 2.2 : 1.5} />
          <line x1={vX - 5} y1={vTopY} x2={vX + 5} y2={vTopY} stroke={headActive ? DIM_ACTIVE : DIM_COLOR} strokeWidth={1.3} />
          <line x1={vX - 5} y1={vBotY} x2={vX + 5} y2={vBotY} stroke={headActive ? DIM_ACTIVE : DIM_COLOR} strokeWidth={1.3} />
          <DimBadge
            x={Math.max(66, vX - 4)}
            y={Math.max(24, vTopY - 26)}
            tag="③"
            text={`垂直净空 ${headroomCm} cm`}
            active={headActive}
            fieldKey="stair.headroomCm"
            onHighlightField={onHighlightField}
            onSelectField={onSelectField}
          />

          {/* Perpendicular Normal Headroom indicator (shows why cos(slope) shrinks headroom) */}
          <line
            x1={nX}
            y1={nBotY}
            x2={nTopX}
            y2={nTopY}
            stroke={s.headroomMarginCm < 0 ? BLOCK_COLOR : PASS_COLOR}
            strokeWidth={1.6}
            strokeDasharray="4 2.5"
          />
          {/* Right-angle marker at pitch line */}
          <polyline
            points={`${(nX - 6 * sinA).toFixed(1)},${(nBotY - 6 * cosA).toFixed(1)} ${(nX - 6 * sinA + 6 * cosA).toFixed(1)},${(nBotY - 6 * cosA - 6 * sinA).toFixed(1)} ${(nX + 6 * cosA).toFixed(1)},${(nBotY - 6 * sinA).toFixed(1)}`}
            fill="none"
            stroke={s.headroomMarginCm < 0 ? BLOCK_COLOR : PASS_COLOR}
            strokeWidth={1}
          />
          <rect x={Math.min(198, nTopX + 26)} y={Math.max(40, nTopY + 18)} width={76} height={17} rx={3.5} fill="#EDF4EF" stroke="#B7D0BE" strokeWidth={0.8} />
          <text x={Math.min(198, nTopX + 26) + 38} y={Math.max(40, nTopY + 18) + 11.8} textAnchor="middle" fontSize="9.8" fontWeight="600" fill={PASS_COLOR}>
            法向 {s.normalHeadroomCm.toFixed(1)} cm
          </text>

          {/* Floor baseline + left panel caption */}
          <line x1={22} y1={y0} x2={272} y2={y0} stroke={WALL_STROKE} strokeWidth={1.5} />
          <text x={146} y={292} textAnchor="middle" fontSize="11.5" fontWeight="600" fill="#3F4139">
            纵剖面 · 坡度 {s.slopeDeg.toFixed(1)}°（最窄梯宽 {stairW} cm）
          </text>

          {/* Center divider */}
          <line x1={286} y1={24} x2={286} y2={296} stroke="#E2DCCF" strokeWidth={1} strokeDasharray="4 4" />

          {/* ============ RIGHT HALF: Connected Stair-Landing Plan View ============ */}
          {/* Lower & Upper flights dynamically connected by turnType */}
          {s.turnType === 'QUARTER_90' && (
            <>
              {/* Lower flight entering from bottom-right of landing */}
              <rect
                x={lx + lwPx - lowerWPx}
                y={ly + ldPx}
                width={lowerWPx}
                height={flightStub}
                fill={lowerActive ? '#EAE4D4' : '#F3EFE5'}
                stroke={lowerActive ? DIM_ACTIVE : WALL_STROKE}
                strokeWidth={lowerActive ? 2 : 1.5}
              />
              {renderVerticalTreads(lx + lwPx - lowerWPx, ly + ldPx, lowerWPx, flightStub, 4)}
              <text x={lx + lwPx - lowerWPx / 2} y={ly + ldPx + flightStub / 2 + 4} textAnchor="middle" fontSize="11" fontWeight="700" fill="#7C5D43">
                ↑
              </text>
              <DimBadge
                x={lx + lwPx - lowerWPx / 2}
                y={Math.min(266, ly + ldPx + flightStub + 14)}
                tag="①"
                text={`下梯 ${lowerW}`}
                active={lowerActive}
                fieldKey="stair.lowerWidthCm"
                onHighlightField={onHighlightField}
                onSelectField={onSelectField}
              />

              {/* Upper flight exiting left from landing */}
              <rect
                x={lx - flightStub}
                y={ly}
                width={flightStub}
                height={upperWPx}
                fill={upperActive ? '#EAE4D4' : '#F3EFE5'}
                stroke={upperActive ? DIM_ACTIVE : WALL_STROKE}
                strokeWidth={upperActive ? 2 : 1.5}
              />
              {renderHorizontalTreads(lx - flightStub, ly, flightStub, upperWPx, 4)}
              <text x={lx - flightStub / 2} y={ly + upperWPx / 2 + 4} textAnchor="middle" fontSize="11" fontWeight="700" fill="#7C5D43">
                ←
              </text>
              <DimBadge
                x={Math.max(326, lx - flightStub / 2 - 4)}
                y={ly + upperWPx + 17}
                tag="②"
                text={`上梯 ${upperW}`}
                active={upperActive}
                fieldKey="stair.upperWidthCm"
                onHighlightField={onHighlightField}
                onSelectField={onSelectField}
              />
            </>
          )}

          {s.turnType === 'HALF_180' && (
            <>
              {/* Lower flight entering from bottom-left */}
              <rect
                x={lx}
                y={ly + ldPx}
                width={lowerWPx}
                height={flightStub}
                fill={lowerActive ? '#EAE4D4' : '#F3EFE5'}
                stroke={lowerActive ? DIM_ACTIVE : WALL_STROKE}
                strokeWidth={lowerActive ? 2 : 1.5}
              />
              {renderVerticalTreads(lx, ly + ldPx, lowerWPx, flightStub, 4)}
              <text x={lx + lowerWPx / 2} y={ly + ldPx + flightStub / 2 + 4} textAnchor="middle" fontSize="11" fontWeight="700" fill="#7C5D43">
                ↑
              </text>
              <DimBadge
                x={lx + lowerWPx / 2 - 8}
                y={Math.min(266, ly + ldPx + flightStub + 15)}
                tag="①"
                text={`下梯 ${lowerW}`}
                active={lowerActive}
                fieldKey="stair.lowerWidthCm"
                onHighlightField={onHighlightField}
                onSelectField={onSelectField}
              />

              {/* Upper flight exiting down bottom-right */}
              <rect
                x={lx + lwPx - upperWPx}
                y={ly + ldPx}
                width={upperWPx}
                height={flightStub}
                fill={upperActive ? '#EAE4D4' : '#F3EFE5'}
                stroke={upperActive ? DIM_ACTIVE : WALL_STROKE}
                strokeWidth={upperActive ? 2 : 1.5}
              />
              {renderVerticalTreads(lx + lwPx - upperWPx, ly + ldPx, upperWPx, flightStub, 4)}
              <text x={lx + lwPx - upperWPx / 2} y={ly + ldPx + flightStub / 2 + 4} textAnchor="middle" fontSize="11" fontWeight="700" fill="#7C5D43">
                ↓
              </text>
              <DimBadge
                x={lx + lwPx - upperWPx / 2 + 12}
                y={Math.min(266, ly + ldPx + flightStub + 15)}
                tag="②"
                text={`上梯 ${upperW}`}
                active={upperActive}
                fieldKey="stair.upperWidthCm"
                onHighlightField={onHighlightField}
                onSelectField={onSelectField}
              />
            </>
          )}

          {s.turnType === 'STRAIGHT' && (
            <>
              <rect
                x={lx + (lwPx - lowerWPx) / 2}
                y={ly + ldPx}
                width={lowerWPx}
                height={44}
                fill={lowerActive ? '#EAE4D4' : '#F3EFE5'}
                stroke={lowerActive ? DIM_ACTIVE : WALL_STROKE}
                strokeWidth={lowerActive ? 2 : 1.5}
              />
              {renderVerticalTreads(lx + (lwPx - lowerWPx) / 2, ly + ldPx, lowerWPx, 44, 3)}
              <DimBadge
                x={lx + lwPx / 2}
                y={ly + ldPx + 58}
                tag="①"
                text={`下梯 ${lowerW}`}
                active={lowerActive}
                fieldKey="stair.lowerWidthCm"
                onHighlightField={onHighlightField}
                onSelectField={onSelectField}
              />

              <rect
                x={lx + (lwPx - upperWPx) / 2}
                y={ly - 44}
                width={upperWPx}
                height={44}
                fill={upperActive ? '#EAE4D4' : '#F3EFE5'}
                stroke={upperActive ? DIM_ACTIVE : WALL_STROKE}
                strokeWidth={upperActive ? 2 : 1.5}
              />
              {renderVerticalTreads(lx + (lwPx - upperWPx) / 2, ly - 44, upperWPx, 44, 3)}
              <DimBadge
                x={lx + lwPx / 2}
                y={Math.max(18, ly - 56)}
                tag="②"
                text={`上梯 ${upperW}`}
                active={upperActive}
                fieldKey="stair.upperWidthCm"
                onHighlightField={onHighlightField}
                onSelectField={onSelectField}
              />
            </>
          )}

          {/* Landing rectangle */}
          <rect
            x={lx}
            y={ly}
            width={lwPx}
            height={ldPx}
            fill="#FAF8F2"
            stroke={landWActive || landDActive ? DIM_ACTIVE : WALL_STROKE}
            strokeWidth={2}
          />

          {/* Turning envelope + pivoted furniture silhouette */}
          {s.turnType !== 'STRAIGHT' ? (
            <g>
              <circle
                cx={lx + lwPx / 2}
                cy={ly + ldPx / 2}
                r={diagR}
                fill={fill}
                stroke={s.pivotMarginCm < 0 ? WARN_COLOR : PASS_COLOR}
                strokeWidth={1.6}
                strokeDasharray="5 3"
              />
              {/* Pivoting furniture board silhouette at 45° */}
              <g transform={`translate(${(lx + lwPx / 2).toFixed(1)}, ${(ly + ldPx / 2).toFixed(1)}) rotate(-38)`}>
                <rect
                  x={-diagR * 0.84}
                  y={-Math.max(6, diagR * 0.22)}
                  width={diagR * 1.68}
                  height={Math.max(12, diagR * 0.44)}
                  rx={2}
                  fill={s.pivotMarginCm < 0 ? 'rgba(154, 91, 19, 0.22)' : 'rgba(35, 83, 58, 0.18)'}
                  stroke={s.pivotMarginCm < 0 ? WARN_COLOR : PASS_COLOR}
                  strokeWidth={1.4}
                />
              </g>
              <rect
                x={lx + lwPx / 2 - 42}
                y={ly + ldPx / 2 - 9.5}
                width={84}
                height={19}
                rx={4}
                fill="#FFFDF7"
                fillOpacity={0.94}
                stroke="#D6D0C3"
                strokeWidth={0.8}
              />
              <text x={lx + lwPx / 2} y={ly + ldPx / 2 + 3.5} textAnchor="middle" fontSize="10.2" fontWeight="600" fill={INK}>
                旋转需 {s.diagonalCm.toFixed(0)} cm
              </text>
            </g>
          ) : (
            <text x={lx + lwPx / 2} y={ly + ldPx / 2 + 4} textAnchor="middle" fontSize="10.5" fontWeight="600" fill="#5C5E55">
              直跑无需转弯
            </text>
          )}

          {/* ④ Landing Width dimension (top edge) */}
          {s.turnType !== 'STRAIGHT' && (
            <>
              <line x1={lx} y1={ly - 10} x2={lx + lwPx} y2={ly - 10} stroke={landWActive ? DIM_ACTIVE : DIM_COLOR} strokeWidth={landWActive ? 2 : 1.2} />
              <line x1={lx} y1={ly - 14} x2={lx} y2={ly - 5} stroke={landWActive ? DIM_ACTIVE : DIM_COLOR} strokeWidth={1} />
              <line x1={lx + lwPx} y1={ly - 14} x2={lx + lwPx} y2={ly - 5} stroke={landWActive ? DIM_ACTIVE : DIM_COLOR} strokeWidth={1} />
              <DimBadge
                x={lx + lwPx / 2}
                y={Math.max(20, ly - 24)}
                tag="④"
                text={`平台宽 ${landW} cm`}
                active={landWActive}
                fieldKey="stair.landingWidthCm"
                onHighlightField={onHighlightField}
                onSelectField={onSelectField}
              />
            </>
          )}

          {/* ⑤ Landing Depth dimension (right edge) */}
          <line x1={lx + lwPx + 10} y1={ly} x2={lx + lwPx + 10} y2={ly + ldPx} stroke={landDActive ? DIM_ACTIVE : DIM_COLOR} strokeWidth={landDActive ? 2 : 1.2} />
          <line x1={lx + lwPx + 5} y1={ly} x2={lx + lwPx + 14} y2={ly} stroke={landDActive ? DIM_ACTIVE : DIM_COLOR} strokeWidth={1} />
          <line x1={lx + lwPx + 5} y1={ly + ldPx} x2={lx + lwPx + 14} y2={ly + ldPx} stroke={landDActive ? DIM_ACTIVE : DIM_COLOR} strokeWidth={1} />
          <DimBadge
            x={Math.min(522, lx + lwPx + 46)}
            y={ly + ldPx / 2}
            tag="⑤"
            text={`深 ${landD}`}
            active={landDActive}
            fieldKey="stair.landingDepthCm"
            onHighlightField={onHighlightField}
            onSelectField={onSelectField}
          />

          <text x={424} y={292} textAnchor="middle" fontSize="11.5" fontWeight="600" fill="#3F4139">
            {s.turnType === 'HALF_180'
              ? '180° 折返平台平面图'
              : s.turnType === 'QUARTER_90'
                ? '90° 直角转弯平台平面图'
                : '直跑梯段平面图'}
          </text>
        </svg>
      </div>
    );
  }

  return null;
};
