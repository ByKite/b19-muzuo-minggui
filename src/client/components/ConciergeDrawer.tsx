import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  Check,
  CheckCircle2,
  Compass,
  Copy,
  Headphones,
  Loader2,
  MapPin,
  MessageSquare,
  Send,
  ShieldCheck,
  Sparkles,
  Store,
  Webhook,
} from 'lucide-react';
import { toast } from 'sonner';
import { MUYE_SECTION_A_CATALOG, type MuyeCatalogItem } from '../../shared/data/muyeKnowledge';
import {
  buildImportPayloadForCatalogItem,
  createInitialCatalog,
  createTicketFromSuggestion,
  inferMarketFromText,
  runConciergeLocal,
  type ConciergeHandoffRequest,
  type ConciergeQueryContext,
  type ConciergeRecommendedProduct,
  type ConciergeResponse,
  type RouteMeasurements,
} from '../../shared/engine';
import type {
  FurnitureMaster,
  GlossaryEntry,
  Market,
  RegionalService,
  Role,
  WorkflowTicket,
} from '../../shared/types';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { SegmentedControl } from './ui/segmented-control';
import { Sheet, SheetContent } from './ui/sheet';

export interface FeishuStatusSnapshot {
  readonly appBotConfigured: boolean;
  readonly webhookConfigured: boolean;
  readonly verificationTokenConfigured: boolean;
  readonly encryptKeyConfigured: boolean;
  readonly callbackUrl: string;
  readonly requiredEventType: string;
  readonly publicBaseUrl: string;
  readonly recentCount: number;
  readonly recentActivity?: readonly {
    readonly id: string;
    readonly timestamp: string;
    readonly direction: 'INBOUND_EVENT' | 'OUTBOUND_WEBHOOK' | 'SIMULATION';
    readonly market: Market;
    readonly question: string;
    readonly answerPreview: string;
    readonly gatePassed: boolean;
    readonly source: 'opendev-live' | 'deterministic-local';
    readonly delivered: boolean;
    readonly noteZh: string;
  }[];
}

interface ChatTurn {
  readonly id: string;
  readonly market: Market;
  readonly question: string;
  readonly response: ConciergeResponse;
  readonly feishuCard?: Record<string, unknown>;
  readonly createdTicketId: string | null;
  readonly pushedToFeishu: boolean;
}

interface ConciergeDrawerProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly initialPrompt?: string | null;
  readonly onClearInitialPrompt?: () => void;
  readonly market: Market;
  readonly onSelectMarket: (market: Market) => void;
  readonly activeMaster: FurnitureMaster;
  readonly activeService: RegionalService;
  readonly servicesMap: Record<Market, RegionalService>;
  readonly masters: readonly FurnitureMaster[];
  readonly glossary: readonly GlossaryEntry[];
  readonly measurements: RouteMeasurements;
  readonly carryMode: ConciergeQueryContext['carryMode'];
  readonly feishuWebhookUrl: string;
  readonly feishuWebhookSecret: string;
  readonly onChangeFeishuWebhookUrl: (url: string) => void;
  readonly onChangeFeishuWebhookSecret: (secret: string) => void;
  readonly onLoadCatalogProduct: (
    product: ConciergeRecommendedProduct, rawJsonPayload: string | null, goToFit: boolean,
  ) => void;
  readonly onCreateTicket: (ticket: WorkflowTicket) => void;
  readonly onTriggerHumanHandoff: (payload: {
    readonly triggerQuestion: string;
    readonly market: Market;
    readonly sku: string;
    readonly skuNameZh: string;
    readonly fitSummaryZh?: string;
    readonly handoffRequest?: ConciergeHandoffRequest | null;
    readonly priorHistory: readonly { readonly role: 'user' | 'assistant'; readonly text: string }[];
  }) => void;
  readonly onOpenOpsFeishu: () => void;
  readonly onOpenOpsFlow: () => void;
}

const MARKET_LABEL: Record<Market, string> = {
  CN: '中国',
  SG: '新加坡',
  TH: '泰国',
  MY: '马来西亚',
};

const ROLE_LABEL: Record<Role, string> = {
  DESIGNER: '商品主创',
  OPS: '电商运营',
  LOGISTICS: '物流负责人',
  CS: '售前客服',
};

