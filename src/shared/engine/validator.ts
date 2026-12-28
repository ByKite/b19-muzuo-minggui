import type {
  BuyerFaqStats, FurnitureMaster, GlossaryEntry, IssueCode, Market, MarketGateEvaluation,
  MarketListing, RegionalService, Role, Species, ValidationIssue, WorkflowTicket,
} from '../types';
import {
  axes, CARTON_REGION, CONTROLLED_GLOSSARY, glossaryTerm, MARKET_META, MARKETS, needsInquiry,
} from './presets';

const rules: Record<IssueCode, readonly [string, Role, string]> = {
  MAT_CONFLICT_SOLID_VS_VENEER: ['MAT-01', 'DESIGNER', '贴面不能宣称为实木，请核对用料表。'],
  MAT_UNSUPPORTED_CLAIM: ['MAT-02', 'DESIGNER', '该部位缺少对应的材质用料证据。'],
  MAT_SPECIES_MISMATCH: ['MAT-03', 'DESIGNER', '宣称木种与主档材质不一致，请核对用料表。'],
  DIM_UNIT_MISSING: ['UNIT-01', 'OPS', '请补全尺寸单位。'],
  DIM_UNIT_SCALE_10: ['UNIT-02', 'OPS', '尺寸相差十倍，请核对毫米和厘米。'],
  DIM_UNIT_INCH_AS_CM: ['UNIT-03', 'OPS', '英寸数值疑似标成了厘米。'],
  DIM_VALUE_DRIFT: ['DIM-01', 'OPS', '成品尺寸与主档不一致。'],
  DIM_PACKAGING_AS_FINISHED: ['PKG-03', 'OPS', '外箱尺寸被填入成品规格。'],
  DIM_PACKAGING_AXIS_SUSPECTED: ['PKG-04', 'OPS', '成品尺寸中疑似混入外箱尺寸。'],
  CARTON_TEXT_MISMATCH: ['CARTON-01', 'LOGISTICS', '文案箱数与包装规范不符。'],
  IMAGE_CARTON_CONFLICT: ['EDGE-01', 'OPS', '规格图箱数与包装规范不符，需重新审校换图。'],
  SHIPPING_PROMISE_UNVERIFIED: ['SHIP-04', 'LOGISTICS', '当前地区规则不支持包邮承诺。'],
  INSTALL_PROMISE_CONFLICT: ['INST-01', 'OPS', '当前地区未提供免费安装。'],
  STALE_APPROVAL_STAMP: ['REV-01', 'OPS', '审批后数据已更新，请重新审校。'],
  MISSING_FREIGHT_OR_AFTERSALES: ['SHIP-03', 'LOGISTICS', '请按收货区域确认运费及售后范围。'],
};

// 保留原文 UTF-16 偏移，避免兼容字符展开、隐藏字符删除后高亮错位。
function normalized(raw: string) {
  let text = '', offset = 0;
  const offsets: number[] = [];
  for (const ch of raw) {
    const part = ch.normalize('NFKC').replace(/[\p{Cf}\u034f\ufe00-\ufe0f]/gu, '');
    text += part;
    for (let i = 0; i < part.length; i++) offsets.push(offset);
    offset += ch.length;
  }
  offsets.push(offset);
  return { text, offsets };
}

