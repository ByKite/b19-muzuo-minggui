import React, { useEffect, useState } from 'react';

interface LeaderLineSegment {
  readonly key: string;
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
  readonly midX: number;
  readonly straight: boolean;
  readonly active: boolean;
}

interface LeaderLinesOverlayProps {
  readonly visible: boolean;
  readonly highlightedField: string | null;
  readonly depKey: string;
}

const TRACKED_FIELDS = ['finished', 'materials', 'cartons', 'service'] as const;

export const LeaderLinesOverlay: React.FC<LeaderLinesOverlayProps> = ({
  visible,
  highlightedField,
  depKey,
}) => {
  const [segments, setSegments] = useState<readonly LeaderLineSegment[]>([]);

  useEffect(() => {
    if (!visible && !highlightedField) {
      setSegments([]);
      return;
    }

    const compute = () => {
      if (window.innerWidth < 1024) {
        setSegments([]);
        return;
      }
      const next: LeaderLineSegment[] = [];
      // Default clean mode shows the signature dimension leader line (`finished`) as in v2_showroom_fit_pass.png;
      // hovering any field traces that specific field.
      const fieldsToShow = highlightedField
        ? [highlightedField]
        : visible
          ? ['finished']
          : [];

      for (const field of fieldsToShow) {
        if (!TRACKED_FIELDS.includes(field as (typeof TRACKED_FIELDS)[number])) continue;
        const src = document.querySelector<HTMLElement>(`[data-ssot-anchor="${field}"]`);
        const dst = document.querySelector<HTMLElement>(`[data-claim-anchor="${field}"]`);
        if (!src || !dst) continue;
        const sRect = src.getBoundingClientRect();
        const dRect = dst.getBoundingClientRect();
        if (sRect.width === 0 || dRect.width === 0) continue;
        if (sRect.bottom < 48 || sRect.top > window.innerHeight - 40) continue;
        if (dRect.bottom < 48 || dRect.top > window.innerHeight - 40) continue;

        const x1 = sRect.right - 14;
        const y1 = sRect.top + sRect.height * 0.5;
        const x2 = dRect.left - 6;
        const y2 = dRect.top + dRect.height * 0.5;
        if (x2 <= x1 + 20) continue;

        const straight = Math.abs(y1 - y2) <= 26;
        next.push({
          key: field,
          x1,
          y1: straight ? (y1 + y2) / 2 : y1,
          x2,
          y2: straight ? (y1 + y2) / 2 : y2,
          midX: Math.round(x1 + 28),
          straight,
          active: highlightedField === field,
        });
      }
      setSegments(next);
    };

    compute();
    window.addEventListener('resize', compute);
    window.addEventListener('scroll', compute, true);
    return () => {
      window.removeEventListener('resize', compute);
      window.removeEventListener('scroll', compute, true);
    };
  }, [visible, highlightedField, depKey]);

  if (segments.length === 0) return null;

  return (
    <div className="pointer-events-none fixed inset-0 z-20" aria-hidden="true">
      {segments.map((seg) => {
        const pad = 10;
        const minX = Math.min(seg.x1, seg.x2) - pad;
        const minY = Math.min(seg.y1, seg.y2) - pad;
        const width = Math.max(24, Math.abs(seg.x2 - seg.x1) + pad * 2);
        const height = Math.max(20, Math.abs(seg.y2 - seg.y1) + pad * 2);
        const lx1 = seg.x1 - minX;
        const ly1 = seg.y1 - minY;
        const lx2 = seg.x2 - minX;
        const ly2 = seg.y2 - minY;
        const lMidX = seg.midX - minX;
        const d = seg.straight
          ? `M ${lx1} ${ly1} L ${lx2} ${ly2}`
          : `M ${lx1} ${ly1} L ${lMidX} ${ly1} L ${lMidX} ${ly2} L ${lx2} ${ly2}`;

        return (
          <svg
            key={seg.key}
            style={{ left: minX, top: minY, width, height }}
            className="fixed overflow-visible"
          >
            <g opacity={seg.active ? 0.96 : 0.84}>
              <path
                d={d}
                fill="none"
                stroke="#23529A"
                strokeWidth="1.35"
                strokeDasharray="5 3.5"
              />
              <polyline
                points={`${lx1 + 6},${ly1 - 3.5} ${lx1},${ly1} ${lx1 + 6},${ly1 + 3.5}`}
                fill="none"
                stroke="#23529A"
                strokeWidth="1.4"
              />
            </g>
          </svg>
        );
      })}
    </div>
  );
};
