import React, { useState } from 'react';
import * as Switch from '@radix-ui/react-switch';
import { ChevronDown, ChevronUp, Lock, Sparkles, Upload } from 'lucide-react';
import type {
  FurnitureMaster,
  Market,
  MarketGateEvaluation,
  MarketListing,
  RegionalService,
} from '../../shared/types';
import { SpecSheetPreviewSvg } from './SpecSheetPreviewSvg';

interface TitleBlockSidebarProps {
  readonly masters: readonly FurnitureMaster[];
  readonly master: FurnitureMaster;
  readonly activeMarket: Market;
  readonly viewMode: 'SINGLE' | 'MATRIX_4';
  readonly service: RegionalService;
  readonly listing: MarketListing;
  readonly evaluation: MarketGateEvaluation;
  readonly legsVerified: boolean;
  readonly onChangeSku: (sku: string) => void;
  readonly onToggleLegsVerified: (checked: boolean) => void;
  readonly onToggleTamperedSpecImage: () => void;
  readonly onDraftControlledAll: () => void;
  readonly onHoverAnchor: (field: string | null) => void;
  readonly aiBusy: boolean;
}

const SPECIES_SHORT: Record<string, string> = {
  OAK: '橡木',
  WALNUT: '黑胡桃',
  ASH: '白蜡木',
  OTHER: '复合材',
  UNKNOWN: '',
};

const CONSTRUCTION_PAIR: Record<string, { zh: string; en: string }> = {
  SOLID_WOOD: { zh: '实木', en: 'Solid Wood' },
  WOOD_VENEER: { zh: '贴面', en: 'Veneer' },
  ENGINEERED_WOOD: { zh: '多层板', en: 'Engineered' },
  WOOD_GRAIN_FILM: { zh: '木纹膜', en: 'Film' },
  LAMINATE: { zh: '层压板', en: 'Laminate' },
  METAL: { zh: '碳钢', en: 'Steel' },
  UNKNOWN: { zh: '待核准', en: 'Unverified' },
};

