import React, { useMemo, useState } from 'react';
import * as Switch from '@radix-ui/react-switch';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Eye,
  FileSearch,
  FolderUp,
  RotateCcw,
} from 'lucide-react';
import {
  glossaryTerm,
  hasSingaporeZoneAPaidInstall,
  MARKETS,
  type SingaporeServiceStage,
} from '../../shared/engine';
import type {
  FurnitureMaster,
  GlossaryEntry,
  Market,
  MarketGateEvaluation,
  MarketListing,
  RegionalService,
  Role,
} from '../../shared/types';
import { CatalogPicker } from './CatalogPicker';
import { SpecSheetPreviewSvg } from './SpecSheetPreviewSvg';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { SegmentedControl } from './ui/segmented-control';
import { Sheet, SheetContent } from './ui/sheet';

interface FourMarketMatrixProps {
  readonly masters: readonly FurnitureMaster[];
  readonly master: FurnitureMaster;
  readonly glossary: readonly GlossaryEntry[];
  readonly services: Record<Market, RegionalService>;
  readonly listings: Record<Market, MarketListing>;
  readonly evaluations: Record<Market, MarketGateEvaluation>;
  readonly baselineDigests: Record<Market, string>;
  readonly onChangeSku: (sku: string) => void;
  readonly onOpenCatalogImport: () => void;
  readonly onSelectSingleMarket: (market: Market) => void;
  readonly onSelectSingaporeStage: (stage: SingaporeServiceStage) => void;
  readonly onRestoreMarket: (market: Market) => void;
  readonly onRestoreAllClean: () => void;
}

const MARKET_NAME_ZH: Record<Market, string> = {
  CN: '中国',
  SG: '新加坡',
  TH: '泰国',
  MY: '马来西亚',
};

const ROLE_NAME_ZH: Record<Role, string> = {
  DESIGNER: '商品主创',
  OPS: '电商运营',
  LOGISTICS: '物流负责人',
  CS: '售前客服',
};

const DELIVERY_POINT_ZH: Record<RegionalService['deliveryPoint'], string> = {
  ROOM_OF_CHOICE: '送货入户',
  DOORSTEP: '送至门口',
  DOWNSTAIRS: '送至楼下',
  PENDING_ZONE: '按地址核实',
};

const INSTALL_ZH: Record<RegionalService['installation'], string> = {
  INCLUDED: '含安装',
  PAID: '安装另计',
  NONE: '不含安装',
  UNKNOWN: '待核安装',
};

