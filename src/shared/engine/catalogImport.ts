import { catalogFields, construction, masterSchema, species } from '../catalogSchema';
import type {
  CartonSpec, CatalogAuditFlag, CatalogImportIssueItem, CatalogImportResult, CatalogImportSummary, CatalogVariant,
  Construction, DimensionsMm, FurnitureMaster, GlossaryEntry, Market, MarketListing, MaterialFact, PartId, ProductCategory,
  ProductShape, RegionalService, Species,
} from '../types';
import { auditCatalogMaster, SPECIES_PATTERNS } from './catalogAudit';
import { cleanListing, CONTROLLED_GLOSSARY, MARKETS, material, regionalService } from './presets';

export { auditCatalogMaster };

const PENDING_PRICE_BY_MARKET: Record<Market, string> = {
  CN: '¥待定价',
  SG: 'S$ TBD',
  TH: '฿ รอยืนยันราคา',
  MY: 'RM Belum ditetapkan',
};

const PENDING_PRICE_PATTERN = /^(?:¥|￥|S\$|฿|RM\s*)?待(?:核)?定价$/i;

export function localizePriceDisplay(rawPrice: string | undefined, market: Market): string {
  const cleaned = (rawPrice ?? '').trim();
  if (!cleaned || PENDING_PRICE_PATTERN.test(cleaned)) {
    return PENDING_PRICE_BY_MARKET[market];
  }
  return cleaned;
}

const EXTRA_VARIANT_MATERIAL_LABELS: ReadonlyArray<{
  readonly match: RegExp;
  readonly SG: string;
  readonly TH: string;
  readonly MY: string;
}> = [
  { match: /弹簧.*记忆棉|记忆棉/, SG: 'Spring & Memory Foam', TH: 'สปริงและเมมโมรี่โฟม', MY: 'Spring & Busa Memori' },
  { match: /油蜡皮/, SG: 'Oil-Waxed Leather', TH: 'หนังออยล์แว็กซ์', MY: 'Kulit Lilin Minyak' },
  { match: /牛皮.*仿皮|仿皮.*牛皮/, SG: 'Top-Grain & Faux Leather', TH: 'หนังวัวแท้ผสมหนังเทียม', MY: 'Kulit Asli & Tiruan' },
  { match: /棉麻|麻布|亚麻|布艺/, SG: 'Cotton-Linen', TH: 'ผ้าฝ้ายลินิน', MY: 'Kapas-Linen' },
  { match: /藤/, SG: 'Woven Rattan', TH: 'หวายสาน', MY: 'Anyaman Rotan' },
  { match: /竹/, SG: 'Bamboo', TH: 'ไม้ไผ่', MY: 'Buluh' },
  { match: /石材|石板|大理石/, SG: 'Natural Stone', TH: 'หินธรรมชาติ', MY: 'Batu Semula Jadi' },
  { match: /玻璃/, SG: 'Art Glass', TH: 'กระจกศิลป์', MY: 'Kaca Seni' },
];

