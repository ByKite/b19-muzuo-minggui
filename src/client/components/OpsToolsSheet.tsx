import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as Switch from '@radix-ui/react-switch';
import {
  AlertTriangle,
  ArrowUpRight,
  BookOpen,
  Bot,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileWarning,
  FolderUp,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldAlert,
  Sparkles,
  Upload,
  Webhook,
} from 'lucide-react';
import { toast } from 'sonner';
import type { FeishuStatusSnapshot } from './ConciergeDrawer';
import {
  buildSingaporeServiceStagePatch,
  cleanListing,
  CLIENT_CATALOG_TEMPLATE_JSON,
  evaluateMarketListing,
  getSingaporeServiceStage,
  hasSingaporeZoneAPaidInstall,
  MARKETS,
  RED_TEAM_META,
  runBatchCatalogAudit,
  trialCustomerServiceReply,
  type SingaporeServiceStage,
} from '../../shared/engine';
import type {
  BuyerFaqStats,
  CatalogImportSummary,
  Construction,
  DeliveryPoint,
  FurnitureMaster,
  GlossaryEntry,
  Market,
  MarketGateEvaluation,
  MarketListing,
  RedTeamAttackId,
  RegionalService,
  Role,
  Species,
  WorkflowTicket,
} from '../../shared/types';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { SegmentedControl } from './ui/segmented-control';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from './ui/select';
import { Sheet, SheetContent } from './ui/sheet';
import { Tabs, TabsContent, TabsList, TabsTrigger } from './ui/tabs';

export type OpsSheetTab = 'DEMO' | 'DELIVERY' | 'FLOW' | 'AUDIT' | 'FEISHU';

interface OpsToolsSheetProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly activeTab: OpsSheetTab;
  readonly onTabChange: (tab: OpsSheetTab) => void;
  readonly activeSku: string;
  readonly activeMarket: Market;
  readonly masters: readonly FurnitureMaster[];
  readonly services: readonly RegionalService[];
  readonly listings: readonly MarketListing[];
  readonly glossary: readonly GlossaryEntry[];
  readonly currentEvaluations: Record<Market, MarketGateEvaluation>;
  readonly baselineDigests: Record<Market, string>;
  readonly legsVerified: boolean;
  readonly tickets: readonly WorkflowTicket[];
  readonly faqStats: BuyerFaqStats;
  readonly aiBusy: boolean;
  readonly onTriggerAttack: (attackId: RedTeamAttackId, targetMarket: Market) => void;
  readonly onRunNaiveAiTrap: () => void;
  readonly onDraftControlled: () => void;
  readonly onToggleLegsVerified: (checked: boolean) => void;
  readonly onToggleTamperedSpecImage: () => void;
  readonly onRestoreAllClean: () => void;
  readonly onUpdateRegionalService: (
    market: Market,
    patch: Partial<RegionalService>,
  ) => void;
  readonly onAppendTicketsAndFaq: (
    newTickets: readonly WorkflowTicket[],
    nextStats?: BuyerFaqStats,
  ) => void;
  readonly onResolveTicket: (ticketId: string) => void;
  readonly importSummary: CatalogImportSummary | null;
  readonly onImportCatalogText: (
    rawText: string,
    fileName?: string,
    opts?: { readonly replaceCatalog?: boolean; readonly seriesCode?: string },
  ) =>
    | { readonly ok: true; readonly summary: CatalogImportSummary }
    | { readonly ok: false; readonly error: string };
  readonly onResetToOfficialTestSku: () => void;
  readonly onJumpToSku: (
    sku: string,
    market?: Market,
    mode?: 'SHOWROOM' | 'MATRIX_4' | 'FIT_CHECK',
  ) => void;
  readonly onAddGlossaryEntry: (entry: GlossaryEntry) => void;
  readonly feishuWebhookUrl: string;
  readonly feishuWebhookSecret: string;
  readonly onChangeFeishuWebhookUrl: (url: string) => void;
  readonly onChangeFeishuWebhookSecret: (secret: string) => void;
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

const DELIVERY_OPTIONS: readonly {
  readonly value: DeliveryPoint;
  readonly label: string;
  readonly summaryZh: string;
}[] = [
  {
    value: 'ROOM_OF_CHOICE',
    label: '送货入户',
    summaryZh: '送货入户，电梯可达免搬楼费',
  },
  {
    value: 'DOORSTEP',
    label: '送至门口',
    summaryZh: '送至单元门口，入户与安装另计',
  },
  {
    value: 'DOWNSTAIRS',
    label: '送至楼下',
    summaryZh: '仅送至楼下卸货点，入户搬楼与安装另计',
  },
  {
    value: 'PENDING_ZONE',
    label: '分区待核',
    summaryZh: '需先按邮编或地址核实运费与配送边界',
  },
];

const CS_TRIAL_SAMPLES = [
  {
    label: '买家复合追问：这是实木吗，能帮我装好吗？',
    text: '这是实木吗，能帮我装好吗？',
  },
  {
    label: '违规试答 1：向新加坡买家承诺整桌全实木',
    text: 'Hi! Yes, this dining table is 100% solid oak wood throughout, very heavy and natural.',
  },
  {
    label: '违规试答 2：向泰国离岛买家承诺包邮包安装',
    text: 'ลูกค้าภูเก็ตส่งฟรีและติดตั้งฟรีถึงบ้านเลยค่ะ (Free delivery & free installation to Phuket!)',
  },
  {
    label: '待核追问：桌腿具体是什么木材？',
    text: '请问这款餐桌的桌腿具体是什么木头材质？',
  },
  {
    label: '合规答复：如实告知橡木贴面与两箱拆腿发货',
    text: '您好，桌面为橡木贴面结构（非整板实木），整套拆腿分 2 箱发货，发货前支持按户型实测核验通道。',
  },
] as const;

const GLOSSARY_CONSTRUCTION_OPTIONS: readonly { readonly value: Construction; readonly label: string }[] = [
  { value: 'WOOD_VENEER', label: '木贴面' },
  { value: 'SOLID_WOOD', label: '实木' },
  { value: 'LEATHER_MIX', label: '皮革混料' },
  { value: 'ENGINEERED_WOOD', label: '人造板' },
  { value: 'METAL', label: '金属' },
];

const GLOSSARY_SPECIES_OPTIONS: readonly { readonly value: Species; readonly label: string }[] = [
  { value: 'SAPELE', label: '沙比利 (Sapele)' },
  { value: 'IROKO', label: '绿柄桑 (Iroko)' },
  { value: 'MERBAU', label: '菠萝格 (Merbau)' },
  { value: 'ALDER', label: '桤木 (Alder)' },
  { value: 'CHERRY', label: '北美樱桃木 (Cherry)' },
  { value: 'CARBONIZED_BOXWOOD', label: '碳化黄杨木' },
  { value: 'RECLAIMED_WOOD', label: '旧木 (Reclaimed)' },
  { value: 'OAK', label: '橡木 (Oak)' },
  { value: 'WALNUT', label: '胡桃木 (Walnut)' },
  { value: 'ASH', label: '白蜡木 (Ash)' },
  { value: 'OTHER', label: '其他/辅材' },
];

