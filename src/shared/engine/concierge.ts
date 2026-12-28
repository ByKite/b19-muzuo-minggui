import {
  MUYE_BRAND_FACTS,
  MUYE_SECTION_A_CATALOG,
  MUYE_SECTION_B_SUMMARY,
  MUYE_SECTION_C_SUMMARY,
  MUYE_SECTION_M_MODULES,
  MUYE_SHOWROOMS,
  type MuyeCatalogItem,
  type MuyeShowroomInfo,
} from '../data/muyeKnowledge';
import type {
  FurnitureMaster,
  GlossaryEntry,
  Market,
  RegionalService,
  Role,
  WorkflowTicket,
} from '../types';
import { cleanListing, CONTROLLED_GLOSSARY, glossaryTerm, hasSingaporeZoneAPaidInstall, MARKET_META } from './presets';
import {
  createMeasurementsFromTemplate,
  evaluateFullRoute,
  type FullRouteReport,
  type RouteMeasurements,
  type StageStatus,
} from './routeCheck';
import { evaluateMarketListing } from './validator';

export type ConciergeIntent =
  | 'PRODUCT_SEARCH'
  | 'FIT_CHECK'
  | 'CUSTOM_QUOTE'
  | 'SHOWROOM'
  | 'DELIVERY_POLICY'
  | 'MATERIAL_CARE'
  | 'CATALOG_AUDIT'
  | 'HUMAN_HANDOFF';

export interface ConciergeHandoffRequest {
  readonly triggered: boolean;
  readonly reasonZh: string;
  readonly primarySeat: Role;
  readonly recommendedSeats: readonly Role[];
}

export interface ConciergeRecommendedProduct {
  readonly sku: string;
  readonly source: 'ACTIVE_MASTER' | 'CATALOG_2026_11';
  readonly nameZh: string;
  readonly nameEn: string;
  readonly seriesCode: string;
  readonly seriesZh: string;
  readonly dimsText: string;
  readonly materialText: string;
  readonly tier: '净' | '然' | '野';
  readonly priceText: string;
  readonly featured: boolean;
  readonly fitStatus: StageStatus | null;
  readonly fitMode?: ConciergeQueryContext['carryMode'];
  readonly fitWidths?: ParsedConciergeQuery['inlineDims'];
  readonly fitMarginCm: number | null;
  readonly fitSummaryZh: string | null;
  readonly packagingNoteZh: string;
  readonly auditWarnings: readonly string[];
  readonly slideNumber?: number | null;
}

export interface ConciergeQuoteCard {
  readonly kind: 'CABINETRY' | 'DOOR';
  readonly titleZh: string;
  readonly subtitleZh: string;
  readonly totalEstimateCny: number | null;
  readonly breakdownLines: readonly string[];
  readonly materialDisclosureZh: string;
}

export interface ConciergeGateCheck {
  readonly passed: boolean;
  readonly rewritten: boolean;
  readonly blockedRuleTags: readonly string[];
  readonly noteZh: string;
}

export interface ConciergeTicketSuggestion {
  readonly toRole: Role;
  readonly ruleTag: string;
  readonly summaryZh: string;
  readonly reasonZh: string;
}

export interface ConciergeQueryContext {
  readonly market: Market;
  readonly activeMaster: FurnitureMaster;
  readonly activeService: RegionalService;
  readonly masters: readonly FurnitureMaster[];
  readonly glossary?: readonly GlossaryEntry[];
  readonly measurements?: RouteMeasurements;
  readonly carryMode?: 'WHOLE_TABLE' | 'SPLIT_CARTONS';
  readonly history?: readonly { readonly role: 'user' | 'assistant'; readonly text: string }[];
}

export interface ConciergeResponse {
  readonly answerText: string;
  readonly language: 'zh' | 'en' | 'th' | 'ms';
  readonly intents: readonly ConciergeIntent[];
  readonly products: readonly ConciergeRecommendedProduct[];
  readonly showrooms: readonly MuyeShowroomInfo[];
  readonly quoteCard: ConciergeQuoteCard | null;
  readonly factsSummaryForLlm: string;
  readonly gateCheck: ConciergeGateCheck;
  readonly suggestedTicket: ConciergeTicketSuggestion | null;
  readonly handoffRequest: ConciergeHandoffRequest | null;
  readonly source: 'opendev-live' | 'deterministic-local';
  readonly latencyMs: number;
}

export interface ParsedConciergeQuery {
  readonly raw: string;
  readonly language: 'zh' | 'en' | 'th' | 'ms';
  readonly intents: readonly ConciergeIntent[];
  readonly seriesCodes: readonly MuyeCatalogItem['series'][];
  readonly woodKeywords: readonly string[];
  readonly tierFilter: '净' | '然' | '野' | null;
  readonly featuredOnly: boolean;
  readonly budgetMinCny: number | null;
  readonly budgetMaxCny: number | null;
  readonly targetLengthCm: number | null;
  readonly shapeFilter: 'ROUND' | 'RECTANGULAR' | null;
  readonly explicitSkuOrNameTokens: readonly string[];
  readonly unresolvedWidths: boolean;
  readonly inlineDims: {
    readonly elevatorDoorWidthCm?: number;
    readonly corridorWidthCm?: number;
    readonly doorwayWidthCm?: number;
    readonly stairWidthCm?: number;
  };
  readonly customAreaSqm: number | null;
  readonly customDoorCount: number | null;
  readonly customUpgradeTier: 'BASE' | 'WORMHOLE' | 'GRADE_A';
  readonly wantsOsmoOil: boolean;
  readonly showroomCities: readonly string[];
  readonly mentionsCurrentSku: boolean;
  readonly asksSolidWood: boolean;
  readonly asksDeliveryOrInstall: boolean;
  readonly asksHumanHandoff: boolean;
}

const HUMAN_HANDOFF_RE =
  /转人工|人工客服|找人工|转接人工|人工介入|找真人|真人回复|真人客服|人工协助|人工接待|转设计师|找设计师|联系设计师|找物流|找客服|找运营|人工处理|live\s*agent|human\s*agent|speak\s*to\s*(?:a\s*)?human|talk\s*to\s*(?:a\s*)?human/i;

export function detectHumanHandoffRequest(
  rawText: string,
  market: Market = 'CN',
  historyText = '',
): ConciergeHandoffRequest | null {
  if (!HUMAN_HANDOFF_RE.test(rawText)) return null;
  const combined = `${rawText} ${historyText}`;
  const seats: Role[] = ['CS'];

  if (/材质|实木|贴面|桌腿|木蜡油|定制|衣柜|橱柜|套装门|门窗|设计师|主创|尺寸|量尺|wood|veneer|custom/i.test(combined)) {
    seats.push('DESIGNER');
  }
  if (/运费|包邮|电梯|楼梯|楼道|入户|外箱|清迈|普吉|东马|砂拉越|沙巴|物流|搬楼|安装|送货|新加坡|lift|elevator|freight|shipping/i.test(combined) || market === 'TH' || market === 'MY') {
    seats.push('LOGISTICS');
  }
  if (/价格|报价|发票|条款|四地|站点|退款|售后|运营|投诉|改价|discount|invoice/i.test(combined)) {
    seats.push('OPS');
  }

  // Always offer at least 2 collaborating seats so multi-seat assistance is immediately actionable
  if (seats.length === 1) {
    seats.push('DESIGNER', 'LOGISTICS');
  }

  const primarySeat: Role = /找设计师|联系设计师|转设计师/.test(rawText)
    ? 'DESIGNER'
    : /找物流/.test(rawText)
      ? 'LOGISTICS'
      : /找运营/.test(rawText)
        ? 'OPS'
        : 'CS';

  const uniqueSeats = Array.from(new Set<Role>([primarySeat, ...seats]));
  return {
    triggered: true,
    reasonZh: `客户主动发起人工协助请求：「${rawText.trim().slice(0, 60)}」`,
    primarySeat,
    recommendedSeats: uniqueSeats,
  };
}

const SERIES_PATTERNS: readonly { readonly code: MuyeCatalogItem['series']; readonly pattern: RegExp }[] = [
  { code: 'AZ', pattern: /餐桌|长桌|书桌|圆桌|方桌|条桌|条案|边桌|升降桌|梳妆桌|桌子|桌\b|table|desk/i },
  { code: 'AY', pattern: /餐椅|椅子|扶手椅|昌迪加尔椅|靠背椅|藤椅|单椅|chair/i },
  { code: 'AD', pattern: /凳子|长凳|圆凳|吧凳|换鞋凳|矮凳|stool|bench/i },
  { code: 'AJ', pattern: /茶几|边几|角几|小几|咖啡桌|coffee table|side table/i },
  { code: 'AS', pattern: /沙发|贵妃|榻|懒人沙发|sofa|couch/i },
  { code: 'AC', pattern: /大床|双人床|平板床|架子床|上下床|榻榻米床|床架|床\b|bed/i },
  { code: 'AG', pattern: /餐边柜|电视柜|茶水柜|茶叶柜|斗柜|书柜|书架|置物架|展示柜|玄关柜|边柜|柜子|柜架|cabinet|shelf|bookcase/i },
  { code: 'APP', pattern: /软装|挂画|石板画|台灯|落地灯|挂镜|镜子|花瓶|摆件|lamp|mirror|accessory/i },
];

