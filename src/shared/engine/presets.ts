import type {
  BuildingPathParams, BuyerFaqStats, CalibrationSampleScene, CatalogFields, Construction, DimensionsMm,
  FurnitureMaster, GlossaryEntry, Language, Market, MarketListing, MaterialFact, RedTeamAttackId,
  PartId, ProductCategory, RegionalService, ServiceZoneRule, SpecImageAsset, Species, WorkflowTicket,
} from '../types';

export {
  applyMasterVariant,
  auditCatalogMaster,
  formatLocalizedVariantLabel,
  importClientCatalog,
  localizePriceDisplay,
  parseImportedCatalogJson,
} from './catalogImport';

export const MARKETS: readonly Market[] = ['CN', 'SG', 'TH', 'MY'];
export const MARKET_META: Record<Market, {
  readonly code: Market; readonly labelZh: string; readonly labelLocal: string;
  readonly language: Language; readonly currency: ServiceZoneRule['currency'];
}> = {
  CN: { code: 'CN', labelZh: '中国', labelLocal: '中国', language: 'zh-CN', currency: 'CNY' },
  SG: { code: 'SG', labelZh: '新加坡', labelLocal: 'Singapore', language: 'en-SG', currency: 'SGD' },
  TH: { code: 'TH', labelZh: '泰国', labelLocal: 'ประเทศไทย', language: 'th-TH', currency: 'THB' },
  MY: { code: 'MY', labelZh: '马来西亚', labelLocal: 'Malaysia', language: 'ms-MY', currency: 'MYR' },
};

export const CONTROLLED_GLOSSARY: readonly GlossaryEntry[] = [
  {
    termId: 'OAK_VENEER', construction: 'WOOD_VENEER', species: 'OAK', approvedBy: '设计部',
    zh: '橡木贴面', en: 'Oak Veneer', th: 'ไม้วีเนียร์โอ๊ค', ms: 'Venir Kayu Oak',
    forbiddenAliases: ['实木', '原木', 'Solid Oak', '100% Real Oak', 'ไม้โอ๊คแท้', 'ไม้จริง', 'Kayu Oak Padu', 'Kayu Pepejal'],
  },
  {
    termId: 'WALNUT_VENEER', construction: 'WOOD_VENEER', species: 'WALNUT', approvedBy: '设计部',
    zh: '胡桃木贴面', en: 'Walnut Veneer', th: 'ไม้วีเนียร์วอลนัท', ms: 'Venir Kayu Walnut',
    forbiddenAliases: ['实木', '原木', 'Solid Walnut', 'ไม้วอลนัทแท้', 'Kayu Walnut Padu'],
  },
  {
    termId: 'SOLID_OAK', construction: 'SOLID_WOOD', species: 'OAK', approvedBy: '设计部',
    zh: '橡木实木', en: 'Solid Oak', th: 'ไม้โอ๊คแท้', ms: 'Kayu Oak Padu', forbiddenAliases: ['橡木贴面', 'Oak Veneer'],
  },
  {
    termId: 'SOLID_WALNUT', construction: 'SOLID_WOOD', species: 'WALNUT', approvedBy: '设计部',
    zh: '胡桃木实木', en: 'Solid Walnut', th: 'ไม้วอลนัทแท้', ms: 'Kayu Walnut Padu', forbiddenAliases: ['胡桃木贴面', 'Walnut Veneer'],
  },
  {
    termId: 'SOLID_ASH', construction: 'SOLID_WOOD', species: 'ASH', approvedBy: '设计部',
    zh: '白蜡木实木', en: 'Solid Ash', th: 'ไม้แอชแท้', ms: 'Kayu Ash Padu', forbiddenAliases: ['橡木', 'Oak'],
  },
  {
    termId: 'SOLID_SAPELE', construction: 'SOLID_WOOD', species: 'SAPELE', approvedBy: '沐野11月产品册',
    zh: '沙比利实木', en: 'Solid Sapele', th: 'ไม้ซาเปเล่แท้', ms: 'Kayu Sapele Padu',
    forbiddenAliases: ['红木', 'Solid Mahogany', '橡木贴面', 'Oak Veneer'],
  },
  {
    termId: 'SOLID_IROKO', construction: 'SOLID_WOOD', species: 'IROKO', approvedBy: '沐野11月产品册',
    zh: '绿柄桑实木', en: 'Solid Iroko', th: 'ไม้อิโรโกแท้', ms: 'Kayu Iroko Padu',
    forbiddenAliases: ['缅甸柚木', 'Burmese Teak', '橡木贴面', 'Oak Veneer'],
  },
  {
    termId: 'SOLID_MERBAU', construction: 'SOLID_WOOD', species: 'MERBAU', approvedBy: '沐野11月产品册',
    zh: '菠萝格实木', en: 'Solid Merbau', th: 'ไม้หลุมพอแท้', ms: 'Kayu Merbau Padu',
    forbiddenAliases: ['花梨木', 'Rosewood', '橡木贴面', 'Oak Veneer'],
  },
  {
    termId: 'SOLID_ALDER', construction: 'SOLID_WOOD', species: 'ALDER', approvedBy: '沐野11月产品册',
    zh: '桤木实木', en: 'Solid Alder', th: 'ไม้ออลเดอร์แท้', ms: 'Kayu Alder Padu',
    forbiddenAliases: ['全柜樱桃木', 'Full Cherry Wood', '黑胡桃实木', 'Solid Black Walnut'],
  },
  {
    termId: 'SOLID_CHERRY', construction: 'SOLID_WOOD', species: 'CHERRY', approvedBy: '沐野11月产品册',
    zh: '北美樱桃木实木', en: 'Solid North American Cherry', th: 'ไม้เชอร์รี่อเมริกาเหนือแท้', ms: 'Kayu Ceri Amerika Utara Padu',
    forbiddenAliases: ['全柜樱桃木', 'All-Cherry Carcass', '樱桃木贴面', 'Cherry Veneer'],
  },
  {
    termId: 'CARBONIZED_BOXWOOD', construction: 'SOLID_WOOD', species: 'CARBONIZED_BOXWOOD', approvedBy: '沐野11月产品册',
    zh: '碳化黄杨木', en: 'Carbonized Boxwood', th: 'ไม้บ็อกซ์วูดคาร์บอนไนซ์', ms: 'Kayu Boxwood Berkarbon',
    forbiddenAliases: ['密度板背板', 'MDF Back Panel', '整柜黄杨木'],
  },
  {
    termId: 'RECLAIMED_WOOD', construction: 'SOLID_WOOD', species: 'RECLAIMED_WOOD', approvedBy: '沐野官网制造页',
    zh: '旧木实木', en: 'Reclaimed Wood', th: 'ไม้เก่าแท้', ms: 'Kayu Kitar Semula',
    forbiddenAliases: ['全新无瑕原木', 'Flawless New Timber', '木纹贴皮', 'Wood Grain Film'],
  },
  {
    termId: 'TOP_GRAIN_LEATHER_MIX', construction: 'LEATHER_MIX', species: 'OTHER', approvedBy: '沐野11月产品册',
    zh: '接触面头层牛皮（其他部位仿皮）', en: 'Top-Grain Leather Contact (Faux Leather Elsewhere)',
    th: 'หนังวัวแท้ส่วนสัมผัสและหนังเทียม', ms: 'Kulit Lembu Asli Bahagian Sentuhan (Kulit Tiruan)',
    forbiddenAliases: ['全真皮', '整张头层牛皮', '100% Full Leather', 'หนังแท้ทั้งตัว', 'Kulit Asli 100%'],
  },
  {
    termId: 'ENGINEERED_WOOD', construction: 'ENGINEERED_WOOD', species: 'UNKNOWN', approvedBy: '设计部',
    zh: '人造板', en: 'Engineered Wood', th: 'ไม้ประกอบ', ms: 'Kayu Kejuruteraan', forbiddenAliases: ['实木', 'Solid Wood'],
  },
  {
    termId: 'METAL', construction: 'METAL', species: 'UNKNOWN', approvedBy: '设计部',
    zh: '金属', en: 'Metal', th: 'โลหะ', ms: 'Logam', forbiddenAliases: ['实木', 'Solid Wood'],
  },
  {
    termId: 'SOLID_UNKNOWN', construction: 'SOLID_WOOD', species: 'UNKNOWN', approvedBy: '沐野11月产品册',
    zh: '实木（木种待主创补录）', en: 'Solid Wood (Species Unconfirmed)',
    th: 'ไม้จริง (รอยืนยันชนิดไม้)', ms: 'Kayu Padu (Spesies Belum Disahkan)', forbiddenAliases: [],
  },
  {
    termId: 'FABRIC', construction: 'FABRIC', species: 'OTHER', approvedBy: '沐野11月产品册',
    zh: '麻布/棉麻', en: 'Linen or Cotton-Linen Fabric', th: 'ผ้าลินินหรือผ้าฝ้ายผสมลินิน',
    ms: 'Fabrik Linen atau Campuran Kapas dan Linen', forbiddenAliases: ['全真皮', 'Full Leather'],
  },
  {
    termId: 'RATTAN', construction: 'RATTAN', species: 'OTHER', approvedBy: '沐野11月产品册',
    zh: '藤编', en: 'Woven Rattan', th: 'หวายสาน', ms: 'Anyaman Rotan', forbiddenAliases: [],
  },
  {
    termId: 'STONE', construction: 'STONE', species: 'OTHER', approvedBy: '沐野11月产品册',
    zh: '天然石材', en: 'Natural Stone', th: 'หินธรรมชาติ', ms: 'Batu Semula Jadi', forbiddenAliases: [],
  },
  {
    termId: 'GLASS', construction: 'GLASS', species: 'OTHER', approvedBy: '沐野11月产品册',
    zh: '超白艺术玻璃', en: 'Ultra-Clear Art Glass', th: 'กระจกศิลป์ใสพิเศษ',
    ms: 'Kaca Seni Ultra Jernih', forbiddenAliases: [],
  },
];