export const TitleBlockSidebar: React.FC<TitleBlockSidebarProps> = ({
  masters,
  master,
  activeMarket,
  viewMode,
  listing,
  legsVerified,
  onChangeSku,
  onToggleLegsVerified,
  onToggleTamperedSpecImage,
  onDraftControlledAll,
  onHoverAnchor,
  aiBusy,
}) => {
  const [mobileExpanded, setMobileExpanded] = useState(false);
  const [desktopSpecOpen, setDesktopSpecOpen] = useState(false);

  const fmtCm = (mm: number) => Math.round(mm / 10);
  const specConflict = listing.specImage.observedCartonCount !== master.cartons.length;

  const topMat = master.materials.find((m) => m.partId === 'TOP') ?? master.materials[0]!;
  const legMat = master.materials.find((m) => m.partId === 'LEGS');
  const topSp = SPECIES_SHORT[topMat.species] ?? '';
  const topCn = CONSTRUCTION_PAIR[topMat.construction] ?? { zh: topMat.construction, en: '' };
  const topDisplay = `${topSp}${topCn.zh}${topMat.species === 'OAK' && topMat.construction === 'WOOD_VENEER' ? ' Oak Veneer' : ''}`;

  const renderMasterRows = (isMobile: boolean) => (
    <>
      <dl className="divide-y divide-[#E1E3E0] border-y border-[#E1E3E0] text-[13.5px]">
        <div className="flex items-center justify-between py-2.5">
          <dt className="w-12 shrink-0 text-[13px] text-[#666C68]">货号</dt>
          <dd className="min-w-0 flex-1">
            <select
              aria-label="切换家具主档款号"
              value={master.sku}
              onChange={(e) => onChangeSku(e.target.value)}
              className={`font-mono-tech w-full cursor-pointer border-0 bg-transparent py-0.5 font-semibold text-[#141615] focus:outline-none ${
                isMobile ? 'text-[16px]' : 'text-[13.5px]'
              }`}
            >
              {masters.map((m) => (
                <option key={m.sku} value={m.sku}>
                  {isMobile
                    ? `${m.sku} · ${m.designNameZh}`
                    : `${m.sku} (${Math.round(m.finished.lengthMm / 10)} cm)`}
                </option>
              ))}
            </select>
          </dd>
        </div>

        <div
          data-ssot-anchor="finished"
          onMouseEnter={() => onHoverAnchor('finished')}
          onMouseLeave={() => onHoverAnchor(null)}
          className="flex items-center justify-between py-2.5 transition-colors hover:bg-[#23529A]/[0.05]"
        >
          <dt className="w-12 shrink-0 text-[13px] text-[#666C68]">成品</dt>
          <dd className="font-mono-tech flex flex-1 items-center gap-1.5 font-medium text-[#141615]">
            <span>
              {fmtCm(master.finished.lengthMm)} × {fmtCm(master.finished.widthMm)} × {fmtCm(master.finished.heightMm)} cm
            </span>
            <Lock className="h-3.5 w-3.5 shrink-0 text-[#525854]" aria-label="主档只读锁定" />
          </dd>
        </div>

        <div
          data-ssot-anchor="materials"
          onMouseEnter={() => onHoverAnchor('materials')}
          onMouseLeave={() => onHoverAnchor(null)}
          className="py-2.5 transition-colors hover:bg-[#23529A]/[0.05]"
        >
          <div className="flex items-center justify-between">
            <dt className="w-12 shrink-0 text-[13px] text-[#666C68]">桌面</dt>
            <dd className="flex flex-1 items-center gap-1.5 font-medium text-[#141615]">
              <span className="truncate">{topDisplay}</span>
              <Lock className="h-3.5 w-3.5 shrink-0 text-[#525854]" />
            </dd>
          </div>

          {master.sku === 'MY-DT-140' && legMat && (
            <div className="mt-2 flex items-center justify-between border-t border-dashed border-[#D6D9D5] pt-2">
              <label
                htmlFor={isMobile ? 'legs-switch-m' : 'legs-switch-d'}
                className="cursor-pointer text-[12px] text-[#525854]"
              >
                桌腿：{legsVerified ? '白橡木实木 (已核)' : '待核准 · 补录实木证据'}
              </label>
              <Switch.Root
                id={isMobile ? 'legs-switch-m' : 'legs-switch-d'}
                checked={legsVerified}
                onCheckedChange={onToggleLegsVerified}
                className="relative h-5 w-9 shrink-0 cursor-pointer rounded-full border border-[#B8BDB7] bg-white transition-colors data-[state=checked]:border-[#1E3F2B] data-[state=checked]:bg-[#1E3F2B]"
              >
                <Switch.Thumb className="block h-3.5 w-3.5 translate-x-0.5 rounded-full bg-[#525854] transition-transform data-[state=checked]:translate-x-4 data-[state=checked]:bg-white" />
              </Switch.Root>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between py-2.5">
          <dt className="w-12 shrink-0 text-[13px] text-[#666C68]">可拆</dt>
          <dd className="flex-1 font-medium text-[#141615]">
            {master.detachableLegs ? '桌腿 ×4' : '整装不可拆'}
          </dd>
        </div>

        <div
          data-ssot-anchor="cartons"
          onMouseEnter={() => onHoverAnchor('cartons')}
          onMouseLeave={() => onHoverAnchor(null)}
          className="flex items-center justify-between py-2.5 transition-colors hover:bg-[#23529A]/[0.05]"
        >
          <dt className="w-12 shrink-0 text-[13px] text-[#666C68]">包装</dt>
          <dd className="flex flex-1 items-center gap-1.5 font-medium text-[#141615]">
            <span>{master.cartons.length} 箱</span>
            <Lock className="h-3.5 w-3.5 shrink-0 text-[#525854]" />
          </dd>
        </div>

        {master.cartons.map((c, idx) => (
          <div key={c.id} className="flex items-center justify-between py-2">
            <dt className="font-mono-tech w-12 shrink-0 text-[12.5px] text-[#666C68]">
              {idx === 0 ? 'A' : 'B'}
            </dt>
            <dd className="font-mono-tech flex-1 text-[13px] text-[#141615]">
              {c.outerDimensions
                ? `${fmtCm(c.outerDimensions.lengthMm)} × ${fmtCm(c.outerDimensions.widthMm)} × ${fmtCm(c.outerDimensions.heightMm)} cm`
                : '待补测'}
            </dd>
          </div>
        ))}

        <div
          data-ssot-anchor="service"
          onMouseEnter={() => onHoverAnchor('service')}
          onMouseLeave={() => onHoverAnchor(null)}
          className="flex items-center justify-between py-2.5"
        >
          <dt className="w-12 shrink-0 text-[13px] text-[#666C68]">依据</dt>
          <dd className="flex-1 text-[13px] text-[#525854]">
            设计稿 p.3 · v{master.revision}
          </dd>
        </div>
      </dl>

      {/* Matrix Mode CAD Orthographic Sheet & Architectural Title Block (Matches v2_four_market_tamper.png) */}
      {(viewMode === 'MATRIX_4' || specConflict || desktopSpecOpen) && (
        <div className="mt-3 border border-[#D4D7D3] bg-white p-2">
          <SpecSheetPreviewSvg
            master={master}
            specImage={listing.specImage}
            compact
            showCartonBadge={specConflict}
          />
          {viewMode === 'MATRIX_4' && (
            <div className="mt-2 divide-y divide-[#E1E3E0] border-t border-[#D4D7D3] text-[11.5px]">
              <div className="flex justify-between py-1">
                <span className="text-[#666C68]">图号</span>
                <span className="font-mono-tech text-[#141615]">{master.sku}-75</span>
              </div>
              <div className="flex justify-between py-1">
                <span className="text-[#666C68]">版本 / 单位</span>
                <span className="font-mono-tech text-[#141615]">v{master.revision} · cm (1:20)</span>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Quiet Operational Triggers */}
      <div className="mt-3 grid grid-cols-2 gap-1.5">
        <button
          type="button"
          onClick={() => {
            setDesktopSpecOpen(true);
            onToggleTamperedSpecImage();
          }}
          className={`btn-press inline-flex min-h-[36px] items-center justify-center gap-1 border px-2 text-[12px] font-medium ${
            specConflict
              ? 'border-[#C2362B] bg-[#C2362B]/10 text-[#C2362B]'
              : 'border-[#C5C9C4] bg-white text-[#141615]'
          }`}
        >
          <Upload className="h-3 w-3 shrink-0" />
          <span>{specConflict ? '恢复2箱图' : '测3箱错图'}</span>
        </button>

        <button
          type="button"
          disabled={aiBusy}
          onClick={onDraftControlledAll}
          className="btn-press inline-flex min-h-[36px] items-center justify-center gap-1 border border-[#C5C9C4] bg-white px-2 text-[12px] font-medium text-[#141615] disabled:opacity-50"
        >
          <Sparkles className="h-3 w-3 shrink-0 text-[#23529A]" />
          <span>{aiBusy ? '起草中...' : `起草${activeMarket}文案`}</span>
        </button>
      </div>
    </>
  );

  return (
    <>
      {/* MOBILE COMPACT STRIP (<1024px): Does not push product photo off the first phone screen */}
      <div className="border-b border-[#DDDFDC] bg-[#F4F5F3] lg:hidden">
        <div className="flex items-center justify-between gap-2 px-3.5 py-2">
          <div className="flex min-w-0 items-center gap-1.5 text-[12.5px]">
            <Lock className="h-3.5 w-3.5 shrink-0 text-[#23529A]" />
            <span className="font-mono-tech font-semibold text-[#141615]">{master.sku}</span>
            <span className="truncate text-[#525854]">
              · {fmtCm(master.finished.lengthMm)}×{fmtCm(master.finished.widthMm)}×{fmtCm(master.finished.heightMm)} · 橡木贴面 · {master.cartons.length}箱
            </span>
            {specConflict && (
              <span className="shrink-0 bg-[#C2362B] px-1.5 py-0.5 text-[11px] font-semibold text-white">
                图3箱冲突
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() => setMobileExpanded((v) => !v)}
            className="btn-press inline-flex min-h-[34px] shrink-0 items-center gap-1 border border-[#C5C9C4] bg-white px-2.5 text-[12px] font-medium text-[#141615]"
          >
            <span>主档图签</span>
            {mobileExpanded || specConflict ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>
        </div>

        {(mobileExpanded || specConflict) && (
          <div className="border-t border-[#E1E3E0] px-3.5 pt-2 pb-3.5">
            {renderMasterRows(true)}
          </div>
        )}
      </div>

      {/* DESKTOP ARCHITECTURAL MASTER RECORD SIDEBAR (>=1024px): Matches v2_showroom_fit_pass.png */}
      <aside
        aria-label="单源主档 Master Record"
        className="hidden shrink-0 border-r border-[#DDDFDC] bg-[#F4F5F3] lg:block lg:w-[268px] xl:w-[280px]"
      >
        <div className="px-5 py-5">
          <h2 className="text-[16px] font-bold tracking-tight text-[#141615]">
            单源主档 <span className="font-semibold">Master Record</span>
          </h2>
          <div className="mt-3">{renderMasterRows(false)}</div>
        </div>
      </aside>
    </>
  );
};