export function formatLocalizedVariantLabel(
  variant: CatalogVariant,
  market: Market,
  glossary: readonly GlossaryEntry[] = CONTROLLED_GLOSSARY,
): string {
  if (market === 'CN') {
    if (variant.priceDisplayCn && !variant.labelZh.includes(variant.priceDisplayCn)) {
      return `${variant.labelZh} · ${variant.priceDisplayCn}`;
    }
    return variant.labelZh;
  }

  const langKey = ({ SG: 'en', TH: 'th', MY: 'ms' } as const)[market];
  const matchedGlossary = variant.construction
    ? glossary.find(
        (entry) =>
          entry.construction === variant.construction &&
          (variant.species ? entry.species === variant.species : entry.species === 'UNKNOWN' || entry.species === 'OTHER'),
      ) ?? glossary.find((entry) => entry.construction === variant.construction && entry.species === 'UNKNOWN')
    : undefined;

  let matText = matchedGlossary?.[langKey] ?? '';
  if (!matText && variant.materialLabelZh) {
    const extra = EXTRA_VARIANT_MATERIAL_LABELS.find((item) => item.match.test(variant.materialLabelZh!));
    if (extra) matText = extra[market];
  }

  const fmtAxis = (vMm: number) => Math.round((vMm / 10) * 10) / 10;
  const dimsText = variant.diameterMm
    ? `Φ${fmtAxis(variant.diameterMm)} × ${fmtAxis(variant.dimensions.heightMm)} cm`
    : `${fmtAxis(variant.dimensions.lengthMm)} × ${fmtAxis(variant.dimensions.widthMm)} × ${fmtAxis(variant.dimensions.heightMm)} cm`;
  const seatText = variant.seatHeightMm ? `SH${fmtAxis(variant.seatHeightMm)}` : '';

  const pairingPending = Boolean(variant.priceDisplayCn?.includes('木种搭配待核'));
  const cny = variant.priceCny ?? (() => {
    const m = variant.priceDisplayCn?.match(/¥\s*([\d,]+)/);
    return m ? Number(m[1].replace(/,/g, '')) : null;
  })();

  let priceText = '';
  if (cny != null && Number.isFinite(cny)) {
    const formatted = `¥${cny.toLocaleString('en-US')}`;
    if (market === 'SG') priceText = `CN ref. ${formatted}${pairingPending ? ' (pairing TBD)' : ''}`;
    else if (market === 'TH') priceText = `ราคาอ้างอิง ${formatted}${pairingPending ? ' (รอยืนยันคู่ไม้)' : ''}`;
    else priceText = `Rujukan ${formatted}${pairingPending ? ' (padanan TBD)' : ''}`;
  } else if (variant.priceDisplayCn?.includes('待核价')) {
    if (market === 'SG') priceText = `Price TBD${pairingPending ? ' (pairing TBD)' : ''}`;
    else if (market === 'TH') priceText = `รอยืนยันราคา${pairingPending ? ' (รอยืนยันคู่ไม้)' : ''}`;
    else priceText = `Harga TBD${pairingPending ? ' (padanan TBD)' : ''}`;
  }

  return [matText, dimsText, seatText, priceText].filter(Boolean).join(' · ');
}

type Row = Record<string, unknown>;
type SourceFormat = CatalogImportSummary['sourceFormat'];
type Candidate = Pick<FurnitureMaster, 'sku' | 'designNameZh' | 'designNameEn' | 'muyeTier' | 'materials'>
  & Partial<FurnitureMaster>;
const pendingBox = /待补录|原册未披露|估测外箱|待物流补测/;
const series = {
  AZ: 'TABLE', AY: 'CHAIR', AD: 'STOOL', AJ: 'SIDE_TABLE', AS: 'SOFA', AC: 'BED', AG: 'CABINET', APP: 'ACCESSORY',
} as const;
const labels: Record<SourceFormat, string> = {
  MUYE_FULL_CATALOG_JSON: '沐野产品册 · A 类成品家具',
  MUYE_SECTION_CSV: '沐野成品家具板块 CSV',
  B19_STANDARD_JSON: 'B19 标准商品主档',
  SINGLE_MASTER_JSON: '单条商品主档',
};
const str = (v: unknown) => typeof v === 'string' ? v.trim() : '';
const isRow = (v: unknown): v is Row => !!v && typeof v === 'object' && !Array.isArray(v);
const rowsOf = (v: unknown): Row[] => Array.isArray(v) ? v.filter(isRow) : [];
const strings = (v: unknown, sep = '/') => (Array.isArray(v) ? v : str(v).split(sep)).map(str).filter(Boolean);
const positive = (v: unknown) => {
  const n = typeof v === 'number' ? v : Number(str(v));
  return Number.isFinite(n) && n > 0 ? n : null;
};
const mm = (cm: unknown) => Math.round((positive(cm) ?? 0) * 10) || null;
function dimensions(l: unknown, w: unknown, h: unknown): DimensionsMm | undefined {
  const lengthMm = mm(l), widthMm = mm(w), heightMm = mm(h);
  return lengthMm && widthMm && heightMm ? { lengthMm, widthMm, heightMm } : undefined;
}

