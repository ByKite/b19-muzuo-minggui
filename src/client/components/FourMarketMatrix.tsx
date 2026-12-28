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
 * 4-Market Side-by-Side Reconciliation Matrix (MUYE Editorial Paper & Hairline Grid)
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
        className={`flex flex-col justify-between bg-[#FFFDF7] ${
          !mobileSingle && idx > 0 ? 'border-t border-[#D6D0C3] md:border-l xl:border-t-0' : ''
        }`}
      >
        <div>
          {/* Column Header */}
          <div className="flex items-center justify-between border-b border-[#D6D0C3] bg-[#F3F0E8]/60 px-4 py-3">
            <h3 className="font-serif-muye m-0 text-[16px] font-semibold text-[#1F211C]">
              {MARKET_HEADER_LABEL[mkt]}
            </h3>
            <span className="font-mono-tech text-[12.5px] font-medium text-[#7C5D43]">
              {service.priceDisplay}
            </span>
          </div>

          {/* Product Photo + Localized Title */}
          <div className="border-b border-[#DFD9CC] p-4">
            <img
              src={master.heroImage}
              alt={listing.title}
              className="block h-[142px] w-full border border-[#DFD9CC] object-cover"
            />

            <div
              className={`mt-3 min-h-[42px] ${
                titleIssues.length > 0
                  ? 'border-[1.5px] border-[#B8352B] bg-[#FDF2F0] px-2.5 py-1.5'
                  : ''
              }`}
            >
              <div className="font-serif-muye text-[15px] leading-snug font-semibold text-[#1F211C]">
                {listing.title}
              </div>
            </div>
            {titleIssues.map((iss) => (
              <div key={iss.id} className="mt-1.5 text-[12px] font-medium text-[#B8352B]">
                {iss.ruleTag} · {iss.messageZh}（退回 {iss.owner}）
              </div>
            ))}
          </div>

          {/* Orthographic CAD Furniture + Carton Inspection Diagram */}
          <div className="border-b border-[#DFD9CC] px-2 py-2">
            <SpecSheetPreviewSvg master={master} specImage={listing.specImage} compact />
          </div>

          {/* Aligned Comparison Rows with `= 主档` indicators */}
          <div className="divide-y divide-[#E8E3D8] px-4 text-[12.5px]">
            <div className="flex items-center justify-between gap-2 py-2.5">
              <span className="w-12 shrink-0 font-medium text-[#5C5E55]">尺寸</span>
              <span className="font-mono-tech min-w-0 flex-1 truncate text-[#1F211C]">
                {specIssues.length > 0 ? listing.specText : dimClean}
              </span>
              {specIssues.length === 0 ? (
                <span className="shrink-0 bg-[#F3F0E8] px-1.5 py-0.5 text-[11px] text-[#5C5E55]">
                  = 主档
                </span>
              ) : (
                <span className="font-mono-tech shrink-0 bg-[#F9E4E1] px-1.5 py-0.5 text-[11px] font-semibold text-[#B8352B]">
                  {specIssues[0]!.ruleTag}
                </span>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 py-2.5">
              <span className="w-12 shrink-0 font-medium text-[#5C5E55]">材质</span>
              <span className="min-w-0 flex-1 truncate text-[#1F211C]">
                {titleIssues.length > 0
                  ? titleIssues[0]!.ruleTag === 'MAT-02'
                    ? '桌腿实木 (缺证据)'
                    : 'Solid Oak (篡改)'
                  : MATERIAL_CLEAN_LABEL[mkt]}
              </span>
              {titleIssues.length === 0 ? (
                <span className="shrink-0 bg-[#F3F0E8] px-1.5 py-0.5 text-[11px] text-[#5C5E55]">
                  = 主档
                </span>
              ) : (
                <span className="font-mono-tech shrink-0 bg-[#F9E4E1] px-1.5 py-0.5 text-[11px] font-semibold text-[#B8352B]">
                  {titleIssues[0]!.ruleTag}
                </span>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 py-2.5">
              <span className="w-12 shrink-0 font-medium text-[#5C5E55]">包装</span>
              <span className="font-mono-tech min-w-0 flex-1 truncate text-[#1F211C]">
                {CARTON_CLEAN_LABEL[mkt](listing.specImage.observedCartonCount)}
              </span>
              {listing.specImage.observedCartonCount === master.cartons.length ? (
                <span className="shrink-0 bg-[#F3F0E8] px-1.5 py-0.5 text-[11px] text-[#5C5E55]">
                  = 主档
                </span>
              ) : (
                <span className="font-mono-tech shrink-0 bg-[#F9E4E1] px-1.5 py-0.5 text-[11px] font-semibold text-[#B8352B]">
                  EDGE-01
                </span>
              )}
            </div>

            <div className="flex items-start justify-between gap-2 py-2.5">
              <span className="w-[56px] shrink-0 font-medium whitespace-nowrap text-[#5C5E55]">
                配送承诺
              </span>
              <span
                className={`min-w-0 flex-1 text-[12px] ${
                  hintIssues.length > 0 ? 'font-semibold text-[#B8352B]' : 'text-[#1F211C]'
                }`}
              >
                {ev.requiresZoneInquiry && hintIssues.length === 0 && (
                  <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-[#9A5B13]" />
                )}
                {hintIssues.length > 0
                  ? `${hintIssues[0]!.ruleTag} · ${hintIssues[0]!.messageZh}`
                  : ev.requiresZoneInquiry
                    ? '配送范围待核 · 先确认收货区域'
                    : service.coverageSummaryZh}
              </span>
            </div>

            <div className="flex items-center justify-between gap-2 py-2.5">
              <span className="w-[56px] shrink-0 font-medium whitespace-nowrap text-[#5C5E55]">
                购买入口
              </span>
              <button
                type="button"
                onClick={() => onSelectSingleMarket(mkt)}
                className={`min-h-[30px] text-left text-[12px] font-medium ${
                  !ev.publishAllowed
                    ? 'text-[#B8352B]'
                    : 'text-[#1F2A22] hover:text-[#7C5D43] hover:underline'
                }`}
              >
                {!ev.publishAllowed
                  ? '已锁死禁止购买'
                  : ev.requiresZoneInquiry
                    ? '确认区域 / 询运费 →'
                    : '进入展厅查看 →'}
              </button>
            </div>
          </div>
        </div>

        {/* Column Footer: Δ0 Digest Proof vs Blocked + Restore */}
        <div className="flex min-h-[48px] items-center justify-between gap-2 border-t border-[#D6D0C3] bg-[#F3F0E8]/75 px-4 py-2.5">
          {ev.publishAllowed && digestUnchanged ? (
            <span className="font-mono-tech w-full text-center text-[12px] text-[#5C5E55]">
              Δ0 · {ev.projectionDigest.slice(0, 4)} 未变
            </span>
          ) : (
            <>
              <span className="text-[13px] font-semibold text-[#B8352B]">
                {ev.publishAllowed ? `已变更 · ${ev.projectionDigest.slice(0, 4)}` : '禁止上架'}
              </span>
              <button
                type="button"
                onClick={() => onRestoreMarket(mkt)}
                className="btn-press inline-flex min-h-[34px] items-center gap-1 border border-[#1F211C] bg-[#FFFDF7] px-2.5 text-[12px] font-medium text-[#1F211C]"
              >
                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                <span>恢复主档值</span>
              </button>
            </>
          )}
        </div>
      </div>
    );
  };

  return (
    <main
      role="tabpanel"
      aria-label="四地并排同源对比矩阵"
      className="min-w-0 flex-1 bg-[#F3F0E8]"
    >
      {/* MOBILE (<768px): Quick 4-Market Switcher Strip + Focused Full-Width Card */}
      <div className="md:hidden">
        <div className="grid grid-cols-4 border-b border-[#D6D0C3] bg-[#E8E3D8]/70">
          {MARKETS.map((mkt) => {
            const ev = evaluations[mkt];
            const active = mobileFocusMarket === mkt;
            return (
              <button
                key={mkt}
                type="button"
                onClick={() => setMobileFocusMarket(mkt)}
                className={`relative flex min-h-[44px] items-center justify-center gap-1 text-[13px] font-medium ${
                  active
                    ? 'bg-[#FFFDF7] font-semibold text-[#1F211C] after:absolute after:inset-x-0 after:bottom-0 after:border-b-[2.5px] after:border-[#1F2A22]'
                    : 'text-[#5C5E55]'
                }`}
              >
                <span>{MARKET_META[mkt].labelZh}</span>
                <span
                  aria-hidden="true"
                  className={`inline-block h-1.5 w-1.5 rounded-full ${
                    !ev.publishAllowed
                      ? 'bg-[#B8352B]'
                      : ev.requiresZoneInquiry
                        ? 'bg-[#9A5B13]'
                        : 'bg-[#23533A]'
                  }`}
                />
              </button>
            );
          })}
        </div>
        {renderColumn(mobileFocusMarket, 0, true)}
      </div>

      {/* TABLET & DESKTOP (>=768px): 2x2 / 4-Column Flush Architectural Matrix */}
      <div className="hidden border-b border-[#D6D0C3] md:grid md:grid-cols-2 xl:grid-cols-4">
        {MARKETS.map((mkt, idx) => renderColumn(mkt, idx, false))}
      </div>
    </main>
  );
};
