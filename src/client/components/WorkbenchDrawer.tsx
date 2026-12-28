import React, { useState } from 'react';
import { ChevronDown, ChevronUp, Download, Send } from 'lucide-react';
import {
  cleanListing,
  CONTROLLED_GLOSSARY,
  evaluateMarketListing,
  MARKETS,
  runBatchCatalogAudit,
  trialCustomerServiceReply,
} from '../../shared/engine';
import type {
  BuyerFaqStats,
  DeliveryPoint,
  FurnitureMaster,
  Market,
  MarketGateEvaluation,
  MarketListing,
  RegionalService,
  RouteFitSummary,
  WorkflowTicket,
} from '../../shared/types';

interface WorkbenchDrawerProps {
  readonly open: boolean;
  readonly onToggleOpen: () => void;
  readonly activeSku: string;
  readonly activeMarket: Market;
  readonly masters: readonly FurnitureMaster[];
  readonly services: readonly RegionalService[];
  readonly listings: readonly MarketListing[];
  readonly currentEvaluations: Record<Market, MarketGateEvaluation>;
  readonly baselineDigests: Record<Market, string>;
  readonly routeFit: RouteFitSummary;
  readonly tickets: readonly WorkflowTicket[];
  readonly faqStats: BuyerFaqStats;
  readonly aiModeLabel: string;
  readonly onUpdateRegionalService: (
    market: Market,
    patch: Partial<RegionalService>,
  ) => void;
  readonly onAppendTicketsAndFaq: (
    newTickets: readonly WorkflowTicket[],
    nextStats?: BuyerFaqStats,
  ) => void;
  readonly onResolveTicket: (ticketId: string) => void;
}

type DrawerTab = 'SETS' | 'FLOW' | 'WORTH' | 'VALUE' | 'FOLLOW';

const CS_TRIAL_SAMPLES = [
  {
    label: '违规试答 1：向新加坡买家承诺整桌全实木',
    text: 'Hi! Yes, this dining table is 100% solid oak wood throughout, very heavy and natural.',
  },
  {
    label: '违规试答 2：向泰国普吉离岛买家承诺包邮包安装',
    text: 'ลูกค้าภูเก็ตส่งฟรีและติดตั้งฟรีถึงบ้านเลยค่ะ (Free delivery & free installation to Phuket!)',
  },
  {
    label: '未知追问：桌腿用料主创是否已核准？',
    text: '请问这款餐桌的桌腿具体是什么木头材质？',
  },
  {
    label: '合规试答：如实告知橡木贴面与两箱拆腿入户规格',
    text: '您好，桌面为北美白橡木贴面结构，整套拆腿分 2 箱发货，95cm 直角楼道可顺利入户。',
  },
] as const;

