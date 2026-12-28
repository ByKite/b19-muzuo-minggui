import React from 'react';
import type { FurnitureMaster, ProductCategory, SpecImageAsset } from '../../shared/types';

interface SpecSheetPreviewSvgProps {
  readonly master: FurnitureMaster;
  readonly specImage: SpecImageAsset;
  readonly compact?: boolean;
  readonly showCartonBadge?: boolean;
  readonly heroMode?: boolean;
}

const CATEGORY_LABEL_ZH: Record<ProductCategory, string> = {
  TABLE: '桌类三视图',
  SIDE_TABLE: '几类三视图',
  CHAIR: '椅类三视图',
  STOOL: '凳类三视图',
  SOFA: '沙发三视图',
  BED: '床架三视图',
  CABINET: '柜架三视图',
  ACCESSORY: '器物外轮廓',
  CUSTOM_DOOR: '门窗木作',
  CUSTOM_CABINET: '全屋定制',
};

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function formatCm(mm: number): string {
  const cm = mm / 10;
  return Number.isInteger(cm) ? String(cm) : cm.toFixed(1);
}

interface CartonBoxProps {
  readonly x: number;
  readonly y: number;
  readonly danger?: boolean;
  readonly scale?: number;
}

const CartonBoxGlyph: React.FC<CartonBoxProps> = ({ x, y, danger = false, scale = 1 }) => {
  const stroke = danger ? '#B8352B' : '#1F211C';
  const frontFill = danger ? '#FFF5F4' : '#FFFDF7';
  const topFill = danger ? '#FDECEB' : '#F3F0E8';
  const sideFill = danger ? '#FADCD9' : '#E8E3D8';
  const sw = danger ? 1.2 : 1.05;
  return (
    <g transform={`translate(${x}, ${y}) scale(${scale})`}>
      <rect x="0" y="7" width="22" height="16" fill={frontFill} stroke={stroke} strokeWidth={sw} />
      <polygon points="0,7 7,0 29,0 22,7" fill={topFill} stroke={stroke} strokeWidth={sw} />
      <polygon points="22,7 29,0 29,16 22,23" fill={sideFill} stroke={stroke} strokeWidth={sw} />
      <line x1="7" y1="3.5" x2="22" y2="3.5" stroke={stroke} strokeWidth="0.55" opacity="0.45" />
    </g>
  );
};