const QUICK_PROMPTS: readonly { readonly tag: string; readonly question: string }[] = [
  {
    tag: '选桌+验电梯',
    question: '预算 3000 买 2 米绿柄桑长桌，电梯门 85 cm 能进吗？',
  },
  {
    tag: '定制报价',
    question: '12 平米全屋定制衣柜升级北美樱桃木，再加欧诗木木蜡油怎么算？',
  },
  {
    tag: '复合防伪',
    question: '这是实木吗，能帮我装好吗？',
  },
  {
    tag: '昆明展厅',
    question: '昆明和重庆线下展厅在哪？电话是多少？',
  },
  {
    tag: '待核运费',
    question: '东马砂拉越和泰国清迈运费怎么算，包邮吗？',
  },
  {
    tag: '转人工协助',
    question: '转人工，请主创和物流一起确认桌腿材质和电梯搬运方案',
  },
];

const FIT_BADGE_TONE: Record<NonNullable<ConciergeRecommendedProduct['fitStatus']>, 'pass' | 'warn' | 'danger' | 'neutral'> = {
  PASS: 'pass',
  TIGHT: 'warn',
  REVIEW: 'warn',
  BLOCKED: 'danger',
  UNKNOWN: 'neutral',
};

const CATALOG_BY_ID = new Map<string, MuyeCatalogItem>(
  MUYE_SECTION_A_CATALOG.map((item) => [item.id, item]),
);