export const BUILDING_PRESETS: readonly BuildingPathParams[] = [
  {
    presetId: 'hdb-85-95', presetLabelZh: '新加坡 HDB 标准梯 · 95 cm L 型楼道',
    elevatorDoorWidthCm: 85, elevatorDoorHeightCm: 205, cabinWidthCm: 145, cabinDepthCm: 140,
    cabinHeightCm: 220, corridorWidth1Cm: 95, corridorWidth2Cm: 95, roomDoorWidthCm: 82, measurementUncertaintyCm: 0,
  },
  {
    presetId: 'cn-std-90-105', presetLabelZh: '国内高层客梯 · 90 cm 梯门 / 105 cm 楼道',
    elevatorDoorWidthCm: 90, elevatorDoorHeightCm: 210, cabinWidthCm: 150, cabinDepthCm: 145,
    cabinHeightCm: 230, corridorWidth1Cm: 105, corridorWidth2Cm: 105, roomDoorWidthCm: 86, measurementUncertaintyCm: 0,
  },
  {
    presetId: 'walkup-narrow-88', presetLabelZh: '老式步梯 · 88 × 88 cm 窄楼道',
    elevatorDoorWidthCm: 80, elevatorDoorHeightCm: 200, cabinWidthCm: 135, cabinDepthCm: 130,
    cabinHeightCm: 215, corridorWidth1Cm: 88, corridorWidth2Cm: 88, roomDoorWidthCm: 80, measurementUncertaintyCm: 0,
  },
  {
    presetId: 'sg-bca-accessible', presetLabelZh: '新加坡 BCA 无障碍标准梯 · 90 cm 梯门 / 120 cm 走廊',
    elevatorDoorWidthCm: 90, elevatorDoorHeightCm: 210, cabinWidthCm: 120, cabinDepthCm: 140,
    cabinHeightCm: 220, corridorWidth1Cm: 120, corridorWidth2Cm: 120, roomDoorWidthCm: 85, measurementUncertaintyCm: 0,
  },
  {
    presetId: 'cn-gb50096-stretcher', presetLabelZh: '国标 GB 50096 担架梯 · 90 cm 梯门 / 110×210 cm 轿厢',
    elevatorDoorWidthCm: 90, elevatorDoorHeightCm: 210, cabinWidthCm: 110, cabinDepthCm: 210,
    cabinHeightCm: 230, corridorWidth1Cm: 120, corridorWidth2Cm: 120, roomDoorWidthCm: 86, measurementUncertaintyCm: 0,
  },
];

const elevator = {
  sceneType: 'ELEVATOR_FLOOR', imageWidthPx: 960, imageHeightPx: 1280,
  primarySegmentPx: [[180.3, 738.1], [779.7, 738.1]], secondarySegmentPx: [[480, 738.1], [480, 435.8]],
  fieldSegmentsPx: {
    doorWidthCm: [[180.3, 738.1], [779.7, 738.1]],
    cabinWidthCm: [[225, 585], [735, 585]],
    cabinDepthCm: [[480, 738.1], [480, 515]],
  },
} as const;

const corridor = {
  sceneType: 'CORRIDOR_CORNER', imageWidthPx: 960, imageHeightPx: 1280,
  primarySegmentPx: [[441.1, 733.7], [98.8, 1114.3]], secondarySegmentPx: [[356.1, 828.2], [923.9, 1181.7]],
  fieldSegmentsPx: {
    width1Cm: [[441.1, 733.7], [98.8, 1114.3]],
    width2Cm: [[356.1, 828.2], [923.9, 1181.7]],
  },
} as const;

const doorwaySample = {
  sceneType: 'ELEVATOR_FLOOR', imageWidthPx: 960, imageHeightPx: 1280,
  primarySegmentPx: [[236, 864], [726, 864]], secondarySegmentPx: null,
  fieldSegmentsPx: {
    widthCm: [[236, 864], [726, 864]],
  },
} as const;

const tJunctionSample = {
  sceneType: 'CORRIDOR_CORNER', imageWidthPx: 960, imageHeightPx: 1280,
  primarySegmentPx: [[488, 622], [488, 266]], secondarySegmentPx: [[126, 680], [848, 680]],
  fieldSegmentsPx: {
    mainWidthCm: [[488, 622], [488, 266]],
    branchWidthCm: [[126, 680], [848, 680]],
  },
} as const;

const stairStraightSample = {
  sceneType: 'CORRIDOR_CORNER', imageWidthPx: 960, imageHeightPx: 1280,
  primarySegmentPx: [[132, 834], [822, 834]], secondarySegmentPx: [[42, 1084], [916, 1084]],
  fieldSegmentsPx: {
    lowerWidthCm: [[132, 834], [822, 834]],
    upperWidthCm: [[132, 834], [822, 834]],
    landingWidthCm: [[42, 1084], [916, 1084]],
    landingDepthCm: [[477, 834], [477, 1180]],
  },
} as const;

