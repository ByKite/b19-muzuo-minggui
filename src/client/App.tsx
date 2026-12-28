import React, { useEffect, useMemo, useState } from 'react';
import { LayoutGrid } from 'lucide-react';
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
import { FourMarketMatrix } from './components/FourMarketMatrix';
import { LeaderLinesOverlay } from './components/LeaderLinesOverlay';
import { PhotoCalibratorModal } from './components/PhotoCalibratorModal';
import { RedTeamMenu } from './components/RedTeamMenu';
import { ShowroomView } from './components/ShowroomView';
import { TitleBlockSidebar } from './components/TitleBlockSidebar';
import { WorkbenchDrawer } from './components/WorkbenchDrawer';

const NAV_MARKET_LABEL: Record<Market, { desktop: string; mobile: string }> = {
  CN: { desktop: '中国 CN', mobile: '中国 CN' },
  SG: { desktop: '新加坡 SG', mobile: '新加坡 SG' },
  TH: { desktop: 'ไทย TH', mobile: '泰国 TH' },
  MY: { desktop: 'Malaysia MY', mobile: '马来 MY' },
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
  const [viewMode, setViewMode] = useState<'SINGLE' | 'MATRIX_4'>('SINGLE');

  const [building, setBuilding] = useState<BuildingPathParams>(BUILDING_PRESETS[0]!);
  const [carryMode, setCarryMode] = useState<'WHOLE_TABLE' | 'SPLIT_CARTONS'>('SPLIT_CARTONS');
  const [inspectAngleDeg, setInspectAngleDeg] = useState<number>(45);

  const [showLeaderLines, setShowLeaderLines] = useState<boolean>(true);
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

  return (
    <div className="flex min-h-screen flex-col bg-[#F4F5F3] text-[#141615]">
      {/* Architectural Top Bar: Matches v2_showroom_fit_pass.png on Desktop + 2-Row Thumb Strip on Mobile */}
      <header className="sticky top-0 z-30 border-b border-[#DDDFDC] bg-[#F4F5F3]">
        <div className="flex h-[46px] items-center justify-between gap-3 px-4 lg:px-6">
          {/* Brand + Mobile Quick SKU Switcher */}
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="shrink-0 text-[16px] font-bold tracking-tight text-[#141615] sm:text-[17px]">
              木作明规 <span className="font-bold">MUYE</span>
            </span>

            <select
              aria-label="移动端切换款号"
              value={activeSku}
              onChange={(e) => setActiveSku(e.target.value)}
              className="font-mono-tech min-h-[30px] max-w-[140px] truncate border border-[#C5C9C4] bg-white px-1.5 text-[16px] font-semibold text-[#141615] lg:hidden"
            >
              {masters.map((m) => (
                <option key={m.sku} value={m.sku}>
                  {m.sku}
                </option>
              ))}
            </select>
          </div>

          {/* Desktop Center Underline Market Tabs (Matches v2_showroom_fit_pass.png) */}
          <nav
            aria-label="目标国家站点与四地并排切换"
            className="hidden h-full items-center lg:flex"
          >
            {MARKETS.map((mkt, idx) => {
              const ev = evaluations[mkt];
              const active = viewMode === 'SINGLE' && activeMarket === mkt;
              return (
                <React.Fragment key={mkt}>
                  {idx > 0 && <span className="mx-1 text-[#CFD3CE]">|</span>}
                  <button
                    type="button"
                    onClick={() => {
                      setActiveMarket(mkt);
                      setViewMode('SINGLE');
                    }}
                    className={`relative flex h-full items-center gap-1.5 px-3 text-[13.5px] transition-colors ${
                      active
                        ? 'font-bold text-[#141615] after:absolute after:inset-x-2 after:bottom-0 after:h-[2.5px] after:bg-[#141615]'
                        : 'font-medium text-[#525854] hover:text-[#141615]'
                    }`}
                  >
                    <span>{NAV_MARKET_LABEL[mkt].desktop}</span>
                    <span
                      title={ev.publishAllowed ? `${mkt} 主档核验通过` : `${mkt} 存在冲突已阻断`}
                      className={`inline-block h-1.5 w-1.5 rounded-full ${
                        ev.publishAllowed ? 'bg-[#1E6F50]' : 'bg-[#C2362B]'
                      }`}
                    />
                  </button>
                </React.Fragment>
              );
            })}

            <span className="mx-1 text-[#CFD3CE]">|</span>
            <button
              type="button"
              onClick={() => setViewMode(viewMode === 'MATRIX_4' ? 'SINGLE' : 'MATRIX_4')}
              className={`relative flex h-full items-center gap-1.5 px-3 text-[13.5px] transition-colors ${
                viewMode === 'MATRIX_4'
                  ? 'bg-[#E6E9E5] font-bold text-[#141615] after:absolute after:inset-x-2 after:bottom-0 after:h-[2.5px] after:bg-[#141615]'
                  : 'font-medium text-[#525854] hover:text-[#141615]'
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              <span>四地并排</span>
            </button>
          </nav>

          {/* Right Revision Hash + Red Team Menu (Matches v2_showroom_fit_pass.png) */}
          <div className="flex shrink-0 items-center gap-2 text-[12.5px]">
            <span className="font-mono-tech hidden text-[#525854] lg:inline">
              主档 v{currentMaster.revision} · {activeEval.projectionDigest.slice(0, 4)}
            </span>
            <span className="hidden text-[#CFD3CE] lg:inline">|</span>
            <RedTeamMenu
              aiBusy={aiBusy}
              onTriggerAttack={handleTriggerRedTeam}
              onRunNaiveAiTrap={() => runAiDraft('naive-raw', 'SG')}
              onRestoreAllClean={handleRestoreAllClean}
            />
          </div>
        </div>

        {/* Mobile Second-Row Thumb Tab Bar (<1024px) */}
        <nav
          aria-label="移动端国家站点切换"
          className="no-scrollbar flex h-[38px] items-center overflow-x-auto border-t border-[#E4E6E3] bg-[#F8F9F7] px-2 whitespace-nowrap lg:hidden"
        >
          {MARKETS.map((mkt) => {
            const ev = evaluations[mkt];
            const active = viewMode === 'SINGLE' && activeMarket === mkt;
            return (
              <button
                key={mkt}
                type="button"
                onClick={() => {
                  setActiveMarket(mkt);
                  setViewMode('SINGLE');
                }}
                className={`relative flex h-full shrink-0 items-center gap-1 px-3 text-[13px] ${
                  active
                    ? 'font-bold text-[#141615] after:absolute after:inset-x-2 after:bottom-0 after:h-[2px] after:bg-[#141615]'
                    : 'font-medium text-[#525854]'
                }`}
              >
                <span>{NAV_MARKET_LABEL[mkt].mobile}</span>
                {!ev.publishAllowed && (
                  <span className="inline-block h-1.5 w-1.5 rounded-full bg-[#C2362B]" />
                )}
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => setViewMode(viewMode === 'MATRIX_4' ? 'SINGLE' : 'MATRIX_4')}
            className={`relative flex h-full shrink-0 items-center gap-1 px-3 text-[13px] ${
              viewMode === 'MATRIX_4'
                ? 'font-bold text-[#23529A] after:absolute after:inset-x-2 after:bottom-0 after:h-[2px] after:bg-[#23529A]'
                : 'font-medium text-[#525854]'
            }`}
          >
            <LayoutGrid className="h-3.5 w-3.5" />
            <span>四地并排</span>
          </button>
        </nav>
      </header>

      {/* Main Drawing -> Showroom Workspace */}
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

        {viewMode === 'SINGLE' ? (
          <ShowroomView
            master={currentMaster}
            market={activeMarket}
            service={currentServicesMap[activeMarket]}
            listing={currentListingsMap[activeMarket]}
            evaluation={activeEval}
            building={building}
            carryMode={carryMode}
            inspectAngleDeg={inspectAngleDeg}
            routeFit={routeFit}
            wholeMarginCm={wholeFit.worstWidthMarginCm}
            splitMarginCm={splitFit.worstWidthMarginCm}
            splitOverallStatus={splitFit.overallStatus}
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
            onSelectBuildingPreset={(presetId) => {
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
            onLogBuyerQuestion={(category, questionZh) => {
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
            }}
            onTriggerCta={() => {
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
            }}
            onHoverAnchor={setHoveredAnchor}
          />
        ) : (
          <FourMarketMatrix
            master={currentMaster}
            services={currentServicesMap}
            listings={currentListingsMap}
            evaluations={evaluations}
            baselineDigests={baselineDigests}
            onSelectSingleMarket={(mkt) => {
              setActiveMarket(mkt);
              setViewMode('SINGLE');
            }}
            onRestoreMarket={handleRestoreMarket}
          />
        )}

        {viewMode === 'SINGLE' && (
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
