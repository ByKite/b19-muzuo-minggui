import React, { useState } from 'react';
import { AlertTriangle, Edit3, RotateCcw } from 'lucide-react';
import type {
  BuildingPathParams,
  FurnitureMaster,
  Market,
  MarketGateEvaluation,
  MarketListing,
  RegionalService,
  RouteFitSummary,
} from '../../shared/types';
import { FitCheckWidget } from './FitCheckWidget';

interface ShowroomViewProps {
  readonly master: FurnitureMaster;
  readonly market: Market;
  readonly service: RegionalService;
  readonly listing: MarketListing;
  readonly evaluation: MarketGateEvaluation;
  readonly building: BuildingPathParams;
  readonly carryMode: 'WHOLE_TABLE' | 'SPLIT_CARTONS';
  readonly inspectAngleDeg: number;
  readonly routeFit: RouteFitSummary;
  readonly wholeMarginCm: number;
  readonly splitMarginCm: number;
  readonly splitOverallStatus: RouteFitSummary['overallStatus'];
  readonly onUpdateListingPatch: (
    patch: Partial<Pick<MarketListing, 'title' | 'specText' | 'purchaseHint'>>,
  ) => void;
  readonly onRestoreMarket: () => void;
  readonly onApproveCleanEdit: () => void;
  readonly onSelectBuildingPreset: (presetId: string) => void;
  readonly onUpdateBuilding: (patch: Partial<BuildingPathParams>) => void;
  readonly onChangeCarryMode: (mode: 'WHOLE_TABLE' | 'SPLIT_CARTONS') => void;
  readonly onChangeInspectAngle: (deg: number) => void;
  readonly onOpenPhotoCalibrator: (scene: 'ELEVATOR_FLOOR' | 'CORRIDOR_CORNER') => void;
  readonly onLogBuyerQuestion: (category: 'FIT' | 'MATERIAL' | 'DELIVERY', questionZh: string) => void;
  readonly onTriggerCta: () => void;
  readonly onHoverAnchor: (field: string | null) => void;
}

const RoomClearanceSvg: React.FC<{ readonly master: FurnitureMaster }> = ({ master }) => {
  const lCm = Math.round(master.finished.lengthMm / 10);
  const wCm = Math.round(master.finished.widthMm / 10);
  const roomL = lCm + 160;
  const roomW = wCm + 160;

  return (
    <svg
      viewBox="0 0 480 280"
      className="block h-[220px] w-full border border-[#E1E3E0] bg-[#FAFBF9] sm:h-[296px]"
      role="img"
      aria-label="餐厅落位与抽椅净距平面图"
    >
      <rect x="36" y="24" width="408" height="232" fill="#FFFFFF" stroke="#141615" strokeWidth="1.5" />
      <rect
        x="96"
        y="56"
        width="288"
        height="168"
        fill="rgba(35, 82, 154, 0.04)"
        stroke="#23529A"
        strokeWidth="1"
        strokeDasharray="5 4"
      />
      <rect x="148" y="94" width="184" height="92" fill="#EFECE4" stroke="#141615" strokeWidth="1.5" />
      <text
        x="240"
        y="138"
        textAnchor="middle"
        fontSize="12"
        fontFamily="var(--font-mono)"
        fontWeight="600"
        fill="#141615"
      >
        {lCm} × {wCm} cm
      </text>
      <text x="240" y="155" textAnchor="middle" fontSize="10" fontFamily="var(--font-mono)" fill="#525854">
        {master.sku}
      </text>
      <text x="240" y="45" textAnchor="middle" fontSize="10.5" fontFamily="var(--font-mono)" fill="#23529A">
        建议最小落位空间 ≥ {roomL} × {roomW} cm（四周预留 80cm 抽椅位）
      </text>
    </svg>
  );
};