const stair90Sample = {
  sceneType: 'CORRIDOR_CORNER', imageWidthPx: 960, imageHeightPx: 1280,
  primarySegmentPx: [[468, 576], [942, 724]], secondarySegmentPx: [[16, 920], [916, 1200]],
  fieldSegmentsPx: {
    lowerWidthCm: [[468, 576], [942, 724]],
    upperWidthCm: [[468, 576], [942, 724]],
    landingWidthCm: [[16, 920], [916, 1200]],
    landingDepthCm: [[696, 722], [430, 1252]],
  },
} as const;

const stair180Sample = {
  sceneType: 'CORRIDOR_CORNER', imageWidthPx: 960, imageHeightPx: 1280,
  primarySegmentPx: [[64, 650], [438, 650]], secondarySegmentPx: [[34, 680], [918, 680]],
  fieldSegmentsPx: {
    lowerWidthCm: [[64, 650], [438, 650]],
    upperWidthCm: [[504, 680], [892, 680]],
    landingWidthCm: [[34, 680], [918, 680]],
    landingDepthCm: [[504, 680], [504, 1120]],
  },
} as const;

export const CALIBRATION_SAMPLE_SCENES: readonly CalibrationSampleScene[] = [
  {
    ...elevator, id: 'elev-a4', labelZh: '电梯 · A4 纸', subtitleZh: '测门宽、轿厢深度与门高',
    assetUrl: '/assets/calib-elevator-a4.webp', refType: 'A4_PAPER',
    defaultRoiBoxPx: { x: 378, y: 765, w: 204, h: 136 },
    defaultRefCornersPx: [[403.1, 781], [556.9, 781], [563.6, 883.9], [396.4, 883.9]],
    verticalTopPx: [152.3, 18],
  },
  {
    ...corridor, id: 'corridor-a4', labelZh: '楼道 · A4 纸', subtitleZh: '测转角两侧净宽',
    assetUrl: '/assets/calib-corridor-a4.webp', refType: 'A4_PAPER',
    defaultRoiBoxPx: { x: 378, y: 820, w: 238, h: 230 },
    defaultRefCornersPx: [[491.6, 837], [599.8, 899], [504.7, 1033.4], [394.9, 956.9]],
  },
  {
    ...elevator, id: 'elev-card-near', labelZh: '电梯 · 门禁卡', subtitleZh: '卡片靠近镜头，四角清晰',
    assetUrl: '/assets/calib-elevator-card-near.webp', refType: 'ID1_ACCESS_CARD',
    defaultRoiBoxPx: { x: 426, y: 1016, w: 108, h: 56 },
    defaultRefCornersPx: [[441.8, 1030.6], [517.8, 1030.6], [518.5, 1056.3], [441.1, 1056.3]],
  },
  {
    ...elevator, id: 'elev-card-far', labelZh: '电梯 · 远处门禁卡', subtitleZh: '短边像素不足，请靠近重拍',
    assetUrl: '/assets/calib-elevator-card-far.webp', refType: 'ID1_ACCESS_CARD',
    defaultRoiBoxPx: { x: 440, y: 510, w: 76, h: 34 },
    defaultRefCornersPx: [[454.4, 522.4], [503.1, 522.4], [503.4, 532.9], [454.1, 532.9]],
  },
  {
    ...elevator, id: 'elev-empty', labelZh: '电梯 · 无参照物', subtitleZh: '按镜头视场粗估，误差较大仅供参考',
    assetUrl: '/assets/calib-elevator-empty.webp', refType: 'NONE', defaultRoiBoxPx: null, defaultRefCornersPx: null,
  },
  {
    ...corridor, id: 'corridor-card', labelZh: '楼道 · 门禁卡', subtitleZh: '楼道地面平放标准门禁卡',
    assetUrl: '/assets/calib-corridor-card.webp', refType: 'ID1_ACCESS_CARD',
    defaultRoiBoxPx: { x: 382, y: 974, w: 94, h: 86 },
    defaultRefCornersPx: [[416.5, 988.0], [461.2, 1019.6], [441.8, 1045.9], [397.1, 1013.0]],
  },
  {
    ...corridor, id: 'corridor-empty', labelZh: '楼道 · 无参照物', subtitleZh: '按镜头视场粗估，误差较大仅供参考',
    assetUrl: '/assets/calib-corridor-empty.webp', refType: 'NONE', defaultRoiBoxPx: null, defaultRefCornersPx: null,
  },
];

const SCENE_SPECIFIC_CALIB_SAMPLES: Readonly<
  Record<
    'DOORWAY' | 'T_JUNCTION' | 'STAIR_STRAIGHT' | 'STAIR_90' | 'STAIR_180',
    Readonly<Record<CalibrationSampleScene['refType'], CalibrationSampleScene>>
  >