export const SpecSheetPreviewSvg: React.FC<SpecSheetPreviewSvgProps> = ({
  master,
  specImage,
  compact = false,
  showCartonBadge = true,
  heroMode = false,
}) => {
  const isConflict = specImage.observedCartonCount !== master.cartons.length;
  const isPackagingUnverified =
    master.packagingStatus !== undefined && master.packagingStatus !== 'VERIFIED';
  const category: ProductCategory = master.category ?? 'TABLE';
  const isRound = master.shape === 'ROUND' || master.shape === 'CYLINDRICAL';

  const rawLMm = Math.max(1, master.finished.lengthMm);
  const rawWMm = Math.max(1, master.finished.widthMm);
  const rawHMm = Math.max(1, master.finished.heightMm);
  const rawDiamMm = isRound ? Math.max(1, master.diameterMm ?? Math.max(rawLMm, rawWMm)) : null;
  const lMm = Math.max(100, rawLMm);
  const wMm = Math.max(100, rawWMm);
  const hMm = Math.max(100, rawHMm);
  const diamMm = isRound ? Math.max(100, rawDiamMm ?? Math.max(lMm, wMm)) : null;
  const seatHMm = master.seatHeightMm ?? null;
  const hasThinAxis = rawLMm < 100 || rawWMm < 100 || rawHMm < 100;

  // Dimension text MUST always reflect authentic master mm (never clamped!)
  const lText = rawDiamMm ? `Φ${formatCm(rawDiamMm)}` : formatCm(rawLMm);
  const wText = rawDiamMm ? `Φ${formatCm(rawDiamMm)}` : formatCm(rawWMm);
  const hText = formatCm(rawHMm);

  // Unified true-aspect scale mapping real L / W / H into front (y: 30..80) and plan (y: 96..152) boxes
  const drawingLeft = 40;
  const drawingMaxW = showCartonBadge || isConflict ? 142 : 214;
  const frontMaxH = 48;
  const planMaxH = 54;

  const effL = diamMm ?? lMm;
  const effW = diamMm ?? wMm;
  const scale = Math.min(drawingMaxW / effL, frontMaxH / hMm, planMaxH / effW);

  // Keep tiny accessories readable while preserving authentic aspect ratio
  const drawW = clamp(effL * scale, 26, drawingMaxW);
  const drawH = clamp(hMm * scale, 18, frontMaxH);
  const drawD = isRound ? clamp(Math.min(drawW, planMaxH), 26, planMaxH) : clamp(effW * scale, 20, planMaxH);
  const drawFrontW = isRound ? drawD : drawW;

  const centerX = drawingLeft + drawingMaxW / 2;
  const fx = centerX - drawFrontW / 2;
  const fyBottom = 80;
  const fyTop = fyBottom - drawH;

  const px = centerX - (isRound ? drawD : drawW) / 2;
  const pyCenter = 124;
  const pyTop = pyCenter - drawD / 2;
  const pyBottom = pyCenter + drawD / 2;

  const cartonCount = Math.max(1, specImage.observedCartonCount);
  const cartonLabel = `${cartonCount} ${cartonCount === 1 ? 'Carton' : 'Cartons'}`;

  const renderFrontElevation = () => {
    if (category === 'CHAIR' || category === 'STOOL') {
      const seatRatio = seatHMm && seatHMm < hMm ? seatHMm / hMm : category === 'CHAIR' ? 0.56 : 0.9;
      const seatY = fyBottom - clamp(drawH * seatRatio, 10, drawH - (category === 'CHAIR' ? 8 : 2));
      const legW = clamp(drawFrontW * 0.08, 2.2, 4);
      const seatThick = clamp(drawH * 0.09, 2.5, 4.5);
      return (
        <g>
          {/* Backrest for chairs */}
          {category === 'CHAIR' && (
            <>
              <rect
                x={fx + 1}
                y={fyTop}
                width={legW}
                height={seatY - fyTop}
                fill="#F3F0E8"
                stroke="#1F211C"
                strokeWidth="1.05"
              />
              <rect
                x={fx + drawFrontW - legW - 1}
                y={fyTop}
                width={legW}
                height={seatY - fyTop}
                fill="#F3F0E8"
                stroke="#1F211C"
                strokeWidth="1.05"
              />
              <rect
                x={fx + 1 + legW}
                y={fyTop + 2}
                width={Math.max(4, drawFrontW - 2 - legW * 2)}
                height={Math.max(4, (seatY - fyTop) * 0.45)}
                fill="#EFECE3"
                stroke="#1F211C"
                strokeWidth="1"
              />
            </>
          )}
          {/* Seat */}
          <rect
            x={fx}
            y={seatY}
            width={drawFrontW}
            height={seatThick}
            fill="#EFECE3"
            stroke="#1F211C"
            strokeWidth="1.15"
          />
          {/* Legs */}
          <rect
            x={fx + 2}
            y={seatY + seatThick}
            width={legW}
            height={Math.max(4, fyBottom - (seatY + seatThick))}
            fill="#F3F0E8"
            stroke="#1F211C"
            strokeWidth="1.05"
          />
          <rect
            x={fx + drawFrontW - legW - 2}
            y={seatY + seatThick}
            width={legW}
            height={Math.max(4, fyBottom - (seatY + seatThick))}
            fill="#F3F0E8"
            stroke="#1F211C"
            strokeWidth="1.05"
          />
          {/* Seat height annotation if provided */}
          {seatHMm && (
            <g>
              <line
                x1={fx + drawFrontW + 3}
                y1={seatY}
                x2={fx + drawFrontW + 10}
                y2={seatY}
                stroke="#7C5D43"
                strokeWidth="0.7"
                strokeDasharray="2 1.5"
              />
              <text
                x={fx + drawFrontW + 12}
                y={seatY + 3}
                fontSize="7.5"
                fontFamily="var(--sans)"
                fill="#7C5D43"
              >
                SH{formatCm(seatHMm)}
              </text>
            </g>
          )}
        </g>
      );
    }

    if (category === 'SOFA') {
      const armW = clamp(drawFrontW * 0.13, 5, 14);
      const baseH = clamp(drawH * 0.24, 5, 11);
      const cushionH = clamp(drawH * 0.22, 5, 10);
      const legH = clamp(drawH * 0.14, 3, 6);
      const seatTop = fyBottom - legH - baseH - cushionH;
      const armTop = fyTop + drawH * 0.34;
      const innerW = Math.max(8, drawFrontW - armW * 2);
      const cushions = drawFrontW >= 80 ? 3 : drawFrontW >= 46 ? 2 : 1;
      return (
        <g>
          {/* Backrest */}
          <rect
            x={fx + armW * 0.6}
            y={fyTop}
            width={Math.max(8, drawFrontW - armW * 1.2)}
            height={Math.max(6, seatTop - fyTop + 2)}
            rx="2"
            fill="#F3F0E8"
            stroke="#1F211C"
            strokeWidth="1.1"
          />
          {/* Cushions */}
          {Array.from({ length: cushions }).map((_, i) => (
            <rect
              key={i}
              x={fx + armW + (innerW / cushions) * i}
              y={seatTop}
              width={innerW / cushions}
              height={cushionH}
              rx="1.5"
              fill="#FFFDF7"
              stroke="#1F211C"
              strokeWidth="1"
            />
          ))}
          {/* Base frame */}
          <rect
            x={fx + armW}
            y={fyBottom - legH - baseH}
            width={innerW}
            height={baseH}
            fill="#EFECE3"
            stroke="#1F211C"
            strokeWidth="1.1"
          />
          {/* Left & right armrests */}
          <rect
            x={fx}
            y={armTop}
            width={armW}
            height={fyBottom - legH - armTop}
            rx="1.5"
            fill="#EFECE3"
            stroke="#1F211C"
            strokeWidth="1.15"
          />
          <rect
            x={fx + drawFrontW - armW}
            y={armTop}
            width={armW}
            height={fyBottom - legH - armTop}
            rx="1.5"
            fill="#EFECE3"
            stroke="#1F211C"
            strokeWidth="1.15"
          />
          {/* Short legs */}
          <rect x={fx + 3} y={fyBottom - legH} width="3" height={legH} fill="#1F211C" />
          <rect x={fx + drawFrontW - 6} y={fyBottom - legH} width="3" height={legH} fill="#1F211C" />
        </g>
      );
    }

    if (category === 'BED') {
      const legH = clamp(drawH * 0.16, 3, 7);
      const railH = clamp(drawH * 0.24, 6, 12);
      const headboardH = Math.max(6, drawH - legH - railH);
      return (
        <g>
          {/* Headboard */}
          <rect
            x={fx + 2}
            y={fyTop}
            width={Math.max(10, drawFrontW - 4)}
            height={headboardH}
            fill="#F3F0E8"
            stroke="#1F211C"
            strokeWidth="1.15"
          />
          <line
            x1={fx + 6}
            y1={fyTop + headboardH * 0.45}
            x2={fx + drawFrontW - 6}
            y2={fyTop + headboardH * 0.45}
            stroke="#7C5D43"
            strokeWidth="0.65"
          />
          {/* Bed rail / box */}
          <rect
            x={fx}
            y={fyBottom - legH - railH}
            width={drawFrontW}
            height={railH}
            fill="#EFECE3"
            stroke="#1F211C"
            strokeWidth="1.15"
          />
          {/* Legs */}
          <rect x={fx + 3} y={fyBottom - legH} width="3.5" height={legH} fill="#F3F0E8" stroke="#1F211C" strokeWidth="1" />
          <rect x={fx + drawFrontW - 6.5} y={fyBottom - legH} width="3.5" height={legH} fill="#F3F0E8" stroke="#1F211C" strokeWidth="1" />
        </g>
      );
    }

    if (category === 'CABINET' || category === 'CUSTOM_CABINET' || category === 'CUSTOM_DOOR') {
      const legH = category === 'CUSTOM_DOOR' ? 0 : clamp(drawH * 0.14, 3, 7);
      const bodyH = Math.max(10, drawH - legH);
      const cols = drawFrontW >= 95 ? 3 : drawFrontW >= 42 ? 2 : 1;
      return (
        <g>
          <rect
            x={fx}
            y={fyTop}
            width={drawFrontW}
            height={bodyH}
            fill="#F3F0E8"
            stroke="#1F211C"
            strokeWidth="1.15"
          />
          <rect
            x={fx + 3}
            y={fyTop + 3}
            width={Math.max(4, drawFrontW - 6)}
            height={Math.max(4, bodyH - 6)}
            fill="#FFFDF7"
            stroke="#7C5D43"
            strokeWidth="0.65"
          />
          {Array.from({ length: cols - 1 }).map((_, i) => {
            const sx = fx + (drawFrontW / cols) * (i + 1);
            return (
              <line
                key={i}
                x1={sx}
                y1={fyTop + 3}
                x2={sx}
                y2={fyTop + bodyH - 3}
                stroke="#1F211C"
                strokeWidth="0.9"
              />
            );
          })}
          {/* Small pull handles */}
          {cols >= 2 ? (
            <>
              <circle cx={fx + drawFrontW / cols - 4} cy={fyTop + bodyH * 0.5} r="1.2" fill="#7C5D43" />
              <circle cx={fx + drawFrontW / cols + 4} cy={fyTop + bodyH * 0.5} r="1.2" fill="#7C5D43" />
            </>
          ) : (
            <line
              x1={fx + drawFrontW * 0.35}
              y1={fyTop + bodyH * 0.48}
              x2={fx + drawFrontW * 0.65}
              y2={fyTop + bodyH * 0.48}
              stroke="#7C5D43"
              strokeWidth="1.1"
            />
          )}
          {legH > 0 && (
            <>
              <rect x={fx + 3} y={fyBottom - legH} width="3" height={legH} fill="#EFECE3" stroke="#1F211C" strokeWidth="1" />
              <rect x={fx + drawFrontW - 6} y={fyBottom - legH} width="3" height={legH} fill="#EFECE3" stroke="#1F211C" strokeWidth="1" />
            </>
          )}
        </g>
      );
    }

    if (category === 'ACCESSORY') {
      return (
        <g>
          <rect
            x={fx}
            y={fyTop}
            width={drawFrontW}
            height={drawH}
            rx={isRound ? 4 : 1}
            fill="#F3F0E8"
            stroke="#1F211C"
            strokeWidth="1.15"
          />
          <rect
            x={fx + 4}
            y={fyTop + 4}
            width={Math.max(4, drawFrontW - 8)}
            height={Math.max(4, drawH - 8)}
            fill="#FFFDF7"
            stroke="#7C5D43"
            strokeWidth="0.65"
            strokeDasharray="2.5 2"
          />
        </g>
      );
    }

    // Default: TABLE / SIDE_TABLE (both rectangular and round)
    const topThick = clamp(drawH * 0.1, 3.2, 5);
    const apronH = clamp(drawH * 0.08, 2.2, 3.6);
    const inset = isRound ? clamp(drawFrontW * 0.18, 5, 14) : clamp(drawFrontW * 0.06, 3, 7);
    const legTopW = clamp(drawFrontW * 0.055, 2.8, 5);
    const legBotW = clamp(legTopW * 0.68, 2, 3.5);
    return (
      <g>
        <rect x={fx} y={fyTop} width={drawFrontW} height={topThick} fill="#F3F0E8" stroke="#1F211C" strokeWidth="1.15" />
        <rect
          x={fx + inset}
          y={fyTop + topThick}
          width={Math.max(6, drawFrontW - inset * 2)}
          height={apronH}
          fill="#FFFDF7"
          stroke="#1F211C"
          strokeWidth="0.85"
        />
        <polygon
          points={`${fx + inset},${fyTop + topThick} ${fx + inset + legTopW},${fyTop + topThick} ${fx + inset + legTopW - (legTopW - legBotW) / 2},${fyBottom} ${fx + inset + (legTopW - legBotW) / 2},${fyBottom}`}
          fill="#F3F0E8"
          stroke="#1F211C"
          strokeWidth="1.05"
        />
        <polygon
          points={`${fx + drawFrontW - inset - legTopW},${fyTop + topThick} ${fx + drawFrontW - inset},${fyTop + topThick} ${fx + drawFrontW - inset - (legTopW - legBotW) / 2},${fyBottom} ${fx + drawFrontW - inset - legTopW + (legTopW - legBotW) / 2},${fyBottom}`}
          fill="#F3F0E8"
          stroke="#1F211C"
          strokeWidth="1.05"
        />
      </g>
    );
  };

  const renderPlanView = () => {
    if (isRound) {
      const r = drawD / 2;
      return (
        <g>
          <circle cx={centerX} cy={pyCenter} r={r} fill="#FFFDF7" stroke="#1F211C" strokeWidth="1.2" />
          <circle cx={centerX} cy={pyCenter} r={Math.max(3, r - 3)} fill="none" stroke="#7C5D43" strokeWidth="0.6" />
          <line x1={centerX - r + 2} y1={pyCenter} x2={centerX + r - 2} y2={pyCenter} stroke="#7C5D43" strokeWidth="0.6" strokeDasharray="3 2.5" />
          <line x1={centerX} y1={pyCenter - r + 2} x2={centerX} y2={pyCenter + r - 2} stroke="#7C5D43" strokeWidth="0.6" strokeDasharray="3 2.5" />
        </g>
      );
    }

    const planW = drawW;
    const planH = drawD;
    return (
      <g>
        <rect x={px} y={pyTop} width={planW} height={planH} fill="#FFFDF7" stroke="#1F211C" strokeWidth="1.2" />
        <rect
          x={px + 2.5}
          y={pyTop + 2.5}
          width={Math.max(4, planW - 5)}
          height={Math.max(4, planH - 5)}
          fill="none"
          stroke="#7C5D43"
          strokeWidth="0.6"
        />
        <line
          x1={px + 2.5}
          y1={pyCenter}
          x2={px + planW - 2.5}
          y2={pyCenter}
          stroke="#7C5D43"
          strokeWidth="0.6"
          strokeDasharray="3 2.5"
        />
        <line
          x1={centerX}
          y1={pyTop + 2.5}
          x2={centerX}
          y2={pyBottom - 2.5}
          stroke="#7C5D43"
          strokeWidth="0.6"
          strokeDasharray="3 2.5"
        />
        {(category === 'TABLE' || category === 'SIDE_TABLE' || category === 'STOOL') && planW >= 24 && planH >= 20 && (
          <>
            <rect x={px + 5} y={pyTop + 5} width="3.5" height="3.5" fill="none" stroke="#1F211C" strokeWidth="0.85" />
            <rect x={px + planW - 8.5} y={pyTop + 5} width="3.5" height="3.5" fill="none" stroke="#1F211C" strokeWidth="0.85" />
            <rect x={px + 5} y={pyBottom - 8.5} width="3.5" height="3.5" fill="none" stroke="#1F211C" strokeWidth="0.85" />
            <rect x={px + planW - 8.5} y={pyBottom - 8.5} width="3.5" height="3.5" fill="none" stroke="#1F211C" strokeWidth="0.85" />
          </>
        )}
        {category === 'CHAIR' && (
          <rect
            x={px + 2.5}
            y={pyTop + 2.5}
            width={Math.max(4, planW - 5)}
            height={clamp(planH * 0.2, 3, 6)}
            fill="#EFECE3"
            stroke="#1F211C"
            strokeWidth="0.85"
          />
        )}
        {category === 'SOFA' && (
          <>
            <rect x={px + 2} y={pyTop + 2} width={Math.max(4, planW - 4)} height={clamp(planH * 0.24, 4, 9)} fill="#EFECE3" stroke="#1F211C" strokeWidth="0.8" />
            <rect x={px + 2} y={pyTop + 2} width={clamp(planW * 0.13, 4, 12)} height={Math.max(4, planH - 4)} fill="#EFECE3" stroke="#1F211C" strokeWidth="0.8" />
            <rect x={px + planW - clamp(planW * 0.13, 4, 12) - 2} y={pyTop + 2} width={clamp(planW * 0.13, 4, 12)} height={Math.max(4, planH - 4)} fill="#EFECE3" stroke="#1F211C" strokeWidth="0.8" />
          </>
        )}
        {category === 'BED' && (
          <>
            <rect x={px + 2} y={pyTop + 2} width={Math.max(4, planW - 4)} height={clamp(planH * 0.14, 3, 7)} fill="#EFECE3" stroke="#1F211C" strokeWidth="0.85" />
            <rect x={px + 6} y={pyTop + clamp(planH * 0.18, 5, 10)} width={Math.max(6, planW * 0.36)} height={clamp(planH * 0.16, 4, 9)} rx="1.5" fill="#FAF7F0" stroke="#7C5D43" strokeWidth="0.7" />
            <rect x={px + planW - 6 - Math.max(6, planW * 0.36)} y={pyTop + clamp(planH * 0.18, 5, 10)} width={Math.max(6, planW * 0.36)} height={clamp(planH * 0.16, 4, 9)} rx="1.5" fill="#FAF7F0" stroke="#7C5D43" strokeWidth="0.7" />
          </>
        )}
      </g>
    );
  };

  const renderCartonGlyphs = () => {
    if (cartonCount === 1) {
      return <CartonBoxGlyph x={34} y={22} danger={isConflict} />;
    }
    if (cartonCount === 2) {
      return (
        <>
          <CartonBoxGlyph x={12} y={22} />
          <CartonBoxGlyph x={46} y={22} danger={isConflict && master.cartons.length < 2} />
        </>
      );
    }
    if (cartonCount === 3) {
      return (
        <>
          <CartonBoxGlyph x={8} y={22} />
          <CartonBoxGlyph x={36} y={22} />
          <CartonBoxGlyph x={22} y={2} danger={isConflict} />
        </>
      );
    }
    return (
      <>
        <CartonBoxGlyph x={8} y={22} />
        <CartonBoxGlyph x={36} y={22} />
        <CartonBoxGlyph x={22} y={2} danger={isConflict} />
        <rect
          x="62"
          y="4"
          width="26"
          height="14"
          rx="4"
          fill={isConflict ? '#FDF2F0' : '#F3F0E8'}
          stroke={isConflict ? '#B8352B' : '#BFB8A9'}
          strokeWidth="0.9"
        />
        <text
          x="75"
          y="14"
          textAnchor="middle"
          fontSize="8.5"
          fontWeight="600"
          fontFamily="var(--sans)"
          fill={isConflict ? '#B8352B' : '#1F211C'}
        >
          ×{cartonCount}
        </text>
      </>
    );
  };

  const topDimSpanW = isRound ? drawD : drawW;
  const topDimX1 = centerX - topDimSpanW / 2;
  const topDimX2 = centerX + topDimSpanW / 2;
  const topLabelWidth = Math.max(30, lText.length * 6.5 + 12);

  return (
    <div className="relative w-full bg-[#FFFDF7]">
      <svg
        viewBox="0 0 300 168"
        className={
          heroMode
            ? 'block h-[220px] w-full sm:h-[260px]'
            : compact
              ? 'block h-[136px] w-full'
              : 'block h-[168px] w-full'
        }
        role="img"
        aria-label={`${master.designNameZh} ${CATEGORY_LABEL_ZH[category]}（${lText} × ${wText} × ${hText} cm，${cartonLabel}）`}
      >
        {/* Subtle technical title tag */}
        <text x="6" y="10" fontSize="7.5" fontFamily="var(--sans)" fill="#787870">
          {CATEGORY_LABEL_ZH[category]} · 单位 cm{hasThinAxis ? ' · 薄边保底加粗显示' : ''}
        </text>

        {/* Top length / diameter dimension line */}
        <line x1={topDimX1} y1="14" x2={topDimX1} y2="26" stroke="#7C5D43" strokeWidth="0.8" />
        <line x1={topDimX2} y1="14" x2={topDimX2} y2="26" stroke="#7C5D43" strokeWidth="0.8" />
        <line x1={topDimX1 + 2} y1="19.5" x2={topDimX2 - 2} y2="19.5" stroke="#7C5D43" strokeWidth="0.8" />
        <polygon points={`${topDimX1},19.5 ${topDimX1 + 3.8},17.8 ${topDimX1 + 3.8},21.2`} fill="#7C5D43" />
        <polygon points={`${topDimX2},19.5 ${topDimX2 - 3.8},17.8 ${topDimX2 - 3.8},21.2`} fill="#7C5D43" />
        <rect x={centerX - topLabelWidth / 2} y="12" width={topLabelWidth} height="13" fill="#FFFDF7" />
        <text x={centerX} y="22" textAnchor="middle" fontSize="9.8" fontFamily="var(--sans)" fill="#1F211C">
          {lText}
        </text>

        {/* Left height dimension line */}
        <line x1="12" y1={fyTop} x2="34" y2={fyTop} stroke="#7C5D43" strokeWidth="0.8" />
        <line x1="12" y1={fyBottom} x2="34" y2={fyBottom} stroke="#7C5D43" strokeWidth="0.8" />
        <line x1="22" y1={fyTop + 2} x2="22" y2={fyBottom - 2} stroke="#7C5D43" strokeWidth="0.8" />
        <polygon points={`22,${fyTop} 20.3,${fyTop + 3.8} 23.7,${fyTop + 3.8}`} fill="#7C5D43" />
        <polygon points={`22,${fyBottom} 20.3,${fyBottom - 3.8} 23.7,${fyBottom - 3.8}`} fill="#7C5D43" />
        <rect x="6" y={(fyTop + fyBottom) / 2 - 6.5} width="26" height="13" fill="#FFFDF7" />
        <text
          x="19"
          y={(fyTop + fyBottom) / 2 + 3.5}
          textAnchor="middle"
          fontSize="9.5"
          fontFamily="var(--sans)"
          fill="#1F211C"
        >
          {hText}
        </text>

        {/* Front Elevation */}
        {renderFrontElevation()}

        {/* Left depth / diameter dimension line */}
        <line x1="12" y1={pyTop} x2="34" y2={pyTop} stroke="#7C5D43" strokeWidth="0.8" />
        <line x1="12" y1={pyBottom} x2="34" y2={pyBottom} stroke="#7C5D43" strokeWidth="0.8" />
        <line x1="22" y1={pyTop + 2} x2="22" y2={pyBottom - 2} stroke="#7C5D43" strokeWidth="0.8" />
        <polygon points={`22,${pyTop} 20.3,${pyTop + 3.8} 23.7,${pyTop + 3.8}`} fill="#7C5D43" />
        <polygon points={`22,${pyBottom} 20.3,${pyBottom - 3.8} 23.7,${pyBottom - 3.8}`} fill="#7C5D43" />
        <rect x="6" y={pyCenter - 6.5} width="26" height="13" fill="#FFFDF7" />
        <text x="19" y={pyCenter + 3.5} textAnchor="middle" fontSize="9.5" fontFamily="var(--sans)" fill="#1F211C">
          {wText}
        </text>

        {/* Top Plan View */}
        {renderPlanView()}

        {/* Right Carton Stack & Inspection Zone (Exact CARTON_REGION x=196..288, y=88..112) */}
        {showCartonBadge && (
          <g transform="translate(194, 34)">
            {renderCartonGlyphs()}

            <rect
              x="2"
              y="54"
              width="92"
              height="24"
              rx="5"
              fill={isConflict ? '#FFF5F4' : isPackagingUnverified ? '#FBF4E6' : '#F3F0E8'}
              stroke={isConflict ? '#B8352B' : isPackagingUnverified ? '#D5B076' : '#BFB8A9'}
              strokeWidth={isConflict ? '1.5' : '1'}
            />
            <text
              x="48"
              y="70"
              textAnchor="middle"
              fontSize="11.2"
              fontFamily="var(--sans)"
              fontWeight="600"
              fill={isConflict ? '#B8352B' : isPackagingUnverified ? '#7A480E' : '#1F211C'}
            >
              {cartonLabel}
            </text>

            {isConflict ? (
              <g>
                <text x="2" y="93" fontSize="9.2" fontWeight="600" fill="#B8352B">
                  EDGE-01 图片 {specImage.observedCartonCount} 箱 ≠
                </text>
                <text x="2" y="106" fontSize="9.2" fontWeight="600" fill="#B8352B">
                  主档 {master.cartons.length} 箱 · 待复审
                </text>
              </g>
            ) : isPackagingUnverified ? (
              <g>
                <text x="48" y="92" textAnchor="middle" fontSize="8.5" fontWeight="600" fill="#9A5B13">
                  原册未标包装
                </text>
                <text x="48" y="104" textAnchor="middle" fontSize="8" fill="#787870">
                  估测值 · 待物流补测
                </text>
              </g>
            ) : (
              <text x="48" y="92" textAnchor="middle" fontSize="8.5" fill="#5C5E55">
                {master.detachableLegs && master.cartons.length > 1 ? '拆腿分箱 · 已核实' : '包装规格已核实'}
              </text>
            )}
          </g>
        )}
      </svg>
    </div>
  );
};
