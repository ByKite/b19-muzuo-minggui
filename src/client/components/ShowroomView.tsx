import React, { useState } from 'react';
import { AlertTriangle, ArrowRight, Compass, Edit3, RotateCcw } from 'lucide-react';
import { MARKETS } from '../../shared/engine';
import type {
  FurnitureMaster,
  Market,
  MarketGateEvaluation,
  MarketListing,
  RegionalService,
  RouteFitSummary,
} from '../../shared/types';

interface ShowroomViewProps {
  readonly master: FurnitureMaster;
  readonly market: Market;
  readonly service: RegionalService;
  readonly listing: MarketListing;
  readonly evaluation: MarketGateEvaluation;
  readonly evaluations: Record<Market, MarketGateEvaluation>;
  readonly routeFit: RouteFitSummary;
  readonly wholeMarginCm: number;
  readonly splitMarginCm: number;
  readonly splitOverallStatus: RouteFitSummary['overallStatus'];
  readonly onSelectMarket: (market: Market) => void;
  readonly onOpenFitCheck: () => void;
  readonly onUpdateListingPatch: (
    patch: Partial<Pick<MarketListing, 'title' | 'specText' | 'purchaseHint'>>,
  ) => void;
  readonly onRestoreMarket: () => void;
  readonly onApproveCleanEdit: () => void;
  readonly onLogBuyerQuestion: (
    category: 'FIT' | 'MATERIAL' | 'DELIVERY',
    questionZh: string,
  ) => void;
  readonly onTriggerCta: () => void;
  readonly onHoverAnchor: (field: string | null) => void;
}

const MOBILE_MARKET_LABEL: Record<Market, string> = {
  CN: '中国 CN',
  SG: '新加坡 SG',
  TH: '泰国 TH',
  MY: '马来 MY',
};

const TIER_DESCRIPTION: Record<FurnitureMaster['muyeTier'], { readonly title: string; readonly note: string }> = {
  净: {
    title: '控制差异',
    note: '优先考虑稳定、协调与秩序感，精选浅色均匀木理，让桌面与空间界面保持克制。',
  },
  然: {
    title: '接受差异',
    note: '保留天然木材合理的色差、纹理与结疤，让每件木作拥有真实而不过度张扬的自然变化。',
  },
  野: {
    title: '放大差异',
    note: '主动呈现长板大尺度木理与自然肌理，让材料的触感与时间痕迹成为空间的主角。',
  },
};

