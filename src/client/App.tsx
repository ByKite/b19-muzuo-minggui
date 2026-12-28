import React, { useEffect, useMemo, useState } from 'react';
import { Compass, LayoutGrid, Store } from 'lucide-react';
import { toast } from 'sonner';
import {
  applyRedTeamAttack,
  BUILDING_PRESETS,
  cleanListing,
  createInitialCatalog,
  draftControlledCopyLocal,
  evaluateAllMarkets,
  evaluateMarketListing,
  evaluateRouteFit,
  MARKETS,
  restoreListingFromMaster,
  verifyDesignerSolidWoodLegs,
} from '../shared/engine';
import type {
  BuildingPathParams,
  BuyerFaqStats,
  FurnitureMaster,
  Market,
  MarketListing,
  RedTeamAttackId,
  RegionalService,
  WorkflowTicket,
} from '../shared/types';
import { FitCheckWidget } from './components/FitCheckWidget';
import { FourMarketMatrix } from './components/FourMarketMatrix';
import { LeaderLinesOverlay } from './components/LeaderLinesOverlay';
import { PhotoCalibratorModal } from './components/PhotoCalibratorModal';
import { RedTeamMenu } from './components/RedTeamMenu';
import { ShowroomView } from './components/ShowroomView';
import { TitleBlockSidebar, type WorkspaceTabMode } from './components/TitleBlockSidebar';
import { WorkbenchDrawer } from './components/WorkbenchDrawer';