const solid = /(?:100\s*%\s*)?(?:\bsolid[\s-]+(?:oak|wood|ash|walnut|sapele|iroko|merbau|alder|cherry|timber)\b|\breal\s+oak\b|(?:橡木|白蜡木|黑?胡桃木?|沙比利|绿柄桑|菠萝格|桤木|(?:北美)?樱桃木)?实木(?:橡木|白蜡木|胡桃木|沙比利|绿柄桑|菠萝格|桤木|樱桃木)?|原木|ไม้โอ๊คแท้|ไม้วอลนัทแท้|ไม้แอชแท้|ไม้ซาเปเล่แท้|ไม้อิโรโกแท้|ไม้หลุมพอแท้|ไม้ออลเดอร์แท้|ไม้เชอร์รี่อเมริกาเหนือแท้|ไม้จริง|ไม้เนื้อแข็ง|\bkayu\s+(?:(?:oak|walnut|ash|sapele|iroko|merbau|alder|ceri)\s+)?(?:padu|pepejal)\b)/giu;
const negation = /(?:\b(?:not|no|without|isn't|bukan|tidak|tanpa)(?:\s+(?:made\s+(?:of|from)|a|an|entirely|fully|full|pure|whole|solid|100\s*%|sepenuhnya|keseluruhan)){0,3}|(?:并非|不是|非|不含|不包|不|未|无|没有)(?:整板|整块|整桌|全|纯|通体|全部|百分百|100\s*%){0,2}|ไม่ใช่|ไม่มี|ไม่)\s*$/iu;

const SPECIES_PATTERNS: readonly {
  readonly species: Species;
  readonly labelZh: string;
  readonly pattern: RegExp;
}[] = [
  { species: 'OAK', labelZh: '橡木', pattern: /(?:\b(?:white\s+|red\s+)?oak\b|(?:北美)?(?:白|红)?橡木|โอ๊ค|\bkayu\s+oak\b)/giu },
  { species: 'WALNUT', labelZh: '胡桃木', pattern: /(?:\b(?:black\s+)?walnut\b|(?:北美)?黑?胡桃木?|วอลนัท)/giu },
  { species: 'ASH', labelZh: '白蜡木', pattern: /(?:\bash\s+(?:wood|veneer|timber|dining|table|top|legs?)\b|\bsolid\s+ash\b|白蜡木|水曲柳|ไม้แอช|\bkayu\s+ash\b)/giu },
  { species: 'SAPELE', labelZh: '沙比利', pattern: /(?:\bsapele\b|沙比利|ไม้ซาเปเล่)/giu },
  { species: 'IROKO', labelZh: '绿柄桑', pattern: /(?:\biroko\b|绿柄桑|ไม้อิโรโก)/giu },
  { species: 'MERBAU', labelZh: '菠萝格', pattern: /(?:\bmerbau\b|菠萝格|ไม้หลุมพอ)/giu },
  { species: 'ALDER', labelZh: '桤木', pattern: /(?:\balder\b|桤木|ไม้ออลเดอร์)/giu },
  { species: 'CHERRY', labelZh: '北美樱桃木', pattern: /(?:\b(?:north\s+american\s+)?cherry\s+(?:wood|veneer|timber|dining|table|top|legs?)\b|\bsolid\s+(?:north\s+american\s+)?cherry\b|(?:北美)?樱桃木|ไม้เชอร์รี่|\bkayu\s+ceri\b)/giu },
  { species: 'CARBONIZED_BOXWOOD', labelZh: '碳化黄杨木', pattern: /(?:\bcarbonized\s+boxwood\b|碳化黄杨木|ไม้บ็อกซ์วูดคาร์บอนไนซ์|\bkayu\s+boxwood\s+berkarbon\b)/giu },
  { species: 'RECLAIMED_WOOD', labelZh: '旧木', pattern: /(?:\breclaimed\s+wood\b|旧木实木|ไม้เก่าแท้|\bkayu\s+kitar\s+semula\b)/giu },
];

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function detectSpeciesInClaim(claim: string): Species | null {
  for (const entry of SPECIES_PATTERNS) {
    entry.pattern.lastIndex = 0;
    if (entry.pattern.test(claim)) return entry.species;
  }
  return null;
}
const shipping = /包邮|免运费|免费(?:配送|送货)|\bfree\s+(?:shipping|delivery)\b|ส่งฟรี|penghantaran\s+percuma/giu;
const installation = /包安装|含安装|免费安装|\bfree\s+(?:installation|assembly)\b|ติดตั้งฟรี|pemasangan\s+percuma/giu;
const cartons = /(\d+)\s*(?:箱|cartons?\b|boxes\b|box\b|กล่อง|kotak\b)|(?:cartons?|boxes|箱数|kotak)\s*[:：]\s*(\d+)/giu;
const axis = String.raw`(\d{1,8}(?:\.\d{1,6})?)\s*(mm|cm|毫米|厘米|มม\.?|ซม\.?|inches|inch|in\b|")?`;
const dimensions = new RegExp([axis, axis, axis].join(String.raw`\s*[x×*]\s*`), 'giu');

export function parseSpecText(raw: string) {
  const { text } = normalized(raw);
  const match = [...text.matchAll(cartons)][0];
  return { count: match ? Number(match[1] ?? match[2]) : null, dimension: [...text.matchAll(dimensions)][0]?.[0].trim() };
}

function partOf(before: string, after: string) {
  const suffix = after.trimStart();
  if (/^(?:(?:table\s*)?legs?\b|桌腿|桌脚|ขาโต๊ะ|kaki\b)/iu.test(suffix)) return 'LEGS';
  if (/^(?:table\s*top\b|top\b|桌面|หน้าโต๊ะ|permukaan\b)/iu.test(suffix)) return 'TOP';
  if (/^(?:dining\s+)?table\b|^(?:餐桌|整桌)/iu.test(suffix)) return 'WHOLE';
  const prefix = before.replace(/(?:\s|[:：-]|采用|选用|为|是|由|制成|材质|are|is|made\s+(?:of|from)|diperbuat\s+daripada|ทําจาก|เป็น)+$/iu, '');
  if (/(?:legs?\b|桌腿|桌脚|ขาโต๊ะ|kaki(?:\s+meja)?)$/iu.test(prefix)) return 'LEGS';
  if (/(?:top\b|桌面|หน้าโต๊ะ|permukaan(?:\s+meja)?)$/iu.test(prefix)) return 'TOP';
  return 'WHOLE';
}

function materialIssue(master: FurnitureMaster, part: ReturnType<typeof partOf>, claim: string): IssueCode | null {
  const parts = part === 'WHOLE' ? ['TOP', 'LEGS'] : [part];
  const facts = master.materials.filter(m => parts.includes(m.partId));
  if (facts.some(m => m.construction === 'WOOD_VENEER')) return 'MAT_CONFLICT_SOLID_VS_VENEER';
  const species = detectSpeciesInClaim(claim);
  if (parts.some(id => !facts.some(m => m.partId === id && m.construction === 'SOLID_WOOD' &&
    m.layer === 'WHOLE' && (!species || species === m.species)))) return 'MAT_UNSUPPORTED_CLAIM';
  return null;
}

function speciesMismatchFact(
  master: FurnitureMaster,
  part: ReturnType<typeof partOf>,
  claimedSpecies: Species,
): FurnitureMaster['materials'][number] | null {
  const parts = part === 'WHOLE' ? ['TOP', 'LEGS'] : [part];
  const facts = master.materials.filter((m) => parts.includes(m.partId));
  const concrete = facts.filter((m) => m.species !== 'UNKNOWN' && m.species !== 'OTHER');
  if (!concrete.length) return null;
  if (part === 'WHOLE') {
    if (master.materials.some((m) => m.species === claimedSpecies)) return null;
    return concrete[0] ?? null;
  }
  const mismatched = concrete.find((m) => m.species !== claimedSpecies);
  return mismatched ?? null;
}

function dimensionIssue(master: FurnitureMaster, match: RegExpMatchArray): IssueCode | null {
  const expected = axes(master.finished);
  const units = [match[2], match[4], match[6]];
  const unique = new Set(units.filter(Boolean).map(u => u.toLowerCase()));
  if (!unique.size || (unique.size > 1 && units.some(u => !u))) return 'DIM_UNIT_MISSING';
  const values = [1, 3, 5].map((pos, i) => {
    const unit = units[i] ?? [...unique][0];
    return Number(match[pos]) * (/^mm|毫米|มม/i.test(unit) ? 1 : /^in|"/i.test(unit) ? 25.4 : 10);
  });
  const close = (a: number, b: number) => Math.abs(a - b) < 0.5;
  const differs = values.map((v, i) => !close(v, expected[i]));
  if (!differs.some(Boolean)) return null;
  const boxes = master.cartons.flatMap(c => c.outerDimensions ? [axes(c.outerDimensions)] : []);
  if (boxes.some(box => values.every((v, i) => close(v, box[i])))) return 'DIM_PACKAGING_AS_FINISHED';
  if (values.some((v, i) => close(v * 10, expected[i]) || close(v / 10, expected[i]))) return 'DIM_UNIT_SCALE_10';
  if (values.every((v, i) => !differs[i] || close(v * 2.54, expected[i]))) return 'DIM_UNIT_INCH_AS_CM';
  if (boxes.some(box => values.some((v, i) => differs[i] && close(v, box[i])))) return 'DIM_PACKAGING_AXIS_SUSPECTED';
  return 'DIM_VALUE_DRIFT';
}

function digest(master: FurnitureMaster, service: RegionalService, listing: MarketListing): string {
  const text = JSON.stringify([master, service, listing], (_, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v);
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function evaluateMarketListing(
  master: FurnitureMaster,
  service: RegionalService,
  listing: MarketListing,
  glossary: readonly GlossaryEntry[] = CONTROLLED_GLOSSARY,
): MarketGateEvaluation {
  const { market, specImage, approvalStamp: stamp } = listing;
  const issues: ValidationIssue[] = [];
  const requiresZoneInquiry = needsInquiry(service);
  const freeShippingAllowed = !requiresZoneInquiry && service.zones.every(z => z.freightMinor === 0);
  function add(code: IssueCode, field: ValidationIssue['field'], expectedText: string, observedText: string,
    highlightSpan?: readonly [number, number], severity: ValidationIssue['severity'] = 'BLOCK') {
    const [ruleTag, owner, messageZh] = rules[code];
    issues.push({ id: `${listing.pageId}-${ruleTag}-${issues.length}`, code, ruleTag, owner, messageZh,
      severity, market, field, expectedText, observedText, ...(highlightSpan && { highlightSpan }),
      ...(field === 'specImage' && { imageRegion: specImage.conflictRegion ?? CARTON_REGION }) });
  }
  const expectedSize = `${axes(master.finished).map(v => v / 10).join(' × ')} cm`;
  const expectedCount = `${master.cartons.length} 箱`;
  const activePartTerms = master.materials
    .map((fact) => ({ fact, term: glossaryTerm(fact, glossary) }))
    .filter((x): x is { fact: FurnitureMaster['materials'][number]; term: GlossaryEntry } => Boolean(x.term));
  const allowedMasterTerms = new Set(
    activePartTerms.flatMap(({ term }) => [term.zh, term.en, term.th, term.ms].map((s) => s.toLowerCase())),
  );

  for (const field of ['title', 'specText', 'purchaseHint', 'sceneStory'] as const) {
    const raw = listing[field];
    const { text, offsets } = normalized(raw);
    const reportedMaterialRanges: [number, number][] = [];
    const overlapsMaterial = (s: number, e: number) =>
      reportedMaterialRanges.some(([rs, re]) => s < re && e > rs);
    const report = (m: RegExpExecArray, code: IssueCode, expected: string, trackMaterial = false) => {
      const start = offsets[m.index], end = offsets[m.index + m[0].trimEnd().length];
      if (trackMaterial) reportedMaterialRanges.push([m.index, m.index + m[0].length]);
      // 契约把场景文案归入正文，没有单独的场景高亮字段。
      add(code, field === 'sceneStory' ? 'specText' : field, expected, raw.slice(start, end),
        field === 'sceneStory' ? undefined : [start, end]);
    };
    for (const m of text.matchAll(solid)) {
      const before = text.slice(Math.max(0, m.index - 60), m.index);
      if (negation.test(before)) continue;
      reportedMaterialRanges.push([m.index, m.index + m[0].length]);
      const part = partOf(before, text.slice(m.index + m[0].length));
      const code = materialIssue(master, part, m[0]);
      if (code) {
        const fact = master.materials.find(f => (part === 'WHOLE' || f.partId === part) && f.construction === 'WOOD_VENEER');
        report(m, code, fact ? `${fact.partLabelZh} · ${glossaryTerm(fact, glossary)?.zh ?? '木贴面'}` : '待设计师核准', true);
      }
    }
    for (const sp of SPECIES_PATTERNS) {
      for (const m of text.matchAll(sp.pattern)) {
        if (overlapsMaterial(m.index, m.index + m[0].length)) continue;
        const before = text.slice(Math.max(0, m.index - 60), m.index);
        if (negation.test(before)) continue;
        const part = partOf(before, text.slice(m.index + m[0].length));
        const mismatch = speciesMismatchFact(master, part, sp.species);
        if (mismatch) {
          const expectedTerm = glossaryTerm(mismatch, glossary)?.zh ?? mismatch.species;
          report(m, 'MAT_SPECIES_MISMATCH', `${mismatch.partLabelZh} · ${expectedTerm}`, true);
        }
      }
    }
    for (const { fact, term } of activePartTerms) {
      for (const alias of term.forbiddenAliases) {
        const trimmedAlias = alias.trim();
        if (!trimmedAlias || allowedMasterTerms.has(trimmedAlias.toLowerCase())) continue;
        const isAsciiWord = /^[a-z0-9\s%-]+$/i.test(trimmedAlias);
        const re = new RegExp(
          isAsciiWord ? `\\b${escapeRegex(trimmedAlias)}\\b` : escapeRegex(trimmedAlias),
          'giu',
        );
        for (const m of text.matchAll(re)) {
          if (overlapsMaterial(m.index, m.index + m[0].length)) continue;
          const before = text.slice(Math.max(0, m.index - 60), m.index);
          if (negation.test(before)) continue;
          const part = partOf(before, text.slice(m.index + m[0].length));
          if (part !== 'WHOLE' && part !== fact.partId) continue;
          report(m, 'MAT_UNSUPPORTED_CLAIM', `${fact.partLabelZh} · ${term.zh}`, true);
        }
      }
    }
    for (const m of text.matchAll(dimensions)) {
      const code = dimensionIssue(master, m);
      if (code) report(m, code, expectedSize);
    }
    for (const m of text.matchAll(cartons)) {
      if (Number(m[1] ?? m[2]) !== master.cartons.length) report(m, 'CARTON_TEXT_MISMATCH', expectedCount);
    }
    if (!freeShippingAllowed) for (const m of text.matchAll(shipping)) {
      if (!negation.test(text.slice(0, m.index))) report(m, 'SHIPPING_PROMISE_UNVERIFIED', '按区域确认运费');
    }
    if (service.installation !== 'INCLUDED') for (const m of text.matchAll(installation)) {
      if (!negation.test(text.slice(0, m.index))) report(m, 'INSTALL_PROMISE_CONFLICT', '未含免费安装');
    }
  }
  if (specImage.observedCartonCount !== master.cartons.length) {
    add('IMAGE_CARTON_CONFLICT', 'specImage', expectedCount, specImage.observedRawText);
  }
  const stale = stamp ? stamp.masterRevision !== master.revision || stamp.serviceRevision !== service.revision ||
    stamp.listingRevision !== listing.revision || stamp.specAssetId !== specImage.assetId ||
    stamp.specAssetRevision !== specImage.revision : listing.reviewState === 'APPROVED';
  if (stale) add('STALE_APPROVAL_STAMP', 'service', '当前版本审批', '版本已变更或缺少审批', undefined, 'WARN');
  if (requiresZoneInquiry) add('MISSING_FREIGHT_OR_AFTERSALES', 'service', '分区询价', service.coverageSummaryZh, undefined, 'INFO');
  const blockIssues = issues.filter(i => i.severity === 'BLOCK');
  const onlyImageConflict = blockIssues.length > 0 && blockIssues.every(i => i.code === 'IMAGE_CARTON_CONFLICT');
  const effectiveReviewState = onlyImageConflict ? 'RE_REVIEW' : blockIssues.length > 0 ? 'RETURNED' : stale ? 'RE_REVIEW' : listing.reviewState;
  const publishAllowed = effectiveReviewState === 'APPROVED' && master.approval === 'APPROVED' &&
    master.sku === listing.sku && master.sku === service.sku && service.market === market && listing.ruleId === service.ruleId;
  return { market, issues, requiresZoneInquiry, freeShippingAllowed, effectiveReviewState, publishAllowed,
    projectionDigest: digest(master, service, listing) };
}

export function evaluateAllMarkets(
  master: FurnitureMaster,
  services: readonly RegionalService[],
  listings: readonly MarketListing[],
  glossary: readonly GlossaryEntry[] = CONTROLLED_GLOSSARY,
) {
  return Object.fromEntries(MARKETS.map(market => {
    const service = services.find(s => s.sku === master.sku && s.market === market);
    const listing = listings.find(l => l.sku === master.sku && l.market === market);
    if (!service || !listing) throw new Error(`${master.sku} 缺少 ${market} 服务或上架记录`);
    return [market, evaluateMarketListing(master, service, listing, glossary)];
  })) as Record<Market, MarketGateEvaluation>;
}

export function trialCustomerServiceReply(master: FurnitureMaster, service: RegionalService, questionZh: string,
  stats: BuyerFaqStats = { fitInquiries: 0, materialInquiries: 0, deliveryInquiries: 0, unresolvedLog: [] },
  glossary: readonly GlossaryEntry[] = CONTROLLED_GLOSSARY) {
  const asksFit = /电梯|进门|楼道|尺寸|放得下|搬|fit|lift/i.test(questionZh);
  const asksMaterial = /材质|木|贴面|桌腿|桌面|oak|wood|veneer/i.test(questionZh);
  const asksDelivery = /安装|装好|送货|送至|配送|邮区|楼下|包邮|运费|delivery|install|assembly|postcode/i.test(questionZh);
  const category = asksFit ? 'FIT' : asksMaterial ? 'MATERIAL' : 'DELIVERY';
  const { market } = service;
  const owner: Role = category === 'MATERIAL' ? 'DESIGNER' : 'LOGISTICS';
  const facts = master.materials.filter(m => !/桌面|桌腿/.test(questionZh) || questionZh.includes(m.partLabelZh));
  const deliveryPending = needsInquiry(service);
  const materialUnresolved = !facts.length || facts.some(m => !glossaryTerm(m, glossary));
  const unresolved = category === 'FIT'
    || (category === 'DELIVERY' ? deliveryPending : materialUnresolved || (asksDelivery && deliveryPending));
  const key = ({ MATERIAL: 'materialInquiries', FIT: 'fitInquiries', DELIVERY: 'deliveryInquiries' } as const)[category];
  const id = `${master.sku}-${market}-${category}-${stats[key] + 1}`;
  const ticket: WorkflowTicket | null = unresolved ? {
    ticketId: id, sku: master.sku, market, createdAt: new Date().toISOString(), fromRole: 'CS', toRole: owner,
    ruleTag: { MATERIAL: 'MAT-02', FIT: 'FIT-01', DELIVERY: 'SHIP-04' }[category], summaryZh: questionZh, status: 'OPEN',
  } : null;
  const faqStats: BuyerFaqStats = { ...stats, [key]: stats[key] + 1,
    unresolvedLog: unresolved ? [...stats.unresolvedLog, { id, market, category, questionZh, owner }] : stats.unresolvedLog };
  const materialSummary = facts.map(m => `${m.partLabelZh}：${glossaryTerm(m, glossary)?.zh ?? '用料待设计师核准'}`).join('；') || '用料待设计师核准';
  const asksSolid = /实木|原木|solid\s+(?:oak|wood)|real\s+oak/i.test(questionZh);
  const hasVeneer = facts.some(m => m.construction === 'WOOD_VENEER');
  const materialReply = asksSolid && hasVeneer ? `非整桌实木，${materialSummary}` : materialSummary;
  const deliveryReply = service.coverageSummaryZh + (deliveryPending ? '。请提供邮编以核实运费和售后。' : '。');
  const replyZh = category === 'FIT' ? '请提供电梯门宽、轿厢尺寸、楼道转角和房门净宽，交配送主管复核。'
    : category === 'DELIVERY' ? deliveryReply
    : asksDelivery ? `${materialReply}。配送与安装（${MARKET_META[market].labelZh}）：${deliveryReply}`
    : materialReply;
  return { category, replyZh, unresolved, owner, ticket, faqStats };
}

export function runBatchCatalogAudit(
  masters: readonly FurnitureMaster[],
  services: readonly RegionalService[],
  listings: readonly MarketListing[],
  glossary: readonly GlossaryEntry[] = CONTROLLED_GLOSSARY,
) {
  const rows = masters.flatMap(master => Object.values(evaluateAllMarkets(master, services, listings, glossary))
    .map(e => ({ sku: master.sku, ...e })));
  const blocked = rows.filter(r => r.issues.some(i => i.severity === 'BLOCK')).length;
  const publishable = rows.filter(r => r.publishAllowed).length;
  return { rows, total: rows.length, blocked, publishable, pending: rows.length - publishable - blocked,
    zoneInquiries: rows.filter(r => r.requiresZoneInquiry).length };
}