// 逐字符读取，保留引号内的 CRLF、逗号和成对双引号。
function csvRows(text: string): Row[] {
  const records: string[][] = [];
  let row: string[] = [], value = '', quoted = false, closed = false;
  for (let i = 0; i <= text.length; i++) {
    const ch = text[i] ?? '\n';
    if (quoted) {
      if (ch !== '"') value += ch;
      else if (text[i + 1] === '"') { value += '"'; i++; }
      else { quoted = false; closed = true; }
    } else if (ch === ',' || ch === '\r' || ch === '\n') {
      row.push(value);
      value = '';
      closed = false;
      if (ch === ',') continue;
      if (row.some(cell => cell.trim())) records.push(row);
      row = [];
      if (ch === '\r' && text[i + 1] === '\n') i++;
    } else if (ch === '"' && !value && !closed) quoted = true;
    else if (closed || ch === '"') throw new Error(`CSV 第 ${records.length + 1} 条引号格式无效。`);
    else value += ch;
  }
  if (quoted) throw new Error('CSV 引号未闭合。');
  const header = records.shift()?.map(cell => cell.trim()) ?? [];
  if (!header.includes('catalog_id') || !header.includes('name_zh') || new Set(header).size !== header.length) {
    throw new Error('请使用沐野成品家具 CSV，表头需包含 catalog_id 和 name_zh 且不能重复。');
  }
  return records.map((cells, i) => {
    if (cells.length !== header.length) throw new Error(`CSV 第 ${i + 2} 条列数与表头不符。`);
    return Object.fromEntries(header.map((key, j) => [key, cells[j]]));
  });
}

function decode(text: string, fileName?: string): { format: SourceFormat; rows: unknown[]; title?: string } {
  const source = text.trim();
  if (!source) throw new Error('导入文件为空，至少需要 1 款商品主档。');
  if (!source.startsWith('{') && !source.startsWith('[') && (/\.csv$/i.test(fileName ?? '') || source.includes('catalog_id'))) {
    return { format: 'MUYE_SECTION_CSV', rows: csvRows(source) };
  }
  const data: unknown = JSON.parse(source);
  if (isRow(data) && Array.isArray(data.section_a_finished_furniture)) {
    const title = isRow(data.metadata) ? str(data.metadata.source_title) : '';
    return { format: 'MUYE_FULL_CATALOG_JSON', rows: data.section_a_finished_furniture, title };
  }
  return Array.isArray(data) ? { format: 'B19_STANDARD_JSON', rows: data }
    : { format: 'SINGLE_MASTER_JSON', rows: [data] };
}

function inferCategory(name: string): ProductCategory {
  if (/定制柜|custom cabinet/i.test(name)) return 'CUSTOM_CABINET';
  if (/定制门|套装门|custom door/i.test(name)) return 'CUSTOM_DOOR';
  if (/柜|书架|置物架|cabinet|shelf|bookcase/i.test(name)) return 'CABINET';
  if (/沙发|sofa|couch/i.test(name)) return 'SOFA';
  if (/凳|stool|bench/i.test(name)) return 'STOOL';
  if (/椅|chair/i.test(name)) return 'CHAIR';
  if (/床|bed/i.test(name)) return 'BED';
  if (/几|side table|coffee table/i.test(name)) return 'SIDE_TABLE';
  if (/摆件|软装|灯|镜|挂画|石板画|accessory|lamp|mirror/i.test(name)) return 'ACCESSORY';
  return 'TABLE';
}

function inferShape(name: string, d: DimensionsMm, diameter?: number | null): ProductShape {
  if (d.lengthMm !== d.widthMm) return 'RECTANGULAR';
  if (/圆柱|木墩|cylind/i.test(name)) return 'CYLINDRICAL';
  return diameter || /(?<!椭)圆|[ΦØ⌀]|\bround\b/i.test(name) ? 'ROUND' : 'RECTANGULAR';
}

type MaterialOption = { materialLabelZh: string; construction: Construction; species: Species };
function resolveMaterial(label: string, rawConstruction?: unknown, rawSpecies?: unknown): MaterialOption {
  const materialLabelZh = label.split(/[｜|]/)[0].trim().replace(/^[lt](?=绿柄桑|藤)|^[净然野]$/, '');
  const codedSpecies = rawSpecies ? species.parse(rawSpecies) : undefined;
  const wood = SPECIES_PATTERNS.find(p => materialLabelZh.includes(p.labelZh) || materialLabelZh.search(p.pattern) >= 0);
  const tree = codedSpecies && codedSpecies !== 'UNKNOWN' && codedSpecies !== 'OTHER' ? codedSpecies : wood?.species;
  let kind: Construction = rawConstruction ? construction.parse(rawConstruction) : 'UNKNOWN';
  if (kind === 'UNKNOWN') {
    if (/牛皮.*仿皮|仿皮.*牛皮/.test(materialLabelZh)) kind = 'LEATHER_MIX';
    else if (/麻布|棉麻|亚麻|布艺/.test(materialLabelZh)) kind = 'FABRIC';
    else if (/藤/.test(materialLabelZh)) kind = 'RATTAN';
    else if (/石材|石板|大理石|天然石/.test(materialLabelZh)) kind = 'STONE';
    else if (/玻璃/.test(materialLabelZh)) kind = 'GLASS';
    else if (/贴面|木皮/.test(materialLabelZh)) kind = 'WOOD_VENEER';
    else if (tree || /实木/.test(materialLabelZh)) kind = 'SOLID_WOOD';
  }
  const nonWood = ['LEATHER_MIX', 'FABRIC', 'RATTAN', 'STONE', 'GLASS'].includes(kind);
  return { materialLabelZh, construction: kind, species: nonWood ? 'OTHER' : tree ?? codedSpecies ?? 'UNKNOWN' };
}

