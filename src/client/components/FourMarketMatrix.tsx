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
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { SegmentedControl } from './ui/segmented-control';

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
          <div className="flex items-center justify-between border-b border-[#EAE5D9] bg-[#FAF7F0] px-4 py-3">
            <h3 className="font-serif-muye m-0 text-[15.5px] font-semibold text-[#1F211C]">
              {MARKET_HEADER_LABEL[mkt]}
            </h3>
            <span className="font-mono-tech text-[12.5px] font-medium text-[#7C5D43]">
              {service.priceDisplay}
            </span>
          </div>

          {/* Product Photo + Localized Title */}
          <div className="border-b border-[#EAE5D9] p-4">
            <img
              src={master.heroImage}
              alt={listing.title}
              className="block h-[138px] w-full rounded-[var(--radius-md)] border border-[#E2DCCF] object-cover"
            />

            <div
              className={`mt-3 min-h-[42px] ${
                titleIssues.length > 0
                  ? 'rounded-[var(--radius-md)] border border-[#B8352B]/70 bg-[#FDF2F0] px-2.5 py-1.5'
                  : ''
              }`}
            >
              <div className="font-serif-muye text-[14.5px] leading-snug font-semibold text-[#1F211C]">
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
          <div className="border-b border-[#EAE5D9] px-2 py-2">
            <SpecSheetPreviewSvg master={master} specImage={listing.specImage} compact />
          </div>

          {/* Aligned Comparison Rows */}
          <div className="divide-y divide-[#EAE5D9] px-4 text-[12.5px]">
            <div className="flex items-center justify-between gap-2 py-2.5">
              <span className="w-12 shrink-0 font-medium text-[#6B6B63]">尺寸</span>
              <span className="font-mono-tech min-w-0 flex-1 truncate text-[#1F211C]">
                {specIssues.length > 0 ? listing.specText : dimClean}
              </span>
              {specIssues.length === 0 ? (
                <Badge tone="neutral">= 主档</Badge>
              ) : (
                <Badge tone="danger" className="font-mono-tech font-semibold">
                  {specIssues[0]!.ruleTag}
                </Badge>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 py-2.5">
              <span className="w-12 shrink-0 font-medium text-[#6B6B63]">材质</span>
              <span className="min-w-0 flex-1 truncate text-[#1F211C]">
                {titleIssues.length > 0
                  ? titleIssues[0]!.ruleTag === 'MAT-02'
                    ? '桌腿实木 (缺证据)'
                    : 'Solid Oak (篡改)'
                  : MATERIAL_CLEAN_LABEL[mkt]}
              </span>
              {titleIssues.length === 0 ? (
                <Badge tone="neutral">= 主档</Badge>
              ) : (
                <Badge tone="danger" className="font-mono-tech font-semibold">
                  {titleIssues[0]!.ruleTag}
                </Badge>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 py-2.5">
              <span className="w-12 shrink-0 font-medium text-[#6B6B63]">包装</span>
              <span className="font-mono-tech min-w-0 flex-1 truncate text-[#1F211C]">
                {CARTON_CLEAN_LABEL[mkt](listing.specImage.observedCartonCount)}
              </span>
              {listing.specImage.observedCartonCount === master.cartons.length ? (
                <Badge tone="neutral">= 主档</Badge>
              ) : (
                <Badge tone="danger" className="font-mono-tech font-semibold">
                  EDGE-01
                </Badge>
              )}
            </div>

            <div className="flex items-start justify-between gap-2 py-2.5">
              <span className="w-[56px] shrink-0 font-medium whitespace-nowrap text-[#6B6B63]">
                配送承诺
              </span>
              <span
                className={`min-w-0 flex-1 text-[12px] ${
                  hintIssues.length > 0 ? 'font-semibold text-[#B8352B]' : 'text-[#1F211C]'
                }`}
              >
                {ev.requiresZoneInquiry && hintIssues.length === 0 && (
                  <span className="mr-1.5 inline-block size-2 rounded-full bg-[#9A5B13]" />
                )}
                {hintIssues.length > 0
                  ? `${hintIssues[0]!.ruleTag} · ${hintIssues[0]!.messageZh}`
                  : ev.requiresZoneInquiry
                    ? '配送范围待核 · 先确认收货区域'
                    : service.coverageSummaryZh}
              </span>
            </div>

            <div className="flex items-center justify-between gap-2 py-2.5">
              <span className="w-[56px] shrink-0 font-medium whitespace-nowrap text-[#6B6B63]">
                购买入口
              </span>
              <button
                type="button"
                onClick={() => onSelectSingleMarket(mkt)}
                className={`min-h-[30px] rounded-[var(--radius-sm)] px-1 text-left text-[12px] font-medium ${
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
        <div className="flex min-h-[48px] items-center justify-between gap-2 border-t border-[#EAE5D9] bg-[#FAF7F0] px-4 py-2.5">
          {ev.publishAllowed && digestUnchanged ? (
            <span className="font-mono-tech w-full text-center text-[12px] text-[#5C5E55]">
              Δ0 · {ev.projectionDigest.slice(0, 4)} 未变
            </span>
          ) : (
            <>
              <span className="text-[12.5px] font-semibold text-[#B8352B]">
                {ev.publishAllowed ? `已变更 · ${ev.projectionDigest.slice(0, 4)}` : '禁止上架'}
              </span>
              <Button variant="danger" size="xs" onClick={() => onRestoreMarket(mkt)}>
                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                <span>恢复主档值</span>
              </Button>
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
      className="min-w-0 flex-1 bg-[#F3F0E8] px-4 pt-5 pb-16 sm:px-6 sm:pt-6"
    >
      <div className="mx-auto max-w-[1160px]">
        {/* MOBILE (<768px) */}
        <div className="flex flex-col gap-3 md:hidden">
          <SegmentedControl
            ariaLabel="切换对比市场"
            value={mobileFocusMarket}
            onValueChange={setMobileFocusMarket}
            fullWidth
            size="sm"
            options={MARKETS.map((mkt) => {
              const ev = evaluations[mkt];
              return {
                value: mkt,
                label: (
                  <span className="inline-flex items-center gap-1">
                    <span>{MARKET_META[mkt].labelZh}</span>
                    <span
                      aria-hidden="true"
                      className={`inline-block size-1.5 rounded-full ${
                        !ev.publishAllowed
                          ? 'bg-[#B8352B]'
                          : ev.requiresZoneInquiry
                            ? 'bg-[#9A5B13]'
                            : 'bg-[#23533A]'
                      }`}
                    />
                  </span>
                ),
              };
            })}
          />
          <div className="overflow-hidden rounded-[var(--radius-card)] border border-[#D6D0C3] shadow-[var(--shadow-xs)]">
            {renderColumn(mobileFocusMarket, 0, true)}
          </div>
        </div>

        {/* TABLET & DESKTOP (>=768px): Unified Rounded Comparison Container */}
        <div className="hidden overflow-hidden rounded-[var(--radius-card)] border border-[#D6D0C3] shadow-[var(--shadow-xs)] md:grid md:grid-cols-2 xl:grid-cols-4">
          {MARKETS.map((mkt, idx) => renderColumn(mkt, idx, false))}
        </div>
      </div>
    </main>
  );
};
