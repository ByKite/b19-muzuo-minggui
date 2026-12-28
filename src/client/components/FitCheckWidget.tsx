import React, { useMemo, useState } from 'react';
import * as Collapsible from '@radix-ui/react-collapsible';
import {
  AlertTriangle,
  ArrowRight,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  ClipboardCheck,
  Eraser,
  HelpCircle,
  Info,
  Ruler,
  SlidersHorizontal,
} from 'lucide-react';
import {
  evaluateFullRoute,
  ROUTE_TEMPLATES,
  type AccessMode,
  type CustomRouteItem,
  type FieldMeasurement,
  type FullRouteReport,
  type RouteMeasurements,
  type SceneId,
  type StageStatus,
} from '../../shared/engine';
import type { FurnitureMaster, Market, MarketGateEvaluation } from '../../shared/types';
import { FitSceneCanvas } from './FitSceneCanvas';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { DimensionField } from './ui/dimension-field';
import { RadioGroup, RadioGroupCardItem } from './ui/radio-group';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from './ui/select';
import { Sheet, SheetContent } from './ui/sheet';
import { Tabs, TabsList, TabsTrigger } from './ui/tabs';

interface FitCheckWidgetProps {
  readonly masters: readonly FurnitureMaster[];
  readonly master: FurnitureMaster;
  readonly isCustomItem: boolean;
  readonly customItem: CustomRouteItem;
  readonly market: Market;
  readonly activeEval: MarketGateEvaluation;
  readonly measurements: RouteMeasurements;
  readonly carryMode: 'WHOLE_TABLE' | 'SPLIT_CARTONS';
  readonly report: FullRouteReport;
  readonly onSelectSku: (sku: string) => void;
  readonly onSelectCustom: () => void;
  readonly onChangeCustomItem: (next: CustomRouteItem) => void;
  readonly onChangeMeasurements: (next: RouteMeasurements) => void;
  readonly onApplyTemplate: (templateId: string, mode: 'REPLACE_ALL' | 'FILL_EMPTY') => void;
  readonly onChangeCarryMode: (mode: 'WHOLE_TABLE' | 'SPLIT_CARTONS') => void;
  readonly onOpenPhotoCalibrator: (scene: 'ELEVATOR_FLOOR' | 'CORRIDOR_CORNER') => void;
  readonly onOpenDeliveryZoneSheet: () => void;
  readonly onCreateReviewTicket: (summaryZh: string) => void;
}

const SCENE_TABS: readonly { readonly id: SceneId; readonly label: string }[] = [
  { id: 'DOORWAY', label: '门洞与直通道' },
  { id: 'ELEVATOR', label: '电梯门与轿厢' },
  { id: 'L_CORRIDOR', label: '直角楼道' },
  { id: 'T_JUNCTION', label: '丁字走廊' },
  { id: 'STAIR', label: '步梯与平台' },
  { id: 'PLACEMENT', label: '餐厅落位' },
];

const MARKET_NAME_ZH: Record<Market, string> = {
  CN: '中国',
  SG: '新加坡',
  TH: '泰国',
  MY: '马来西亚',
};

const ACCESS_MODE_OPTIONS: readonly { readonly value: AccessMode; readonly label: string }[] = [
  { value: 'ELEVATOR', label: '电梯上楼' },
  { value: 'STAIR', label: '步梯上楼' },
  { value: 'GROUND_FLOOR', label: '一层直入' },
];

function statusTone(status: StageStatus): 'pass' | 'warn' | 'danger' | 'neutral' {
  if (status === 'PASS') return 'pass';
  if (status === 'TIGHT' || status === 'REVIEW') return 'warn';
  if (status === 'BLOCKED') return 'danger';
  return 'neutral';
}

function statusDotClass(status: StageStatus, activeInRoute: boolean, sceneId: SceneId) {
  if (!activeInRoute && sceneId !== 'PLACEMENT') return 'bg-[#C6BFB1]';
  if (status === 'PASS') return 'bg-[#23533A]';
  if (status === 'TIGHT' || status === 'REVIEW') return 'bg-[#9A5B13]';
  if (status === 'BLOCKED') return 'bg-[#B8352B]';
  return 'border border-[#8E8A80] bg-transparent';
}

function statusShortLabel(status: StageStatus) {
  if (status === 'PASS') return '可通过';
  if (status === 'TIGHT') return '偏紧';
  if (status === 'REVIEW') return '待复核';
  if (status === 'BLOCKED') return '受阻';
  return '待补测';
}

function formatMargin(m: number | null): string {
  if (m === null || !Number.isFinite(m)) return '待补测';
  if (m >= 0) return `+${m.toFixed(1)} cm`;
  return `−${Math.abs(m).toFixed(1)} cm`;
}

function manualField(valueCm: number | null): FieldMeasurement {
  return { valueCm, source: 'manual', uncertaintyCm: 0 };
}