function primaryPart(category: ProductCategory, kind: Construction): PartId {
  if (category === 'TABLE' || category === 'SIDE_TABLE') return 'TOP';
  if (category === 'CUSTOM_DOOR') return 'DOOR_PANEL';
  if (category === 'CABINET' || category === 'CUSTOM_CABINET') return 'CARCASS';
  if (kind === 'LEATHER_MIX' || kind === 'FABRIC') return 'UPHOLSTERY';
  if (['CHAIR', 'STOOL', 'SOFA', 'BED'].includes(category) && kind === 'SOLID_WOOD') return 'FRAME';
  return 'MAIN';
}

function facts(sku: string, category: ProductCategory, name: string, option: MaterialOption): MaterialFact[] {
  const { construction: kind, species: tree } = option;
  const stoneArt = /石板画/.test(name) && kind === 'SOLID_WOOD';
  const part = stoneArt ? 'FRAME' : primaryPart(category, kind);
  const list = [material(sku, part, kind, tree)];
  if (stoneArt) list.push(material(sku, 'MAIN', 'STONE', 'OTHER'));
  if (/玻璃格/.test(name) && part === 'CARCASS') list.push(material(sku, 'MAIN', 'GLASS', 'OTHER'));
  if (/藤编/.test(name) && kind === 'SOLID_WOOD') {
    list.push(material(sku, part === 'CARCASS' ? 'DOOR_PANEL' : 'UPHOLSTERY', 'RATTAN', 'OTHER'));
  }
  return list;
}

function materialOptions(r: Row): MaterialOption[] {
  const options = rowsOf(r.material_options).map(o => resolveMaterial(str(o.material_zh), o.construction_code, o.species_code));
  if (options.length) return options;
  const primary = resolveMaterial(str(r.primary_material_zh) || str(r.material_raw).split(/[；;]/)[0],
    r.primary_construction_code, r.primary_species_code);
  const rest = str(r.material_raw).split(/[；;]/).slice(1).filter(Boolean).map(label => resolveMaterial(label));
  return [primary, ...rest];
}

// CSV 的多档宽、深、高按序配对，缺少后续档时沿用最后一档，与原册 parsed_variants 一致。
function sizeRows(r: Row, d: Row): Row[] {
  const original = rowsOf(r.sku_variants);
  if (original.length) return original;
  const values = (v: unknown) => (Array.isArray(v) ? v : str(v).split('/')).map(n =>
    positive(typeof n === 'string' ? n.split('-')[0] : n));
  const widths = values(d.widths_cm), depths = values(d.depths_cm), heights = values(d.heights_cm);
  const diameters = values(d.diameters_cm);
  const prices = values(r.prices_cny ?? str(r.price_raw).replace(/[¥￥,]/g, ''));
  const parsed = rowsOf(d.parsed_variants);
  const count = Math.max(parsed.length, widths.length, depths.length, heights.length, diameters.length, prices.length);
  return Array.from({ length: count }, (_, i) => {
    const at = (ns: (number | null)[]) => ns[Math.min(i, ns.length - 1)];
    return { width_cm: at(widths), depth_cm: at(depths), height_cm: at(heights), diameter_cm: at(diameters),
      seat_height_cm: d.seat_height_cm, price_cny: prices[i] ?? (prices.length === 1 ? prices[0] : null),
      ...parsed[Math.min(i, parsed.length - 1)] };
  });
}