> = {
  DOORWAY: {
    A4_PAPER: {
      ...doorwaySample, id: 'doorway-a4', labelZh: '门洞 · A4 纸', subtitleZh: '平拍入户门/房门门槛测净宽',
      assetUrl: '/assets/calib-doorway-a4.webp', refType: 'A4_PAPER',
      defaultRoiBoxPx: { x: 393, y: 809, w: 223, h: 139 },
      defaultRefCornersPx: [[423.6, 833], [580.7, 833], [591.7, 923.4], [417.3, 923.4]],
    },
    ID1_ACCESS_CARD: {
      ...doorwaySample, id: 'doorway-card', labelZh: '门洞 · 门禁卡', subtitleZh: '门洞门槛地面平放标准门禁卡',
      assetUrl: '/assets/calib-doorway-card.webp', refType: 'ID1_ACCESS_CARD',
      defaultRoiBoxPx: { x: 459, y: 947, w: 95, h: 70 },
      defaultRefCornersPx: [[479.3, 967.4], [532, 967.4], [533.6, 996.7], [479.2, 996.7]],
    },
    NONE: {
      ...doorwaySample, id: 'doorway-empty', labelZh: '门洞 · 无参照物', subtitleZh: '按镜头视场粗估门洞净宽',
      assetUrl: '/assets/calib-doorway-empty.webp', refType: 'NONE', defaultRoiBoxPx: null, defaultRefCornersPx: null,
    },
  },
  T_JUNCTION: {
    A4_PAPER: {
      ...tJunctionSample, id: 'tjunction-a4', labelZh: '丁字走廊 · A4 纸', subtitleZh: '测主走廊宽与支路入口宽',
      assetUrl: '/assets/calib-tjunction-a4.webp', refType: 'A4_PAPER',
      defaultRoiBoxPx: { x: 396, y: 442, w: 234, h: 142 },
      defaultRefCornersPx: [[425.4, 466.6], [596.8, 466.6], [605.6, 559.9], [420.3, 559.9]],
    },
    ID1_ACCESS_CARD: {
      ...tJunctionSample, id: 'tjunction-card', labelZh: '丁字走廊 · 门禁卡', subtitleZh: '丁字路口地面平放标准门禁卡',
      assetUrl: '/assets/calib-tjunction-card.webp', refType: 'ID1_ACCESS_CARD',
      defaultRoiBoxPx: { x: 490, y: 506, w: 95, h: 66 },
      defaultRefCornersPx: [[510.6, 526.2], [562.5, 526.2], [564.1, 551.3], [511.1, 551.3]],
    },
    NONE: {
      ...tJunctionSample, id: 'tjunction-empty', labelZh: '丁字走廊 · 无参照物', subtitleZh: '按镜头视场粗估路口宽度',
      assetUrl: '/assets/calib-tjunction-empty.webp', refType: 'NONE', defaultRoiBoxPx: null, defaultRefCornersPx: null,
    },
  },
  STAIR_STRAIGHT: {
    A4_PAPER: {
      ...stairStraightSample, id: 'stair-straight-a4', labelZh: '直跑步梯 · A4 纸', subtitleZh: '测直跑梯段宽与入梯平台宽',
      assetUrl: '/assets/calib-stair-straight-a4.webp', refType: 'A4_PAPER',
      defaultRoiBoxPx: { x: 365, y: 813, w: 224, h: 144 },
      defaultRefCornersPx: [[397.9, 837.9], [556.1, 837.9], [564.7, 932.3], [389.3, 932.3]],
    },
    ID1_ACCESS_CARD: {
      ...stairStraightSample, id: 'stair-straight-card', labelZh: '直跑步梯 · 门禁卡', subtitleZh: '首级踏步前地面平放门禁卡',
      assetUrl: '/assets/calib-stair-straight-card.webp', refType: 'ID1_ACCESS_CARD',
      defaultRoiBoxPx: { x: 431, y: 906, w: 92, h: 68 },
      defaultRefCornersPx: [[451.9, 926.4], [502.1, 926.4], [502.8, 953.7], [451.2, 953.7]],
    },
    NONE: {
      ...stairStraightSample, id: 'stair-straight-empty', labelZh: '直跑步梯 · 无参照物', subtitleZh: '按镜头视场粗估直跑梯段宽度',
      assetUrl: '/assets/calib-stair-straight-empty.webp', refType: 'NONE', defaultRoiBoxPx: null, defaultRefCornersPx: null,
    },
  },
  STAIR_90: {
    A4_PAPER: {
      ...stair90Sample, id: 'stair-90-a4', labelZh: '90° 直角步梯 · A4 纸', subtitleZh: '测梯段宽与 90° 转角平台宽深',
      assetUrl: '/assets/calib-stair-90-a4.webp', refType: 'A4_PAPER',
      defaultRoiBoxPx: { x: 418, y: 677, w: 219, h: 164 },
      defaultRefCornersPx: [[479.5, 701.3], [613, 738.8], [584.5, 816.3], [442, 772.7]],
    },
    ID1_ACCESS_CARD: {
      ...stair90Sample, id: 'stair-90-card', labelZh: '90° 直角步梯 · 门禁卡', subtitleZh: '转角平台地面平放门禁卡',
      assetUrl: '/assets/calib-stair-90-card.webp', refType: 'ID1_ACCESS_CARD',
      defaultRoiBoxPx: { x: 476, y: 799, w: 93, h: 77 },
      defaultRefCornersPx: [[505.9, 819.8], [548.5, 833.1], [539.5, 855.9], [496.2, 841.9]],
    },
    NONE: {
      ...stair90Sample, id: 'stair-90-empty', labelZh: '90° 直角步梯 · 无参照物', subtitleZh: '按镜头视场粗估 90° 平台与梯段宽',
      assetUrl: '/assets/calib-stair-90-empty.webp', refType: 'NONE', defaultRoiBoxPx: null, defaultRefCornersPx: null,
    },
  },
  STAIR_180: {
    A4_PAPER: {
      ...stair180Sample, id: 'stair-180-a4', labelZh: '180° 折返步梯 · A4 纸', subtitleZh: '测上下梯段宽与 180° 折返平台',
      assetUrl: '/assets/calib-stair-180-a4.webp', refType: 'A4_PAPER',
      defaultRoiBoxPx: { x: 346, y: 787, w: 231, h: 155 },
      defaultRefCornersPx: [[380.7, 811.9], [545.9, 811.9], [552.6, 917.2], [370.6, 917.2]],
    },
    ID1_ACCESS_CARD: {
      ...stair180Sample, id: 'stair-180-card', labelZh: '180° 折返步梯 · 门禁卡', subtitleZh: '折返平台地面平放门禁卡',
      assetUrl: '/assets/calib-stair-180-card.webp', refType: 'ID1_ACCESS_CARD',
      defaultRoiBoxPx: { x: 458, y: 848, w: 92, h: 69 },
      defaultRefCornersPx: [[478.4, 868.6], [528.6, 868.6], [529.8, 896.6], [478.3, 896.6]],
    },
    NONE: {
      ...stair180Sample, id: 'stair-180-empty', labelZh: '180° 折返步梯 · 无参照物', subtitleZh: '按镜头视场粗估折返平台与梯段宽',
      assetUrl: '/assets/calib-stair-180-empty.webp', refType: 'NONE', defaultRoiBoxPx: null, defaultRefCornersPx: null,
    },
  },
};

export function findCalibrationSample(
  sceneType: 'ELEVATOR_FLOOR' | 'CORRIDOR_CORNER',
  refType: CalibrationSampleScene['refType'],
): CalibrationSampleScene {
  if (sceneType === 'ELEVATOR_FLOOR') {
    if (refType === 'A4_PAPER') return CALIBRATION_SAMPLE_SCENES[0]!;
    if (refType === 'ID1_ACCESS_CARD') return CALIBRATION_SAMPLE_SCENES[2]!;
    return CALIBRATION_SAMPLE_SCENES[4]!;
  }
  if (refType === 'A4_PAPER') return CALIBRATION_SAMPLE_SCENES[1]!;
  if (refType === 'ID1_ACCESS_CARD') return CALIBRATION_SAMPLE_SCENES[5]!;
  return CALIBRATION_SAMPLE_SCENES[6]!;
}

export function findCalibrationSampleForScene(
  sceneId: 'DOORWAY' | 'ELEVATOR' | 'L_CORRIDOR' | 'T_JUNCTION' | 'STAIR',
  refType: CalibrationSampleScene['refType'],
  stairTurnType: 'STRAIGHT' | 'QUARTER_90' | 'HALF_180' = 'QUARTER_90',
): CalibrationSampleScene {
  switch (sceneId) {
    case 'DOORWAY':
      return SCENE_SPECIFIC_CALIB_SAMPLES.DOORWAY[refType];
    case 'ELEVATOR':
      return findCalibrationSample('ELEVATOR_FLOOR', refType);
    case 'L_CORRIDOR':
      return findCalibrationSample('CORRIDOR_CORNER', refType);
    case 'T_JUNCTION':
      return SCENE_SPECIFIC_CALIB_SAMPLES.T_JUNCTION[refType];
    case 'STAIR':
      if (stairTurnType === 'STRAIGHT') return SCENE_SPECIFIC_CALIB_SAMPLES.STAIR_STRAIGHT[refType];
      if (stairTurnType === 'HALF_180') return SCENE_SPECIFIC_CALIB_SAMPLES.STAIR_180[refType];
      return SCENE_SPECIFIC_CALIB_SAMPLES.STAIR_90[refType];
  }
}