export const WorkbenchDrawer: React.FC<WorkbenchDrawerProps> = ({
  open,
  onToggleOpen,
  activeSku,
  activeMarket,
  masters,
  services,
  listings,
  currentEvaluations,
  baselineDigests,
  routeFit,
  tickets,
  faqStats,
  onUpdateRegionalService,
  onAppendTicketsAndFaq,
  onResolveTicket,
}) => {
  const [tab, setTab] = useState<DrawerTab>('FLOW');
  const [csDraft, setCsDraft] = useState<string>(CS_TRIAL_SAMPLES[0].text);
  const [csResultMsg, setCsResultMsg] = useState<string | null>(null);

  const master = masters.find((m) => m.sku === activeSku) ?? masters[0]!;
  const skuServices = services.filter((s) => s.sku === activeSku);
  const skuListings = listings.filter((l) => l.sku === activeSku);
  const currentService = skuServices.find((s) => s.market === activeMarket)!;

  const blockedMarkets = MARKETS.filter((m) => !currentEvaluations[m].publishAllowed);
  const changedMarkets = MARKETS.filter(
    (m) => currentEvaluations[m].projectionDigest !== baselineDigests[m],
  );
  const unchangedCount = MARKETS.length - changedMarkets.length;
  const openTickets = tickets.filter((t) => t.status === 'OPEN');
  const batchReport = runBatchCatalogAudit(masters, services, listings);

  const handleRunCsTrial = () => {
    const cleanBase = cleanListing(master, currentService);
    const draftProbe = evaluateMarketListing(master, currentService, {
      ...cleanBase,
      specText: csDraft,
    });
    const rawViolations = draftProbe.issues.filter(
      (i) => i.severity === 'BLOCK' && i.field !== 'specImage',
    );
    const seen = new Set<string>();
    const violations = rawViolations.filter((v) => {
      const key = `${v.ruleTag}:${v.owner}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    if (violations.length > 0) {
      const created: WorkflowTicket[] = violations.map((v, idx) => ({
        ticketId: `CS-${tickets.length + idx + 101}`,
        sku: master.sku,
        market: activeMarket,
        createdAt: new Date().toISOString().slice(11, 19),
        fromRole: 'CS',
        toRole: v.owner,
        ruleTag: v.ruleTag,
        summaryZh: `客服拟回复违规拦截：${v.messageZh}`,
        status: 'OPEN',
      }));
      onAppendTicketsAndFaq(created);
      setCsResultMsg(
        `已拦截违规承诺 (${violations.map((i) => i.ruleTag).join(', ')})，自动建单退回 ${violations.map((i) => i.owner).join('/')}。`,
      );
      return;
    }

    if (/[?？]|请问|能否|多少/.test(csDraft)) {
      const trial = trialCustomerServiceReply(master, currentService, csDraft, faqStats);
      onAppendTicketsAndFaq(trial.ticket ? [trial.ticket] : [], trial.faqStats);
      setCsResultMsg(
        `受控答复：「${trial.replyZh}」${trial.ticket ? `（已流转至 ${trial.owner}）` : ''}`,
      );
      return;
    }

    setCsResultMsg('核验通过：客服答复与单源主档及地区履约规则一致。');
  };

  const handleExportJson = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      sku: activeSku,
      furnitureMaster: master,
      regionalServices: skuServices,
      marketListings: skuListings,
      evaluations: currentEvaluations,
      routeFitSummary: routeFit,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeSku}-ssot-package.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <footer className="safe-pb sticky bottom-0 z-30 border-t border-[#D6D0C3] bg-[#E8E3D8]/95 backdrop-blur-md">
      {/* Bottom Status Bar */}
      <div className="flex min-h-[40px] items-center justify-between gap-2 px-4 text-[12.5px]">
        <div className="no-scrollbar flex min-w-0 items-center gap-3 overflow-x-auto whitespace-nowrap">
          <div className="font-mono-tech flex items-center gap-2.5 font-semibold text-[#1F211C]">
            {MARKETS.map((m) => {
              const ev = currentEvaluations[m];
              return (
                <span key={m} className="inline-flex items-center gap-1">
                  <span>{m}</span>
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
                </span>
              );
            })}
          </div>

          <span className="text-[#BFB8A9]">·</span>

          {blockedMarkets.length > 0 ? (
            <span className="font-semibold text-[#B8352B]">
              {blockedMarkets.join('/')} 阻断 · 其余 {unchangedCount} 地 Δ0
            </span>
          ) : changedMarkets.length > 0 ? (
            <span className="font-medium text-[#7C5D43]">
              {changedMarkets.join('/')} 已调规则 · 其余 {unchangedCount} 地 Δ0
            </span>
          ) : (
            <span className="font-medium text-[#1F211C]">四地不变量 Δ0</span>
          )}

          <span className="hidden text-[#BFB8A9] md:inline">·</span>
          <span className="hidden text-[#5C5E55] md:inline">
            2/4 直售已核 (TH/MY 询区)
          </span>
        </div>

        <button
          type="button"
          onClick={onToggleOpen}
          className="btn-press inline-flex min-h-[34px] shrink-0 items-center gap-1 px-2 text-[12.5px] font-semibold whitespace-nowrap text-[#1F2A22] hover:text-[#7C5D43]"
        >
          <span>{open ? '收起工作台' : '展开工作台'}</span>
          {open ? (
            <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
          )}
        </button>
      </div>

      {/* Expanded L2 5-Tab Operational Workbench */}
      {open && (
        <div className="drawer-sheet h-[72dvh] overflow-y-auto border-t border-[#D6D0C3] bg-[#FFFDF7] sm:h-[340px]">
          {/* Underline Tab Bar */}
          <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-[#D6D0C3] bg-[#F3F0E8] px-4">
            <div className="no-scrollbar flex items-center gap-1 overflow-x-auto whitespace-nowrap">
              {(
                [
                  ['SETS', '主档三表'],
                  ['FLOW', `四岗流转 (${openTickets.length})`],
                  ['WORTH', '送装决策'],
                  ['VALUE', '咨询统计'],
                  ['FOLLOW', `批量与词库 (${batchReport.publishable}/${batchReport.total})`],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTab(id)}
                  className={`relative min-h-[42px] px-3 text-[13px] font-medium ${
                    tab === id
                      ? 'font-semibold text-[#1F2A22] after:absolute after:inset-x-2 after:bottom-0 after:border-b-[2.5px] after:border-[#1F2A22]'
                      : 'text-[#5C5E55] hover:text-[#1F211C]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={handleExportJson}
              className="btn-press inline-flex min-h-[32px] shrink-0 items-center gap-1 border border-[#BFB8A9] bg-[#FFFDF7] px-2.5 text-[12px] font-medium text-[#1F211C]"
            >
              <Download className="h-3 w-3" aria-hidden="true" />
              <span className="hidden sm:inline">导出三表 JSON</span>
              <span className="sm:hidden">JSON</span>
            </button>
          </div>

          <div className="p-4">
            {tab === 'FLOW' && (
              <div className="grid grid-cols-1 gap-5 text-[12.5px] lg:grid-cols-12">
                <div className="lg:col-span-7">
                  <div className="font-serif-muye mb-2 text-[14.5px] font-semibold text-[#1F211C]">
                    四岗流转 (主创 DESIGNER / 运营 OPS / 物流 LOGISTICS / 客服 CS)
                  </div>
                  <div className="overflow-x-auto border border-[#D6D0C3]">
                    <table className="w-full min-w-[460px] border-collapse text-left">
                      <thead className="bg-[#F3F0E8] text-[11.5px] text-[#5C5E55]">
                        <tr>
                          <th className="border-b border-[#D6D0C3] px-3 py-2">工单 / 时间</th>
                          <th className="border-b border-[#D6D0C3] px-3 py-2">岗位流向</th>
                          <th className="border-b border-[#D6D0C3] px-3 py-2">动作 / 规则说明</th>
                          <th className="border-b border-[#D6D0C3] px-3 py-2">状态</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E8E3D8]">
                        {tickets.map((t) => (
                          <tr
                            key={t.ticketId}
                            className={t.status === 'OPEN' ? 'bg-[#FDF2F0]' : ''}
                          >
                            <td className="font-mono-tech px-3 py-2 whitespace-nowrap">
                              {t.ticketId} · {t.createdAt}
                            </td>
                            <td className="font-mono-tech px-3 py-2 whitespace-nowrap">
                              {t.fromRole} → <strong>{t.toRole}</strong> ({t.market})
                            </td>
                            <td className="px-3 py-2">
                              <span className="font-mono-tech mr-1 font-semibold text-[#B8352B]">
                                [{t.ruleTag}]
                              </span>
                              {t.summaryZh}
                            </td>
                            <td className="px-3 py-2 whitespace-nowrap">
                              {t.status === 'OPEN' ? (
                                <button
                                  type="button"
                                  onClick={() => onResolveTicket(t.ticketId)}
                                  className="border border-[#23533A] bg-[#FFFDF7] px-2 py-0.5 text-[11px] font-medium text-[#23533A]"
                                >
                                  办结
                                </button>
                              ) : (
                                <span className="text-[#5C5E55]">已完成</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="border border-[#D6D0C3] bg-[#F3F0E8]/60 p-3.5 lg:col-span-5">
                  <div className="font-serif-muye text-[14px] font-semibold text-[#1F211C]">
                    客服防伪试答器 ({activeMarket})
                  </div>
                  <div className="mt-2 flex flex-col gap-1">
                    {CS_TRIAL_SAMPLES.map((s, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => setCsDraft(s.text)}
                        className="border border-[#D6D0C3] bg-[#FFFDF7] px-2.5 py-1.5 text-left text-[11.5px] text-[#1F211C] hover:border-[#7C5D43]"
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                  <textarea
                    rows={2}
                    value={csDraft}
                    onChange={(e) => setCsDraft(e.target.value)}
                    className="mt-2 w-full border border-[#BFB8A9] bg-[#FFFDF7] p-2 text-[16px] text-[#1F211C] sm:text-[12.5px]"
                  />
                  <button
                    type="button"
                    onClick={handleRunCsTrial}
                    className="btn-press mt-2 inline-flex min-h-[38px] items-center gap-1.5 bg-[#1F2A22] px-3.5 text-[12px] font-medium text-[#FFFDF7]"
                  >
                    <Send className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>校验话术并分流工单</span>
                  </button>
                  {csResultMsg && (
                    <div className="mt-2 border border-[#7C5D43]/40 bg-[#FFFDF7] px-2.5 py-1.5 text-[12px] text-[#1F211C]">
                      {csResultMsg}
                    </div>
                  )}
                </div>
              </div>
            )}

            {tab === 'WORTH' && (
              <div className="space-y-3 text-[12.5px]">
                <div className="font-serif-muye text-[14.5px] font-semibold text-[#1F211C]">
                  送装决策 · 配送主管退改期望损失对比 (Worth)
                </div>
                <div className="overflow-x-auto border border-[#D6D0C3]">
                  <table className="w-full min-w-[520px] border-collapse text-left">
                    <thead className="bg-[#F3F0E8] text-[11.5px] text-[#5C5E55]">
                      <tr>
                        <th className="border-b border-[#D6D0C3] px-3 py-2">当前及基准楼型</th>
                        <th className="border-b border-[#D6D0C3] px-3 py-2">首次成功率</th>
                        <th className="border-b border-[#D6D0C3] px-3 py-2">二次退改费</th>
                        <th className="border-b border-[#D6D0C3] px-3 py-2">无校验期望损失</th>
                        <th className="border-b border-[#D6D0C3] px-3 py-2">系统派单决策</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E8E3D8]">
                      <tr className={routeFit.deliveryDecision.triggerPreConfirmTicket ? 'bg-[#FDF2F0] font-medium' : 'bg-[#EDF4EF]'}>
                        <td className="px-3 py-2 font-semibold">
                          当前实测：{routeFit.deliveryDecision.cohortLabelZh}
                        </td>
                        <td className="font-mono-tech px-3 py-2">
                          {(routeFit.deliveryDecision.smoothedSuccessRate * 100).toFixed(1)}%
                        </td>
                        <td className="font-mono-tech px-3 py-2">
                          S$ {routeFit.deliveryDecision.failureCostSgd}
                        </td>
                        <td className="font-mono-tech px-3 py-2">
                          S$ {routeFit.deliveryDecision.expectedLossWithoutCheckSgd.toFixed(1)}
                        </td>
                        <td className={`px-3 py-2 font-semibold ${routeFit.deliveryDecision.triggerPreConfirmTicket ? 'text-[#B8352B]' : 'text-[#23533A]'}`}>
                          {routeFit.deliveryDecision.triggerPreConfirmTicket
                            ? `提前确认拆装/搬楼 (单均净止损 +S$${routeFit.deliveryDecision.netSavingPerOrderSgd.toFixed(1)})`
                            : '绿灯直发 · 按常规配送'}
                        </td>
                      </tr>
                      <tr>
                        <td className="px-3 py-2">示例组屋 85 cm 电梯门 (240 长桌)</td>
                        <td className="font-mono-tech px-3 py-2">62.0%</td>
                        <td className="font-mono-tech px-3 py-2">S$ 135</td>
                        <td className="font-mono-tech px-3 py-2">S$ 51.3</td>
                        <td className="px-3 py-2 font-medium text-[#B8352B]">提前确认拆装/搬楼</td>
                      </tr>
                      <tr>
                        <td className="px-3 py-2">公寓标准梯 (≥ 90 cm 门)</td>
                        <td className="font-mono-tech px-3 py-2">96.0%</td>
                        <td className="font-mono-tech px-3 py-2">S$ 135</td>
                        <td className="font-mono-tech px-3 py-2">S$ 5.4</td>
                        <td className="px-3 py-2 text-[#23533A]">按常规配送</td>
                      </tr>
                      <tr>
                        <td className="px-3 py-2">有货梯公寓 / 商业楼 (≥ 110 cm)</td>
                        <td className="font-mono-tech px-3 py-2">98.5%</td>
                        <td className="font-mono-tech px-3 py-2">S$ 135</td>
                        <td className="font-mono-tech px-3 py-2">S$ 2.0</td>
                        <td className="px-3 py-2 text-[#23533A]">按常规配送</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {tab === 'SETS' && (
              <div className="space-y-4 text-[12.5px]">
                <div>
                  <h4 className="font-serif-muye mb-1.5 text-[14px] font-semibold text-[#1F211C]">
                    表 1：家具主档 (FurnitureMaster · 单一事实源)
                  </h4>
                  <div className="overflow-x-auto border border-[#D6D0C3]">
                    <table className="w-full min-w-[540px] border-collapse text-left">
                      <thead className="bg-[#F3F0E8] text-[11.5px] text-[#5C5E55]">
                        <tr>
                          <th className="border-b border-[#D6D0C3] px-2.5 py-1.5">款号 / 名称</th>
                          <th className="border-b border-[#D6D0C3] px-2.5 py-1.5">成品尺寸</th>
                          <th className="border-b border-[#D6D0C3] px-2.5 py-1.5">部位材质</th>
                          <th className="border-b border-[#D6D0C3] px-2.5 py-1.5">拆装与箱数</th>
                          <th className="border-b border-[#D6D0C3] px-2.5 py-1.5">核准版本</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr>
                          <td className="font-mono-tech px-2.5 py-2 font-semibold">
                            {master.sku} · {master.designNameZh}
                          </td>
                          <td className="font-mono-tech px-2.5 py-2">
                            {master.finished.lengthMm}×{master.finished.widthMm}×{master.finished.heightMm} mm
                          </td>
                          <td className="px-2.5 py-2">
                            {master.materials
                              .map((m) => `${m.partLabelZh}:${m.species}/${m.construction}`)
                              .join('；')}
                          </td>
                          <td className="px-2.5 py-2">
                            {master.detachablePartsZh}（{master.cartons.length} 箱）
                          </td>
                          <td className="font-mono-tech px-2.5 py-2 font-semibold text-[#23533A]">
                            {master.approval} v{master.revision}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  <div>
                    <h4 className="font-serif-muye mb-1.5 text-[14px] font-semibold text-[#1F211C]">
                      表 2：地区服务 (RegionalService)
                    </h4>
                    <div className="overflow-x-auto border border-[#D6D0C3]">
                      <table className="w-full border-collapse text-left">
                        <thead className="bg-[#F3F0E8] text-[11.5px] text-[#5C5E55]">
                          <tr>
                            <th className="border-b border-[#D6D0C3] px-2 py-1.5">市场</th>
                            <th className="border-b border-[#D6D0C3] px-2 py-1.5">送达 / 安装</th>
                            <th className="border-b border-[#D6D0C3] px-2 py-1.5">核实态</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E8E3D8]">
                          {MARKETS.map((m) => {
                            const srv = skuServices.find((s) => s.market === m)!;
                            const isPending = m === 'TH' || m === 'MY';
                            return (
                              <tr key={m}>
                                <td className="font-mono-tech px-2 py-1.5 font-semibold">
                                  {m} (v{srv.revision})
                                </td>
                                <td className="px-2 py-1.5">
                                  <select
                                    aria-label={`调整 ${m} 送达条件`}
                                    disabled={isPending}
                                    value={srv.deliveryPoint}
                                    onChange={(e) => {
                                      const dp = e.target.value as DeliveryPoint;
                                      const summaryMap: Record<DeliveryPoint, string> = {
                                        DOWNSTAIRS: '仅送至楼下卸货点，入户搬楼与安装另计',
                                        DOORSTEP: '送至单元门口，入户与安装另计',
                                        ROOM_OF_CHOICE: '送货入户，电梯可达免搬楼费',
                                        PENDING_ZONE: srv.coverageSummaryZh,
                                      };
                                      onUpdateRegionalService(m, {
                                        deliveryPoint: dp,
                                        coverageSummaryZh: summaryMap[dp],
                                      });
                                    }}
                                    className="border border-[#BFB8A9] bg-[#FFFDF7] px-1.5 py-0.5 text-[12px] text-[#1F211C] disabled:bg-[#F3F0E8]"
                                  >
                                    <option value="DOWNSTAIRS">仅送楼下 (DOWNSTAIRS)</option>
                                    <option value="DOORSTEP">送至门口 (DOORSTEP)</option>
                                    <option value="ROOM_OF_CHOICE">送货入户 (ROOM_OF_CHOICE)</option>
                                    <option value="PENDING_ZONE">分区待核 (PENDING_ZONE)</option>
                                  </select>
                                  <span className="ml-1.5 text-[11.5px] text-[#5C5E55]">
                                    / {srv.installation}
                                  </span>
                                </td>
                                <td className="font-mono-tech px-2 py-1.5">{srv.verification}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  <div>
                    <h4 className="font-serif-muye mb-1.5 text-[14px] font-semibold text-[#1F211C]">
                      表 3：上架文案 (MarketListing)
                    </h4>
                    <div className="overflow-x-auto border border-[#D6D0C3]">
                      <table className="w-full border-collapse text-left">
                        <thead className="bg-[#F3F0E8] text-[11.5px] text-[#5C5E55]">
                          <tr>
                            <th className="border-b border-[#D6D0C3] px-2 py-1.5">站点 / 语种</th>
                            <th className="border-b border-[#D6D0C3] px-2 py-1.5">图箱数</th>
                            <th className="border-b border-[#D6D0C3] px-2 py-1.5">生效审核态</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E8E3D8]">
                          {MARKETS.map((m) => {
                            const lst = skuListings.find((l) => l.market === m)!;
                            const ev = currentEvaluations[m];
                            return (
                              <tr key={m}>
                                <td className="font-mono-tech px-2 py-1.5">
                                  {m} · {lst.language}
                                </td>
                                <td className="font-mono-tech px-2 py-1.5">
                                  {lst.specImage.observedCartonCount} 箱
                                </td>
                                <td
                                  className={`font-mono-tech px-2 py-1.5 font-semibold ${
                                    ev.publishAllowed ? 'text-[#23533A]' : 'text-[#B8352B]'
                                  }`}
                                >
                                  {ev.effectiveReviewState}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {tab === 'VALUE' && (
              <div className="grid grid-cols-1 gap-4 text-[13px] lg:grid-cols-12">
                <div className="grid grid-cols-3 gap-3 lg:col-span-6">
                  <div className="border border-[#D6D0C3] bg-[#F3F0E8]/45 p-3">
                    <div className="text-[12px] text-[#5C5E55]">入户尺寸咨询</div>
                    <div className="font-mono-tech mt-1 text-[22px] font-semibold text-[#1F211C]">
                      {faqStats.fitInquiries} 次
                    </div>
                  </div>
                  <div className="border border-[#D6D0C3] bg-[#F3F0E8]/45 p-3">
                    <div className="text-[12px] text-[#5C5E55]">实木/贴面咨询</div>
                    <div className="font-mono-tech mt-1 text-[22px] font-semibold text-[#1F211C]">
                      {faqStats.materialInquiries} 次
                    </div>
                  </div>
                  <div className="border border-[#D6D0C3] bg-[#F3F0E8]/45 p-3">
                    <div className="text-[12px] text-[#5C5E55]">跨海运费咨询</div>
                    <div className="font-mono-tech mt-1 text-[22px] font-semibold text-[#1F211C]">
                      {faqStats.deliveryInquiries} 次
                    </div>
                  </div>
                </div>

                <div className="border border-[#D6D0C3] p-3 lg:col-span-6">
                  <div className="font-serif-muye mb-1.5 font-semibold text-[#1F211C]">
                    未解买家追问归口台账
                  </div>
                  <div className="space-y-1 text-[12px]">
                    {faqStats.unresolvedLog.map((u) => (
                      <div key={u.id} className="flex justify-between gap-2 border-b border-[#E8E3D8] py-1">
                        <span className="truncate">
                          [{u.market}] {u.questionZh}
                        </span>
                        <span className="font-mono-tech shrink-0 font-semibold text-[#7C5D43]">
                          → {u.owner}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {tab === 'FOLLOW' && (
              <div className="grid grid-cols-1 gap-4 text-[12.5px] lg:grid-cols-12">
                <div className="lg:col-span-6">
                  <h4 className="font-serif-muye mb-1.5 text-[14px] font-semibold text-[#1F211C]">
                    全店批量巡检（3 款木作 × 4 国 = {batchReport.total} 页）
                  </h4>
                  <div className="overflow-x-auto border border-[#D6D0C3]">
                    <table className="w-full border-collapse text-left">
                      <thead className="bg-[#F3F0E8] text-[11.5px] text-[#5C5E55]">
                        <tr>
                          <th className="border-b border-[#D6D0C3] px-2 py-1.5">SKU</th>
                          <th className="border-b border-[#D6D0C3] px-2 py-1.5">站点</th>
                          <th className="border-b border-[#D6D0C3] px-2 py-1.5">门禁</th>
                          <th className="border-b border-[#D6D0C3] px-2 py-1.5">摘要</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E8E3D8]">
                        {batchReport.rows.map((r) => {
                          const blkTags = r.issues
                            .filter((i) => i.severity === 'BLOCK')
                            .map((i) => i.ruleTag);
                          return (
                            <tr key={`${r.sku}-${r.market}`}>
                              <td className="font-mono-tech px-2 py-1">{r.sku}</td>
                              <td className="font-mono-tech px-2 py-1 font-semibold">{r.market}</td>
                              <td
                                className={`font-mono-tech px-2 py-1 font-semibold ${
                                  r.publishAllowed ? 'text-[#23533A]' : 'text-[#B8352B]'
                                }`}
                              >
                                {r.publishAllowed
                                  ? 'PASS'
                                  : `BLOCK (${blkTags.join(',') || r.effectiveReviewState})`}
                              </td>
                              <td className="font-mono-tech px-2 py-1 text-[#5C5E55]">
                                {r.projectionDigest.slice(0, 6)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="lg:col-span-6">
                  <h4 className="font-serif-muye mb-1.5 text-[14px] font-semibold text-[#1F211C]">
                    四语受控材质词库
                  </h4>
                  <div className="overflow-x-auto border border-[#D6D0C3]">
                    <table className="w-full border-collapse text-left">
                      <thead className="bg-[#F3F0E8] text-[11.5px] text-[#5C5E55]">
                        <tr>
                          <th className="border-b border-[#D6D0C3] px-2 py-1.5">主档标准</th>
                          <th className="border-b border-[#D6D0C3] px-2 py-1.5">核准多语译名</th>
                          <th className="border-b border-[#D6D0C3] px-2 py-1.5">严禁漂移词</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E8E3D8]">
                        {CONTROLLED_GLOSSARY.map((g) => (
                          <tr key={g.termId}>
                            <td className="px-2 py-1.5 font-semibold">{g.zh}</td>
                            <td className="px-2 py-1.5">
                              {g.en} / {g.th} / {g.ms}
                            </td>
                            <td className="px-2 py-1.5 text-[#B8352B]">
                              {g.forbiddenAliases.slice(0, 3).join('、')}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </footer>
  );
};