function nativeVariants(r: Row, d: Row, options: MaterialOption[]) {
  const sizes = sizeRows(r, d);
  const distinct = options.filter((o, i) => options.findIndex(x => x.construction === o.construction && x.species === o.species) === i);
  const bound = sizes.some(s => s.material_zh || s.species_code || s.construction_code);
  const variants: (CatalogVariant & MaterialOption)[] = [];
  // 原册只给尺寸价、未逐档绑定木种时，保留原价并明确标记组合待核。
  for (const option of bound ? [distinct[0]] : distinct) {
    for (const [i, s] of sizes.entries()) {
      const diameterMm = mm(s.diameter_cm);
      const dims = dimensions(s.diameter_cm ?? s.width_cm, s.diameter_cm ?? s.depth_cm, s.height_cm);
      if (!dims) continue;
      const seatHeightMm = mm(s.seat_height_cm ?? d.seat_height_cm);
      const mat = s.material_zh || s.species_code || s.construction_code
        ? resolveMaterial(str(s.material_zh), s.construction_code, s.species_code) : option;
      const priceCny = positive(s.price_cny);
      const price = priceCny === null ? '待核价' : `¥${priceCny.toLocaleString('en-US')}`;
      const priceDisplayCn = price + (!bound && distinct.length > 1 ? '（木种搭配待核）' : '');
      const base = diameterMm ? `Φ${diameterMm / 10}` : `${dims.lengthMm / 10} × ${dims.widthMm / 10}`;
      const labelZh = [mat.materialLabelZh, `${base} × ${dims.heightMm / 10} cm`, priceDisplayCn].filter(Boolean).join(' · ');
      variants.push({ id: `${str(r.catalog_id)}-${i + 1}-${mat.construction}-${mat.species}`, labelZh, dimensions: dims,
        diameterMm, seatHeightMm, ...mat, priceCny, priceDisplayCn });
    }
  }
  return variants;
}

function nativeRow(r: Row, sku: string, name: string, category: ProductCategory): Candidate {
  const d = isRow(r.dimensions) ? r.dimensions : r;
  const options = materialOptions(r);
  const variants = nativeVariants(r, d, options);
  const first = variants[0];
  const shape = str(d.shape).toUpperCase();
  const tiers = strings(r.tiers);
  const muyeTier = tiers.find(t => t === '然' || t === '野') ?? '净';
  const slide = positive(r.slide_number);
  const heroImage = str(r.hero_image) || str(r.heroImage) || str(r.photo_url) || str(r.image_url) || undefined;
  return {
    sku, category, designNameZh: name, designNameEn: str(r.name_en) || name,
    ...(heroImage ? { heroImage } : {}),
    seriesNameZh: str(r.series_name_zh), muyeTier, naturalDisclosureRequired: muyeTier !== '净',
    sourceSlide: slide, sourcePrintedPage: str(r.printed_page) || null,
    isFeatured: r.is_featured === true || /^(★|1|true)$/i.test(str(r.is_featured)),
    colorsZh: strings(r.colors_zh), rawPriceText: str(r.price_raw),
    rawDimensionsText: str(r.dimensions_raw) || str(d.raw), rawMaterialText: str(r.material_raw),
    shape: shape === 'ROUND' || shape === 'CYLINDRICAL' ? shape : first?.diameterMm ? 'ROUND' : 'RECTANGULAR',
    diameterMm: first?.diameterMm, seatHeightMm: first?.seatHeightMm, finished: first?.dimensions,
    variants, activeVariantId: first?.id,
    materials: facts(sku, category, name, first ?? options[0]),
    packagingStatus: 'ESTIMATED_FROM_BARE',
    catalogAuditFlags: tiers.length ? [] : [{ code: 'TIER-MISSING', severity: 'INFO', owner: 'DESIGNER',
      field: 'muyeTier', messageZh: '原册未标注分级，请勿对外宣称为净、然或野。' }],
    evidenceDoc: `沐野产品册${slide ? ` · 第 ${slide} 页` : ''} · ${sku}`,
  };
}