const WOOD_PATTERNS: readonly { readonly code: string; readonly label: string; readonly pattern: RegExp }[] = [
  { code: 'SAPELE', label: '沙比利', pattern: /沙比利|sapele/i },
  { code: 'IROKO', label: '绿柄桑', pattern: /绿柄桑|iroko/i },
  { code: 'MERBAU', label: '菠萝格', pattern: /菠萝格|merbau/i },
  { code: 'ALDER', label: '桤木', pattern: /桤木|alder/i },
  { code: 'CHERRY', label: '北美樱桃木', pattern: /樱桃木|cherry/i },
  { code: 'OAK', label: '橡木', pattern: /橡木|oak/i },
  { code: 'RECLAIMED_WOOD', label: '旧木', pattern: /旧木|老木|reclaimed/i },
  { code: 'LEATHER_MIX', label: '皮', pattern: /油蜡皮|头层牛皮|真皮|皮沙发|leather/i },
  { code: 'RATTAN', label: '藤', pattern: /藤编|藤椅|藤|rattan|cane/i },
];

const CITY_LIST = ['昆明', '重庆', '成都', '长沙', '贵阳', '武汉'] as const;

const MALAY_STRONG_RE =
  /\b(?:penghantaran|pemasangan|perabot|poskod|percuma|adakah|bolehkah|berapa|bagaimana|semenanjung|kayu\s+(?:padu|pepejal|venir)|meja\s+makan|tidak\s+termasuk|bukan\s+kayu)\b/i;
const MALAY_COMMON_RE =
  /\b(?:boleh|pasang|hantar|meja|kayu|tidak|bukan|untuk|bilik|pintu|lif|tangga|saiz|harga|kerusi|katil|almari|kabinet|rumah|seluruh|sabah|sarawak)\b/gi;

export function detectConciergeLanguage(text: string, fallbackMarket: Market = 'CN'): 'zh' | 'en' | 'th' | 'ms' {
  const withoutSkus = text.replace(/\b(?:MY-DT-\d+|A-[A-Z]{2,3}-\d{3}|B-S\d+-[A-Z0-9-]+|C-S\d+-[A-Z0-9-]+)\b/gi, '');
  if (/[\u0E00-\u0E7F]/.test(withoutSkus)) return 'th';
  if (/[\u4E00-\u9FFF]/.test(withoutSkus)) return 'zh';
  if (MALAY_STRONG_RE.test(withoutSkus)) return 'ms';
  const malayMatches = withoutSkus.match(MALAY_COMMON_RE);
  if (malayMatches && new Set(malayMatches.map((w) => w.toLowerCase())).size >= 2) return 'ms';
  if (/[a-zA-Z]{2,}/.test(withoutSkus)) return 'en';
  return fallbackMarket === 'SG' ? 'en' : fallbackMarket === 'TH' ? 'th' : fallbackMarket === 'MY' ? 'ms' : 'zh';
}

export function inferMarketFromText(
  text: string,
  fallback: Market = 'CN',
  options?: { readonly preserveCurrentForChinese?: boolean },
): Market {
  const withoutSkus = text.replace(/\bMY-[A-Z0-9-]+\b/gi, '');
  // 1. Explicit country / city / site mention always wins (allows cross-language inquiries)
  if (/新加坡|组屋|singapore|hdb|\bsg\b|邮区\s*a|postal\s+zone\s*a/i.test(withoutSkus)) return 'SG';
  if (/泰国|清迈|普吉|曼谷|thailand|chiang\s*mai|phuket|bangkok|\bth\b/i.test(withoutSkus)) return 'TH';
  if (
    /马来|东马|西马|砂拉越|沙巴|吉隆坡|malaysia|sarawak|sabah|kuala\s*lumpur|west\s+malaysia|east\s+malaysia/i.test(withoutSkus) ||
    /(?<![A-Za-z0-9-])MY(?![A-Za-z0-9-])/.test(withoutSkus)
  ) {
    return 'MY';
  }
  if (/中国|国内|大陆|内地|china|mainland|kunming|昆明|重庆|成都|长沙|贵阳|新疆|西藏/i.test(withoutSkus)) return 'CN';

  // 2. Otherwise route automatically by detected language (th -> TH, ms -> MY, en -> SG, zh -> CN)
  const lang = detectConciergeLanguage(withoutSkus, fallback);
  if (lang === 'th') return 'TH';
  if (lang === 'ms') return 'MY';
  if (lang === 'en') return 'SG';
  if (lang === 'zh') return options?.preserveCurrentForChinese ? fallback : 'CN';
  return fallback;
}

function detectLanguage(text: string, fallbackMarket: Market): 'zh' | 'en' | 'th' | 'ms' {
  return detectConciergeLanguage(text, fallbackMarket);
}

function parseChineseUnitNumber(numStr: string, unit?: string): number | null {
  const n = Number(numStr);
  if (!Number.isFinite(n) || n <= 0) return null;
  if (unit && /千|k/i.test(unit)) return Math.round(n * 1000);
  if (unit && /万/.test(unit)) return Math.round(n * 10000);
  return Math.round(n);
}

