import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Compass,
  Edit3,
  FileText,
  FolderUp,
  MessageSquare,
  Package,
  RotateCcw,
  Send,
  Star,
} from 'lucide-react';
import {
  formatLocalizedVariantLabel,
  glossaryTerm,
  hasSingaporeZoneAPaidInstall,
  localizePriceDisplay,
  MARKETS,
  type SingaporeServiceStage,
} from '../../shared/engine';
import type {
  FurnitureMaster,
  GlossaryEntry,
  Market,
  MarketGateEvaluation,
  MarketListing,
  ProductCategory,
  RegionalService,
  Role,
  WorkflowTicket,
} from '../../shared/types';
import { CatalogPicker } from './CatalogPicker';
import { SpecSheetPreviewSvg } from './SpecSheetPreviewSvg';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { SegmentedControl } from './ui/segmented-control';
import { Sheet, SheetContent } from './ui/sheet';

export interface ShowroomFitSummary {
  readonly carryMode: 'WHOLE_TABLE' | 'SPLIT_CARTONS';
  readonly status: 'UNKNOWN' | 'PASS' | 'TIGHT' | 'REVIEW' | 'BLOCKED';
  readonly marginCm: number | null;
  readonly wholeBestMarginCm: number | null;
  readonly splitWorstMarginCm: number | null;
  readonly hasUserMeasurements: boolean;
  readonly templateLabelZh: string;
  readonly bottleneckLabelZh: string | null;
  readonly headlineZh: string;
}

interface ShowroomViewProps {
  readonly masters: readonly FurnitureMaster[];
  readonly master: FurnitureMaster;
  readonly glossary: readonly GlossaryEntry[];
  readonly market: Market;
  readonly service: RegionalService;
  readonly listing: MarketListing;
  readonly evaluation: MarketGateEvaluation;
  readonly evaluations: Record<Market, MarketGateEvaluation>;
  readonly fitSummary: ShowroomFitSummary;
  readonly onSelectSku: (sku: string) => void;
  readonly onSelectVariant: (variantId: string) => void;
  readonly onSelectMarket: (market: Market) => void;
  readonly onOpenFitCheck: () => void;
  readonly onOpenCatalogImport: () => void;
  readonly onOpenOpsDelivery: () => void;
  readonly onOpenOpsFlow: () => void;
  readonly onOpenConcierge?: (presetPrompt?: string) => void;
  readonly onUpdateListingPatch: (
    patch: Partial<Pick<MarketListing, 'title' | 'specText' | 'purchaseHint'>>,
  ) => void;
  readonly onRestoreMarket: () => void;
  readonly onApproveCleanEdit: () => void;
  readonly onSelectSingaporeStage: (stage: SingaporeServiceStage) => void;
  readonly onLogBuyerQuestion: (
    category: 'FIT' | 'MATERIAL' | 'DELIVERY',
    questionZh: string,
    forceTicket?: boolean,
  ) => {
    readonly replyZh: string;
    readonly unresolved: boolean;
    readonly owner: Role;
    readonly ticket: WorkflowTicket | null;
  };
}

type InquiryCategory = 'MATERIAL' | 'DELIVERY' | 'FIT';

interface InquiryRecord {
  readonly id: string;
  readonly market: Market;
  readonly category: InquiryCategory;
  readonly questionZh: string;
  readonly replyZh: string;
  readonly unresolved: boolean;
  readonly owner: Role;
  readonly ticketId: string | null;
}

const INQUIRY_QUICK_QUESTIONS: Record<InquiryCategory, readonly string[]> = {
  MATERIAL: [
    '整张桌子都是实木的吗？',
    '桌面是什么材质？',
    '日常怎么保养，热锅放桌面会留印吗？',
  ],
  DELIVERY: [
    '这是实木吗，能帮我装好吗？',
    '示例邮区 A 可以预约付费安装吗？费用怎么算？',
    '清迈山区 / 东马运费怎么核算？',
  ],
  FIT: [
    '我家电梯门 82 cm 拆腿能进吗？',
    '90 cm 直角楼道拐角能过吗？',
    '整桌不拆腿能直接搬进门吗？',
  ],
};