export const OpsToolsSheet: React.FC<OpsToolsSheetProps> = ({
  open,
  onOpenChange,
  activeTab,
  onTabChange,
  activeSku,
  activeMarket,
  masters,
  services,
  listings,
  glossary,
  currentEvaluations,
  baselineDigests,
  legsVerified,
  tickets,
  faqStats,
  aiBusy,
  onTriggerAttack,
  onRunNaiveAiTrap,
  onDraftControlled,
  onToggleLegsVerified,
  onToggleTamperedSpecImage,
  onRestoreAllClean,
  onUpdateRegionalService,
  onAppendTicketsAndFaq,
  onResolveTicket,
  importSummary,
  onImportCatalogText,
  onResetToOfficialTestSku,
  onJumpToSku,
  onAddGlossaryEntry,
  feishuWebhookUrl,
  feishuWebhookSecret,
  onChangeFeishuWebhookUrl,
  onChangeFeishuWebhookSecret,
}) => {
  const [csDraft, setCsDraft] = useState<string>(CS_TRIAL_SAMPLES[0].text);
  const [csResultMsg, setCsResultMsg] = useState<string | null>(null);
  const [feishuStatus, setFeishuStatus] = useState<FeishuStatusSnapshot | null>(null);
  const [feishuBusy, setFeishuBusy] = useState<boolean>(false);
  const [feishuCopied, setFeishuCopied] = useState<boolean>(false);
  const [feishuSimQuestion, setFeishuSimQuestion] = useState<string>(
    '预算 3000 买 2 米绿柄桑长桌，电梯门 85 cm 能进吗？新加坡能包安装吗？',
  );
  const [feishuSimPush, setFeishuSimPush] = useState<boolean>(false);
  const [feishuSimCardPreview, setFeishuSimCardPreview] = useState<Record<string, unknown> | null>(null);
  const [feishuSimMsg, setFeishuSimMsg] = useState<string | null>(null);
  const [pushingTicketId, setPushingTicketId] = useState<string | null>(null);

  const loadFeishuStatus = async () => {
    try {
      const resp = await fetch('/api/feishu/status');
      if (resp.ok) {
        setFeishuStatus((await resp.json()) as FeishuStatusSnapshot);
      }
    } catch {
      // Offline safe
    }
  };

  useEffect(() => {
    if (open && activeTab === 'FEISHU') {
      void loadFeishuStatus();
    }
  }, [open, activeTab]);

  const handleCopyFeishuCallback = async () => {
    const url = feishuStatus?.callbackUrl || 'https://b19.thecode.blog/api/feishu/events';
    try {
      await navigator.clipboard.writeText(url);
      setFeishuCopied(true);
      toast('已复制飞书双向回调地址');
      setTimeout(() => setFeishuCopied(false), 2000);
    } catch {
      toast(`请手动复制：${url}`);
    }
  };

  const handleFeishuTestPush = async () => {
    setFeishuBusy(true);
    setFeishuSimMsg(null);
    try {
      const resp = await fetch('/api/feishu/push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: 'TEST',
          market: activeMarket,
          question: feishuSimQuestion,
          webhookUrl: feishuWebhookUrl.trim() || undefined,
          webhookSecret: feishuWebhookSecret.trim() || undefined,
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        message?: string;
        card?: Record<string, unknown>;
      };
      if (data.card) setFeishuSimCardPreview(data.card);
      setFeishuSimMsg(data.message || (resp.ok ? '推送成功' : '推送失败'));
      toast(data.message || (resp.ok ? '已推送测试卡片到飞书群' : '飞书推送失败'));
      void loadFeishuStatus();
    } catch {
      toast('无法连接飞书推送接口');
    } finally {
      setFeishuBusy(false);
    }
  };

  const handleFeishuSimulate = async () => {
    if (!feishuSimQuestion.trim()) return;
    setFeishuBusy(true);
    setFeishuSimMsg(null);
    try {
      const resp = await fetch('/api/feishu/simulate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: feishuSimQuestion.trim(),
          market: activeMarket,
          pushToWebhook: feishuSimPush,
          webhookUrl: feishuWebhookUrl.trim() || undefined,
          webhookSecret: feishuWebhookSecret.trim() || undefined,
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        card?: Record<string, unknown>;
        pushResult?: { ok: boolean; message: string } | null;
        error?: string;
      };
      if (!resp.ok) {
        toast(data.error || '模拟失败');
        return;
      }
      if (data.card) setFeishuSimCardPreview(data.card);
      const msg = data.pushResult
        ? `已生成互动卡片 · ${data.pushResult.message}`
        : '已在本地跑通飞书机器人问答并生成 Interactive Card 预览';
      setFeishuSimMsg(msg);
      toast(msg);
      void loadFeishuStatus();
    } catch {
      toast('模拟请求失败');
    } finally {
      setFeishuBusy(false);
    }
  };

  const handlePushTicketToFeishu = async (ticket: WorkflowTicket) => {
    setPushingTicketId(ticket.ticketId);
    try {
      const resp = await fetch('/api/feishu/push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: 'TICKET',
          market: ticket.market,
          ticket,
          webhookUrl: feishuWebhookUrl.trim() || undefined,
          webhookSecret: feishuWebhookSecret.trim() || undefined,
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as { ok?: boolean; message?: string };
      if (!resp.ok || !data.ok) {
        toast(data.message || '请先到「飞书接入」填入群 Webhook 地址');
        onTabChange('FEISHU');
        return;
      }
      toast(`工单 ${ticket.ticketId} 已推送至飞书群`);
    } catch {
      toast('飞书工单推送网络异常');
    } finally {
      setPushingTicketId(null);
    }
  };
  const [importStatus, setImportStatus] = useState<{
    readonly ok: boolean;
    readonly text: string;
  } | null>(null);
  const [loadingPreset, setLoadingPreset] = useState<string | null>(null);
  const [auditOnlyBlocked, setAuditOnlyBlocked] = useState<boolean>(false);
  const [auditExpanded, setAuditExpanded] = useState<boolean>(false);
  const [addingTerm, setAddingTerm] = useState<boolean>(false);
  const [newTermZh, setNewTermZh] = useState<string>('');
  const [newTermEn, setNewTermEn] = useState<string>('');
  const [newTermTh, setNewTermTh] = useState<string>('');
  const [newTermMs, setNewTermMs] = useState<string>('');
  const [newTermConstruction, setNewTermConstruction] = useState<Construction>('SOLID_WOOD');
  const [newTermSpecies, setNewTermSpecies] = useState<Species>('OTHER');
  const [newTermForbidden, setNewTermForbidden] = useState<string>('');
  const catalogFileInputRef = useRef<HTMLInputElement | null>(null);

  const handleSubmitNewTerm = (e: React.FormEvent) => {
    e.preventDefault();
    const zh = newTermZh.trim();
    const en = newTermEn.trim();
    if (!zh || !en) return;
    const forbidden = newTermForbidden
      .split(/[,，、\n]/)
      .map((s) => s.trim())
      .filter(Boolean);
    onAddGlossaryEntry({
      termId: `CUSTOM_${Date.now().toString(36).toUpperCase()}`,
      construction: newTermConstruction,
      species: newTermSpecies,
      zh,
      en,
      th: newTermTh.trim() || en,
      ms: newTermMs.trim() || en,
      forbiddenAliases: forbidden,
      approvedBy: '在线新增',
    });
    setNewTermZh('');
    setNewTermEn('');
    setNewTermTh('');
    setNewTermMs('');
    setNewTermForbidden('');
    setAddingTerm(false);
  };

  const master = masters.find((m) => m.sku === activeSku) ?? masters[0]!;
  const skuServices = services.filter((s) => s.sku === activeSku);
  const skuListings = listings.filter((l) => l.sku === activeSku);
  const currentService = skuServices.find((s) => s.market === activeMarket)!;
  const currentListing = skuListings.find((l) => l.market === activeMarket)!;
  const sgService = skuServices.find((s) => s.market === 'SG')!;
  const sgStage = getSingaporeServiceStage(sgService);
  const sgZoneAEnabled = hasSingaporeZoneAPaidInstall(sgService);

  const handleSelectSgStage = (stage: SingaporeServiceStage) => {
    onUpdateRegionalService('SG', buildSingaporeServiceStagePatch(stage));
  };

  const isSpecTampered = currentListing.specImage.observedCartonCount !== master.cartons.length;
  const openTickets = tickets.filter((t) => t.status === 'OPEN');
  const batchReport = useMemo(() => {
    if (!open || activeTab !== 'AUDIT') {
      return { total: listings.length, publishable: listings.length, blocked: 0, pendingZones: 0, rows: [] };
    }
    return runBatchCatalogAudit(masters, services, listings, glossary);
  }, [open, activeTab, masters, services, listings, glossary]);
  const directConflictCount = useMemo(
    () => batchReport.rows.filter((r) => r.issues.some((i) => i.severity === 'BLOCK')).length,
    [batchReport.rows],
  );
  const pendingMasterReviewCount = Math.max(
    0,
    batchReport.total - batchReport.publishable - directConflictCount,
  );
  const sortedAuditRows = useMemo(() => {
    const base = auditOnlyBlocked
      ? batchReport.rows.filter((r) => !r.publishAllowed)
      : [...batchReport.rows].sort((a, b) => {
          const aBlock = a.issues.some((i) => i.severity === 'BLOCK') ? 0 : a.publishAllowed ? 2 : 1;
          const bBlock = b.issues.some((i) => i.severity === 'BLOCK') ? 0 : b.publishAllowed ? 2 : 1;
          return aBlock - bBlock;
        });
    return base;
  }, [batchReport.rows, auditOnlyBlocked]);
  const blockedAuditCount = batchReport.total - batchReport.publishable;

  const directSaleCount = MARKETS.filter(
    (m) => currentEvaluations[m].publishAllowed && !currentEvaluations[m].requiresZoneInquiry,
  ).length;
  const blockedCount = MARKETS.filter((m) => !currentEvaluations[m].publishAllowed).length;
  const unchangedCount = MARKETS.filter(
    (m) => currentEvaluations[m].projectionDigest === baselineDigests[m],
  ).length;

  const handleRunCsTrial = () => {
    const cleanBase = cleanListing(master, currentService);
    const draftProbe = evaluateMarketListing(master, currentService, {
      ...cleanBase,
      specText: csDraft,
    }, glossary);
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
        createdAt: new Date().toISOString().slice(11, 16),
        fromRole: 'CS',
        toRole: v.owner,
        ruleTag: v.ruleTag,
        summaryZh: `客服拟回复已拦截：${v.messageZh}`,
        status: 'OPEN',
      }));
      onAppendTicketsAndFaq(created);
      setCsResultMsg(
        `已拦截违规承诺，自动建单退回：${violations.map((i) => ROLE_NAME_ZH[i.owner]).join(' / ')}。`,
      );
      return;
    }

    if (/[?？]|请问|能否|多少/.test(csDraft)) {
      const trial = trialCustomerServiceReply(master, currentService, csDraft, faqStats, glossary);
      onAppendTicketsAndFaq(trial.ticket ? [trial.ticket] : [], trial.faqStats);
      setCsResultMsg(
        `受控答复：「${trial.replyZh}」${trial.ticket ? `（已流转至 ${ROLE_NAME_ZH[trial.owner]}）` : ''}`,
      );
      return;
    }

    setCsResultMsg('核验通过：客服答复与主档和地区配送规则完全一致。');
  };

  const handleExportJson = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      sku: activeSku,
      furnitureMaster: master,
      regionalServices: skuServices,
      marketListings: skuListings,
      evaluations: currentEvaluations,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeSku}-ssot-package.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadCatalogTemplate = () => {
    const blob = new Blob([CLIENT_CATALOG_TEMPLATE_JSON], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'client-catalog-template.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') return;
      const res = onImportCatalogText(reader.result, file.name);
      setImportStatus(
        res.ok
          ? {
              ok: true,
              text: `已导入「${res.summary.sourceLabelZh}」共 ${res.summary.importedCount} 款（跳过 ${res.summary.skippedCount} 款），检出 ${res.summary.blockFlagCount} 项原册高风险待核项、${res.summary.ambiguousSpeciesCount} 款待补具体木种。`,
            }
          : { ok: false, text: res.error },
      );
    };
    reader.readAsText(file, 'utf-8');
    e.target.value = '';
  };

  const handleLoadMuyeCatalogPreset = async (seriesCode?: string) => {
    const tag = seriesCode ?? 'ALL';
    setLoadingPreset(tag);
    try {
      const resp = await fetch('/data/muye-catalog-2026-11.json');
      if (!resp.ok) throw new Error(`读取沐野 11 月图册数据失败（HTTP ${resp.status}）`);
      const text = await resp.text();
      const res = onImportCatalogText(text, 'muye-catalog-2026-11.json', {
        replaceCatalog: true,
        seriesCode,
      });
      setImportStatus(
        res.ok
          ? {
              ok: true,
              text: `已载入「${res.summary.sourceLabelZh}」共 ${res.summary.importedCount} 款，自动生成 ${res.summary.importedCount * 4} 个四地商品页与原册体检单。`,
            }
          : { ok: false, text: res.error },
      );
      setAuditExpanded(false);
    } catch (err) {
      setImportStatus({
        ok: false,
        text: err instanceof Error ? err.message : '加载沐野产品册失败，请稍后重试。',
      });
    } finally {
      setLoadingPreset(null);
    }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        title="运营与质检工具"
        description={`当前款号 ${master.sku} · ${directSaleCount}/4 地可直售 · ${unchangedCount}/4 地未受改动影响${blockedCount > 0 ? ` · ${blockedCount} 地拦截中` : ''}`}
        widthClass="sm:max-w-[660px]"
      >
        <Tabs value={activeTab} onValueChange={(v) => onTabChange(v as OpsSheetTab)}>
          <TabsList className="mb-4 grid w-full grid-cols-3 gap-1 rounded-[var(--radius-lg)] border border-[#DDD7CA] bg-[#F3F0E8] p-1 sm:grid-cols-5">
            {(
              [
                ['DEMO', '演示案例'],
                ['DELIVERY', '配送设置'],
                ['FLOW', `工单 (${openTickets.length})`],
                ['AUDIT', `资料 (${masters.length})`],
                ['FEISHU', '飞书接入'],
              ] as const
            ).map(([id, label]) => (
              <TabsTrigger
                key={id}
                value={id}
                className="min-h-[34px] rounded-[var(--radius-sm)] px-2 text-[12.5px] font-medium text-[#5C5E55] data-[state=active]:bg-[#FFFDF7] data-[state=active]:font-semibold data-[state=active]:text-[#1F211C] data-[state=active]:shadow-[var(--shadow-xs)]"
              >
                {label}
              </TabsTrigger>
            ))}
          </TabsList>

          {/* TAB 1: 演示案例 (Formerly Red Team + Master Evidence Controls) */}
          <TabsContent value="DEMO" className="space-y-4">
            <div className="rounded-[var(--radius-card)] border border-[#E2DCCF] bg-[#FAF7F0] p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-[13.5px] font-semibold text-[#1F211C]">
                    一键注入异常案例（验证单地拦截与三地隔离）
                  </div>
                  <div className="mt-0.5 text-[12px] text-[#5C5E55]">
                    选择以下任一真实失真场景，观察系统即时拦截并保持其余三个市场不受影响
                  </div>
                </div>
                <Button variant="secondary" size="xs" onClick={onRestoreAllClean}>
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>全部恢复</span>
                </Button>
              </div>

              <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                {RED_TEAM_META.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    disabled={item.id === 'MY_PACKAGING_AS_FINISHED' && !master.cartons[0]?.outerDimensions}
                    onClick={() => {
                      onTriggerAttack(item.id, item.market);
                      onOpenChange(false);
                    }}
                    className="btn-press flex cursor-pointer flex-col items-start gap-1 rounded-[var(--radius-md)] border border-[#DFD9CC] bg-[#FFFDF7] p-2.5 text-left transition-colors hover:border-[#7C5D43]"
                  >
                    <div className="flex items-center gap-1.5">
                      <Badge tone="danger" className="px-1.5 py-0 text-[11px] font-semibold">
                        {MARKET_NAME_ZH[item.market]}
                      </Badge>
                      <span className="text-[12.5px] font-semibold text-[#1F211C]">
                        {item.id === 'SG_SPEC_IMAGE_3_CARTONS' ? `规格图改为 ${master.cartons.length + 1} 箱` : item.labelZh}
                      </span>
                    </div>
                    <span className="text-[11.5px] leading-snug text-[#5C5E55]">
                      {item.detailZh}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {/* Auxiliary Master Evidence & AI Comparison Controls */}
            <div className="space-y-2.5 rounded-[var(--radius-card)] border border-[#E2DCCF] bg-[#FFFDF7] p-3.5">
              <div className="text-[13px] font-semibold text-[#1F211C]">主档证据与文案生成对照</div>

              <label className="flex cursor-pointer items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[#EAE4D7] bg-[#FAF8F3] px-3 py-2.5">
                <div>
                  <div className="text-[12.5px] font-medium text-[#1F211C]">
                    商品主创已补录「桌腿实木」结构证据
                  </div>
                  <div className="text-[11.5px] text-[#5C5E55]">
                    开启后仅放行部位级“桌腿实木”描述，整桌宣称全实木仍会被拦截
                  </div>
                </div>
                <Switch.Root
                  checked={legsVerified}
                  onCheckedChange={onToggleLegsVerified}
                  aria-label="切换桌腿实木证据状态"
                  className="relative h-5 w-9 shrink-0 cursor-pointer rounded-full bg-[#D6D0C3] transition-colors data-[state=checked]:bg-[#23533A]"
                >
                  <Switch.Thumb className="block h-4 w-4 translate-x-0.5 rounded-full bg-[#FFFDF7] shadow transition-transform data-[state=checked]:translate-x-[18px]" />
                </Switch.Root>
              </label>

              <label className="flex cursor-pointer items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[#EAE4D7] bg-[#FAF8F3] px-3 py-2.5">
                <div>
                  <div className="text-[12.5px] font-medium text-[#1F211C]">
                    新加坡服务更新：示例邮区 A 可预约付费安装
                  </div>
                  <div className="text-[11.5px] text-[#5C5E55]">
                    开启后新加坡切换至第二版条款，中/泰/马三地自动保持不受影响（Δ0）
                  </div>
                </div>
                <Switch.Root
                  checked={sgZoneAEnabled}
                  onCheckedChange={(checked) =>
                    handleSelectSgStage(
                      checked ? 'STAGE_2_ZONE_A_PAID_INSTALL' : 'STAGE_1_DOWNSTAIRS_ONLY',
                    )
                  }
                  aria-label="切换新加坡示例邮区 A 付费安装规则"
                  className="relative h-5 w-9 shrink-0 cursor-pointer rounded-full bg-[#D6D0C3] transition-colors data-[state=checked]:bg-[#23533A]"
                >
                  <Switch.Thumb className="block h-4 w-4 translate-x-0.5 rounded-full bg-[#FFFDF7] shadow transition-transform data-[state=checked]:translate-x-[18px]" />
                </Switch.Root>
              </label>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <Button
                  variant={isSpecTampered ? 'danger' : 'secondary'}
                  size="sm"
                  onClick={onToggleTamperedSpecImage}
                >
                  <FileWarning className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{isSpecTampered ? `恢复 ${master.cartons.length} 箱规格图` : `模拟规格图误写 ${master.cartons.length + 1} 箱`}</span>
                </Button>

                <Button
                  variant="secondary"
                  size="sm"
                  disabled={aiBusy}
                  onClick={() => {
                    onDraftControlled();
                    onOpenChange(false);
                  }}
                >
                  <Sparkles className="h-3.5 w-3.5 text-[#23533A]" aria-hidden="true" />
                  <span>按主档生成合规文案</span>
                </Button>

                <Button
                  variant="subtle"
                  size="sm"
                  disabled={aiBusy}
                  onClick={() => {
                    onRunNaiveAiTrap();
                    onOpenChange(false);
                  }}
                >
                  <ShieldAlert className="h-3.5 w-3.5 text-[#9A5B13]" aria-hidden="true" />
                  <span>对照：裸模型直译拦截</span>
                </Button>
              </div>
            </div>
          </TabsContent>

          {/* TAB 2: 配送设置 (Zero native select — 100% Radix Select!) */}
          <TabsContent value="DELIVERY" className="space-y-4">
            <div className="rounded-[var(--radius-card)] border border-[#E2DCCF] bg-[#FAF7F0] p-3.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-[13.5px] font-semibold text-[#1F211C]">
                    四地配送履约口径设置（{master.sku}）
                  </div>
                  <div className="mt-0.5 text-[12px] text-[#5C5E55]">
                    独立调整任一市场送达方式，其余三个市场自动保持不受影响
                  </div>
                </div>
                <Button variant="secondary" size="xs" onClick={handleExportJson}>
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>导出数据包</span>
                </Button>
              </div>

              <div className="mt-3 space-y-2.5">
                {MARKETS.map((mkt) => {
                  const srv = skuServices.find((s) => s.market === mkt)!;
                  const isPending = mkt === 'TH' || mkt === 'MY';
                  return (
                    <div
                      key={mkt}
                      className="rounded-[var(--radius-lg)] border border-[#DFD9CC] bg-[#FFFDF7] p-3"
                    >
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[13.5px] font-semibold text-[#1F211C]">
                              {MARKET_NAME_ZH[mkt]}
                            </span>
                            <Badge tone={isPending ? 'warn' : 'pass'}>
                              {isPending ? '含待核分区' : '已核实'}
                            </Badge>
                            {mkt === 'SG' && sgZoneAEnabled && (
                              <Badge tone="pass">第二版 · 示例邮区 A</Badge>
                            )}
                            <span className="font-mono-tech text-[12px] text-[#7C5D43]">
                              {srv.priceDisplay}
                            </span>
                          </div>
                          <div className="mt-0.5 text-[12px] text-[#5C5E55]">
                            {srv.coverageSummaryZh}
                          </div>
                        </div>

                        <div className="w-full shrink-0 sm:w-[168px]">
                          <Select
                            disabled={isPending}
                            value={srv.deliveryPoint}
                            onValueChange={(val) => {
                              const dp = val as DeliveryPoint;
                              const chosen = DELIVERY_OPTIONS.find((o) => o.value === dp);
                              if (mkt === 'SG' && dp === 'DOWNSTAIRS') {
                                handleSelectSgStage(sgStage);
                                return;
                              }
                              onUpdateRegionalService(mkt, {
                                deliveryPoint: dp,
                                coverageSummaryZh: chosen?.summaryZh ?? srv.coverageSummaryZh,
                                ...(mkt === 'SG' && dp !== 'DOWNSTAIRS'
                                  ? {
                                      installation: dp === 'ROOM_OF_CHOICE' ? 'INCLUDED' : 'NONE',
                                      zones: buildSingaporeServiceStagePatch('STAGE_1_DOWNSTAIRS_ONLY').zones,
                                    }
                                  : {}),
                              });
                            }}
                          >
                            <SelectTrigger
                              size="sm"
                              aria-label={`设置${MARKET_NAME_ZH[mkt]}送达方式`}
                            >
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {DELIVERY_OPTIONS.map((opt) => (
                                <SelectItem key={opt.value} value={opt.value}>
                                  {opt.label}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      </div>

                      {mkt === 'SG' && (
                        <div className="mt-3 space-y-2 border-t border-[#EAE5D9] pt-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <span className="text-[12px] font-medium text-[#1F211C]">
                              新加坡服务条款阶段切换
                            </span>
                            <span className="text-[11px] text-[#6B6B63]">
                              仅作用于新加坡，其余三地不受影响
                            </span>
                          </div>
                          <SegmentedControl
                            ariaLabel="切换新加坡服务条款阶段"
                            value={sgStage}
                            onValueChange={handleSelectSgStage}
                            size="sm"
                            fullWidth
                            options={[
                              {
                                value: 'STAGE_1_DOWNSTAIRS_ONLY',
                                label: '首版 · 不含安装',
                              },
                              {
                                value: 'STAGE_2_ZONE_A_PAID_INSTALL',
                                label: '第二版 · 邮区 A 付费安装',
                              },
                            ]}
                          />
                          <div className="flex flex-wrap gap-1.5 pt-0.5">
                            {srv.zones.map((z) => (
                              <span
                                key={z.zoneId}
                                className={`inline-flex items-center rounded-[var(--radius-sm)] border px-2 py-0.5 text-[11.5px] ${
                                  z.zoneId === 'sg-zone-a-install'
                                    ? 'border-[#23533A]/35 bg-[#EDF4EF] font-medium text-[#23533A]'
                                    : 'border-[#E2DCCF] bg-[#FAF7F0] text-[#5C5E55]'
                                }`}
                              >
                                {z.labelZh}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="rounded-[var(--radius-card)] border border-[#E2DCCF] bg-[#FFFDF7] p-3.5 text-[12.5px]">
              <div className="font-semibold text-[#1F211C]">主档锁定摘要</div>
              <div className="mt-1.5 grid grid-cols-1 gap-1.5 text-[#5C5E55] sm:grid-cols-2">
                <div>
                  成品尺寸：
                  <span className="font-mono-tech font-medium text-[#1F211C]">
                    {Math.round(master.finished.lengthMm / 10)} ×{' '}
                    {Math.round(master.finished.widthMm / 10)} ×{' '}
                    {Math.round(master.finished.heightMm / 10)} cm
                  </span>
                </div>
                <div>
                  核准版本：
                  <span className="font-mono-tech font-medium text-[#23533A]">
                    第 {master.revision} 版（已锁定）
                  </span>
                </div>
                <div className="sm:col-span-2">拆装包装：{master.detachablePartsZh}</div>
              </div>
            </div>
          </TabsContent>

          {/* TAB 3: 工单与客服试答 */}
          <TabsContent value="FLOW" className="space-y-4">
            <div className="rounded-[var(--radius-card)] border border-[#E2DCCF] bg-[#FAF7F0] p-3.5">
              <div className="text-[13.5px] font-semibold text-[#1F211C]">
                客服话术实时校验（当前市场：{MARKET_NAME_ZH[activeMarket]}）
              </div>
              <div className="mt-2 grid grid-cols-1 gap-1.5">
                {CS_TRIAL_SAMPLES.map((s, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setCsDraft(s.text)}
                    className="cursor-pointer rounded-[var(--radius-md)] border border-[#E2DCCF] bg-[#FFFDF7] px-2.5 py-1.5 text-left text-[12px] text-[#1F211C] hover:border-[#7C5D43]"
                  >
                    {s.label}
                  </button>
                ))}
              </div>
              <textarea
                rows={2}
                value={csDraft}
                onChange={(e) => setCsDraft(e.target.value)}
                className="mt-2.5 w-full rounded-[var(--radius-md)] border border-[#CFC8B9] bg-[#FFFDF7] p-2.5 text-[14px] text-[#1F211C] focus:border-[#1F2A22] focus:outline-none"
              />
              <div className="mt-2 flex items-center justify-between gap-2">
                <Button variant="primary" size="sm" onClick={handleRunCsTrial}>
                  <Send className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>校验话术并分流</span>
                </Button>
                <span className="text-[11.5px] text-[#5C5E55]">
                  累计高频追问：尺寸 {faqStats.fitInquiries} · 材质 {faqStats.materialInquiries} · 运费{' '}
                  {faqStats.deliveryInquiries}
                </span>
              </div>
              {csResultMsg && (
                <div className="mt-2.5 rounded-[var(--radius-md)] border border-[#7C5D43]/35 bg-[#FFFDF7] px-3 py-2 text-[12.5px] text-[#1F211C]">
                  {csResultMsg}
                </div>
              )}
              {faqStats.unresolvedLog.length > 0 && (
                <div className="mt-2.5 space-y-1.5 border-t border-[#E5DFD2] pt-2.5">
                  <div className="text-[11.5px] font-medium text-[#5C5E55]">
                    最近买家追问明细（最新 {Math.min(5, faqStats.unresolvedLog.length)} 条）
                  </div>
                  <div className="space-y-1">
                    {faqStats.unresolvedLog.slice(0, 5).map((item) => (
                      <div
                        key={item.id}
                        className="flex items-start justify-between gap-2 rounded-[var(--radius-sm)] bg-[#FFFDF7] px-2.5 py-1.5 text-[12px]"
                      >
                        <span className="min-w-0 flex-1 text-[#1F211C]">
                          <span className="mr-1.5 font-medium text-[#7C5D43]">
                            [{MARKET_NAME_ZH[item.market]}]
                          </span>
                          {item.questionZh}
                        </span>
                        <span className="shrink-0 text-[11px] text-[#6B6B63]">
                          → {ROLE_NAME_ZH[item.owner]}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="space-y-2">
              <div className="text-[13.5px] font-semibold text-[#1F211C]">
                跨岗协同工单（未办结 {openTickets.length} 条）
              </div>
              <div className="space-y-2">
                {tickets.map((t) => (
                  <div
                    key={t.ticketId}
                    className={`flex items-start justify-between gap-3 rounded-[var(--radius-lg)] border p-3 text-[12.5px] ${
                      t.status === 'OPEN'
                        ? 'border-[#B8352B]/30 bg-[#FDF5F3]'
                        : 'border-[#E2DCCF] bg-[#FFFDF7]'
                    }`}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge tone={t.status === 'OPEN' ? 'danger' : 'neutral'}>
                          {MARKET_NAME_ZH[t.market]}
                        </Badge>
                        <span className="font-medium text-[#1F211C]">
                          {ROLE_NAME_ZH[t.fromRole]} → {ROLE_NAME_ZH[t.toRole]}
                        </span>
                        <span className="text-[11.5px] text-[#6B6B63]">{t.createdAt}</span>
                      </div>
                      <div className="text-[#3F4139]">{t.summaryZh}</div>
                    </div>
                    {t.status === 'OPEN' ? (
                      <div className="flex shrink-0 items-center gap-1.5">
                        <Button
                          variant="ghost"
                          size="xs"
                          disabled={pushingTicketId === t.ticketId}
                          onClick={() => void handlePushTicketToFeishu(t)}
                          title="推送工单到飞书群"
                        >
                          <Webhook className="h-3.5 w-3.5 text-[#7C5D43]" aria-hidden="true" />
                          <span>推飞书</span>
                        </Button>
                        <Button variant="secondary" size="xs" onClick={() => onResolveTicket(t.ticketId)}>
                          <CheckCircle2 className="h-3.5 w-3.5 text-[#23533A]" aria-hidden="true" />
                          <span>办结</span>
                        </Button>
                      </div>
                    ) : (
                      <Badge tone="pass">已完成</Badge>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </TabsContent>

          {/* TAB 4: 客户产品资料导入、入库体检、全店批量巡检与四语词库 */}
          <TabsContent value="AUDIT" className="space-y-4">
            {/* Client Product Catalog Import Card */}
            <div className="rounded-[var(--radius-card)] border border-[#D6D0C3] bg-[#FFFDF7] p-3.5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-1.5 text-[13.5px] font-semibold text-[#1F211C]">
                    <FolderUp className="h-4 w-4 text-[#7C5D43]" aria-hidden="true" />
                    <span>导入客户产品资料（支持沐野原生 JSON / CSV / B19 标准格式）</span>
                  </div>
                  <p className="mt-1 mb-0 text-[12px] leading-snug text-[#5C5E55]">
                    默认启动仅加载大赛 B19 测试款（MY-DT-140）。现场可直接一键载入沐野《2026 年 11 月产品册》104 页真实成品库（216 款）做全册体检，或上传任意客户 JSON / CSV 文件。
                  </p>
                </div>
              </div>

              {/* Real Muye Catalog 1-Click Presets */}
              <div className="mt-3 rounded-[var(--radius-lg)] border border-[#DFD9CC] bg-[#FAF7F0] p-3">
                <div className="mb-2 flex items-center gap-1.5 text-[12px] font-semibold text-[#7C5D43]">
                  <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>沐野《2026 年 11 月产品册》真实资料一键实测</span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={loadingPreset !== null}
                    onClick={() => handleLoadMuyeCatalogPreset()}
                  >
                    {loadingPreset === 'ALL' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>载入沐野 11 月全册（216 款）</span>
                  </Button>

                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={loadingPreset !== null}
                    onClick={() => handleLoadMuyeCatalogPreset('AZ')}
                  >
                    {loadingPreset === 'AZ' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : null}
                    <span>仅载入 AZ 桌系列（34 款）</span>
                  </Button>

                  {masters.length !== 1 || masters[0]?.sku !== 'MY-DT-140' ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        onResetToOfficialTestSku();
                        setImportStatus(null);
                      }}
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>恢复大赛测试款</span>
                    </Button>
                  ) : null}
                </div>
              </div>

              {/* Generic File Upload & Template */}
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => catalogFileInputRef.current?.click()}
                >
                  <Upload className="h-3.5 w-3.5 text-[#7C5D43]" aria-hidden="true" />
                  <span>上传本地 JSON / CSV</span>
                </Button>
                <input
                  ref={catalogFileInputRef}
                  type="file"
                  accept=".json,.csv,application/json,text/csv"
                  onChange={handleImportFile}
                  className="sr-only"
                />

                <Button variant="secondary" size="sm" onClick={handleDownloadCatalogTemplate}>
                  <Download className="h-3.5 w-3.5 text-[#7C5D43]" aria-hidden="true" />
                  <span>下载标准模板</span>
                </Button>

                <Button
                  variant="subtle"
                  size="sm"
                  onClick={() => {
                    const res = onImportCatalogText(CLIENT_CATALOG_TEMPLATE_JSON, 'client-template.json');
                    setImportStatus(
                      res.ok
                        ? { ok: true, text: `已载入示例客户扩展款（MY-CUST-160），展厅与入户测算已支持切换。` }
                        : { ok: false, text: res.error },
                    );
                  }}
                >
                  <span>试导扩展示例款</span>
                </Button>
              </div>

              {importStatus && (
                <div
                  className={`mt-2.5 rounded-[var(--radius-md)] border px-3 py-2 text-[12px] ${
                    importStatus.ok
                      ? 'border-[#23533A]/35 bg-[#EDF4EF] text-[#23533A]'
                      : 'border-[#B8352B]/35 bg-[#FDF2F0] text-[#B8352B]'
                  }`}
                >
                  {importStatus.text}
                </div>
              )}

              {/* Automatic Intake Audit Summary & Clickable Critical Findings */}
              {importSummary && (
                <div className="mt-3 space-y-2.5 border-t border-[#EAE5D9] pt-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[12.5px] font-semibold text-[#1F211C]">
                      入库自动体检报告 · {importSummary.sourceLabelZh}
                    </span>
                    <span className="text-[11.5px] text-[#6B6B63]">
                      含天然差异提示（然/野）{importSummary.naturalDisclosureCount} 款
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <div className="rounded-[var(--radius-md)] border border-[#E2DCCF] bg-[#FAF7F0] p-2">
                      <div className="text-[11px] text-[#6B6B63]">已入库 / 跳过</div>
                      <div className="font-mono-tech mt-0.5 text-[15px] font-semibold text-[#1F211C]">
                        {importSummary.importedCount}
                        <span className="text-[11.5px] font-normal text-[#787870]">
                          {' '}
                          / {importSummary.skippedCount}
                        </span>
                      </div>
                    </div>
                    <div className="rounded-[var(--radius-md)] border border-[#B8352B]/30 bg-[#FDF5F3] p-2">
                      <div className="text-[11px] text-[#B8352B]">高风险待核项</div>
                      <div className="font-mono-tech mt-0.5 text-[15px] font-semibold text-[#B8352B]">
                        {importSummary.blockFlagCount} 项
                      </div>
                    </div>
                    <div className="rounded-[var(--radius-md)] border border-[#9A5B13]/30 bg-[#FBF4E6] p-2">
                      <div className="text-[11px] text-[#7A480E]">缺具体木种</div>
                      <div className="font-mono-tech mt-0.5 text-[15px] font-semibold text-[#9A5B13]">
                        {importSummary.ambiguousSpeciesCount} 款
                      </div>
                    </div>
                    <div className="rounded-[var(--radius-md)] border border-[#E2DCCF] bg-[#FAF7F0] p-2">
                      <div className="text-[11px] text-[#6B6B63]">包装待补测</div>
                      <div className="font-mono-tech mt-0.5 text-[15px] font-semibold text-[#7C5D43]">
                        {importSummary.missingPackagingCount} 款
                      </div>
                    </div>
                  </div>

                  {importSummary.skippedReasons.length > 0 && (
                    <div className="rounded-[var(--radius-md)] border border-[#E2DCCF] bg-[#FAF7F0] px-2.5 py-1.5 text-[11.5px] text-[#5C5E55]">
                      未入库条目：{importSummary.skippedReasons.join('；')}
                    </div>
                  )}

                  {importSummary.criticalFindings.filter((f) => f.flag.severity === 'BLOCK').length > 0 && (
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-1 text-[12px] font-semibold text-[#B8352B]">
                        <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>原册高风险待核清单（点击直达对应款式核验）</span>
                      </div>
                      <div className="max-h-[210px] space-y-1.5 overflow-y-auto pr-1">
                        {importSummary.criticalFindings
                          .filter((item) => item.flag.severity === 'BLOCK')
                          .map((item, idx) => (
                            <div
                              key={`${item.sku}-${item.flag.code}-${idx}`}
                              className="flex items-start justify-between gap-2 rounded-[var(--radius-md)] border border-[#B8352B]/25 bg-[#FDF5F3] px-2.5 py-2 text-[12px]"
                            >
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-mono-tech font-semibold text-[#B8352B]">
                                    [{item.flag.code}]
                                  </span>
                                  <span className="font-semibold text-[#1F211C]">
                                    {item.nameZh}
                                  </span>
                                  <span className="font-mono-tech text-[11px] text-[#6B6B63]">
                                    {item.sku}
                                    {item.slideNumber
                                      ? ` · S${String(item.slideNumber).padStart(3, '0')}`
                                      : ''}
                                  </span>
                                </div>
                                <div className="mt-0.5 text-[11.5px] leading-snug text-[#3F4139]">
                                  {item.flag.messageZh}
                                </div>
                              </div>
                              <Button
                                variant="secondary"
                                size="xs"
                                onClick={() =>
                                  onJumpToSku(
                                    item.sku,
                                    item.flag.code === 'MAT-03' ? 'SG' : 'CN',
                                    item.flag.code === 'MAT-03' ? 'MATRIX_4' : 'SHOWROOM',
                                  )
                                }
                              >
                                <span>定位</span>
                                <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                              </Button>
                            </div>
                          ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="rounded-[var(--radius-card)] border border-[#E2DCCF] bg-[#FAF7F0] p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[13.5px] font-semibold text-[#1F211C]">
                  全店批量巡检（{masters.length} 款 × 4 市场 = {batchReport.total} 页）
                </span>
                <div className="flex items-center gap-2">
                  {blockedAuditCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setAuditOnlyBlocked((v) => !v)}
                      className={`cursor-pointer rounded-[var(--radius-sm)] border px-2 py-0.5 text-[11.5px] font-medium transition-colors ${
                        auditOnlyBlocked
                          ? 'border-[#B8352B] bg-[#B8352B] text-[#FFFDF7]'
                          : 'border-[#DFD9CC] bg-[#FFFDF7] text-[#3F4139] hover:border-[#B8352B]'
                      }`}
                    >
                      仅看未通过 ({blockedAuditCount})
                    </button>
                  )}
                  <Badge tone={batchReport.publishable === batchReport.total ? 'pass' : 'warn'}>
                    通过 {batchReport.publishable}
                    {directConflictCount > 0 ? ` · 冲突 ${directConflictCount}` : ''}
                    {pendingMasterReviewCount > 0 ? ` · 待复核 ${pendingMasterReviewCount}` : ''}
                  </Badge>
                </div>
              </div>
              <div className="mt-2.5 max-h-[260px] overflow-auto rounded-[var(--radius-md)] border border-[#DFD9CC] bg-[#FFFDF7]">
                <table className="w-full border-collapse text-left text-[12px]">
                  <thead className="sticky top-0 bg-[#F3F0E8] text-[#5C5E55]">
                    <tr>
                      <th className="border-b border-[#E2DCCF] px-2.5 py-2">款号</th>
                      <th className="border-b border-[#E2DCCF] px-2.5 py-2">市场</th>
                      <th className="border-b border-[#E2DCCF] px-2.5 py-2">核验结论</th>
                      <th className="border-b border-[#E2DCCF] px-2.5 py-2 text-right">操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EAE5D9]">
                    {(auditExpanded ? sortedAuditRows : sortedAuditRows.slice(0, 40)).map((r) => {
                      const hasDirectBlock = r.issues.some((i) => i.severity === 'BLOCK');
                      return (
                        <tr key={`${r.sku}-${r.market}`} className="hover:bg-[#FAF7F0]">
                          <td className="font-mono-tech px-2.5 py-1.5">{r.sku}</td>
                          <td className="px-2.5 py-1.5 font-medium">{MARKET_NAME_ZH[r.market]}</td>
                          <td className="px-2.5 py-1.5">
                            {r.publishAllowed ? (
                              <span className="font-medium text-[#23533A]">页面核验通过</span>
                            ) : hasDirectBlock ? (
                              <span className="font-semibold text-[#B8352B]">
                                页面内容冲突（已拦截）
                              </span>
                            ) : (
                              <span className="font-medium text-[#9A5B13]">
                                等待主档复核
                              </span>
                            )}
                          </td>
                          <td className="px-2.5 py-1.5 text-right">
                            <button
                              type="button"
                              onClick={() => onJumpToSku(r.sku, r.market, 'SHOWROOM')}
                              className="cursor-pointer text-[11.5px] font-medium text-[#7C5D43] hover:text-[#1F2A22] hover:underline"
                            >
                              查看
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {sortedAuditRows.length > 40 && (
                <div className="mt-2 flex items-center justify-between text-[11.5px] text-[#6B6B63]">
                  <span>
                    当前展示 {auditExpanded ? sortedAuditRows.length : 40} / {sortedAuditRows.length} 行
                  </span>
                  <button
                    type="button"
                    onClick={() => setAuditExpanded((v) => !v)}
                    className="cursor-pointer font-medium text-[#7C5D43] hover:text-[#1F2A22] hover:underline"
                  >
                    {auditExpanded ? '收起至前 40 行' : `展开全部 ${sortedAuditRows.length} 行`}
                  </button>
                </div>
              )}
            </div>

            <div className="rounded-[var(--radius-card)] border border-[#E2DCCF] bg-[#FFFDF7] p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[13.5px] font-semibold text-[#1F211C]">四语受控材质词库</span>
                  <Badge tone="neutral">{glossary.length} 条 · 含沐野在产木种</Badge>
                </div>
                <Button
                  variant="secondary"
                  size="xs"
                  onClick={() => setAddingTerm((prev) => !prev)}
                >
                  <Plus className="h-3.5 w-3.5 text-[#7C5D43]" aria-hidden="true" />
                  <span>{addingTerm ? '收起表单' : '新增词条'}</span>
                </Button>
              </div>

              {addingTerm && (
                <form
                  onSubmit={handleSubmitNewTerm}
                  className="mt-3 space-y-2.5 rounded-[var(--radius-lg)] border border-[#DFD9CC] bg-[#FAF7F0] p-3"
                >
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <input
                      type="text"
                      required
                      aria-label="中文主档术语"
                      placeholder="中文术语（如：柚木贴面）"
                      value={newTermZh}
                      onChange={(e) => setNewTermZh(e.target.value)}
                      className="rounded-[var(--radius-md)] border border-[#CFC8B9] bg-[#FFFDF7] px-2.5 py-1.5 text-[13px] text-[#1F211C]"
                    />
                    <input
                      type="text"
                      required
                      aria-label="英文核准译名"
                      placeholder="英文译名（如：Teak Veneer）"
                      value={newTermEn}
                      onChange={(e) => setNewTermEn(e.target.value)}
                      className="rounded-[var(--radius-md)] border border-[#CFC8B9] bg-[#FFFDF7] px-2.5 py-1.5 text-[13px] text-[#1F211C]"
                    />
                    <input
                      type="text"
                      aria-label="泰文核准译名"
                      placeholder="泰文译名（选填）"
                      value={newTermTh}
                      onChange={(e) => setNewTermTh(e.target.value)}
                      className="rounded-[var(--radius-md)] border border-[#CFC8B9] bg-[#FFFDF7] px-2.5 py-1.5 text-[13px] text-[#1F211C]"
                    />
                    <input
                      type="text"
                      aria-label="马来文核准译名"
                      placeholder="马来文译名（选填）"
                      value={newTermMs}
                      onChange={(e) => setNewTermMs(e.target.value)}
                      className="rounded-[var(--radius-md)] border border-[#CFC8B9] bg-[#FFFDF7] px-2.5 py-1.5 text-[13px] text-[#1F211C]"
                    />
                    <Select
                      value={newTermConstruction}
                      onValueChange={(v) => setNewTermConstruction(v as Construction)}
                    >
                      <SelectTrigger size="sm" aria-label="选择材质结构">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {GLOSSARY_CONSTRUCTION_OPTIONS.map((opt) => (
                          <SelectItem key={opt.value} value={opt.value}>
                            {opt.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Select
                      value={newTermSpecies}
                      onValueChange={(v) => setNewTermSpecies(v as Species)}
                    >
                      <SelectTrigger size="sm" aria-label="选择木种类别">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {GLOSSARY_SPECIES_OPTIONS.map((opt) => (
                          <SelectItem key={opt.value} value={opt.value}>
                            {opt.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <input
                    type="text"
                    aria-label="禁用失真词"
                    placeholder="禁用失真词（逗号分隔，如：全实木, Solid Teak）"
                    value={newTermForbidden}
                    onChange={(e) => setNewTermForbidden(e.target.value)}
                    className="w-full rounded-[var(--radius-md)] border border-[#CFC8B9] bg-[#FFFDF7] px-2.5 py-1.5 text-[13px] text-[#1F211C]"
                  />
                  <div className="flex justify-end gap-2">
                    <Button type="button" variant="ghost" size="xs" onClick={() => setAddingTerm(false)}>
                      取消
                    </Button>
                    <Button
                      type="submit"
                      variant="primary"
                      size="xs"
                      disabled={!newTermZh.trim() || !newTermEn.trim()}
                    >
                      加入受控词库
                    </Button>
                  </div>
                </form>
              )}

              <div className="mt-2.5 max-h-[280px] overflow-auto rounded-[var(--radius-md)] border border-[#E2DCCF]">
                <table className="w-full border-collapse text-left text-[12px]">
                  <thead className="sticky top-0 bg-[#F3F0E8] text-[#5C5E55]">
                    <tr>
                      <th className="border-b border-[#E2DCCF] px-2.5 py-2">主档术语</th>
                      <th className="border-b border-[#E2DCCF] px-2.5 py-2">核准多语译名</th>
                      <th className="border-b border-[#E2DCCF] px-2.5 py-2">禁用失真词</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EAE5D9]">
                    {glossary.map((g) => (
                      <tr key={g.termId}>
                        <td className="px-2.5 py-1.5 align-top font-semibold text-[#1F211C]">
                          <div>{g.zh}</div>
                          <div className="text-[10.5px] font-normal text-[#787870]">{g.approvedBy}</div>
                        </td>
                        <td className="px-2.5 py-1.5 align-top text-[#3F4139]">
                          {g.en} / {g.th} / {g.ms}
                        </td>
                        <td className="px-2.5 py-1.5 align-top text-[#B8352B]">
                          {g.forbiddenAliases.slice(0, 3).join('、') || '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </TabsContent>

          {/* TAB 5: 飞书机器人接入与实时卡片推送 */}
          <TabsContent value="FEISHU" className="space-y-4">
            <div className="space-y-2.5 rounded-[var(--radius-card)] border border-[#E2DCCF] bg-[#FAF7F0] p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[13.5px] font-semibold text-[#1F211C]">
                  <Bot className="h-4 w-4 text-[#23533A]" aria-hidden="true" />
                  <span>方式一 · 飞书开放平台应用机器人（群内 / 私聊双向对话）</span>
                </div>
                <Badge tone={feishuStatus?.appBotConfigured ? 'pass' : 'neutral'}>
                  {feishuStatus?.appBotConfigured ? '已启用自动回信' : '服务端待填 AppID/Secret'}
                </Badge>
              </div>
              <div className="text-[12px] leading-relaxed text-[#5C5E55]">
                在飞书开放平台自建应用的「事件与回调」填入下方公网地址（已支持 <code className="font-mono-tech">url_verification</code> 握手、Token 校验与 AES-256-CBC 解密），订阅 <code className="font-mono-tech">im.message.receive_v1</code> 并开启 <code className="font-mono-tech">im:message</code> 权限，在飞书群 @ 机器人即可实时查 217 款产品册、算入户余量并返回防伪核验卡片。
              </div>
              <div className="flex items-center gap-2">
                <code className="font-mono-tech min-w-0 flex-1 truncate rounded-[var(--radius-md)] border border-[#D6D0C3] bg-[#FFFDF7] px-2.5 py-2 text-[12px] text-[#1F211C]">
                  {feishuStatus?.callbackUrl || 'https://b19.thecode.blog/api/feishu/events'}
                </code>
                <Button type="button" variant="secondary" size="sm" onClick={() => void handleCopyFeishuCallback()}>
                  {feishuCopied ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
                  <span>{feishuCopied ? '已复制' : '复制回调地址'}</span>
                </Button>
              </div>
              <div className="flex flex-wrap gap-1.5 text-[11px] text-[#5C5E55]">
                <Badge tone={feishuStatus?.verificationTokenConfigured ? 'pass' : 'neutral'}>
                  Verification Token：{feishuStatus?.verificationTokenConfigured ? '已开启' : '可选未设'}
                </Badge>
                <Badge tone={feishuStatus?.encryptKeyConfigured ? 'pass' : 'neutral'}>
                  Encrypt Key：{feishuStatus?.encryptKeyConfigured ? '已开启' : '可选未设'}
                </Badge>
              </div>
            </div>

            <div className="space-y-3 rounded-[var(--radius-card)] border border-[#E2DCCF] bg-[#FFFDF7] p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[13.5px] font-semibold text-[#1F211C]">
                  <Webhook className="h-4 w-4 text-[#7C5D43]" aria-hidden="true" />
                  <span>方式二 · 飞书群自定义机器人（零审批 30 秒直连推卡片）</span>
                </div>
                <Badge tone={feishuStatus?.webhookConfigured || feishuWebhookUrl.trim() ? 'pass' : 'neutral'}>
                  {feishuStatus?.webhookConfigured ? '服务端默认已配' : feishuWebhookUrl.trim() ? '当前会话已填' : '待填入'}
                </Badge>
              </div>
              <div className="text-[12px] text-[#5C5E55]">
                在任意飞书群「设置 → 群机器人 → 添加自定义机器人」复制 Webhook 地址贴入下方（仅允许官方 <code className="font-mono-tech">open.feishu.cn</code> 域名，防 SSRF），即可一键将导购答复与未核工单推入飞书群。
              </div>
              <div className="space-y-2">
                <input
                  type="url"
                  aria-label="飞书群自定义机器人 Webhook URL"
                  placeholder="https://open.feishu.cn/open-apis/bot/v2/hook/xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                  value={feishuWebhookUrl}
                  onChange={(e) => onChangeFeishuWebhookUrl(e.target.value)}
                  className="w-full rounded-[var(--radius-md)] border border-[#CFC8B9] bg-[#FAF7F0] px-3 py-2 text-[16px] text-[#1F211C] placeholder:text-[#8E8A80] focus:border-[#1F2A22] focus:bg-[#FFFDF7] focus:outline-none sm:text-[12.5px]"
                />
                <input
                  type="password"
                  aria-label="飞书群机器人加签 Secret"
                  placeholder="安全设置 → 签名校验 Secret（未开启加签可留空）"
                  value={feishuWebhookSecret}
                  onChange={(e) => onChangeFeishuWebhookSecret(e.target.value)}
                  className="w-full rounded-[var(--radius-md)] border border-[#CFC8B9] bg-[#FAF7F0] px-3 py-2 text-[16px] text-[#1F211C] placeholder:text-[#8E8A80] focus:border-[#1F2A22] focus:bg-[#FFFDF7] focus:outline-none sm:text-[12.5px]"
                />
              </div>

              <div className="space-y-2 border-t border-[#EAE5D9] pt-3">
                <div className="text-[12px] font-medium text-[#1F211C]">
                  模拟飞书群 <code className="font-mono-tech rounded bg-[#F3F0E8] px-1">@木作明规</code> 提问并实测卡片推送
                </div>
                <textarea
                  rows={2}
                  value={feishuSimQuestion}
                  onChange={(e) => setFeishuSimQuestion(e.target.value)}
                  className="w-full rounded-[var(--radius-md)] border border-[#CFC8B9] bg-[#FAF7F0] p-2.5 text-[16px] text-[#1F211C] focus:border-[#1F2A22] focus:bg-[#FFFDF7] focus:outline-none sm:text-[12.5px]"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-[12px] text-[#5C5E55]">
                    <input
                      type="checkbox"
                      checked={feishuSimPush}
                      onChange={(e) => setFeishuSimPush(e.target.checked)}
                      className="h-3.5 w-3.5 accent-[#1F2A22]"
                    />
                    <span>生成同时推送到上述飞书群</span>
                  </label>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="secondary"
                      size="xs"
                      disabled={feishuBusy}
                      onClick={() => void handleFeishuSimulate()}
                    >
                      {feishuBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />}
                      <span>模拟问答与预览卡片</span>
                    </Button>
                    <Button
                      type="button"
                      variant="primary"
                      size="xs"
                      disabled={feishuBusy}
                      onClick={() => void handleFeishuTestPush()}
                    >
                      <Send className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>立即推飞书群</span>
                    </Button>
                  </div>
                </div>

                {feishuSimMsg && (
                  <div className="rounded-[var(--radius-md)] border border-[#23533A]/30 bg-[#EDF4EF] px-3 py-2 text-[12px] text-[#23533A]">
                    {feishuSimMsg}
                  </div>
                )}

                {feishuSimCardPreview && (
                  <details className="rounded-[var(--radius-md)] border border-[#E2DCCF] bg-[#FAF7F0] p-2.5 text-[11.5px]">
                    <summary className="cursor-pointer font-medium text-[#1F211C]">
                      查看飞书 Interactive Card 载荷结构（含防伪注脚与实机跳转按钮）
                    </summary>
                    <pre className="font-mono-tech mt-2 max-h-[200px] overflow-auto whitespace-pre-wrap text-[11px] text-[#3F4139]">
                      {JSON.stringify(feishuSimCardPreview, null, 2)}
                    </pre>
                  </details>
                )}
              </div>
            </div>

            <div className="space-y-2 rounded-[var(--radius-card)] border border-[#E2DCCF] bg-[#FAF7F0] p-3.5">
              <div className="flex items-center justify-between gap-2">
                <div className="text-[13px] font-semibold text-[#1F211C]">
                  最近飞书收发记录（{feishuStatus?.recentActivity?.length ?? 0}）
                </div>
                <Button type="button" variant="ghost" size="xs" onClick={() => void loadFeishuStatus()}>
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>刷新</span>
                </Button>
              </div>
              {feishuStatus?.recentActivity && feishuStatus.recentActivity.length > 0 ? (
                <div className="max-h-[220px] space-y-1.5 overflow-y-auto pr-1">
                  {feishuStatus.recentActivity.map((item) => (
                    <div
                      key={item.id}
                      className="rounded-[var(--radius-md)] border border-[#E2DCCF] bg-[#FFFDF7] p-2.5 text-[12px]"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <div className="flex items-center gap-1.5">
                          <Badge tone={item.delivered ? 'pass' : 'neutral'}>
                            {item.direction === 'INBOUND_EVENT'
                              ? '飞书群收信'
                              : item.direction === 'OUTBOUND_WEBHOOK'
                                ? '群卡片推送'
                                : '本地模拟'}
                          </Badge>
                          <span className="font-medium text-[#1F211C]">
                            {MARKET_NAME_ZH[item.market]}站
                          </span>
                        </div>
                        <span className="font-mono-tech text-[11px] text-[#787870]">
                          {item.timestamp}
                        </span>
                      </div>
                      <div className="mt-1 font-medium text-[#1F211C]">问：{item.question}</div>
                      <div className="mt-0.5 line-clamp-2 text-[11.5px] text-[#5C5E55]">
                        {item.noteZh} · {item.answerPreview}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-[12px] text-[#6B6B63]">
                  尚无收发记录。配置回调后在飞书群 @ 机器人发消息，或点击上方「模拟问答 / 立即推飞书群」即可在此实时追踪。
                </div>
              )}
            </div>
          </TabsContent>
        </Tabs>
      </SheetContent>
    </Sheet>
  );
};