function flatRow(r: Row, sku: string, name: string, category: ProductCategory): Candidate {
  if ('finished' in r) return masterSchema.parse(r);
  const fields = catalogFields.parse(r);
  const finished = dimensions(r.lengthCm, r.widthCm, r.heightCm);
  if (!finished) throw new Error(`货号 ${sku} 的成品长宽高必须大于 0 cm。`);
  const tier = r.muyeTier ?? fields.rawMaterialText?.match(/[｜|]([然野净])(?:[｜|]|$)/)?.[1];
  const muyeTier = tier === '然' || tier === '野' ? tier : '净';
  const scene = str(r.spaceSceneZh);
  const label = fields.rawMaterialText ?? name.match(/（([^（）｜]+)｜[然野净]）/)?.[1] ?? '';
  const legacyTable = category === 'TABLE' && !label && (!r.topConstruction || r.topConstruction === 'WOOD_VENEER');
  const primary = legacyTable ? resolveMaterial('', 'WOOD_VENEER', r.topSpecies ?? 'OAK')
    : resolveMaterial(label, r.topConstruction, r.topSpecies);
  const materials = facts(sku, category, name, primary);
  if (category === 'TABLE' || (r.legsConstruction && r.legsConstruction !== 'UNKNOWN')) {
    const legs = resolveMaterial('', r.legsConstruction, r.legsSpecies);
    materials.push(material(sku, 'LEGS', legs.construction, legs.species));
  }
  if (r.cartons != null && !Array.isArray(r.cartons)) throw new Error(`货号 ${sku} 的包装记录必须为数组。`);
  const rawCartons = r.cartons ?? [];
  const placeholder = rawCartons.some(c => isRow(c) && pendingBox.test(str(c.labelZh))) ||
    fields.packagingStatus === 'ESTIMATED_FROM_BARE' || pendingBox.test(scene);
  const cartons = placeholder ? [] : rawCartons.map((c: unknown, i): CartonSpec => {
    const box = isRow(c) ? c : {};
    const outerDimensions = dimensions(box.lengthCm, box.widthCm, box.heightCm);
    if (!outerDimensions) throw new Error(`货号 ${sku} 第 ${i + 1} 箱外尺寸无效。`);
    const id = str(box.id) || String.fromCharCode(65 + i);
    const partIds = rawCartons.length === 1 ? materials.map(m => m.partId) : [materials[i]?.partId ?? 'LEGS'];
    return { id, labelZh: str(box.labelZh) || `第 ${i + 1} 箱`, labelEn: `Carton ${id}`,
      partIds: Array.isArray(box.partIds) ? box.partIds : partIds, outerDimensions, weightKg: positive(box.weightKg) };
  });
  const heroImage = str(r.heroImage) || str(r.hero_image) || str(r.photoUrl) || str(r.imageUrl) || undefined;
  return {
    ...fields, sku, category, muyeTier, designNameZh: name, designNameEn: str(r.designNameEn) || name,
    ...(heroImage ? { heroImage } : {}),
    rawMaterialText: label || undefined, rawPriceText: fields.rawPriceText ?? (str(r.priceCn) || undefined),
    sourceSlide: fields.sourceSlide ?? positive(scene.match(/S(\d{3})/)?.[1]),
    finished, materials, cartons, spaceSceneZh: scene || undefined,
    detachableLegs: r.detachableLegs !== false && cartons.length > 1,
  };
}

export function estimatedOuter(d: DimensionsMm): DimensionsMm {
  return { lengthMm: d.lengthMm + 60, widthMm: d.widthMm + 60, heightMm: d.heightMm + 60 };
}

function estimate(finished: DimensionsMm, materials: readonly MaterialFact[]): CartonSpec {
  return { id: 'A', labelZh: 'A 箱 · 整件估测外箱（原册未披露，待物流补测）', labelEn: 'Carton A (estimated)',
    partIds: [...new Set(materials.map(m => m.partId))], outerDimensions: estimatedOuter(finished), weightKg: null };
}

