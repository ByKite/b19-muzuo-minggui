import React, { useMemo, useState } from 'react';
import { AlertTriangle, ChevronDown, Search, Sparkles, Star } from 'lucide-react';
import type { FurnitureMaster } from '../../shared/types';
import { Badge } from './ui/badge';
import { Sheet, SheetContent } from './ui/sheet';

interface CatalogPickerProps {
  readonly masters: readonly FurnitureMaster[];
  readonly activeMaster: FurnitureMaster;
  readonly onSelectSku: (sku: string) => void;
  readonly compact?: boolean;
}

const SERIES_LABELS: Record<string, string> = {
  ALL: '全部',
  AZ: '桌 AZ',
  AY: '椅 AY',
  AD: '凳 AD',
  AJ: '几 AJ',
  AS: '沙发 AS',
  AC: '床 AC',
  AG: '柜架 AG',
  APP: '软装 APP',
};

function formatMasterDim(m: FurnitureMaster): string {
  const l = Math.round(m.finished.lengthMm / 10);
  const w = Math.round(m.finished.widthMm / 10);
  const h = Math.round(m.finished.heightMm / 10);
  if (m.shape === 'ROUND' || m.shape === 'CYLINDRICAL') {
    const d = Math.round((m.diameterMm ?? m.finished.lengthMm) / 10);
    return `Φ${d} × ${h} cm`;
  }
  return `${l} × ${w} × ${h} cm`;
}

function hasBlockFlag(m: FurnitureMaster): boolean {
  return Boolean(m.catalogAuditFlags?.some((f) => f.severity === 'BLOCK'));
}

function hasAmbiguousSpecies(m: FurnitureMaster): boolean {
  return Boolean(m.catalogAuditFlags?.some((f) => f.code === 'MAT-02'));
}