const MARKET_TAB_LABEL: Record<Market, string> = {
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

const TIER_DESCRIPTION: Record<
  FurnitureMaster['muyeTier'],
  { readonly title: string; readonly note: string }
> = {
  净: {
    title: '控制差异',
    note: '精选浅色均匀木理，强调克制、稳定与空间的秩序感，适合明亮极简的日常餐厅。',
  },
  然: {
    title: '接受差异',
    note: '保留天然木材合理的色差、纹理与结疤，让每件木作拥有真实不过度的自然呼吸感。',
  },
  野: {
    title: '放大差异',
    note: '主动呈现长尺度板材的木理走向与触感肌理，让材料的生长痕迹成为空间主角。',
  },
};

const CATEGORY_SURFACE_LABEL: Record<
  Market,
  { readonly table: string; readonly general: string }
> = {
  CN: { table: '桌面材质', general: '主体材质' },
  SG: { table: 'Tabletop', general: 'Material' },
  TH: { table: 'วัสดุหน้าโต๊ะ', general: 'วัสดุหลัก' },
  MY: { table: 'Permukaan meja', general: 'Bahan utama' },
};

const CATEGORY_NAME_ZH: Record<ProductCategory, string> = {
  TABLE: '桌类',
  SIDE_TABLE: '几类',
  CHAIR: '椅类',
  STOOL: '凳类',
  SOFA: '沙发',
  BED: '床架',
  CABINET: '柜架',
  ACCESSORY: '器物软装',
  CUSTOM_DOOR: '定制门',
  CUSTOM_CABINET: '定制柜',
};

/** Full target-market buyer card copy (Chrome stays 100% pure Chinese; inside product card uses true local language!) */
const LOCALIZED_CARD_COPY: Record<
  Market,
  {
    readonly qHeader: string;
    readonly qFit: string;
    readonly qDelivery: string;
    readonly fitCheckCta: string;
    readonly askLabel: string;
    readonly pendingZoneText: string;
    readonly variantsHeader: (count: number) => string;
    readonly userMeasuredBadge: string;
    readonly sampleBadge: (templateLabelZh: string) => string;
    readonly addSizeLabel: string;
    readonly fitWarningUser: (headlineZh: string) => string;
    readonly fitWarningSample: (templateLabelZh: string, headlineZh: string) => string;
    readonly openFitCheckCta: string;
    readonly ctaDirect: (cartons: number, split: boolean, unverified: boolean) => string;
    readonly wholeLabel: string;
    readonly ctaWhole: string;
    readonly ctaCheckZone: string;
    readonly ctaCheckFit: string;
    readonly ctaBlocked: string;
  }
> = {
  CN: {
    qHeader: '下单前确认',
    qFit: '入户条件',
    qDelivery: '配送承诺',
    fitCheckCta: '去测算',
    askLabel: '咨询客服',
    pendingZoneText: '部分地区需按地址核实运费与配送范围',
    variantsHeader: (n) => `可选规格（${n} 档 · 切换同步重算尺寸图与入户）`,
    userMeasuredBadge: '基于你的实测尺寸',
    sampleBadge: (tpl) => `参考示例：${tpl}`,
    addSizeLabel: '待填尺寸',
    fitWarningUser: (headline) => `${headline}，建议在入户测算页确认细项。`,
    fitWarningSample: (tpl, headline) =>
      `按参考示例「${tpl}」测算${headline}，请按你家实际尺寸核验。`,
    openFitCheckCta: '测算门洞、电梯与拐角',
    ctaDirect: (n, split, unverified) =>
      unverified
        ? '查看配送预览（包装待物流实测）'
        : split
          ? `查看演示下单方案（拆腿 ${n} 箱配送）`
          : `查看演示下单方案（${n} 箱配送）`,
    wholeLabel: '整桌裸尺',
    ctaWhole: '查看整桌测算与配送方案',
    ctaCheckZone: '先核实配送区域与运费',
    ctaCheckFit: '先核验入户通道再下单',
    ctaBlocked: '文案与主档存在冲突 · 暂不可下单',
  },
  SG: {
    qHeader: 'Before you order',
    qFit: 'Access check',
    qDelivery: 'Delivery',
    fitCheckCta: 'Measure',
    askLabel: 'Ask',
    pendingZoneText: 'Delivery zone pending confirmation — check postal code before ordering',
    variantsHeader: (n) => `Options (${n} variants · updates drawing & access check)`,
    userMeasuredBadge: 'Based on your measurements',
    sampleBadge: (tpl) =>
      /组屋|HDB/i.test(tpl)
        ? 'Sample: SG HDB profile'
        : /步梯/.test(tpl)
          ? 'Sample: Walk-up stair profile'
          : 'Sample: High-rise lift profile',
    addSizeLabel: 'Add size',
    fitWarningUser: () =>
      'Tight or blocked clearance based on your measurements — review details in Access Check.',
    fitWarningSample: () =>
      'Estimated using a sample building profile — verify with your actual door, lift & corridor sizes.',
    openFitCheckCta: 'Check door, lift & turns',
    ctaDirect: (n, split, unverified) =>
      unverified
        ? 'Preview delivery plan (verify packing)'
        : split
          ? `Preview delivery plan (${n}-carton split)`
          : `Preview delivery plan (${n} ${n === 1 ? 'carton' : 'cartons'})`,
    wholeLabel: 'Assembled, unpacked',
    ctaWhole: 'Preview delivery without disassembly',
    ctaCheckZone: 'Confirm delivery zone first',
    ctaCheckFit: 'Review lift & corridor fit first',
    ctaBlocked: 'Listing blocked by spec mismatch',
  },
  TH: {
    qHeader: 'ตรวจสอบก่อนสั่งซื้อ',
    qFit: 'การขนย้ายเข้าห้อง',
    qDelivery: 'การจัดส่ง',
    fitCheckCta: 'คำนวณทางเข้า',
    askLabel: 'สอบถาม',
    pendingZoneText: 'พื้นที่จัดส่งรอตรวจสอบ กรุณายืนยันเขตพื้นที่และค่าขนส่งก่อนสั่งซื้อ',
    variantsHeader: (n) => `ตัวเลือก (${n} แบบ · อัปเดตแบบและคำนวณทางเข้าอัตโนมัติ)`,
    userMeasuredBadge: 'คำนวณจากขนาดที่คุณวัด',
    sampleBadge: (tpl) =>
      /组屋|HDB/i.test(tpl)
        ? 'ตัวอย่าง: อาคารชุดมาตรฐาน SG'
        : /步梯/.test(tpl)
          ? 'ตัวอย่าง: อาคารบันได'
          : 'ตัวอย่าง: คอนโดลิฟต์โดยสาร',
    addSizeLabel: 'กรอกขนาด',
    fitWarningUser: () =>
      'ระยะผ่านแคบหรือติดขัดตามขนาดที่กรอก กรุณาตรวจรายละเอียดในหน้าคำนวณทางเข้า',
    fitWarningSample: () =>
      'ประเมินจากอาคารตัวอย่าง กรุณาวัดขนาดประตู ลิฟต์ และทางเดินจริงก่อนสั่งซื้อ',
    openFitCheckCta: 'ตรวจประตู ลิฟต์ และมุมทางเดิน',
    ctaDirect: (n, split, unverified) =>
      unverified
        ? 'ดูแผนการจัดส่ง (รอยืนยันขนาดกล่อง)'
        : split
          ? `ดูแผนการจัดส่ง (${n} กล่องแยกขา)`
          : `ดูแผนการจัดส่ง (${n} กล่อง)`,
    wholeLabel: 'ทั้งโต๊ะ ไม่รวมบรรจุภัณฑ์',
    ctaWhole: 'ดูผลการขนย้ายทั้งโต๊ะและแผนจัดส่ง',
    ctaCheckZone: 'ตรวจสอบเขตพื้นที่จัดส่งก่อนสั่งซื้อ',
    ctaCheckFit: 'ตรวจสอบลิฟต์และทางเดินก่อนสั่งซื้อ',
    ctaBlocked: 'ระงับการขายชั่วคราว (ข้อมูลไม่ตรงมาตรฐาน)',
  },
  MY: {
    qHeader: 'Semakan sebelum tempahan',
    qFit: 'Laluan masuk',
    qDelivery: 'Penghantaran',
    fitCheckCta: 'Ukur laluan',
    askLabel: 'Tanya',
    pendingZoneText: 'Zon penghantaran belum disahkan — semak poskod dan caj terlebih dahulu',
    variantsHeader: (n) => `Pilihan (${n} variasi · kemas kini lukisan & laluan masuk)`,
    userMeasuredBadge: 'Mengikut ukuran anda',
    sampleBadge: (tpl) =>
      /组屋|HDB/i.test(tpl)
        ? 'Contoh: profil HDB SG'
        : /步梯/.test(tpl)
          ? 'Contoh: bangunan tangga'
          : 'Contoh: kondominium berlif',
    addSizeLabel: 'Isi saiz',
    fitWarningUser: () =>
      'Kelegaan sempit atau tersekat mengikut ukuran anda — semak butiran di Semakan Laluan.',
    fitWarningSample: () =>
      'Dianggarkan menggunakan profil bangunan contoh — sahkan dengan ukuran pintu & lif sebenar.',
    openFitCheckCta: 'Semak pintu, lif & selekoh',
    ctaDirect: (n, split, unverified) =>
      unverified
        ? 'Lihat pelan penghantaran (sahkan saiz kotak)'
        : split
          ? `Lihat pelan penghantaran (${n} kotak berasingan)`
          : `Lihat pelan penghantaran (${n} kotak)`,
    wholeLabel: 'Meja siap dipasang tanpa bungkusan',
    ctaWhole: 'Lihat laluan meja siap dipasang dan pelan penghantaran',
    ctaCheckZone: 'Semak zon penghantaran dahulu',
    ctaCheckFit: 'Semak saiz lif & koridor dahulu',
    ctaBlocked: 'Penyenaraian disekat (percanggahan spesifikasi)',
  },
};

export const ShowroomView: React.FC<ShowroomViewProps> = ({
  masters,
  master,
  glossary,
  market,
  service,
  listing,
  evaluation,
  evaluations,
  fitSummary,
  onSelectSku,
  onSelectVariant,
  onSelectMarket,
  onOpenFitCheck,
  onOpenCatalogImport,
  onOpenOpsDelivery,
  onOpenOpsFlow,
  onOpenConcierge,
  onUpdateListingPatch,
  onRestoreMarket,
  onApproveCleanEdit,
  onSelectSingaporeStage,
  onLogBuyerQuestion,
}) => {
  const [editingCopy, setEditingCopy] = useState(false);
  const [masterSheetOpen, setMasterSheetOpen] = useState(false);
  const [orderPreviewOpen, setOrderPreviewOpen] = useState(false);
  const [inquiryOpen, setInquiryOpen] = useState(false);
  const [inquiryCategory, setInquiryCategory] = useState<InquiryCategory>('MATERIAL');
  const [inquiryDraft, setInquiryDraft] = useState('');
  const [inquiryHistory, setInquiryHistory] = useState<readonly InquiryRecord[]>([]);

  const openInquiryDrawer = (category: InquiryCategory) => {
    if (onOpenConcierge) {
      const preset =
        category === 'MATERIAL'
          ? '这是实木吗，桌面和桌腿具体是什么材质？'
          : category === 'DELIVERY'
            ? '当前站点怎么配送，能帮我装好吗？'
            : '我家电梯门 85 cm，这款能搬进去吗？';
      onOpenConcierge(preset);
      return;
    }
    setInquiryCategory(category);
    setInquiryDraft('');
    setInquiryOpen(true);
  };

  const handleSubmitInquiry = (rawQuestion?: string) => {
    const text = (rawQuestion ?? inquiryDraft).trim();
    if (!text) return;
    const res = onLogBuyerQuestion(inquiryCategory, text, false);
    setInquiryHistory((prev) => [
      {
        id: `INQ-${Date.now()}-${prev.length}`,
        market,
        category: inquiryCategory,
        questionZh: text,
        replyZh: res.replyZh,
        unresolved: res.unresolved,
        owner: res.owner,
        ticketId: res.ticket?.ticketId ?? null,
      },
      ...prev,
    ]);
    setInquiryDraft('');
  };

  const handleEscalateRecord = (rec: InquiryRecord) => {
    if (rec.ticketId) return;
    const res = onLogBuyerQuestion(rec.category, rec.questionZh, true);
    if (!res.ticket) return;
    setInquiryHistory((prev) =>
      prev.map((item) =>
        item.id === rec.id
          ? { ...item, unresolved: true, owner: res.owner, ticketId: res.ticket!.ticketId }
          : item,
      ),
    );
  };

  const fmtCm = (mm: number) => Math.round(mm / 10);
  const lCm = fmtCm(master.finished.lengthMm);
  const wCm = fmtCm(master.finished.widthMm);
  const hCm = fmtCm(master.finished.heightMm);
  const isRound = master.shape === 'ROUND' || master.shape === 'CYLINDRICAL';
  const diamCm = isRound ? fmtCm(master.diameterMm ?? master.finished.lengthMm) : null;
  const dimSummaryText = diamCm ? `Φ${diamCm} × ${hCm} cm` : `${lCm} × ${wCm} × ${hCm} cm`;

  const [visualMode, setVisualMode] = useState<'PHOTO' | 'BLUEPRINT'>('PHOTO');
  const [photoLoadFailed, setPhotoLoadFailed] = useState(false);

  useEffect(() => {
    setVisualMode('PHOTO');
    setPhotoLoadFailed(false);
  }, [master.sku, master.heroImage]);

  const category: ProductCategory = master.category ?? 'TABLE';
  const isTableCategory = category === 'TABLE' || category === 'SIDE_TABLE';
  const isSplitCarton = master.detachableLegs && master.cartons.length > 1;
  const measuringWhole = isSplitCarton && fitSummary.carryMode === 'WHOLE_TABLE';
  const missingBox = master.packagingStatus === 'MISSING';
  const isPackagingUnverified =
    master.packagingStatus !== undefined && master.packagingStatus !== 'VERIFIED';
  const packagingLabel = missingBox
    ? '外箱尺寸待补测'
    : isPackagingUnverified
      ? `估测 ${master.cartons.length} 箱（待实测）`
      : isSplitCarton
        ? `拆腿 ${master.cartons.length} 箱`
        : `共 ${master.cartons.length} 箱`;
  const isTierMissing = Boolean(master.catalogAuditFlags?.some((f) => f.code === 'TIER-MISSING'));
  const hasDedicatedPhoto =
    !photoLoadFailed &&
    Boolean(master.heroImage) &&
    (master.sku === 'MY-DT-140' ||
      master.sku.startsWith('MY-CUST') ||
      master.heroImage !== '/assets/table-140.webp');
  const isCatalogPhoto = hasDedicatedPhoto && master.sourceSlide != null;
  const showPhotoView = hasDedicatedPhoto && visualMode === 'PHOTO';

  const catalogBlockFlags = (master.catalogAuditFlags ?? []).filter((f) => f.severity === 'BLOCK');
  const catalogWarnFlags = (master.catalogAuditFlags ?? []).filter((f) => f.severity === 'WARN');

  const blockIssues = evaluation.issues.filter((i) => i.severity === 'BLOCK');
  const warnIssues = evaluation.issues.filter((i) => i.severity === 'WARN');

  const titleIssue = blockIssues.find((i) => i.field === 'title');
  const specIssue = blockIssues.find((i) => i.field === 'specText');
  const hintIssue = blockIssues.find(
    (i) => i.field === 'purchaseHint' || i.field === 'service',
  );

  const localCopy = LOCALIZED_CARD_COPY[market];
  const surfaceRowLabel = isTableCategory
    ? CATEGORY_SURFACE_LABEL[market].table
    : CATEGORY_SURFACE_LABEL[market].general;
  const tierInfo = TIER_DESCRIPTION[master.muyeTier];
  const primaryMaterial =
    master.materials.find((m) => m.partId === 'TOP' && m.layer !== 'CORE') ??
    master.materials.find((m) => m.layer !== 'CORE') ??
    master.materials[0];
  const topTerm = primaryMaterial ? glossaryTerm(primaryMaterial, glossary) : undefined;
  const dynamicSurfaceAnswer = (() => {
    const langKey = ({ CN: 'zh', SG: 'en', TH: 'th', MY: 'ms' } as const)[market];
    const termLabel = topTerm?.[langKey];
    if (!primaryMaterial || primaryMaterial.construction === 'UNKNOWN') {
      if (master.rawMaterialText) {
        return market === 'CN'
          ? `原册记「${master.rawMaterialText}」（待主创补录受控材质）`
          : `Catalog note "${master.rawMaterialText}" (pending verification)`;
      }
      return market === 'CN' ? '原册缺失材质记录（待主创补录）' : 'Material missing in source catalog';
    }
    if (primaryMaterial.construction === 'WOOD_VENEER') {
      const label =
        termLabel ?? ({ CN: '木贴面', SG: 'Wood Veneer', TH: 'ไม้วีเนียร์', MY: 'Venir Kayu' }[market]);
      return market === 'CN'
        ? `${label}（非整板实木）`
        : market === 'SG'
          ? `${label} (not full solid wood)`
          : market === 'TH'
            ? `${label} (ไม่ใช่ไม้จริงทั้งแผ่น)`
            : `${label} (bukan kayu padu penuh)`;
    }
    if (primaryMaterial.construction === 'SOLID_WOOD') {
      if (primaryMaterial.species === 'UNKNOWN') {
        return market === 'CN'
          ? '实木（原册未标明具体木种，待主创补录）'
          : market === 'SG'
            ? 'Solid wood (exact timber species pending confirmation)'
            : market === 'TH'
              ? 'ไม้จริง (รอยืนยันชนิดไม้จากฝ่ายออกแบบ)'
              : 'Kayu padu (spesies kayu belum disahkan)';
      }
      const label =
        termLabel ?? ({ CN: '实木', SG: 'Solid Wood', TH: 'ไม้จริง', MY: 'Kayu Padu' }[market]);
      const fromCatalog = Boolean(master.sourceSlide);
      return market === 'CN'
        ? `${label}（${fromCatalog ? '原册记录' : '已核对主档用料'}）`
        : market === 'SG'
          ? `${label} (${fromCatalog ? 'per catalog record' : 'verified in master spec'})`
          : market === 'TH'
            ? `${label} (${fromCatalog ? 'ตามแคตตาล็อก' : 'ยืนยันตามข้อมูลหลัก'})`
            : `${label} (${fromCatalog ? 'mengikut katalog' : 'disahkan dalam spesifikasi induk'})`;
    }
    if (termLabel) return termLabel;
    if (master.rawMaterialText && market === 'CN') return `${master.rawMaterialText}（以主档为准）`;
    return market === 'CN'
      ? '复合/非木质结构（以主档为准）'
      : 'Composite / non-timber construction (per master spec)';
  })();

  const isComplianceBlocked = !evaluation.publishAllowed;
  const isRouteUnknown = fitSummary.status === 'UNKNOWN';
  const isRouteBlocked =
    fitSummary.status === 'BLOCKED' || fitSummary.status === 'REVIEW';
  const isRouteTight = fitSummary.status === 'TIGHT';

  const fitStatusTone =
    fitSummary.status === 'BLOCKED'
      ? 'text-[#B8352B]'
      : fitSummary.status === 'REVIEW' || fitSummary.status === 'TIGHT'
        ? 'text-[#9A5B13]'
        : fitSummary.status === 'PASS'
          ? 'text-[#23533A]'
          : 'text-[#5C5E55]';

  const fitMarginBadge =
    fitSummary.marginCm === null
      ? localCopy.addSizeLabel
      : fitSummary.marginCm >= 0
        ? `+${fitSummary.marginCm.toFixed(1)} cm`
        : `−${Math.abs(fitSummary.marginCm).toFixed(1)} cm`;

  const localizedFitAnswer = (() => {
    const mStr = fitMarginBadge;

    const cartonUnitEn = master.cartons.length === 1 ? 'carton' : 'cartons';
    if (market === 'SG') {
      if (fitSummary.status === 'BLOCKED') return `Blocked (${mStr}) — verify corridor or lift dimensions`;
      if (fitSummary.status === 'REVIEW') return 'Needs manual confirmation on narrow turning/lift clearances';
      if (fitSummary.status === 'TIGHT') return `Tight clearance (${mStr}) — double-check narrowest door & lift`;
      if (fitSummary.status === 'PASS') {
        if (measuringWhole) return `Clearance ${mStr}`;
        if (isPackagingUnverified) return `${missingBox ? 'Unpacked' : 'Estimated carton'} clearance ${mStr}. Verify packed dimensions.`;
        return isSplitCarton
          ? `Fits (${mStr}) in ${master.cartons.length} split cartons`
          : `Fits (${mStr}) in ${master.cartons.length} ${cartonUnitEn}`;
      }
      return 'Enter your door & lift measurements to verify';
    }
    if (market === 'TH') {
      if (fitSummary.status === 'BLOCKED') return `ติดขัด (${mStr}) — ควรตรวจขนาดลิฟต์หรือทางเดินก่อนสั่งซื้อ`;
      if (fitSummary.status === 'REVIEW') return 'ควรตรวจสอบระยะหมุนและลิฟต์หน้างานเพิ่มเติม';
      if (fitSummary.status === 'TIGHT') return `ระยะผ่านค่อนข้างแคบ (${mStr}) — แนะนำวัดซ้ำก่อนส่ง`;
      if (fitSummary.status === 'PASS') {
        if (measuringWhole) return `ระยะเผื่อ ${mStr}`;
        if (isPackagingUnverified) return `${missingBox ? 'ไม่รวมกล่อง' : 'ขนาดกล่องโดยประมาณ'} ระยะเผื่อ ${mStr} โปรดวัดกล่องจริง`;
        return isSplitCarton
          ? `เข้าพื้นที่ได้ (${mStr}) แบบแยกขา ${master.cartons.length} กล่อง`
          : `เข้าพื้นที่ได้ (${mStr}) ${master.cartons.length} กล่อง`;
      }
      return 'กรุณากรอกขนาดประตูและลิฟต์เพื่อตรวจสอบ';
    }
    if (market === 'MY') {
      if (fitSummary.status === 'BLOCKED') return `Sekatan laluan (${mStr}) — semak saiz lif atau koridor dahulu`;
      if (fitSummary.status === 'REVIEW') return 'Perlu semakan tapak bagi ruang pusingan & lif';
      if (fitSummary.status === 'TIGHT') return `Ruang agak sempit (${mStr}) — sahkan ukuran paling sempit`;
      if (fitSummary.status === 'PASS') {
        if (measuringWhole) return `Kelegaan ${mStr}`;
        if (isPackagingUnverified) return `${missingBox ? 'Tanpa kotak' : 'Saiz kotak anggaran'}, kelegaan ${mStr}. Sahkan saiz kotak sebenar.`;
        return isSplitCarton
          ? `Boleh masuk (${mStr}) dalam ${master.cartons.length} kotak berasingan`
          : `Boleh masuk (${mStr}) dalam ${master.cartons.length} kotak`;
      }
      return 'Masukkan ukuran pintu & lif anda untuk semakan';
    }
    // CN
    if (fitSummary.status === 'BLOCKED') {
      return `${fitSummary.bottleneckLabelZh ?? '通道'}受阻（${mStr}），需实测复核`;
    }
    if (fitSummary.status === 'REVIEW') {
      return `${fitSummary.bottleneckLabelZh ?? '通道'}待复核，建议测实尺确认`;
    }
    if (fitSummary.status === 'TIGHT') {
      return `余量偏紧（${mStr}），发货前建议二次复核`;
    }
    if (fitSummary.status === 'PASS') {
      if (measuringWhole) return `预计余量 ${mStr}，未计包装`;
      if (isPackagingUnverified) return `${missingBox ? '成品裸尺' : '估测外箱'}余量 ${mStr}，发货前须实测外箱`;
      return isSplitCarton
        ? `拆腿 ${master.cartons.length} 箱可入户（余量 ${mStr}）`
        : `${master.cartons.length} 箱可入户（余量 ${mStr}）`;
    }
    return '填写门洞与通道最窄尺寸即可实时测算';
  })();

  const safeConsumerDeliveryText = evaluation.requiresZoneInquiry
    ? localCopy.pendingZoneText
    : listing.purchaseHint;
  const sgZoneAPaidInstall = hasSingaporeZoneAPaidInstall(service);

  const primaryCtaLabel = isComplianceBlocked
    ? localCopy.ctaBlocked
    : evaluation.requiresZoneInquiry
      ? localCopy.ctaCheckZone
      : isRouteBlocked || isRouteUnknown
        ? localCopy.ctaCheckFit
        : measuringWhole
          ? localCopy.ctaWhole
          : localCopy.ctaDirect(master.cartons.length, isSplitCarton, isPackagingUnverified);

  const handlePrimaryCtaClick = () => {
    if (isComplianceBlocked) return;
    if (evaluation.requiresZoneInquiry) {
      onOpenOpsDelivery();
      return;
    }
    if (isRouteBlocked || isRouteUnknown) {
      onOpenFitCheck();
      return;
    }
    setOrderPreviewOpen(true);
  };

  return (
    <main
      role="tabpanel"
      aria-label="商品展厅"
      className="min-w-0 flex-1 bg-[#F3F0E8] px-4 pt-5 pb-14 sm:px-6 lg:px-10 lg:pt-7"
    >
      <div className="mx-auto max-w-[1120px]">
        {/* Top Clean Switcher Row: Product Selection / Client Import + 4-Market Switcher */}
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-[#D6D0C3] pb-3.5">
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="商品主档切换">
            <CatalogPicker
              masters={masters}
              activeMaster={master}
              onSelectSku={onSelectSku}
            />

            <Button variant="secondary" size="sm" onClick={onOpenCatalogImport}>
              <FolderUp className="h-3.5 w-3.5 text-[#7C5D43]" aria-hidden="true" />
              <span>导入客户资料</span>
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <SegmentedControl
              ariaLabel="切换销售国家站点"
              value={market}
              onValueChange={onSelectMarket}
              size="sm"
              options={MARKETS.map((mkt) => ({
                value: mkt,
                label: (
                  <span className="inline-flex items-center gap-1.5">
                    <span>{MARKET_TAB_LABEL[mkt]}</span>
                    <span
                      aria-hidden="true"
                      className={`inline-block size-1.5 rounded-full ${
                        !evaluations[mkt].publishAllowed
                          ? 'bg-[#B8352B]'
                          : evaluations[mkt].requiresZoneInquiry
                            ? 'bg-[#9A5B13]'
                            : 'bg-[#23533A]'
                      }`}
                    />
                  </span>
                ),
              }))}
            />

            <Button
              variant="secondary"
              size="sm"
              onClick={() => setMasterSheetOpen(true)}
            >
              <FileText className="h-3.5 w-3.5 text-[#7C5D43]" aria-hidden="true" />
              <span>查看用料与主档依据</span>
            </Button>
          </div>
        </div>

        {/* Hard Compliance Block Alert Banner */}
        {blockIssues.length > 0 && (
          <div
            role="alert"
            className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-card)] border border-[#B8352B]/60 bg-[#FDF2F0] px-4 py-3"
          >
            <div className="flex items-start gap-2 text-[13px]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#B8352B]" aria-hidden="true" />
              <div>
                <span className="font-semibold text-[#B8352B]">
                  当前站点已阻断上架（{blockIssues.length} 项与主档冲突）：
                </span>
                <span className="ml-1 text-[#1F211C]">
                  {Array.from(new Set(blockIssues.map((i) =>
                    `${i.messageZh}（退回${ROLE_NAME_ZH[i.owner]}）`,
                  ))).join('；')}
                </span>
              </div>
            </div>
            <Button variant="danger" size="sm" onClick={onRestoreMarket}>
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>恢复主档值</span>
            </Button>
          </div>
        )}

        {/* Stale Stamp Re-Review Banner */}
        {blockIssues.length === 0 && !evaluation.publishAllowed && warnIssues.length > 0 && (
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-card)] border border-[#9A5B13]/50 bg-[#FBF4E6] px-4 py-2.5">
            <span className="text-[13px] text-[#1F211C]">
              文案已更新且与主档零冲突，确认无误后可重新生效。
            </span>
            <Button variant="primary" size="sm" onClick={onApproveCleanEdit}>
              确认生效
            </Button>
          </div>
        )}

        {/* Source Catalog Intake Audit Notice (Shown for imported client catalog items with source issues) */}
        {(catalogBlockFlags.length > 0 || catalogWarnFlags.length > 0) && (
          <div
            className={`mb-5 rounded-[var(--radius-card)] border px-4 py-3 text-[12.5px] ${
              catalogBlockFlags.length > 0
                ? 'border-[#B8352B]/45 bg-[#FDF5F3]'
                : 'border-[#9A5B13]/40 bg-[#FBF4E6]'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-semibold text-[#1F211C]">
                <AlertTriangle
                  className={`h-4 w-4 shrink-0 ${
                    catalogBlockFlags.length > 0 ? 'text-[#B8352B]' : 'text-[#9A5B13]'
                  }`}
                  aria-hidden="true"
                />
                <span>
                  原册入库体检（{master.evidenceDoc}）：检出{' '}
                  {catalogBlockFlags.length > 0 ? `${catalogBlockFlags.length} 项阻断错漏` : ''}
                  {catalogBlockFlags.length > 0 && catalogWarnFlags.length > 0 ? '、' : ''}
                  {catalogWarnFlags.length > 0 ? `${catalogWarnFlags.length} 项待补核` : ''}
                </span>
              </div>
              {master.rawMaterialText && (
                <span className="text-[11.5px] text-[#5C5E55]">
                  原册标注：{master.rawMaterialText}
                </span>
              )}
            </div>
            <ul className="mt-1.5 mb-0 space-y-1 pl-5 text-[12px] text-[#3F4139]">
              {[...catalogBlockFlags, ...catalogWarnFlags].map((flag, idx) => (
                <li key={`${flag.code}-${idx}`}>
                  <span
                    className={`font-mono-tech mr-1.5 font-semibold ${
                      flag.severity === 'BLOCK' ? 'text-[#B8352B]' : 'text-[#9A5B13]'
                    }`}
                  >
                    [{flag.code}]
                  </span>
                  <span>{flag.messageZh}</span>
                  <span className="ml-1 text-[#6B6B63]">（归口：{ROLE_NAME_ZH[flag.owner]}）</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* MUYE Full-Width Editorial Gallery Split (Photo for verified showcase; Blueprint Plate for imported catalog SKUs) */}
        <div className="grid grid-cols-1 gap-7 lg:grid-cols-12 lg:gap-10">
          {/* Left: Natural-Light Photograph or True-Scale Engineering Blueprint Plate */}
          <div className="lg:col-span-7">
            <figure className="m-0">
              {showPhotoView && !isCatalogPhoto ? (
                <div className="relative overflow-hidden rounded-[var(--radius-card)] border border-[#D6D0C3] bg-[#E8E3D8] shadow-[var(--shadow-xs)]">
                  <img
                    src={master.heroImage}
                    alt={listing.title}
                    onError={() => setPhotoLoadFailed(true)}
                    className="block h-[250px] w-full object-cover sm:h-[360px] lg:h-[430px]"
                  />
                  <div className="absolute top-3 right-3 inline-flex rounded-full border border-[#D6D0C3]/90 bg-[#FFFDF7]/92 p-0.5 text-[11.5px] shadow-xs backdrop-blur-xs">
                    <button
                      type="button"
                      onClick={() => setVisualMode('PHOTO')}
                      className="cursor-pointer rounded-full bg-[#1F2A22] px-2.5 py-0.5 font-semibold text-[#FFFDF7]"
                    >
                      实拍图
                    </button>
                    <button
                      type="button"
                      onClick={() => setVisualMode('BLUEPRINT')}
                      className="cursor-pointer rounded-full px-2.5 py-0.5 font-medium text-[#4F5249] hover:text-[#1F211C]"
                    >
                      工程图签
                    </button>
                  </div>
                </div>
              ) : (
                <div className="overflow-hidden rounded-[var(--radius-card)] border border-[#D6D0C3] bg-[#FFFDF7] shadow-[var(--shadow-xs)]">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5DFD2] bg-[#FAF7F0] px-4 py-2.5 text-[12px]">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-[#1F211C]">
                        {master.seriesNameZh ?? CATEGORY_NAME_ZH[category]}
                      </span>
                      <span className="font-mono-tech text-[#7C5D43]">{master.sku}</span>
                      {master.sourceSlide && (
                        <span className="font-mono-tech rounded bg-[#EFEAE0] px-1.5 py-0.5 text-[11px] text-[#5C5E55]">
                          S{String(master.sourceSlide).padStart(3, '0')}
                          {master.sourcePrintedPage ? ` · ${master.sourcePrintedPage}` : ''}
                        </span>
                      )}
                      {master.isFeatured && (
                        <Badge tone="warn" className="text-[11px]">
                          <Star className="h-3 w-3 fill-[#9A5B13]" aria-hidden="true" />
                          <span>主推</span>
                        </Badge>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      {hasDedicatedPhoto ? (
                        <div className="inline-flex rounded-full border border-[#D6D0C3] bg-[#FFFDF7] p-0.5 text-[11.5px]">
                          <button
                            type="button"
                            onClick={() => setVisualMode('PHOTO')}
                            className={`cursor-pointer rounded-full px-2.5 py-0.5 transition-colors ${
                              showPhotoView
                                ? 'bg-[#1F2A22] font-semibold text-[#FFFDF7]'
                                : 'font-medium text-[#5C5E55] hover:text-[#1F211C]'
                            }`}
                          >
                            原册实拍
                          </button>
                          <button
                            type="button"
                            onClick={() => setVisualMode('BLUEPRINT')}
                            className={`cursor-pointer rounded-full px-2.5 py-0.5 transition-colors ${
                              !showPhotoView
                                ? 'bg-[#1F2A22] font-semibold text-[#FFFDF7]'
                                : 'font-medium text-[#5C5E55] hover:text-[#1F211C]'
                            }`}
                          >
                            工程图签
                          </button>
                        </div>
                      ) : (
                        <Badge tone={isPackagingUnverified ? 'warn' : 'neutral'}>
                          {isPackagingUnverified ? '工程图签 · 包装待实测' : '工程图签 · 按实比例绘制'}
                        </Badge>
                      )}
                    </div>
                  </div>

                  {showPhotoView ? (
                    <div className="relative flex h-[270px] items-center justify-center bg-[#FAF8F3] p-4 sm:h-[360px] lg:h-[400px]">
                      <img
                        src={master.heroImage}
                        alt={`${master.designNameZh} 原册实拍图`}
                        onError={() => setPhotoLoadFailed(true)}
                        className="max-h-full max-w-full rounded-[4px] object-contain"
                      />
                      <span className="pointer-events-none absolute right-3 bottom-2.5 rounded border border-[#E5DFD2] bg-[#FFFDF7]/92 px-2 py-0.5 text-[11px] text-[#6B6B63]">
                        沐野 2026-11 原册实拍 · 点右上角可切三视图
                      </span>
                    </div>
                  ) : (
                    <div className="px-4 py-5 sm:px-6">
                      <SpecSheetPreviewSvg
                        master={master}
                        specImage={listing.specImage}
                        heroMode
                      />
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E5DFD2] bg-[#FAF7F0] px-4 py-2.5 text-[12px] text-[#5C5E55]">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {master.colorsZh && master.colorsZh.length > 0 ? (
                        master.colorsZh.map((color) => (
                          <span
                            key={color}
                            className="rounded border border-[#DFD9CC] bg-[#FFFDF7] px-2 py-0.5 text-[11.5px] text-[#3F4139]"
                          >
                            {color}
                          </span>
                        ))
                      ) : (
                        <span>原册未附色板</span>
                      )}
                      {master.seatHeightMm && (
                        <span className="font-mono-tech rounded border border-[#DFD9CC] bg-[#FFFDF7] px-2 py-0.5 text-[11.5px] text-[#7C5D43]">
                          座高 {fmtCm(master.seatHeightMm)} cm
                        </span>
                      )}
                    </div>
                    {master.rawDimensionsText && (
                      <span className="font-mono-tech text-[11.5px] text-[#6B6B63]">
                        原册尺寸：{master.rawDimensionsText}
                      </span>
                    )}
                  </div>
                </div>
              )}
              <figcaption className="mt-2.5 flex flex-wrap items-baseline justify-between gap-2 text-[12.5px] text-[#5C5E55]">
                <span>
                  {isTierMissing ? (
                    <span>原册未标注分级 · {master.spaceSceneZh}</span>
                  ) : (
                    <>
                      沐野「
                      <strong className="font-serif-muye font-semibold text-[#1F211C]">
                        {master.muyeTier}
                      </strong>
                      」· {master.spaceSceneZh}
                    </>
                  )}
                </span>
                <span className="font-mono-tech text-[#7C5D43]">
                  成品 {dimSummaryText} · {packagingLabel}
                </span>
              </figcaption>
            </figure>
          </div>

          {/* Right: Localized Buyer Buy Box (Zero single-line truncation on commitments!) */}
          <div className="flex flex-col justify-between lg:col-span-5">
            <div>
              {/* Title + Inline Edit Test */}
              <div
                className={
                  titleIssue
                    ? 'rounded-[var(--radius-lg)] border border-[#B8352B]/70 bg-[#FDF2F0] p-2.5'
                    : ''
                }
              >
                <div className="flex items-start justify-between gap-2">
                  {editingCopy ? (
                    <input
                      type="text"
                      aria-label="编辑商品标题"
                      value={listing.title}
                      onChange={(e) => onUpdateListingPatch({ title: e.target.value })}
                      className="w-full rounded-[var(--radius-md)] border border-[#7C5D43] bg-[#FFFDF7] px-2.5 py-1.5 text-[16px] font-semibold text-[#1F211C]"
                    />
                  ) : (
                    <h1 className="font-serif-muye m-0 text-[24px] leading-[1.32] font-semibold text-[#1F211C] sm:text-[27px]">
                      {listing.title}
                    </h1>
                  )}
                  <Button
                    variant={editingCopy ? 'secondary' : 'ghost'}
                    size="xs"
                    onClick={() => setEditingCopy((e) => !e)}
                    title="在线试改文案并触发实时核验"
                    className="mt-0.5 text-[#6B6B63]"
                  >
                    <Edit3 className="h-3 w-3" aria-hidden="true" />
                    <span>{editingCopy ? '完成' : '改字测试'}</span>
                  </Button>
                </div>
                {titleIssue && (
                  <div className="mt-1.5 text-[12px] font-medium text-[#B8352B]">
                    {titleIssue.messageZh}（退回{ROLE_NAME_ZH[titleIssue.owner]}）
                  </div>
                )}
              </div>

              {/* Price */}
              <div className="font-mono-tech mt-2.5 text-[24px] font-semibold text-[#1F211C]">
                {localizePriceDisplay(service.priceDisplay, market)}
              </div>

              {/* Multi-Variant Selector (Shown when imported SKU has multiple sizes/materials) */}
              {master.variants && master.variants.length > 1 && (
                <div className="mt-3 space-y-1.5">
                  <div className="text-[12px] font-medium text-[#5C5E55]">
                    {localCopy.variantsHeader(master.variants.length)}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {master.variants.map((v) => {
                      const active = v.id === master.activeVariantId;
                      return (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() => onSelectVariant(v.id)}
                          className={`btn-press cursor-pointer rounded-[var(--radius-md)] border px-2.5 py-1 text-left text-[12px] transition-colors ${
                            active
                              ? 'border-[#1F2A22] bg-[#1F2A22] font-semibold text-[#FFFDF7]'
                              : 'border-[#D6D0C3] bg-[#FFFDF7] text-[#3F4139] hover:border-[#7C5D43]'
                          }`}
                        >
                          <span className="font-mono-tech">
                            {formatLocalizedVariantLabel(v, market, glossary)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Spec Text (Full wrap, no truncation) */}
              <div
                className={`mt-1 ${
                  specIssue
                    ? 'rounded-[var(--radius-lg)] border border-[#B8352B]/70 bg-[#FDF2F0] p-2'
                    : ''
                }`}
              >
                {editingCopy ? (
                  <input
                    type="text"
                    aria-label="编辑规格说明"
                    value={listing.specText}
                    onChange={(e) => onUpdateListingPatch({ specText: e.target.value })}
                    className="font-mono-tech w-full rounded-[var(--radius-md)] border border-[#7C5D43] bg-[#FFFDF7] px-2.5 py-1 text-[16px] text-[#1F211C] sm:text-[13px]"
                  />
                ) : (
                  <div className="font-mono-tech text-[13.5px] leading-relaxed text-[#5C5E55]">
                    {listing.specText}
                  </div>
                )}
                {specIssue && (
                  <div className="mt-1 text-[12px] font-medium text-[#B8352B]">
                    {specIssue.messageZh}
                  </div>
                )}
              </div>

              {/* Buyer Pre-Order Verification Rows (Full 2-3 line wrap, ZERO truncate!) */}
              <div className="mt-5 border-t border-[#D6D0C3] pt-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-serif-muye text-[15px] font-semibold text-[#1F211C]">
                    {localCopy.qHeader}
                  </span>
                  <Badge tone={fitSummary.hasUserMeasurements ? 'pass' : 'neutral'}>
                    {fitSummary.hasUserMeasurements
                      ? localCopy.userMeasuredBadge
                      : localCopy.sampleBadge(fitSummary.templateLabelZh)}
                  </Badge>
                </div>

                <div className="mt-2.5 divide-y divide-[#DFD9CC] border-y border-[#DFD9CC] text-[13px]">
                  {/* Fit row */}
                  <div className="flex items-start justify-between gap-3 py-2.5">
                    <span className="w-[98px] shrink-0 pt-0.5 font-medium text-[#1F211C]">
                      {localCopy.qFit}
                    </span>
                    <span className={`min-w-0 flex-1 leading-snug font-medium ${fitStatusTone}`}>
                      {measuringWhole && `${localCopy.wholeLabel} · `}{localizedFitAnswer}
                    </span>
                    <button
                      type="button"
                      onClick={onOpenFitCheck}
                      className="inline-flex min-h-[28px] shrink-0 cursor-pointer items-center gap-0.5 rounded-[var(--radius-sm)] px-1.5 text-[12.5px] font-semibold text-[#7C5D43] hover:bg-[#7C5D43]/10 hover:text-[#1F2A22]"
                    >
                      <span>{localCopy.fitCheckCta}</span>
                      <ArrowRight className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </div>

                  {/* Surface material row */}
                  <div className="flex items-start justify-between gap-3 py-2.5">
                    <span className="w-[98px] shrink-0 pt-0.5 font-medium text-[#1F211C]">
                      {surfaceRowLabel}
                    </span>
                    <span className="min-w-0 flex-1 leading-snug text-[#5C5E55]">
                      {dynamicSurfaceAnswer}
                    </span>
                    <button
                      type="button"
                      onClick={() => openInquiryDrawer('MATERIAL')}
                      className="min-h-[28px] shrink-0 cursor-pointer rounded-[var(--radius-sm)] px-1.5 text-[12.5px] text-[#6B6B63] hover:bg-[#1F211C]/[0.05] hover:text-[#1F211C]"
                    >
                      {localCopy.askLabel}
                    </button>
                  </div>

                  {/* Delivery row */}
                  <div
                    className={`py-2.5 ${
                      hintIssue
                        ? 'rounded-[var(--radius-md)] bg-[#FDF2F0] px-2 ring-1 ring-[#B8352B]/70'
                        : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <span className="w-[98px] shrink-0 pt-0.5 font-medium text-[#1F211C]">
                        {localCopy.qDelivery}
                      </span>
                      {editingCopy ? (
                        <input
                          type="text"
                          aria-label="编辑配送提示"
                          value={listing.purchaseHint}
                          onChange={(e) => onUpdateListingPatch({ purchaseHint: e.target.value })}
                          className="min-w-0 flex-1 rounded-[var(--radius-md)] border border-[#7C5D43] bg-[#FFFDF7] px-2 py-1 text-[16px] text-[#1F211C] sm:text-[13px]"
                        />
                      ) : (
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="leading-snug text-[#5C5E55]">
                            {safeConsumerDeliveryText}
                          </div>
                          {market === 'SG' && (
                            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                              {sgZoneAPaidInstall ? (
                                <>
                                  <Badge
                                    tone="pass"
                                    className="max-w-full whitespace-normal text-[11px] font-medium"
                                  >
                                    送至楼下，示例邮区 A 可预约付费安装
                                  </Badge>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onSelectSingaporeStage('STAGE_1_DOWNSTAIRS_ONLY')
                                    }
                                    className="cursor-pointer text-[11.5px] font-medium text-[#6B6B63] underline underline-offset-2 hover:text-[#1F211C]"
                                  >
                                    切回首版（不含安装）
                                  </button>
                                </>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onSelectSingaporeStage('STAGE_2_ZONE_A_PAID_INSTALL')
                                  }
                                  className="btn-press inline-flex max-w-full cursor-pointer items-center gap-1 rounded-[var(--radius-sm)] border border-[#D6D0C3] bg-[#FAF7F0] px-2 py-1 text-left text-[11.5px] leading-snug font-medium whitespace-normal text-[#23533A] transition-colors hover:border-[#23533A]/50 hover:bg-[#EDF4EF]"
                                >
                                  <span>切换第二版：送至楼下，示例邮区 A 可预约付费安装</span>
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => openInquiryDrawer('DELIVERY')}
                        className="min-h-[28px] shrink-0 cursor-pointer rounded-[var(--radius-sm)] px-1.5 text-[12.5px] text-[#6B6B63] hover:bg-[#1F211C]/[0.05] hover:text-[#1F211C]"
                      >
                        {localCopy.askLabel}
                      </button>
                    </div>
                    {hintIssue && (
                      <div className="mt-1.5 text-[12px] font-medium text-[#B8352B]">
                        {hintIssue.messageZh}
                        {evaluation.requiresZoneInquiry ? '（买家端已屏蔽包邮字样）' : ''}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Action Hierarchy: L1 Primary CTA + L2 Direct Jump to Fit Check */}
            <div className="mt-5 flex flex-col gap-2.5">
              {!isComplianceBlocked && (isRouteBlocked || isRouteTight) && (
                <div className="flex items-start gap-1.5 text-[12.5px] font-medium text-[#9A5B13]">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    {fitSummary.hasUserMeasurements
                      ? localCopy.fitWarningUser(fitSummary.headlineZh)
                      : localCopy.fitWarningSample(fitSummary.templateLabelZh, fitSummary.headlineZh)}
                  </span>
                </div>
              )}

              <Button
                variant={isComplianceBlocked ? 'danger' : 'primary'}
                size="lg"
                disabled={isComplianceBlocked}
                onClick={handlePrimaryCtaClick}
                className="w-full whitespace-normal py-2"
              >
                {primaryCtaLabel}
              </Button>

              <Button
                variant="secondary"
                size="lg"
                onClick={onOpenFitCheck}
                className="w-full justify-between px-4"
              >
                <span className="inline-flex min-w-0 items-center gap-2 py-2 text-left whitespace-normal">
                  <Compass className="h-4 w-4 shrink-0 text-[#7C5D43]" aria-hidden="true" />
                  <span>{localCopy.openFitCheckCta}</span>
                </span>
                <span
                  className={`font-mono-tech inline-flex shrink-0 items-center gap-1 font-semibold ${fitStatusTone}`}
                >
                  <span>{fitMarginBadge}</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
              </Button>
            </div>
          </div>
        </div>

        {/* MUYE Editorial Craft Strip */}
        <section
          aria-label="木作材系与空间尺度说明"
          className="mt-9 grid grid-cols-1 gap-5 border-t border-[#D6D0C3] pt-6 sm:grid-cols-3 sm:gap-0 sm:divide-x sm:divide-[#D6D0C3]"
        >
          <div className="sm:pr-6">
            {isTierMissing ? (
              <>
                <div className="flex items-baseline gap-2.5">
                  <span className="font-serif-muye text-[20px] leading-none font-medium text-[#5C5E55]">
                    未标注分级
                  </span>
                  <span className="text-[12.5px] font-medium text-[#7C5D43]">
                    {CATEGORY_NAME_ZH[category]}
                  </span>
                </div>
                <p className="mt-2 mb-0 text-[13px] leading-relaxed text-[#5C5E55]">
                  原册未写明该款「净 / 然 / 野」归属，系统保持克制不虚构分级，待商品主创补充确认。
                </p>
              </>
            ) : (
              <>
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
                  {master.naturalDisclosureRequired
                    ? ' 下单前须告知买家天然色差、木纹与结疤属正常现象。'
                    : ''}
                </p>
              </>
            )}
          </div>

          <div className="sm:px-6">
            {category === 'TABLE' &&
            Math.max(lCm, wCm) >= 100 &&
            !/边桌|茶桌|梳妆|书桌|条桌/.test(master.designNameZh) ? (
              <>
                <h2 className="font-serif-muye m-0 text-[15px] font-semibold text-[#1F211C]">
                  餐厅建议落位空间
                </h2>
                <div className="font-mono-tech mt-1.5 text-[18px] font-semibold text-[#1F211C]">
                  {diamCm
                    ? `≥ Φ${diamCm + 160} cm`
                    : `≥ ${lCm + 160} × ${wCm + 160} cm`}
                </div>
                <p className="mt-1 mb-0 text-[13px] leading-relaxed text-[#5C5E55]">
                  四周各预留 80 cm 抽椅与通行净距。{master.careNotesZh}
                </p>
              </>
            ) : (
              <>
                <h2 className="font-serif-muye m-0 text-[15px] font-semibold text-[#1F211C]">
                  成品尺度与养护说明
                </h2>
                <div className="font-mono-tech mt-1.5 text-[18px] font-semibold text-[#1F211C]">
                  {dimSummaryText}
                  {master.seatHeightMm ? ` · 座高 ${fmtCm(master.seatHeightMm)} cm` : ''}
                </div>
                <p className="mt-1 mb-0 text-[13px] leading-relaxed text-[#5C5E55]">
                  {master.careNotesZh}
                </p>
              </>
            )}
          </div>

          <div className="sm:pl-6">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <h2 className="font-serif-muye m-0 text-[15px] font-semibold text-[#1F211C]">
                {isSplitCarton ? '分箱与拆腿规格' : '运输包装规格'}
              </h2>
              {isPackagingUnverified && <Badge tone="warn">{missingBox ? '尺寸待补测' : '原册未标 · 估测'}</Badge>}
            </div>
            <p className="mt-1.5 mb-0 text-[13px] text-[#5C5E55]">{master.detachablePartsZh}</p>
            <div className="font-mono-tech mt-1.5 flex flex-col gap-0.5 text-[12.5px] text-[#1F211C]">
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

      {/* On-Demand Master Record & Material Evidence Sheet (Replaces Permanent Left Sidebar!) */}
      <Sheet open={masterSheetOpen} onOpenChange={setMasterSheetOpen}>
        <SheetContent
          title={`主档依据 · ${master.designNameZh}`}
          description={`单源主档已锁定（第 ${master.revision} 版）· 资料来源：${master.evidenceDoc}`}
        >
          <div className="space-y-4 text-[13px]">
            <div className="overflow-hidden rounded-[var(--radius-card)] border border-[#D6D0C3] bg-[#FFFDF7] p-2">
              <SpecSheetPreviewSvg master={master} specImage={listing.specImage} />
            </div>

            <div className="space-y-2 rounded-[var(--radius-lg)] border border-[#E2DCCF] bg-[#FAF7F0] p-3.5">
              <div className="font-semibold text-[#1F211C]">核准用料明细</div>
              {master.materials.map((mat) => {
                const matTerm = glossaryTerm(mat, glossary);
                return (
                  <div
                    key={mat.partId}
                    className="flex items-start justify-between gap-2 border-t border-[#E8E3D8] pt-2 text-[12.5px]"
                  >
                    <span className="font-medium text-[#1F211C]">{mat.partLabelZh}</span>
                    <span className="text-right text-[#5C5E55]">
                      {mat.construction === 'UNKNOWN'
                        ? '待主创补录证据'
                        : matTerm
                          ? `${matTerm.zh}${
                              mat.construction === 'SOLID_WOOD'
                                ? master.sourceSlide
                                  ? '（原册记录）'
                                  : '（已核证据）'
                                : ''
                            }`
                          : '待补充受控词条'}
                      <span className="block text-[11px] text-[#787870]">
                        依据：{mat.evidence.sourceDoc}
                      </span>
                    </span>
                  </div>
                );
              })}
            </div>

            <div className="space-y-2 rounded-[var(--radius-lg)] border border-[#E2DCCF] bg-[#FFFDF7] p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-[#1F211C]">运输包装尺寸</span>
                <Badge tone={isPackagingUnverified ? 'warn' : 'pass'}>
                  {missingBox ? '外箱尺寸待补测' : isPackagingUnverified ? '按裸尺估测 · 待物流补测' : '实测已核'}
                </Badge>
              </div>
              {master.cartons.map((c) => (
                <div key={c.id} className="flex items-center justify-between text-[12.5px]">
                  <span className="text-[#5C5E55]">{c.labelZh}</span>
                  <span className="font-mono-tech font-medium text-[#1F211C]">
                    {c.outerDimensions
                      ? `${fmtCm(c.outerDimensions.lengthMm)} × ${fmtCm(c.outerDimensions.widthMm)} × ${fmtCm(c.outerDimensions.heightMm)} cm${c.weightKg ? ` · ${c.weightKg} kg` : ''}`
                      : '待补测'}
                  </span>
                </div>
              ))}
            </div>

            {(master.rawDimensionsText || master.rawMaterialText || master.rawPriceText) && (
              <div className="space-y-1.5 rounded-[var(--radius-lg)] border border-[#E2DCCF] bg-[#FAF7F0] p-3.5 text-[12px] text-[#5C5E55]">
                <div className="font-semibold text-[#1F211C]">原册原始字段留痕</div>
                {master.rawDimensionsText && <div>原册尺寸：{master.rawDimensionsText}</div>}
                {master.rawMaterialText && <div>原册材质：{master.rawMaterialText}</div>}
                {master.rawPriceText && <div>原册标价：{master.rawPriceText}</div>}
              </div>
            )}
          </div>
        </SheetContent>
      </Sheet>

      {/* Inspectable Local Demo Delivery & Pre-Order Summary Sheet */}
      <Sheet open={orderPreviewOpen} onOpenChange={setOrderPreviewOpen}>
        <SheetContent
          title="演示下单与配送确认单"
          description="本页为配送预览，发货前请确认包装尺寸与实际通道。"
          widthClass="sm:max-w-[480px]"
        >
          <div className="space-y-4 text-[13px]">
            {isRouteUnknown || isRouteBlocked ? (
              <div className="flex items-start gap-2.5 rounded-[var(--radius-lg)] border border-[#B8352B]/35 bg-[#FDF2F0] p-3.5 text-[#8A241C]">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#B8352B]" aria-hidden="true" />
                <div>
                  <div className="font-semibold">
                    {isRouteUnknown
                      ? '入户通道尺寸尚未补齐 · 请先完成实测核验'
                      : `入户通道${fitSummary.status === 'BLOCKED' ? '存在阻断' : '需现场复核'}（${fitMarginBadge}）`}
                  </div>
                  <div className="mt-0.5 text-[12px] text-[#6E2620]">
                    {isRouteUnknown
                      ? '关键门洞、电梯或拐角净宽缺失，系统不生成“可通过”承诺，请前往入户测算补齐实测值。'
                      : `最紧环节（${fitSummary.bottleneckLabelZh ?? '入户通道'}）当前不满足直接放行条件，请先复核净宽或调整搬运方案。`}
                  </div>
                </div>
              </div>
            ) : isRouteTight || isPackagingUnverified || measuringWhole ? (
              <div className="flex items-start gap-2.5 rounded-[var(--radius-lg)] border border-[#9A5B13]/35 bg-[#FBF4E6] p-3.5 text-[#7A480E]">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#9A5B13]" aria-hidden="true" />
                <div>
                  <div className="font-semibold">
                    {isRouteTight
                      ? `局部通道余量偏紧（${fitMarginBadge}）· 发货前须现场复核`
                      : measuringWhole ? '整桌搬运测算 · 未计包装' : '外箱尺寸待物流实测'}
                  </div>
                  <div className="mt-0.5 text-[12px] text-[#5C4520]">
                    {isRouteTight
                      ? `最紧环节（${fitSummary.bottleneckLabelZh ?? '入户通道'}）余量仅 ${fitMarginBadge}，请勿直接承诺顺利入户，发货前须由物流核实外箱尺寸与现场净宽。`
                      : measuringWhole
                        ? `整桌裸尺余量 ${fitMarginBadge}。若按主档拆腿分箱发货，请切换到分箱方案重新核对。`
                        : missingBox
                          ? `仅按成品裸尺测算，余量 ${fitMarginBadge}。请补齐实际外箱尺寸后复核。`
                          : `当前按裸尺各轴加 6 cm 估测外箱，余量 ${fitMarginBadge}。请物流实测外箱尺寸并确认拆装方式。`}
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex items-start gap-2.5 rounded-[var(--radius-lg)] border border-[#23533A]/30 bg-[#EDF4EF] p-3.5 text-[#23533A]">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <div>
                  <div className="font-semibold">主档事实与入户通道均已通过核验</div>
                  <div className="mt-0.5 text-[12px]">
                    {fitSummary.hasUserMeasurements
                      ? `按你的实测尺寸，${isSplitCarton ? `拆腿 ${master.cartons.length} 箱` : `${master.cartons.length} 箱`}预计可正常入户（余量 ${fitMarginBadge}）。`
                      : `当前按示例户型「${fitSummary.templateLabelZh}」预计可通过（余量 ${fitMarginBadge}），实际发货前建议输入你家最窄净宽复核。`}
                  </div>
                </div>
              </div>
            )}

            <div className="space-y-2 rounded-[var(--radius-lg)] border border-[#E2DCCF] bg-[#FAF7F0] p-3.5">
              <div className="flex items-center gap-1.5 font-semibold text-[#1F211C]">
                <Package className="h-4 w-4 text-[#7C5D43]" aria-hidden="true" />
                <span>发货方案摘要</span>
              </div>
              <div className="flex justify-between text-[12.5px]">
                <span className="text-[#5C5E55]">所选款式</span>
                <span className="font-medium text-[#1F211C]">{master.designNameZh}</span>
              </div>
              <div className="flex justify-between text-[12.5px]">
                <span className="text-[#5C5E55]">销售市场</span>
                <span className="font-medium text-[#1F211C]">
                  {MARKET_TAB_LABEL[market]} · {service.priceDisplay}
                </span>
              </div>
              <div className="flex justify-between text-[12.5px]">
                <span className="text-[#5C5E55]">{measuringWhole ? '本次测算' : '包装方案'}</span>
                <span className="font-medium text-[#1F211C]">
                  {measuringWhole ? '整桌搬运（不含包装）' : packagingLabel}
                </span>
              </div>
              <div className="border-t border-[#E5DFD2] pt-2 text-[12px] text-[#5C5E55]">
                <div>配送条款：{service.coverageSummaryZh}</div>
                {service.zones.length > 1 && (
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {service.zones.map((z) => (
                      <span
                        key={z.zoneId}
                        className="rounded-[var(--radius-sm)] border border-[#E2DCCF] bg-[#FFFDF7] px-2 py-0.5 text-[11px] text-[#3F4139]"
                      >
                        {z.labelZh}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <Button variant="secondary" size="sm" onClick={() => {
                setOrderPreviewOpen(false);
                onOpenFitCheck();
              }}>
                去核验我家的通道尺寸
              </Button>
              <Button variant="primary" size="sm" onClick={() => setOrderPreviewOpen(false)}>
                关闭预览
              </Button>
            </div>
          </div>
        </SheetContent>
      </Sheet>

      {/* Buyer Pre-Order Inquiry Drawer: ask specific question -> instant master-backed reply + ticket escalation */}
      <Sheet open={inquiryOpen} onOpenChange={setInquiryOpen}>
        <SheetContent
          title={`售前咨询 · ${MARKET_TAB_LABEL[market]}站`}
          description="提出关于材质、配送安装或入户尺寸的具体问题，系统将依据主档与当地规则答复，未核实项自动转交责任人"
          widthClass="sm:max-w-[500px]"
        >
          <div className="space-y-4 text-[13px]">
            <div>
              <div className="mb-1.5 text-[12px] font-medium text-[#5C5E55]">咨询方向</div>
              <SegmentedControl
                ariaLabel="选择售前咨询方向"
                value={inquiryCategory}
                onValueChange={setInquiryCategory}
                size="sm"
                fullWidth
                options={[
                  { value: 'MATERIAL', label: '材质与保养' },
                  { value: 'DELIVERY', label: '配送与安装' },
                  { value: 'FIT', label: '入户尺寸' },
                ]}
              />
            </div>

            <div className="space-y-2">
              <div className="text-[12px] font-medium text-[#5C5E55]">常见追问（点击直接填入）</div>
              <div className="flex flex-wrap gap-1.5">
                {INQUIRY_QUICK_QUESTIONS[inquiryCategory].map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => setInquiryDraft(q)}
                    className="cursor-pointer rounded-[var(--radius-md)] border border-[#DFD9CC] bg-[#FAF7F0] px-2.5 py-1.5 text-left text-[12px] text-[#1F211C] transition-colors hover:border-[#7C5D43] hover:bg-[#F3EFE4]"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSubmitInquiry();
              }}
              className="space-y-2.5"
            >
              <label htmlFor="buyer-inquiry-input" className="block text-[12px] font-medium text-[#5C5E55]">
                你想确认什么问题？
              </label>
              <textarea
                id="buyer-inquiry-input"
                rows={3}
                value={inquiryDraft}
                onChange={(e) => setInquiryDraft(e.target.value)}
                placeholder="例如：桌腿是不是实木？新加坡能帮忙送上楼安装吗？清迈运费怎么算？"
                className="w-full rounded-[var(--radius-md)] border border-[#CFC8B9] bg-[#FFFDF7] p-2.5 text-[16px] text-[#1F211C] placeholder:text-[#8E8A80] focus:border-[#1F2A22] focus:outline-none sm:text-[13.5px]"
              />
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11.5px] text-[#6B6B63]">
                  仅按核准主档与当前站点条款作答，不口头承诺未核事项
                </span>
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  disabled={!inquiryDraft.trim()}
                >
                  <Send className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>提交问题</span>
                </Button>
              </div>
            </form>

            {inquiryHistory.length > 0 && (
              <div className="space-y-2.5 border-t border-[#E5DFD2] pt-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-[12.5px] font-semibold text-[#1F211C]">
                    <MessageSquare className="h-3.5 w-3.5 text-[#7C5D43]" aria-hidden="true" />
                    <span>本次咨询与答复记录（{inquiryHistory.length}）</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setInquiryOpen(false);
                      onOpenOpsFlow();
                    }}
                    className="cursor-pointer text-[12px] font-medium text-[#7C5D43] underline underline-offset-2 hover:text-[#1F2A22]"
                  >
                    查看后台工单流转
                  </button>
                </div>

                <div className="space-y-2.5">
                  {inquiryHistory.map((item) => (
                    <div
                      key={item.id}
                      className={`space-y-2 rounded-[var(--radius-lg)] border p-3 ${
                        item.unresolved
                          ? 'border-[#9A5B13]/35 bg-[#FDF9F1]'
                          : 'border-[#23533A]/25 bg-[#F4F8F5]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="font-medium text-[#1F211C]">问：{item.questionZh}</div>
                        <Badge tone={item.unresolved ? 'warn' : 'pass'}>
                          {item.unresolved
                            ? `已转${ROLE_NAME_ZH[item.owner]}`
                            : '已据主档答复'}
                        </Badge>
                      </div>
                      <div className="leading-relaxed text-[#3F4139]">答：{item.replyZh}</div>
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[11.5px]">
                        <span className="text-[#6B6B63]">
                          {item.ticketId
                            ? `工单号 ${item.ticketId} · 已同步至运营工具「工单与客服试答」`
                            : `${MARKET_TAB_LABEL[item.market]}站 · 已计入售前高频追问统计`}
                        </span>
                        {!item.ticketId && (
                          <button
                            type="button"
                            onClick={() => handleEscalateRecord(item)}
                            className="cursor-pointer font-medium text-[#7C5D43] hover:text-[#1F2A22] hover:underline"
                          >
                            仍有疑问，转人工建单
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </SheetContent>
      </Sheet>
    </main>
  );
};