export const ShowroomView: React.FC<ShowroomViewProps> = ({
  master,
  market,
  service,
  listing,
  evaluation,
  building,
  carryMode,
  inspectAngleDeg,
  routeFit,
  wholeMarginCm,
  splitMarginCm,
  splitOverallStatus,
  onUpdateListingPatch,
  onRestoreMarket,
  onApproveCleanEdit,
  onSelectBuildingPreset,
  onUpdateBuilding,
  onChangeCarryMode,
  onChangeInspectAngle,
  onOpenPhotoCalibrator,
  onLogBuyerQuestion,
  onTriggerCta,
  onHoverAnchor,
}) => {
  const [editingCopy, setEditingCopy] = useState(false);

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
        ? 'Re-measure needed · uncertainty covers clearance'
        : '误差覆盖余量 · 需复测电梯/楼道净宽'
      : splitOverallStatus === 'WARN_TIGHT'
        ? isEnMarket
          ? `Tight (+${splitMarginCm.toFixed(1)} cm) · pre-confirm width`
          : `余量偏紧 (+${splitMarginCm.toFixed(1)} cm) · 建议发货前复核`
        : splitOverallStatus === 'BLOCKED' || splitMarginCm < 0
          ? isEnMarket
            ? `Lift/turn −${Math.abs(splitMarginCm).toFixed(1)} cm · carry-up check needed`
            : `电梯/拐角差 ${Math.abs(splitMarginCm).toFixed(1)} cm · 需评估搬楼`
          : wholeMarginCm < 0
            ? isEnMarket
              ? `Yes · ${master.cartons.length} cartons (+${splitMarginCm.toFixed(1)} cm; whole −${Math.abs(wholeMarginCm).toFixed(1)} cm)`
              : `拆腿 ${master.cartons.length} 箱可过 (+${splitMarginCm.toFixed(1)} cm；整桌 −${Math.abs(wholeMarginCm).toFixed(1)} cm)`
            : isEnMarket
              ? `Yes · +${splitMarginCm.toFixed(1)} cm clearance (${master.cartons.length} cartons)`
              : `可进 · 余量 +${splitMarginCm.toFixed(1)} cm (${master.cartons.length} 箱)`;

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

  return (
    <main className="min-w-0 flex-1 bg-white px-4 py-4 sm:px-6 sm:py-6 lg:px-8 lg:py-6">
      <div className="mx-auto max-w-[1060px]">
        {/* Hard Compliance Block Alert Banner */}
        {blockIssues.length > 0 && (
          <div
            role="alert"
            className="mb-4 flex flex-wrap items-center justify-between gap-2.5 border border-[#C2362B] bg-[#FFF5F4] px-3.5 py-2.5"
          >
            <div className="flex items-start gap-2 text-[13px]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#C2362B]" />
              <div>
                <span className="font-semibold text-[#C2362B]">
                  上架已阻断 ({blockIssues.length} 项与单源主档冲突 · {evaluation.effectiveReviewState})：
                </span>
                <span className="ml-1 text-[#141615]">
                  {blockIssues.map((i) => `[${i.ruleTag}] ${i.messageZh}`).join('；')}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={onRestoreMarket}
              className="btn-press inline-flex min-h-[34px] items-center gap-1 border border-[#141615] bg-white px-2.5 text-[12px] font-medium text-[#141615]"
            >
              <RotateCcw className="h-3 w-3" />
              <span>恢复主档值</span>
            </button>
          </div>
        )}

        {/* Stale Stamp Re-Review Banner */}
        {blockIssues.length === 0 && !evaluation.publishAllowed && warnIssues.length > 0 && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2.5 border border-[#A86B14] bg-[#A86B14]/[0.08] px-3.5 py-2">
            <span className="text-[13px] text-[#141615]">
              版本已更新（零事实冲突），待签发审批戳 ({evaluation.effectiveReviewState})。
            </span>
            <button
              type="button"
              onClick={onApproveCleanEdit}
              className="btn-press min-h-[32px] bg-[#1E3F2B] px-2.5 text-[12px] font-medium text-white"
            >
              签发审批戳
            </button>
          </div>
        )}

        {/* Top Showroom Split: Left Natural-Light Furniture Photo + Right Consumer Buy Box (Matches v2_showroom_fit_pass.png) */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:gap-7">
          <div className="lg:col-span-7">
            <div className="overflow-hidden bg-[#F2F1ED]">
              <img
                src={master.heroImage}
                alt={listing.title}
                className="block h-[220px] w-full object-cover sm:h-[296px] lg:h-[314px]"
              />
            </div>
          </div>

          {/* Right Consumer Buy Box (Exact Hierarchy of v2_showroom_fit_pass.png) */}
          <div className="flex flex-col justify-between lg:col-span-5">
            <div>
              {/* Product Title + Quiet Inline Tamper Trigger */}
              <div
                data-claim-anchor="materials"
                onMouseEnter={() => onHoverAnchor('materials')}
                onMouseLeave={() => onHoverAnchor(null)}
                className={titleIssue ? 'border border-[#C2362B] bg-[#FFF5F4] p-2' : ''}
              >
                <div className="flex items-start justify-between gap-2">
                  {editingCopy ? (
                    <input
                      type="text"
                      aria-label="编辑商品标题"
                      value={listing.title}
                      onChange={(e) => onUpdateListingPatch({ title: e.target.value })}
                      className="w-full border border-[#23529A] bg-white px-2.5 py-1.5 text-[16px] font-semibold text-[#141615]"
                    />
                  ) : (
                    <h1 className="text-[20px] leading-snug font-bold tracking-tight text-[#141615] sm:text-[22px]">
                      {listing.title}
                    </h1>
                  )}
                  <button
                    type="button"
                    onClick={() => setEditingCopy((e) => !e)}
                    title="在线改字测试防伪门禁"
                    className="btn-press inline-flex min-h-[28px] shrink-0 items-center gap-1 border border-[#D4D7D3] bg-white px-2 text-[11.5px] font-medium text-[#525854] hover:border-[#141615] hover:text-[#141615]"
                  >
                    <Edit3 className="h-3 w-3" />
                    <span>{editingCopy ? '完成' : '改字测防伪'}</span>
                  </button>
                </div>
                {titleIssue && (
                  <div className="mt-1 text-[12px] font-medium text-[#C2362B]">
                    {titleIssue.ruleTag} · {titleIssue.messageZh}（退回 {titleIssue.owner}）
                  </div>
                )}
              </div>

              {/* Price */}
              <div className="font-mono-tech mt-1.5 text-[21px] font-bold text-[#141615] sm:text-[23px]">
                {service.priceDisplay}
              </div>

              {/* Dimension & Carton Subline (Target of horizontal blue dashed leader line in v2_showroom_fit_pass.png) */}
              <div
                data-claim-anchor="finished"
                onMouseEnter={() => onHoverAnchor('finished')}
                onMouseLeave={() => onHoverAnchor(null)}
                className={`mt-1 ${specIssue ? 'border border-[#C2362B] bg-[#FFF5F4] p-1.5' : ''}`}
              >
                {editingCopy ? (
                  <input
                    type="text"
                    aria-label="编辑规格说明"
                    value={listing.specText}
                    onChange={(e) => onUpdateListingPatch({ specText: e.target.value })}
                    className="font-mono-tech w-full border border-[#23529A] bg-white px-2 py-1 text-[16px] text-[#141615] sm:text-[13px]"
                  />
                ) : (
                  <div
                    data-claim-anchor="cartons"
                    className="font-mono-tech text-[13.5px] text-[#525854]"
                  >
                    {listing.specText}
                  </div>
                )}
                {specIssue && (
                  <div className="mt-1 text-[12px] font-medium text-[#C2362B]">
                    {specIssue.ruleTag} · {specIssue.messageZh}
                  </div>
                )}
              </div>

              {/* Open Inline "下单前三问" 3-Row Hairline Table (Matches v2_showroom_fit_pass.png) */}
              <div className="mt-3.5 border-t border-[#E4E6E3] pt-3">
                <div className="text-[14px] font-bold text-[#141615]">下单前三问</div>

                <div className="mt-1.5 divide-y divide-[#ECEEEB] border-y border-[#ECEEEB] text-[12.5px]">
                  <div className="flex items-center justify-between gap-2 py-2">
                    <span className="w-20 shrink-0 font-semibold text-[#141615]">{qLabels.fit}</span>
                    <span className="min-w-0 flex-1 truncate text-[#424844]">{fitAnswer}</span>
                    <button
                      type="button"
                      onClick={() =>
                        onLogBuyerQuestion('FIT', `${market} 买家追问电梯/步梯入户净宽评估`)
                      }
                      className="shrink-0 text-[12px] text-[#666C68] hover:text-[#23529A] hover:underline"
                    >
                      {qLabels.ask}
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-2 py-2">
                    <span className="w-20 shrink-0 font-semibold text-[#141615]">{qLabels.surface}</span>
                    <span className="min-w-0 flex-1 truncate text-[#424844]">{surfaceAnswer}</span>
                    <button
                      type="button"
                      onClick={() =>
                        onLogBuyerQuestion('MATERIAL', `${market} 买家核实橡木贴面与基材保养`)
                      }
                      className="shrink-0 text-[12px] text-[#666C68] hover:text-[#23529A] hover:underline"
                    >
                      {qLabels.ask}
                    </button>
                  </div>

                  <div
                    data-claim-anchor="service"
                    onMouseEnter={() => onHoverAnchor('service')}
                    onMouseLeave={() => onHoverAnchor(null)}
                    className={`py-2 ${hintIssue ? 'bg-[#FFF5F4] px-1.5 ring-1 ring-[#C2362B]' : ''}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="w-20 shrink-0 font-semibold text-[#141615]">{qLabels.delivery}</span>
                      {editingCopy ? (
                        <input
                          type="text"
                          aria-label="编辑购买提示"
                          value={listing.purchaseHint}
                          onChange={(e) => onUpdateListingPatch({ purchaseHint: e.target.value })}
                          className="min-w-0 flex-1 border border-[#23529A] bg-white px-2 py-1 text-[16px] text-[#141615] sm:text-[12.5px]"
                        />
                      ) : (
                        <span
                          className="min-w-0 flex-1 truncate text-[#424844]"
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
                        className="shrink-0 text-[12px] text-[#666C68] hover:text-[#23529A] hover:underline"
                      >
                        {qLabels.ask}
                      </button>
                    </div>
                    {hintIssue && (
                      <div className="mt-1 text-[11.5px] font-medium text-[#C2362B]">
                        {hintIssue.ruleTag} · {hintIssue.messageZh}
                        {evaluation.requiresZoneInquiry ? '（买家端已屏蔽包邮字样）' : ''}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Primary Dynamic CTA (Matches v2_showroom_fit_pass.png & v2_lift_block_drawer.png) */}
            <div className="mt-4">
              {!ctaBlocked && isRouteWarning && cta.subNoteZh && (
                <div className="mb-1.5 flex items-center gap-1.5 text-[12.5px] font-medium text-[#C2362B]">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  <span>{cta.subNoteZh}</span>
                </div>
              )}

              <button
                type="button"
                disabled={ctaBlocked}
                onClick={onTriggerCta}
                className={`btn-press flex min-h-[44px] w-full items-center justify-center px-4 py-2.5 text-center text-[14px] font-semibold ${
                  ctaBlocked
                    ? 'cursor-not-allowed border border-[#C2362B] bg-[#FDECEB] text-[#C2362B]'
                    : 'bg-[#111312] text-white hover:bg-[#232725]'
                }`}
              >
                <span>
                  {cta.kind === 'ADD_TO_CART' && market === 'SG'
                    ? `Add to cart · ${master.cartons.length}-carton delivery`
                    : cta.labelLocal}
                </span>
              </button>
            </div>
          </div>
        </div>

        <FitCheckWidget
          building={building}
          carryMode={carryMode}
          inspectAngleDeg={inspectAngleDeg}
          routeFit={routeFit}
          detachableLegs={master.detachableLegs}
          onSelectPreset={onSelectBuildingPreset}
          onUpdateBuilding={onUpdateBuilding}
          onChangeCarryMode={onChangeCarryMode}
          onChangeInspectAngle={onChangeInspectAngle}
          onOpenPhotoCalibrator={onOpenPhotoCalibrator}
        />
      </div>
    </main>
  );
};