export const CatalogPicker: React.FC<CatalogPickerProps> = ({
  masters,
  activeMaster,
  onSelectSku,
  compact = false,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [seriesFilter, setSeriesFilter] = useState<string>('ALL');
  const [riskFilter, setRiskFilter] = useState<'ALL' | 'BLOCK' | 'MAT02' | 'FEATURED'>('ALL');

  const seriesTabs = useMemo(() => {
    const counts = new Map<string, number>();
    for (const m of masters) {
      const code = m.seriesCode || 'OTHER';
      counts.set(code, (counts.get(code) ?? 0) + 1);
    }
    const ordered = ['AZ', 'AY', 'AD', 'AJ', 'AS', 'AC', 'AG', 'APP'].filter((c) => counts.has(c));
    for (const code of counts.keys()) {
      if (!ordered.includes(code)) ordered.push(code);
    }
    return [
      { code: 'ALL', label: `全部 (${masters.length})` },
      ...ordered.map((c) => ({
        code: c,
        label: `${SERIES_LABELS[c] ?? c} (${counts.get(c) ?? 0})`,
      })),
    ];
  }, [masters]);

  const blockCount = useMemo(() => masters.filter(hasBlockFlag).length, [masters]);
  const mat02Count = useMemo(() => masters.filter(hasAmbiguousSpecies).length, [masters]);
  const featuredCount = useMemo(() => masters.filter((m) => m.isFeatured).length, [masters]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const includeSlideTag = q.startsWith('s') || q.startsWith('p');
    const matched = masters.filter((m) => {
      if (seriesFilter !== 'ALL' && (m.seriesCode || 'OTHER') !== seriesFilter) return false;
      if (riskFilter === 'BLOCK' && !hasBlockFlag(m)) return false;
      if (riskFilter === 'MAT02' && !hasAmbiguousSpecies(m)) return false;
      if (riskFilter === 'FEATURED' && !m.isFeatured) return false;
      if (!q) return true;
      const hay = [
        m.sku,
        m.designNameZh,
        m.designNameEn,
        m.seriesNameZh ?? '',
        m.rawMaterialText ?? '',
        includeSlideTag ? (m.sourcePrintedPage ?? '') : '',
        includeSlideTag && m.sourceSlide ? `s${String(m.sourceSlide).padStart(3, '0')}` : '',
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
    if (!q) return matched;
    return [...matched].sort((a, b) => {
      const aSku = a.sku.toLowerCase().includes(q) ? 0 : 1;
      const bSku = b.sku.toLowerCase().includes(q) ? 0 : 1;
      if (aSku !== bSku) return aSku - bSku;
      const aName = a.designNameZh.toLowerCase().includes(q) ? 0 : 1;
      const bName = b.designNameZh.toLowerCase().includes(q) ? 0 : 1;
      return aName - bName;
    });
  }, [masters, query, seriesFilter, riskFilter]);

  if (masters.length === 1) {
    return (
      <div
        className={`inline-flex items-center gap-2 rounded-[var(--radius-md)] border border-[#1F2A22] bg-[#1F2A22] px-3 text-[#FFFDF7] ${
          compact ? 'h-9 text-[12.5px] font-semibold' : 'min-h-[36px] text-[13px] font-semibold'
        }`}
      >
        <span className="font-serif-muye truncate max-w-[200px] sm:max-w-[260px]">
          {activeMaster.designNameZh}
        </span>
        <span className="font-mono-tech text-[11.5px] font-normal text-[#DFDDD4]">
          {activeMaster.sku}
        </span>
      </div>
    );
  }

  if (masters.length <= 3) {
    return (
      <div className="flex flex-wrap items-center gap-1.5">
        {masters.map((m) => {
          const selected = m.sku === activeMaster.sku;
          const blocked = hasBlockFlag(m);
          return (
            <button
              key={m.sku}
              type="button"
              onClick={() => onSelectSku(m.sku)}
              className={`btn-press inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-[var(--radius-md)] border px-3 text-[13px] transition-colors ${
                selected
                  ? 'border-[#1F2A22] bg-[#1F2A22] font-semibold text-[#FFFDF7]'
                  : 'border-[#D6D0C3] bg-[#FFFDF7] font-medium text-[#3F4139] hover:border-[#9A9282]'
              }`}
            >
              <span className="font-serif-muye">{m.designNameZh}</span>
              {blocked && (
                <span
                  aria-hidden="true"
                  className="inline-block size-1.5 rounded-full bg-[#B8352B]"
                />
              )}
            </button>
          );
        })}
      </div>
    );
  }

  const activeBlocked = hasBlockFlag(activeMaster);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`切换商品目录，当前 ${activeMaster.designNameZh}，共 ${masters.length} 款`}
        className={`btn-press inline-flex max-w-full cursor-pointer items-center gap-2 rounded-[var(--radius-md)] border border-[#1F2A22] bg-[#1F2A22] px-3 text-left text-[#FFFDF7] transition-colors hover:bg-[#2A382E] ${
          compact ? 'h-9 text-[12.5px]' : 'min-h-[36px] text-[13px]'
        }`}
      >
        <span className="font-serif-muye truncate max-w-[165px] font-semibold sm:max-w-[230px]">
          {activeMaster.designNameZh}
        </span>
        <span className="font-mono-tech hidden text-[11.5px] text-[#DFDDD4] sm:inline">
          {activeMaster.sku}
        </span>
        {activeBlocked && (
          <span
            aria-label="原册存在高风险待核项"
            className="inline-flex items-center rounded bg-[#B8352B] px-1.5 py-0.5 text-[10.5px] font-semibold text-[#FFFDF7]"
          >
            待核
          </span>
        )}
        <span className="inline-flex shrink-0 items-center gap-1 rounded bg-[#FFFDF7]/14 px-1.5 py-0.5 text-[11px] font-medium text-[#F3F0E8]">
          <span>共 {masters.length} 款</span>
          <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
        </span>
      </button>

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          title={`商品主档目录（共 ${masters.length} 款）`}
          description="按系列、货号、名称或原册体检状态快速定位切换"
          widthClass="sm:max-w-[580px]"
        >
          <div className="space-y-3">
            {/* Search input */}
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search
                  className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#787870]"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  autoFocus
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="搜款名、英文名、货号或木种（如 AZ-004 / 棕悦 / Walnut / AY-001）"
                  aria-label="搜索商品目录"
                  className="w-full rounded-[var(--radius-md)] border border-[#CFC8B9] bg-[#FFFDF7] py-2 pr-3 pl-9 text-[14px] text-[#1F211C] placeholder:text-[#8E8A80] focus:border-[#1F2A22] focus:outline-none"
                />
              </div>
              {(query || riskFilter !== 'ALL' || seriesFilter !== 'ALL') && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    setRiskFilter('ALL');
                    setSeriesFilter('ALL');
                  }}
                  className="btn-press shrink-0 cursor-pointer rounded-[var(--radius-md)] border border-[#CFC8B9] bg-[#FAF8F2] px-2.5 py-2 text-[12px] font-medium text-[#545249] hover:bg-[#EFECE3]"
                >
                  清空筛选
                </button>
              )}
            </div>

            {/* Quick risk filters */}
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ['ALL', `全部 ${masters.length}`],
                  ...(blockCount > 0 ? [['BLOCK', `高风险待核 (${blockCount})`] as const] : []),
                  ...(mat02Count > 0 ? [['MAT02', `缺具体木种 (${mat02Count})`] as const] : []),
                  ...(featuredCount > 0 ? [['FEATURED', `主推款 ★ (${featuredCount})`] as const] : []),
                ] as const
              ).map(([key, label]) => {
                const active = riskFilter === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setRiskFilter(key)}
                    className={`cursor-pointer rounded-[var(--radius-sm)] border px-2.5 py-1 text-[12px] font-medium transition-colors ${
                      active
                        ? key === 'BLOCK'
                          ? 'border-[#B8352B] bg-[#B8352B] text-[#FFFDF7]'
                          : 'border-[#1F2A22] bg-[#1F2A22] text-[#FFFDF7]'
                        : 'border-[#DFD9CC] bg-[#FAF7F0] text-[#3F4139] hover:border-[#9A9282]'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>

            {/* Series filter pills */}
            {seriesTabs.length > 2 && (
              <div className="flex flex-wrap gap-1.5 border-b border-[#E5DFD2] pb-2.5">
                {seriesTabs.map((tab) => {
                  const active = seriesFilter === tab.code;
                  return (
                    <button
                      key={tab.code}
                      type="button"
                      onClick={() => setSeriesFilter(tab.code)}
                      className={`cursor-pointer rounded-full border px-2.5 py-0.5 text-[11.5px] transition-colors ${
                        active
                          ? 'border-[#7C5D43] bg-[#7C5D43] font-semibold text-[#FFFDF7]'
                          : 'border-[#DFD9CC] bg-[#FFFDF7] text-[#5C5E55] hover:border-[#7C5D43]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Results list */}
            <div className="text-[12px] text-[#6B6B63]">
              匹配 {filtered.length} 款{filtered.length > 80 ? '（显示前 80 款，可输入关键词缩小范围）' : ''}
            </div>

            <div className="max-h-[58vh] space-y-1.5 overflow-y-auto pr-1">
              {filtered.slice(0, 80).map((m) => {
                const selected = m.sku === activeMaster.sku;
                const blocks = m.catalogAuditFlags?.filter((f) => f.severity === 'BLOCK') ?? [];
                const warns = m.catalogAuditFlags?.filter((f) => f.severity === 'WARN') ?? [];
                return (
                  <button
                    key={m.sku}
                    type="button"
                    onClick={() => {
                      onSelectSku(m.sku);
                      setOpen(false);
                    }}
                    className={`w-full cursor-pointer rounded-[var(--radius-lg)] border p-2.5 text-left transition-colors ${
                      selected
                        ? 'border-[#1F2A22] bg-[#EDF4EF]/65'
                        : blocks.length > 0
                          ? 'border-[#B8352B]/35 bg-[#FDF5F3] hover:border-[#B8352B]'
                          : 'border-[#E2DCCF] bg-[#FFFDF7] hover:border-[#7C5D43]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2.5">
                      {m.heroImage && m.heroImage !== '/assets/table-140.webp' && (
                        <img
                          src={m.heroImage}
                          alt={m.designNameZh}
                          loading="lazy"
                          className="h-11 w-11 shrink-0 rounded-[var(--radius-sm)] border border-[#E5DFD2] bg-[#FAF8F3] object-contain p-0.5"
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-serif-muye text-[13.5px] font-semibold text-[#1F211C]">
                            {m.designNameZh}
                          </span>
                          {m.isFeatured && (
                            <Star className="h-3.5 w-3.5 fill-[#9A5B13] text-[#9A5B13]" aria-label="主推款" />
                          )}
                          <span className="font-mono-tech text-[11.5px] text-[#6B6B63]">{m.sku}</span>
                          {m.sourceSlide && (
                            <span className="font-mono-tech text-[11px] text-[#7C5D43]">
                              S{String(m.sourceSlide).padStart(3, '0')}
                              {m.sourcePrintedPage ? ` · ${m.sourcePrintedPage}` : ''}
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[12px] text-[#5C5E55]">
                          <span className="font-mono-tech">{formatMasterDim(m)}</span>
                          {m.variants && m.variants.length > 1 && (
                            <span className="text-[#7C5D43]">{m.variants.length} 规格可选</span>
                          )}
                          {m.rawMaterialText && (
                            <span className="truncate max-w-[220px]">{m.rawMaterialText}</span>
                          )}
                        </div>
                      </div>

                      <div className="flex shrink-0 flex-col items-end gap-1">
                        {m.rawPriceText && (
                          <span className="font-mono-tech text-[12px] font-semibold text-[#1F211C]">
                            {m.rawPriceText}
                          </span>
                        )}
                        {blocks.length > 0 ? (
                          <Badge tone="danger" className="text-[10.5px]">
                            <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                            <span>{blocks[0]!.code}</span>
                          </Badge>
                        ) : warns.length > 0 ? (
                          <Badge tone="warn" className="text-[10.5px]">
                            <span>{warns[0]!.code}</span>
                          </Badge>
                        ) : selected ? (
                          <Badge tone="pass" className="text-[10.5px]">
                            <Sparkles className="h-3 w-3" aria-hidden="true" />
                            <span>当前</span>
                          </Badge>
                        ) : null}
                      </div>
                    </div>

                    {blocks.length > 0 && (
                      <div className="mt-1.5 text-[11.5px] text-[#B8352B]">
                        {blocks[0]!.messageZh}
                      </div>
                    )}
                  </button>
                );
              })}

              {filtered.length === 0 && (
                <div className="rounded-[var(--radius-lg)] border border-[#E2DCCF] bg-[#FAF7F0] p-6 text-center text-[13px] text-[#6B6B63]">
                  没有找到符合条件的商品，请清空筛选或调整关键词。
                </div>
              )}
            </div>
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
};
