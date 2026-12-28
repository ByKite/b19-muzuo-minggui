import React from 'react';
import type { FurnitureMaster, SpecImageAsset } from '../../shared/types';

interface SpecSheetPreviewSvgProps {
  readonly master: FurnitureMaster;
  readonly specImage: SpecImageAsset;
  readonly compact?: boolean;
  readonly showCartonBadge?: boolean;
}

/**
 * Orthographic CAD Furniture Front Elevation + Top Plan + Carton Stack Diagram
 * Matches approved comp `v2_four_market_tamper.png`.
 */
export const SpecSheetPreviewSvg: React.FC<SpecSheetPreviewSvgProps> = ({
  master,
  specImage,
  compact = false,
  showCartonBadge = true,
}) => {
  const isConflict = specImage.observedCartonCount !== master.cartons.length;
  const lCm = Math.round(master.finished.lengthMm / 10);
  const wCm = Math.round(master.finished.widthMm / 10);
  const hCm = Math.round(master.finished.heightMm / 10);

  // Proportional width for 140 / 180 / 240 cm tables inside CAD viewport
  const tableW = master.finished.lengthMm >= 2200 ? 154 : master.finished.lengthMm >= 1700 ? 140 : 128;
  const ox = isConflict || showCartonBadge ? 42 : 58;

  return (
    <div className="relative w-full bg-white">
      <svg
        viewBox="0 0 300 168"
        className={compact ? 'block h-[136px] w-full' : 'block h-[162px] w-full'}
        role="img"
        aria-label={specImage.labelZh}
      >
        {/* Top length dimension line (e.g. 140) */}
        <line x1={ox} y1="14" x2={ox} y2="28" stroke="#525854" strokeWidth="0.8" />
        <line x1={ox + tableW} y1="14" x2={ox + tableW} y2="28" stroke="#525854" strokeWidth="0.8" />
        <line x1={ox + 2} y1="20" x2={ox + tableW - 2} y2="20" stroke="#525854" strokeWidth="0.8" />
        <polygon points={`${ox},20 ${ox + 4},18.2 ${ox + 4},21.8`} fill="#525854" />
        <polygon points={`${ox + tableW},20 ${ox + tableW - 4},18.2 ${ox + tableW - 4},21.8`} fill="#525854" />
        <rect x={ox + tableW / 2 - 14} y="12" width="28" height="13" fill="#FFFFFF" />
        <text
          x={ox + tableW / 2}
          y="22"
          textAnchor="middle"
          fontSize="10.5"
          fontFamily="var(--font-mono)"
          fill="#141615"
        >
          {lCm}
        </text>

        {/* Left height dimension line (75) */}
        <line x1="16" y1="30" x2="34" y2="30" stroke="#525854" strokeWidth="0.8" />
        <line x1="16" y1="80" x2="34" y2="80" stroke="#525854" strokeWidth="0.8" />
        <line x1="24" y1="32" x2="24" y2="78" stroke="#525854" strokeWidth="0.8" />
        <polygon points="24,30 22.3,34 25.7,34" fill="#525854" />
        <polygon points="24,80 22.3,76 25.7,76" fill="#525854" />
        <rect x="11" y="48" width="22" height="13" fill="#FFFFFF" />
        <text x="22" y="58" textAnchor="middle" fontSize="10" fontFamily="var(--font-mono)" fill="#141615">
          {hCm}
        </text>

        {/* Front Elevation of Table */}
        <rect x={ox} y="30" width={tableW} height="4.5" fill="#FFFFFF" stroke="#141615" strokeWidth="1.2" />
        <rect x={ox + 7} y="34.5" width={tableW - 14} height="3.5" fill="#FFFFFF" stroke="#141615" strokeWidth="0.9" />
        {/* Left & Right Tapered/Panel Legs */}
        <polygon
          points={`${ox + 5},34.5 ${ox + 10},34.5 ${ox + 8.8},80 ${ox + 5.8},80`}
          fill="#FFFFFF"
          stroke="#141615"
          strokeWidth="1.1"
        />
        <polygon
          points={`${ox + tableW - 10},34.5 ${ox + tableW - 5},34.5 ${ox + tableW - 5.8},80 ${ox + tableW - 8.8},80`}
          fill="#FFFFFF"
          stroke="#141615"
          strokeWidth="1.1"
        />

        {/* Left depth dimension line (80) */}
        <line x1="16" y1="96" x2="34" y2="96" stroke="#525854" strokeWidth="0.8" />
        <line x1="16" y1="154" x2="34" y2="154" stroke="#525854" strokeWidth="0.8" />
        <line x1="24" y1="98" x2="24" y2="152" stroke="#525854" strokeWidth="0.8" />
        <polygon points="24,96 22.3,100 25.7,100" fill="#525854" />
        <polygon points="24,154 22.3,150 25.7,150" fill="#525854" />
        <rect x="11" y="119" width="22" height="13" fill="#FFFFFF" />
        <text x="22" y="129" textAnchor="middle" fontSize="10" fontFamily="var(--font-mono)" fill="#141615">
          {wCm}
        </text>

        {/* Top Plan View of Table */}
        <rect x={ox} y="96" width={tableW} height="58" fill="#FFFFFF" stroke="#141615" strokeWidth="1.2" />
        <rect
          x={ox + 3}
          y="99"
          width={tableW - 6}
          height="52"
          fill="none"
          stroke="#525854"
          strokeWidth="0.6"
        />
        <line
          x1={ox + 3}
          y1="125"
          x2={ox + tableW - 3}
          y2="125"
          stroke="#707672"
          strokeWidth="0.7"
          strokeDasharray="3 2.5"
        />
        <line
          x1={ox + tableW / 2}
          y1="99"
          x2={ox + tableW / 2}
          y2="151"
          stroke="#707672"
          strokeWidth="0.7"
          strokeDasharray="3 2.5"
        />
        {/* 4 corner leg joinery marks */}
        <rect x={ox + 6} y="102" width="4" height="4" fill="none" stroke="#141615" strokeWidth="0.9" />
        <rect x={ox + tableW - 10} y="102" width="4" height="4" fill="none" stroke="#141615" strokeWidth="0.9" />
        <rect x={ox + 6} y="144" width="4" height="4" fill="none" stroke="#141615" strokeWidth="0.9" />
        <rect x={ox + tableW - 10} y="144" width="4" height="4" fill="none" stroke="#141615" strokeWidth="0.9" />

        {/* Right Carton Stack & Inspection Zone */}
        {showCartonBadge && (
          <g transform="translate(194, 34)">
            {/* Draw 2 cartons normally, or 3 stacked isometric cartons when tampered */}
            {/* Bottom-left cube */}
            <g transform="translate(8, 22)">
              <rect x="0" y="7" width="22" height="16" fill="#FFFFFF" stroke="#141615" strokeWidth="1.1" />
              <polygon points="0,7 7,0 29,0 22,7" fill="#F4F5F3" stroke="#141615" strokeWidth="1.1" />
              <polygon points="22,7 29,0 29,16 22,23" fill="#EAECE9" stroke="#141615" strokeWidth="1.1" />
            </g>
            {/* Bottom-right cube */}
            <g transform="translate(36, 22)">
              <rect x="0" y="7" width="22" height="16" fill="#FFFFFF" stroke="#141615" strokeWidth="1.1" />
              <polygon points="0,7 7,0 29,0 22,7" fill="#F4F5F3" stroke="#141615" strokeWidth="1.1" />
              <polygon points="22,7 29,0 29,16 22,23" fill="#EAECE9" stroke="#141615" strokeWidth="1.1" />
            </g>
            {/* Extra 3rd top cube when tampered (3 Cartons) */}
            {isConflict && (
              <g transform="translate(22, 2)">
                <rect x="0" y="7" width="22" height="16" fill="#FFF5F4" stroke="#C2362B" strokeWidth="1.2" />
                <polygon points="0,7 7,0 29,0 22,7" fill="#FDECEB" stroke="#C2362B" strokeWidth="1.2" />
                <polygon points="22,7 29,0 29,16 22,23" fill="#FADCD9" stroke="#C2362B" strokeWidth="1.2" />
              </g>
            )}

            {/* Carton Count Callout Box */}
            <rect
              x="2"
              y="54"
              width="92"
              height="24"
              rx="2"
              fill={isConflict ? '#FFF5F4' : '#F4F5F3'}
              stroke={isConflict ? '#C2362B' : '#C5C9C4'}
              strokeWidth={isConflict ? '1.5' : '1'}
            />
            <text
              x="48"
              y="70"
              textAnchor="middle"
              fontSize="11.5"
              fontFamily="var(--font-mono)"
              fontWeight="600"
              fill={isConflict ? '#C2362B' : '#141615'}
            >
              {specImage.observedCartonCount} Cartons
            </text>

            {isConflict && (
              <g>
                <text x="2" y="93" fontSize="9.5" fontWeight="600" fill="#C2362B">
                  EDGE-01 图片 {specImage.observedCartonCount} 箱 ≠
                </text>
                <text x="2" y="106" fontSize="9.5" fontWeight="600" fill="#C2362B">
                  主档 {master.cartons.length} 箱 · 待重审
                </text>
              </g>
            )}
          </g>
        )}
      </svg>
    </div>
  );
};