const NAV_MARKET_LABEL: Record<Market, { desktop: string; short: string }> = {
  CN: { desktop: '中国 CN', short: 'CN' },
  SG: { desktop: '新加坡 SG', short: 'SG' },
  TH: { desktop: 'ไทย TH', short: 'TH' },
  MY: { desktop: '马来 MY', short: 'MY' },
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
    summaryZh: '清迈山区与普吉离岛大件木作附加运费待物流伙伴核实回填',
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
  const [tickets, setTickets] = useState<readonly WorkflowTicket[]>(INITIAL_TICKETS);
  const [faqStats, setFaqStats] = useState<BuyerFaqStats>(INITIAL_FAQ_STATS);

  const [activeSku, setActiveSku] = useState<string>('MY-DT-140');
  const [activeMarket, setActiveMarket] = useState<Market>('SG');
  const [viewMode, setViewMode] = useState<WorkspaceTabMode>('SHOWROOM');

  const [building, setBuilding] = useState<BuildingPathParams>(BUILDING_PRESETS[0]!);
  const [carryMode, setCarryMode] = useState<'WHOLE_TABLE' | 'SPLIT_CARTONS'>('SPLIT_CARTONS');
  const [inspectAngleDeg, setInspectAngleDeg] = useState<number>(45);

  const [showLeaderLines] = useState<boolean>(true);
  const [hoveredAnchor, setHoveredAnchor] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState<boolean>(false);
  const [calibratorOpen, setCalibratorOpen] = useState<boolean>(false);
  const [calibratorScene, setCalibratorScene] = useState<'ELEVATOR_FLOOR' | 'CORRIDOR_CORNER'>(
    'ELEVATOR_FLOOR',
  );
  const [aiBusy, setAiBusy] = useState<boolean>(false);
  const [aiModeLabel, setAiModeLabel] = useState<string>('受控离线兜底');

  useEffect(() => {
    let cancelled = false;
    fetch('/api/health')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (cancelled || !data) return;
        setAiModeLabel(
          data.aiMode === 'opendev-live' ? 'OpenDev 在线' : '受控离线兜底',
        );
      })
      .catch(() => {
        if (!cancelled) setAiModeLabel('受控离线兜底');
      });
    return () => {
      cancelled = true;
    };
  }, []);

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
    const cleanArr = MARKETS.map((m) => {
      const initPage = initial.listings.find(
        (l) => l.sku === currentMaster.sku && l.market === m,
      )!;
      if (currentMaster.revision === 1) return initPage;
      return {
        ...initPage,
        approvalStamp: initPage.approvalStamp
          ? { ...initPage.approvalStamp, masterRevision: currentMaster.revision }
          : null,
      };
    });
    const cleanEvals = evaluateAllMarkets(currentMaster, initial.services, cleanArr);
    return {
      CN: cleanEvals.CN.projectionDigest,
      SG: cleanEvals.SG.projectionDigest,
      TH: cleanEvals.TH.projectionDigest,
      MY: cleanEvals.MY.projectionDigest,
    };
  }, [currentMaster, initial.services, initial.listings]);

  const evaluations = useMemo(
    () => evaluateAllMarkets(currentMaster, services, listings),
    [currentMaster, services, listings],
  );

  const activeEval = evaluations[activeMarket];
  const anyMarketBlocked = MARKETS.some((m) => !evaluations[m].publishAllowed);

  const wholeFit = useMemo(
    () =>
      evaluateRouteFit(
        currentMaster,
        building,
        'WHOLE_TABLE',
        activeEval,
        inspectAngleDeg,
      ),
    [currentMaster, building, activeEval, inspectAngleDeg],
  );
  const splitFit = useMemo(
    () =>
      evaluateRouteFit(
        currentMaster,
        building,
        'SPLIT_CARTONS',
        activeEval,
        inspectAngleDeg,
      ),
    [currentMaster, building, activeEval, inspectAngleDeg],
  );
  const routeFit = carryMode === 'WHOLE_TABLE' ? wholeFit : splitFit;

  const fitDotColor =
    routeFit.overallStatus === 'BLOCKED'
      ? 'bg-[#B8352B]'
      : routeFit.overallStatus === 'REVIEW' || routeFit.overallStatus === 'WARN_TIGHT'
        ? 'bg-[#9A5B13]'
        : 'bg-[#23533A]';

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
    const probe = evaluateMarketListing(master, srv, stampedCandidate);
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
        ? '主创已补录「桌腿实木」证据：部位级桌腿实木已放行（整桌全实木仍拦截）'
        : '已撤销桌腿实木证据：恢复为待核准',
    );
  };

  const handleTriggerRedTeam = (attackId: RedTeamAttackId, targetMarket: Market) => {
    setActiveMarket(targetMarket);
    if (viewMode === 'FIT_CHECK') {
      setViewMode('SHOWROOM');
    }
    updateMarketListing(activeSku, targetMarket, (prev) => applyRedTeamAttack(prev, attackId));
    toast(`已向 ${targetMarket} 注入红队篡改 (${attackId})，其余三国保持 Δ0`);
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
      );
      const nextListing: MarketListing = {
        ...prev,
        revision: prev.revision + 1,
        purchaseHint: syncedCopy.purchaseHint,
      };
      return stampIfZeroBlocks(currentMaster, nextSrv, nextListing);
    });
    toast(`已单独更新 ${targetMarket} 配送履约规则（v${nextSrv.revision}），其余三地保持 Δ0`);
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
            ? `规格图写 3 箱 ≠ 主档 ${currentMaster.cartons.length} 箱：已转入待重审 (${activeMarket})，主档保持锁定`
            : `已恢复 ${activeMarket} 合规 2 箱规格图（保留现有文案字段）`,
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
      toast(`已恢复 ${activeMarket} 合规 2 箱规格图（保留现有文案字段）`);
    } else {
      updateMarketListing(activeSku, activeMarket, (prev) =>
        applyRedTeamAttack(prev, 'SG_SPEC_IMAGE_3_CARTONS'),
      );
      toast(`规格图异常（3 Cartons ≠ 主档 ${currentMaster.cartons.length} 箱），已转入待重审`);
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
            ? `已按主档受控词库更新 ${targetMarket} 文案字段 (${data.source})`
            : `裸模型直译输出了违规实木/包邮词，已被本地引擎 0ms 拦截`,
        );
        return;
      }
    } catch {
      // Offline deterministic fallback
    } finally {
      setAiBusy(false);
    }

    const draft = draftControlledCopyLocal(currentMaster, srv, targetMarket, mode);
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
        ? `已按主档受控词库更新 ${targetMarket} 文案字段`
        : `裸模型直译样本已被本地防伪引擎 0ms 拦截`,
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
    toast(`已将 ${mkt} 恢复为主档核准基线`);
  };

  const handleRestoreAllClean = () => {
    setServices(initial.services);
    setListings((prev) =>
      prev.map((item) => {
        if (item.sku !== activeSku) return item;
        const initPage = initial.listings.find(
          (l) => l.sku === activeSku && l.market === item.market,
        );
        if (initPage && currentMaster.revision === 1) return initPage;
        const initSrv = initial.services.find(
          (s) => s.sku === activeSku && s.market === item.market,
        )!;
        return restoreListingFromMaster(currentMaster, initSrv, item);
      }),
    );
    toast('四地站点与服务规则已全部恢复为主档合规基线');
  };

  const handleLogBuyerQuestion = (
    category: 'FIT' | 'MATERIAL' | 'DELIVERY',
    questionZh: string,
  ) => {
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
          questionZh,
          owner:
            category === 'MATERIAL'
              ? 'DESIGNER'
              : category === 'DELIVERY'
                ? 'LOGISTICS'
                : 'OPS',
        },
        ...prev.unresolvedLog,
      ],
    }));
    toast('已记入售前追问台账，并归口至对应责任岗');
  };

  const handleTriggerCta = () => {
    const kind = routeFit.ctaAction.kind;
    if (kind === 'CONFIRM_DELIVERY_ZONE') {
      setDrawerOpen(true);
      toast(`该地区含待核实跨海/离岛分区，已打开 ${activeMarket} 履约分区核对`);
      return;
    }
    if (kind === 'ADD_SPLIT_CARTONS') {
      setCarryMode('SPLIT_CARTONS');
      toast('已切换为「拆腿两箱」配送方案，走廊拐角余量转绿');
      return;
    }
    if (kind === 'BOOK_WALKUP_ASSESSMENT') {
      const newTicket: WorkflowTicket = {
        ticketId: `TK-${tickets.length + 201}`,
        sku: activeSku,
        market: activeMarket,
        createdAt: new Date().toISOString().slice(11, 16),
        fromRole: 'CS',
        toRole: 'LOGISTICS',
        ruleTag: 'FIT-PRECHECK',
        summaryZh: `${activeSku} 入户通道预检 (${routeFit.bottleneckStage})，待物流复核净宽或搬楼条款`,
        status: 'OPEN',
      };
      setTickets((prev) => [newTicket, ...prev]);
      setDrawerOpen(true);
      toast('已生成售前物流净宽/搬楼预确认工单并展开四岗流转台');
      return;
    }
    if (kind === 'ADD_TO_CART') {
      toast(`已通过单源主档与入户几何双门禁，可安全下单 (${activeSku} · ${activeMarket})`);
    }
  };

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
      id: 'FIT_CHECK',
      label: '入户测算',
      icon: <Compass className="h-3.5 w-3.5" aria-hidden="true" />,
      dotColor: fitDotColor,
    },
    {
      id: 'MATRIX_4',
      label: '四地对账',
      icon: <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />,
      dotColor: anyMarketBlocked ? 'bg-[#B8352B]' : undefined,
    },
  ];

  return (
    <div className="flex min-h-screen flex-col bg-[#F3F0E8] text-[#1F211C]">
      {/* MUYE-Aligned Editorial Header (Warm Paper Translucent + Songti Masthead + 3 Dedicated Top-Level Tabs) */}
      <header className="sticky top-0 z-30 border-b border-[#D6D0C3] bg-[#F3F0E8]/95 backdrop-blur-md">
        <div className="flex h-[52px] items-center justify-between gap-3 px-4 lg:px-6">
          {/* Left: MUYE Masthead + Mobile Quick SKU Selector */}
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setViewMode('SHOWROOM')}
              className="flex shrink-0 items-baseline gap-1.5 text-left"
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

            <select
              aria-label="移动端切换款号"
              value={activeSku}
              onChange={(e) => setActiveSku(e.target.value)}
              className="font-mono-tech min-h-[34px] max-w-[136px] truncate border border-[#BFB8A9] bg-[#FFFDF7] px-2 text-[16px] font-medium text-[#1F211C] sm:text-[13px] lg:hidden"
            >
              {masters.map((m) => (
                <option key={m.sku} value={m.sku}>
                  {m.sku}
                </option>
              ))}
            </select>
          </div>

          {/* Desktop Center: 3 Standalone Workspace Tabs + Inline 4-Market Switcher */}
          <div className="hidden h-full items-center gap-5 lg:flex">
            <div
              role="tablist"
              aria-label="主工作区切换"
              className="flex h-full items-center gap-1"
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
                    className={`relative flex h-full items-center gap-1.5 px-3.5 text-[13.5px] tracking-[0.04em] transition-colors ${
                      selected
                        ? 'font-semibold text-[#1F2A22] after:absolute after:inset-x-2 after:bottom-0 after:border-b-[2.5px] after:border-[#1F2A22]'
                        : 'font-normal text-[#5C5E55] hover:text-[#1F211C]'
                    }`}
                  >
                    {t.icon}
                    <span>{t.label}</span>
                    {t.dotColor && (
                      <span
                        aria-hidden="true"
                        className={`inline-block h-1.5 w-1.5 rounded-full ${t.dotColor}`}
                      />
                    )}
                  </button>
                );
              })}
            </div>

            <span className="h-4 w-px bg-[#D6D0C3]" aria-hidden="true" />

            <nav
              aria-label="站点市场切换"
              className="flex items-center border border-[#D6D0C3] bg-[#E8E3D8]/70 p-0.5"
            >
              {MARKETS.map((mkt) => {
                const ev = evaluations[mkt];
                const active = activeMarket === mkt;
                return (
                  <button
                    key={mkt}
                    type="button"
                    onClick={() => {
                      setActiveMarket(mkt);
                      if (viewMode === 'MATRIX_4') {
                        setViewMode('SHOWROOM');
                      }
                    }}
                    className={`btn-press flex min-h-[28px] items-center gap-1.5 px-2.5 text-[12.5px] transition-colors ${
                      active
                        ? 'bg-[#FFFDF7] font-semibold text-[#1F211C] shadow-[0_1px_2px_rgba(31,33,28,0.06)]'
                        : 'text-[#5C5E55] hover:text-[#1F211C]'
                    }`}
                  >
                    <span>{NAV_MARKET_LABEL[mkt].desktop}</span>
                    <span
                      title={ev.publishAllowed ? `${mkt} 主档核验通过` : `${mkt} 存在冲突已阻断`}
                      className={`inline-block h-1.5 w-1.5 rounded-full ${
                        ev.publishAllowed ? 'bg-[#23533A]' : 'bg-[#B8352B]'
                      }`}
                    />
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Right: Revision Digest + MUYE Deep Forest Red-Team Pill */}
          <div className="flex shrink-0 items-center gap-2.5 text-[12px]">
            <span className="font-mono-tech hidden text-[#5C5E55] xl:inline">
              主档 v{currentMaster.revision} · {activeEval.projectionDigest.slice(0, 4)}
            </span>
            <RedTeamMenu
              aiBusy={aiBusy}
              onTriggerAttack={handleTriggerRedTeam}
              onRunNaiveAiTrap={() => runAiDraft('naive-raw', 'SG')}
              onRestoreAllClean={handleRestoreAllClean}
            />
          </div>
        </div>

        {/* Mobile Second Row (<1024px): Dedicated 3-Tab Thumb Bar (44px touch height) */}
        <div
          role="tablist"
          aria-label="移动端主功能标签"
          className="grid h-[44px] grid-cols-3 border-t border-[#D6D0C3] bg-[#FFFDF7]/90 lg:hidden"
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
                className={`relative flex h-full items-center justify-center gap-1.5 text-[13.5px] tracking-[0.03em] transition-colors ${
                  selected
                    ? 'font-semibold text-[#1F2A22] after:absolute after:inset-x-4 after:bottom-0 after:border-b-[2.5px] after:border-[#1F2A22]'
                    : 'font-normal text-[#5C5E55]'
                }`}
              >
                {t.icon}
                <span>{t.label}</span>
                {t.dotColor && (
                  <span
                    aria-hidden="true"
                    className={`inline-block h-1.5 w-1.5 rounded-full ${t.dotColor}`}
                  />
                )}
              </button>
            );
          })}
        </div>
      </header>

      {/* Main Workspace: Left Master Record Title Block + Active Tab Panel */}
      <div className="relative flex flex-1 flex-col lg:flex-row">
        <TitleBlockSidebar
          masters={masters}
          master={currentMaster}
          activeMarket={activeMarket}
          viewMode={viewMode}
          service={currentServicesMap[activeMarket]}
          listing={currentListingsMap[activeMarket]}
          evaluation={activeEval}
          legsVerified={legsVerified}
          onChangeSku={setActiveSku}
          onToggleLegsVerified={handleToggleLegsVerified}
          onToggleTamperedSpecImage={handleToggleTamperedSpecImage}
          onDraftControlledAll={() => runAiDraft('controlled', activeMarket)}
          onHoverAnchor={setHoveredAnchor}
          aiBusy={aiBusy}
        />

        {viewMode === 'SHOWROOM' && (
          <ShowroomView
            master={currentMaster}
            market={activeMarket}
            service={currentServicesMap[activeMarket]}
            listing={currentListingsMap[activeMarket]}
            evaluation={activeEval}
            evaluations={evaluations}
            routeFit={routeFit}
            wholeMarginCm={wholeFit.worstWidthMarginCm}
            splitMarginCm={splitFit.worstWidthMarginCm}
            splitOverallStatus={splitFit.overallStatus}
            onSelectMarket={setActiveMarket}
            onOpenFitCheck={() => setViewMode('FIT_CHECK')}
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
            onLogBuyerQuestion={handleLogBuyerQuestion}
            onTriggerCta={handleTriggerCta}
            onHoverAnchor={setHoveredAnchor}
          />
        )}

        {viewMode === 'FIT_CHECK' && (
          <FitCheckWidget
            master={currentMaster}
            market={activeMarket}
            building={building}
            carryMode={carryMode}
            inspectAngleDeg={inspectAngleDeg}
            routeFit={routeFit}
            wholeMarginCm={wholeFit.worstWidthMarginCm}
            splitMarginCm={splitFit.worstWidthMarginCm}
            detachableLegs={currentMaster.detachableLegs}
            onSelectPreset={(presetId) => {
              const found = BUILDING_PRESETS.find((p) => p.presetId === presetId);
              if (found) setBuilding(found);
            }}
            onUpdateBuilding={(patch) => setBuilding((prev) => ({ ...prev, ...patch }))}
            onChangeCarryMode={setCarryMode}
            onChangeInspectAngle={setInspectAngleDeg}
            onOpenPhotoCalibrator={(scene) => {
              setCalibratorScene(scene);
              setCalibratorOpen(true);
            }}
            onTriggerCta={handleTriggerCta}
            onLogBuyerQuestion={handleLogBuyerQuestion}
            onBackToShowroom={() => setViewMode('SHOWROOM')}
          />
        )}

        {viewMode === 'MATRIX_4' && (
          <FourMarketMatrix
            master={currentMaster}
            services={currentServicesMap}
            listings={currentListingsMap}
            evaluations={evaluations}
            baselineDigests={baselineDigests}
            onSelectSingleMarket={(mkt) => {
              setActiveMarket(mkt);
              setViewMode('SHOWROOM');
            }}
            onRestoreMarket={handleRestoreMarket}
          />
        )}

        {viewMode === 'SHOWROOM' && (
          <LeaderLinesOverlay
            visible={showLeaderLines}
            highlightedField={hoveredAnchor}
            depKey={`${activeSku}-${activeMarket}-${activeEval.projectionDigest}`}
          />
        )}
      </div>

      <WorkbenchDrawer
        open={drawerOpen}
        onToggleOpen={() => setDrawerOpen((o) => !o)}
        activeSku={activeSku}
        activeMarket={activeMarket}
        masters={masters}
        services={services}
        listings={listings}
        currentEvaluations={evaluations}
        baselineDigests={baselineDigests}
        routeFit={routeFit}
        tickets={tickets}
        faqStats={faqStats}
        aiModeLabel={aiModeLabel}
        onUpdateRegionalService={handleUpdateRegionalService}
        onAppendTicketsAndFaq={(added, nextStats) => {
          if (added.length > 0) setTickets((prev) => [...added, ...prev]);
          if (nextStats) setFaqStats(nextStats);
        }}
        onResolveTicket={(id) =>
          setTickets((prev) =>
            prev.map((t) => (t.ticketId === id ? { ...t, status: 'RESOLVED' } : t)),
          )
        }
      />

      <PhotoCalibratorModal
        open={calibratorOpen}
        onOpenChange={setCalibratorOpen}
        initialSceneType={calibratorScene}
        onApplyMeasurement={({
          sceneType,
          primaryCm,
          secondaryCm,
          verticalHeightCm,
          uncertaintyCm,
          secondaryUncertaintyCm,
          labelZh,
        }) => {
          if (sceneType === 'ELEVATOR_FLOOR') {
            setBuilding((prev) => ({
              ...prev,
              presetId: 'photo-calibrated',
              presetLabelZh: labelZh,
              elevatorDoorWidthCm: primaryCm,
              cabinDepthCm: secondaryCm ?? prev.cabinDepthCm,
              elevatorDoorHeightCm: verticalHeightCm ?? prev.elevatorDoorHeightCm,
              measurementUncertaintyCm: uncertaintyCm,
              secondaryUncertaintyCm: secondaryUncertaintyCm ?? uncertaintyCm,
            }));
          } else {
            setBuilding((prev) => ({
              ...prev,
              presetId: 'photo-calibrated',
              presetLabelZh: labelZh,
              corridorWidth1Cm: primaryCm,
              corridorWidth2Cm: secondaryCm ?? primaryCm,
              measurementUncertaintyCm: uncertaintyCm,
              secondaryUncertaintyCm: secondaryUncertaintyCm ?? uncertaintyCm,
            }));
          }
          toast(`已将实拍单应标定尺寸 (${labelZh}) 带入几何引擎实时重算`);
        }}
      />
    </div>
  );
};