export const ConciergeDrawer: React.FC<ConciergeDrawerProps> = ({
  open,
  onOpenChange,
  initialPrompt,
  onClearInitialPrompt,
  market,
  onSelectMarket,
  activeMaster,
  activeService,
  servicesMap,
  masters,
  glossary,
  measurements,
  carryMode,
  feishuWebhookUrl,
  feishuWebhookSecret,
  onChangeFeishuWebhookUrl,
  onChangeFeishuWebhookSecret,
  onLoadCatalogProduct,
  onCreateTicket,
  onTriggerHumanHandoff,
  onOpenOpsFeishu,
  onOpenOpsFlow,
}) => {
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [turns, setTurns] = useState<readonly ChatTurn[]>([]);
  const [feishuPanelOpen, setFeishuPanelOpen] = useState(false);
  const [feishuStatus, setFeishuStatus] = useState<FeishuStatusSnapshot | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [pushingTurnId, setPushingTurnId] = useState<string | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const seqRef = useRef(301);

  useEffect(() => {
    if (!open) return;
    let active = true;
    fetch('/api/feishu/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (active && data) setFeishuStatus(data as FeishuStatusSnapshot);
      })
      .catch(() => {
        // Offline safe
      });
    return () => {
      active = false;
    };
  }, [open]);

  useEffect(() => {
    if (open && initialPrompt) {
      setDraft(initialPrompt);
      onClearInitialPrompt?.();
    }
  }, [open, initialPrompt, onClearInitialPrompt]);

  useEffect(() => {
    if (turns.length > 0) {
      scrollEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [turns.length, busy]);

  const askQuestion = async (rawText?: string) => {
    const question = (rawText ?? draft).trim();
    if (!question || busy) return;
    setDraft('');
    setBusy(true);

    // Auto-switch market by query language or explicit destination (preserves manually chosen SG/TH/MY when asking in Chinese)
    const effectiveMarket = inferMarketFromText(question, market, { preserveCurrentForChinese: true });
    if (effectiveMarket !== market) {
      onSelectMarket(effectiveMarket);
    }
    const effectiveService =
      servicesMap[effectiveMarket] ??
      (activeService.market === effectiveMarket
        ? activeService
        : createInitialCatalog().services.find((s) => s.market === effectiveMarket) ?? activeService);

    const history = turns.slice(-4).flatMap((t) => [
      { role: 'user' as const, text: t.question },
      { role: 'assistant' as const, text: t.response.answerText },
    ]);

    let result: ConciergeResponse;
    let feishuCard: Record<string, unknown> | undefined;

    try {
      const resp = await fetch('/api/ai/concierge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question,
          market: effectiveMarket,
          master: activeMaster,
          service: effectiveService.market === effectiveMarket ? effectiveService : undefined,
          measurements,
          carryMode,
          history,
        }),
      });
      if (resp.ok) {
        const data = (await resp.json()) as ConciergeResponse & { feishuCard?: Record<string, unknown> };
        result = data;
        feishuCard = data.feishuCard;
      } else {
        result = runConciergeLocal(question, {
          market: effectiveMarket,
          activeMaster,
          activeService: effectiveService,
          masters,
          glossary,
          measurements,
          carryMode,
          history,
        });
      }
    } catch {
      result = runConciergeLocal(question, {
        market: effectiveMarket,
        activeMaster,
        activeService: effectiveService,
        masters,
        glossary,
        measurements,
        carryMode,
        history,
      });
    } finally {
      setBusy(false);
    }

    const turnId = `TURN-${Date.now()}-${turns.length}`;
    setTurns((prev) => [
      ...prev,
      {
        id: turnId,
        market: effectiveMarket,
        question,
        response: result,
        feishuCard,
        createdTicketId: null,
        pushedToFeishu: false,
      },
    ]);

    if (result.handoffRequest?.triggered) {
      const matched = result.products[0];
      onTriggerHumanHandoff({
        triggerQuestion: question,
        market: effectiveMarket,
        sku: matched?.sku ?? activeMaster.sku,
        skuNameZh: matched?.nameZh ?? activeMaster.designNameZh,
        fitSummaryZh: matched?.fitSummaryZh ?? undefined,
        handoffRequest: result.handoffRequest,
        priorHistory: history,
      });
    }
  };

  const handleLoadProduct = (prod: ConciergeRecommendedProduct, goToFit: boolean) => {
    const alreadyLoaded = masters.some((m) => m.sku === prod.sku);
    if (alreadyLoaded) {
      onLoadCatalogProduct(prod, null, goToFit);
      onOpenChange(false);
      return;
    }
    const item = CATALOG_BY_ID.get(prod.sku);
    if (!item) {
      toast('未找到该款号的原始记录');
      return;
    }
    const payload = buildImportPayloadForCatalogItem(item);
    onLoadCatalogProduct(prod, payload, goToFit);
    onOpenChange(false);
  };

  const handleCreateTicket = (turn: ChatTurn) => {
    if (!turn.response.suggestedTicket || turn.createdTicketId) return;
    const ticket = createTicketFromSuggestion(
      turn.response.suggestedTicket,
      turn.response.products[0]?.sku ?? activeMaster.sku,
      turn.market,
      seqRef.current++,
    );
    onCreateTicket(ticket);
    setTurns((prev) =>
      prev.map((t) => (t.id === turn.id ? { ...t, createdTicketId: ticket.ticketId } : t)),
    );
    toast(`已建单 ${ticket.ticketId} 并派发至${ROLE_LABEL[ticket.toRole]}`);
  };

  const handlePushTurnToFeishu = async (turn: ChatTurn) => {
    const hasWebhook = Boolean(feishuWebhookUrl.trim() || feishuStatus?.webhookConfigured);
    if (!hasWebhook) {
      setFeishuPanelOpen(true);
      toast('请先填写飞书群自定义机器人 Webhook URL（或在服务端配置 FEISHU_BOT_WEBHOOK_URL）');
      return;
    }
    setPushingTurnId(turn.id);
    try {
      const resp = await fetch('/api/feishu/push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: turn.feishuCard ? 'CONCIERGE' : 'TEST',
          market: turn.market,
          question: turn.question,
          card: turn.feishuCard,
          webhookUrl: feishuWebhookUrl.trim() || undefined,
          webhookSecret: feishuWebhookSecret.trim() || undefined,
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as { ok?: boolean; message?: string };
      if (!resp.ok || !data.ok) {
        toast(data.message || '推送飞书群失败，请检查 Webhook 地址与安全设置');
        return;
      }
      setTurns((prev) =>
        prev.map((t) => (t.id === turn.id ? { ...t, pushedToFeishu: true } : t)),
      );
      toast('已将受控导购互动卡片推送到飞书群');
    } catch {
      toast('网络异常，无法连接后端飞书推送接口');
    } finally {
      setPushingTurnId(null);
    }
  };

  const handleCopyCallback = async () => {
    const url = feishuStatus?.callbackUrl || 'https://b19.thecode.blog/api/feishu/events';
    try {
      await navigator.clipboard.writeText(url);
      setCopiedUrl(true);
      toast('已复制飞书双向事件回调地址');
      setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      toast(`请手动复制：${url}`);
    }
  };

  const feishuReady = Boolean(
    feishuStatus?.appBotConfigured || feishuStatus?.webhookConfigured || feishuWebhookUrl.trim(),
  );

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        title="沐野 · 明规导购客服"
        description="接入 2026.11 全册 217 款成品、门窗/全屋定制计价、五城展厅与实时入户几何引擎，全量回答强制过防伪门禁"
        widthClass="sm:max-w-[600px]"
      >
        <div className="flex flex-col gap-3.5 text-[13px]">
          {/* Market selector & Feishu bot bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-lg)] border border-[#E2DCCF] bg-[#FAF7F0] p-2.5">
            <div className="min-w-0 flex-1">
              <SegmentedControl
                ariaLabel="选择导购解答所依据的市场条款"
                value={market}
                onValueChange={onSelectMarket}
                size="sm"
                fullWidth
                options={[
                  { value: 'CN', label: '中国站' },
                  { value: 'SG', label: '新加坡' },
                  { value: 'TH', label: '泰国' },
                  { value: 'MY', label: '马来西亚' },
                ]}
              />
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  const history = turns.slice(-4).flatMap((t) => [
                    { role: 'user' as const, text: t.question },
                    { role: 'assistant' as const, text: t.response.answerText },
                  ]);
                  onTriggerHumanHandoff({
                    triggerQuestion:
                      draft.trim() ||
                      turns[turns.length - 1]?.question ||
                      '转人工，请人工客服与专业坐席协助核对方案',
                    market,
                    sku: activeMaster.sku,
                    skuNameZh: activeMaster.designNameZh,
                    handoffRequest: {
                      triggered: true,
                      reasonZh: '客户在导购客服窗口点击「转人工」发起多席协助',
                      primarySeat: 'CS',
                      recommendedSeats: ['CS', 'DESIGNER', 'LOGISTICS'],
                    },
                    priorHistory: history,
                  });
                }}
                className="btn-press inline-flex min-h-[34px] shrink-0 cursor-pointer items-center gap-1 rounded-[var(--radius-md)] border border-[#7C5D43]/40 bg-[#F6EFE6] px-2.5 text-[12px] font-medium text-[#6B4A2F] transition-colors hover:border-[#7C5D43] hover:bg-[#EFE5D7]"
              >
                <Headphones className="h-3.5 w-3.5" aria-hidden="true" />
                <span>转人工</span>
              </button>
              <button
                type="button"
                onClick={() => setFeishuPanelOpen((v) => !v)}
                className={`btn-press inline-flex min-h-[34px] shrink-0 cursor-pointer items-center gap-1.5 rounded-[var(--radius-md)] border px-2.5 text-[12px] font-medium transition-colors ${
                  feishuReady
                    ? 'border-[#23533A]/35 bg-[#EDF4EF] text-[#23533A]'
                    : 'border-[#D6D0C3] bg-[#FFFDF7] text-[#5C5E55] hover:border-[#7C5D43] hover:text-[#1F211C]'
                }`}
              >
                <Webhook className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{feishuReady ? '飞书已接入' : '飞书机器人'}</span>
                <span
                  aria-hidden="true"
                  className={`inline-block size-1.5 rounded-full ${feishuReady ? 'bg-[#23533A]' : 'bg-[#7C5D43]'}`}
                />
              </button>
            </div>
          </div>

          {/* Collapsible quick Feishu bot connector */}
          {feishuPanelOpen && (
            <div className="space-y-2.5 rounded-[var(--radius-lg)] border border-[#D6D0C3] bg-[#FFFDF7] p-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[12.5px] font-semibold text-[#1F211C]">
                  <Bot className="h-4 w-4 text-[#23533A]" aria-hidden="true" />
                  <span>飞书机器人双模式接入</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onOpenChange(false);
                    onOpenOpsFeishu();
                  }}
                  className="cursor-pointer text-[11.5px] font-medium text-[#7C5D43] underline underline-offset-2 hover:text-[#1F211C]"
                >
                  打开完整飞书控制台
                </button>
              </div>

              <div className="rounded-[var(--radius-md)] border border-[#EAE4D7] bg-[#FAF7F0] p-2.5 text-[11.5px] leading-relaxed text-[#3F4139]">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[#1F211C]">
                    ① 开放平台应用机器人（群内 @ 双向问答）
                  </span>
                  <Badge tone={feishuStatus?.appBotConfigured ? 'pass' : 'neutral'}>
                    {feishuStatus?.appBotConfigured ? '服务端已配置' : '待配环境变量'}
                  </Badge>
                </div>
                <div className="mt-1.5 flex items-center gap-1.5">
                  <code className="font-mono-tech min-w-0 flex-1 truncate rounded bg-[#FFFDF7] px-2 py-1 text-[11px] text-[#1F211C] ring-1 ring-[#DFD9CC]">
                    {feishuStatus?.callbackUrl || 'https://b19.thecode.blog/api/feishu/events'}
                  </code>
                  <Button type="button" variant="secondary" size="xs" onClick={handleCopyCallback}>
                    {copiedUrl ? <Check className="h-3 w-3" aria-hidden="true" /> : <Copy className="h-3 w-3" aria-hidden="true" />}
                    <span>{copiedUrl ? '已复制' : '复制'}</span>
                  </Button>
                </div>
                <div className="mt-1 text-[11px] text-[#6B6B63]">
                  事件订阅填入上述地址，订阅 <code className="font-mono-tech">im.message.receive_v1</code>，自动返回受控导购互动卡片。
                </div>
              </div>

              <div className="space-y-1.5 rounded-[var(--radius-md)] border border-[#EAE4D7] bg-[#FAF7F0] p-2.5 text-[11.5px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[#1F211C]">
                    ② 飞书群自定义机器人（零审批 30 秒直连推卡片）
                  </span>
                  <Badge tone={feishuStatus?.webhookConfigured || feishuWebhookUrl.trim() ? 'pass' : 'neutral'}>
                    {feishuStatus?.webhookConfigured ? '服务端已配置' : feishuWebhookUrl.trim() ? '会话已填' : '未填'}
                  </Badge>
                </div>
                <input
                  type="url"
                  value={feishuWebhookUrl}
                  onChange={(e) => onChangeFeishuWebhookUrl(e.target.value)}
                  placeholder="https://open.feishu.cn/open-apis/bot/v2/hook/..."
                  aria-label="飞书群自定义机器人 Webhook 地址"
                  className="w-full rounded-[var(--radius-sm)] border border-[#CFC8B9] bg-[#FFFDF7] px-2.5 py-1.5 text-[16px] text-[#1F211C] placeholder:text-[#8E8A80] focus:border-[#1F2A22] focus:outline-none sm:text-[12px]"
                />
                <input
                  type="password"
                  value={feishuWebhookSecret}
                  onChange={(e) => onChangeFeishuWebhookSecret(e.target.value)}
                  placeholder="签名校验 Secret（若飞书群开启了加签则填，否则留空）"
                  aria-label="飞书群机器人签名密钥"
                  className="w-full rounded-[var(--radius-sm)] border border-[#CFC8B9] bg-[#FFFDF7] px-2.5 py-1.5 text-[16px] text-[#1F211C] placeholder:text-[#8E8A80] focus:border-[#1F2A22] focus:outline-none sm:text-[12px]"
                />
              </div>
            </div>
          )}

          {/* Quick scenario chips */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11.5px] font-medium text-[#5C5E55]">
              <span>一键体验真实数据导购（中 / 英 / 泰 / 马均可用）</span>
              <span className="font-mono-tech text-[11px] text-[#7C5D43]">
                当前主档 {activeMaster.sku}
              </span>
            </div>
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {QUICK_PROMPTS.map((item) => (
                <button
                  key={item.tag}
                  type="button"
                  disabled={busy}
                  onClick={() => void askQuestion(item.question)}
                  className="btn-press flex cursor-pointer items-start gap-2 rounded-[var(--radius-md)] border border-[#DFD9CC] bg-[#FAF7F0] px-2.5 py-2 text-left transition-colors hover:border-[#7C5D43] hover:bg-[#F3EFE4] disabled:opacity-50"
                >
                  <span className="mt-0.5 shrink-0 rounded bg-[#1F2A22] px-1.5 py-0.5 text-[10.5px] font-medium text-[#FFFDF7]">
                    {item.tag}
                  </span>
                  <span className="line-clamp-2 text-[12px] leading-snug text-[#1F211C]">
                    {item.question}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {/* Conversation thread */}
          <div className="space-y-3 border-t border-[#E5DFD2] pt-3">
            {turns.length === 0 ? (
              <div className="rounded-[var(--radius-lg)] border border-dashed border-[#CFC8B9] bg-[#FAF7F0]/70 p-4 text-[12.5px] leading-relaxed text-[#5C5E55]">
                <div className="flex items-center gap-1.5 font-semibold text-[#1F211C]">
                  <Sparkles className="h-4 w-4 text-[#7C5D43]" aria-hidden="true" />
                  <span>我已载入沐野 2026.11 全册资料与实时几何求解器</span>
                </div>
                <ul className="mt-2 list-disc space-y-1 pl-4 text-[12px]">
                  <li>按预算、尺寸、木种、净/然/野从 217 款成品中精准选品，并联动你的电梯/楼道尺寸实时算通行余量；</li>
                  <li>按 S075/S076/S095/S103 规则表算门窗与全屋定制加价，如实披露柜体桤木与背板配置；</li>
                  <li>输出前强制经防伪门禁核验，缺数或待核运费自动流转工单，并支持一键推送至飞书群。</li>
                </ul>
              </div>
            ) : (
              turns.map((turn) => (
                <div key={turn.id} className="space-y-2.5">
                  {/* User bubble */}
                  <div className="flex justify-end">
                    <div className="max-w-[88%] rounded-[var(--radius-lg)] rounded-tr-[4px] bg-[#1F2A22] px-3.5 py-2.5 text-[13px] leading-relaxed text-[#FFFDF7]">
                      <div className="mb-0.5 flex items-center justify-between gap-3 text-[10.5px] text-[#C6C2B7]">
                        <span>买家咨询 · {MARKET_LABEL[turn.market]}站</span>
                      </div>
                      <div className="whitespace-pre-wrap">{turn.question}</div>
                    </div>
                  </div>

                  {/* Assistant rich card */}
                  <div className="space-y-3 rounded-[var(--radius-lg)] border border-[#DDD7CA] bg-[#FFFDF7] p-3.5 shadow-[var(--shadow-xs)]">
                    {/* Gate status & engine header */}
                    <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-[#EFEAE0] pb-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge tone={turn.response.gateCheck.rewritten ? 'warn' : 'pass'}>
                          <ShieldCheck className="mr-1 h-3 w-3" aria-hidden="true" />
                          <span>
                            {turn.response.gateCheck.rewritten
                              ? `门禁重写(${turn.response.gateCheck.blockedRuleTags.join('/')})`
                              : '防伪门禁通过 · 0 违规承诺'}
                          </span>
                        </Badge>
                        <Badge tone="neutral">
                          {turn.response.source === 'opendev-live'
                            ? `OpenDev 受控润色 · ${turn.response.latencyMs}ms`
                            : `本地确定性 · ${turn.response.latencyMs}ms`}
                        </Badge>
                      </div>
                      <button
                        type="button"
                        disabled={pushingTurnId === turn.id}
                        onClick={() => void handlePushTurnToFeishu(turn)}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-[var(--radius-sm)] border border-[#DFD9CC] bg-[#FAF7F0] px-2 py-0.5 text-[11px] font-medium text-[#1F211C] transition-colors hover:border-[#7C5D43] hover:bg-[#F3EFE4] disabled:opacity-50"
                      >
                        {pushingTurnId === turn.id ? (
                          <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                        ) : turn.pushedToFeishu ? (
                          <CheckCircle2 className="h-3 w-3 text-[#23533A]" aria-hidden="true" />
                        ) : (
                          <Send className="h-3 w-3 text-[#7C5D43]" aria-hidden="true" />
                        )}
                        <span>{turn.pushedToFeishu ? '已推飞书群' : '推到飞书群'}</span>
                      </button>
                    </div>

                    {/* Main grounded reply text (deduplicated against structured cards when using local engine) */}
                    {(() => {
                      let displayText = turn.response.answerText;
                      if (turn.response.source === 'deterministic-local') {
                        const blocks = displayText.split(/\n\n+/);
                        const filtered = blocks.filter((b) => {
                          if (turn.response.products.length > 0 && b.startsWith('【沐野真实产品匹配')) return false;
                          if (turn.response.quoteCard && /^【[BC] 类/.test(b)) return false;
                          if (turn.response.showrooms.length > 0 && b.startsWith('【沐野线下展厅与制造基地】')) return false;
                          return true;
                        });
                        if (filtered.length > 0) {
                          displayText = filtered.join('\n\n');
                        } else if (turn.response.products.length > 0) {
                          displayText = `已从沐野 2026.11 全册（217 款）匹配到 ${turn.response.products.length} 款符合条件的家具，并按当前通道尺寸完成几何预检：`;
                        } else if (turn.response.quoteCard) {
                          displayText = `已按沐野 2026.11 产品册定制计价表核算，明细与部位级用材披露如下：`;
                        } else if (turn.response.showrooms.length > 0) {
                          displayText = `已为你查到沐野线下展厅地址与联系电话（璧山 20,000+㎡ 主厂支持预约验厂）：`;
                        }
                      }
                      return (
                        <div className="whitespace-pre-wrap text-[13px] leading-relaxed text-[#1F211C]">
                          {displayText}
                        </div>
                      );
                    })()}

                    {turn.response.handoffRequest?.triggered && (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[#23533A]/30 bg-[#EDF4EF] px-3 py-2">
                        <div className="flex items-center gap-2 text-[12px] text-[#1F2A22]">
                          <Headphones className="h-4 w-4 shrink-0 text-[#23533A]" aria-hidden="true" />
                          <span>已触发人工多席协助（支持客服 / 主创 / 物流 / 运营同席回复）</span>
                        </div>
                        <Button
                          type="button"
                          variant="primary"
                          size="xs"
                          onClick={() =>
                            onTriggerHumanHandoff({
                              triggerQuestion: turn.question,
                              market: turn.market,
                              sku: turn.response.products[0]?.sku ?? activeMaster.sku,
                              skuNameZh: turn.response.products[0]?.nameZh ?? activeMaster.designNameZh,
                              fitSummaryZh: turn.response.products[0]?.fitSummaryZh ?? undefined,
                              handoffRequest: turn.response.handoffRequest,
                              priorHistory: [],
                            })
                          }
                        >
                          打开多席对话框
                        </Button>
                      </div>
                    )}

                    {/* Matched MUYE products with live geometry check & 1-click load */}
                    {turn.response.products.length > 0 && (
                      <div className="space-y-2 border-t border-[#EFEAE0] pt-2.5">
                        <div className="text-[11.5px] font-semibold text-[#5C5E55]">
                          命中沐野产品与入户联动（点按钮直接载入实机工作台）
                        </div>
                        <div className="space-y-2">
                          {turn.response.products.map((prod) => (
                            <div
                              key={prod.sku}
                              className="rounded-[var(--radius-md)] border border-[#E2DCCF] bg-[#FAF7F0] p-2.5"
                            >
                              <div className="flex flex-wrap items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="font-serif-muye text-[13.5px] font-semibold text-[#1F211C]">
                                      {prod.nameZh}
                                    </span>
                                    {prod.featured && (
                                      <Badge tone="neutral" className="px-1.5 py-0 text-[10px]">
                                        ★ 主推
                                      </Badge>
                                    )}
                                    <span className="font-mono-tech text-[11px] text-[#7C5D43]">
                                      {prod.sku}
                                    </span>
                                    <span className="rounded bg-[#EFEAE0] px-1.5 py-0.5 text-[10.5px] text-[#5C5E55]">
                                      {prod.tier}系列
                                    </span>
                                  </div>
                                  <div className="mt-1 text-[11.5px] text-[#5C5E55]">
                                    <span className="font-mono-tech text-[#1F211C]">{prod.dimsText}</span>
                                    {' · '}
                                    <span>{prod.materialText}</span>
                                  </div>
                                </div>
                                <div className="font-mono-tech shrink-0 text-[13px] font-semibold text-[#1F2A22]">
                                  {prod.priceText}
                                </div>
                              </div>

                              {prod.fitSummaryZh && prod.fitStatus && (
                                <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11.5px]">
                                  <Badge tone={FIT_BADGE_TONE[prod.fitStatus]}>
                                    {prod.fitStatus === 'PASS'
                                      ? '入户可过'
                                      : prod.fitStatus === 'BLOCKED'
                                        ? '入户受阻'
                                        : '需复核'}
                                  </Badge>
                                  <span className="text-[#3F4139]">{prod.fitSummaryZh}</span>
                                </div>
                              )}

                              {prod.auditWarnings.length > 0 && (
                                <div className="mt-1.5 flex items-start gap-1 text-[11.5px] text-[#B8352B]">
                                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                  <span>{prod.auditWarnings.join('；')}</span>
                                </div>
                              )}

                              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-[#E7E1D4] pt-2">
                                <span className="text-[11px] text-[#6B6B63]">
                                  {prod.packagingNoteZh}
                                </span>
                                <div className="flex items-center gap-1.5">
                                  <Button
                                    type="button"
                                    variant="secondary"
                                    size="xs"
                                    onClick={() => handleLoadProduct(prod, false)}
                                  >
                                    <Store className="h-3 w-3" aria-hidden="true" />
                                    <span>载入展厅</span>
                                  </Button>
                                  <Button
                                    type="button"
                                    variant="primary"
                                    size="xs"
                                    onClick={() => handleLoadProduct(prod, true)}
                                  >
                                    <Compass className="h-3 w-3" aria-hidden="true" />
                                    <span>{prod.fitWidths ? '代入测算' : '去测入户'}</span>
                                  </Button>
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Custom cabinetry / door pricing card */}
                    {turn.response.quoteCard && (
                      <div className="space-y-1.5 rounded-[var(--radius-md)] border border-[#7C5D43]/30 bg-[#FAF6EE] p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[12.5px] font-semibold text-[#1F211C]">
                            {turn.response.quoteCard.titleZh}
                          </span>
                          {turn.response.quoteCard.totalEstimateCny !== null && (
                            <span className="font-mono-tech rounded bg-[#1F2A22] px-2 py-0.5 text-[12px] font-semibold text-[#FFFDF7]">
                              参考合计 ≈ ¥{turn.response.quoteCard.totalEstimateCny.toLocaleString('en-US')}
                            </span>
                          )}
                        </div>
                        <div className="text-[11.5px] font-medium text-[#7C5D43]">
                          {turn.response.quoteCard.subtitleZh}
                        </div>
                        <ul className="list-disc space-y-0.5 pl-4 text-[11.5px] text-[#3F4139]">
                          {turn.response.quoteCard.breakdownLines.map((line, i) => (
                            <li key={i}>{line}</li>
                          ))}
                        </ul>
                        <div className="rounded bg-[#FFFDF7] px-2 py-1 text-[11px] text-[#5C5E55] ring-1 ring-[#E5DFD2]">
                          {turn.response.quoteCard.materialDisclosureZh}
                        </div>
                      </div>
                    )}

                    {/* Showroom cards */}
                    {turn.response.showrooms.length > 0 && (
                      <div className="grid grid-cols-1 gap-1.5 border-t border-[#EFEAE0] pt-2.5 sm:grid-cols-2">
                        {turn.response.showrooms.map((s) => (
                          <div
                            key={s.city}
                            className={`rounded-[var(--radius-md)] border p-2.5 text-[11.5px] ${
                              s.city === '昆明'
                                ? 'border-[#23533A]/40 bg-[#EDF4EF]/70'
                                : 'border-[#E2DCCF] bg-[#FAF7F0]'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1 font-semibold text-[#1F211C]">
                              <span className="inline-flex items-center gap-1">
                                <MapPin className="h-3.5 w-3.5 text-[#23533A]" aria-hidden="true" />
                                {s.city} · {s.status}
                              </span>
                              <span className="font-mono-tech text-[11px] font-normal text-[#5C5E55]">
                                {s.phone}
                              </span>
                            </div>
                            <div className="mt-1 leading-snug text-[#3F4139]">{s.address}</div>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Suggested ticket escalation */}
                    {turn.response.suggestedTicket && (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[#9A5B13]/30 bg-[#FDF9F1] px-3 py-2 text-[11.5px]">
                        <div className="min-w-0 flex-1 text-[#7A480E]">
                          <span className="font-semibold">
                            [{turn.response.suggestedTicket.ruleTag}] 建议转交
                            {ROLE_LABEL[turn.response.suggestedTicket.toRole]}：
                          </span>
                          <span>{turn.response.suggestedTicket.reasonZh}</span>
                        </div>
                        {turn.createdTicketId ? (
                          <button
                            type="button"
                            onClick={() => {
                              onOpenChange(false);
                              onOpenOpsFlow();
                            }}
                            className="cursor-pointer font-mono-tech text-[11.5px] font-semibold text-[#23533A] underline underline-offset-2"
                          >
                            已建单 {turn.createdTicketId} → 查看
                          </button>
                        ) : (
                          <Button
                            type="button"
                            variant="secondary"
                            size="xs"
                            onClick={() => handleCreateTicket(turn)}
                          >
                            一键建工单
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}
            {busy && (
              <div className="flex items-center gap-2 rounded-[var(--radius-md)] border border-[#E2DCCF] bg-[#FAF7F0] px-3 py-2.5 text-[12px] text-[#5C5E55]">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#23533A]" aria-hidden="true" />
                <span>正在检索 217 款产品册、验算入户通道并过防伪门禁…</span>
              </div>
            )}
            <div ref={scrollEndRef} />
          </div>

          {/* Sticky bottom composer */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void askQuestion();
            }}
            className="sticky -bottom-5 -mx-1 border-t border-[#E2DCCF] bg-[#FFFDF7] px-1 pt-3 pb-5"
          >
            <label htmlFor="concierge-input" className="sr-only">
              向木作明规受控导购客服提问
            </label>
            <div className="flex items-end gap-2">
              <textarea
                id="concierge-input"
                rows={2}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void askQuestion();
                  }
                }}
                placeholder="问选品、预算、电梯宽、定制、展厅，或说「转人工」…"
                className="min-w-0 flex-1 resize-none rounded-[var(--radius-md)] border border-[#CFC8B9] bg-[#FAF7F0] p-2.5 text-[16px] text-[#1F211C] placeholder:text-[#8E8A80] focus:border-[#1F2A22] focus:bg-[#FFFDF7] focus:outline-none sm:text-[13px]"
              />
              <Button
                type="submit"
                variant="primary"
                size="sm"
                disabled={busy || !draft.trim()}
                className="h-[44px] shrink-0 px-3.5"
              >
                {busy ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <MessageSquare className="h-4 w-4" aria-hidden="true" />
                )}
                <span>发送</span>
              </Button>
            </div>
          </form>
        </div>
      </SheetContent>
    </Sheet>
  );
};
