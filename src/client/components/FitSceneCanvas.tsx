import React from 'react';
import type {
  Point2D,
} from '../../shared/types';
import type {
  RouteMeasurements,
  SceneId,
  StageCheckResult,
} from '../../shared/engine';

interface FitSceneCanvasProps {
  readonly sceneId: SceneId;
  readonly stage: StageCheckResult;
  readonly measurements: RouteMeasurements;
  readonly highlightedField: string | null;
  readonly onChangeInspectMode: (mode: 'START' | 'CRITICAL' | 'COLLISION') => void;
  readonly onChangeTEntrySide: (side: 'LEFT' | 'RIGHT') => void;
}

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
}> = ({ x, y, tag, text, active = false }) => {
  const label = tag ? `${tag} ${text}` : text;
  const w = Math.max(66, label.length * 7.8 + 14);
  return (
    <g>
      <rect
        x={x - w / 2}
        y={y - 10}
        width={w}
        height={20}
        rx={4}
        fill={active ? DIM_ACTIVE : '#FFFDF7'}
        stroke={active ? DIM_ACTIVE : '#D6D0C3'}
        strokeWidth={active ? 1.2 : 1}
      />
      <text
        x={x}
        y={y + 3.5}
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

export const FitSceneCanvas: React.FC<FitSceneCanvasProps> = ({
  sceneId,
  stage,
  measurements,
  highlightedField,
  onChangeInspectMode,
  onChangeTEntrySide,
}) => {
  if (stage.status === 'UNKNOWN') {
    return (
      <div className="flex h-[286px] flex-col items-center justify-center rounded-[var(--radius-card)] border border-dashed border-[#C6BFB1] bg-[#FAF7F0] p-6 text-center sm:h-[328px]">
        <div className="font-serif-muye text-[16px] font-semibold text-[#1F211C]">
          {stage.labelZh}待补齐最窄尺寸
        </div>
        <p className="mt-1.5 max-w-[340px] text-[13px] text-[#5C5E55]">
          {stage.detailZh} 填入左侧任意缺少的数值后，系统将按真实比例实时重绘工程图纸。
        </p>
      </div>
    );
  }

  // 1. DOORWAY: True-scale front elevation of doorway + box projection
  if (sceneId === 'DOORWAY' && stage.doorwayDetail) {
    const d = stage.doorwayDetail;
    const scale = Math.min(240 / Math.max(d.doorWidthCm, d.itemProjWidthCm, 60), 210 / Math.max(d.doorHeightCm, d.itemProjHeightCm, 140));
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
        <div className="flex items-center justify-between border-b border-[#EAE4D7] bg-[#FAF7F0] px-3.5 py-2 text-[12px]">
          <span className="font-medium text-[#3F4139]">入户门洞正视图（实比例投影）</span>
          <span className="font-mono-tech text-[#5C5E55]">
            推荐姿态：{d.poseLabelZh}（投影 {d.itemProjWidthCm.toFixed(1)} × {d.itemProjHeightCm.toFixed(1)} cm）
          </span>
        </div>

        <svg viewBox="0 0 560 302" className="block h-[264px] w-full sm:h-[296px]" role="img" aria-label="门洞正视图实比例测算">
          {/* Wall surround */}
          <rect x={44} y={Math.max(24, doorY - 22)} width={472} height={floorY - Math.max(24, doorY - 22)} fill={WALL_FILL} stroke="#D6D0C3" strokeWidth={1} />
          {/* Clear opening */}
          <rect x={doorX} y={doorY} width={doorW} height={doorH} fill="#FFFDF7" stroke={WALL_STROKE} strokeWidth={2} />
          {/* Floor baseline */}
          <line x1={32} y1={floorY} x2={528} y2={floorY} stroke={WALL_STROKE} strokeWidth={1.8} />

          {/* Furniture cross-section inside doorway */}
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

          {/* ① Doorway Width dimension */}
          <line x1={doorX} y1={doorY - 12} x2={doorX + doorW} y2={doorY - 12} stroke={wActive ? DIM_ACTIVE : DIM_COLOR} strokeWidth={wActive ? 1.8 : 1.1} />
          <line x1={doorX} y1={doorY - 18} x2={doorX} y2={doorY - 4} stroke={wActive ? DIM_ACTIVE : DIM_COLOR} strokeWidth={1} />
          <line x1={doorX + doorW} y1={doorY - 18} x2={doorX + doorW} y2={doorY - 4} stroke={wActive ? DIM_ACTIVE : DIM_COLOR} strokeWidth={1} />
          <DimBadge x={cx} y={Math.max(16, doorY - 24)} tag="①" text={`门宽 ${d.doorWidthCm} cm`} active={wActive} />

          {/* ② Doorway Height dimension */}
          <line x1={doorX - 18} y1={doorY} x2={doorX - 18} y2={floorY} stroke={hActive ? DIM_ACTIVE : DIM_COLOR} strokeWidth={hActive ? 1.8 : 1.1} />
          <line x1={doorX - 24} y1={doorY} x2={doorX - 10} y2={doorY} stroke={hActive ? DIM_ACTIVE : DIM_COLOR} strokeWidth={1} />
          <line x1={doorX - 24} y1={floorY} x2={doorX - 10} y2={floorY} stroke={hActive ? DIM_ACTIVE : DIM_COLOR} strokeWidth={1} />
          <DimBadge x={Math.max(66, doorX - 56)} y={(doorY + floorY) / 2} tag="②" text={`门高 ${d.doorHeightCm} cm`} active={hActive} />

          {/* Bottom depth note */}
          <text x={cx} y={284} textAnchor="middle" fontSize="11.5" fill="#5C5E55">
            门前进深 {measurements.doorway.corridorBeforeCm.valueCm ?? '--'} cm · 门后玄关进深 {measurements.doorway.hallAfterCm.valueCm ?? '--'} cm
          </text>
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

    // One unified scale across both door elevation and cabin side profile!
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

    // Door opening item silhouette
    const reqDoorPx = Math.min(el.minRequiredDoorWidthCm, dw + 18) * scale;
    const itemDoorH = Math.min(el.dimsCm[0], dh) * scale;

    // Cabin diagonal item rectangle (only render actual tilt if solvable!)
    const sorted = [...el.dimsCm].sort((a, b) => b - a);
    const longDim = sorted[0]!;
    const thinDim = sorted[2]!;
    const tiltDeg = el.cabinStaticTiltDeg;

    const dwActive = highlightedField === 'elevator.doorWidthCm';
    const dhActive = highlightedField === 'elevator.doorHeightCm';
    const cdActive = highlightedField === 'elevator.cabinDepthCm';
    const chActive = highlightedField === 'elevator.cabinHeightCm';

    return (
      <div className="overflow-hidden rounded-[var(--radius-card)] border border-[#D6D0C3] bg-[#FFFDF7]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EAE4D7] bg-[#FAF7F0] px-3.5 py-2 text-[12px]">
          <span className="font-medium text-[#3F4139]">电梯门正视图与轿厢纵剖图（统一实比例）</span>
          <span className="font-mono-tech text-[#5C5E55]">
            最窄轿厢宽 {cw} cm · {tiltDeg !== null ? `斜放角 ${tiltDeg.toFixed(1)}°` : '轿厢无可行斜放角'}
          </span>
        </div>

        <svg viewBox="0 0 560 302" className="block h-[264px] w-full sm:h-[296px]" role="img" aria-label="电梯门与轿厢实比例剖面图">
          {/* Floor baseline */}
          <line x1={26} y1={floorY} x2={534} y2={floorY} stroke={WALL_STROKE} strokeWidth={1.6} />

          {/* Left: Elevator Door Front Elevation */}
          <rect x={doorX - 18} y={doorY - 14} width={doorW + 36} height={doorH + 14} fill={WALL_FILL} stroke="#D6D0C3" strokeWidth={1} />
          <rect x={doorX} y={doorY} width={doorW} height={doorH} fill="#FFFDF7" stroke={WALL_STROKE} strokeWidth={1.8} />

          {/* Passing package width through door */}
          <rect
            x={doorX + (doorW - reqDoorPx) / 2}
            y={floorY - itemDoorH}
            width={reqDoorPx}
            height={itemDoorH}
            fill={el.doorWidthMarginCm < 0 ? 'rgba(184,53,43,0.16)' : fill}
            stroke={el.doorWidthMarginCm < 0 ? BLOCK_COLOR : stroke}
            strokeWidth={1.8}
          />
          <text x={doorX + doorW / 2} y={floorY - itemDoorH / 2} textAnchor="middle" fontSize="10.5" fontWeight="600" fill={INK}>
            需 {el.minRequiredDoorWidthCm.toFixed(0)} cm
          </text>

          {/* ① Door Width */}
          <line x1={doorX} y1={doorY - 22} x2={doorX + doorW} y2={doorY - 22} stroke={dwActive ? DIM_ACTIVE : DIM_COLOR} strokeWidth={dwActive ? 1.8 : 1.1} />
          <DimBadge x={doorX + doorW / 2} y={Math.max(18, doorY - 28)} tag="①" text={`梯门宽 ${dw} cm`} active={dwActive} />

          {/* ② Door Height */}
          <line x1={doorX - 24} y1={doorY} x2={doorX - 24} y2={floorY} stroke={dhActive ? DIM_ACTIVE : DIM_COLOR} strokeWidth={dhActive ? 1.8 : 1.1} />
          <DimBadge x={Math.max(46, doorX - 24)} y={(doorY + floorY) / 2} tag="②" text={`高 ${dh}`} active={dhActive} />
          <text x={doorX + doorW / 2} y={282} textAnchor="middle" fontSize="11.5" fontWeight="600" fill="#3F4139">
            电梯门洞正视
          </text>

          {/* Right: Cabin Longitudinal Elevation (Depth × Height) */}
          <rect x={cabX} y={cabY} width={cabW} height={cabH} fill="#FAF8F2" stroke={WALL_STROKE} strokeWidth={2} />

          {tiltDeg !== null ? (() => {
            // cabinStaticTiltDeg is measured from the VERTICAL axis:
            // depthExtent = longDim * sin(rad) + thinDim * cos(rad)
            // heightExtent = longDim * cos(rad) + thinDim * sin(rad)
            const rad = (tiltDeg * Math.PI) / 180;
            const lenPx = longDim * scale;
            const thkPx = thinDim * scale;
            const dxL = lenPx * Math.sin(rad);
            const dyL = lenPx * Math.cos(rad);
            const dxT = thkPx * Math.cos(rad);
            const dyT = thkPx * Math.sin(rad);
            const extW = dxL + dxT;
            const extH = dyL + dyT;
            // Center bounding box cleanly inside cabin interior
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
                <text
                  x={labelX}
                  y={labelY + 3.5}
                  textAnchor="middle"
                  fontSize="10.5"
                  fontWeight="600"
                  fill={INK}
                >
                  {longDim.toFixed(0)} × {thinDim.toFixed(0)} cm
                </text>
              </g>
            );
          })() : (
            <g>
              <line
                x1={cabX + 6}
                y1={floorY - 6}
                x2={cabX + cabW - 6}
                y2={cabY + 6}
                stroke={BLOCK_COLOR}
                strokeWidth={2}
                strokeDasharray="6 4"
              />
              <rect x={cabX + cabW / 2 - 64} y={cabY + cabH / 2 - 14} width={128} height={28} rx={5} fill="#FDF2F0" stroke={BLOCK_COLOR} />
              <text x={cabX + cabW / 2} y={cabY + cabH / 2 + 4} textAnchor="middle" fontSize="11" fontWeight="600" fill={BLOCK_COLOR}>
                轿厢对角空间不足
              </text>
            </g>
          )}

          {/* ④ Cabin Depth */}
          <line x1={cabX} y1={floorY + 14} x2={cabX + cabW} y2={floorY + 14} stroke={cdActive ? DIM_ACTIVE : DIM_COLOR} strokeWidth={cdActive ? 1.8 : 1.1} />
          <DimBadge x={cabX + cabW / 2} y={282} tag="④" text={`轿厢深 ${cd} cm`} active={cdActive} />

          {/* ⑤ Cabin Height */}
          <line x1={cabX + cabW + 18} y1={cabY} x2={cabX + cabW + 18} y2={floorY} stroke={chActive ? DIM_ACTIVE : DIM_COLOR} strokeWidth={chActive ? 1.8 : 1.1} />
          <DimBadge x={Math.min(516, cabX + cabW + 42)} y={(cabY + floorY) / 2} tag="⑤" text={`高 ${ch}`} active={chActive} />
        </svg>
      </div>
    );
  }

  // 3. L_CORRIDOR: True-scale unequal-width (W1, W2) L-turn plan + swept envelope + collision polygon
  if (sceneId === 'L_CORRIDOR' && stage.corridorDetail) {
    const c = stage.corridorDetail;
    const w1 = measurements.lCorridor.width1Cm.valueCm ?? 95;
    const w2 = measurements.lCorridor.width2Cm.valueCm ?? 95;
    const inspectMode = measurements.lCorridor.inspectMode;

    // Geometry coordinates in corridorTurn: outer corner at (0,0), corridor 1 along +x with y in [0, w1], corridor 2 along +y with x in [0, w2]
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
        </div>

        <svg viewBox="0 0 560 302" className="block h-[264px] w-full sm:h-[296px]" role="img" aria-label="直角楼道实比例平面图">
          {/* Wall background block */}
          <rect x={ox - 10} y={oy - 10} width={outerX * scale + 10} height={outerY * scale + 10} fill={WALL_FILL} />

          {/* Walkable L-corridor interior */}
          <polygon
            points={`${tx(0)},${ty(0)} ${tx(outerX)},${ty(0)} ${tx(outerX)},${ty(w1)} ${tx(w2)},${ty(w1)} ${tx(w2)},${ty(outerY)} ${tx(0)},${ty(outerY)}`}
            fill="#FFFDF7"
          />

          {/* Swept envelope */}
          {c.sweptEnvelopePolygons.map((poly, idx) => (
            <polygon
              key={idx}
              points={poly.map(([x, y]) => `${tx(x).toFixed(1)},${ty(y).toFixed(1)}`).join(' ')}
              fill="rgba(124, 93, 67, 0.05)"
            />
          ))}

          {/* Corridor walls */}
          <polyline
            points={`${tx(outerX)},${ty(0)} ${tx(0)},${ty(0)} ${tx(0)},${ty(outerY)}`}
            fill="none"
            stroke={WALL_STROKE}
            strokeWidth={2.2}
          />
          <polyline
            points={`${tx(outerX)},${ty(w1)} ${tx(w2)},${ty(w1)} ${tx(w2)},${ty(outerY)}`}
            fill="none"
            stroke={WALL_STROKE}
            strokeWidth={2.2}
          />

          {/* Furniture pose */}
          <polygon points={posePts} fill={fill} stroke={stroke} strokeWidth={2} />

          {/* Real wall overlap collision area */}
          {c.poseAtAngle.collisionPolygon.length >= 3 && (
            <polygon points={collPts} fill="rgba(184, 53, 43, 0.58)" stroke={BLOCK_COLOR} strokeWidth={1.6} />
          )}

          {/* Inner corner marker */}
          <circle cx={tx(w2)} cy={ty(w1)} r={3.5} fill={c.poseAtAngle.collisionAreaCm2 > 0 ? BLOCK_COLOR : DIM_COLOR} />

          {/* ① W1 dimension (corridor before turn) */}
          <line x1={tx(outerX) - 18} y1={ty(0)} x2={tx(outerX) - 18} y2={ty(w1)} stroke={w1Active ? DIM_ACTIVE : DIM_COLOR} strokeWidth={w1Active ? 1.8 : 1.1} />
          <DimBadge x={Math.min(502, tx(outerX) - 24)} y={(ty(0) + ty(w1)) / 2} tag="①" text={`前廊 ${w1} cm`} active={w1Active} />

          {/* ② W2 dimension (corridor after turn) */}
          <line x1={tx(0)} y1={ty(outerY) - 10} x2={tx(w2)} y2={ty(outerY) - 10} stroke={w2Active ? DIM_ACTIVE : DIM_COLOR} strokeWidth={w2Active ? 1.8 : 1.1} />
          <DimBadge x={(tx(0) + tx(w2)) / 2} y={Math.min(286, ty(outerY) + 12)} tag="②" text={`后廊 ${w2} cm`} active={w2Active} />

          {/* Max allowed length caption */}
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
        </div>

        <svg viewBox="0 0 560 302" className="block h-[264px] w-full sm:h-[296px]" role="img" aria-label="丁字走廊实比例平面图">
          <rect x={28} y={24} width={504} height={254} rx={6} fill={WALL_FILL} />
          <polygon points={tPoly} fill="#FFFDF7" stroke={WALL_STROKE} strokeWidth={2} />

          {/* Furniture rectangle */}
          <polygon points={boxPts} fill={fill} stroke={stroke} strokeWidth={2} />

          {/* Real polygon-clipping overlap regions */}
          {t.overlapRings.map((ring, idx) => (
            <polygon
              key={idx}
              points={ring.map(([x, y]) => `${tx(x).toFixed(1)},${ty(y).toFixed(1)}`).join(' ')}
              fill="rgba(184, 53, 43, 0.58)"
              stroke={BLOCK_COLOR}
              strokeWidth={1.5}
            />
          ))}

          {/* ① Main corridor width */}
          <line x1={tx(minX) + 14} y1={ty(0)} x2={tx(minX) + 14} y2={ty(maxY)} stroke={mainActive ? DIM_ACTIVE : DIM_COLOR} strokeWidth={mainActive ? 1.8 : 1.1} />
          <DimBadge x={Math.max(84, tx(minX) + 56)} y={(ty(0) + ty(maxY)) / 2} tag="①" text={`主廊 ${t.mainWidthCm} cm`} active={mainActive} />

          {/* ② Branch width */}
          <line x1={tx(-t.branchWidthCm / 2)} y1={ty(minY) - 14} x2={tx(t.branchWidthCm / 2)} y2={ty(minY) - 14} stroke={branchActive ? DIM_ACTIVE : DIM_COLOR} strokeWidth={branchActive ? 1.8 : 1.1} />
          <DimBadge x={tx(0)} y={Math.min(286, ty(minY) + 12)} tag="②" text={`支路 ${t.branchWidthCm} cm`} active={branchActive} />
        </svg>
      </div>
    );
  }

  // 5. STAIR: Slope elevation + landing top-view diagonal pivot check
  if (sceneId === 'STAIR' && stage.stairDetail) {
    const s = stage.stairDetail;
    const landW = measurements.stair.landingWidthCm.valueCm ?? 190;
    const landD = measurements.stair.landingDepthCm.valueCm ?? 105;
    const stairW = Math.min(
      measurements.stair.lowerWidthCm.valueCm ?? 88,
      measurements.stair.upperWidthCm.valueCm ?? 88,
    );

    const stroke = statusStroke(stage.status);
    const fill = statusFill(stage.status);

    // Left: slope elevation
    const rad = (s.slopeDeg * Math.PI) / 180;
    const x0 = 48;
    const y0 = 248;
    const runPx = 190;
    const risePx = Math.min(138, runPx * Math.tan(rad));
    const headPx = Math.min(96, Math.max(46, s.normalHeadroomCm * 0.45));

    // Right: landing top view
    const landScale = Math.min(180 / Math.max(landW, 80), 155 / Math.max(landD, 80));
    const lwPx = landW * landScale;
    const ldPx = landD * landScale;
    const lx = 334 + (190 - lwPx) / 2;
    const ly = 72 + (155 - ldPx) / 2;
    const diagR = Math.min(95, (s.diagonalCm * landScale) / 2);

    const headActive = highlightedField === 'stair.headroomCm';
    const landActive = highlightedField === 'stair.landingWidthCm' || highlightedField === 'stair.landingDepthCm';

    return (
      <div className="overflow-hidden rounded-[var(--radius-card)] border border-[#D6D0C3] bg-[#FFFDF7]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EAE4D7] bg-[#FAF7F0] px-3.5 py-2 text-[12px]">
          <span className="font-medium text-[#3F4139]">步梯坡度净空与平台旋转核验</span>
          <span className="font-mono-tech text-[#5C5E55]">
            坡度 {s.slopeDeg.toFixed(1)}° · 法向净空 {s.normalHeadroomCm.toFixed(1)} cm · 需 {s.requiredNormalCm.toFixed(1)} cm
          </span>
        </div>

        <svg viewBox="0 0 560 302" className="block h-[264px] w-full sm:h-[296px]" role="img" aria-label="步梯纵剖面与转弯平台图">
          {/* Left: Stair flight slope */}
          <polygon
            points={`${x0},${y0} ${x0 + runPx},${y0 - risePx} ${x0 + runPx},${y0} `}
            fill={WALL_FILL}
            stroke={WALL_STROKE}
            strokeWidth={1.6}
          />
          {/* Ceiling soffit line parallel to slope */}
          <line
            x1={x0}
            y1={y0 - headPx}
            x2={x0 + runPx}
            y2={y0 - risePx - headPx}
            stroke={WALL_STROKE}
            strokeWidth={2}
          />
          {/* Normal headroom indicator */}
          <line
            x1={x0 + runPx * 0.5}
            y1={y0 - risePx * 0.5}
            x2={x0 + runPx * 0.5 - headPx * Math.sin(rad)}
            y2={y0 - risePx * 0.5 - headPx * Math.cos(rad)}
            stroke={headActive ? DIM_ACTIVE : stroke}
            strokeWidth={2}
            strokeDasharray="4 3"
          />
          <DimBadge
            x={x0 + runPx * 0.45}
            y={y0 - risePx * 0.5 - headPx - 14}
            tag="③"
            text={`法向净空 ${s.normalHeadroomCm.toFixed(0)} cm`}
            active={headActive}
          />
          <text x={x0 + runPx / 2} y={276} textAnchor="middle" fontSize="11.5" fontWeight="600" fill="#3F4139">
            梯段坡面（最窄梯宽 {stairW} cm）
          </text>

          {/* Divider */}
          <line x1={288} y1={34} x2={288} y2={278} stroke="#E2DCCF" strokeWidth={1} strokeDasharray="4 4" />

          {/* Right: Landing plan view */}
          <rect x={lx} y={ly} width={lwPx} height={ldPx} fill="#FAF8F2" stroke={WALL_STROKE} strokeWidth={2} />
          {s.turnType !== 'STRAIGHT' && (
            <circle
              cx={lx + lwPx / 2}
              cy={ly + ldPx / 2}
              r={diagR}
              fill={fill}
              stroke={s.pivotMarginCm < 0 ? WARN_COLOR : PASS_COLOR}
              strokeWidth={1.8}
              strokeDasharray="5 3"
            />
          )}
          <text x={lx + lwPx / 2} y={ly + ldPx / 2 + 4} textAnchor="middle" fontSize="11" fontWeight="600" fill={INK}>
            {s.turnType === 'STRAIGHT'
              ? '直跑无需转弯'
              : `旋转需 ${s.diagonalCm.toFixed(0)} cm`}
          </text>
          <DimBadge
            x={lx + lwPx / 2}
            y={Math.max(24, ly - 16)}
            tag="④"
            text={`平台 ${landW} × ${landD} cm`}
            active={landActive}
          />
          <text x={428} y={276} textAnchor="middle" fontSize="11.5" fontWeight="600" fill="#3F4139">
            {s.turnType === 'HALF_180' ? '180° 折返平台' : s.turnType === 'QUARTER_90' ? '90° 直角平台' : '直跑梯段'}
          </text>
        </svg>
      </div>
    );
  }

  // 6. PLACEMENT: True-scale dining room floor plan + chair pull-out clearance
  if (sceneId === 'PLACEMENT' && stage.placementDetail) {
    const p = stage.placementDetail;
    const scale = Math.min(430 / Math.max(p.roomLengthCm, p.tableLengthCm, 160), 210 / Math.max(p.roomWidthCm, p.tableWidthCm, 120));
    const roomW = p.roomLengthCm * scale;
    const roomH = p.roomWidthCm * scale;
    const rx = (560 - roomW) / 2;
    const ry = (292 - roomH) / 2 + 6;

    const tblL = (p.rotated90 ? p.tableWidthCm : p.tableLengthCm) * scale;
    const tblW = (p.rotated90 ? p.tableLengthCm : p.tableWidthCm) * scale;
    const tx = rx + (roomW - tblL) / 2;
    const ty = ry + (roomH - tblW) / 2;

    const reqW = p.requiredLengthCm * scale;
    const reqH = p.requiredWidthCm * scale;
    const stroke = statusStroke(stage.status);
    const fill = statusFill(stage.status);

    const lenActive = highlightedField === 'placement.roomLengthCm';
    const widActive = highlightedField === 'placement.roomWidthCm';

    return (
      <div className="overflow-hidden rounded-[var(--radius-card)] border border-[#D6D0C3] bg-[#FFFDF7]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EAE4D7] bg-[#FAF7F0] px-3.5 py-2 text-[12px]">
          <span className="font-medium text-[#3F4139]">餐厅落位平面图（含抽椅预留净距）</span>
          <span className="font-mono-tech text-[#5C5E55]">
            {p.rotated90 ? '旋转 90° 摆放更宽裕' : '正向摆放'} · 成品 {p.tableLengthCm.toFixed(0)} × {p.tableWidthCm.toFixed(0)} cm
          </span>
        </div>

        <svg viewBox="0 0 560 302" className="block h-[264px] w-full sm:h-[296px]" role="img" aria-label="餐厅落位实比例平面图">
          {/* Room boundary */}
          <rect x={rx} y={ry} width={roomW} height={roomH} fill="#FAF8F2" stroke={WALL_STROKE} strokeWidth={2} />

          {/* Recommended chair clearance envelope */}
          <rect
            x={rx + (roomW - reqW) / 2}
            y={ry + (roomH - reqH) / 2}
            width={reqW}
            height={reqH}
            fill="none"
            stroke={stroke}
            strokeWidth={1.4}
            strokeDasharray="6 4"
          />

          {/* Table footprint */}
          <rect x={tx} y={ty} width={tblL} height={tblW} rx={3} fill={fill} stroke={stroke} strokeWidth={2} />
          <text x={tx + tblL / 2} y={ty + tblW / 2 + 4} textAnchor="middle" fontSize="11.5" fontWeight="600" fill={INK}>
            餐桌 {p.tableLengthCm.toFixed(0)} × {p.tableWidthCm.toFixed(0)} cm
          </text>

          {/* ① Room Length */}
          <line x1={rx} y1={ry - 14} x2={rx + roomW} y2={ry - 14} stroke={lenActive ? DIM_ACTIVE : DIM_COLOR} strokeWidth={lenActive ? 1.8 : 1.1} />
          <DimBadge x={rx + roomW / 2} y={Math.max(18, ry - 20)} tag="①" text={`可用长 ${p.roomLengthCm} cm`} active={lenActive} />

          {/* ② Room Width */}
          <line x1={rx - 14} y1={ry} x2={rx - 14} y2={ry + roomH} stroke={widActive ? DIM_ACTIVE : DIM_COLOR} strokeWidth={widActive ? 1.8 : 1.1} />
          <DimBadge x={Math.max(58, rx - 34)} y={ry + roomH / 2} tag="②" text={`宽 ${p.roomWidthCm}`} active={widActive} />

          <text x={280} y={288} textAnchor="middle" fontSize="11.5" fill="#5C5E55">
            虚线框为含四周抽椅通行建议空间（{p.requiredLengthCm.toFixed(0)} × {p.requiredWidthCm.toFixed(0)} cm）
          </text>
        </svg>
      </div>
    );
  }

  return null;
};