export const FitCheckWidget: React.FC<FitCheckWidgetProps> = ({
  masters,
  master,
  isCustomItem,
  customItem,
  market,
  activeEval,
  measurements,
  carryMode,
  report,
  onSelectSku,
  onSelectCustom,
  onChangeCustomItem,
  onChangeMeasurements,
  onApplyTemplate,
  onChangeCarryMode,
  onOpenPhotoCalibrator,
  onOpenDeliveryZoneSheet,
  onCreateReviewTicket,
}) => {
  const [activeScene, setActiveScene] = useState<SceneId>('L_CORRIDOR');
  const [highlightedField, setHighlightedField] = useState<string | null>(null);
  const [showAdvancedFields, setShowAdvancedFields] = useState(false);
  const [showBasisDetail, setShowBasisDetail] = useState(false);
  const [pendingTemplateId, setPendingTemplateId] = useState<string | null>(null);
  const [mobilePickerOpen, setMobilePickerOpen] = useState(false);
  const [summarySheetOpen, setSummarySheetOpen] = useState(false);

  const fmtCm = (mm: number) => Math.round(mm / 10);

  // Pre-compute live overall status for each catalog SKU under current route measurements
  const skuPreviews = useMemo(() => {
    const mode = carryMode;
    return masters.map((m) => {
      const r = evaluateFullRoute(m, measurements, mode);
      const bottleneckMargin = r.bottleneckScene ? r.stages[r.bottleneckScene].marginCm : null;
      return {
        sku: m.sku,
        status: r.overallStatus,
        marginCm: bottleneckMargin,
      };
    });
  }, [masters, measurements, carryMode]);

  const currentStage = report.stages[activeScene];

  const otherBlockedOrReview = useMemo(() => {
    const list: SceneId[] = [...report.blockedScenes, ...report.reviewScenes];
    return list.filter((id) => id !== activeScene);
  }, [report.blockedScenes, report.reviewScenes, activeScene]);

  const handleSelectTemplate = (templateId: string) => {
    if (report.hasUserMeasurements) {
      setPendingTemplateId(templateId);
      return;
    }
    onApplyTemplate(templateId, 'REPLACE_ALL');
  };

  const handleAccessModeChange = (nextMode: AccessMode) => {
    onChangeMeasurements({
      ...measurements,
      accessMode: nextMode,
    });
    // Only adjust if user is on a scene they just explicitly disabled by changing accessMode
    if (nextMode === 'STAIR' && activeScene === 'ELEVATOR') {
      setActiveScene('STAIR');
    } else if (nextMode === 'ELEVATOR' && activeScene === 'STAIR') {
      setActiveScene('ELEVATOR');
    } else if (nextMode === 'GROUND_FLOOR' && (activeScene === 'ELEVATOR' || activeScene === 'STAIR')) {
      setActiveScene('DOORWAY');
    }
  };

  // Field update helpers (NEVER switch activeScene on edit!)
  const setDoorwayField = (
    key: 'widthCm' | 'heightCm' | 'corridorBeforeCm' | 'hallAfterCm',
    valueCm: number | null,
  ) => {
    onChangeMeasurements({
      ...measurements,
      doorway: { ...measurements.doorway, [key]: manualField(valueCm) },
    });
  };

  const setElevatorField = (
    key: 'doorWidthCm' | 'doorHeightCm' | 'cabinWidthCm' | 'cabinDepthCm' | 'cabinHeightCm',
    valueCm: number | null,
  ) => {
    onChangeMeasurements({
      ...measurements,
      elevator: { ...measurements.elevator, [key]: manualField(valueCm) },
    });
  };

  const setLCorridorField = (
    key: 'width1Cm' | 'width2Cm' | 'ceilingHeightCm',
    valueCm: number | null,
  ) => {
    onChangeMeasurements({
      ...measurements,
      lCorridor: { ...measurements.lCorridor, [key]: manualField(valueCm) },
    });
  };

  const setTJunctionField = (
    key: 'mainWidthCm' | 'branchWidthCm' | 'leftRunCm' | 'rightRunCm' | 'branchDepthCm' | 'ceilingHeightCm',
    valueCm: number | null,
  ) => {
    onChangeMeasurements({
      ...measurements,
      tJunction: { ...measurements.tJunction, [key]: manualField(valueCm) },
    });
  };

  const setStairField = (
    key: 'lowerWidthCm' | 'upperWidthCm' | 'stepRiseCm' | 'stepRunCm' | 'landingWidthCm' | 'landingDepthCm' | 'headroomCm',
    valueCm: number | null,
  ) => {
    onChangeMeasurements({
      ...measurements,
      stair: { ...measurements.stair, [key]: manualField(valueCm) },
    });
  };

  const setPlacementField = (
    key: 'roomLengthCm' | 'roomWidthCm' | 'clearanceSideCm' | 'clearanceEndCm',
    valueCm: number | null,
  ) => {
    onChangeMeasurements({
      ...measurements,
      placement: { ...measurements.placement, [key]: manualField(valueCm) },
    });
  };

  const handleClearCurrentScene = () => {
    if (activeScene === 'DOORWAY') {
      onChangeMeasurements({
        ...measurements,
        doorway: {
          widthCm: manualField(null),
          heightCm: manualField(null),
          corridorBeforeCm: manualField(null),
          hallAfterCm: manualField(null),
        },
      });
    } else if (activeScene === 'ELEVATOR') {
      onChangeMeasurements({
        ...measurements,
        elevator: {
          doorWidthCm: manualField(null),
          doorHeightCm: manualField(null),
          cabinWidthCm: manualField(null),
          cabinDepthCm: manualField(null),
          cabinHeightCm: manualField(null),
        },
      });
    } else if (activeScene === 'L_CORRIDOR') {
      onChangeMeasurements({
        ...measurements,
        lCorridor: {
          ...measurements.lCorridor,
          width1Cm: manualField(null),
          width2Cm: manualField(null),
          ceilingHeightCm: manualField(null),
        },
      });
    } else if (activeScene === 'T_JUNCTION') {
      onChangeMeasurements({
        ...measurements,
        tJunction: {
          ...measurements.tJunction,
          mainWidthCm: manualField(null),
          branchWidthCm: manualField(null),
          leftRunCm: manualField(null),
          rightRunCm: manualField(null),
          branchDepthCm: manualField(null),
          ceilingHeightCm: manualField(null),
        },
      });
    } else if (activeScene === 'STAIR') {
      onChangeMeasurements({
        ...measurements,
        stair: {
          ...measurements.stair,
          lowerWidthCm: manualField(null),
          upperWidthCm: manualField(null),
          headroomCm: manualField(null),
          landingWidthCm: manualField(null),
          landingDepthCm: manualField(null),
        },
      });
    } else if (activeScene === 'PLACEMENT') {
      onChangeMeasurements({
        ...measurements,
        placement: {
          ...measurements.placement,
          roomLengthCm: manualField(null),
          roomWidthCm: manualField(null),
        },
      });
    }
  };

  // Unified Primary CTA determination (Single source of truth from FullRouteReport!)
  const primaryCta = useMemo(() => {
    if (!isCustomItem && carryMode === 'WHOLE_TABLE' && report.overallStatus === 'BLOCKED') {
      if (report.splitOverallStatus === 'PASS' || report.splitOverallStatus === 'TIGHT') {
        return {
          label: '改用拆腿分箱方案',
          variant: 'primary' as const,
          action: () => onChangeCarryMode('SPLIT_CARTONS'),
        };
      }
    }
    if (report.overallStatus === 'BLOCKED' && report.bottleneckScene && report.bottleneckScene !== activeScene) {
      const bn = report.stages[report.bottleneckScene];
      return {
        label: `查看受阻环节（${bn.labelZh}）`,
        variant: 'primary' as const,
        action: () => setActiveScene(report.bottleneckScene!),
      };
    }
    if (report.overallStatus === 'BLOCKED' || report.overallStatus === 'REVIEW') {
      return {
        label: '生成现场复核清单',
        variant: 'primary' as const,
        action: () => {
          onCreateReviewTicket(
            `${isCustomItem ? customItem.labelZh : master.sku} ${report.overallHeadlineZh}（${report.overallSubZh}）`,
          );
          setSummarySheetOpen(true);
        },
      };
    }
    if (report.overallStatus === 'UNKNOWN') {
      return {
        label: '补齐缺失的最窄尺寸',
        variant: 'secondary' as const,
        action: () => {
          if (report.unknownScenes.length > 0 && !report.unknownScenes.includes(activeScene)) {
            setActiveScene(report.unknownScenes[0]!);
          }
        },
      };
    }
    if (activeEval.requiresZoneInquiry) {
      return {
        label: `核实${MARKET_NAME_ZH[market]}配送区域`,
        variant: 'primary' as const,
        action: onOpenDeliveryZoneSheet,
      };
    }
    return {
      label: report.overallStatus === 'TIGHT' ? '查看偏紧余量确认单' : '生成入户通过确认单',
      variant: 'primary' as const,
      action: () => setSummarySheetOpen(true),
    };
  }, [
    isCustomItem,
    customItem.labelZh,
    master.sku,
    carryMode,
    report,
    activeScene,
    activeEval.requiresZoneInquiry,
    market,
    onChangeCarryMode,
    onCreateReviewTicket,
    onOpenDeliveryZoneSheet,
  ]);

  const activeFurnitureTitle = isCustomItem
    ? customItem.labelZh || '自定义家具'
    : `沐野「${master.muyeTier}」${fmtCm(master.finished.lengthMm)} 餐桌`;

  const activeFurnitureDims = isCustomItem
    ? customItem.lengthCm && customItem.widthCm && customItem.heightCm
      ? `${customItem.lengthCm} × ${customItem.widthCm} × ${customItem.heightCm} cm`
      : '请填写实测尺寸'
    : `${fmtCm(master.finished.lengthMm)} × ${fmtCm(master.finished.widthMm)} × ${fmtCm(master.finished.heightMm)} cm · ${master.cartons.length} 箱`;

  return (
    <main
      role="tabpanel"
      aria-label="入户测算工作台"
      className="min-w-0 flex-1 bg-[#F3F0E8] px-3.5 pt-3.5 pb-20 sm:px-5 lg:px-6 lg:pb-8"
    >
      <div className="mx-auto max-w-[1360px] space-y-3">
        {/* ROW 1: Compact Furniture & Route Strip (Fits tight on 1440×820 & 1366×768!) */}
        <div className="flex flex-col gap-2.5 rounded-[var(--radius-card)] border border-[#D6D0C3] bg-[#FFFDF7] px-3.5 py-2.5 shadow-[var(--shadow-xs)] lg:flex-row lg:items-center lg:justify-between">
          {/* Mobile 1-row furniture trigger */}
          <div className="flex items-center justify-between gap-2 lg:hidden">
            <button
              type="button"
              onClick={() => setMobilePickerOpen(true)}
              className="flex min-w-0 flex-1 cursor-pointer items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[#D6D0C3] bg-[#FAF7F0] px-3 py-2 text-left"
            >
              <div className="min-w-0">
                <div className="truncate text-[13.5px] font-semibold text-[#1F211C]">
                  {activeFurnitureTitle}
                </div>
                <div className="font-mono-tech text-[11.5px] text-[#5C5E55]">
                  {activeFurnitureDims}
                </div>
              </div>
              <span className="inline-flex shrink-0 items-center gap-0.5 text-[12px] font-medium text-[#7C5D43]">
                <span>切换家具</span>
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
            </button>
          </div>

          {/* Desktop 4-item inline product strip */}
          <div
            className="hidden flex-wrap items-center gap-1.5 lg:flex"
            role="group"
            aria-label="选择待测算家具"
          >
            {masters.map((m, idx) => {
              const selected = !isCustomItem && m.sku === master.sku;
              const prev = skuPreviews[idx]!;
              return (
                <button
                  key={m.sku}
                  type="button"
                  onClick={() => onSelectSku(m.sku)}
                  className={`btn-press inline-flex h-9 cursor-pointer items-center gap-2 rounded-[var(--radius-md)] border px-2.5 text-[12.5px] transition-colors ${
                    selected
                      ? 'border-[#1F2A22] bg-[#1F2A22] font-semibold text-[#FFFDF7]'
                      : 'border-[#D6D0C3] bg-[#FAF7F0] font-medium text-[#1F211C] hover:border-[#9E9585]'
                  }`}
                >
                  <img
                    src={m.heroImage}
                    alt=""
                    className="h-5 w-7 rounded-[3px] object-cover"
                    aria-hidden="true"
                  />
                  <span>
                    「{m.muyeTier}」{fmtCm(m.finished.lengthMm)}
                  </span>
                  <span
                    className={`font-mono-tech rounded-[4px] px-1.5 py-0.5 text-[11px] font-semibold ${
                      selected
                        ? 'bg-[#FFFDF7]/15 text-[#FFFDF7]'
                        : prev.status === 'BLOCKED'
                          ? 'bg-[#FDF2F0] text-[#B8352B]'
                          : prev.status === 'REVIEW' || prev.status === 'TIGHT'
                            ? 'bg-[#FBF4E6] text-[#9A5B13]'
                            : 'bg-[#EDF4EF] text-[#23533A]'
                    }`}
                  >
                    {prev.status === 'PASS' || prev.status === 'TIGHT' || prev.status === 'BLOCKED'
                      ? formatMargin(prev.marginCm)
                      : statusShortLabel(prev.status)}
                  </span>
                </button>
              );
            })}

            <button
              type="button"
              onClick={onSelectCustom}
              className={`btn-press inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-[var(--radius-md)] border px-3 text-[12.5px] transition-colors ${
                isCustomItem
                  ? 'border-[#1F2A22] bg-[#1F2A22] font-semibold text-[#FFFDF7]'
                  : 'border-dashed border-[#BFB8A9] bg-[#FAF7F0] font-medium text-[#5C5E55] hover:border-[#7C5D43] hover:text-[#1F211C]'
              }`}
            >
              <Ruler className="h-3.5 w-3.5" aria-hidden="true" />
              <span>自定义家具</span>
            </button>
          </div>

          {/* Right Controls: Access Mode + Template Picker */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5">
              <span className="shrink-0 text-[12px] font-medium text-[#5C5E55]">上楼方式</span>
              <div className="w-[116px]">
                <Select
                  value={measurements.accessMode}
                  onValueChange={(v) => handleAccessModeChange(v as AccessMode)}
                >
                  <SelectTrigger size="sm" aria-label="选择上楼方式">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {ACCESS_MODE_OPTIONS.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <span className="shrink-0 text-[12px] font-medium text-[#5C5E55]">填入常用户型</span>
              <div className="w-[186px]">
                <Select
                  value={measurements.templateId ?? ''}
                  onValueChange={handleSelectTemplate}
                >
                  <SelectTrigger size="sm" aria-label="选择参考户型模板">
                    <SelectValue placeholder="选择参考户型" />
                  </SelectTrigger>
                  <SelectContent align="end" className="w-[264px]">
                    {ROUTE_TEMPLATES.map((tpl) => (
                      <SelectItem
                        key={tpl.id}
                        value={tpl.id}
                        description={tpl.summaryZh}
                      >
                        {tpl.labelZh}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <Button
              variant="secondary"
              size="sm"
              onClick={() =>
                onOpenPhotoCalibrator(
                  activeScene === 'L_CORRIDOR' ? 'CORRIDOR_CORNER' : 'ELEVATOR_FLOOR',
                )
              }
              className="hidden sm:inline-flex"
            >
              <Camera className="h-3.5 w-3.5 text-[#7C5D43]" aria-hidden="true" />
              <span>拍照测宽</span>
            </Button>
          </div>
        </div>

        {/* Non-destructive template overwrite guard when user already typed manual measurements */}
        {pendingTemplateId && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-lg)] border border-[#9A5B13]/45 bg-[#FBF4E6] px-3.5 py-2 text-[12.5px]">
            <span className="text-[#1F211C]">
              你已填写部分实测尺寸，应用「
              {ROUTE_TEMPLATES.find((t) => t.id === pendingTemplateId)?.labelZh}」时希望如何处理？
            </span>
            <div className="flex items-center gap-2">
              <Button
                variant="primary"
                size="xs"
                onClick={() => {
                  onApplyTemplate(pendingTemplateId, 'FILL_EMPTY');
                  setPendingTemplateId(null);
                }}
              >
                保留实测，仅补空白
              </Button>
              <Button
                variant="secondary"
                size="xs"
                onClick={() => {
                  onApplyTemplate(pendingTemplateId, 'REPLACE_ALL');
                  setPendingTemplateId(null);
                }}
              >
                全部替换为示例
              </Button>
              <Button variant="ghost" size="xs" onClick={() => setPendingTemplateId(null)}>
                取消
              </Button>
            </div>
          </div>
        )}

        {/* Custom Furniture Honest Dimension Bar (ZERO fabricated packaging!) */}
        {isCustomItem && (
          <div className="rounded-[var(--radius-card)] border border-[#C6BFB1] bg-[#FFFDF7] p-3.5 shadow-[var(--shadow-xs)]">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[13px] font-semibold text-[#1F211C]">自定义家具实测尺寸</span>
                <div className="w-[172px]">
                  <Select
                    value={customItem.measurementBasis}
                    onValueChange={(v) =>
                      onChangeCustomItem({
                        ...customItem,
                        measurementBasis: v as CustomRouteItem['measurementBasis'],
                      })
                    }
                  >
                    <SelectTrigger size="sm" aria-label="选择尺寸口径">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="BARE_FURNITURE" description="尚未包含运输外箱">
                        裸件成品尺寸
                      </SelectItem>
                      <SelectItem value="PACKED_SINGLE" description="含纸箱整件外尺寸">
                        含包装整件尺寸
                      </SelectItem>
                      <SelectItem value="SPLIT_CARTONS" description="自行输入两箱实测外箱">
                        拆箱两箱实测
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              {report.basisNoticeZh && (
                <span className="text-[12px] text-[#9A5B13]">{report.basisNoticeZh}</span>
              )}
            </div>

            <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-6">
              <DimensionField
                compact
                label={customItem.measurementBasis === 'SPLIT_CARTONS' ? '第一箱长' : '家具总长'}
                valueCm={customItem.lengthCm}
                onChangeCm={(v) => onChangeCustomItem({ ...customItem, lengthCm: v })}
              />
              <DimensionField
                compact
                label={customItem.measurementBasis === 'SPLIT_CARTONS' ? '第一箱宽' : '家具总宽'}
                valueCm={customItem.widthCm}
                onChangeCm={(v) => onChangeCustomItem({ ...customItem, widthCm: v })}
              />
              <DimensionField
                compact
                label={customItem.measurementBasis === 'SPLIT_CARTONS' ? '第一箱高' : '家具总高'}
                valueCm={customItem.heightCm}
                onChangeCm={(v) => onChangeCustomItem({ ...customItem, heightCm: v })}
              />
              {customItem.measurementBasis === 'SPLIT_CARTONS' && (
                <>
                  <DimensionField
                    compact
                    label="第二箱长"
                    valueCm={customItem.secondBoxLengthCm ?? null}
                    onChangeCm={(v) => onChangeCustomItem({ ...customItem, secondBoxLengthCm: v })}
                  />
                  <DimensionField
                    compact
                    label="第二箱宽"
                    valueCm={customItem.secondBoxWidthCm ?? null}
                    onChangeCm={(v) => onChangeCustomItem({ ...customItem, secondBoxWidthCm: v })}
                  />
                  <DimensionField
                    compact
                    label="第二箱高"
                    valueCm={customItem.secondBoxHeightCm ?? null}
                    onChangeCm={(v) => onChangeCustomItem({ ...customItem, secondBoxHeightCm: v })}
                  />
                </>
              )}
            </div>
          </div>
        )}

        {/* ROW 2: 6 Pure-Chinese Physical Scenario Tabs (Radix Tabs) */}
        <Tabs value={activeScene} onValueChange={(v) => setActiveScene(v as SceneId)}>
          <TabsList
            aria-label="入户物理场景切换"
            className="grid w-full grid-cols-2 gap-1.5 rounded-[var(--radius-card)] border border-[#D6D0C3] bg-[#EAE5D9]/80 p-1.5 sm:grid-cols-3 lg:grid-cols-6"
          >
            {SCENE_TABS.map((sc) => {
              const st = report.stages[sc.id];
              const inactive = !st.activeInRoute && sc.id !== 'PLACEMENT';
              return (
                <TabsTrigger
                  key={sc.id}
                  value={sc.id}
                  className={`flex min-h-[38px] items-center justify-between gap-1.5 rounded-[var(--radius-md)] px-3 text-[12.5px] font-medium transition-all data-[state=active]:bg-[#FFFDF7] data-[state=active]:font-semibold data-[state=active]:text-[#1F211C] data-[state=active]:shadow-[var(--shadow-xs)] ${
                    inactive
                      ? 'text-[#86867E] opacity-75'
                      : 'text-[#4E5047] hover:text-[#1F211C]'
                  }`}
                >
                  <span className="inline-flex min-w-0 items-center gap-1.5 truncate">
                    <span
                      aria-hidden="true"
                      className={`inline-block size-2 shrink-0 rounded-full ${statusDotClass(st.status, st.activeInRoute, sc.id)}`}
                    />
                    <span className="truncate">{sc.label}</span>
                  </span>
                  <span className="shrink-0 text-[11px] font-normal text-[#6B6B63]">
                    {inactive
                      ? '未经过'
                      : st.status === 'PASS' || st.status === 'TIGHT' || st.status === 'BLOCKED'
                        ? formatMargin(st.marginCm)
                        : statusShortLabel(st.status)}
                  </span>
                </TabsTrigger>
              );
            })}
          </TabsList>
        </Tabs>

        {/* ROW 3: Compact 3-Column Workbench (Inputs 276px | True-Scale CAD | Unified Decision 316px) */}
        <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-[276px_minmax(0,1fr)_316px] lg:items-start">
          {/* COLUMN 1 (LEFT): Direct Numeric Inputs — ALL Prefixed with "最窄", ZERO Sliders! */}
          <section
            aria-label={`${currentStage.labelZh}最窄尺寸输入`}
            className="order-2 rounded-[var(--radius-card)] border border-[#D6D0C3] bg-[#FFFDF7] p-3.5 shadow-[var(--shadow-xs)] lg:order-1"
          >
            <div className="mb-3 flex items-center justify-between gap-2 border-b border-[#EAE4D7] pb-2">
              <div>
                <h2 className="font-serif-muye m-0 text-[15px] font-semibold text-[#1F211C]">
                  填写最窄净尺寸
                </h2>
                <p className="m-0 text-[11.5px] text-[#6B6B63]">
                  只量每一处最窄瓶颈，免多次测量
                </p>
              </div>
              <button
                type="button"
                onClick={handleClearCurrentScene}
                title="清空当前场景数值"
                className="inline-flex cursor-pointer items-center gap-1 rounded-[var(--radius-sm)] px-2 py-1 text-[11.5px] text-[#6B6B63] hover:bg-[#F3F0E8] hover:text-[#1F211C]"
              >
                <Eraser className="h-3.5 w-3.5" aria-hidden="true" />
                <span>清空</span>
              </button>
            </div>

            {!currentStage.activeInRoute && activeScene !== 'PLACEMENT' && (
              <div className="mb-3 rounded-[var(--radius-md)] border border-[#D6D0C3] bg-[#FAF7F0] px-2.5 py-2 text-[12px] text-[#5C5E55]">
                当前上楼方式（
                {ACCESS_MODE_OPTIONS.find((o) => o.value === measurements.accessMode)?.label}
                ）不经过此环节，下方测算仅供单独参考，不影响全程判定。
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-1">
              {activeScene === 'DOORWAY' && (
                <>
                  <DimensionField
                    compact
                    indexTag="①"
                    label="最窄门洞宽"
                    valueCm={measurements.doorway.widthCm.valueCm}
                    source={measurements.doorway.widthCm.source}
                    uncertaintyCm={measurements.doorway.widthCm.uncertaintyCm}
                    highlighted={highlightedField === 'doorway.widthCm'}
                    onFocusField={() => setHighlightedField('doorway.widthCm')}
                    onBlurField={() => setHighlightedField(null)}
                    onChangeCm={(v) => setDoorwayField('widthCm', v)}
                    onOpenCamera={() => onOpenPhotoCalibrator('ELEVATOR_FLOOR')}
                  />
                  <DimensionField
                    compact
                    indexTag="②"
                    label="最窄门洞高"
                    valueCm={measurements.doorway.heightCm.valueCm}
                    source={measurements.doorway.heightCm.source}
                    uncertaintyCm={measurements.doorway.heightCm.uncertaintyCm}
                    highlighted={highlightedField === 'doorway.heightCm'}
                    onFocusField={() => setHighlightedField('doorway.heightCm')}
                    onBlurField={() => setHighlightedField(null)}
                    onChangeCm={(v) => setDoorwayField('heightCm', v)}
                  />
                  <div className="col-span-2 lg:col-span-1">
                    <Collapsible.Root
                      open={showAdvancedFields}
                      onOpenChange={setShowAdvancedFields}
                    >
                      <Collapsible.Trigger className="flex w-full cursor-pointer items-center justify-between rounded-[var(--radius-sm)] py-1 text-[12px] font-medium text-[#7C5D43] hover:text-[#1F2A22]">
                        <span className="inline-flex items-center gap-1">
                          <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>门前与玄关进深（进阶）</span>
                        </span>
                        <ChevronDown
                          className={`h-3.5 w-3.5 transition-transform ${showAdvancedFields ? 'rotate-180' : ''}`}
                          aria-hidden="true"
                        />
                      </Collapsible.Trigger>
                      <Collapsible.Content className="mt-2 grid grid-cols-2 gap-2.5 lg:grid-cols-1">
                        <DimensionField
                          compact
                          indexTag="③"
                          label="最窄门前进深"
                          valueCm={measurements.doorway.corridorBeforeCm.valueCm}
                          source={measurements.doorway.corridorBeforeCm.source}
                          uncertaintyCm={measurements.doorway.corridorBeforeCm.uncertaintyCm}
                          onChangeCm={(v) => setDoorwayField('corridorBeforeCm', v)}
                        />
                        <DimensionField
                          compact
                          indexTag="④"
                          label="最窄门后进深"
                          valueCm={measurements.doorway.hallAfterCm.valueCm}
                          source={measurements.doorway.hallAfterCm.source}
                          uncertaintyCm={measurements.doorway.hallAfterCm.uncertaintyCm}
                          onChangeCm={(v) => setDoorwayField('hallAfterCm', v)}
                        />
                      </Collapsible.Content>
                    </Collapsible.Root>
                  </div>
                </>
              )}

              {activeScene === 'ELEVATOR' && (
                <>
                  <DimensionField
                    compact
                    indexTag="①"
                    label="最窄电梯门宽"
                    valueCm={measurements.elevator.doorWidthCm.valueCm}
                    source={measurements.elevator.doorWidthCm.source}
                    uncertaintyCm={measurements.elevator.doorWidthCm.uncertaintyCm}
                    highlighted={highlightedField === 'elevator.doorWidthCm'}
                    onFocusField={() => setHighlightedField('elevator.doorWidthCm')}
                    onBlurField={() => setHighlightedField(null)}
                    onChangeCm={(v) => setElevatorField('doorWidthCm', v)}
                    onOpenCamera={() => onOpenPhotoCalibrator('ELEVATOR_FLOOR')}
                  />
                  <DimensionField
                    compact
                    indexTag="②"
                    label="最窄电梯门高"
                    valueCm={measurements.elevator.doorHeightCm.valueCm}
                    source={measurements.elevator.doorHeightCm.source}
                    uncertaintyCm={measurements.elevator.doorHeightCm.uncertaintyCm}
                    highlighted={highlightedField === 'elevator.doorHeightCm'}
                    onFocusField={() => setHighlightedField('elevator.doorHeightCm')}
                    onBlurField={() => setHighlightedField(null)}
                    onChangeCm={(v) => setElevatorField('doorHeightCm', v)}
                  />
                  <DimensionField
                    compact
                    indexTag="③"
                    label="最窄轿厢宽"
                    valueCm={measurements.elevator.cabinWidthCm.valueCm}
                    source={measurements.elevator.cabinWidthCm.source}
                    uncertaintyCm={measurements.elevator.cabinWidthCm.uncertaintyCm}
                    onChangeCm={(v) => setElevatorField('cabinWidthCm', v)}
                  />
                  <DimensionField
                    compact
                    indexTag="④"
                    label="最窄轿厢深"
                    valueCm={measurements.elevator.cabinDepthCm.valueCm}
                    source={measurements.elevator.cabinDepthCm.source}
                    uncertaintyCm={measurements.elevator.cabinDepthCm.uncertaintyCm}
                    highlighted={highlightedField === 'elevator.cabinDepthCm'}
                    onFocusField={() => setHighlightedField('elevator.cabinDepthCm')}
                    onBlurField={() => setHighlightedField(null)}
                    onChangeCm={(v) => setElevatorField('cabinDepthCm', v)}
                    onOpenCamera={() => onOpenPhotoCalibrator('ELEVATOR_FLOOR')}
                  />
                  <div className="col-span-2 lg:col-span-1">
                    <DimensionField
                      compact
                      indexTag="⑤"
                      label="最窄轿厢高"
                      valueCm={measurements.elevator.cabinHeightCm.valueCm}
                      source={measurements.elevator.cabinHeightCm.source}
                      uncertaintyCm={measurements.elevator.cabinHeightCm.uncertaintyCm}
                      highlighted={highlightedField === 'elevator.cabinHeightCm'}
                      onFocusField={() => setHighlightedField('elevator.cabinHeightCm')}
                      onBlurField={() => setHighlightedField(null)}
                      onChangeCm={(v) => setElevatorField('cabinHeightCm', v)}
                    />
                  </div>
                </>
              )}

              {activeScene === 'L_CORRIDOR' && (
                <>
                  <DimensionField
                    compact
                    indexTag="①"
                    label="最窄转弯前廊宽"
                    valueCm={measurements.lCorridor.width1Cm.valueCm}
                    source={measurements.lCorridor.width1Cm.source}
                    uncertaintyCm={measurements.lCorridor.width1Cm.uncertaintyCm}
                    highlighted={highlightedField === 'lCorridor.width1Cm'}
                    onFocusField={() => setHighlightedField('lCorridor.width1Cm')}
                    onBlurField={() => setHighlightedField(null)}
                    onChangeCm={(v) => setLCorridorField('width1Cm', v)}
                    onOpenCamera={() => onOpenPhotoCalibrator('CORRIDOR_CORNER')}
                  />
                  <DimensionField
                    compact
                    indexTag="②"
                    label="最窄转弯后廊宽"
                    valueCm={measurements.lCorridor.width2Cm.valueCm}
                    source={measurements.lCorridor.width2Cm.source}
                    uncertaintyCm={measurements.lCorridor.width2Cm.uncertaintyCm}
                    highlighted={highlightedField === 'lCorridor.width2Cm'}
                    onFocusField={() => setHighlightedField('lCorridor.width2Cm')}
                    onBlurField={() => setHighlightedField(null)}
                    onChangeCm={(v) => setLCorridorField('width2Cm', v)}
                    onOpenCamera={() => onOpenPhotoCalibrator('CORRIDOR_CORNER')}
                  />
                  <div className="col-span-2 lg:col-span-1">
                    <DimensionField
                      compact
                      indexTag="③"
                      label="最窄顶面净高"
                      valueCm={measurements.lCorridor.ceilingHeightCm.valueCm}
                      source={measurements.lCorridor.ceilingHeightCm.source}
                      uncertaintyCm={measurements.lCorridor.ceilingHeightCm.uncertaintyCm}
                      onChangeCm={(v) => setLCorridorField('ceilingHeightCm', v)}
                    />
                  </div>
                </>
              )}

              {activeScene === 'T_JUNCTION' && (
                <>
                  <DimensionField
                    compact
                    indexTag="①"
                    label="最窄主走廊宽"
                    valueCm={measurements.tJunction.mainWidthCm.valueCm}
                    source={measurements.tJunction.mainWidthCm.source}
                    uncertaintyCm={measurements.tJunction.mainWidthCm.uncertaintyCm}
                    highlighted={highlightedField === 'tJunction.mainWidthCm'}
                    onFocusField={() => setHighlightedField('tJunction.mainWidthCm')}
                    onBlurField={() => setHighlightedField(null)}
                    onChangeCm={(v) => setTJunctionField('mainWidthCm', v)}
                  />
                  <DimensionField
                    compact
                    indexTag="②"
                    label="最窄支路入口宽"
                    valueCm={measurements.tJunction.branchWidthCm.valueCm}
                    source={measurements.tJunction.branchWidthCm.source}
                    uncertaintyCm={measurements.tJunction.branchWidthCm.uncertaintyCm}
                    highlighted={highlightedField === 'tJunction.branchWidthCm'}
                    onFocusField={() => setHighlightedField('tJunction.branchWidthCm')}
                    onBlurField={() => setHighlightedField(null)}
                    onChangeCm={(v) => setTJunctionField('branchWidthCm', v)}
                  />
                  <div className="col-span-2 lg:col-span-1">
                    <DimensionField
                      compact
                      indexTag="③"
                      label="最窄支路进深"
                      valueCm={measurements.tJunction.branchDepthCm.valueCm}
                      source={measurements.tJunction.branchDepthCm.source}
                      uncertaintyCm={measurements.tJunction.branchDepthCm.uncertaintyCm}
                      onChangeCm={(v) => setTJunctionField('branchDepthCm', v)}
                    />
                  </div>
                  <div className="col-span-2 lg:col-span-1">
                    <Collapsible.Root
                      open={showAdvancedFields}
                      onOpenChange={setShowAdvancedFields}
                    >
                      <Collapsible.Trigger className="flex w-full cursor-pointer items-center justify-between rounded-[var(--radius-sm)] py-1 text-[12px] font-medium text-[#7C5D43] hover:text-[#1F2A22]">
                        <span>主道两侧长度与顶高（进阶）</span>
                        <ChevronDown
                          className={`h-3.5 w-3.5 transition-transform ${showAdvancedFields ? 'rotate-180' : ''}`}
                          aria-hidden="true"
                        />
                      </Collapsible.Trigger>
                      <Collapsible.Content className="mt-2 grid grid-cols-2 gap-2.5 lg:grid-cols-1">
                        <DimensionField
                          compact
                          label="最窄左侧通长"
                          valueCm={measurements.tJunction.leftRunCm.valueCm}
                          source={measurements.tJunction.leftRunCm.source}
                          onChangeCm={(v) => setTJunctionField('leftRunCm', v)}
                        />
                        <DimensionField
                          compact
                          label="最窄右侧通长"
                          valueCm={measurements.tJunction.rightRunCm.valueCm}
                          source={measurements.tJunction.rightRunCm.source}
                          onChangeCm={(v) => setTJunctionField('rightRunCm', v)}
                        />
                        <DimensionField
                          compact
                          label="最窄顶面净高"
                          valueCm={measurements.tJunction.ceilingHeightCm.valueCm}
                          source={measurements.tJunction.ceilingHeightCm.source}
                          onChangeCm={(v) => setTJunctionField('ceilingHeightCm', v)}
                        />
                      </Collapsible.Content>
                    </Collapsible.Root>
                  </div>
                </>
              )}

              {activeScene === 'STAIR' && (
                <>
                  <div className="col-span-2 lg:col-span-1">
                    <label className="mb-1 block text-[12px] font-medium text-[#3F4139]">
                      楼梯转弯形式
                    </label>
                    <Select
                      value={measurements.stair.turnType}
                      onValueChange={(v) =>
                        onChangeMeasurements({
                          ...measurements,
                          stair: {
                            ...measurements.stair,
                            turnType: v as RouteMeasurements['stair']['turnType'],
                          },
                        })
                      }
                    >
                      <SelectTrigger size="sm" aria-label="选择楼梯转弯形式">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="STRAIGHT">直跑无转弯</SelectItem>
                        <SelectItem value="QUARTER_90">90° 直角转弯平台</SelectItem>
                        <SelectItem value="HALF_180">180° 折返平台</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <DimensionField
                    compact
                    indexTag="①"
                    label="最窄下梯段宽"
                    valueCm={measurements.stair.lowerWidthCm.valueCm}
                    source={measurements.stair.lowerWidthCm.source}
                    onChangeCm={(v) => setStairField('lowerWidthCm', v)}
                  />
                  <DimensionField
                    compact
                    indexTag="②"
                    label="最窄上梯段宽"
                    valueCm={measurements.stair.upperWidthCm.valueCm}
                    source={measurements.stair.upperWidthCm.source}
                    onChangeCm={(v) => setStairField('upperWidthCm', v)}
                  />
                  <DimensionField
                    compact
                    indexTag="③"
                    label="最窄垂直净空"
                    valueCm={measurements.stair.headroomCm.valueCm}
                    source={measurements.stair.headroomCm.source}
                    highlighted={highlightedField === 'stair.headroomCm'}
                    onFocusField={() => setHighlightedField('stair.headroomCm')}
                    onBlurField={() => setHighlightedField(null)}
                    onChangeCm={(v) => setStairField('headroomCm', v)}
                  />
                  <DimensionField
                    compact
                    indexTag="④"
                    label="最窄平台宽"
                    valueCm={measurements.stair.landingWidthCm.valueCm}
                    source={measurements.stair.landingWidthCm.source}
                    highlighted={highlightedField === 'stair.landingWidthCm'}
                    onFocusField={() => setHighlightedField('stair.landingWidthCm')}
                    onBlurField={() => setHighlightedField(null)}
                    onChangeCm={(v) => setStairField('landingWidthCm', v)}
                  />
                  <div className="col-span-2 lg:col-span-1">
                    <DimensionField
                      compact
                      indexTag="⑤"
                      label="最窄平台深"
                      valueCm={measurements.stair.landingDepthCm.valueCm}
                      source={measurements.stair.landingDepthCm.source}
                      highlighted={highlightedField === 'stair.landingDepthCm'}
                      onFocusField={() => setHighlightedField('stair.landingDepthCm')}
                      onBlurField={() => setHighlightedField(null)}
                      onChangeCm={(v) => setStairField('landingDepthCm', v)}
                    />
                  </div>
                </>
              )}

              {activeScene === 'PLACEMENT' && (
                <>
                  <DimensionField
                    compact
                    indexTag="①"
                    label="最窄可用长"
                    valueCm={measurements.placement.roomLengthCm.valueCm}
                    source={measurements.placement.roomLengthCm.source}
                    highlighted={highlightedField === 'placement.roomLengthCm'}
                    onFocusField={() => setHighlightedField('placement.roomLengthCm')}
                    onBlurField={() => setHighlightedField(null)}
                    onChangeCm={(v) => setPlacementField('roomLengthCm', v)}
                  />
                  <DimensionField
                    compact
                    indexTag="②"
                    label="最窄可用宽"
                    valueCm={measurements.placement.roomWidthCm.valueCm}
                    source={measurements.placement.roomWidthCm.source}
                    highlighted={highlightedField === 'placement.roomWidthCm'}
                    onFocusField={() => setHighlightedField('placement.roomWidthCm')}
                    onBlurField={() => setHighlightedField(null)}
                    onChangeCm={(v) => setPlacementField('roomWidthCm', v)}
                  />
                  <DimensionField
                    compact
                    indexTag="③"
                    label="最窄桌侧抽椅预留"
                    valueCm={measurements.placement.clearanceSideCm.valueCm}
                    source={measurements.placement.clearanceSideCm.source}
                    onChangeCm={(v) => setPlacementField('clearanceSideCm', v)}
                  />
                  <DimensionField
                    compact
                    indexTag="④"
                    label="最窄桌端通行预留"
                    valueCm={measurements.placement.clearanceEndCm.valueCm}
                    source={measurements.placement.clearanceEndCm.source}
                    onChangeCm={(v) => setPlacementField('clearanceEndCm', v)}
                  />
                </>
              )}
            </div>
          </section>

          {/* COLUMN 2 (CENTER): True-Scale Architectural CAD Drawing + Physical Spec Strip */}
          <section
            aria-label={`${currentStage.labelZh}工程图纸`}
            className="order-1 space-y-2.5 lg:order-2"
          >
            <FitSceneCanvas
              sceneId={activeScene}
              stage={currentStage}
              measurements={measurements}
              highlightedField={highlightedField}
              onChangeInspectMode={(mode) =>
                onChangeMeasurements({
                  ...measurements,
                  lCorridor: { ...measurements.lCorridor, inspectMode: mode },
                })
              }
              onChangeTEntrySide={(side) =>
                onChangeMeasurements({
                  ...measurements,
                  tJunction: { ...measurements.tJunction, entrySide: side },
                })
              }
            />

            {/* Compact Physical Facts Strip under CAD */}
            <div className="grid grid-cols-1 gap-2 rounded-[var(--radius-card)] border border-[#D6D0C3] bg-[#FFFDF7] px-3.5 py-2.5 text-[12px] sm:grid-cols-3">
              <div>
                <div className="text-[#6B6B63]">最紧限制件</div>
                <div className="mt-0.5 font-semibold text-[#1F211C]">
                  {currentStage.limitingItemZh ?? activeFurnitureTitle}
                </div>
              </div>
              <div>
                <div className="text-[#6B6B63]">通过所需尺寸</div>
                <div className="font-mono-tech mt-0.5 font-medium text-[#1F211C]">
                  {currentStage.requiredValueZh ?? '待补齐尺寸'}
                </div>
              </div>
              <div>
                <div className="text-[#6B6B63]">当前输入最窄值</div>
                <div className="font-mono-tech mt-0.5 font-medium text-[#1F211C]">
                  {currentStage.observedValueZh ?? '待补齐尺寸'}
                </div>
              </div>
            </div>
          </section>

          {/* COLUMN 3 (RIGHT): Unified Route Decision Column (ZERO Contradictions!) */}
          <aside
            aria-label="全程路线判定与搬运方案"
            className="order-3 flex flex-col gap-3 rounded-[var(--radius-card)] border border-[#D6D0C3] bg-[#FFFDF7] p-3.5 shadow-[var(--shadow-xs)]"
          >
            {/* 1. Overall Full-Route Verdict Banner (NEVER overridden by local scene PASS!) */}
            <div
              className={`rounded-[var(--radius-lg)] border px-3 py-2.5 ${
                report.overallStatus === 'BLOCKED'
                  ? 'border-[#B8352B]/40 bg-[#FDF2F0]'
                  : report.overallStatus === 'REVIEW' || report.overallStatus === 'TIGHT'
                    ? 'border-[#9A5B13]/35 bg-[#FBF4E6]'
                    : report.overallStatus === 'PASS'
                      ? 'border-[#23533A]/35 bg-[#EDF4EF]'
                      : 'border-[#D6D0C3] bg-[#FAF7F0]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#3F4139]">
                  {report.overallStatus === 'PASS' ? (
                    <CheckCircle2 className="h-3.5 w-3.5 text-[#23533A]" aria-hidden="true" />
                  ) : report.overallStatus === 'UNKNOWN' ? (
                    <HelpCircle className="h-3.5 w-3.5 text-[#5C5E55]" aria-hidden="true" />
                  ) : report.overallStatus === 'BLOCKED' ? (
                    <AlertTriangle className="h-3.5 w-3.5 text-[#B8352B]" aria-hidden="true" />
                  ) : (
                    <Clock className="h-3.5 w-3.5 text-[#9A5B13]" aria-hidden="true" />
                  )}
                  <span>全程路线判定</span>
                </span>
                <Badge tone={statusTone(report.overallStatus)} className="font-semibold">
                  {report.overallHeadlineZh}
                </Badge>
              </div>
              <p className="mt-1 mb-0 text-[12px] leading-snug text-[#3F4139]">
                {report.overallSubZh}
              </p>

              {/* Non-intrusive jump link if another scene is blocked/review (NEVER auto-switches tab!) */}
              {otherBlockedOrReview.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5 border-t border-[#1F211C]/10 pt-2">
                  {otherBlockedOrReview.map((id) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setActiveScene(id)}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-[var(--radius-sm)] bg-[#FFFDF7] px-2 py-0.5 text-[11.5px] font-semibold text-[#B8352B] ring-1 ring-[#B8352B]/30 hover:bg-[#FDF2F0]"
                    >
                      <span>另见{statusShortLabel(report.stages[id].status)}：{report.stages[id].labelZh}</span>
                      <ArrowRight className="h-3 w-3" aria-hidden="true" />
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* 2. Current Scene Margin KPI */}
            <div className="border-b border-[#EAE4D7] pb-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12.5px] font-medium text-[#5C5E55]">
                  当前环节：{currentStage.labelZh}
                </span>
                <Badge tone={statusTone(currentStage.status)}>
                  {statusShortLabel(currentStage.status)}
                </Badge>
              </div>

              <div
                className={`font-mono-tech mt-1 text-[30px] leading-none font-semibold tracking-tight ${
                  currentStage.status === 'BLOCKED'
                    ? 'text-[#B8352B]'
                    : currentStage.status === 'TIGHT' || currentStage.status === 'REVIEW'
                      ? 'text-[#9A5B13]'
                      : currentStage.status === 'PASS'
                        ? 'text-[#23533A]'
                        : 'text-[#5C5E55]'
                }`}
              >
                {formatMargin(currentStage.marginCm)}
              </div>

              <p className="mt-1.5 mb-0 text-[12px] leading-snug text-[#5C5E55]">
                {currentStage.detailZh}
              </p>
            </div>

            {/* 3. Carry Mode Comparison (Radix RadioGroup — shows both flat & side margins!) */}
            {!isCustomItem && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[12.5px] font-semibold text-[#1F211C]">搬运方案对比</span>
                  <span className="text-[11.5px] text-[#6B6B63]">点击切换实时重算</span>
                </div>

                <RadioGroup
                  value={carryMode}
                  onValueChange={(v) => onChangeCarryMode(v as 'WHOLE_TABLE' | 'SPLIT_CARTONS')}
                  className="grid-cols-2"
                  aria-label="选择搬运方案"
                >
                  <RadioGroupCardItem value="WHOLE_TABLE">
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[12.5px] font-semibold text-[#1F211C]">整桌搬运</span>
                      <span
                        className={`inline-block size-2 rounded-full ${
                          report.wholeOverallStatus === 'BLOCKED'
                            ? 'bg-[#B8352B]'
                            : report.wholeOverallStatus === 'PASS'
                              ? 'bg-[#23533A]'
                              : 'bg-[#9A5B13]'
                        }`}
                      />
                    </div>
                    <div
                      className={`font-mono-tech mt-1 text-[14px] font-semibold ${
                        (report.wholeBestMarginCm ?? 0) < 0 ? 'text-[#B8352B]' : 'text-[#23533A]'
                      }`}
                    >
                      {formatMargin(report.wholeBestMarginCm)}
                    </div>
                    <div className="font-mono-tech mt-0.5 text-[10.5px] text-[#6B6B63]">
                      侧立 {formatMargin(report.wholeSideMarginCm)} · 平搬{' '}
                      {formatMargin(report.wholeFlatMarginCm)}
                    </div>
                  </RadioGroupCardItem>

                  <RadioGroupCardItem value="SPLIT_CARTONS">
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[12.5px] font-semibold text-[#1F211C]">
                        拆腿 {master.cartons.length} 箱
                      </span>
                      {(report.splitOverallStatus === 'PASS' ||
                        report.splitOverallStatus === 'TIGHT') && (
                        <Badge tone="pass" className="px-1.5 py-0 text-[10px]">
                          推荐
                        </Badge>
                      )}
                    </div>
                    <div
                      className={`font-mono-tech mt-1 text-[14px] font-semibold ${
                        report.splitOverallStatus === 'BLOCKED'
                          ? 'text-[#B8352B]'
                          : report.splitOverallStatus === 'REVIEW' ||
                              report.splitOverallStatus === 'TIGHT'
                            ? 'text-[#9A5B13]'
                            : 'text-[#23533A]'
                      }`}
                    >
                      {formatMargin(report.splitWorstMarginCm)}
                    </div>
                    <div className="mt-0.5 text-[10.5px] text-[#6B6B63]">
                      全程：{statusShortLabel(report.splitOverallStatus ?? 'UNKNOWN')}
                    </div>
                  </RadioGroupCardItem>
                </RadioGroup>
              </div>
            )}

            {/* 4. Single Deep-Forest Primary CTA */}
            <Button
              variant={primaryCta.variant}
              size="lg"
              onClick={primaryCta.action}
              className="w-full"
            >
              <span>{primaryCta.label}</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>

            {/* 5. Collapsible Calculation & Verification Basis */}
            <Collapsible.Root open={showBasisDetail} onOpenChange={setShowBasisDetail}>
              <Collapsible.Trigger className="flex w-full cursor-pointer items-center justify-between rounded-[var(--radius-sm)] py-0.5 text-[12px] text-[#5C5E55] hover:text-[#1F211C]">
                <span className="inline-flex items-center gap-1">
                  <Info className="h-3.5 w-3.5 text-[#7C5D43]" aria-hidden="true" />
                  <span>查看计算依据与尺寸来源</span>
                </span>
                <ChevronDown
                  className={`h-3.5 w-3.5 transition-transform ${showBasisDetail ? 'rotate-180' : ''}`}
                  aria-hidden="true"
                />
              </Collapsible.Trigger>
              <Collapsible.Content className="mt-2 space-y-1 rounded-[var(--radius-md)] border border-[#E5DFD2] bg-[#FAF7F0] p-2.5 text-[11.5px] text-[#5C5E55]">
                <div>
                  数据来源：
                  {report.hasUserMeasurements
                    ? '已包含你的手动或拍照实测值'
                    : `示例参考（${measurements.templateLabelZh}）`}
                </div>
                {currentStage.safeMarginCm !== null &&
                  currentStage.marginCm !== null &&
                  Math.abs(currentStage.safeMarginCm - currentStage.marginCm) > 0.05 && (
                    <div>
                      计入测量误差后的保守余量：{formatMargin(currentStage.safeMarginCm)}
                    </div>
                  )}
                <div>
                  全程判定取当前上楼路线所有必经环节的最紧瓶颈；任一环节受阻即整体标阻，绝不被局部通过覆盖。
                </div>
              </Collapsible.Content>
            </Collapsible.Root>
          </aside>
        </div>
      </div>

      {/* Mobile Sticky Bottom Verdict & Single Primary Action Bar (<1024px) */}
      <div className="safe-pb fixed inset-x-0 bottom-0 z-30 flex items-center justify-between gap-3 border-t border-[#D6D0C3] bg-[#FFFDF7]/95 px-4 py-2.5 backdrop-blur-md lg:hidden">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[#1F211C]">
            <span>{report.overallHeadlineZh}</span>
            <span className="font-mono-tech text-[#7C5D43]">
              {formatMargin(currentStage.marginCm)}
            </span>
          </div>
          <div className="truncate text-[11px] text-[#5C5E55]">
            {currentStage.labelZh} · {activeFurnitureTitle}
          </div>
        </div>
        <Button variant={primaryCta.variant} size="md" onClick={primaryCta.action}>
          {primaryCta.label}
        </Button>
      </div>

      {/* Mobile Bottom Sheet Furniture Picker */}
      <Sheet open={mobilePickerOpen} onOpenChange={setMobilePickerOpen}>
        <SheetContent side="bottom" title="选择待测算家具" description="按你已填的通道最窄尺寸实时评估">
          <div className="space-y-2">
            {masters.map((m, idx) => {
              const selected = !isCustomItem && m.sku === master.sku;
              const prev = skuPreviews[idx]!;
              return (
                <button
                  key={m.sku}
                  type="button"
                  onClick={() => {
                    onSelectSku(m.sku);
                    setMobilePickerOpen(false);
                  }}
                  className={`flex w-full cursor-pointer items-center justify-between gap-3 rounded-[var(--radius-lg)] border p-3 text-left ${
                    selected
                      ? 'border-[#1F2A22] bg-[#FAF7F0] ring-1 ring-[#1F2A22]'
                      : 'border-[#D6D0C3] bg-[#FFFDF7]'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <img
                      src={m.heroImage}
                      alt=""
                      className="h-11 w-14 rounded-[var(--radius-sm)] object-cover"
                    />
                    <div>
                      <div className="text-[14px] font-semibold text-[#1F211C]">
                        沐野「{m.muyeTier}」{fmtCm(m.finished.lengthMm)} 餐桌
                      </div>
                      <div className="font-mono-tech text-[12px] text-[#5C5E55]">
                        {fmtCm(m.finished.lengthMm)} × {fmtCm(m.finished.widthMm)} ×{' '}
                        {fmtCm(m.finished.heightMm)} cm · {m.cartons.length} 箱
                      </div>
                    </div>
                  </div>
                  <Badge tone={statusTone(prev.status)}>
                    {formatMargin(prev.marginCm)}
                  </Badge>
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => {
                onSelectCustom();
                setMobilePickerOpen(false);
              }}
              className={`flex w-full cursor-pointer items-center justify-between rounded-[var(--radius-lg)] border border-dashed p-3 text-left ${
                isCustomItem
                  ? 'border-[#1F2A22] bg-[#FAF7F0]'
                  : 'border-[#BFB8A9] bg-[#FFFDF7]'
              }`}
            >
              <span className="inline-flex items-center gap-2 text-[14px] font-semibold text-[#1F211C]">
                <Ruler className="h-4 w-4 text-[#7C5D43]" aria-hidden="true" />
                <span>自定义家具尺寸（自由输入 cm）</span>
              </span>
              <ChevronRight className="h-4 w-4 text-[#6B6B63]" aria-hidden="true" />
            </button>
          </div>
        </SheetContent>
      </Sheet>

      {/* Inspectable Pre-Check / Delivery Confirmation Summary Sheet */}
      <Sheet open={summarySheetOpen} onOpenChange={setSummarySheetOpen}>
        <SheetContent
          title={
            report.overallStatus === 'BLOCKED' || report.overallStatus === 'REVIEW'
              ? '现场入户复核清单'
              : '入户测算确认单'
          }
          description={`${activeFurnitureTitle} · ${ACCESS_MODE_OPTIONS.find((o) => o.value === measurements.accessMode)?.label} · ${carryMode === 'SPLIT_CARTONS' ? '拆腿分箱' : '整桌搬运'}`}
          widthClass="sm:max-w-[500px]"
        >
          <div className="space-y-4 text-[13px]">
            <div
              className={`flex items-start gap-2.5 rounded-[var(--radius-lg)] border p-3.5 ${
                report.overallStatus === 'PASS'
                  ? 'border-[#23533A]/35 bg-[#EDF4EF] text-[#23533A]'
                  : report.overallStatus === 'BLOCKED'
                    ? 'border-[#B8352B]/35 bg-[#FDF2F0] text-[#B8352B]'
                    : 'border-[#9A5B13]/35 bg-[#FBF4E6] text-[#9A5B13]'
              }`}
            >
              <ClipboardCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <div>
                <div className="font-semibold">{report.overallHeadlineZh}</div>
                <div className="mt-0.5 text-[12px] text-[#3F4139]">{report.overallSubZh}</div>
              </div>
            </div>

            <div className="divide-y divide-[#EAE5D9] rounded-[var(--radius-lg)] border border-[#D6D0C3] bg-[#FFFDF7]">
              {SCENE_TABS.map((sc) => {
                const st = report.stages[sc.id];
                const inactive = !st.activeInRoute && sc.id !== 'PLACEMENT';
                return (
                  <div key={sc.id} className="flex items-center justify-between gap-2 px-3.5 py-2.5">
                    <div>
                      <div className="font-medium text-[#1F211C]">{sc.label}</div>
                      <div className="text-[11.5px] text-[#5C5E55]">
                        {inactive ? '本次路线不经过' : st.observedValueZh ?? '待补测'}
                      </div>
                    </div>
                    {inactive ? (
                      <Badge tone="neutral">未经过</Badge>
                    ) : (
                      <Badge tone={statusTone(st.status)}>
                        {statusShortLabel(st.status)} · {formatMargin(st.marginCm)}
                      </Badge>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="flex justify-end gap-2">
              <Button variant="primary" size="sm" onClick={() => setSummarySheetOpen(false)}>
                完成查看
              </Button>
            </div>
          </div>
        </SheetContent>
      </Sheet>
    </main>
  );
};
