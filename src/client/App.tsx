import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Compass, Headphones, LayoutGrid, MessageSquare, SlidersHorizontal, Store } from 'lucide-react';
import { toast } from 'sonner';
import {
  applyMasterVariant,
  applyRedTeamAttack,
  applyTemplateToMeasurements,
  buildSingaporeServiceStagePatch,
  cleanListing,
  CONTROLLED_GLOSSARY,
  createInitialCatalog,
  createMeasurementsFromTemplate,
  draftControlledCopyLocal,
  evaluateAllMarkets,
  evaluateFullRoute,
  evaluateMarketListing,
  importClientCatalog,
  MARKETS,
  restoreListingFromMaster,
  trialCustomerServiceReply,
  verifyDesignerSolidWoodLegs,
  type ConciergeHandoffRequest,
  type RouteMeasurements,
  type SceneId,
  type SingaporeServiceStage,
} from '../shared/engine';
import type { HandoffEventPayload, HandoffSession } from '../shared/handoffTypes';
import type {
  BuyerFaqStats,
  CatalogImportSummary,
  FurnitureMaster,
  GlossaryEntry,
  Market,
  MarketListing,
  RedTeamAttackId,
  RegionalService,
  WorkflowTicket,
} from '../shared/types';
import { ConciergeDrawer } from './components/ConciergeDrawer';
import { FitCheckWidget } from './components/FitCheckWidget';
import { FourMarketMatrix } from './components/FourMarketMatrix';
import { HumanHandoffModal } from './components/HumanHandoffModal';
import { OpsToolsSheet, type OpsSheetTab } from './components/OpsToolsSheet';
import { PhotoCalibratorModal } from './components/PhotoCalibratorModal';
import { ShowroomView, type ShowroomFitSummary } from './components/ShowroomView';
import { Button } from './components/ui/button';

export type WorkspaceTabMode = 'SHOWROOM' | 'MATRIX_4' | 'FIT_CHECK';

const MARKET_NAME_ZH: Record<Market, string> = {
  CN: '中国',
  SG: '新加坡',
  TH: '泰国',
  MY: '马来西亚',
};

const INITIAL_TICKETS: readonly WorkflowTicket[] = [
  {
    ticketId: 'TK-101',
    sku: 'MY-DT-140',
    market: 'TH',
    createdAt: '09:40',
    fromRole: 'OPS',
    toRole: 'LOGISTICS',
    ruleTag: 'SHIP-03',
    summaryZh: '清迈山区与普吉离岛大件木作附加运费待物流负责人核实回填',
    status: 'OPEN',
  },
];

const INITIAL_FAQ_STATS: BuyerFaqStats = {
  fitInquiries: 18,
  materialInquiries: 26,
  deliveryInquiries: 14,
  unresolvedLog: [
    {
      id: 'FAQ-01',
      market: 'MY',
      category: 'DELIVERY',
      questionZh: '东马砂拉越古晋跨海大件木作船期与上楼附加费明细',
      owner: 'LOGISTICS',
    },
  ],
};