function complete(candidate: Candidate, finished: DimensionsMm): FurnitureMaster {
  const { sku, materials, category, designNameZh, designNameEn, variants, activeVariantId } = candidate;
  if (variants && new Set(variants.map(v => v.id)).size !== variants.length) throw new Error(`货号 ${sku} 的规格编号重复。`);
  if (activeVariantId && !variants?.some(v => v.id === activeVariantId)) throw new Error(`货号 ${sku} 的当前规格不存在。`);
  const shape = candidate.shape ?? inferShape(`${designNameZh} ${designNameEn}`, finished, candidate.diameterMm);
  const boxes = candidate.cartons ?? [];
  const estimated = !boxes.length || boxes.some(c => pendingBox.test(c.labelZh)) || pendingBox.test(candidate.spaceSceneZh ?? '');
  const packagingStatus = candidate.packagingStatus === 'MISSING' || boxes.some(c => !c.outerDimensions) ? 'MISSING'
    : estimated || candidate.packagingStatus === 'ESTIMATED_FROM_BARE' ? 'ESTIMATED_FROM_BARE' : 'VERIFIED';
  const detachableLegs = packagingStatus === 'VERIFIED' && !!candidate.detachableLegs;
  const cartons = packagingStatus === 'ESTIMATED_FROM_BARE' ? [estimate(finished, materials)] : boxes;
  const detachablePartsZh = packagingStatus === 'VERIFIED'
    ? candidate.detachablePartsZh ?? (detachableLegs ? `可拆部件，共 ${cartons.length} 箱发运` : '整件结构，不可拆分')
    : '拆装方式待物流确认，暂按整件推演';
  return masterSchema.parse({
    revision: 1, heroImage: '/assets/table-140.webp', displayUnit: 'cm', approval: 'APPROVED',
    evidenceDoc: `${sku} 客户导入主档资料`, careNotesZh: '请按用料及表面处理方式确认保养要求。',
    ...candidate, category, shape, finished, packagingStatus, detachableLegs, detachablePartsZh, cartons,
    naturalDisclosureRequired: candidate.muyeTier !== '净' || !!candidate.naturalDisclosureRequired,
    diameterMm: candidate.diameterMm ?? (shape === 'RECTANGULAR' ? null : finished.lengthMm),
    spaceSceneZh: candidate.spaceSceneZh || '摆放前请核对可用空间，并留出通行距离。',
  });
}

function withSourceFlags(flags: CatalogAuditFlag[], source: readonly CatalogAuditFlag[] = []) {
  for (const flag of source) {
    if (!flags.some(f => f.code === flag.code && f.field === flag.field)) flags.push(flag);
  }
  return flags;
}

export function applyMasterVariant(master: FurnitureMaster, variantId: string): FurnitureMaster {
  const variant = master.variants?.find(v => v.id === variantId);
  if (!variant) throw new RangeError(`货号 ${master.sku} 不存在规格 ${variantId}。`);
  const finished = variant.dimensions;
  const primary = master.materials.find(m => m.partId === 'TOP' && m.layer !== 'CORE')
    ?? master.materials.find(m => m.layer !== 'CORE');
  const materials = master.materials.map(fact => {
    if (fact !== primary || !(variant.construction || variant.species || variant.materialLabelZh)) return fact;
    const opt = resolveMaterial(variant.materialLabelZh ?? '', variant.construction, variant.species);
    const kind = variant.construction ?? (variant.materialLabelZh && opt.construction !== 'UNKNOWN' ? opt.construction : fact.construction);
    const tree = variant.species ?? (variant.materialLabelZh || kind !== fact.construction ? opt.species : fact.species);
    if (kind === fact.construction && tree === fact.species) return fact;
    return material(master.sku, fact.partId, kind, tree);
  });
  const diameterMm = variant.diameterMm === undefined ? (master.diameterMm ? finished.lengthMm : null) : variant.diameterMm;
  const next = {
    ...master, finished, activeVariantId: variant.id, revision: master.revision + 1, materials,
    diameterMm, shape: diameterMm ? master.shape === 'CYLINDRICAL' ? 'CYLINDRICAL' : 'ROUND' : 'RECTANGULAR',
    seatHeightMm: variant.seatHeightMm === undefined ? master.seatHeightMm : variant.seatHeightMm,
    cartons: master.packagingStatus === 'ESTIMATED_FROM_BARE' ? [estimate(finished, materials)] : master.cartons,
  } satisfies FurnitureMaster;
  const source = master.catalogAuditFlags?.filter(f => !['MAT-02', 'MAT-MIX', 'MAT-03'].includes(f.code));
  return { ...next, catalogAuditFlags: withSourceFlags(auditCatalogMaster(next), source) };
}