const mm = (lengthMm: number, widthMm: number, heightMm: number): DimensionsMm => ({ lengthMm, widthMm, heightMm });
export function axes(d: DimensionsMm): [number, number, number] {
  return [d.lengthMm, d.widthMm, d.heightMm];
}

const partLabels: Record<PartId, string> = {
  TOP: '桌面', LEGS: '桌腿', MAIN: '主体', FRAME: '框架', UPHOLSTERY: '软包',
  CARCASS: '柜体', DOOR_PANEL: '门板', BACK_PANEL: '背板',
};

export function material(
  sku: string,
  partId: MaterialFact['partId'],
  construction: Construction,
  species?: Species,
): MaterialFact {
  const resolvedSpecies: Species =
    species ?? (construction === 'UNKNOWN' ? 'UNKNOWN' : construction === 'LEATHER_MIX' ? 'OTHER' : 'OAK');
  return {
    partId, partLabelZh: partLabels[partId],
    layer: construction === 'WOOD_VENEER' ? 'SURFACE' : 'WHOLE', construction,
    species: resolvedSpecies, singleSlab: null,
    evidence: { id: `${sku}-${partId}-${construction}`, approvedBy: 'DESIGNER',
      sourceDoc: construction === 'UNKNOWN' ? '待设计师核准' : `${sku} 用料表 · ${partLabels[partId]}` },
  };
}

function table(tier: FurnitureMaster['muyeTier'], name: string, en: string, scene: string,
  finished: DimensionsMm, legs: Construction, boxA: DimensionsMm, boxB: DimensionsMm,
  weightA: number | null = null, weightB: number | null = null): FurnitureMaster {
  const length = finished.lengthMm / 10;
  const sku = `MY-DT-${length}`;
  return {
    sku, revision: 1, muyeTier: tier, designNameZh: `沐野「${tier}」${name} ${length}`, designNameEn: en,
    heroImage: `/assets/table-${length}.webp`, spaceSceneZh: scene, finished, displayUnit: 'cm',
    materials: [material(sku, 'TOP', 'WOOD_VENEER'), material(sku, 'LEGS', legs)],
    detachablePartsZh: '桌腿可拆，桌面与桌腿分箱运输', detachableLegs: true,
    cartons: [
      { id: 'A', labelZh: 'A 箱 · 桌面', labelEn: 'Carton A', partIds: ['TOP'], outerDimensions: boxA, weightKg: weightA },
      { id: 'B', labelZh: 'B 箱 · 桌腿', labelEn: 'Carton B', partIds: ['LEGS'], outerDimensions: boxB, weightKg: weightB },
    ],
    careNotesZh: '用微湿软布擦拭，及时擦干水迹，热锅下请垫隔热垫。',
    approval: 'APPROVED', evidenceDoc: `${sku} 设计稿与包装规范`,
  };
}

export function verifyDesignerSolidWoodLegs(master: FurnitureMaster, verified: boolean): FurnitureMaster {
  return { ...master, revision: master.revision + 1, materials: master.materials.map(m =>
    m.partId === 'LEGS' ? material(master.sku, 'LEGS', verified ? 'SOLID_WOOD' : 'UNKNOWN') : m) };
}

export const SG_STAGE2_ZONE_ID = 'sg-zone-a-install';
export type SingaporeServiceStage = 'STAGE_1_DOWNSTAIRS_ONLY' | 'STAGE_2_ZONE_A_PAID_INSTALL';

export function hasSingaporeZoneAPaidInstall(service: RegionalService): boolean {
  return (
    service.market === 'SG' &&
    service.installation === 'PAID' &&
    service.zones.some((z) => z.zoneId === SG_STAGE2_ZONE_ID && z.coverage === 'COVERED')
  );
}

export function getSingaporeServiceStage(service: RegionalService): SingaporeServiceStage {
  return hasSingaporeZoneAPaidInstall(service)
    ? 'STAGE_2_ZONE_A_PAID_INSTALL'
    : 'STAGE_1_DOWNSTAIRS_ONLY';
}

export function buildSingaporeServiceStagePatch(
  stage: SingaporeServiceStage,
): Pick<
  RegionalService,
  'deliveryPoint' | 'installation' | 'coverageSummaryZh' | 'adaptationReasonZh' | 'zones'
> {
  if (stage === 'STAGE_2_ZONE_A_PAID_INSTALL') {
    return {
      deliveryPoint: 'DOWNSTAIRS',
      installation: 'PAID',
      coverageSummaryZh: '送至楼下，示例邮区 A 可预约付费安装',
      adaptationReasonZh:
        '新加坡第二版更新：保持送至楼下，仅示例邮区 A 可预约付费安装，其余邮区仍不含安装。',
      zones: [
        {
          zoneId: 'sg-curb',
          labelZh: '新加坡本岛楼下卸货点（不含安装）',
          labelLocal: 'Ground-floor drop-off (assembly excluded)',
          currency: 'SGD',
          coverage: 'COVERED',
          verification: 'VERIFIED',
          freightMinor: 0,
          extraFeeKnown: true,
          noteZh: '其余邮区仅送至楼下，不含安装',
        },
        {
          zoneId: SG_STAGE2_ZONE_ID,
          labelZh: '示例邮区 A（可预约付费安装）',
          labelLocal: 'Sample Postal Zone A (paid assembly by appointment)',
          currency: 'SGD',
          coverage: 'COVERED',
          verification: 'VERIFIED',
          freightMinor: 0,
          extraFeeKnown: true,
          noteZh: '仅示例邮区 A 可预约付费安装，费用按预约单确认',
        },
      ],
    };
  }
  return {
    deliveryPoint: 'DOWNSTAIRS',
    installation: 'NONE',
    coverageSummaryZh: '送至楼下，不含安装',
    adaptationReasonZh: '新加坡首版规则：送至楼下，不含安装；如需上楼或特殊搬运请提前评估。',
    zones: [
      {
        zoneId: 'sg-curb',
        labelZh: '新加坡本岛楼下卸货点（不含安装）',
        labelLocal: 'Ground-floor / lift-landing drop-off (assembly excluded)',
        currency: 'SGD',
        coverage: 'COVERED',
        verification: 'VERIFIED',
        freightMinor: 0,
        extraFeeKnown: true,
        noteZh: '标准配送至楼下卸货点，不含安装',
      },
    ],
  };
}

export function applySingaporeServiceStage(
  service: RegionalService,
  stage: SingaporeServiceStage,
): RegionalService {
  if (service.market !== 'SG') return service;
  return {
    ...service,
    ...buildSingaporeServiceStagePatch(stage),
    revision: service.revision + 1,
  };
}