export const App: React.FC = () => {
  const initial = useMemo(() => createInitialCatalog(), []);

  const [masters, setMasters] = useState<readonly FurnitureMaster[]>(initial.masters);
  const [services, setServices] = useState<readonly RegionalService[]>(initial.services);
  const [listings, setListings] = useState<readonly MarketListing[]>(initial.listings);
  const [glossary, setGlossary] = useState<readonly GlossaryEntry[]>(CONTROLLED_GLOSSARY);
  const [tickets, setTickets] = useState<readonly WorkflowTicket[]>(INITIAL_TICKETS);
  const [faqStats, setFaqStats] = useState<BuyerFaqStats>(INITIAL_FAQ_STATS);

  const [activeSku, setActiveSku] = useState<string>('MY-DT-140');
  const [activeMarket, setActiveMarket] = useState<Market>('SG');
  const [viewMode, setViewMode] = useState<WorkspaceTabMode>('SHOWROOM');
  const [activeFitScene, setActiveFitScene] = useState<SceneId>('L_CORRIDOR');

  const [measurements, setMeasurements] = useState<RouteMeasurements>(() =>
    createMeasurementsFromTemplate('sg-hdb'),
  );
  const [carryMode, setCarryMode] = useState<'WHOLE_TABLE' | 'SPLIT_CARTONS'>('SPLIT_CARTONS');

  const [opsOpen, setOpsOpen] = useState<boolean>(false);
  const [opsTab, setOpsTab] = useState<OpsSheetTab>('DEMO');
  const [conciergeOpen, setConciergeOpen] = useState<boolean>(false);
  const [conciergePrompt, setConciergePrompt] = useState<string | null>(null);
  const [feishuWebhookUrl, setFeishuWebhookUrl] = useState<string>('');
  const [feishuWebhookSecret, setFeishuWebhookSecret] = useState<string>('');
  const [handoffSessions, setHandoffSessions] = useState<readonly HandoffSession[]>([]);
  const [activeHandoffId, setActiveHandoffId] = useState<string | null>(null);
  const [handoffOpen, setHandoffOpen] = useState<boolean>(false);
  const [handoffStreamConnected, setHandoffStreamConnected] = useState<boolean>(false);
  const localCreatedHandoffIdsRef = useRef<Set<string>>(new Set());
  const [importSummary, setImportSummary] = useState<CatalogImportSummary | null>(null);
  const [calibratorOpen, setCalibratorOpen] = useState<boolean>(false);
  const [calibratorScene, setCalibratorScene] = useState<SceneId>('L_CORRIDOR');
  const [aiBusy, setAiBusy] = useState<boolean>(false);

  const currentMaster = useMemo(
    () => masters.find((m) => m.sku === activeSku) ?? masters[0]!,
    [masters, activeSku],
  );

  const currentServicesMap = useMemo(() => {
    const map = {} as Record<Market, RegionalService>;
    for (const m of MARKETS) {
      map[m] = services.find((s) => s.sku === currentMaster.sku && s.market === m)!;
    }
    return map;
  }, [services, currentMaster.sku]);

  const currentListingsMap = useMemo(() => {
    const map = {} as Record<Market, MarketListing>;
    for (const m of MARKETS) {
      map[m] = listings.find((l) => l.sku === currentMaster.sku && l.market === m)!;
    }
    return map;
  }, [listings, currentMaster.sku]);

  const baselineDigests = useMemo(() => {
    const baseServices: RegionalService[] = [];
    const baseListings: MarketListing[] = [];
    for (const m of MARKETS) {
      const initSrv = initial.services.find(
        (s) => s.sku === currentMaster.sku && s.market === m,
      );
      const srv = initSrv ?? currentServicesMap[m];
      baseServices.push(srv);
      const initPage = initial.listings.find(
        (l) => l.sku === currentMaster.sku && l.market === m,
      );
      if (initPage) {
        baseListings.push(
          currentMaster.revision === 1
            ? initPage
            : {
                ...initPage,
                approvalStamp: initPage.approvalStamp
                  ? { ...initPage.approvalStamp, masterRevision: currentMaster.revision }
                  : null,
              },
        );
      } else {
        baseListings.push(cleanListing(currentMaster, srv));
      }
    }
    const cleanEvals = evaluateAllMarkets(currentMaster, baseServices, baseListings, glossary);
    return {
      CN: cleanEvals.CN.projectionDigest,
      SG: cleanEvals.SG.projectionDigest,
      TH: cleanEvals.TH.projectionDigest,
      MY: cleanEvals.MY.projectionDigest,
    };
  }, [currentMaster, currentServicesMap, initial.services, initial.listings, glossary]);

  const evaluations = useMemo(
    () => evaluateAllMarkets(currentMaster, services, listings, glossary),
    [currentMaster, services, listings, glossary],
  );

  const activeEval = evaluations[activeMarket];
  const anyMarketBlocked = MARKETS.some((m) => !evaluations[m].publishAllowed);

  const effectiveCarryMode =
    currentMaster.detachableLegs && currentMaster.cartons.length > 1
      ? carryMode
      : 'WHOLE_TABLE';

  // Unified 6-Scene Full-Route Report (Single Source of Truth across Showroom & Fit Check!)
  const fitReport = useMemo(
    () => evaluateFullRoute(currentMaster, measurements, effectiveCarryMode),
    [currentMaster, measurements, effectiveCarryMode],
  );

  // Showroom shares the active carry mode with Fit Check so status never contradicts across tabs
  const showroomFitReport = fitReport;

  const showroomFitSummary: ShowroomFitSummary = useMemo(() => {
    const bn = showroomFitReport.bottleneckScene
      ? showroomFitReport.stages[showroomFitReport.bottleneckScene]
      : null;
    return {
      status: showroomFitReport.overallStatus,
      marginCm: bn?.marginCm ?? null,
      wholeBestMarginCm: showroomFitReport.wholeBestMarginCm,
      splitWorstMarginCm: showroomFitReport.splitWorstMarginCm,
      hasUserMeasurements: showroomFitReport.hasUserMeasurements,
      templateLabelZh: measurements.templateLabelZh,
      bottleneckLabelZh: bn?.labelZh ?? null,
      headlineZh: showroomFitReport.overallHeadlineZh,
    };
  }, [showroomFitReport, measurements.templateLabelZh]);

  const activeHandoffCount = useMemo(
    () => handoffSessions.filter((s) => s.status !== 'RESOLVED').length,
    [handoffSessions],
  );

  const upsertHandoffSession = useCallback((session: HandoffSession) => {
    setHandoffSessions((prev) => {
      const idx = prev.findIndex((s) => s.sessionId === session.sessionId);
      if (idx < 0) return [session, ...prev];
      const next = [...prev];
      next[idx] = session;
      return next;
    });
  }, []);

  // Subscribe to real-time multi-seat handoff SSE stream & support ?handoff=HO-xxx deep links
  useEffect(() => {
    const urlParams = new URLSearchParams(window.location.search);
    const deepLinkSessionId = urlParams.get('handoff');

    let closed = false;
    let es: EventSource | null = null;

    const loadInitial = async () => {
      try {
        const resp = await fetch('/api/handoff/sessions');
        if (!resp.ok || closed) return;
        const data = (await resp.json()) as { sessions?: readonly HandoffSession[] };
        if (data.sessions) {
          setHandoffSessions(data.sessions);
          if (deepLinkSessionId && data.sessions.some((s) => s.sessionId === deepLinkSessionId)) {
            setActiveHandoffId(deepLinkSessionId);
            setHandoffOpen(true);
          }
        }
      } catch {
        // Offline safe
      }
    };
    void loadInitial();

    if (typeof EventSource !== 'undefined') {
      es = new EventSource('/api/handoff/stream');
      es.onopen = () => {
        if (!closed) setHandoffStreamConnected(true);
      };
      es.onerror = () => {
        if (!closed) setHandoffStreamConnected(false);
      };
      es.addEventListener('handoff', (rawEvent) => {
        if (closed) return;
        try {
          const payload = JSON.parse((rawEvent as MessageEvent).data) as HandoffEventPayload;
          if (payload.type === 'SNAPSHOT' && payload.sessions) {
            setHandoffSessions(payload.sessions);
            if (deepLinkSessionId && payload.sessions.some((s) => s.sessionId === deepLinkSessionId)) {
              setActiveHandoffId(deepLinkSessionId);
              setHandoffOpen(true);
            }
          } else if (payload.type === 'SESSION_CREATED' && payload.session) {
            const created = payload.session;
            upsertHandoffSession(created);
            if (!localCreatedHandoffIdsRef.current.has(created.sessionId)) {
              setActiveHandoffId(created.sessionId);
              setHandoffOpen(true);
              toast(
                `${created.source === 'FEISHU' ? '飞书群' : 'Web'}客户请求转人工（${created.sessionId}），已弹出多席协作对话框`,
              );
            }
          } else if (payload.type === 'SESSION_UPDATED' && payload.session) {
            upsertHandoffSession(payload.session);
          }
        } catch {
          // Ignore malformed frame
        }
      });
    }

    return () => {
      closed = true;
      es?.close();
    };
  }, [upsertHandoffSession]);

  const handleTriggerHumanHandoff = useCallback(
    async (payload: {
      readonly triggerQuestion: string;
      readonly market: Market;
      readonly sku: string;
      readonly skuNameZh: string;
      readonly fitSummaryZh?: string;
      readonly handoffRequest?: ConciergeHandoffRequest | null;
      readonly priorHistory: readonly { readonly role: 'user' | 'assistant'; readonly text: string }[];
    }) => {
      const existing = handoffSessions.find(
        (s) => s.status !== 'RESOLVED' && s.triggerQuestion === payload.triggerQuestion.trim(),
      );
      if (existing) {
        setActiveHandoffId(existing.sessionId);
        setConciergeOpen(false);
        setHandoffOpen(true);
        return;
      }

      try {
        const resp = await fetch('/api/handoff/sessions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            source: 'WEB',
            market: payload.market,
            sku: payload.sku,
            skuNameZh: payload.skuNameZh,
            fitSummaryZh: payload.fitSummaryZh ?? showroomFitSummary.headlineZh,
            triggerQuestion: payload.triggerQuestion,
            reasonZh: payload.handoffRequest?.reasonZh,
            primarySeat: payload.handoffRequest?.primarySeat ?? 'CS',
            recommendedSeats: payload.handoffRequest?.recommendedSeats ?? ['CS', 'DESIGNER', 'LOGISTICS'],
            priorHistory: payload.priorHistory,
            notifyFeishu: true,
            webhookUrl: feishuWebhookUrl.trim() || undefined,
            webhookSecret: feishuWebhookSecret.trim() || undefined,
          }),
        });
        if (resp.ok) {
          const data = (await resp.json()) as { session?: HandoffSession; feishuPush?: { ok?: boolean } | null };
          if (data.session) {
            localCreatedHandoffIdsRef.current.add(data.session.sessionId);
            upsertHandoffSession(data.session);
            setActiveHandoffId(data.session.sessionId);
            setConciergeOpen(false);
            setHandoffOpen(true);
            toast(
              data.feishuPush?.ok
                ? `已打开多席人工对话框（${data.session.sessionId}），并同步提醒飞书群`
                : `已打开多席人工对话框（${data.session.sessionId}），支持拉入主创/物流/运营同席协助`,
            );
            return;
          }
        }
      } catch {
        // Offline safe
      }
      toast('连接人工坐席服务失败，请稍后重试');
    },
    [
      feishuWebhookSecret,
      feishuWebhookUrl,
      handoffSessions,
      showroomFitSummary.headlineZh,
      upsertHandoffSession,
    ],
  );

  const fitDotColor =
    fitReport.overallStatus === 'BLOCKED'
      ? 'bg-[#B8352B]'
      : fitReport.overallStatus === 'REVIEW' || fitReport.overallStatus === 'TIGHT'
        ? 'bg-[#9A5B13]'
        : fitReport.overallStatus === 'PASS'
          ? 'bg-[#23533A]'
          : 'bg-[#8E8A80]';

  const legsVerified = useMemo(() => {
    const legFact = currentMaster.materials.find((m) => m.partId === 'LEGS');
    return legFact?.construction === 'SOLID_WOOD';
  }, [currentMaster]);

  const updateMarketListing = (
    sku: string,
    market: Market,
    updater: (prev: MarketListing) => MarketListing,
  ) => {
    setListings((prev) =>
      prev.map((item) => (item.sku === sku && item.market === market ? updater(item) : item)),
    );
  };

  const stampIfZeroBlocks = (
    master: FurnitureMaster,
    srv: RegionalService,
    candidate: MarketListing,
  ): MarketListing => {
    const stampedCandidate: MarketListing = {
      ...candidate,
      reviewState: 'APPROVED',
      approvalStamp: {
        masterRevision: master.revision,
        serviceRevision: srv.revision,
        listingRevision: candidate.revision,
        specAssetId: candidate.specImage.assetId,
        specAssetRevision: candidate.specImage.revision,
      },
    };
    const probe = evaluateMarketListing(master, srv, stampedCandidate, glossary);
    const hasBlock = probe.issues.some((i) => i.severity === 'BLOCK');
    return hasBlock ? candidate : stampedCandidate;
  };

  const handleToggleLegsVerified = (checked: boolean) => {
    const updatedMaster = verifyDesignerSolidWoodLegs(currentMaster, checked);
    setMasters((prev) => prev.map((m) => (m.sku === activeSku ? updatedMaster : m)));
    setListings((prev) =>
      prev.map((item) => {
        if (item.sku !== activeSku) return item;
        const srv = currentServicesMap[item.market];
        return stampIfZeroBlocks(updatedMaster, srv, item);
      }),
    );
    toast(
      checked
        ? '商品主创已补录「桌腿实木」证据：部位级描述已放行（整桌全实木仍拦截）'
        : '已撤销桌腿实木证据：恢复为待核准',
    );
  };

  const handleTriggerRedTeam = (attackId: RedTeamAttackId, targetMarket: Market) => {
    setActiveMarket(targetMarket);
    if (viewMode === 'FIT_CHECK') {
      setViewMode('MATRIX_4');
    }
    updateMarketListing(activeSku, targetMarket, (prev) => applyRedTeamAttack(prev, attackId));
    toast(`已向${MARKET_NAME_ZH[targetMarket]}站点注入测试案例，其余三个市场不受影响`);
  };

  const handleUpdateRegionalService = (
    targetMarket: Market,
    patch: Partial<RegionalService>,
  ) => {
    const currentSrv = currentServicesMap[targetMarket];
    const nextSrv: RegionalService = {
      ...currentSrv,
      ...patch,
      revision: currentSrv.revision + 1,
    };
    setServices((prev) =>
      prev.map((s) => (s.sku === activeSku && s.market === targetMarket ? nextSrv : s)),
    );
    updateMarketListing(activeSku, targetMarket, (prev) => {
      const syncedCopy = draftControlledCopyLocal(
        currentMaster,
        nextSrv,
        targetMarket,
        'controlled',
        glossary,
      );
      const nextListing: MarketListing = {
        ...prev,
        revision: prev.revision + 1,
        purchaseHint: syncedCopy.purchaseHint,
      };
      return stampIfZeroBlocks(currentMaster, nextSrv, nextListing);
    });
    toast(`已独立更新${MARKET_NAME_ZH[targetMarket]}配送规则，其余三个市场不受影响`);
  };

  const handleSelectSingaporeStage = (stage: SingaporeServiceStage) => {
    handleUpdateRegionalService('SG', buildSingaporeServiceStagePatch(stage));
  };

  const handleToggleTamperedSpecImage = async () => {
    const curr = currentListingsMap[activeMarket];
    const srv = currentServicesMap[activeMarket];
    const isCurrentlyTampered = curr.specImage.observedCartonCount !== currentMaster.cartons.length;
    const variant = isCurrentlyTampered ? 'clean-2-cartons' : 'tampered-3-cartons';

    try {
      const resp = await fetch('/api/ai/inspect-spec', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          master: currentMaster,
          service: srv,
          listing: curr,
          variant,
        }),
      });
      if (resp.ok) {
        const data = await resp.json();
        updateMarketListing(activeSku, activeMarket, (prev) => {
          const next = {
            ...prev,
            revision: prev.revision + 1,
            specImage: data.specImage,
          };
          return variant === 'clean-2-cartons'
            ? stampIfZeroBlocks(currentMaster, srv, next)
            : next;
        });
        toast(
          variant === 'tampered-3-cartons'
            ? `规格图误写为 3 箱（主档 ${currentMaster.cartons.length} 箱），已自动拦截`
            : `已恢复${MARKET_NAME_ZH[activeMarket]}合规 2 箱规格图`,
        );
        return;
      }
    } catch {
      // Offline fallback
    }

    if (isCurrentlyTampered) {
      const cleanSpec = cleanListing(
        currentMaster,
        srv,
        curr.revision + 1,
        curr.specImage.revision + 1,
      ).specImage;
      updateMarketListing(activeSku, activeMarket, (prev) =>
        stampIfZeroBlocks(currentMaster, srv, {
          ...prev,
          revision: prev.revision + 1,
          specImage: cleanSpec,
        }),
      );
      toast(`已恢复${MARKET_NAME_ZH[activeMarket]}合规 2 箱规格图`);
    } else {
      updateMarketListing(activeSku, activeMarket, (prev) =>
        applyRedTeamAttack(prev, 'SG_SPEC_IMAGE_3_CARTONS'),
      );
      toast(`规格图异常（3 箱 ≠ 主档 ${currentMaster.cartons.length} 箱），已转入待复审`);
    }
  };

  const runAiDraft = async (mode: 'controlled' | 'naive-raw', targetMarket: Market) => {
    setAiBusy(true);
    setActiveMarket(targetMarket);
    if (viewMode === 'FIT_CHECK') {
      setViewMode('SHOWROOM');
    }
    const srv = currentServicesMap[targetMarket];
    try {
      const resp = await fetch('/api/ai/draft-copy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          master: currentMaster,
          service: srv,
          market: targetMarket,
          mode,
        }),
      });
      if (resp.ok) {
        const data = await resp.json();
        updateMarketListing(activeSku, targetMarket, (prev) => {
          const nextCandidate: MarketListing = {
            ...prev,
            revision: prev.revision + 1,
            ...data.draft,
          };
          return mode === 'controlled'
            ? stampIfZeroBlocks(currentMaster, srv, nextCandidate)
            : nextCandidate;
        });
        toast(
          mode === 'controlled'
            ? `已按主档受控词库更新${MARKET_NAME_ZH[targetMarket]}文案`
            : `裸模型直译输出的违规实木与包邮词已被即时拦截`,
        );
        return;
      }
    } catch {
      // Offline deterministic fallback
    } finally {
      setAiBusy(false);
    }

    const draft = draftControlledCopyLocal(currentMaster, srv, targetMarket, mode, glossary);
    updateMarketListing(activeSku, targetMarket, (prev) => {
      const nextCandidate: MarketListing = {
        ...prev,
        revision: prev.revision + 1,
        ...draft,
      };
      return mode === 'controlled'
        ? stampIfZeroBlocks(currentMaster, srv, nextCandidate)
        : nextCandidate;
    });
    toast(
      mode === 'controlled'
        ? `已按主档受控词库更新${MARKET_NAME_ZH[targetMarket]}文案`
        : `裸模型直译样本已被即时拦截`,
    );
  };

  const handleRestoreMarket = (mkt: Market) => {
    updateMarketListing(activeSku, mkt, (prev) => {
      const initPage = initial.listings.find(
        (l) => l.sku === currentMaster.sku && l.market === mkt,
      );
      if (initPage && currentMaster.revision === 1 && currentServicesMap[mkt].revision === 1) {
        return initPage;
      }
      return restoreListingFromMaster(currentMaster, currentServicesMap[mkt], prev);
    });
    toast(`已将${MARKET_NAME_ZH[mkt]}站点恢复为主档核准值`);
  };

  // Fixed state bug: only restore activeSku services & listings (never wipe other SKUs!)
  const handleRestoreAllClean = () => {
    setServices((prev) =>
      prev.map((s) => {
        if (s.sku !== activeSku) return s;
        return initial.services.find((initS) => initS.sku === activeSku && initS.market === s.market) ?? s;
      }),
    );
    setListings((prev) =>
      prev.map((item) => {
        if (item.sku !== activeSku) return item;
        const initPage = initial.listings.find(
          (l) => l.sku === activeSku && l.market === item.market,
        );
        if (initPage && currentMaster.revision === 1) return initPage;
        const baseSrv =
          initial.services.find((s) => s.sku === activeSku && s.market === item.market) ??
          currentServicesMap[item.market];
        return restoreListingFromMaster(currentMaster, baseSrv, item);
      }),
    );
    toast(`已将当前款号（${activeSku}）四地站点与配送规则恢复为核准基线`);
  };

  const handleImportCatalogText = (
    rawText: string,
    fileName?: string,
    opts?: { readonly replaceCatalog?: boolean; readonly seriesCode?: string },
  ):
    | { readonly ok: true; readonly summary: CatalogImportSummary }
    | { readonly ok: false; readonly error: string } => {
    try {
      const imported = importClientCatalog(rawText, fileName);
      const targetSeries = opts?.seriesCode;
      const filteredMasters = targetSeries
        ? imported.masters.filter((m) => m.seriesCode === targetSeries)
        : imported.masters;
      const allowedSkus = new Set(filteredMasters.map((m) => m.sku));
      const filteredServices = targetSeries
        ? imported.services.filter((s) => allowedSkus.has(s.sku))
        : imported.services;
      const filteredListings = targetSeries
        ? imported.listings.filter((l) => allowedSkus.has(l.sku))
        : imported.listings;

      const summary: CatalogImportSummary = targetSeries
        ? (() => {
            const findings = imported.summary.criticalFindings.filter((item) =>
              allowedSkus.has(item.sku),
            );
            return {
              ...imported.summary,
              sourceLabelZh: `${imported.summary.sourceLabelZh}（已筛 ${targetSeries} 系列）`,
              importedCount: filteredMasters.length,
              skippedCount: 0,
              skippedReasons: [],
              seriesCounts: { [targetSeries]: filteredMasters.length },
              blockFlagCount: findings.filter((f) => f.flag.severity === 'BLOCK').length,
              warnFlagCount: findings.filter((f) => f.flag.severity === 'WARN').length,
              ambiguousSpeciesCount: filteredMasters.filter((m) =>
                m.catalogAuditFlags?.some((f) => f.code === 'MAT-02'),
              ).length,
              missingPackagingCount: filteredMasters.filter(
                (m) => m.packagingStatus !== 'VERIFIED',
              ).length,
              naturalDisclosureCount: filteredMasters.filter((m) => m.naturalDisclosureRequired)
                .length,
              criticalFindings: findings,
            };
          })()
        : imported.summary;

      if (opts?.replaceCatalog) {
        setMasters(filteredMasters);
        setServices(filteredServices);
        setListings(filteredListings);
      } else {
        setMasters((prev) => [
          ...prev.filter((m) => !allowedSkus.has(m.sku)),
          ...filteredMasters,
        ]);
        setServices((prev) => [
          ...prev.filter((s) => !allowedSkus.has(s.sku)),
          ...filteredServices,
        ]);
        setListings((prev) => [
          ...prev.filter((l) => !allowedSkus.has(l.sku)),
          ...filteredListings,
        ]);
      }

      setImportSummary(summary);
      const firstSku = filteredMasters[0]?.sku;
      if (firstSku) setActiveSku(firstSku);
      toast(
        `已导入 ${summary.importedCount} 款客户产品主档${
          summary.blockFlagCount > 0 ? `，自动检出 ${summary.blockFlagCount} 项原册高风险待核项` : ''
        }`,
      );
      return { ok: true, summary };
    } catch (err) {
      const message =
        err instanceof Error ? err.message : '导入文件格式有误，请检查 JSON / CSV 字段结构。';
      toast(message);
      return { ok: false, error: message };
    }
  };

  const handleResetToOfficialTestSku = () => {
    setMasters(initial.masters);
    setServices(initial.services);
    setListings(initial.listings);
    setActiveSku('MY-DT-140');
    setImportSummary(null);
    toast('已恢复默认大赛 B19 测试数据（MY-DT-140）');
  };

  const handleSelectVariant = (variantId: string) => {
    const variant = currentMaster.variants?.find((v) => v.id === variantId);
    if (!variant || variant.id === currentMaster.activeVariantId) return;
    const updatedMaster = applyMasterVariant(currentMaster, variantId);
    const updatedServicesMap = { ...currentServicesMap };
    if (variant.priceDisplayCn) {
      updatedServicesMap.CN = {
        ...currentServicesMap.CN,
        priceDisplay: variant.priceDisplayCn,
        revision: currentServicesMap.CN.revision + 1,
      };
    }

    setMasters((prev) => prev.map((m) => (m.sku === currentMaster.sku ? updatedMaster : m)));
    if (variant.priceDisplayCn) {
      setServices((prev) =>
        prev.map((s) =>
          s.sku === currentMaster.sku && s.market === 'CN' ? updatedServicesMap.CN : s,
        ),
      );
    }
    setListings((prev) =>
      prev.map((item) => {
        if (item.sku !== currentMaster.sku) return item;
        const oldSrv = currentServicesMap[item.market];
        const newSrv = updatedServicesMap[item.market];
        const prevDefault = cleanListing(currentMaster, oldSrv, item.revision, item.specImage.revision);
        const prevSafe = cleanListing(currentMaster, oldSrv, item.revision, item.specImage.revision, { useSafeTitle: true });
        const userEditedTitle = item.title !== prevDefault.title && item.title !== prevSafe.title;
        const userEditedHint = item.purchaseHint !== prevDefault.purchaseHint;
        const regenerated = cleanListing(
          updatedMaster,
          newSrv,
          item.revision + 1,
          item.specImage.revision + 1,
          { useSafeTitle: item.title === prevSafe.title },
        );
        return {
          ...regenerated,
          title: userEditedTitle ? item.title : regenerated.title,
          purchaseHint: userEditedHint ? item.purchaseHint : regenerated.purchaseHint,
        };
      }),
    );
    toast(`已切换规格：${variant.labelZh}`);
  };

  const handleJumpToSku = (sku: string, market?: Market, mode?: WorkspaceTabMode) => {
    if (masters.some((m) => m.sku === sku)) {
      setActiveSku(sku);
    }
    if (market) setActiveMarket(market);
    if (mode) setViewMode(mode);
    setOpsOpen(false);
  };

  const openCatalogImportDrawer = () => {
    setOpsTab('AUDIT');
    setOpsOpen(true);
  };

  const handleAddGlossaryEntry = (entry: GlossaryEntry) => {
    setGlossary((prev) => [entry, ...prev.filter((g) => g.termId !== entry.termId)]);
    toast(`已向四语受控词库新增「${entry.zh}」（${entry.en}）`);
  };

  const handleLogBuyerQuestion = (
    category: 'FIT' | 'MATERIAL' | 'DELIVERY',
    questionZh: string,
    forceTicket = false,
  ) => {
    const trimmed = questionZh.trim();
    const service = currentServicesMap[activeMarket];
    const trial = trialCustomerServiceReply(currentMaster, service, trimmed, faqStats, glossary);
    const isCareQuestion = /保养|热锅|烫|擦|水迹|留印|清洁/i.test(trimmed);
    const isExtraFeeQuestion =
      category === 'DELIVERY' &&
      /另收|多少钱|收费|报价|搬楼费|安装费/i.test(trimmed) &&
      service.installation !== 'INCLUDED';

    const replyZh = isCareQuestion
      ? `主档保养说明：${currentMaster.careNotesZh}`
      : isExtraFeeQuestion
        ? `${service.coverageSummaryZh}。具体上楼与安装费用需结合楼层及邮编由物流负责人核价。`
        : trial.replyZh;

    const needsTicket = isCareQuestion
      ? forceTicket
      : Boolean(trial.ticket) || isExtraFeeQuestion || forceTicket;

    const resolvedOwner = isCareQuestion
      ? 'DESIGNER'
      : isExtraFeeQuestion
        ? 'LOGISTICS'
        : trial.ticket?.toRole ?? (category === 'MATERIAL' ? 'DESIGNER' : 'LOGISTICS');
    const nowTime = new Date().toTimeString().slice(0, 5);
    const createdTicket: WorkflowTicket | null = needsTicket
      ? {
          ...(trial.ticket ?? {
            sku: currentMaster.sku,
            market: activeMarket,
            fromRole: 'CS' as const,
            toRole: resolvedOwner,
            ruleTag:
              category === 'MATERIAL'
                ? 'MAT-02'
                : category === 'FIT'
                  ? 'FIT-01'
                  : 'SHIP-04',
            summaryZh: trimmed,
            status: 'OPEN' as const,
          }),
          ticketId: `TK-${tickets.length + 201}`,
          toRole: resolvedOwner,
          createdAt: nowTime,
        }
      : null;

    if (createdTicket) {
      setTickets((prev) => [createdTicket, ...prev]);
    }

    if (!forceTicket) {
      setFaqStats((prev) => ({
        ...prev,
        fitInquiries: prev.fitInquiries + (category === 'FIT' ? 1 : 0),
        materialInquiries: prev.materialInquiries + (category === 'MATERIAL' ? 1 : 0),
        deliveryInquiries: prev.deliveryInquiries + (category === 'DELIVERY' ? 1 : 0),
        unresolvedLog: [
          {
            id: `FAQ-${prev.unresolvedLog.length + 101}`,
            market: activeMarket,
            category,
            questionZh: trimmed,
            owner: resolvedOwner,
          },
          ...prev.unresolvedLog,
        ],
      }));
    }

    toast(
      createdTicket
        ? `已生成工单并转交${resolvedOwner === 'DESIGNER' ? '商品主创' : '物流负责人'}核实`
        : '已按主档与当前站点条款答复，并记入售前追问统计',
    );

    return {
      replyZh,
      unresolved: Boolean(createdTicket),
      owner: resolvedOwner,
      ticket: createdTicket,
    };
  };

  // STRICT TOP-LEVEL TAB ORDER: 商品展厅 | 四地对账 | 入户测算 (入户测算 LAST!)
  const primaryTabs: readonly {
    readonly id: WorkspaceTabMode;
    readonly label: string;
    readonly icon: React.ReactNode;
    readonly dotColor?: string;
  }[] = [
    {
      id: 'SHOWROOM',
      label: '商品展厅',
      icon: <Store className="h-3.5 w-3.5" aria-hidden="true" />,
    },
    {
      id: 'MATRIX_4',
      label: '四地对账',
      icon: <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />,
      dotColor: anyMarketBlocked ? 'bg-[#B8352B]' : undefined,
    },
    {
      id: 'FIT_CHECK',
      label: '入户测算',
      icon: <Compass className="h-3.5 w-3.5" aria-hidden="true" />,
      dotColor: fitDotColor,
    },
  ];

  return (
    <div className="flex min-h-screen flex-col bg-[#F3F0E8] text-[#1F211C]">
      {/* Pure-Chinese MUYE Header (Zero native <select>, Zero permanent bottom bar!) */}
      <header className="sticky top-0 z-30 border-b border-[#D6D0C3] bg-[#F3F0E8]/95 backdrop-blur-md">
        <div className="mx-auto flex h-[54px] max-w-[1400px] items-center justify-between gap-3 px-4 lg:px-6">
          {/* Left: MUYE Masthead */}
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setViewMode('SHOWROOM')}
              className="flex shrink-0 cursor-pointer items-baseline gap-1.5 rounded-[var(--radius-sm)] text-left"
              aria-label="回到沐野商品展厅"
            >
              <span className="font-serif-muye text-[20px] leading-none font-semibold tracking-[0.06em] text-[#1F211C]">
                沐野
              </span>
              <span className="text-[10.5px] font-normal tracking-[0.22em] text-[#5C5E55]">
                MUYE
              </span>
            </button>
            <span className="hidden h-3.5 w-px bg-[#BFB8A9] sm:inline-block" aria-hidden="true" />
            <span className="hidden text-[12.5px] tracking-[0.04em] text-[#7C5D43] sm:inline">
              木作明规
            </span>
          </div>

          {/* Desktop Center: Strictly Ordered 3-Tab Navigation */}
          <div
            role="tablist"
            aria-label="主功能导航"
            className="hidden h-full items-center gap-2 lg:flex"
          >
            {primaryTabs.map((t) => {
              const selected = viewMode === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  id={`tab-desktop-${t.id}`}
                  aria-selected={selected}
                  onClick={() => setViewMode(t.id)}
                  className={`relative flex h-full cursor-pointer items-center gap-1.5 px-4 text-[13.5px] tracking-[0.03em] transition-colors ${
                    selected
                      ? 'font-semibold text-[#1F2A22] after:absolute after:inset-x-3 after:bottom-0 after:h-[2.5px] after:rounded-full after:bg-[#1F2A22]'
                      : 'font-normal text-[#5C5E55] hover:text-[#1F211C]'
                  }`}
                >
                  {t.icon}
                  <span>{t.label}</span>
                  {t.dotColor && (
                    <span
                      aria-hidden="true"
                      className={`inline-block size-1.5 rounded-full ${t.dotColor}`}
                    />
                  )}
                </button>
              );
            })}
          </div>

          {/* Right: Live Human Seats (when active) + Quiet Concierge + Ops & QA Drawer Triggers */}
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {handoffSessions.length > 0 && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  if (!activeHandoffId && handoffSessions[0]) {
                    setActiveHandoffId(handoffSessions[0].sessionId);
                  }
                  setHandoffOpen(true);
                }}
                className="gap-1.5 border-[#23533A]/40 bg-[#EDF4EF] text-[#1F2A22] hover:bg-[#E1EEE5]"
                aria-label="打开多席人工协助对话框"
              >
                <Headphones className="h-3.5 w-3.5 text-[#23533A]" aria-hidden="true" />
                <span className="hidden sm:inline">人工坐席</span>
                <span className="sm:hidden">人工</span>
                {activeHandoffCount > 0 && (
                  <span className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#23533A] px-1 font-mono-num text-[10.5px] font-semibold text-[#FAF8F4]">
                    {activeHandoffCount}
                  </span>
                )}
              </Button>
            )}
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setConciergeOpen(true)}
              className="gap-1.5"
              aria-label="打开明规导购客服"
            >
              <MessageSquare className="h-3.5 w-3.5 text-[#23533A]" aria-hidden="true" />
              <span className="hidden sm:inline">导购客服</span>
              <span className="sm:hidden">导购</span>
            </Button>
            <Button
              variant={anyMarketBlocked ? 'danger' : 'secondary'}
              size="sm"
              onClick={() => {
                setOpsTab('DEMO');
                setOpsOpen(true);
              }}
              className="gap-1.5"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">运营工具</span>
              <span className="sm:hidden">工具</span>
              {anyMarketBlocked && (
                <span className="inline-block size-1.5 rounded-full bg-[#B8352B]" aria-hidden="true" />
              )}
            </Button>
          </div>
        </div>

        {/* Mobile Second Row (<1024px): Dedicated 3-Tab Thumb Bar */}
        <div
          role="tablist"
          aria-label="移动端主功能导航"
          className="grid h-[44px] grid-cols-3 border-t border-[#D6D0C3] bg-[#FFFDF7]/92 lg:hidden"
        >
          {primaryTabs.map((t) => {
            const selected = viewMode === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                id={`tab-mobile-${t.id}`}
                aria-selected={selected}
                onClick={() => setViewMode(t.id)}
                className={`relative flex h-full cursor-pointer items-center justify-center gap-1.5 text-[13.5px] tracking-[0.03em] transition-colors ${
                  selected
                    ? 'font-semibold text-[#1F2A22] after:absolute after:inset-x-5 after:bottom-0 after:h-[2.5px] after:rounded-full after:bg-[#1F2A22]'
                    : 'font-normal text-[#5C5E55]'
                }`}
              >
                {t.icon}
                <span>{t.label}</span>
                {t.dotColor && (
                  <span
                    aria-hidden="true"
                    className={`inline-block size-1.5 rounded-full ${t.dotColor}`}
                  />
                )}
              </button>
            );
          })}
        </div>
      </header>

      {/* Main Views (No permanent left sidebar, no permanent bottom footer!) */}
      <div className="flex flex-1 flex-col">
        {viewMode === 'SHOWROOM' && (
          <ShowroomView
            masters={masters}
            master={currentMaster}
            glossary={glossary}
            market={activeMarket}
            service={currentServicesMap[activeMarket]}
            listing={currentListingsMap[activeMarket]}
            evaluation={activeEval}
            evaluations={evaluations}
            fitSummary={showroomFitSummary}
            onSelectSku={(sku) => setActiveSku(sku)}
            onSelectVariant={handleSelectVariant}
            onSelectMarket={setActiveMarket}
            onOpenFitCheck={() => setViewMode('FIT_CHECK')}
            onOpenCatalogImport={openCatalogImportDrawer}
            onOpenOpsDelivery={() => {
              setOpsTab('DELIVERY');
              setOpsOpen(true);
            }}
            onOpenOpsFlow={() => {
              setOpsTab('FLOW');
              setOpsOpen(true);
            }}
            onOpenConcierge={(presetPrompt) => {
              if (presetPrompt) setConciergePrompt(presetPrompt);
              setConciergeOpen(true);
            }}
            onUpdateListingPatch={(patch) =>
              updateMarketListing(activeSku, activeMarket, (prev) => ({
                ...prev,
                revision: prev.revision + 1,
                ...patch,
              }))
            }
            onRestoreMarket={() => handleRestoreMarket(activeMarket)}
            onApproveCleanEdit={() =>
              updateMarketListing(activeSku, activeMarket, (prev) =>
                stampIfZeroBlocks(currentMaster, currentServicesMap[activeMarket], prev),
              )
            }
            onSelectSingaporeStage={handleSelectSingaporeStage}
            onLogBuyerQuestion={handleLogBuyerQuestion}
          />
        )}

        {viewMode === 'MATRIX_4' && (
          <FourMarketMatrix
            masters={masters}
            master={currentMaster}
            glossary={glossary}
            services={currentServicesMap}
            listings={currentListingsMap}
            evaluations={evaluations}
            baselineDigests={baselineDigests}
            onChangeSku={(sku) => setActiveSku(sku)}
            onOpenCatalogImport={openCatalogImportDrawer}
            onSelectSingleMarket={(mkt) => {
              setActiveMarket(mkt);
              setViewMode('SHOWROOM');
            }}
            onSelectSingaporeStage={handleSelectSingaporeStage}
            onRestoreMarket={handleRestoreMarket}
            onRestoreAllClean={handleRestoreAllClean}
          />
        )}

        {viewMode === 'FIT_CHECK' && (
          <FitCheckWidget
            masters={masters}
            master={currentMaster}
            market={activeMarket}
            activeEval={activeEval}
            activeScene={activeFitScene}
            onChangeActiveScene={setActiveFitScene}
            measurements={measurements}
            carryMode={effectiveCarryMode}
            report={fitReport}
            onSelectSku={(sku) => setActiveSku(sku)}
            onChangeMeasurements={setMeasurements}
            onApplyTemplate={(templateId, mode) => {
              setMeasurements((prev) => applyTemplateToMeasurements(prev, templateId, mode));
              toast(
                mode === 'FILL_EMPTY'
                  ? '已保留你填写的实测尺寸，并补齐空白参考值'
                  : '已填入参考户型尺寸，你可以继续按实测逐项修改',
              );
            }}
            onChangeCarryMode={setCarryMode}
            onOpenPhotoCalibrator={(scene) => {
              setCalibratorScene(scene);
              setCalibratorOpen(true);
            }}
            onOpenCatalogImport={openCatalogImportDrawer}
            onOpenDeliveryZoneSheet={() => {
              setOpsTab('DELIVERY');
              setOpsOpen(true);
            }}
            onCreateReviewTicket={(summaryZh) => {
              const newTicket: WorkflowTicket = {
                ticketId: `TK-${tickets.length + 201}`,
                sku: activeSku,
                market: activeMarket,
                createdAt: new Date().toISOString().slice(11, 16),
                fromRole: 'CS',
                toRole: 'LOGISTICS',
                ruleTag: 'FIT-PRECHECK',
                summaryZh,
                status: 'OPEN',
              };
              setTickets((prev) => [newTicket, ...prev]);
              toast('已生成现场入户复核清单并同步给物流负责人');
            }}
          />
        )}
      </div>

      {/* On-Demand Right-Side Operations & QA Tools Sheet */}
      <OpsToolsSheet
        open={opsOpen}
        onOpenChange={setOpsOpen}
        activeTab={opsTab}
        onTabChange={setOpsTab}
        activeSku={activeSku}
        activeMarket={activeMarket}
        masters={masters}
        services={services}
        listings={listings}
        glossary={glossary}
        currentEvaluations={evaluations}
        baselineDigests={baselineDigests}
        legsVerified={legsVerified}
        tickets={tickets}
        faqStats={faqStats}
        aiBusy={aiBusy}
        onTriggerAttack={handleTriggerRedTeam}
        onRunNaiveAiTrap={() => runAiDraft('naive-raw', 'SG')}
        onDraftControlled={() => runAiDraft('controlled', activeMarket)}
        onToggleLegsVerified={handleToggleLegsVerified}
        onToggleTamperedSpecImage={handleToggleTamperedSpecImage}
        onRestoreAllClean={handleRestoreAllClean}
        onUpdateRegionalService={handleUpdateRegionalService}
        onAppendTicketsAndFaq={(newTickets, nextStats) => {
          if (newTickets.length > 0) setTickets((prev) => [...newTickets, ...prev]);
          if (nextStats) setFaqStats(nextStats);
        }}
        onResolveTicket={(ticketId) => {
          setTickets((prev) =>
            prev.map((t) => (t.ticketId === ticketId ? { ...t, status: 'RESOLVED' } : t)),
          );
          toast(`工单 ${ticketId} 已标记办结`);
        }}
        importSummary={importSummary}
        onImportCatalogText={handleImportCatalogText}
        onResetToOfficialTestSku={handleResetToOfficialTestSku}
        onJumpToSku={handleJumpToSku}
        onAddGlossaryEntry={handleAddGlossaryEntry}
        feishuWebhookUrl={feishuWebhookUrl}
        feishuWebhookSecret={feishuWebhookSecret}
        onChangeFeishuWebhookUrl={setFeishuWebhookUrl}
        onChangeFeishuWebhookSecret={setFeishuWebhookSecret}
      />

      {/* Global Controlled Concierge & Feishu Bot Drawer */}
      <ConciergeDrawer
        open={conciergeOpen}
        onOpenChange={setConciergeOpen}
        initialPrompt={conciergePrompt}
        onClearInitialPrompt={() => setConciergePrompt(null)}
        market={activeMarket}
        onSelectMarket={setActiveMarket}
        activeMaster={currentMaster}
        activeService={currentServicesMap[activeMarket]}
        servicesMap={currentServicesMap}
        masters={masters}
        glossary={glossary}
        measurements={measurements}
        feishuWebhookUrl={feishuWebhookUrl}
        feishuWebhookSecret={feishuWebhookSecret}
        onChangeFeishuWebhookUrl={setFeishuWebhookUrl}
        onChangeFeishuWebhookSecret={setFeishuWebhookSecret}
        onLoadCatalogProduct={(sku, rawJsonPayload, goToFit) => {
          if (rawJsonPayload) {
            const res = handleImportCatalogText(rawJsonPayload, `${sku}.json`, {
              replaceCatalog: false,
            });
            if (!res.ok) return;
          } else {
            setActiveSku(sku);
          }
          setViewMode(goToFit ? 'FIT_CHECK' : 'SHOWROOM');
        }}
        onCreateTicket={(ticket) => {
          setTickets((prev) => [ticket, ...prev]);
        }}
        onTriggerHumanHandoff={(payload) => {
          void handleTriggerHumanHandoff(payload);
        }}
        onOpenOpsFeishu={() => {
          setOpsTab('FEISHU');
          setOpsOpen(true);
        }}
        onOpenOpsFlow={() => {
          setOpsTab('FLOW');
          setOpsOpen(true);
        }}
      />

      {/* Multi-Seat Live Human Handoff Dialog */}
      <HumanHandoffModal
        open={handoffOpen}
        onOpenChange={setHandoffOpen}
        sessions={handoffSessions}
        activeSessionId={activeHandoffId}
        onSelectSessionId={setActiveHandoffId}
        streamConnected={handoffStreamConnected}
        feishuWebhookUrl={feishuWebhookUrl}
        feishuWebhookSecret={feishuWebhookSecret}
        onUpsertSession={upsertHandoffSession}
      />

      {/* Photo Calibration Modal: Auto-detects reference + writes back ONLY the measured scene fields! */}
      <PhotoCalibratorModal
        open={calibratorOpen}
        onOpenChange={setCalibratorOpen}
        initialSceneId={calibratorScene}
        measurements={measurements}
        onApplyMeasurement={(payload) => {
          const primaryField = {
            valueCm: payload.primaryCm,
            source: 'photo' as const,
            uncertaintyCm: payload.uncertaintyCm,
          };
          const secondaryField =
            payload.secondaryCm !== null
              ? {
                  valueCm: payload.secondaryCm,
                  source: 'photo' as const,
                  uncertaintyCm: payload.secondaryUncertaintyCm ?? payload.uncertaintyCm,
                }
              : null;

          const switchedToStair =
            payload.targetScene === 'STAIR' && measurements.accessMode !== 'STAIR';
          setMeasurements((prev) => {
            switch (payload.targetScene) {
              case 'DOORWAY':
                return {
                  ...prev,
                  doorway: {
                    ...prev.doorway,
                    widthCm: primaryField,
                    ...(secondaryField ? { hallAfterCm: secondaryField } : {}),
                    ...(payload.verticalHeightCm !== null
                      ? {
                          heightCm: {
                            valueCm: payload.verticalHeightCm,
                            source: 'photo' as const,
                            uncertaintyCm: payload.uncertaintyCm,
                          },
                        }
                      : {}),
                  },
                };
              case 'ELEVATOR':
                return {
                  ...prev,
                  elevator: {
                    ...prev.elevator,
                    ...(payload.targetField === 'cabinDepthCm'
                      ? { cabinDepthCm: primaryField }
                      : payload.targetField === 'cabinWidthCm'
                        ? { cabinWidthCm: primaryField }
                        : {
                            doorWidthCm: primaryField,
                            ...(secondaryField ? { cabinDepthCm: secondaryField } : {}),
                            ...(payload.verticalHeightCm !== null
                              ? {
                                  doorHeightCm: {
                                    valueCm: payload.verticalHeightCm,
                                    source: 'photo' as const,
                                    uncertaintyCm: payload.uncertaintyCm,
                                  },
                                }
                              : {}),
                          }),
                  },
                };
              case 'T_JUNCTION':
                return {
                  ...prev,
                  tJunction: {
                    ...prev.tJunction,
                    ...(payload.targetField === 'branchWidthCm'
                      ? { branchWidthCm: primaryField }
                      : {
                          mainWidthCm: primaryField,
                          ...(secondaryField ? { branchWidthCm: secondaryField } : {}),
                        }),
                  },
                };
              case 'STAIR':
                return {
                  ...prev,
                  accessMode: 'STAIR',
                  stair: {
                    ...prev.stair,
                    ...(payload.targetField === 'upperWidthCm'
                      ? { upperWidthCm: primaryField }
                      : payload.targetField === 'landingWidthCm'
                        ? { landingWidthCm: primaryField }
                        : payload.targetField === 'landingDepthCm'
                          ? { landingDepthCm: primaryField }
                          : {
                              lowerWidthCm: primaryField,
                              ...(secondaryField ? { landingWidthCm: secondaryField } : {}),
                            }),
                  },
                };
              case 'L_CORRIDOR':
              default:
                return {
                  ...prev,
                  lCorridor: {
                    ...prev.lCorridor,
                    ...(payload.targetField === 'width2Cm'
                      ? { width2Cm: primaryField }
                      : {
                          width1Cm: primaryField,
                          ...(secondaryField ? { width2Cm: secondaryField } : {}),
                        }),
                  },
                };
            }
          });
          setActiveFitScene(payload.targetScene);
          setViewMode('FIT_CHECK');
          const stairNote = switchedToStair ? '，已自动切换为步梯路线' : '';
          toast(
            payload.isCoarseNoRef
              ? `已将无参照参考值填入「${payload.targetFieldLabelZh}」（误差 ±${payload.uncertaintyCm.toFixed(1)} cm，仅供参考${stairNote}）`
              : `已将实测值填入「${payload.targetFieldLabelZh}」（${payload.zoomFactor.toFixed(1)}× · 误差 ±${payload.uncertaintyCm.toFixed(1)} cm${stairNote}）`,
          );
        }}
      />
    </div>
  );
};