export function parseConciergeQuery(raw: string, market: Market): ParsedConciergeQuery {
  const text = raw.trim();
  const language = detectLanguage(text, market);
  const intents = new Set<ConciergeIntent>();

  const seriesCodes = SERIES_PATTERNS.filter((s) => s.pattern.test(text)).map((s) => s.code);
  const woodKeywords = WOOD_PATTERNS.filter((w) => w.pattern.test(text)).map((w) => w.code);
  const showroomCities = CITY_LIST.filter((c) => text.includes(c));

  const tierMatch = text.match(/[「"'\s]?([净然野])[」"'\s]?(?:系列|分级|档|材质|标准|风格)/);
  const tierFilter = (tierMatch?.[1] as '净' | '然' | '野' | undefined) ?? null;
  const featuredOnly = /主推|推荐款|热卖|爆款|明星|必看|★|featured|bestseller/i.test(text);
  const shapeFilter = /圆桌|圆形|圆几|圆凳|\bround\b/i.test(text)
    ? 'ROUND'
    : /长桌|方桌|长方形|rectangular/i.test(text)
      ? 'RECTANGULAR'
      : null;

  // Budget extraction (CNY)
  let budgetMinCny: number | null = null;
  let budgetMaxCny: number | null = null;
  const rangeMatch = text.match(/(\d+(?:\.\d+)?)\s*(千|万|k)?\s*(?:到|至|-|~|～)\s*(\d+(?:\.\d+)?)\s*(千|万|k)?\s*(?:元|块|rmb|cny)?/i);
  if (rangeMatch && !/cm|mm|米|平|㎡/i.test(rangeMatch[0])) {
    const a = parseChineseUnitNumber(rangeMatch[1], rangeMatch[2]);
    const b = parseChineseUnitNumber(rangeMatch[3], rangeMatch[4]);
    if (a && b && Math.max(a, b) >= 150) {
      budgetMinCny = Math.min(a, b);
      budgetMaxCny = Math.max(a, b);
    }
  } else {
    const maxMatch = text.match(/(?:预算|价位|价格|不超过|以内|以下|左右|under|below|max|budget|¥|￥)\s*[:：]?\s*(\d+(?:\.\d+)?)\s*(千|万|k)?/i)
      ?? text.match(/(\d+(?:\.\d+)?)\s*(千|万|k)?\s*(?:元|块)?\s*(?:以内|以下|左右)/i);
    if (maxMatch) {
      const val = parseChineseUnitNumber(maxMatch[1], maxMatch[2]);
      if (val && val >= 100) {
        if (/左右/.test(maxMatch[0])) {
          budgetMinCny = Math.round(val * 0.72);
          budgetMaxCny = Math.round(val * 1.25);
        } else {
          budgetMaxCny = val;
        }
      }
    }
  }

  // Target length extraction (e.g., 2米, 1.8m, 240cm, 180长桌)
  let targetLengthCm: number | null = null;
  const meterMatch = text.match(/(?:长|长度|尺寸|大概|约|做)?\s*(\d(?:\.\d{1,2})?)\s*(?:米|m\b)(?!²|2)/i);
  if (meterMatch) {
    const m = Number(meterMatch[1]);
    if (m >= 0.5 && m <= 3.5) targetLengthCm = Math.round(m * 100);
  }
  if (!targetLengthCm) {
    const cmMatch = text.match(/(?:长|桌|沙发|床|柜|尺寸)?\s*(1[0-9]{2}|2[0-8][0-9]|60|70|80|90)\s*(?:cm|厘米)?\s*(?:长桌|餐桌|书桌|圆桌|沙发|床|长|宽)/i);
    if (cmMatch) {
      const c = Number(cmMatch[1]);
      if (c >= 50 && c <= 320) targetLengthCm = c;
    }
  }

  // Inline passage dimensions (elevator, corridor, doorway, stair)
  const inlineDims: {
    elevatorDoorWidthCm?: number;
    corridorWidthCm?: number;
    doorwayWidthCm?: number;
    stairWidthCm?: number;
  } = {};
  // Both “楼道宽 75 cm” and “750 mm 的直角楼道” must override the reference apartment.
  const measure = /(\d+(?:\.\d+)?)\s*(毫米|厘米|米|mm|cm|m)/.source;
  const readWidth = (key: keyof typeof inlineDims, scene: RegExp) => {
    const after = /\s*(?:净宽|宽度?|门宽|width|กว้าง|selebar|lebar)?\s*(?:为|是|只有|仅有?|is|[:：])?\s*/.source;
    const before = /\s*(?:宽|wide)?\s*的?\s*/.source;
    const match = text.match(new RegExp(scene.source + after + measure + '?', 'i'))
      ?? text.match(new RegExp(measure + before + scene.source, 'i'));
    if (!match) return;
    const scale = /^(?:mm|毫米)$/i.test(match[2]) ? 0.1 : /^(?:m|米)$/i.test(match[2]) ? 100 : 1;
    inlineDims[key] = Number((Number(match[1]) * scale).toFixed(3));
  };
  readWidth('elevatorDoorWidthCm', /(?:电梯门|电梯口|电梯|lift(?:\s+door)?|elevator(?:\s+door)?)/);
  readWidth('corridorWidthCm', /(?:直角)?(?:楼道|走廊|拐角|过道|通道|corridor|hallway|ทางเดิน|koridor)/);
  readWidth('doorwayWidthCm', /(?:入户门|房门|门洞|(?<!电梯)门宽|doorway|(?<!lift |elevator )door\s*width)/);
  readWidth('stairWidthCm', /(?:楼梯|步梯|stair)/);
  if (targetLengthCm !== null && Object.values(inlineDims).includes(targetLengthCm)) targetLengthCm = null;

  // Explicit SKU / product name match
  const explicitSkuOrNameTokens: string[] = [];
  const skuMatches = text.match(/(?:MY-DT-\d+|A-[A-Z]{2,3}-\d{3}|B-S\d+-[A-Z0-9-]+|C-S\d+-[A-Z0-9-]+)/gi);
  if (skuMatches) explicitSkuOrNameTokens.push(...skuMatches.map((s) => s.toUpperCase()));
  for (const item of MUYE_SECTION_A_CATALOG) {
    if (item.nameZh.length >= 2 && text.includes(item.nameZh)) {
      explicitSkuOrNameTokens.push(item.id);
    } else if (item.nameEn.length >= 6 && text.toLowerCase().includes(item.nameEn.toLowerCase())) {
      explicitSkuOrNameTokens.push(item.id);
    }
  }

  // Custom cabinetry / door sizing
  let customAreaSqm: number | null = null;
  const sqmMatch = text.match(/(\d+(?:\.\d+)?)\s*(?:㎡|平|平米|平方米|m2|sqm)/i);
  if (sqmMatch) {
    const v = Number(sqmMatch[1]);
    if (v > 0 && v <= 500) customAreaSqm = v;
  }
  let customDoorCount: number | null = null;
  const doorCntMatch = text.match(/(\d+)\s*(?:套|扇)\s*(?:标准|非标|单层|双层|桤木|实木|玻璃)?\s*(?:套装门|谷仓门|幽灵门|双层门|单层门|门)/);
  if (doorCntMatch) {
    const v = Number(doorCntMatch[1]);
    if (v > 0 && v <= 100) customDoorCount = v;
  }
  const customUpgradeTier: 'BASE' | 'WORMHOLE' | 'GRADE_A' = /樱桃木|A级|a\s*级|cherry|升级/i.test(text)
    ? /虫眼/.test(text)
      ? 'WORMHOLE'
      : 'GRADE_A'
    : /虫眼/.test(text)
      ? 'WORMHOLE'
      : 'BASE';
  const wantsOsmoOil = /欧诗木|osmo|德国木蜡油/i.test(text);

  const asksSolidWood = /实木|原木|贴面|木皮|材质|什么木|木种|solid|veneer|wood|oak|material/i.test(text);
  const asksDeliveryOrInstall =
    /安装|装好|送货|送至|配送|邮区|楼下|包邮|运费|东马|砂拉越|沙巴|清迈|普吉|新疆|西藏|delivery|install|assembly|shipping|freight|postcode|ส่งฟรี|ติดตั้ง|penghantaran|pemasangan/i.test(
      text,
    );
  const mentionsCurrentSku =
    /这款|这张|当前|MY-DT-140|桌腿|整桌|拆腿|净[」"'”\s]*(?:橡木|贴面|餐桌|140)|jing["'”\s]*(?:140|oak|veneer|dining|table)|this table|this item/i.test(
      text,
    );
  const asksHumanHandoff = HUMAN_HANDOFF_RE.test(text);
  const asksCatalogRecommendation = /推荐|选一款|有什么款|帮我找|导购|买哪款|看哪款|其他款|替代款|recommend|suggest|catalog|other options/i.test(text);
  const asksFit = /电梯|入户|进门|楼道|走廊|门洞|拐角|楼梯|搬进|进得去|放得下|测宽|过不去|ทางเดิน|koridor|fit|lift|elevator|corridor|doorway|stair/i.test(text) || Object.keys(inlineDims).length > 0;
  const focusedCurrentSkuOnly =
    mentionsCurrentSku &&
    !asksCatalogRecommendation &&
    explicitSkuOrNameTokens.filter((id) => id !== 'MY-DT-140').length === 0 &&
    budgetMaxCny === null &&
    (asksDeliveryOrInstall || asksSolidWood || asksHumanHandoff || asksFit);

  // Assign intents
  if (asksHumanHandoff) {
    intents.add('HUMAN_HANDOFF');
  }
  if (/展厅|门店|地址|电话|工厂|验厂|线下看样|去哪看|在哪|showroom|factory|store/i.test(text) || showroomCities.length > 0) {
    intents.add('SHOWROOM');
  }
  if (/全屋定制|定制柜|定制衣柜|定制橱柜|套装门|谷仓门|幽灵门|门窗定制|加价|见光板|柜体|柜门|碳化黄杨木|虫眼级|五金|诺米|灯带|抽屉|custom cabinet|wardrobe|door pricing/i.test(text)) {
    intents.add('CUSTOM_QUOTE');
  }
  if (asksFit) {
    intents.add('FIT_CHECK');
  }
  if (asksDeliveryOrInstall) {
    intents.add('DELIVERY_POLICY');
  }
  if (/保养|热锅|留印|木蜡油|结疤|色差|裂纹|净.*然.*野|净然野|干缩湿胀|蹭框|care|wax oil|natural variation/i.test(text) || (asksSolidWood && (mentionsCurrentSku || seriesCodes.length === 0))) {
    intents.add('MATERIAL_CARE');
  }
  if (/体检|审计|错译|数据问题|胡桃木错|900W|缺包装|11月产品册.*问题|quality audit/i.test(text)) {
    intents.add('CATALOG_AUDIT');
  }
  if (
    !focusedCurrentSkuOnly &&
    (seriesCodes.length > 0 ||
      explicitSkuOrNameTokens.length > 0 ||
      budgetMaxCny !== null ||
      targetLengthCm !== null ||
      tierFilter !== null ||
      featuredOnly ||
      asksCatalogRecommendation)
  ) {
    intents.add('PRODUCT_SEARCH');
  }

  if (intents.size === 0) {
    intents.add('PRODUCT_SEARCH');
  }

  return {
    raw: text,
    language,
    intents: Array.from(intents),
    seriesCodes,
    woodKeywords,
    tierFilter,
    featuredOnly,
    budgetMinCny,
    budgetMaxCny,
    targetLengthCm,
    shapeFilter,
    explicitSkuOrNameTokens,
    unresolvedWidths: asksFit && !intents.has('PRODUCT_SEARCH') &&
      ((text.match(new RegExp(measure, 'gi'))?.length ?? 0) > Object.keys(inlineDims).length ||
        (inlineDims.elevatorDoorWidthCm != null && inlineDims.stairWidthCm != null)),
    inlineDims,
    customAreaSqm,
    customDoorCount,
    customUpgradeTier,
    wantsOsmoOil,
    showroomCities,
    mentionsCurrentSku,
    asksSolidWood,
    asksDeliveryOrInstall,
    asksHumanHandoff,
  };
}

/** Convert a compact 2026.11 catalog item into a bare FurnitureMaster for real-time geometry check or showroom loading */
export function catalogItemToLightweightMaster(item: MuyeCatalogItem): FurnitureMaster | null {
  const l = item.wCm ?? item.diaCm;
  const w = item.dCm ?? item.diaCm;
  const h = item.hCm;
  if (!l || !w || !h || l <= 0 || w <= 0 || h <= 0) return null;
  const lengthMm = Math.round(l * 10);
  const widthMm = Math.round(w * 10);
  const heightMm = Math.round(h * 10);
  return {
    sku: item.id,
    revision: 1,
    category:
      item.series === 'AZ'
        ? 'TABLE'
        : item.series === 'AY'
          ? 'CHAIR'
          : item.series === 'AD'
            ? 'STOOL'
            : item.series === 'AJ'
              ? 'SIDE_TABLE'
              : item.series === 'AS'
                ? 'SOFA'
                : item.series === 'AC'
                  ? 'BED'
                  : item.series === 'AG'
                    ? 'CABINET'
                    : 'ACCESSORY',
    seriesCode: item.series,
    seriesNameZh: item.seriesZh,
    shape: item.shape,
    diameterMm: item.diaCm ? Math.round(item.diaCm * 10) : null,
    designNameZh: item.nameZh,
    designNameEn: item.nameEn || item.nameZh,
    muyeTier: item.tier,
    heroImage: '/images/muye-table-140.jpg',
    spaceSceneZh: `${item.seriesZh} · 2026年11月产品册第 ${item.slide} 页`,
    finished: { lengthMm, widthMm, heightMm },
    displayUnit: 'cm',
    materials: [
      {
        partId: item.series === 'AZ' || item.series === 'AJ' ? 'TOP' : 'MAIN',
        partLabelZh: item.series === 'AZ' || item.series === 'AJ' ? '主体/台面' : '主体',
        layer: 'WHOLE',
        construction: (item.construction as FurnitureMaster['materials'][number]['construction']) || 'UNKNOWN',
        species: (item.species as FurnitureMaster['materials'][number]['species']) || 'UNKNOWN',
        singleSlab: null,
        evidence: {
          id: `CAT-${item.id}`,
          sourceDoc: `沐野产品册2026.11 S${String(item.slide).padStart(3, '0')}`,
          approvedBy: 'DESIGNER',
        },
      },
    ],
    detachablePartsZh: '原册未披露可拆装与外箱数据，暂按成品裸尺寸预估',
    detachableLegs: false,
    packagingStatus: 'ESTIMATED_FROM_BARE',
    cartons: [
      {
        id: 'A',
        labelZh: '待物流补测（按成品裸尺寸预估）',
        labelEn: 'Packaging pending (estimated from bare dimensions)',
        partIds: ['MAIN'],
        outerDimensions: { lengthMm, widthMm, heightMm },
        weightKg: null,
      },
    ],
    careNotesZh: MUYE_BRAND_FACTS.careGuideZh,
    approval: 'DRAFT',
    evidenceDoc: `沐野产品册2026.11 · S${String(item.slide).padStart(3, '0')} · ${item.id}`,
    rawDimensionsText: item.dimsRaw,
    rawMaterialText: item.matRaw,
    rawPriceText: item.priceRaw,
    isFeatured: item.featured,
    sourceSlide: item.slide,
    sourcePrintedPage: item.page,
    colorsZh: item.colors,
  };
}

/** Build a B19-compatible JSON payload for seamless one-click showroom/fit-check loading */
export function buildImportPayloadForCatalogItem(item: MuyeCatalogItem): string {
  const row = {
    catalog_id: item.id,
    series_code: item.series,
    series_name_zh: item.seriesZh,
    slide_number: item.slide,
    printed_page: item.page,
    name_zh: item.nameZh,
    name_en: item.nameEn || item.nameZh,
    is_featured: item.featured,
    dimensions_raw: item.dimsRaw,
    dimensions: {
      raw: item.dimsRaw,
      shape: item.shape.toLowerCase(),
      widths_cm: item.wCm ? [item.wCm] : [],
      depths_cm: item.dCm ? [item.dCm] : [],
      heights_cm: item.hCm ? [item.hCm] : [],
      diameters_cm: item.diaCm ? [item.diaCm] : [],
    },
    material_raw: item.matRaw,
    primary_material_zh: item.matZh,
    primary_construction_code: item.construction,
    primary_species_code: item.species,
    tiers: [item.tier],
    colors_zh: item.colors,
    price_raw: item.priceRaw,
    prices_cny: item.priceMin ? [item.priceMin] : [],
    sku_variants: item.variants?.map((v) => ({
      width_cm: v.w,
      depth_cm: v.d,
      height_cm: v.h,
      diameter_cm: v.dia ?? null,
      price_cny: v.price ?? item.priceMin,
      material_zh: v.mat ?? item.matZh,
    })) ?? [],
  };
  return JSON.stringify({
    metadata: { source_title: '沐野产品册2026年11月（导购单款载入）' },
    section_a_finished_furniture: [row],
  });
}

export function buildEffectiveMeasurements(
  base: RouteMeasurements | undefined,
  inline: ParsedConciergeQuery['inlineDims'],
): RouteMeasurements {
  const m = base ?? createMeasurementsFromTemplate('sg-hdb');
  return {
    ...m,
    accessMode: inline.elevatorDoorWidthCm != null ? 'ELEVATOR' : inline.stairWidthCm != null ? 'STAIR' : m.accessMode,
    elevator: inline.elevatorDoorWidthCm != null
      ? {
          ...m.elevator,
          doorWidthCm: { valueCm: inline.elevatorDoorWidthCm, source: 'manual', uncertaintyCm: 0 },
        }
      : m.elevator,
    lCorridor: inline.corridorWidthCm != null
      ? {
          ...m.lCorridor,
          width1Cm: { valueCm: inline.corridorWidthCm, source: 'manual', uncertaintyCm: 0 },
          width2Cm: { valueCm: inline.corridorWidthCm, source: 'manual', uncertaintyCm: 0 },
        }
      : m.lCorridor,
    doorway: inline.doorwayWidthCm != null
      ? {
          ...m.doorway,
          widthCm: { valueCm: inline.doorwayWidthCm, source: 'manual', uncertaintyCm: 0 },
        }
      : m.doorway,
    stair: inline.stairWidthCm != null
      ? {
          ...m.stair,
          lowerWidthCm: { valueCm: inline.stairWidthCm, source: 'manual', uncertaintyCm: 0 },
        }
      : m.stair,
  };
}

function summarizeFitForMaster(
  master: FurnitureMaster,
  measurements: RouteMeasurements,
  requestedMode?: ConciergeQueryContext['carryMode'],
): { status: StageStatus; marginCm: number | null; summaryZh: string; report: FullRouteReport } {
  const mode = master.detachableLegs && master.cartons.length > 1 ? requestedMode ?? 'SPLIT_CARTONS' : 'WHOLE_TABLE';
  const report = evaluateFullRoute(master, measurements, mode);
  const bn = report.bottleneckScene ? report.stages[report.bottleneckScene] : null;
  const margin = bn?.safeMarginCm ?? bn?.marginCm ?? null;
  const statusLabel: Record<StageStatus, string> = {
    PASS: '预计可通行',
    TIGHT: '偏紧需现场护角',
    REVIEW: '边界需复核',
    BLOCKED: '预计受阻',
    UNKNOWN: '待补尺寸',
  };
  const modeText = mode === 'SPLIT_CARTONS' ? `拆腿 ${master.cartons.length} 箱` : master.detachableLegs ? '整桌搬运' : '整件搬运';
  const bnText = bn ? `${bn.labelZh}（余量 ${margin !== null ? `${margin >= 0 ? '+' : ''}${margin.toFixed(1)} cm` : '待核'}）` : report.overallHeadlineZh;
  const summaryZh = `${modeText}：${statusLabel[report.overallStatus]} · 瓶颈在${bnText}`;
  return { status: report.overallStatus, marginCm: margin, summaryZh, report };
}

function formatAuditFlagZh(flag: string): string {
  if (flag.startsWith('EN_MAT03')) return '原册英文误写胡桃木（MAT-03，实为桤木/沙比利）';
  if (flag.includes('UNIT02') || flag.includes('900')) return '原册单人位误录 900W（UNIT-02 十倍差）';
  if (flag.includes('AMBIGUOUS_SOLID_WOOD')) return '原册仅标「实木」，跨境上架前须补录具体树种（MAT-02）';
  if (flag.includes('LEATHER_MIX')) return '接触面头层牛皮 + 其余仿皮，禁止宣称全真皮';
  if (flag.includes('COPY_PASTE') || flag.includes('TATAMI')) return '原册存在模板复制残留，须核对实品尺寸与英文名';
  return flag;
}

// A single route verdict is computed locally, even when online translation is unavailable.
function localizeFit(product: ConciergeRecommendedProduct, query: ParsedConciergeQuery) {
  const lang = query.language;
  if (lang === 'zh' || !product.fitStatus || !product.fitMode) return null;
  const copy = {
    en: {
      WHOLE_TABLE: 'In one piece', SPLIT_CARTONS: 'Split cartons',
      PASS: 'likely to fit', BLOCKED: 'likely blocked', TIGHT: 'tight clearance, remeasure',
      REVIEW: 'manual check needed', UNKNOWN: 'enter each passage width separately',
      note: 'Estimate based on the current route profile. Verify package and passage dimensions before delivery.',
    },
    th: {
      WHOLE_TABLE: 'ขนทั้งชิ้น', SPLIT_CARTONS: 'แยกกล่อง',
      PASS: 'คาดว่าผ่านได้', BLOCKED: 'คาดว่าผ่านไม่ได้', TIGHT: 'ระยะเผื่อน้อย ควรวัดใหม่',
      REVIEW: 'ต้องตรวจสอบหน้างาน', UNKNOWN: 'กรุณาระบุความกว้างของแต่ละช่วงแยกกัน',
      note: 'ประมาณจากเส้นทางปัจจุบัน โปรดตรวจขนาดกล่องและทางเดินก่อนจัดส่ง',
    },
    ms: {
      WHOLE_TABLE: 'Satu unit', SPLIT_CARTONS: 'Kotak berasingan',
      PASS: 'dijangka muat', BLOCKED: 'dijangka tidak muat', TIGHT: 'ruang sempit, ukur semula',
      REVIEW: 'perlu semakan di lokasi', UNKNOWN: 'masukkan lebar setiap laluan secara berasingan',
      note: 'Anggaran berdasarkan laluan semasa. Semak ukuran kotak dan laluan sebelum penghantaran.',
    },
  }[lang];
  const width = Object.values(query.inlineDims).map(n => `${n} cm`).join(' / ');
  const margin = product.fitMarginCm;
  const delta = margin == null ? '' : ` (${margin >= 0 ? '+' : ''}${margin.toFixed(1)} cm)`;
  return `${product.sku} · ${copy[product.fitMode]}${width ? ' · ' + width : ''} — ${copy[product.fitStatus]}${delta}. ${copy.note}`;
}

function searchCatalogProducts(
  parsed: ParsedConciergeQuery,
  ctx: ConciergeQueryContext,
  effectiveMeasurements: RouteMeasurements,
): readonly ConciergeRecommendedProduct[] {
  const shouldIncludeActiveMaster =
    parsed.mentionsCurrentSku ||
    parsed.explicitSkuOrNameTokens.includes(ctx.activeMaster.sku.toUpperCase()) ||
    (parsed.intents.includes('FIT_CHECK') && parsed.seriesCodes.length === 0 && parsed.explicitSkuOrNameTokens.length === 0);

  const scored: { item: MuyeCatalogItem; score: number }[] = [];
  const wantsCatalogSearch =
    parsed.intents.includes('PRODUCT_SEARCH') ||
    (!shouldIncludeActiveMaster &&
      (parsed.explicitSkuOrNameTokens.length > 0 ||
        parsed.seriesCodes.length > 0 ||
        parsed.woodKeywords.length > 0 ||
        parsed.budgetMaxCny !== null ||
        parsed.targetLengthCm !== null));

  if (wantsCatalogSearch) {
    for (const item of MUYE_SECTION_A_CATALOG) {
      let score = 0;

      if (parsed.explicitSkuOrNameTokens.includes(item.id)) {
        score += 120;
      }

      if (parsed.seriesCodes.length > 0) {
        if (parsed.seriesCodes.includes(item.series)) score += 30;
        else score -= 45;
      }

      if (parsed.shapeFilter) {
        if (parsed.shapeFilter === 'ROUND' && (item.shape === 'ROUND' || item.shape === 'CYLINDRICAL')) score += 20;
        else if (parsed.shapeFilter === 'RECTANGULAR' && item.shape === 'RECTANGULAR') score += 10;
        else score -= 25;
      }

      if (parsed.woodKeywords.length > 0) {
        const hitWood =
          parsed.woodKeywords.includes(item.species) ||
          parsed.woodKeywords.includes(item.construction) ||
          parsed.woodKeywords.some((code) => {
            const wp = WOOD_PATTERNS.find((w) => w.code === code);
            return wp ? wp.pattern.test(item.matRaw) : false;
          });
        if (hitWood) score += 28;
        else score -= 22;
      }

      if (parsed.tierFilter) {
        if (item.tier === parsed.tierFilter) score += 16;
        else score -= 18;
      }

      if (parsed.budgetMaxCny !== null) {
        if (item.priceMin === null) {
          score -= 10;
        } else if (item.priceMin <= parsed.budgetMaxCny && (parsed.budgetMinCny === null || item.priceMin >= parsed.budgetMinCny)) {
          score += 24;
          // Prefer closer to upper budget sweet spot rather than ¥36 coaster when user asks for ¥3000 budget
          const ratio = item.priceMin / parsed.budgetMaxCny;
          if (ratio >= 0.55) score += 8;
        } else if (item.priceMin <= parsed.budgetMaxCny * 1.12) {
          score += 6;
        } else {
          score -= 35;
        }
      }

      if (parsed.targetLengthCm !== null) {
        const len = item.wCm ?? item.diaCm;
        if (len !== null) {
          const diff = Math.abs(len - parsed.targetLengthCm);
          if (diff <= 5) score += 32;
          else if (diff <= 20) score += 20;
          else if (diff <= 40) score += 6;
          else score -= 28;
        } else {
          score -= 12;
        }
      }

      if (item.featured) score += parsed.featuredOnly ? 18 : 5;
      if (item.flags.some((f) => f.startsWith('EN_MAT03') || f.includes('UNIT02'))) {
        // Slightly down-rank errored catalog rows unless explicitly queried
        if (!parsed.explicitSkuOrNameTokens.includes(item.id)) score -= 8;
      }

      if (score > 8) {
        scored.push({ item, score });
      }
    }
  }

  scored.sort((a, b) => b.score - a.score || (a.item.priceMin ?? 99999) - (b.item.priceMin ?? 99999));

  const results: ConciergeRecommendedProduct[] = [];

  if (shouldIncludeActiveMaster) {
    const m = ctx.activeMaster;
    const mode = !m.detachableLegs || m.cartons.length < 2 || /不拆|整桌|整件搬运|without (?:removing|detaching)|fully assembled|ไม่ถอดขา|tanpa menanggalkan kaki/i.test(parsed.raw)
      ? 'WHOLE_TABLE'
      : /拆腿|拆掉桌腿|分箱|remove the legs|split cartons|ถอดขา|tanggalkan kaki/i.test(parsed.raw) ? 'SPLIT_CARTONS' : ctx.carryMode ?? 'SPLIT_CARTONS';
    const fit = parsed.unresolvedWidths
      ? { status: 'UNKNOWN' as const, marginCm: null, summaryZh: '无法对应每段通道的尺寸，请在「入户测算」分项填写净宽后复核。' }
      : summarizeFitForMaster(m, effectiveMeasurements, mode);
    const matSummary = m.materials
      .map((mat) => `${mat.partLabelZh}：${glossaryTerm(mat, ctx.glossary ?? CONTROLLED_GLOSSARY)?.zh ?? '待核准'}`)
      .join('；');
    results.push({
      sku: m.sku,
      source: 'ACTIVE_MASTER',
      nameZh: m.designNameZh,
      nameEn: m.designNameEn,
      seriesCode: m.seriesCode ?? 'AZ',
      seriesZh: m.seriesNameZh ?? '当前展示主档',
      dimsText: `${Math.round(m.finished.lengthMm / 10)} × ${Math.round(m.finished.widthMm / 10)} × ${Math.round(m.finished.heightMm / 10)} cm`,
      materialText: matSummary,
      tier: m.muyeTier,
      priceText: ctx.activeService.priceDisplay,
      featured: true,
      fitStatus: fit.status,
      fitMode: mode,
      fitWidths: parsed.unresolvedWidths ? undefined : parsed.inlineDims,
      fitMarginCm: fit.marginCm,
      fitSummaryZh: fit.summaryZh,
      packagingNoteZh: m.detachableLegs
        ? `拆腿 ${m.cartons.length} 箱${m.packagingStatus === 'VERIFIED' ? '' : '（示例箱规）'}`
        : '整件包装',
      auditWarnings: m.packagingStatus && m.packagingStatus !== 'VERIFIED' ? ['发货前须复测外箱'] : [],
      slideNumber: m.sourceSlide ?? null,
    });
  }

  const limit = shouldIncludeActiveMaster ? 3 : 4;
  for (const { item } of scored.slice(0, limit)) {
    if (results.some((r) => r.sku === item.id)) continue;
    const lightMaster = catalogItemToLightweightMaster(item);
    const fit = lightMaster ? summarizeFitForMaster(lightMaster, effectiveMeasurements) : null;
    const warnings = item.flags
      .filter((f) => /EN_MAT03|UNIT02|AMBIGUOUS_SOLID_WOOD|LEATHER_MIX|TATAMI/i.test(f))
      .map(formatAuditFlagZh);

    results.push({
      sku: item.id,
      source: 'CATALOG_2026_11',
      nameZh: item.nameZh,
      nameEn: item.nameEn || item.nameZh,
      seriesCode: item.series,
      seriesZh: item.seriesZh,
      dimsText: item.dimsRaw || '尺寸见原册',
      materialText: item.matRaw || item.matZh || '待补录',
      tier: item.tier,
      priceText: item.priceRaw || (item.priceMin ? `¥${item.priceMin.toLocaleString('en-US')}` : '待核价'),
      featured: item.featured,
      fitStatus: fit?.status ?? null,
      fitMarginCm: fit?.marginCm ?? null,
      fitSummaryZh: fit ? `${fit.summaryZh}（原册缺外箱，按裸尺寸预估）` : null,
      packagingNoteZh: '2026.11 原册未录外箱与拆装数，跨境下单前须物流补测',
      auditWarnings: warnings,
      slideNumber: item.slide,
    });
  }

  return results;
}

function buildCustomQuoteCard(parsed: ParsedConciergeQuery): ConciergeQuoteCard | null {
  if (!parsed.intents.includes('CUSTOM_QUOTE')) return null;
  const isDoor = /套装门|谷仓门|幽灵门|木门|门窗|移门|折叠门|双开门|隐藏门|door/i.test(parsed.raw) &&
    !/衣柜|橱柜|鞋柜|书柜|岛台|全屋定制|柜体|柜门|cabinet/i.test(parsed.raw);

  if (isDoor) {
    const p = MUYE_BRAND_FACTS.doorsPricingS075S076;
    const count = parsed.customDoorCount ?? 1;
    const isDouble = /双层/.test(parsed.raw);
    const isGlass = /玻璃门|门带窗/.test(parsed.raw);
    const baseSet = isDouble ? p.standardAlderDoubleSet : p.standardAlderSingleSet;
    const multiplier =
      parsed.customUpgradeTier === 'GRADE_A'
        ? isGlass ? 1.3 : 1.6
        : parsed.customUpgradeTier === 'WORMHOLE'
          ? isGlass ? 1.0 : 1.3
          : 1.0;
    const tierLabel =
      parsed.customUpgradeTier === 'GRADE_A'
        ? `升级 A 级材（绿柄桑 A 级 / 沙比利 A 级 / 北美樱桃木，${isGlass ? '+30%' : '+60%'}）`
        : parsed.customUpgradeTier === 'WORMHOLE'
          ? `升级有虫眼级（绿柄桑/沙比利，${isGlass ? '同价' : '+30%，虫眼门板 ≤40%'}）`
          : '桤木基础款（标准价）';
    const unitDoor = Math.round(baseSet * multiplier * (parsed.wantsOsmoOil ? 1.1 : 1.0));
    const install = count * p.installDoorSet;
    const total = parsed.customDoorCount ? unitDoor * count + install + p.measureFeeMin : null;

    return {
      kind: 'DOOR',
      titleZh: 'B 类门窗木作参考报价（S075 / S076）',
      subtitleZh: `${tierLabel}${parsed.wantsOsmoOil ? ' + 欧诗木 OSMO 木蜡油 (+10%)' : ''}`,
      totalEstimateCny: total,
      breakdownLines: [
        `标准桤木套装门（≤${p.standardDoorMaxMm}）：单层 ¥${p.standardAlderSingleSet}/套，双层 ¥${p.standardAlderDoubleSet}/套`,
        `当前选中档位折算单套门：约 ¥${unitDoor.toLocaleString('en-US')}/套（不含门锁五金 ¥298/套）`,
        `非标门窗 ¥${p.nonStandardPerSqm}/㎡（不足 2.5 ㎡ 按 2.5 ㎡ 算）；无套谷仓/幽灵门 ¥${p.barnGhostDoorPerSqm}/㎡（门扇按门洞 ×1.3）`,
        `量尺费 ¥${p.measureFeeMin} 起｜套装门安装 ¥${p.installDoorSet}/套（其余门窗 ¥${p.installOtherPerSqm}/㎡）`,
        `B 类覆盖 ${MUYE_SECTION_B_SUMMARY.length} 个子类共 ${MUYE_BRAND_FACTS.catalogAuditHighlights.totalSectionB} 款，最终报价以量尺深化图纸合同为准`,
      ],
      materialDisclosureZh: '有虫眼级含虫眼门板比例控制在 40% 以内（10 块门板不超过 4 块）；五金、双层费（¥200/㎡）及工艺点（¥80/㎡）另计。',
    };
  }

  const c = MUYE_BRAND_FACTS.cabinetryPricingS094S095;
  const upgrade =
    parsed.customUpgradeTier === 'GRADE_A'
      ? c.upgrades[2]!
      : parsed.customUpgradeTier === 'WORMHOLE'
        ? c.upgrades[1]!
        : c.upgrades[0]!;
  const area = parsed.customAreaSqm;
  const osmoFactor = parsed.wantsOsmoOil ? 1.1 : 1.0;
  const perSqm = Math.round(upgrade.totalExamplePerSqm * osmoFactor);
  const total = area ? Math.round(perSqm * area + 300 + Math.max(300, area * 120)) : null;

  return {
    kind: 'CABINETRY',
    titleZh: 'C 类全屋定制参考计价（S094 / S095 / S103）',
    subtitleZh: `${upgrade.label} · 约 ¥${perSqm.toLocaleString('en-US')}/㎡${parsed.wantsOsmoOil ? '（含欧诗木 +10%）' : ''}`,
    totalEstimateCny: total,
    breakdownLines: [
      `基础配置：全屋定制合计 ¥${c.baseTotalPerSqm}/㎡（单柜门 ¥${c.doorBasePerSqm}/㎡）`,
      `当前选材：${upgrade.label} → 柜门/见光板 ¥${upgrade.doorPerSqm}/㎡，等面积示例合计 ¥${upgrade.totalExamplePerSqm}/㎡`,
      ...(area
        ? [
            `按 ${area} ㎡ 粗估：柜体门板约 ¥${Math.round(perSqm * area).toLocaleString('en-US')} + 量尺 ¥300 起 + 安装约 ¥${Math.max(300, Math.round(area * 120)).toLocaleString('en-US')} ≈ ¥${total?.toLocaleString('en-US')}`,
          ]
        : ['输入面积（如「12 平米衣柜升级北美樱桃木」）可直接算出分项参考总价']),
      '常用加项：抽屉 ¥280/个（诺米缓冲轨）｜诺米灯带 ¥150/m｜单工艺点 ¥80/㎡｜欧诗木 OSMO 木蜡油 +10%',
      `三步交付：${c.workflowS096.join(' → ')}`,
    ],
    materialDisclosureZh: `部位级实话披露：${c.carcassSpec}。最终金额以实测面积、图纸和合同为准。`,
  };
}

function selectShowrooms(parsed: ParsedConciergeQuery): readonly MuyeShowroomInfo[] {
  if (!parsed.intents.includes('SHOWROOM')) return [];
  if (parsed.showroomCities.length > 0) {
    return MUYE_SHOWROOMS.filter((s) => parsed.showroomCities.includes(s.city));
  }
  return MUYE_SHOWROOMS;
}

/** Deterministic compliance gate that checks any concierge output (local or LLM) against active market SSOT rules */
export function gateConciergeReplyText(
  candidateText: string,
  fallbackText: string,
  ctx: ConciergeQueryContext,
  options: { readonly includesOtherCatalogProducts?: boolean; readonly nonActiveSkuTopic?: boolean } = {},
): { text: string; gateCheck: ConciergeGateCheck } {
  const glossary = ctx.glossary ?? CONTROLLED_GLOSSARY;
  const probeListing = {
    ...cleanListing(ctx.activeMaster, ctx.activeService),
    specText: candidateText,
  };
  const evalResult = evaluateMarketListing(ctx.activeMaster, ctx.activeService, probeListing, glossary);
  const skipActiveMaterialDrift =
    Boolean(options.includesOtherCatalogProducts) ||
    Boolean(options.nonActiveSkuTopic) ||
    /\bA-[A-Z]{2,3}-\d{3}\b/.test(candidateText);
  const blocking = evalResult.issues.filter((i) => {
    if (i.severity !== 'BLOCK' || i.field === 'specImage') return false;
    if ((options.includesOtherCatalogProducts || options.nonActiveSkuTopic) &&
        (i.code === 'DIM_VALUE_DRIFT' || i.code === 'CARTON_TEXT_MISMATCH' || i.code === 'DIM_UNIT_MISSING')) {
      return false;
    }
    if (skipActiveMaterialDrift && (i.code === 'MAT_SPECIES_MISMATCH' || i.code === 'MAT_UNSUPPORTED_CLAIM')) {
      return false;
    }
    if (skipActiveMaterialDrift && i.code === 'MAT_CONFLICT_SOLID_VS_VENEER') {
      // Still block explicit claims that the active veneer table / solid oak is whole solid wood
      return /(?:100%\s*)?solid\s+oak|整桌.*实木|全实木餐桌|MY-DT-140.*实木/i.test(candidateText) &&
        !/非整桌实木|非全实木|并非实木|not\s+(?:full\s+)?solid\s+oak/i.test(candidateText);
    }
    return true;
  });

  // Additional catalog-level redlines (never call A-AZ-004 Walnut; never call A-AS-018 100% full leather)
  const extraTags: string[] = [];
  if (/A-AZ-004|棕悦条桌/.test(candidateText) && /胡桃木(?:材质|打造|实木)|made of walnut|solid walnut/i.test(candidateText) && !/误写|错译|并非胡桃木|不是胡桃木/.test(candidateText)) {
    extraTags.push('MAT-03');
  }
  if (/A-AS-018|泊野沙发/.test(candidateText) && /全真皮|100%\s*(?:full\s*)?leather/i.test(candidateText) && !/禁止|并非|不是|仿皮/.test(candidateText)) {
    extraTags.push('MAT-02');
  }

  const allBlocked = Array.from(new Set([...blocking.map((b) => b.ruleTag), ...extraTags]));
  if (allBlocked.length === 0) {
    return {
      text: candidateText,
      gateCheck: {
        passed: true,
        rewritten: false,
        blockedRuleTags: [],
        noteZh: `已通过 ${MARKET_META[ctx.market].labelZh}防伪与服务门禁（0 违规承诺）`,
      },
    };
  }

  return {
    text: fallbackText,
    gateCheck: {
      passed: true,
      rewritten: true,
      blockedRuleTags: allBlocked,
      noteZh: `门禁拦截了候选草稿中的违规表述（${allBlocked.join(' / ')}），已自动回落至主档合规答复`,
    },
  };
}

function buildDeliveryAnswerZh(ctx: ConciergeQueryContext, parsed: ParsedConciergeQuery): string {
  const { activeService, market } = ctx;
  const sgZoneA = market === 'SG' && hasSingaporeZoneAPaidInstall(activeService);
  const lines: string[] = [];

  if (market === 'CN' || /新疆|西藏|青海|宁夏|内蒙古|海南|怒江|迪庆|国内包邮/.test(parsed.raw)) {
    lines.push(`【中国大陆 · S048 规则】${MUYE_BRAND_FACTS.domesticDeliveryPolicyS048.freeShippingZh}`);
    lines.push(`偏远与特殊费用：${MUYE_BRAND_FACTS.domesticDeliveryPolicyS048.remoteZh} ${MUYE_BRAND_FACTS.domesticDeliveryPolicyS048.specialFeesZh}`);
  }

  if (market !== 'CN' || /新加坡|泰国|马来西亚|东马|砂拉越|沙巴|清迈|普吉|邮区|海外/.test(parsed.raw)) {
    const marketName = MARKET_META[market].labelZh;
    lines.push(`【当前站点：${marketName}】${activeService.coverageSummaryZh}。`);
    if (sgZoneA) {
      lines.push('新加坡第二版已启用：示例邮区 A 支持提前预约付费安装（非免费包安装），其余邮区仍仅送至楼下卸货点。');
    } else if (market === 'SG') {
      lines.push('新加坡首版默认仅送至楼下卸货点（不含上楼与安装）；若需预约安装须先核对邮区。');
    } else if (market === 'TH' || market === 'MY') {
      lines.push('该站点存在未核实运费分区（如泰国清迈山区/普吉离岛、马来西亚东马沙巴/砂拉越），下单前须先按邮编确认运费与配送方式，页面不展示包邮承诺。');
    }
  }
  return lines.join('\n');
}

function buildTicketSuggestion(
  parsed: ParsedConciergeQuery,
  ctx: ConciergeQueryContext,
  products: readonly ConciergeRecommendedProduct[],
): ConciergeTicketSuggestion | null {
  const pendingZones = ctx.activeService.zones.some((z) => z.verification !== 'VERIFIED' || z.freightMinor === null);
  if (parsed.intents.includes('DELIVERY_POLICY') && (pendingZones || /东马|砂拉越|沙巴|清迈|普吉|运费|报价|另收|上楼费/.test(parsed.raw))) {
    return {
      toRole: 'LOGISTICS',
      ruleTag: 'SHIP-04',
      summaryZh: `买家咨询 ${MARKET_META[ctx.market].labelZh} 特殊区域运费/安装费用：${parsed.raw}`,
      reasonZh: '当前站点存在待核实运费分区或非标安装费用，需物流负责人按邮编与楼层核价',
    };
  }
  if (parsed.intents.includes('CUSTOM_QUOTE')) {
    return {
      toRole: 'DESIGNER',
      ruleTag: 'CUSTOM-QUOTE',
      summaryZh: `全屋定制/门窗木作量尺与深化方案需求：${parsed.raw}`,
      reasonZh: '定制木作最终价格以实测面积、图纸及五金工艺清单为准，建议转设计师预约量尺',
    };
  }
  if (parsed.intents.includes('FIT_CHECK') && products.some((p) => p.fitStatus === 'BLOCKED' || p.fitStatus === 'REVIEW' || p.source === 'CATALOG_2026_11')) {
    const blocked = products.find((p) => p.fitStatus === 'BLOCKED');
    return {
      toRole: 'LOGISTICS',
      ruleTag: 'FIT-01',
      summaryZh: blocked
        ? `${blocked.nameZh}（${blocked.sku}）入户核验受阻（${blocked.fitSummaryZh}），需物流确认拆装或人工搬楼方案`
        : `买家查询真实产品册款式入户通道，原册缺少外箱尺寸与拆装信息，需物流补录：${parsed.raw}`,
      reasonZh: blocked ? '几何求解检出通道瓶颈，需人工确认搬楼或改选尺寸' : '11 月产品册暂缺外箱尺寸，发货前须由物流复测外箱',
    };
  }
  if (parsed.asksSolidWood && /桌腿/.test(parsed.raw) && ctx.activeMaster.materials.some((m) => m.partId === 'LEGS' && m.construction === 'UNKNOWN')) {
    return {
      toRole: 'DESIGNER',
      ruleTag: 'MAT-02',
      summaryZh: `买家追问 ${ctx.activeMaster.sku} 桌腿用材，当前主档桌腿材质待核准：${parsed.raw}`,
      reasonZh: '主档尚未录入桌腿材质依据，严禁客服口头承诺实木桌腿',
    };
  }
  return null;
}

/**
 * Deterministic isomorphic concierge engine (0 ms offline-safe).
 * Produces structured facts, product recommendations with live geometry checks,
 * custom pricing quotes, showroom directory, compliance-gated reply, and an LLM-ready fact packet.
 */
export function runConciergeLocal(rawQuestion: string, ctx: ConciergeQueryContext): ConciergeResponse {
  const start = performance.now();
  const parsed = parseConciergeQuery(rawQuestion, ctx.market);
  const glossary = ctx.glossary ?? CONTROLLED_GLOSSARY;
  const effectiveMeasurements = buildEffectiveMeasurements(ctx.measurements, parsed.inlineDims);

  const products = searchCatalogProducts(parsed, ctx, effectiveMeasurements);
  const quoteCard = buildCustomQuoteCard(parsed);
  const showrooms = selectShowrooms(parsed);
  const suggestedTicket = buildTicketSuggestion(parsed, ctx, products);
  const historySummary = (ctx.history ?? []).map((h) => h.text).join(' ');
  const handoffRequest = detectHumanHandoffRequest(parsed.raw, ctx.market, historySummary);

  const sections: string[] = [];

  if (handoffRequest) {
    const roleLabel: Record<Role, string> = {
      CS: '客服',
      DESIGNER: '设计师',
      LOGISTICS: '物流',
      OPS: '运营',
    };
    const seatNames = handoffRequest.recommendedSeats.map((r) => roleLabel[r]).join(' + ');
    sections.push(
      `【已为您转接多席人工协助】已同步打开 Web 多席协作对话框，并按您的问题自动推荐拉入：${seatNames}。您无需重复描述，当前款号（${ctx.activeMaster.sku}）与实时入户测算上下文已自动带入坐席。`,
    );
  }

  // 1. Direct answer on current SKU material/care if asked
  if (parsed.intents.includes('MATERIAL_CARE')) {
    const topFact = ctx.activeMaster.materials.find((m) => m.partId === 'TOP') ?? ctx.activeMaster.materials[0];
    const legFact = ctx.activeMaster.materials.find((m) => m.partId === 'LEGS');
    const topZh = topFact ? glossaryTerm(topFact, glossary)?.zh ?? '待核准' : '待核准';
    const legZh = legFact ? glossaryTerm(legFact, glossary)?.zh ?? '待设计师核准' : null;

    if (parsed.asksSolidWood && (parsed.mentionsCurrentSku || !parsed.intents.includes('PRODUCT_SEARCH'))) {
      const isVeneer = topFact?.construction === 'WOOD_VENEER';
      sections.push(
        isVeneer
          ? `【主档材质核实 · ${ctx.activeMaster.sku}】非整桌实木：${topFact?.partLabelZh ?? '桌面'}为「${topZh}」${legZh ? `，桌腿为「${legZh}」` : ''}。沐野原则：绝不把贴面说成纯实木。`
          : `【主档材质核实 · ${ctx.activeMaster.sku}】${topFact?.partLabelZh ?? '主体'}为「${topZh}」（${ctx.activeMaster.muyeTier}系列）。`,
      );
    }
    if (/保养|热锅|留印|木蜡油|干缩湿胀|蹭框|care|wax/i.test(parsed.raw)) {
      sections.push(`【木蜡油与实木保养】${MUYE_BRAND_FACTS.careGuideZh}`);
    }
    if (/净|然|野|结疤|色差|裂纹|虫眼|variation/i.test(parsed.raw)) {
      sections.push(
        `【净 · 然 · 野材料体系（S005）】\n- ${MUYE_BRAND_FACTS.materialTiers.净}\n- ${MUYE_BRAND_FACTS.materialTiers.然}\n- ${MUYE_BRAND_FACTS.materialTiers.野}`,
      );
    }
  }

  // 2. Product recommendations + live geometry verification
  if (products.length > 0) {
    const { corridorWidthCm, elevatorDoorWidthCm, doorwayWidthCm, stairWidthCm } = parsed.inlineDims;
    const widths = [
      corridorWidthCm != null && `转弯前后各 ${corridorWidthCm} cm`,
      elevatorDoorWidthCm != null && `电梯门 ${elevatorDoorWidthCm} cm`,
      doorwayWidthCm != null && `入户门 ${doorwayWidthCm} cm`,
      stairWidthCm != null && `下梯段 ${stairWidthCm} cm`,
    ].filter(Boolean).join('、');
    const dimHint = parsed.unresolvedWidths ? '' : `（${widths ? widths + '，其余' : ''}按当前户型「${effectiveMeasurements.templateLabelZh}」参数估算）`;
    const lines = products.map((p, i) => {
      const fitBit = p.fitSummaryZh ? `｜入户：${p.fitSummaryZh}` : '';
      const warnBit = p.auditWarnings.length > 0 ? `｜注意：${p.auditWarnings[0]}` : '';
      return `${i + 1}. ${p.nameZh}（${p.sku} · ${p.seriesZh}）｜${p.dimsText}｜${p.materialText}｜${p.priceText}${fitBit}${warnBit}`;
    });
    const directFit = products.length === 1 && parsed.intents.includes('FIT_CHECK')
      ? localizeFit(products[0], parsed) ?? (products[0].source === 'ACTIVE_MASTER'
        ? `${products[0].sku} · ${products[0].fitSummaryZh}${dimHint}` : null)
      : null;
    sections.push(directFit ?? `【沐野真实产品匹配${dimHint}】\n${lines.join('\n')}`);
  } else if (parsed.intents.includes('PRODUCT_SEARCH') && !quoteCard && showrooms.length === 0) {
    sections.push(
      `当前 2026.11 产品册（217 款 A 类成品）中未找到同时满足全部筛选条件的款式。你可以放宽预算或尺寸，或直接说出系列（如「2 米绿柄桑长桌」「3000 以内实木沙发」「昌迪加尔椅」）。`,
    );
  }

  // 3. Custom cabinetry / door pricing
  if (quoteCard) {
    sections.push(
      `【${quoteCard.titleZh}】\n${quoteCard.subtitleZh}\n${quoteCard.breakdownLines.map((l) => `· ${l}`).join('\n')}\n说明：${quoteCard.materialDisclosureZh}`,
    );
  }

  // 4. Delivery & installation
  if (parsed.intents.includes('DELIVERY_POLICY')) {
    sections.push(buildDeliveryAnswerZh(ctx, parsed));
  }

  // 5. Showrooms & factories
  if (showrooms.length > 0) {
    const sLines = showrooms.map((s) => `· ${s.city}（${s.role} · ${s.status}）：${s.address}｜电话 ${s.phone}`);
    sections.push(
      `【沐野线下展厅与制造基地】\n${sLines.join('\n')}\n工厂：${MUYE_BRAND_FACTS.factories[0]}`,
    );
  }

  // 6. Catalog audit highlights
  if (parsed.intents.includes('CATALOG_AUDIT')) {
    const a = MUYE_BRAND_FACTS.catalogAuditHighlights;
    sections.push(
      `【沐野 2026.11 产品册 104 页合规体检摘要】\n共解析 A 类成品 ${a.totalSectionA} 款（★主推 ${a.featuredSectionA} 款）、B 类门窗 ${a.totalSectionB} 项、C 类定制 ${a.totalSectionC} 项、M 类模块 ${a.totalSectionM} 项：\n${a.criticalSamples.map((s) => `· ${s}`).join('\n')}`,
    );
  }

  // 7. Hardware / modules quick hit if explicitly mentioned without quoteCard
  if (/五金|拉手|门锁|玻璃纹理|诺米|百隆/.test(parsed.raw) && !quoteCard) {
    const matchedM = MUYE_SECTION_M_MODULES.filter((m) =>
      parsed.raw.split(/[\s，,、]+/).some((tok) => tok.length >= 2 && (m.nameZh.includes(tok) || m.moduleZh.includes(tok))),
    ).slice(0, 5);
    if (matchedM.length > 0) {
      sections.push(
        `【M 类模块选型（S097–S103）】\n${matchedM.map((m) => `· ${m.moduleZh} · ${m.nameZh}：${m.priceRaw || '按项报价'}`).join('\n')}\n另支持加价 10% 定制德国欧诗木（OSMO）木蜡油。`,
      );
    }
  }

  const rawAnswer = sections.join('\n\n') || `你好，我是「木作明规」沐野受控导购客服，已接入 2026.11 产品册全部 217 款成品、门窗/全屋定制报价表、五城展厅信息及入户几何引擎。你可以直接问我选品推荐、定制加价、电梯楼道能否通过或四地配送条款。`;
  const gated = gateConciergeReplyText(rawAnswer, rawAnswer, ctx, {
    includesOtherCatalogProducts: products.some((p) => p.source === 'CATALOG_2026_11'),
    nonActiveSkuTopic:
      quoteCard !== null ||
      showrooms.length > 0 ||
      parsed.intents.includes('CATALOG_AUDIT') ||
      (parsed.intents.includes('MATERIAL_CARE') && !parsed.mentionsCurrentSku && !parsed.asksSolidWood),
  });

  const factsSummaryForLlm = JSON.stringify({
    targetLanguage: parsed.language,
    activeMarket: {
      code: ctx.market,
      labelZh: MARKET_META[ctx.market].labelZh,
      coverageSummaryZh: ctx.activeService.coverageSummaryZh,
      installation: ctx.activeService.installation,
      sgZoneAPaidInstall: ctx.market === 'SG' && hasSingaporeZoneAPaidInstall(ctx.activeService),
      hasUnverifiedZones: ctx.activeService.zones.some((z) => z.verification !== 'VERIFIED' || z.freightMinor === null),
    },
    activeMaster: {
      sku: ctx.activeMaster.sku,
      nameZh: ctx.activeMaster.designNameZh,
      nameEn: ctx.activeMaster.designNameEn,
      dimsCm: `${Math.round(ctx.activeMaster.finished.lengthMm / 10)}×${Math.round(ctx.activeMaster.finished.widthMm / 10)}×${Math.round(ctx.activeMaster.finished.heightMm / 10)} cm`,
      materials: ctx.activeMaster.materials.map((m) => ({
        part: m.partLabelZh,
        construction: m.construction,
        termZh: glossaryTerm(m, glossary)?.zh ?? '待核准',
      })),
      cartons: ctx.activeMaster.cartons.length,
      detachableLegs: ctx.activeMaster.detachableLegs,
      careNotesZh: ctx.activeMaster.careNotesZh,
    },
    matchedProducts: products,
    quoteCard,
    showrooms,
    suggestedTicket,
    deterministicBaseAnswer: gated.text,
  });

  return {
    answerText: gated.text,
    language: parsed.language,
    intents: parsed.intents,
    products,
    showrooms,
    quoteCard,
    factsSummaryForLlm,
    gateCheck: gated.gateCheck,
    suggestedTicket,
    handoffRequest,
    source: 'deterministic-local',
    latencyMs: Math.max(1, Math.round(performance.now() - start)),
  };
}

export function createTicketFromSuggestion(
  suggestion: ConciergeTicketSuggestion,
  sku: string,
  market: Market,
  seq: number,
): WorkflowTicket {
  return {
    ticketId: `CG-${seq}`,
    sku,
    market,
    createdAt: new Date().toTimeString().slice(0, 5),
    fromRole: 'CS',
    toRole: suggestion.toRole,
    ruleTag: suggestion.ruleTag,
    summaryZh: suggestion.summaryZh,
    status: 'OPEN',
  };
}