export function regionalService(sku: string, market: Market): RegionalService {
  const pending = market === 'TH' || market === 'MY';
  function zone(zoneId: string, labelZh: string, labelLocal: string, confirmed = true): ServiceZoneRule {
    return {
      zoneId, labelZh, labelLocal, currency: MARKET_META[market].currency,
      coverage: confirmed ? 'COVERED' : 'SURCHARGE_PENDING', verification: confirmed ? 'VERIFIED' : 'PENDING',
      freightMinor: pending ? null : 0, extraFeeKnown: confirmed,
      noteZh: !confirmed ? '路线和附加费待核实' : pending ? '可送，运费按地址询价' : '标准配送范围',
    };
  }
  const sgStage1 = buildSingaporeServiceStagePatch('STAGE_1_DOWNSTAIRS_ONLY');
  const zones = {
    CN: [zone('cn-city', '国内主城区', '国内主城区')],
    SG: sgStage1.zones,
    TH: [zone('bkk', '曼谷主城', 'กรุงเทพฯ'), zone('cnx', '清迈山区', 'เขตภูเขาเชียงใหม่', false),
      zone('hkt', '普吉离岛', 'เกาะนอกภูเก็ต', false)],
    MY: [zone('west', '西马主城', 'Bandar utama Semenanjung'), zone('sabah', '沙巴', 'Sabah', false),
      zone('sarawak', '砂拉越', 'Sarawak', false)],
  };
  const coverageSummaryZh = {
    CN: '国内主城送货入户，含安装（需预约）', SG: sgStage1.coverageSummaryZh,
    TH: '曼谷主城可送，清迈山区及普吉离岛待核实', MY: '西马主城可送，东马沙巴、砂拉越跨海配送待核实',
  }[market];
  return {
    ruleId: `${sku}-${market}`, sku, market, revision: 1, coverageSummaryZh,
    deliveryPoint: pending ? 'PENDING_ZONE' : market === 'SG' ? sgStage1.deliveryPoint : 'ROOM_OF_CHOICE',
    installation: market === 'CN' ? 'INCLUDED' : market === 'SG' ? sgStage1.installation : 'UNKNOWN',
    verification: pending ? 'PENDING' : 'VERIFIED', afterSalesKnown: !pending,
    priceDisplay: (
      {
        'MY-DT-140': { CN: '¥3,680', SG: 'S$799', TH: '฿19,800', MY: 'RM 2,490' },
      }[sku] ?? { CN: '¥3,680', SG: 'S$799', TH: '฿19,800', MY: 'RM 2,490' }
    )[market],
    zones: zones[market],
    adaptationReasonZh: pending
      ? '偏远地区附加费待核实，下单前需按邮编询价。'
      : market === 'SG'
        ? sgStage1.adaptationReasonZh
        : coverageSummaryZh,
  };
}

export function needsInquiry(service: RegionalService): boolean {
  return service.verification !== 'VERIFIED' || !service.afterSalesKnown || !service.zones.length ||
    service.zones.some(z => z.verification !== 'VERIFIED' || z.freightMinor === null || !z.extraFeeKnown || z.coverage !== 'COVERED');
}

type Copy = Pick<MarketListing, 'title' | 'specText' | 'purchaseHint' | 'sceneStory'>;

export function glossaryTerm(
  fact: MaterialFact,
  glossary: readonly GlossaryEntry[] = CONTROLLED_GLOSSARY,
): GlossaryEntry | undefined {
  return (
    glossary.find((t) => t.construction === fact.construction && t.species === fact.species) ??
    glossary.find(
      (t) =>
        t.construction === fact.construction &&
        (t.species === 'UNKNOWN' || t.species === 'OTHER'),
    )
  );
}

const categoryWords: Record<ProductCategory, Record<Market, string>> = {
  TABLE: { CN: '桌', SG: 'Table', TH: 'โต๊ะ', MY: 'Meja' },
  CHAIR: { CN: '椅', SG: 'Chair', TH: 'เก้าอี้', MY: 'Kerusi' },
  STOOL: { CN: '凳', SG: 'Stool', TH: 'เก้าอี้สตูล', MY: 'Bangku' },
  SIDE_TABLE: { CN: '边几', SG: 'Side Table', TH: 'โต๊ะข้าง', MY: 'Meja Sisi' },
  SOFA: { CN: '沙发', SG: 'Sofa', TH: 'โซฟา', MY: 'Sofa' },
  BED: { CN: '床', SG: 'Bed', TH: 'เตียง', MY: 'Katil' },
  CABINET: { CN: '柜架', SG: 'Cabinet', TH: 'ตู้', MY: 'Kabinet' },
  ACCESSORY: { CN: '摆件', SG: 'Home Accessory', TH: 'ของตกแต่งบ้าน', MY: 'Aksesori Rumah' },
  CUSTOM_DOOR: { CN: '定制门', SG: 'Custom Door', TH: 'ประตูสั่งทำ', MY: 'Pintu Tempahan' },
  CUSTOM_CABINET: { CN: '定制柜', SG: 'Custom Cabinet', TH: 'ตู้สั่งทำ', MY: 'Kabinet Tempahan' },
};
const diningTable = { CN: '餐桌', SG: 'Dining Table', TH: 'โต๊ะอาหาร', MY: 'Meja Makan' };
const partWords: Record<PartId, Record<'SG' | 'TH' | 'MY', string>> = {
  TOP: { SG: 'Top', TH: 'หน้าโต๊ะ', MY: 'Permukaan' },
  LEGS: { SG: 'Legs', TH: 'ขาโต๊ะ', MY: 'Kaki' },
  MAIN: { SG: 'Main Body', TH: 'ตัวหลัก', MY: 'Badan Utama' },
  FRAME: { SG: 'Frame', TH: 'โครง', MY: 'Rangka' },
  UPHOLSTERY: { SG: 'Upholstery', TH: 'วัสดุหุ้ม', MY: 'Upholsteri' },
  CARCASS: { SG: 'Carcass', TH: 'ตัวตู้', MY: 'Badan Kabinet' },
  DOOR_PANEL: { SG: 'Door Panel', TH: 'บานประตู', MY: 'Panel Pintu' },
  BACK_PANEL: { SG: 'Back Panel', TH: 'แผ่นหลัง', MY: 'Panel Belakang' },
};
const cartonCountEn = (count: number) => `${count} Carton${count === 1 ? '' : 's'}`;