export const FourMarketMatrix: React.FC<FourMarketMatrixProps> = ({
  masters,
  master,
  glossary,
  services,
  listings,
  evaluations,
  baselineDigests,
  onChangeSku,
  onOpenCatalogImport,
  onSelectSingleMarket,
  onSelectSingaporeStage,
  onRestoreMarket,
  onRestoreAllClean,
}) => {
  const [onlyIssues, setOnlyIssues] = useState(false);
  const [mobileMarket, setMobileMarket] = useState<Market>('SG');
  const [inspectMarket, setInspectMarket] = useState<Market | null>(null);

  const fmtCm = (mm: number) => Math.round(mm / 10);
  const isRound = master.shape === 'ROUND' || master.shape === 'CYLINDRICAL';
  const masterDimText = isRound
    ? `Φ${fmtCm(master.diameterMm ?? master.finished.lengthMm)} × ${fmtCm(master.finished.heightMm)} cm`
    : `${fmtCm(master.finished.lengthMm)} × ${fmtCm(master.finished.widthMm)} × ${fmtCm(master.finished.heightMm)} cm`;
  const masterMaterialText = master.materials
    .map((m) => {
      const label = m.partLabelZh;
      if (m.construction === 'UNKNOWN') return `${label}材质待补核`;
      const term = glossaryTerm(m, glossary);
      if (term) return `${label}${term.zh}${m.construction === 'SOLID_WOOD' ? '（已核）' : ''}`;
      return `${label}待补受控词条`;
    })
    .join(' · ');

  const primaryMat =
    master.materials.find((m) => m.partId === 'TOP' && m.layer !== 'CORE') ??
    master.materials.find((m) => m.layer !== 'CORE') ??
    master.materials[0];
  const titleRuleHint =
    primaryMat?.construction === 'WOOD_VENEER'
      ? '木贴面，禁写全实木'
      : primaryMat?.construction === 'SOLID_WOOD' && primaryMat.species === 'UNKNOWN'
        ? '原册仅写实木，待主创补录具体木种'
        : primaryMat?.construction === 'SOLID_WOOD'
          ? '按主档已核木种译写，禁跨木种错译'
          : '按主档受控材质与规格译写';

  const isSplitCarton = master.detachableLegs && master.cartons.length > 1;
  const isPackagingUnverified =
    master.packagingStatus !== undefined && master.packagingStatus !== 'VERIFIED';
  const cartonMasterHint = isPackagingUnverified
    ? `估测 ${master.cartons.length} 箱（原册未标，待物流补测）`
    : isSplitCarton
      ? `拆腿 ${master.cartons.length} 箱（主档锁定）`
      : `整件 ${master.cartons.length} 箱（主档锁定）`;
  const catalogRiskFlags = (master.catalogAuditFlags ?? []).filter(
    (f) => f.severity === 'BLOCK' || f.severity === 'WARN',
  );

  const summary = useMemo(() => {
    let blocked = 0;
    let pendingZone = 0;
    let ready = 0;
    for (const m of MARKETS) {
      const ev = evaluations[m];
      if (!ev.publishAllowed) blocked += 1;
      else if (ev.requiresZoneInquiry) pendingZone += 1;
      else ready += 1;
    }
    return { blocked, pendingZone, ready };
  }, [evaluations]);

  const rows = useMemo(() => {
    const allRows = [
      {
        id: 'title',
        label: '商品标题',
        masterValue: `${master.designNameZh}（${titleRuleHint}）`,
        hasAnyIssue: MARKETS.some((m) =>
          evaluations[m].issues.some((i) => i.severity === 'BLOCK' && i.field === 'title'),
        ),
      },
      {
        id: 'spec',
        label: '成品尺寸与材质',
        masterValue: `${masterDimText} · ${masterMaterialText}`,
        hasAnyIssue: MARKETS.some((m) =>
          evaluations[m].issues.some((i) => i.severity === 'BLOCK' && i.field === 'specText'),
        ),
      },
      {
        id: 'carton',
        label: '分箱与规格图',
        masterValue: cartonMasterHint,
        hasAnyIssue: MARKETS.some(
          (m) =>
            listings[m].specImage.observedCartonCount !== master.cartons.length ||
            evaluations[m].issues.some((i) => i.severity === 'BLOCK' && i.field === 'specImage'),
        ),
      },
      {
        id: 'delivery',
        label: '配送与安装承诺',
        masterValue: '按各市场实核履约口径展示',
        hasAnyIssue: MARKETS.some(
          (m) =>
            evaluations[m].requiresZoneInquiry ||
            evaluations[m].issues.some(
              (i) => i.severity === 'BLOCK' && (i.field === 'purchaseHint' || i.field === 'service'),
            ),
        ),
      },
    ] as const;

    return onlyIssues ? allRows.filter((r) => r.hasAnyIssue) : allRows;
  }, [
    cartonMasterHint,
    evaluations,
    listings,
    master,
    masterDimText,
    masterMaterialText,
    onlyIssues,
    titleRuleHint,
  ]);

  const getMarketStatusBadge = (mkt: Market) => {
    const ev = evaluations[mkt];
    const blockCount = ev.issues.filter((i) => i.severity === 'BLOCK').length;
    if (!ev.publishAllowed) {
      return (
        <Badge tone="danger" className="font-semibold">
          <AlertTriangle className="h-3 w-3" aria-hidden="true" />
          <span>{blockCount > 0 ? `${blockCount} 项冲突已拦截` : '待重新审核'}</span>
        </Badge>
      );
    }
    if (ev.requiresZoneInquiry) {
      return (
        <Badge tone="warn">
          <Clock className="h-3 w-3" aria-hidden="true" />
          <span>待核配送区</span>
        </Badge>
      );
    }
    return (
      <Badge tone="pass">
        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
        <span>页面核验通过</span>
      </Badge>
    );
  };

  const renderCellContent = (rowId: 'title' | 'spec' | 'carton' | 'delivery', mkt: Market) => {
    const listing = listings[mkt];
    const service = services[mkt];
    const ev = evaluations[mkt];
    const blockIssues = ev.issues.filter((i) => i.severity === 'BLOCK');

    if (rowId === 'title') {
      const issue = blockIssues.find((i) => i.field === 'title');
      return (
        <div className="space-y-1.5">
          <div className="text-[13px] leading-snug font-medium text-[#1F211C]">{listing.title}</div>
          {issue ? (
            <button
              type="button"
              onClick={() => setInspectMarket(mkt)}
              className="inline-flex cursor-pointer items-center gap-1 rounded-[var(--radius-sm)] bg-[#FDF2F0] px-2 py-0.5 text-[11.5px] font-semibold text-[#B8352B] ring-1 ring-[#B8352B]/30 hover:bg-[#FCE6E3]"
            >
              <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>{issue.messageZh}</span>
            </button>
          ) : (
            <span className="text-[11.5px] text-[#5C5E55]">与主档一致</span>
          )}
        </div>
      );
    }

    if (rowId === 'spec') {
      const issue = blockIssues.find((i) => i.field === 'specText');
      return (
        <div className="space-y-1.5">
          <div className="font-mono-tech text-[12.5px] leading-snug text-[#1F211C]">
            {listing.specText}
          </div>
          {issue ? (
            <button
              type="button"
              onClick={() => setInspectMarket(mkt)}
              className="inline-flex cursor-pointer items-center gap-1 rounded-[var(--radius-sm)] bg-[#FDF2F0] px-2 py-0.5 text-[11.5px] font-semibold text-[#B8352B] ring-1 ring-[#B8352B]/30 hover:bg-[#FCE6E3]"
            >
              <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>{issue.messageZh}</span>
            </button>
          ) : (
            <span className="text-[11.5px] text-[#5C5E55]">尺寸与材质核验通过</span>
          )}
        </div>
      );
    }

    if (rowId === 'carton') {
      const isConflict = listing.specImage.observedCartonCount !== master.cartons.length;
      return (
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`font-mono-tech text-[13px] font-semibold ${
                isConflict ? 'text-[#B8352B]' : 'text-[#1F211C]'
              }`}
            >
              规格图标注 {listing.specImage.observedCartonCount} 箱
            </span>
            {isConflict ? (
              <Badge tone="danger">与主档 {master.cartons.length} 箱不符</Badge>
            ) : (
              <Badge tone="neutral">一致</Badge>
            )}
          </div>
          <button
            type="button"
            onClick={() => setInspectMarket(mkt)}
            className="inline-flex cursor-pointer items-center gap-1 text-[12px] font-medium text-[#7C5D43] hover:text-[#1F2A22] hover:underline"
          >
            <FileSearch className="h-3.5 w-3.5" aria-hidden="true" />
            <span>查看规格图与审校细节</span>
          </button>
        </div>
      );
    }

    // delivery
    const issue = blockIssues.find((i) => i.field === 'purchaseHint' || i.field === 'service');
    const sgZoneAPaid = hasSingaporeZoneAPaidInstall(service);
    return (
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center gap-1.5 text-[12px] font-medium text-[#1F211C]">
          <span>{DELIVERY_POINT_ZH[service.deliveryPoint]}</span>
          <span className="text-[#BFB8A9]">·</span>
          <span>{sgZoneAPaid ? '示例邮区 A 可预约付费安装' : INSTALL_ZH[service.installation]}</span>
        </div>
        <div className="text-[12px] leading-snug text-[#5C5E55]">
          {ev.requiresZoneInquiry && !issue
            ? '部分跨海或偏远分区待核实，买家端已隐藏包邮字样'
            : listing.purchaseHint}
        </div>
        {mkt === 'SG' && !issue && (
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            {sgZoneAPaid ? (
              <>
                <Badge tone="pass" className="max-w-full whitespace-normal text-[11px]">
                  第二版 · 送至楼下，示例邮区 A 可预约付费安装
                </Badge>
                <button
                  type="button"
                  onClick={() => onSelectSingaporeStage('STAGE_1_DOWNSTAIRS_ONLY')}
                  className="cursor-pointer text-[11.5px] font-medium text-[#6B6B63] underline underline-offset-2 hover:text-[#1F211C]"
                >
                  切回首版：不含安装
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => onSelectSingaporeStage('STAGE_2_ZONE_A_PAID_INSTALL')}
                className="btn-press inline-flex max-w-full cursor-pointer items-center rounded-[var(--radius-sm)] border border-[#D6D0C3] bg-[#FAF7F0] px-2 py-1 text-left text-[11.5px] leading-snug font-medium whitespace-normal text-[#23533A] transition-colors hover:border-[#23533A]/50 hover:bg-[#EDF4EF]"
              >
                切换第二版：送至楼下，示例邮区 A 可预约付费安装
              </button>
            )}
          </div>
        )}
        {issue && (
          <button
            type="button"
            onClick={() => setInspectMarket(mkt)}
            className="inline-flex cursor-pointer items-center gap-1 rounded-[var(--radius-sm)] bg-[#FDF2F0] px-2 py-0.5 text-[11.5px] font-semibold text-[#B8352B] ring-1 ring-[#B8352B]/30 hover:bg-[#FCE6E3]"
          >
            <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span>{issue.messageZh}</span>
          </button>
        )}
      </div>
    );
  };

  const inspectedEval = inspectMarket ? evaluations[inspectMarket] : null;
  const inspectedListing = inspectMarket ? listings[inspectMarket] : null;
  const inspectedService = inspectMarket ? services[inspectMarket] : null;

  return (
    <main
      role="tabpanel"
      aria-label="四地同源对账表"
      className="min-w-0 flex-1 bg-[#F3F0E8] px-4 pt-5 pb-12 sm:px-6 lg:px-8"
    >
      <div className="mx-auto max-w-[1280px] space-y-4">
        {/* Top Summary & Filter Strip */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-card)] border border-[#D6D0C3] bg-[#FFFDF7] px-4 py-3 shadow-[var(--shadow-xs)]">
          <div className="flex flex-wrap items-center gap-3">
            <CatalogPicker
              masters={masters}
              activeMaster={master}
              onSelectSku={onChangeSku}
              compact
            />

            <Button variant="secondary" size="sm" onClick={onOpenCatalogImport}>
              <FolderUp className="h-3.5 w-3.5 text-[#7C5D43]" aria-hidden="true" />
              <span>导入客户资料</span>
            </Button>

            <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
              <Badge tone="pass">{summary.ready} 个直售正常</Badge>
              {summary.pendingZone > 0 && (
                <Badge tone="warn">{summary.pendingZone} 个待核配送区</Badge>
              )}
              {summary.blocked > 0 && (
                <Badge tone="danger" className="font-semibold">
                  {summary.blocked} 个存在事实冲突
                </Badge>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex cursor-pointer items-center gap-2 text-[12.5px] font-medium text-[#3F4139]">
              <Switch.Root
                checked={onlyIssues}
                onCheckedChange={setOnlyIssues}
                aria-label="只看异常行"
                className="relative h-5 w-9 cursor-pointer rounded-full bg-[#D6D0C3] transition-colors data-[state=checked]:bg-[#1F2A22]"
              >
                <Switch.Thumb className="block h-4 w-4 translate-x-0.5 rounded-full bg-[#FFFDF7] shadow transition-transform data-[state=checked]:translate-x-[18px]" />
              </Switch.Root>
              <span>只看异常</span>
            </label>

            {summary.blocked > 0 && (
              <Button variant="danger" size="sm" onClick={onRestoreAllClean}>
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>一键恢复四地核准值</span>
              </Button>
            )}
          </div>
        </div>

        {/* Source catalog audit strip when imported item carries catalog intake flags */}
        {catalogRiskFlags.length > 0 && (
          <div className="rounded-[var(--radius-card)] border border-[#9A5B13]/40 bg-[#FBF4E6] px-4 py-2.5 text-[12.5px] text-[#3F4139]">
            <span className="font-semibold text-[#7A480E]">原册体检提示（{master.evidenceDoc}）：</span>
            {catalogRiskFlags
              .map((f) => `[${f.code}] ${f.messageZh}（归口：${ROLE_NAME_ZH[f.owner]}）`)
              .join('；')}
          </div>
        )}

        {/* MOBILE (<900px): 4-Market Overview Pills + Single Market Inspection Card */}
        <div className="space-y-3 lg:hidden">
          <SegmentedControl
            ariaLabel="切换查看国家站点"
            value={mobileMarket}
            onValueChange={setMobileMarket}
            fullWidth
            size="sm"
            options={MARKETS.map((mkt) => {
              const ev = evaluations[mkt];
              return {
                value: mkt,
                label: (
                  <span className="inline-flex items-center gap-1">
                    <span>{MARKET_NAME_ZH[mkt]}</span>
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

          <div className="overflow-hidden rounded-[var(--radius-card)] border border-[#D6D0C3] bg-[#FFFDF7] shadow-[var(--shadow-xs)]">
            <div className="flex items-center justify-between gap-2 border-b border-[#E5DFD2] bg-[#FAF7F0] px-4 py-3">
              <div>
                <div className="font-serif-muye text-[16px] font-semibold text-[#1F211C]">
                  {MARKET_NAME_ZH[mobileMarket]}站点
                </div>
                <div className="font-mono-tech text-[12.5px] text-[#7C5D43]">
                  {services[mobileMarket].priceDisplay}
                </div>
              </div>
              {getMarketStatusBadge(mobileMarket)}
            </div>

            <div className="divide-y divide-[#EAE5D9] px-4">
              {rows.length === 0 ? (
                <div className="py-6 text-center text-[13px] text-[#5C5E55]">
                  当前筛选下无异常项目，四地均与主档一致。
                </div>
              ) : (
                rows.map((r) => (
                  <div key={r.id} className="space-y-1 py-3">
                    <div className="text-[12.5px] font-semibold text-[#1F211C]">{r.label}</div>
                    <div className="text-[11.5px] text-[#7C5D43]">主档：{r.masterValue}</div>
                    {renderCellContent(r.id, mobileMarket)}
                  </div>
                ))
              )}
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-[#E5DFD2] bg-[#FAF7F0] px-4 py-3">
              <Button variant="secondary" size="sm" onClick={() => setInspectMarket(mobileMarket)}>
                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                <span>审校详情</span>
              </Button>
              <div className="flex items-center gap-2">
                {!evaluations[mobileMarket].publishAllowed && (
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={() => onRestoreMarket(mobileMarket)}
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>恢复核准值</span>
                  </Button>
                )}
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => onSelectSingleMarket(mobileMarket)}
                >
                  <span>去展厅查看</span>
                  <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              </div>
            </div>
          </div>
        </div>

        {/* DESKTOP (>=1024px): True Row-Aligned Semantic Comparison Table */}
        <div className="hidden overflow-hidden rounded-[var(--radius-card)] border border-[#D6D0C3] bg-[#FFFDF7] shadow-[var(--shadow-xs)] lg:block">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-[#D6D0C3] bg-[#FAF7F0]">
                  <th className="w-[126px] px-4 py-3 text-[12.5px] font-semibold text-[#5C5E55]">
                    核对项目
                  </th>
                  <th className="w-[210px] border-l border-[#E5DFD2] px-4 py-3 text-[12.5px] font-semibold text-[#7C5D43]">
                    主档标准依据
                  </th>
                  {MARKETS.map((mkt) => (
                    <th
                      key={mkt}
                      className="min-w-[205px] border-l border-[#E5DFD2] px-4 py-3 align-top"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-serif-muye text-[15px] font-semibold text-[#1F211C]">
                          {MARKET_NAME_ZH[mkt]}
                        </span>
                        <span className="font-mono-tech text-[12px] font-medium text-[#7C5D43]">
                          {services[mkt].priceDisplay}
                        </span>
                      </div>
                      <div className="mt-1.5 flex items-center justify-between gap-1.5">
                        {getMarketStatusBadge(mkt)}
                        {evaluations[mkt].publishAllowed &&
                          (evaluations[mkt].projectionDigest === baselineDigests[mkt] ? (
                            <span className="text-[11px] font-normal text-[#6B6B63]">未受影响</span>
                          ) : (
                            <span className="text-[11px] font-medium text-[#23533A]">已独立更新</span>
                          ))}
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>

              <tbody className="divide-y divide-[#EAE5D9]">
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-6 py-10 text-center text-[13.5px] text-[#5C5E55]">
                      已开启「只看异常」：当前四个市场在所有核对项中均与主档完全一致。
                    </td>
                  </tr>
                ) : (
                  rows.map((row) => (
                    <tr key={row.id} className="align-top transition-colors hover:bg-[#FAF8F2]/60">
                      <th
                        scope="row"
                        className="px-4 py-3.5 text-[13px] font-semibold text-[#1F211C]"
                      >
                        {row.label}
                      </th>
                      <td className="border-l border-[#EAE5D9] bg-[#FAF8F3] px-4 py-3.5 text-[12.5px] leading-snug text-[#5C5E55]">
                        {row.masterValue}
                      </td>
                      {MARKETS.map((mkt) => {
                        const ev = evaluations[mkt];
                        const hasCellBlock =
                          (row.id === 'title' &&
                            ev.issues.some((i) => i.severity === 'BLOCK' && i.field === 'title')) ||
                          (row.id === 'spec' &&
                            ev.issues.some(
                              (i) => i.severity === 'BLOCK' && i.field === 'specText',
                            )) ||
                          (row.id === 'carton' &&
                            listings[mkt].specImage.observedCartonCount !==
                              master.cartons.length) ||
                          (row.id === 'delivery' &&
                            ev.issues.some(
                              (i) =>
                                i.severity === 'BLOCK' &&
                                (i.field === 'purchaseHint' || i.field === 'service'),
                            ));

                        return (
                          <td
                            key={mkt}
                            className={`border-l border-[#EAE5D9] px-4 py-3.5 ${
                              hasCellBlock ? 'bg-[#FDF4F2]' : ''
                            }`}
                          >
                            {renderCellContent(row.id, mkt)}
                          </td>
                        );
                      })}
                    </tr>
                  ))
                )}
              </tbody>

              <tfoot>
                <tr className="border-t border-[#D6D0C3] bg-[#FAF7F0]">
                  <td colSpan={2} className="px-4 py-3 text-[12px] text-[#5C5E55]">
                    点击任意站点可打开右侧审校详情，放大核查规格图与主档差异
                  </td>
                  {MARKETS.map((mkt) => {
                    const ev = evaluations[mkt];
                    return (
                      <td key={mkt} className="border-l border-[#E5DFD2] px-4 py-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <Button
                            variant="secondary"
                            size="xs"
                            onClick={() => setInspectMarket(mkt)}
                          >
                            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>审校详情</span>
                          </Button>
                          {!ev.publishAllowed ? (
                            <Button
                              variant="danger"
                              size="xs"
                              onClick={() => onRestoreMarket(mkt)}
                            >
                              <RotateCcw className="h-3 w-3" aria-hidden="true" />
                              <span>恢复核准值</span>
                            </Button>
                          ) : (
                            <Button
                              variant="ghost"
                              size="xs"
                              onClick={() => onSelectSingleMarket(mkt)}
                            >
                              <span>去展厅</span>
                              <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                            </Button>
                          )}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      </div>

      {/* Right-Side Inspection Sheet (Magnified Spec Sheet + Exact Conflicts + One-Click Restore) */}
      <Sheet open={inspectMarket !== null} onOpenChange={(o) => !o && setInspectMarket(null)}>
        {inspectMarket && inspectedEval && inspectedListing && inspectedService && (
          <SheetContent
            title={`${MARKET_NAME_ZH[inspectMarket]}站点审校详情`}
            description={`当前款号：${master.designNameZh} (${master.sku}) · ${inspectedService.priceDisplay}`}
          >
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-lg)] border border-[#E2DCCF] bg-[#FAF7F0] px-3.5 py-2.5">
                <div className="flex items-center gap-2">
                  {getMarketStatusBadge(inspectMarket)}
                  <span className="text-[12px] text-[#5C5E55]">
                    {inspectedEval.projectionDigest === baselineDigests[inspectMarket]
                      ? '与主档基线完全一致（未受他国改动影响）'
                      : inspectedEval.publishAllowed
                        ? '已按新条款独立更新并通过审校（他国未受影响）'
                        : '当前站点存在冲突或待复核内容'}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {!inspectedEval.publishAllowed && (
                    <Button
                      variant="danger"
                      size="sm"
                      onClick={() => onRestoreMarket(inspectMarket)}
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>恢复核准值</span>
                    </Button>
                  )}
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      const target = inspectMarket;
                      setInspectMarket(null);
                      onSelectSingleMarket(target);
                    }}
                  >
                    <span>打开商品展厅</span>
                    <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                </div>
              </div>

              {/* Active Conflicts List */}
              {inspectedEval.issues.filter((i) => i.severity === 'BLOCK').length > 0 ? (
                <div className="space-y-2">
                  <div className="text-[13px] font-semibold text-[#B8352B]">
                    已拦截的事实冲突（禁止上架）
                  </div>
                  {inspectedEval.issues
                    .filter((i) => i.severity === 'BLOCK')
                    .map((iss) => (
                      <div
                        key={iss.id}
                        className="rounded-[var(--radius-lg)] border border-[#B8352B]/40 bg-[#FDF2F0] p-3 text-[12.5px]"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-[#B8352B]">{iss.messageZh}</span>
                          <Badge tone="danger">退回：{ROLE_NAME_ZH[iss.owner]}</Badge>
                        </div>
                        <div className="mt-2 grid grid-cols-1 gap-1.5 border-t border-[#B8352B]/20 pt-2 text-[12px]">
                          <div>
                            <span className="text-[#6B6B63]">主档标准：</span>
                            <span className="font-medium text-[#1F211C]">{iss.expectedText}</span>
                          </div>
                          <div>
                            <span className="text-[#6B6B63]">站点实际：</span>
                            <span className="font-medium text-[#B8352B]">{iss.observedText}</span>
                          </div>
                        </div>
                      </div>
                    ))}
                </div>
              ) : (
                <div className="rounded-[var(--radius-lg)] border border-[#23533A]/30 bg-[#EDF4EF] px-3.5 py-2.5 text-[12.5px] text-[#23533A]">
                  本站点文案、尺寸、分箱图与主档核准值零冲突。
                </div>
              )}

              {/* Magnified Spec Sheet Preview */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[13px] font-semibold text-[#1F211C]">规格图与箱数核验</span>
                  <span className="text-[12px] text-[#5C5E55]">
                    主档锁定 {master.cartons.length} 箱 · 图面标注{' '}
                    {inspectedListing.specImage.observedCartonCount} 箱
                  </span>
                </div>
                <div className="overflow-hidden rounded-[var(--radius-card)] border border-[#D6D0C3] bg-[#FFFDF7] p-2">
                  <SpecSheetPreviewSvg master={master} specImage={inspectedListing.specImage} />
                </div>
              </div>

              {/* Delivery & Service Detail */}
              <div className="rounded-[var(--radius-lg)] border border-[#E2DCCF] bg-[#FAF7F0] p-3.5 text-[12.5px]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-semibold text-[#1F211C]">地区配送与安装条款</div>
                  {inspectMarket === 'SG' && (
                    <Button
                      variant="secondary"
                      size="xs"
                      onClick={() =>
                        onSelectSingaporeStage(
                          hasSingaporeZoneAPaidInstall(inspectedService)
                            ? 'STAGE_1_DOWNSTAIRS_ONLY'
                            : 'STAGE_2_ZONE_A_PAID_INSTALL',
                        )
                      }
                    >
                      {hasSingaporeZoneAPaidInstall(inspectedService)
                        ? '切回首版（不含安装）'
                        : '切换第二版：邮区 A 付费安装'}
                    </Button>
                  )}
                </div>
                <div className="mt-1.5 space-y-1 text-[#5C5E55]">
                  <div>
                    送达方式：
                    <strong className="text-[#1F211C]">
                      {DELIVERY_POINT_ZH[inspectedService.deliveryPoint]}
                    </strong>{' '}
                    ·{' '}
                    {hasSingaporeZoneAPaidInstall(inspectedService)
                      ? '示例邮区 A 可预约付费安装'
                      : INSTALL_ZH[inspectedService.installation]}
                  </div>
                  <div>覆盖说明：{inspectedService.coverageSummaryZh}</div>
                  <div>本地化说明：{inspectedService.adaptationReasonZh}</div>
                </div>
                {inspectedService.zones.length > 0 && (
                  <div className="mt-2.5 space-y-1.5 border-t border-[#E5DFD2] pt-2.5">
                    <div className="text-[11.5px] font-medium text-[#5C5E55]">分区明细</div>
                    <div className="space-y-1">
                      {inspectedService.zones.map((z) => (
                        <div
                          key={z.zoneId}
                          className="flex items-start justify-between gap-2 rounded-[var(--radius-sm)] border border-[#E5DFD2] bg-[#FFFDF7] px-2.5 py-1.5 text-[12px]"
                        >
                          <div className="min-w-0">
                            <div className="font-medium text-[#1F211C]">{z.labelZh}</div>
                            <div className="text-[11px] text-[#6B6B63]">{z.noteZh}</div>
                          </div>
                          <Badge tone={z.coverage === 'COVERED' ? 'pass' : 'warn'}>
                            {z.coverage === 'COVERED' ? '已核实' : '待核实'}
                          </Badge>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </SheetContent>
        )}
      </Sheet>
    </main>
  );
};