export const ShowroomView: React.FC<ShowroomViewProps> = ({
  master,
  market,
  service,
  listing,
  evaluation,
  evaluations,
  routeFit,
  wholeMarginCm,
  splitMarginCm,
  splitOverallStatus,
  onSelectMarket,
  onOpenFitCheck,
  onUpdateListingPatch,
  onRestoreMarket,
  onApproveCleanEdit,
  onLogBuyerQuestion,
  onTriggerCta,
  onHoverAnchor,
}) => {
  const [editingCopy, setEditingCopy] = useState(false);

  const fmtCm = (mm: number) => Math.round(mm / 10);
  const lCm = fmtCm(master.finished.lengthMm);
  const wCm = fmtCm(master.finished.widthMm);
  const hCm = fmtCm(master.finished.heightMm);

  const blockIssues = evaluation.issues.filter((i) => i.severity === 'BLOCK');
  const warnIssues = evaluation.issues.filter((i) => i.severity === 'WARN');

  const titleIssue = blockIssues.find((i) => i.field === 'title');
  const specIssue = blockIssues.find((i) => i.field === 'specText');
  const hintIssue = blockIssues.find(
    (i) => i.field === 'purchaseHint' || i.field === 'service',
  );

  const cta = routeFit.ctaAction;
  const ctaBlocked = cta.kind === 'BLOCKED_BY_COMPLIANCE';
  const isRouteWarning =
    cta.kind === 'BOOK_WALKUP_ASSESSMENT' || cta.kind === 'CONFIRM_DELIVERY_ZONE';

  const isEnMarket = market === 'SG' || market === 'MY';
  const qLabels = isEnMarket
    ? { fit: 'Will it fit?', surface: 'Surface?', delivery: 'Delivery?', ask: 'Ask us' }
    : { fit: '能进梯吗?', surface: '表面材质?', delivery: '配送范围?', ask: '追问' };

  const fitAnswer =
    splitOverallStatus === 'REVIEW'
      ? isEnMarket
        ? 'Re-measure needed · uncertainty covers margin'
        : '误差覆盖余量 · 需复测电梯/楼道净宽'
      : splitOverallStatus === 'WARN_TIGHT'
        ? isEnMarket
          ? `Tight (+${splitMarginCm.toFixed(1)} cm) · pre-confirm width`
          : `余量偏紧 (+${splitMarginCm.toFixed(1)} cm) · 发货前建议复核`
        : splitOverallStatus === 'BLOCKED' || splitMarginCm < 0
          ? isEnMarket
            ? `Lift/turn −${Math.abs(splitMarginCm).toFixed(1)} cm · carry-up check`
            : `电梯/拐角差 ${Math.abs(splitMarginCm).toFixed(1)} cm · 需评估搬楼`
          : wholeMarginCm < 0
            ? isEnMarket
              ? `${master.cartons.length} cartons +${splitMarginCm.toFixed(1)}cm (whole −${Math.abs(wholeMarginCm).toFixed(1)}cm)`
              : `拆腿 ${master.cartons.length} 箱 +${splitMarginCm.toFixed(1)}cm（整桌 −${Math.abs(wholeMarginCm).toFixed(1)}cm）`
            : isEnMarket
              ? `Yes · +${splitMarginCm.toFixed(1)} cm (${master.cartons.length} cartons)`
              : `可进 · 余量 +${splitMarginCm.toFixed(1)} cm (${master.cartons.length} 箱)`;

  const fitBadgeText =
    splitMarginCm >= 0
      ? `+${splitMarginCm.toFixed(1)} cm`
      : `−${Math.abs(splitMarginCm).toFixed(1)} cm`;

  const fitStatusTone =
    splitOverallStatus === 'BLOCKED' || splitMarginCm < 0
      ? 'text-[#B8352B]'
      : splitOverallStatus === 'REVIEW' || splitOverallStatus === 'WARN_TIGHT'
        ? 'text-[#9A5B13]'
        : 'text-[#23533A]';

  const surfaceAnswer = isEnMarket
    ? 'Natural oak veneer tabletop'
    : '北美白橡木贴面桌面 (非整板实木)';

  const controlledZoneDeliveryText =
    market === 'TH'
      ? 'พื้นที่จัดส่งรอตรวจสอบ · เช็กโซนจัดส่งก่อนสั่งซื้อ'
      : market === 'MY'
        ? 'Zon penghantaran belum disahkan · Semak poskod dahulu'
        : '配送范围待核 · 请先确认收货区域与运费';

  const safeConsumerDeliveryText = evaluation.requiresZoneInquiry
    ? controlledZoneDeliveryText
    : listing.purchaseHint;

  const tierInfo = TIER_DESCRIPTION[master.muyeTier];

  return (
    <main
      role="tabpanel"
      aria-label="商品展厅"
      className="min-w-0 flex-1 bg-[#F3F0E8] px-4 py-5 sm:px-6 sm:py-7 lg:px-10 lg:py-8"
    >
      <div className="mx-auto max-w-[1040px]">
        {/* Mobile-only 4-Market Switcher (keeps Room & Lift Fit Check tab uncluttered on phones) */}
        <div
          aria-label="切换销售国家站点"
          className="mb-4 grid grid-cols-4 border border-[#D6D0C3] bg-[#E8E3D8]/60 p-0.5 lg:hidden"
        >
          {MARKETS.map((mkt) => {
            const ev = evaluations[mkt];
            const active = market === mkt;
            return (
              <button
                key={mkt}
                type="button"
                onClick={() => onSelectMarket(mkt)}
                className={`btn-press flex min-h-[38px] items-center justify-center gap-1 text-[12.5px] transition-colors ${
                  active
                    ? 'bg-[#FFFDF7] font-semibold text-[#1F211C] shadow-[0_1px_2px_rgba(31,33,28,0.06)]'
                    : 'text-[#5C5E55]'
                }`}
              >
                <span>{MOBILE_MARKET_LABEL[mkt]}</span>
                <span
                  aria-hidden="true"
                  className={`inline-block h-1.5 w-1.5 rounded-full ${
                    ev.publishAllowed ? 'bg-[#23533A]' : 'bg-[#B8352B]'
                  }`}
                />
              </button>
            );
          })}
        </div>

        {/* Hard Compliance Block Alert Banner */}
        {blockIssues.length > 0 && (
          <div
            role="alert"
            className="mb-5 flex flex-wrap items-center justify-between gap-3 border border-[#B8352B] bg-[#FDF2F0] px-4 py-3"
          >
            <div className="flex items-start gap-2 text-[13px]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#B8352B]" aria-hidden="true" />
              <div>
                <span className="font-semibold text-[#B8352B]">
                  上架已阻断 ({blockIssues.length} 项与单源主档冲突 · {evaluation.effectiveReviewState})：
                </span>
                <span className="ml-1 text-[#1F211C]">
                  {blockIssues.map((i) => `[${i.ruleTag}] ${i.messageZh}`).join('；')}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={onRestoreMarket}
              className="btn-press inline-flex min-h-[36px] items-center gap-1.5 border border-[#1F211C] bg-[#FFFDF7] px-3 text-[12.5px] font-medium text-[#1F211C]"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>恢复主档值</span>
            </button>
          </div>
        )}

        {/* Stale Stamp Re-Review Banner */}
        {blockIssues.length === 0 && !evaluation.publishAllowed && warnIssues.length > 0 && (
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border border-[#9A5B13] bg-[#FBF4E6] px-4 py-2.5">
            <span className="text-[13px] text-[#1F211C]">
              版本已更新（零事实冲突），待签发审批戳 ({evaluation.effectiveReviewState})。
            </span>
            <button
              type="button"
              onClick={onApproveCleanEdit}
              className="btn-press min-h-[34px] bg-[#1F2A22] px-3 text-[12.5px] font-medium text-[#FFFDF7]"
            >
              签发审批戳
            </button>
          </div>
        )}

        {/* MUYE Editorial Showroom Split: Natural-Light Timber Photo + Consumer Buy Box */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:gap-10">
          {/* Left: Gallery Photograph */}
          <div className="lg:col-span-7">
            <figure className="m-0">
              <div className="overflow-hidden border border-[#D6D0C3] bg-[#E8E3D8]">
                <img
                  src={master.heroImage}
                  alt={listing.title}
                  className="block h-[240px] w-full object-cover sm:h-[340px] lg:h-[384px]"
                />
              </div>
              <figcaption className="mt-2.5 flex flex-wrap items-baseline justify-between gap-2 text-[12.5px] text-[#5C5E55]">
                <span>
                  沐野「<strong className="font-serif-muye font-semibold text-[#1F211C]">{master.muyeTier}</strong>」· {master.spaceSceneZh}
                </span>
                <span className="font-mono-tech text-[#7C5D43]">
                  成品 {lCm} × {wCm} × {hCm} cm
                </span>
              </figcaption>
            </figure>
          </div>

          {/* Right: MUYE Consumer Buy Box */}
          <div className="flex flex-col justify-between lg:col-span-5">
            <div>
              {/* Product Title + Quiet Inline Tamper Trigger */}
              <div
                data-claim-anchor="materials"
                onMouseEnter={() => onHoverAnchor('materials')}
                onMouseLeave={() => onHoverAnchor(null)}
                className={titleIssue ? 'border border-[#B8352B] bg-[#FDF2F0] p-2.5' : ''}
              >
                <div className="flex items-start justify-between gap-2.5">
                  {editingCopy ? (
                    <input
                      type="text"
                      aria-label="编辑商品标题"
                      value={listing.title}
                      onChange={(e) => onUpdateListingPatch({ title: e.target.value })}
                      className="w-full border border-[#7C5D43] bg-[#FFFDF7] px-2.5 py-1.5 text-[16px] font-semibold text-[#1F211C]"
                    />
                  ) : (
                    <h1 className="font-serif-muye text-[24px] leading-[1.3] font-semibold text-[#1F211C] sm:text-[27px]">
                      {listing.title}
                    </h1>
                  )}
                  <button
                    type="button"
                    onClick={() => setEditingCopy((e) => !e)}
                    title="在线改字测试防伪门禁"
                    className="btn-press inline-flex min-h-[32px] shrink-0 items-center gap-1 border border-[#BFB8A9] bg-[#FFFDF7] px-2.5 text-[12px] font-medium text-[#5C5E55] hover:border-[#1F211C] hover:text-[#1F211C]"
                  >
                    <Edit3 className="h-3 w-3" aria-hidden="true" />
                    <span>{editingCopy ? '完成' : '改字测防伪'}</span>
                  </button>
                </div>
                {titleIssue && (
                  <div className="mt-1.5 text-[12px] font-medium text-[#B8352B]">
                    {titleIssue.ruleTag} · {titleIssue.messageZh}（退回 {titleIssue.owner}）
                  </div>
                )}
              </div>

              {/* Price */}
              <div className="font-mono-tech mt-2.5 text-[23px] font-semibold text-[#1F211C] sm:text-[25px]">
                {service.priceDisplay}
              </div>

              {/* Dimension & Carton Subline (Anchor for walnut dashed SSOT leader line) */}
              <div
                data-claim-anchor="finished"
                onMouseEnter={() => onHoverAnchor('finished')}
                onMouseLeave={() => onHoverAnchor(null)}
                className={`mt-1 ${specIssue ? 'border border-[#B8352B] bg-[#FDF2F0] p-2' : ''}`}
              >
                {editingCopy ? (
                  <input
                    type="text"
                    aria-label="编辑规格说明"
                    value={listing.specText}
                    onChange={(e) => onUpdateListingPatch({ specText: e.target.value })}
                    className="font-mono-tech w-full border border-[#7C5D43] bg-[#FFFDF7] px-2 py-1 text-[16px] text-[#1F211C] sm:text-[13px]"
                  />
                ) : (
                  <div
                    data-claim-anchor="cartons"
                    className="font-mono-tech text-[13.5px] text-[#5C5E55]"
                  >
                    {listing.specText}
                  </div>
                )}
                {specIssue && (
                  <div className="mt-1 text-[12px] font-medium text-[#B8352B]">
                    {specIssue.ruleTag} · {specIssue.messageZh}
                  </div>
                )}
              </div>

              {/* 下单前三问 (MUYE Hairline Table) */}
              <div className="mt-5 border-t border-[#D6D0C3] pt-3.5">
                <div className="font-serif-muye text-[15px] font-semibold text-[#1F211C]">
                  下单前三问
                </div>

                <div className="mt-2 divide-y divide-[#DFD9CC] border-y border-[#DFD9CC] text-[13px]">
                  <div className="flex items-center justify-between gap-2 py-2.5">
                    <span className="w-[78px] shrink-0 font-medium text-[#1F211C]">{qLabels.fit}</span>
                    <span className={`min-w-0 flex-1 truncate font-medium ${fitStatusTone}`} title={fitAnswer}>
                      {fitAnswer}
                    </span>
                    <button
                      type="button"
                      onClick={onOpenFitCheck}
                      className="btn-press inline-flex min-h-[30px] shrink-0 items-center gap-0.5 text-[12.5px] font-semibold text-[#7C5D43] hover:text-[#1F2A22] hover:underline"
                    >
                      <span>{isEnMarket ? 'Fit Check' : '去测算'}</span>
                      <ArrowRight className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-2 py-2.5">
                    <span className="w-[78px] shrink-0 font-medium text-[#1F211C]">{qLabels.surface}</span>
                    <span className="min-w-0 flex-1 truncate text-[#5C5E55]" title={surfaceAnswer}>
                      {surfaceAnswer}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onLogBuyerQuestion('MATERIAL', `${market} 买家核实橡木贴面与基材保养`)
                      }
                      className="min-h-[30px] shrink-0 text-[12.5px] text-[#5C5E55] hover:text-[#1F211C] hover:underline"
                    >
                      {qLabels.ask}
                    </button>
                  </div>

                  <div
                    data-claim-anchor="service"
                    onMouseEnter={() => onHoverAnchor('service')}
                    onMouseLeave={() => onHoverAnchor(null)}
                    className={`py-2.5 ${hintIssue ? 'bg-[#FDF2F0] px-2 ring-1 ring-[#B8352B]' : ''}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="w-[78px] shrink-0 font-medium text-[#1F211C]">{qLabels.delivery}</span>
                      {editingCopy ? (
                        <input
                          type="text"
                          aria-label="编辑购买提示"
                          value={listing.purchaseHint}
                          onChange={(e) => onUpdateListingPatch({ purchaseHint: e.target.value })}
                          className="min-w-0 flex-1 border border-[#7C5D43] bg-[#FFFDF7] px-2 py-1 text-[16px] text-[#1F211C] sm:text-[13px]"
                        />
                      ) : (
                        <span
                          className="min-w-0 flex-1 truncate text-[#5C5E55]"
                          title={safeConsumerDeliveryText}
                        >
                          {safeConsumerDeliveryText}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          onLogBuyerQuestion('DELIVERY', `${market} 买家追问跨海/离岛或步梯附加费`)
                        }
                        className="min-h-[30px] shrink-0 text-[12.5px] text-[#5C5E55] hover:text-[#1F211C] hover:underline"
                      >
                        {qLabels.ask}
                      </button>
                    </div>
                    {hintIssue && (
                      <div className="mt-1 text-[12px] font-medium text-[#B8352B]">
                        {hintIssue.ruleTag} · {hintIssue.messageZh}
                        {evaluation.requiresZoneInquiry ? '（买家端已屏蔽包邮字样）' : ''}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* MUYE Action Button Pair: Deep Pine Forest Primary + Warm Paper Outline Fit-Check Jump */}
            <div className="mt-5 space-y-2.5">
              {!ctaBlocked && isRouteWarning && cta.subNoteZh && (
                <div className="flex items-center gap-1.5 text-[12.5px] font-medium text-[#B8352B]">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{cta.subNoteZh}</span>
                </div>
              )}

              <button
                type="button"
                disabled={ctaBlocked}
                onClick={onTriggerCta}
                className={`btn-press flex min-h-[46px] w-full items-center justify-center px-5 py-2.5 text-center text-[13.5px] font-medium tracking-[0.04em] ${
                  ctaBlocked
                    ? 'cursor-not-allowed border border-[#B8352B] bg-[#FDF2F0] text-[#B8352B]'
                    : 'bg-[#1F2A22] text-[#FFFDF7] hover:bg-[#2B3A2F]'
                }`}
              >
                <span>
                  {cta.kind === 'ADD_TO_CART' && market === 'SG'
                    ? `Add to cart · ${master.cartons.length}-carton delivery`
                    : cta.labelLocal}
                </span>
              </button>

              <button
                type="button"
                onClick={onOpenFitCheck}
                className="btn-press flex min-h-[44px] w-full items-center justify-between border border-[#1F2A22]/75 bg-[#FFFDF7] px-4 text-[13px] font-medium text-[#1F2A22] hover:bg-[#E8E3D8]/60"
              >
                <span className="inline-flex items-center gap-2">
                  <Compass className="h-4 w-4 text-[#7C5D43]" aria-hidden="true" />
                  <span>进入独立入户测算 · 核验楼道与电梯</span>
                </span>
                <span className={`font-mono-tech inline-flex items-center gap-1 font-semibold ${fitStatusTone}`}>
                  <span>{fitBadgeText}</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
              </button>
            </div>
          </div>
        </div>

        {/* MUYE Editorial Craft Strip (Inspired by muyejiaju.cn/products/ 净·然·野 & Space Scale) */}
        <section
          aria-label="木作材系与空间尺度说明"
          className="mt-8 grid grid-cols-1 gap-5 border-t border-[#D6D0C3] pt-6 sm:grid-cols-3 sm:gap-0 sm:divide-x sm:divide-[#D6D0C3]"
        >
          <div className="sm:pr-6">
            <div className="flex items-baseline gap-2.5">
              <span className="font-serif-muye text-[28px] leading-none font-medium text-[#1F211C]">
                {master.muyeTier}
              </span>
              <span className="text-[13px] font-semibold tracking-[0.04em] text-[#7C5D43]">
                {tierInfo.title}
              </span>
            </div>
            <p className="mt-2 mb-0 text-[13px] leading-relaxed text-[#5C5E55]">
              {tierInfo.note}
            </p>
          </div>

          <div className="sm:px-6">
            <h2 className="font-serif-muye m-0 text-[15px] font-semibold text-[#1F211C]">
              餐厅建议落位空间
            </h2>
            <div className="font-mono-tech mt-1.5 text-[18px] font-semibold text-[#1F211C]">
              ≥ {lCm + 160} × {wCm + 160} cm
            </div>
            <p className="mt-1 mb-0 text-[13px] leading-relaxed text-[#5C5E55]">
              四周各预留 80 cm 抽椅与通行净距。{master.careNotesZh}
            </p>
          </div>

          <div className="sm:pl-6">
            <h2 className="font-serif-muye m-0 text-[15px] font-semibold text-[#1F211C]">
              分箱与拆腿规格
            </h2>
            <p className="mt-1.5 mb-0 text-[13px] text-[#5C5E55]">{master.detachablePartsZh}</p>
            <div className="font-mono-tech mt-1.5 space-y-0.5 text-[12.5px] text-[#1F211C]">
              {master.cartons.map((c) => (
                <div key={c.id}>
                  {c.labelZh}：
                  {c.outerDimensions
                    ? `${fmtCm(c.outerDimensions.lengthMm)} × ${fmtCm(c.outerDimensions.widthMm)} × ${fmtCm(c.outerDimensions.heightMm)} cm`
                    : '待补测'}
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>
    </main>
  );
};
