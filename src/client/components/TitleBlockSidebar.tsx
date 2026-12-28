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

export type WorkspaceTabMode = 'SHOWROOM' | 'FIT_CHECK' | 'MATRIX_4';

interface TitleBlockSidebarProps {
  readonly masters: readonly FurnitureMaster[];
  readonly master: FurnitureMaster;
  readonly activeMarket: Market;
  readonly viewMode: WorkspaceTabMode;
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

const SERIES_MOTTO: Record<string, string> = {
  净: '控制差异 · 纹理秩序',
  然: '接受差异 · 自然木理',
  野: '放大差异 · 原木肌理',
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

  const cartonA = master.cartons[0]?.outerDimensions;
  const cartonAShort = cartonA
    ? `${fmtCm(cartonA.lengthMm)}×${fmtCm(cartonA.widthMm)}×${fmtCm(cartonA.heightMm)}cm`
    : '';

  const renderMasterRows = (isMobile: boolean) => (
    <>
      <dl className="divide-y divide-[#D6D0C3] border-y border-[#D6D0C3] text-[13.5px]">
        <div className="flex items-center justify-between py-2.5">
          <dt className="w-12 shrink-0 text-[13px] text-[#5C5E55]">货号</dt>
          <dd className="min-w-0 flex-1">
            <select
              aria-label="切换家具主档款号"
              value={master.sku}
              onChange={(e) => onChangeSku(e.target.value)}
              className={`font-mono-tech w-full cursor-pointer border-0 bg-transparent py-0.5 font-semibold text-[#1F211C] focus:outline-none ${
                isMobile ? 'text-[16px]' : 'text-[13.5px]'
              }`}
            >
              {masters.map((m) => (
                <option key={m.sku} value={m.sku}>
                  {isMobile
                    ? `${m.sku} · ${m.designNameZh}`
                    : `${m.sku} · 「${m.muyeTier}」${Math.round(m.finished.lengthMm / 10)}cm`}
                </option>
              ))}
            </select>
          </dd>
        </div>

        <div className="flex items-center justify-between py-2.5">
          <dt className="w-12 shrink-0 text-[13px] text-[#5C5E55]">材系</dt>
          <dd className="flex flex-1 items-baseline gap-2 text-[#1F211C]">
            <span className="font-serif-muye text-[16px] font-semibold text-[#1F211C]">
              {master.muyeTier}
            </span>
            <span className="text-[12.5px] text-[#7C5D43]">
              {SERIES_MOTTO[master.muyeTier] ?? '自然木作体系'}
            </span>
          </dd>
        </div>

        <div
          data-ssot-anchor="finished"
          onMouseEnter={() => onHoverAnchor('finished')}
          onMouseLeave={() => onHoverAnchor(null)}
          className="flex items-center justify-between py-2.5 transition-colors hover:bg-[#7C5D43]/[0.07]"
        >
          <dt className="w-12 shrink-0 text-[13px] text-[#5C5E55]">成品</dt>
          <dd className="font-mono-tech flex flex-1 items-center gap-1.5 font-medium text-[#1F211C]">
            <span>
              {fmtCm(master.finished.lengthMm)} × {fmtCm(master.finished.widthMm)} × {fmtCm(master.finished.heightMm)} cm
            </span>
            <Lock className="h-3.5 w-3.5 shrink-0 text-[#7C5D43]" aria-label="主档只读锁定" />
          </dd>
        </div>

        <div
          data-ssot-anchor="materials"
          onMouseEnter={() => onHoverAnchor('materials')}
          onMouseLeave={() => onHoverAnchor(null)}
          className="py-2.5 transition-colors hover:bg-[#7C5D43]/[0.07]"
        >
          <div className="flex items-center justify-between">
            <dt className="w-12 shrink-0 text-[13px] text-[#5C5E55]">桌面</dt>
            <dd className="flex flex-1 items-center gap-1.5 font-medium text-[#1F211C]">
              <span className="truncate">{topDisplay}</span>
              <Lock className="h-3.5 w-3.5 shrink-0 text-[#7C5D43]" />
            </dd>
          </div>

          {master.sku === 'MY-DT-140' && legMat && (
            <div className="mt-2 flex items-center justify-between border-t border-dashed border-[#C9C2B3] pt-2">
              <label
                htmlFor={isMobile ? 'legs-switch-m' : 'legs-switch-d'}
                className="cursor-pointer text-[12px] text-[#5C5E55]"
              >
                桌腿：{legsVerified ? '白橡木实木 (已核)' : '待核准 · 补录实木证据'}
              </label>
              <Switch.Root
                id={isMobile ? 'legs-switch-m' : 'legs-switch-d'}
                checked={legsVerified}
                onCheckedChange={onToggleLegsVerified}
                className="relative h-5 w-9 shrink-0 cursor-pointer rounded-full border border-[#B5AE9E] bg-[#FFFDF7] transition-colors data-[state=checked]:border-[#1F2A22] data-[state=checked]:bg-[#1F2A22]"
              >
                <Switch.Thumb className="block h-3.5 w-3.5 translate-x-0.5 rounded-full bg-[#5C5E55] transition-transform data-[state=checked]:translate-x-4 data-[state=checked]:bg-[#FFFDF7]" />
              </Switch.Root>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between py-2.5">
          <dt className="w-12 shrink-0 text-[13px] text-[#5C5E55]">结构</dt>
          <dd className="flex-1 font-medium text-[#1F211C]">
            {master.detachableLegs ? '可拆桌腿 ×4' : '整装不可拆'}
          </dd>
        </div>

        <div
          data-ssot-anchor="cartons"
          onMouseEnter={() => onHoverAnchor('cartons')}
          onMouseLeave={() => onHoverAnchor(null)}
          className="flex items-center justify-between py-2.5 transition-colors hover:bg-[#7C5D43]/[0.07]"
        >
          <dt className="w-12 shrink-0 text-[13px] text-[#5C5E55]">分箱</dt>
          <dd className="flex flex-1 items-center gap-1.5 font-medium text-[#1F211C]">
            <span>{master.cartons.length} 箱</span>
            <Lock className="h-3.5 w-3.5 shrink-0 text-[#7C5D43]" />
          </dd>
        </div>

        {master.cartons.map((c, idx) => (
          <div key={c.id} className="flex items-center justify-between py-2">
            <dt className="font-mono-tech w-12 shrink-0 text-[12.5px] text-[#5C5E55]">
              {idx === 0 ? 'A 箱' : 'B 箱'}
            </dt>
            <dd className="font-mono-tech flex-1 text-[13px] text-[#1F211C]">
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
          <dt className="w-12 shrink-0 text-[13px] text-[#5C5E55]">依据</dt>
          <dd className="flex-1 text-[13px] text-[#5C5E55]">
            木作主档 p.3 · v{master.revision}
          </dd>
        </div>
      </dl>

      {(viewMode === 'MATRIX_4' || specConflict || desktopSpecOpen) && (
        <div className="mt-3 border border-[#D6D0C3] bg-[#FFFDF7] p-2">
          <SpecSheetPreviewSvg
            master={master}
            specImage={listing.specImage}
            compact
            showCartonBadge={specConflict}
          />
        </div>
      )}

      <div className="mt-3 grid grid-cols-2 gap-1.5">
        <button
          type="button"
          onClick={() => {
            setDesktopSpecOpen(true);
            onToggleTamperedSpecImage();
          }}
          className={`btn-press inline-flex min-h-[36px] items-center justify-center gap-1 border px-2 text-[12px] font-medium ${
            specConflict
              ? 'border-[#B8352B] bg-[#B8352B]/10 text-[#B8352B]'
              : 'border-[#BFB8A9] bg-[#FFFDF7] text-[#1F211C]'
          }`}
        >
          <Upload className="h-3 w-3 shrink-0" />
          <span>{specConflict ? '恢复2箱图' : '测3箱错图'}</span>
        </button>

        <button
          type="button"
          disabled={aiBusy}
          onClick={onDraftControlledAll}
          className="btn-press inline-flex min-h-[36px] items-center justify-center gap-1 border border-[#BFB8A9] bg-[#FFFDF7] px-2 text-[12px] font-medium text-[#1F211C] disabled:opacity-50"
        >
          <Sparkles className="h-3 w-3 shrink-0 text-[#7C5D43]" />
          <span>{aiBusy ? '起草中...' : `起草${activeMarket}文案`}</span>
        </button>
      </div>
    </>
  );

  return (
    <>
      {/* MOBILE COMPACT STRIP (<1024px) */}
      <div className="border-b border-[#D6D0C3] bg-[#EAE5D9] lg:hidden">
        <div className="flex items-center justify-between gap-2 px-3.5 py-1.5">
          <div className="flex min-w-0 items-center gap-1.5 text-[12.5px]">
            <Lock className="h-3.5 w-3.5 shrink-0 text-[#7C5D43]" />
            <span className="font-mono-tech shrink-0 whitespace-nowrap font-semibold text-[#1F211C]">{master.sku}</span>
            <span className="truncate text-[#5C5E55]">
              {viewMode === 'FIT_CHECK'
                ? `· A箱 ${cartonAShort} · 共${master.cartons.length}箱`
                : `· ${fmtCm(master.finished.lengthMm)}×${fmtCm(master.finished.widthMm)}×${fmtCm(master.finished.heightMm)} · ${topSp}${topCn.zh} · ${master.cartons.length}箱`}
            </span>
            {specConflict && (
              <span className="shrink-0 bg-[#B8352B] px-1.5 py-0.5 text-[11px] font-semibold text-[#FFFDF7]">
                图3箱冲突
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() => setMobileExpanded((v) => !v)}
            className="btn-press inline-flex min-h-[32px] shrink-0 items-center gap-1 border border-[#BFB8A9] bg-[#FFFDF7] px-2.5 text-[12px] font-medium text-[#1F211C]"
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
          <div className="border-t border-[#D6D0C3] bg-[#E8E3D8] px-3.5 pt-2 pb-3.5">
            {renderMasterRows(true)}
          </div>
        )}
      </div>

      {/* DESKTOP ARCHITECTURAL MASTER RECORD SIDEBAR (>=1024px) */}
      <aside
        aria-label="单源主档 Master Record"
        className="hidden shrink-0 border-r border-[#D6D0C3] bg-[#E8E3D8]/75 lg:block lg:w-[272px] xl:w-[284px]"
      >
        <div className="px-5 py-5">
          <h2 className="font-serif-muye text-[18px] font-semibold text-[#1F211C]">
            单源主档
          </h2>
          <p className="mt-0.5 text-[12.5px] text-[#5C5E55]">
            主创设计师核准参数 · 四站实时绑定
          </p>
          <div className="mt-3.5">{renderMasterRows(false)}</div>
        </div>
      </aside>
    </>
  );
};