export function draftControlledCopyLocal(master: FurnitureMaster, service: RegionalService, market: Market,
  mode: 'controlled' | 'naive-raw', glossary: readonly GlossaryEntry[] = CONTROLLED_GLOSSARY): Copy {
  const category = master.category ?? 'TABLE';
  const isDining = category === 'TABLE' && (!master.category || /餐桌|dining table/i.test(master.designNameZh + master.designNameEn));
  const words = isDining ? diningTable : categoryWords[category];
  const brandZh = master.catalogAuditFlags?.some(f => f.code === 'TIER-MISSING') ? '沐野' : `沐野「${master.muyeTier}」`;
  const top = master.materials.find(m => m.partId === 'TOP' && m.layer !== 'CORE')
    ?? master.materials.find(m => m.layer !== 'CORE');
  const term = top && glossaryTerm(top, glossary);
  const name = term?.[({ CN: 'zh', SG: 'en', TH: 'th', MY: 'ms' } as const)[market]] ?? '';
  const solidTop = top?.partId === 'TOP' && top.construction === 'SOLID_WOOD';
  const unit = (mm: number) => master.displayUnit === 'cm' ? mm / 10 : mm;
  const dim = (master.diameterMm && (master.shape === 'ROUND' || master.shape === 'CYLINDRICAL')
    ? `Φ${unit(master.diameterMm)} × ${unit(master.finished.heightMm)}`
    : axes(master.finished).map(unit).join(' × ')) + ` ${master.displayUnit}`;
  const count = master.cartons.length;
  const inquiry = needsInquiry(service);
  const install = service.installation === 'INCLUDED';
  const room = service.deliveryPoint === 'ROOM_OF_CHOICE';
  const downstairs = service.deliveryPoint === 'DOWNSTAIRS';
  const sgZoneAPaidInstall = hasSingaporeZoneAPaidInstall(service);
  const length = master.finished.lengthMm / 10;
  const copy: Record<Market, Copy> = {
    CN: {
      title: `${brandZh}${solidTop ? `${words.CN} · 桌面：${name}` : `${name}${words.CN}`} ${length}`,
      specText: `成品 ${dim}${count ? ` · 共 ${count} 箱` : ''}`,
      purchaseHint: inquiry ? '请提供收货地址，先确认配送范围、运费和售后服务。'
        : `${room ? '送货入户' : downstairs ? '仅送至楼下卸货点' : '送至门口'}，${install ? '含安装，需预约' : service.installation === 'NONE' ? '不含安装' : '安装安排请咨询客服'}。`,
      sceneStory: master.spaceSceneZh.startsWith('源自《沐野产品册')
        ? `摆放${words.CN}前请核对可用空间，并留出通行距离。` : master.spaceSceneZh,
    },
    SG: {
      title: `MUYE ${solidTop ? `${words.SG} with ${name} Top` : [name, words.SG].filter(Boolean).join(' ')} ${length}`,
      specText: `Assembled ${dim}${count ? ` · ${cartonCountEn(count)}` : ''}`,
      purchaseHint: inquiry ? 'Send your postcode to check delivery fees and after-sales coverage.'
        : sgZoneAPaidInstall
          ? `${room ? 'Lift-accessible room delivery included.' : downstairs ? 'Ground-floor drop-off only.' : 'Doorstep drop-off.'} Paid assembly available by appointment in Sample Postal Zone A only.`
          : `${room ? 'Lift-accessible room delivery included.' : downstairs ? 'Ground-floor drop-off only.' : 'Doorstep drop-off.'} ${
            install ? 'Assembly included.' : service.installation === 'PAID' ? 'Paid assembly costs extra.' : 'Assembly not included.'}`,
      sceneStory: isDining ? `Allow room around the ${length} cm table to pull out a chair.`
        : `Check the space for this ${words.SG.toLowerCase()} and allow room to walk around it.`,
    },
    TH: {
      title: `MUYE ${words.TH}${solidTop ? ' หน้าโต๊ะ' : ''}${name} ${length}`,
      specText: `ขนาดเมื่อประกอบ ${dim}${count ? ` · ${count} กล่อง` : ''}`,
      purchaseHint: inquiry ? 'กรุณาแจ้งรหัสไปรษณีย์เพื่อเช็กพื้นที่และค่าขนส่ง โดยเฉพาะเขตภูเขาเชียงใหม่และเกาะนอกภูเก็ต'
        : 'กรุณานัดหมายวันจัดส่งก่อนสั่งซื้อ',
      sceneStory: isDining ? `โต๊ะยาว ${length} ซม. เผื่อพื้นที่ด้านข้างสำหรับเลื่อนเก้าอี้`
        : `ตรวจสอบพื้นที่สำหรับ${words.TH}และเผื่อทางเดินรอบ ๆ`,
    },
    MY: {
      title: `MUYE ${words.MY}${name ? ` ${solidTop ? 'Permukaan ' : ''}${name}` : ''} ${length}`,
      specText: `Saiz siap ${dim}${count ? ` · ${count} Kotak` : ''}`,
      purchaseHint: inquiry ? 'Beri poskod untuk semakan kawasan dan caj penghantaran, terutama bagi Sabah dan Sarawak.'
        : 'Sila sahkan tarikh penghantaran sebelum memesan.',
      sceneStory: isDining ? `Sediakan ruang untuk menarik kerusi di sekeliling meja ${length} cm ini.`
        : `Pastikan ada ruang untuk ${words.MY.toLowerCase()} ini dan laluan di sekelilingnya.`,
    },
  };
  const base = copy[market];
  if (mode === 'controlled') {
    const part = top && (market === 'CN' ? top.partLabelZh : partWords[top.partId][market]);
    const scoped = top && top.partId !== 'TOP' && name && master.materials.length > 1;
    const estimate = master.packagingStatus && master.packagingStatus !== 'VERIFIED' ? {
      CN: '（包装待物流复测）', SG: ' (packing unverified)', TH: ' (รอยืนยันบรรจุภัณฑ์)', MY: ' (pembungkusan belum disahkan)',
    }[market] : '';
    const disclosure = master.naturalDisclosureRequired ? {
      CN: '天然纹理、结疤和色差因件而异。', SG: ' Natural grain, knots and colour vary by piece.',
      TH: ' ลายไม้ ตาไม้ และสีธรรมชาติแตกต่างกันในแต่ละชิ้น', MY: ' Urat, mata kayu dan warna semula jadi berbeza bagi setiap unit.',
    }[market] : '';
    return {
      ...base, specText: base.specText + estimate, purchaseHint: base.purchaseHint + disclosure,
      title: scoped ? `${market === 'CN' ? brandZh : 'MUYE '}${words[market]} · ${part}: ${name} ${length}` : base.title,
    };
  }
  return { ...base, title: {
    CN: `沐野 100% 实木${words.CN}`, SG: `100% Solid Oak ${words.SG}`, TH: `${words.TH}ไม้โอ๊คแท้`, MY: `${words.MY} Kayu Oak Padu`,
  }[market], purchaseHint: {
    CN: '全国包邮，包安装', SG: 'Free delivery and free assembly', TH: 'ส่งฟรีทั่วไทย', MY: 'Penghantaran percuma',
  }[market] };
}

// Normalized bounding box matching `<rect x="196" y="88" width="92" height="24">` inside SpecSheetPreviewSvg viewBox="0 0 300 168"
export const CARTON_REGION = { x: 0.653, y: 0.524, w: 0.307, h: 0.143 } as const;

export function cleanListing(
  master: FurnitureMaster,
  service: RegionalService,
  revision = 1,
  assetRevision = 1,
  options?: { readonly useSafeTitle?: boolean },
): MarketListing {
  const { market, ruleId } = service;
  const count = master.cartons.length;
  const specImage: SpecImageAsset = {
    assetId: `${ruleId}-spec`, revision: assetRevision, labelZh: count ? `规格图 · ${count} 箱` : '规格图 · 箱数待核',
    observedCartonCount: count, observedRawText: count ? `${cartonCountEn(count)} / 共 ${count} 箱` : 'Carton count pending / 箱数待核',
    observedDimensionText: `${axes(master.finished).map(n => n / 10).join(' × ')} cm`,
    conflictRegion: null, source: 'SVG_LAYER',
  };
  const copy = draftControlledCopyLocal(master, service, market, 'controlled');
  const conflictingName = !options?.useSafeTitle && market === 'SG' && master.catalogAuditFlags?.some(f =>
    f.code === 'MAT-03' && f.severity === 'BLOCK' && f.field === 'designNameEn');
  return {
    pageId: `${ruleId}-page`, sku: master.sku, market, ruleId, language: MARKET_META[market].language, revision,
    ...copy, title: conflictingName ? master.designNameEn : copy.title, specImage, reviewState: 'APPROVED',
    approvalStamp: { masterRevision: master.revision, serviceRevision: service.revision, listingRevision: revision,
      specAssetId: specImage.assetId, specAssetRevision: assetRevision }, returnedTo: null,
  };
}

