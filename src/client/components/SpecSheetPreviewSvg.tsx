import React from 'react';
import type { FurnitureMaster, SpecImageAsset } from '../../shared/types';

interface SpecSheetPreviewSvgProps {
  readonly master: FurnitureMaster;
  readonly specImage: SpecImageAsset;
  readonly compact?: boolean;
  readonly showCartonBadge?: boolean;
}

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

  const tableW = master.finished.lengthMm >= 2200 ? 154 : master.finished.lengthMm >= 1700 ? 140 : 128;
  const ox = isConflict || showCartonBadge ? 42 : 58;

  return (
    <div className="relative w-full bg-[#FFFDF7]">
      <svg
        viewBox="0 0 300 168"
        className={compact ? 'block h-[136px] w-full' : 'block h-[162px] w-full'}
        role="img"
        aria-label={specImage.labelZh}
      >
        {/* Top length dimension line */}
        <line x1={ox} y1="14" x2={ox} y2="28" stroke="#7C5D43" strokeWidth="0.8" />
        <line x1={ox + tableW} y1="14" x2={ox + tableW} y2="28" stroke="#7C5D43" strokeWidth="0.8" />
        <line x1={ox + 2} y1="20" x2={ox + tableW - 2} y2="20" stroke="#7C5D43" strokeWidth="0.8" />
        <polygon points={`${ox},20 ${ox + 4},18.2 ${ox + 4},21.8`} fill="#7C5D43" />
        <polygon points={`${ox + tableW},20 ${ox + tableW - 4},18.2 ${ox + tableW - 4},21.8`} fill="#7C5D43" />
        <rect x={ox + tableW / 2 - 14} y="12" width="28" height="13" fill="#FFFDF7" />
        <text
          x={ox + tableW / 2}
          y="22"
          textAnchor="middle"
          fontSize="10.5"
          fontFamily="var(--sans)"
          fill="#1F211C"
        >
          {lCm}
        </text>

        {/* Left height dimension line */}
        <line x1="16" y1="30" x2="34" y2="30" stroke="#7C5D43" strokeWidth="0.8" />
        <line x1="16" y1="80" x2="34" y2="80" stroke="#7C5D43" strokeWidth="0.8" />
        <line x1="24" y1="32" x2="24" y2="78" stroke="#7C5D43" strokeWidth="0.8" />
        <polygon points="24,30 22.3,34 25.7,34" fill="#7C5D43" />
        <polygon points="24,80 22.3,76 25.7,76" fill="#7C5D43" />
        <rect x="11" y="48" width="22" height="13" fill="#FFFDF7" />
        <text x="22" y="58" textAnchor="middle" fontSize="10" fontFamily="var(--sans)" fill="#1F211C">
          {hCm}
        </text>

        {/* Front Elevation of Table */}
        <rect x={ox} y="30" width={tableW} height="4.5" fill="#F3F0E8" stroke="#1F211C" strokeWidth="1.2" />
        <rect x={ox + 7} y="34.5" width={tableW - 14} height="3.5" fill="#FFFDF7" stroke="#1F211C" strokeWidth="0.9" />
        <polygon
          points={`${ox + 5},34.5 ${ox + 10},34.5 ${ox + 8.8},80 ${ox + 5.8},80`}
          fill="#F3F0E8"
          stroke="#1F211C"
          strokeWidth="1.1"
        />
        <polygon
          points={`${ox + tableW - 10},34.5 ${ox + tableW - 5},34.5 ${ox + tableW - 5.8},80 ${ox + tableW - 8.8},80`}
          fill="#F3F0E8"
          stroke="#1F211C"
          strokeWidth="1.1"
        />

        {/* Left depth dimension line */}
        <line x1="16" y1="96" x2="34" y2="96" stroke="#7C5D43" strokeWidth="0.8" />
        <line x1="16" y1="154" x2="34" y2="154" stroke="#7C5D43" strokeWidth="0.8" />
        <line x1="24" y1="98" x2="24" y2="152" stroke="#7C5D43" strokeWidth="0.8" />
        <polygon points="24,96 22.3,100 25.7,100" fill="#7C5D43" />
        <polygon points="24,154 22.3,150 25.7,150" fill="#7C5D43" />
        <rect x="11" y="119" width="22" height="13" fill="#FFFDF7" />
        <text x="22" y="129" textAnchor="middle" fontSize="10" fontFamily="var(--sans)" fill="#1F211C">
          {wCm}
        </text>

        {/* Top Plan View of Table */}
        <rect x={ox} y="96" width={tableW} height="58" fill="#FFFDF7" stroke="#1F211C" strokeWidth="1.2" />
        <rect
          x={ox + 3}
          y="99"
          width={tableW - 6}
          height="52"
          fill="none"
          stroke="#7C5D43"
          strokeWidth="0.6"
        />
        <line
          x1={ox + 3}
          y1="125"
          x2={ox + tableW - 3}
          y2="125"
          stroke="#7C5D43"
          strokeWidth="0.6"
          strokeDasharray="3 2.5"
        />
        <line
          x1={ox + tableW / 2}
          y1="99"
          x2={ox + tableW / 2}
          y2="151"
          stroke="#7C5D43"
          strokeWidth="0.6"
          strokeDasharray="3 2.5"
        />
        <rect x={ox + 6} y="102" width="4" height="4" fill="none" stroke="#1F211C" strokeWidth="0.9" />
        <rect x={ox + tableW - 10} y="102" width="4" height="4" fill="none" stroke="#1F211C" strokeWidth="0.9" />
        <rect x={ox + 6} y="144" width="4" height="4" fill="none" stroke="#1F211C" strokeWidth="0.9" />
        <rect x={ox + tableW - 10} y="144" width="4" height="4" fill="none" stroke="#1F211C" strokeWidth="0.9" />

        {/* Right Carton Stack & Inspection Zone (Exact CARTON_REGION x=196..288, y=88..112) */}
        {showCartonBadge && (
          <g transform="translate(194, 34)">
            <g transform="translate(8, 22)">
              <rect x="0" y="7" width="22" height="16" fill="#FFFDF7" stroke="#1F211C" strokeWidth="1.1" />
              <polygon points="0,7 7,0 29,0 22,7" fill="#F3F0E8" stroke="#1F211C" strokeWidth="1.1" />
              <polygon points="22,7 29,0 29,16 22,23" fill="#E8E3D8" stroke="#1F211C" strokeWidth="1.1" />
            </g>
            <g transform="translate(36, 22)">
              <rect x="0" y="7" width="22" height="16" fill="#FFFDF7" stroke="#1F211C" strokeWidth="1.1" />
              <polygon points="0,7 7,0 29,0 22,7" fill="#F3F0E8" stroke="#1F211C" strokeWidth="1.1" />
              <polygon points="22,7 29,0 29,16 22,23" fill="#E8E3D8" stroke="#1F211C" strokeWidth="1.1" />
            </g>
            {isConflict && (
              <g transform="translate(22, 2)">
                <rect x="0" y="7" width="22" height="16" fill="#FFF5F4" stroke="#B8352B" strokeWidth="1.2" />
                <polygon points="0,7 7,0 29,0 22,7" fill="#FDECEB" stroke="#B8352B" strokeWidth="1.2" />
                <polygon points="22,7 29,0 29,16 22,23" fill="#FADCD9" stroke="#B8352B" strokeWidth="1.2" />
              </g>
            )}

            <rect
              x="2"
              y="54"
              width="92"
              height="24"
              rx="5"
              fill={isConflict ? '#FFF5F4' : '#F3F0E8'}
              stroke={isConflict ? '#B8352B' : '#BFB8A9'}
              strokeWidth={isConflict ? '1.5' : '1'}
            />
            <text
              x="48"
              y="70"
              textAnchor="middle"
              fontSize="11.5"
              fontFamily="var(--sans)"
              fontWeight="600"
              fill={isConflict ? '#B8352B' : '#1F211C'}
            >
              {specImage.observedCartonCount} Cartons
            </text>

            {isConflict && (
              <g>
                <text x="2" y="93" fontSize="9.5" fontWeight="600" fill="#B8352B">
                  EDGE-01 图片 {specImage.observedCartonCount} 箱 ≠
                </text>
                <text x="2" y="106" fontSize="9.5" fontWeight="600" fill="#B8352B">
                  主档 {master.cartons.length} 箱 · 待复审
                </text>
              </g>
            )}
          </g>
        )}
      </svg>
    </div>
  );
};