export function importClientCatalog(rawText: string, fileName?: string): CatalogImportResult {
  const { format, rows, title } = decode(rawText, fileName);
  if (!rows.length) throw new Error('导入文件为空，至少需要 1 款商品主档。');
  const masters: FurnitureMaster[] = [], services: RegionalService[] = [], listings: MarketListing[] = [];
  const skippedReasons: string[] = [], criticalFindings: CatalogImportIssueItem[] = [];
  const seen = new Set<string>(), seriesCounts = new Map<string, number>();
  let ambiguousSpeciesCount = 0, blockFlagCount = 0, warnFlagCount = 0;
  let missingPackagingCount = 0, naturalDisclosureCount = 0;
  for (const [index, input] of rows.entries()) {
    const r = isRow(input) ? input : {};
    const native = 'catalog_id' in r || format === 'MUYE_SECTION_CSV' || format === 'MUYE_FULL_CATALOG_JSON';
    const sku = str(native ? r.catalog_id : r.sku);
    const nameZh = str(native ? r.name_zh : r.designNameZh);
    if (!sku || !nameZh) throw new Error(`第 ${index + 1} 条缺少货号（sku）或中文名称（designNameZh）。`);
    if (seen.has(sku)) throw new Error(`货号 ${sku} 重复，请核对主档。`);
    seen.add(sku);
    const prefix = sku.toUpperCase().match(/(?:^|[-_])(APP|AZ|AY|AD|AJ|AS|AC|AG)(?=[-_\d]|$)/)?.[1];
    const code = str(native ? r.series_code : r.seriesCode).toUpperCase() || prefix;
    const bySeries = code && Object.hasOwn(series, code) ? series[code as keyof typeof series] : undefined;
    const category = (!native && catalogFields.shape.category.parse(r.category)) || bySeries ||
      inferCategory(`${nameZh} ${str(r.designNameEn)}`);
    const seriesCode = code ?? Object.keys(series).find(k => series[k as keyof typeof series] === category) ?? category;
    const row = native ? nativeRow(r, sku, nameZh, category) : flatRow(r, sku, nameZh, category);
    const base = { ...row, category, seriesCode };
    const ready = row.finished && complete(base, row.finished);
    const flags = withSourceFlags(auditCatalogMaster(ready ?? base, strings(r.quality_flags, ';')), row.catalogAuditFlags);
    if (flags.some(f => f.code === 'MAT-02')) ambiguousSpeciesCount++;
    for (const flag of flags) {
      if (flag.severity === 'INFO') continue;
      if (flag.severity === 'BLOCK') blockFlagCount++;
      else warnFlagCount++;
      criticalFindings.push({ sku, nameZh, nameEn: row.designNameEn, seriesCode, slideNumber: row.sourceSlide, flag });
    }
    if (!ready) {
      skippedReasons.push(`${sku} ${nameZh}：缺少可量尺寸（${row.rawDimensionsText || '未标注'}）。`);
      continue;
    }
    // 英文木种冲突只影响沿用该译名的站点，原始尺寸、用料等硬错误需先退回主档。
    const returned = flags.some(f => f.severity === 'BLOCK' && f.code !== 'MAT-03');
    const master: FurnitureMaster = { ...ready, catalogAuditFlags: flags, approval: returned ? 'RETURNED' : ready.approval };
    masters.push(master);
    if (master.packagingStatus !== 'VERIFIED') missingPackagingCount++;
    if (master.naturalDisclosureRequired) naturalDisclosureCount++;
    seriesCounts.set(seriesCode, (seriesCounts.get(seriesCode) ?? 0) + 1);
    const active = master.variants?.find(v => v.id === master.activeVariantId);
    const prices: Record<Market, string> = {
      CN: localizePriceDisplay(str(r.priceCn) || active?.priceDisplayCn || master.rawPriceText, 'CN'),
      SG: localizePriceDisplay(str(r.priceSg), 'SG'),
      TH: localizePriceDisplay(str(r.priceTh), 'TH'),
      MY: localizePriceDisplay(str(r.priceMy), 'MY'),
    };
    const noInstallation = master.seriesNameZh?.includes('不含安装') || master.spaceSceneZh.includes('不含安装');
    for (const market of MARKETS) {
      const service = { ...regionalService(sku, market), priceDisplay: prices[market] };
      if (market === 'CN' && noInstallation) {
        service.installation = 'NONE';
        service.coverageSummaryZh = '国内主城送货入户，不含安装';
        service.adaptationReasonZh = '原册注明此系列不含安装。';
      }
      services.push(service);
      listings.push(cleanListing(master, service));
    }
  }
  criticalFindings.sort((a, b) => Number(b.flag.severity === 'BLOCK') - Number(a.flag.severity === 'BLOCK'));
  return { masters, services, listings, summary: {
    sourceFormat: format, sourceLabelZh: title || labels[format], importedCount: masters.length,
    skippedCount: skippedReasons.length, skippedReasons, seriesCounts: Object.fromEntries(seriesCounts),
    blockFlagCount, warnFlagCount, ambiguousSpeciesCount, missingPackagingCount, naturalDisclosureCount, criticalFindings,
  } };
}

export function parseImportedCatalogJson(rawText: string): CatalogImportResult {
  return importClientCatalog(rawText);
}