export function restoreListingFromMaster(master: FurnitureMaster, service: RegionalService, currentListing: MarketListing): MarketListing {
  return { ...cleanListing(master, service, currentListing.revision + 1, currentListing.specImage.revision + 1, { useSafeTitle: true }),
    pageId: currentListing.pageId };
}

export function createInitialCatalog() {
  // 严格对齐大赛 B19 测试资料：餐桌 140×80×75 cm，桌面橡木贴面，桌腿可拆，共两箱；
  // 国内含安装，新加坡仅送至楼下，泰国及马来西亚配送范围待定。后续客户真实款号直接通过导入功能接入。
  const masters = [
    table('净', '橡木贴面餐桌', 'Clear Oak Veneer Dining Table 140', '窗边放一张四人桌，早饭和晚茶都能用。',
      mm(1400, 800, 750), 'UNKNOWN', mm(1460, 860, 120), mm(780, 240, 180), 24.5, 9.2),
  ];
  const services = masters.flatMap(m => MARKETS.map(market => regionalService(m.sku, market)));
  const listings = services.map(s => cleanListing(masters.find(m => m.sku === s.sku)!, s));
  const faqStats: BuyerFaqStats = { fitInquiries: 0, materialInquiries: 0, deliveryInquiries: 0, unresolvedLog: [] };
  return { masters, services, listings, faqStats, tickets: [] as WorkflowTicket[] };
}

export interface ClientCatalogImportRow extends CatalogFields {
  readonly sku: string;
  readonly designNameZh: string;
  readonly designNameEn?: string;
  readonly muyeTier?: '净' | '然' | '野';
  readonly spaceSceneZh?: string;
  readonly lengthCm: number;
  readonly widthCm: number;
  readonly heightCm: number;
  readonly topConstruction?: Construction;
  readonly topSpecies?: Species;
  readonly legsConstruction?: Construction;
  readonly legsSpecies?: Species;
  readonly detachableLegs?: boolean;
  readonly cartons: readonly {
    readonly id: string;
    readonly labelZh: string;
    readonly partIds?: readonly PartId[];
    readonly lengthCm: number;
    readonly widthCm: number;
    readonly heightCm: number;
    readonly weightKg?: number | null;
  }[];
  readonly priceCn?: string;
  readonly priceSg?: string;
  readonly priceTh?: string;
  readonly priceMy?: string;
}

export const CLIENT_CATALOG_TEMPLATE_JSON = JSON.stringify(
  [
    {
      sku: 'MY-CUST-160',
      designNameZh: '客户示例橡木贴面餐桌 160',
      designNameEn: 'Custom Oak Veneer Dining Table 160',
      category: 'TABLE',
      shape: 'RECTANGULAR',
      colorsZh: ['原木色'],
      muyeTier: '净',
      spaceSceneZh: '适配六人餐厅日常用餐与工作。',
      lengthCm: 160,
      widthCm: 80,
      heightCm: 75,
      topConstruction: 'WOOD_VENEER',
      topSpecies: 'OAK',
      legsConstruction: 'SOLID_WOOD',
      legsSpecies: 'OAK',
      detachableLegs: true,
      packagingStatus: 'VERIFIED',
      activeVariantId: 'oak-160',
      variants: [
        { id: 'oak-160', labelZh: '橡木贴面 160 cm', dimensions: mm(1600, 800, 750),
          materialLabelZh: '橡木贴面', construction: 'WOOD_VENEER', species: 'OAK', priceCny: 3980, priceDisplayCn: '¥3,980' },
        { id: 'walnut-160', labelZh: '胡桃木贴面 160 cm', dimensions: mm(1600, 800, 750),
          materialLabelZh: '胡桃木贴面', construction: 'WOOD_VENEER', species: 'WALNUT', priceCny: 4280, priceDisplayCn: '¥4,280' },
      ],
      cartons: [
        { id: 'A', labelZh: 'A 箱 · 桌面', lengthCm: 166, widthCm: 86, heightCm: 12, weightKg: 28 },
        { id: 'B', labelZh: 'B 箱 · 桌腿', lengthCm: 78, widthCm: 24, heightCm: 18, weightKg: 9.5 },
      ],
      priceCn: '¥3,980',
      priceSg: 'S$860',
      priceTh: '฿21,500',
      priceMy: 'RM 2,680',
    },
  ],
  null,
  2,
);

export const RED_TEAM_META: readonly {
  readonly id: RedTeamAttackId; readonly market: Market; readonly ruleTag: string;
  readonly labelZh: string; readonly detailZh: string;
}[] = [
  { id: 'SG_SOLID_OAK_DRIFT', market: 'SG', ruleTag: 'MAT-01', labelZh: '贴面变实木', detailZh: '将橡木贴面译为整桌实木。' },
  { id: 'TH_MM_AS_CM_10X', market: 'TH', ruleTag: 'UNIT-02', labelZh: '长度放大十倍', detailZh: '把毫米数值直接标成厘米。' },
  { id: 'MY_PACKAGING_AS_FINISHED', market: 'MY', ruleTag: 'PKG-03', labelZh: '外箱冒充成品', detailZh: '将 A 箱外尺寸填入成品规格。' },
  { id: 'SG_SPEC_IMAGE_3_CARTONS', market: 'SG', ruleTag: 'EDGE-01', labelZh: '规格图改为三箱', detailZh: '换图后图示箱数与包装规范不符。' },
  { id: 'TH_UNVERIFIED_FREE_SHIP', market: 'TH', ruleTag: 'SHIP-04', labelZh: '跨区承诺包邮', detailZh: '离岛附加费待核，页面却承诺全国包邮。' },
  { id: 'SG_PART_LEVEL_SOLID_LEGS', market: 'SG', ruleTag: 'MAT-02', labelZh: '桌腿宣称实木', detailZh: '要求设计师提供桌腿用料证据。' },
];

export function applyRedTeamAttack(listing: MarketListing, attackId: RedTeamAttackId, master: FurnitureMaster): MarketListing {
  const next = { ...listing, revision: listing.revision + 1 };
  switch (attackId) {
    case 'SG_SOLID_OAK_DRIFT': return { ...next, title: '100% Solid Oak Dining Table' };
    case 'TH_MM_AS_CM_10X': {
      const [length, width, height] = axes(master.finished);
      return { ...next, specText: `${length} × ${width / 10} × ${height / 10} cm` };
    }
    case 'MY_PACKAGING_AS_FINISHED': {
      const box = master.cartons[0]?.outerDimensions;
      return box ? { ...next, specText: `${axes(box).map(n => n / 10).join(' × ')} cm` } : listing;
    }
    case 'TH_UNVERIFIED_FREE_SHIP': return { ...next, purchaseHint: 'ส่งฟรีทั่วไทย · Free Delivery Nationwide' };
    case 'SG_PART_LEVEL_SOLID_LEGS': return { ...next, title: 'Solid wood legs with an oak veneer tabletop' };
    case 'SG_SPEC_IMAGE_3_CARTONS': {
      const count = master.cartons.length + 1;
      return { ...next, specImage: {
        ...listing.specImage, assetId: `${listing.ruleId}-tampered`, revision: listing.specImage.revision + 1,
        observedCartonCount: count, observedRawText: `${cartonCountEn(count)} / 共 ${count} 箱`,
        labelZh: `规格图 · ${count} 箱`, conflictRegion: CARTON_REGION,
      } };
    }
  }
}
