import React, { useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { MARKET_META, MARKETS } from '../../shared/engine';
import type {
  FurnitureMaster,
  Market,
  MarketGateEvaluation,
  MarketListing,
  RegionalService,
} from '../../shared/types';
import { SpecSheetPreviewSvg } from './SpecSheetPreviewSvg';

interface FourMarketMatrixProps {
  readonly master: FurnitureMaster;
  readonly services: Record<Market, RegionalService>;
  readonly listings: Record<Market, MarketListing>;
  readonly evaluations: Record<Market, MarketGateEvaluation>;
  readonly baselineDigests: Record<Market, string>;
  readonly onSelectSingleMarket: (market: Market) => void;
  readonly onRestoreMarket: (market: Market) => void;
}

const MARKET_HEADER_LABEL: Record<Market, string> = {
  CN: '中国 CN',
  SG: '新加坡 SG',
  TH: 'ไทย TH',
  MY: 'Malaysia MY',
};

const MATERIAL_CLEAN_LABEL: Record<Market, string> = {
  CN: '橡木贴面',
  SG: 'Oak Veneer',
  TH: 'ไม้วีเนียร์โอ๊ค',
  MY: 'Venir Oak',
};

const CARTON_CLEAN_LABEL: Record<Market, (n: number) => string> = {
  CN: (n) => `${n} 箱`,
  SG: (n) => `${n} cartons`,
  TH: (n) => `${n} กล่อง`,
  MY: (n) => `${n} cartons`,
};

/**
 * 4-Market Side-by-Side Reconciliation Matrix
 * Matches approved comp `v2_four_market_tamper.png` on Desktop and provides smooth tab/card focus on Mobile.
 */
export const FourMarketMatrix: React.FC<FourMarketMatrixProps> = ({
  master,
  services,
  listings,
  evaluations,
  baselineDigests,
  onSelectSingleMarket,
  onRestoreMarket,
}) => {
  const [mobileFocusMarket, setMobileFocusMarket] = useState<Market>('SG');
  const fmtCm = (mm: number) => Math.round(mm / 10);
  const dimClean = `${fmtCm(master.finished.lengthMm)} × ${fmtCm(master.finished.widthMm)} × ${fmtCm(master.finished.heightMm)} cm`;

  const renderColumn = (mkt: Market, idx: number, mobileSingle = false) => {
    const listing = listings[mkt];
    const service = services[mkt];
    const ev = evaluations[mkt];
    const blockIssues = ev.issues.filter((i) => i.severity === 'BLOCK');
    const digestUnchanged = ev.projectionDigest === baselineDigests[mkt];

    const titleIssues = blockIssues.filter((i) => i.field === 'title');
    const specIssues = blockIssues.filter((i) => i.field === 'specText');
    const hintIssues = blockIssues.filter(
      (i) => i.field === 'purchaseHint' || i.field === 'service',
    );

    return (
      <div
        key={mkt}
        className={`flex flex-col justify-between bg-white ${
          !mobileSingle && idx > 0 ? 'border-t border-[#DDDFDC] md:border-l xl:border-t-0' : ''
        }`}
      >
        <div>
          {/* Column Header */}
          <div className="flex items-center justify-between border-b border-[#E1E3E0] px-4 py-3">
            <h3 className="text-[16px] font-bold text-[#141615]">{MARKET_HEADER_LABEL[mkt]}</h3>
            <span className="font-mono-tech text-[12px] text-[#525854]">{service.priceDisplay}</span>
          </div>

          {/* Product Photo + Localized Title */}
          <div className="border-b border-[#E1E3E0] p-4">
            <img
              src={master.heroImage}
              alt={listing.title}
              className="block h-[142px] w-full object-cover"
            />

            <div
              className={`mt-3 ${
                titleIssues.length > 0
                  ? 'border-[1.5px] border-[#C2362B] bg-[#FFF8F7] px-2.5 py-1.5'
                  : ''
              }`}
            >
              <div className="text-[15px] leading-snug font-bold text-[#141615]">
                {listing.title}
              </div>
            </div>
            {titleIssues.map((iss) => (
              <div key={iss.id} className="mt-1.5 text-[12px] font-medium text-[#C2362B]">
                {iss.ruleTag} · {iss.messageZh}（退回 {iss.owner}）
              </div>
            ))}
          </div>

          {/* Orthographic CAD Furniture + Carton Inspection Diagram (Matches v2_four_market_tamper.png) */}
          <div className="border-b border-[#E1E3E0] px-2 py-2">
            <SpecSheetPreviewSvg master={master} specImage={listing.specImage} compact />
          </div>

          {/* Aligned Comparison Rows with `= 主档` pills */}
          <div className="divide-y divide-[#ECEEEB] px-4 text-[12.5px]">
            <div className="flex items-center justify-between gap-2 py-2.5">
              <span className="w-12 shrink-0 font-semibold text-[#141615]">尺寸</span>
              <span className="font-mono-tech min-w-0 flex-1 truncate text-[#141615]">
                {specIssues.length > 0 ? listing.specText : dimClean}
              </span>
              {specIssues.length === 0 ? (
                <span className="shrink-0 bg-[#F0F2EF] px-1.5 py-0.5 text-[11px] text-[#525854]">
                  = 主档
                </span>
              ) : (
                <span className="font-mono-tech shrink-0 bg-[#FDECEB] px-1.5 py-0.5 text-[11px] font-semibold text-[#C2362B]">
                  {specIssues[0]!.ruleTag}
                </span>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 py-2.5">
              <span className="w-12 shrink-0 font-semibold text-[#141615]">材质</span>
              <span className="min-w-0 flex-1 truncate text-[#141615]">
                {titleIssues.length > 0
                  ? titleIssues[0]!.ruleTag === 'MAT-02'
                    ? '桌腿实木 (缺证据)'
                    : 'Solid Oak (篡改)'
                  : MATERIAL_CLEAN_LABEL[mkt]}
              </span>
              {titleIssues.length === 0 ? (
                <span className="shrink-0 bg-[#F0F2EF] px-1.5 py-0.5 text-[11px] text-[#525854]">
                  = 主档
                </span>
              ) : (
                <span className="font-mono-tech shrink-0 bg-[#FDECEB] px-1.5 py-0.5 text-[11px] font-semibold text-[#C2362B]">
                  {titleIssues[0]!.ruleTag}
                </span>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 py-2.5">
              <span className="w-12 shrink-0 font-semibold text-[#141615]">包装</span>
              <span className="font-mono-tech min-w-0 flex-1 truncate text-[#141615]">
                {CARTON_CLEAN_LABEL[mkt](listing.specImage.observedCartonCount)}
              </span>
              {listing.specImage.observedCartonCount === master.cartons.length ? (
                <span className="shrink-0 bg-[#F0F2EF] px-1.5 py-0.5 text-[11px] text-[#525854]">
                  = 主档
                </span>
              ) : (
                <span className="font-mono-tech shrink-0 bg-[#FDECEB] px-1.5 py-0.5 text-[11px] font-semibold text-[#C2362B]">
                  EDGE-01
                </span>
              )}
            </div>

            <div className="flex items-start justify-between gap-2 py-2.5">
              <span className="w-[56px] shrink-0 whitespace-nowrap font-semibold text-[#141615]">
                配送承诺
              </span>
              <span
                className={`min-w-0 flex-1 text-[12px] ${
                  hintIssues.length > 0 ? 'font-semibold text-[#C2362B]' : 'text-[#424844]'
                }`}
              >
                {ev.requiresZoneInquiry && hintIssues.length === 0 && (
                  <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-[#A86B14]" />
                )}
                {hintIssues.length > 0
                  ? `${hintIssues[0]!.ruleTag} · ${hintIssues[0]!.messageZh}`
                  : ev.requiresZoneInquiry
                    ? '配送范围待核 · 先确认收货区域'
                    : service.coverageSummaryZh}
              </span>
            </div>

            <div className="flex items-center justify-between gap-2 py-2.5">
              <span className="w-[56px] shrink-0 whitespace-nowrap font-semibold text-[#141615]">
                购买入口
              </span>
              <button
                type="button"
                onClick={() => onSelectSingleMarket(mkt)}
                className={`text-left text-[12px] font-medium ${
                  !ev.publishAllowed
                    ? 'text-[#C2362B]'
                    : 'text-[#141615] hover:text-[#23529A] hover:underline'
                }`}
              >
                {!ev.publishAllowed
                  ? '已锁死禁止购买'
                  : ev.requiresZoneInquiry
                    ? '确认区域 / 询运费 >'
                    : '立即购买 · 进入展厅 >'}
              </button>
            </div>
          </div>
        </div>

        {/* Column Footer: Δ0 Digest Proof vs Blocked + Restore */}
        <div className="flex min-h-[48px] items-center justify-between gap-2 border-t border-[#E1E3E0] bg-[#FAFBF9] px-4 py-2.5">
          {ev.publishAllowed && digestUnchanged ? (
            <span className="font-mono-tech w-full text-center text-[12px] text-[#666C68]">
              Δ0 · {ev.projectionDigest.slice(0, 4)} 未变
            </span>
          ) : (
            <>
              <span className="text-[13.5px] font-bold text-[#C2362B]">
                {ev.publishAllowed ? `已变更 · ${ev.projectionDigest.slice(0, 4)}` : '禁止上架'}
              </span>
              <button
                type="button"
                onClick={() => onRestoreMarket(mkt)}
                className="btn-press inline-flex min-h-[32px] items-center gap-1 rounded-[3px] border border-[#141615] bg-white px-2.5 text-[12px] font-medium text-[#141615]"
              >
                <RotateCcw className="h-3 w-3" />
                <span>恢复主档值</span>
              </button>
            </>
          )}
        </div>
      </div>
    );
  };

  return (
    <section aria-label="四地并排同源对比矩阵" className="min-w-0 flex-1 bg-white">
      {/* MOBILE (<768px): Quick 4-Market Switcher Strip + Focused Full-Width Card (Zero cramped columns on phone!) */}
      <div className="md:hidden">
        <div className="grid grid-cols-4 border-b border-[#DDDFDC] bg-[#F8F9F7]">
          {MARKETS.map((mkt) => {
            const ev = evaluations[mkt];
            const active = mobileFocusMarket === mkt;
            return (
              <button
                key={mkt}
                type="button"
                onClick={() => setMobileFocusMarket(mkt)}
                className={`relative flex min-h-[42px] items-center justify-center gap-1 text-[12.5px] font-medium ${
                  active
                    ? 'bg-white font-bold text-[#141615] after:absolute after:inset-x-0 after:bottom-0 after:h-[2px] after:bg-[#141615]'
                    : 'text-[#525854]'
                }`}
              >
                <span>{MARKET_META[mkt].labelZh}</span>
                <span
                  className={`font-mono-tech text-[11px] ${
                    !ev.publishAllowed
                      ? 'font-bold text-[#C2362B]'
                      : ev.requiresZoneInquiry
                        ? 'text-[#A86B14]'
                        : 'text-[#1E3F2B]'
                  }`}
                >
                  {!ev.publishAllowed ? '✕' : ev.requiresZoneInquiry ? '◐' : '●'}
                </span>
              </button>
            );
          })}
        </div>
        {renderColumn(mobileFocusMarket, 0, true)}
      </div>

      {/* TABLET & DESKTOP (>=768px): 2x2 / 4-Column Flush Architectural Matrix */}
      <div className="hidden border-b border-[#DDDFDC] md:grid md:grid-cols-2 xl:grid-cols-4">
        {MARKETS.map((mkt, idx) => renderColumn(mkt, idx, false))}
      </div>
    </section>
  );
};
