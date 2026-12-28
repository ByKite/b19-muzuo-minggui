import type { CatalogAuditFlag, CatalogFields, FurnitureMaster, Species } from '../types';

export const SPECIES_PATTERNS: readonly {
  readonly species: Species;
  readonly labelZh: string;
  readonly pattern: RegExp;
}[] = [
  { species: 'OAK', labelZh: '橡木', pattern: /(?:\b(?:white\s+|red\s+)?oak\b|(?:北美)?(?:白|红)?橡木|โอ๊ค|\bkayu\s+oak\b)/giu },
  { species: 'WALNUT', labelZh: '胡桃木', pattern: /(?:\b(?:black\s+)?walnut\b|(?:北美)?黑?胡桃木?|วอลนัท)/giu },
  { species: 'ASH', labelZh: '白蜡木', pattern: /(?:\bash\b|白蜡木|水曲柳|ไม้แอช|\bkayu\s+ash\b)/giu },
  { species: 'SAPELE', labelZh: '沙比利', pattern: /(?:\bsapele\b|沙比利|ไม้ซาเปเล่)/giu },
  { species: 'IROKO', labelZh: '绿柄桑', pattern: /(?:\biroko\b|绿柄桑|ไม้อิโรโก)/giu },
  { species: 'MERBAU', labelZh: '菠萝格', pattern: /(?:\bmerbau\b|菠萝格|ไม้หลุมพอ)/giu },
  { species: 'ALDER', labelZh: '桤木', pattern: /(?:\balder\b|桤木|ไม้ออลเดอร์)/giu },
  { species: 'CHERRY', labelZh: '北美樱桃木', pattern: /(?:\b(?:north\s+american\s+)?cherry\b|(?:北美)?樱桃木|ไม้เชอร์รี่|\bkayu\s+ceri\b)/giu },
  { species: 'CARBONIZED_BOXWOOD', labelZh: '碳化黄杨木', pattern: /(?:\bcarbonized\s+boxwood\b|碳化黄杨木|ไม้บ็อกซ์วูดคาร์บอนไนซ์|\bkayu\s+boxwood\s+berkarbon\b)/giu },
  { species: 'RECLAIMED_WOOD', labelZh: '旧木', pattern: /(?:\breclaimed\s+wood\b|旧木实木|ไม้เก่าแท้|\bkayu\s+kitar\s+semula\b)/giu },
];

type AuditInput = CatalogFields & Pick<FurnitureMaster, 'designNameZh' | 'designNameEn' | 'materials' | 'muyeTier'>
  & Partial<Pick<FurnitureMaster, 'finished'>>;

/** 先核对原始字段，再合并原册批注；无可量尺寸的条目也参加材质体检。 */
export function auditCatalogMaster(master: AuditInput, sourceFlags: readonly string[] = []): CatalogAuditFlag[] {
  const { designNameZh: zh, designNameEn: en, materials, variants = [], finished,
    rawMaterialText: rawMaterial, rawDimensionsText: rawSize } = master;
  const flags: CatalogAuditFlag[] = [];
  const marked = (prefix: string) => sourceFlags.some(s => s.startsWith(prefix));
  function add(code: string, severity: CatalogAuditFlag['severity'], owner: CatalogAuditFlag['owner'],
    field: string, messageZh: string, rawSnippet?: string) {
    flags.push({ code, severity, owner, field, messageZh, rawSnippet });
  }

  const woods = materials.filter(m => m.species !== 'UNKNOWN' && m.species !== 'OTHER');
  const english = en.normalize('NFKC');
  const conflict = SPECIES_PATTERNS.find(p => en !== zh && english.search(p.pattern) >= 0 &&
    woods.length && !woods.some(m => m.species === p.species) && !variants.some(v => v.species === p.species));
  if (conflict || marked('EN_MAT03_SPECIES_MISMATCH')) {
    const expected = rawMaterial || woods.map(m => m.species).join(' / ');
    add('MAT-03', 'BLOCK', 'DESIGNER', 'designNameEn',
      `英文名中的${conflict?.labelZh ?? '木种'}与主材「${expected}」不符，请核对原名与用料。`, en);
  }
  const widths = rawSize?.split(/W/i)[0].split('/').map(Number) ?? [];
  const oversizedSofa = master.category === 'SOFA' && (widths.some(cm => cm >= 600) ||
    [finished, ...variants.map(v => v.dimensions)].some(d => d && Math.max(d.lengthMm, d.widthMm) >= 6000));
  if (marked('DIM_SUSPECTED_10X_UNIT_ERROR') || oversizedSofa) {
    add('UNIT-02', 'BLOCK', 'OPS', 'rawDimensionsText',
      '沙发宽度异常，疑似毫米误写为厘米（相差 10 倍），请逐档复核。', rawSize ?? `${finished?.lengthMm} mm`);
  }
  const bunk = /上下床|双层床|高低床/.test(zh);
  if (marked('DIM_COPYPASTE_SUSPECTED') || (bunk && finished && finished.heightMm < 1000)) {
    add('DIM-01', 'BLOCK', 'OPS', 'rawDimensionsText',
      `上下床标高仅 ${(finished?.heightMm ?? 0) / 10} cm，疑似沿用了其他床架的尺寸。`, rawSize);
  }
  if (marked('EN_COPYPASTE_ERROR') || (bunk && /\btatami\b/i.test(en)) ||
    (/懒人沙发/.test(zh) && /\btravell?er sofa\b/i.test(en)) ||
    (/玄关柜/.test(zh) && /\bfour.drawer\b/i.test(en)) || (/抽柜/.test(zh) && /\bshelf\b/i.test(en))) {
    add('COPY-01', 'BLOCK', 'OPS', 'designNameEn', `「${zh}」与英文名「${en}」不符，疑似误用其他款的名称。`, en);
  }
  if (marked('MATERIAL_LINE_MISSING') || marked('MATERIAL_NAME_MISSING') ||
    (materials.every(m => m.construction === 'UNKNOWN' && m.species === 'UNKNOWN') &&
      (!rawMaterial || /^(?:[然野净][｜|]|材质待核)/.test(rawMaterial)))) {
    add('COPY-01', 'BLOCK', 'DESIGNER', 'rawMaterialText', '未提供主材名称，请主创补录用料。', rawMaterial);
  }
  if (marked('AMBIGUOUS_SOLID_WOOD_NO_SPECIES') ||
    materials.some(m => m.construction === 'SOLID_WOOD' && m.species === 'UNKNOWN')) {
    add('MAT-02', 'WARN', 'DESIGNER', 'materials', '仅标注了实木，未注明木种，请主创补录。', rawMaterial);
  }
  if (marked('MIXED_LEATHER_DISCLOSURE_REQUIRED') || materials.some(m => m.construction === 'LEATHER_MIX')) {
    add('MAT-MIX', 'WARN', 'DESIGNER', 'materials', '接触面为头层牛皮，其余为仿皮，须分部位披露。', rawMaterial);
  }
  if (marked('MATERIAL_TYPO_PREFIX')) {
    add('COPY-02', 'WARN', 'DESIGNER', 'rawMaterialText', '原材质名称含多余前缀，请核对。', rawMaterial);
  }
  if (marked('EN_PINYIN_TYPO') || marked('EN_SPELLING_TYPO')) {
    add('COPY-02', 'WARN', 'OPS', 'designNameEn', '英文品名拼写待核。', en);
  }
  if (marked('COLOR_MISSING')) add('COPY-02', 'WARN', 'DESIGNER', 'colorsZh', '原册未注明颜色。', rawMaterial);
  if (marked('DIM_MISSING_H_SUFFIX')) add('DIM-02', 'WARN', 'OPS', 'rawDimensionsText', '原册高度缺少 H 标注。', rawSize);
  if (marked('EN_DUPLICATE_NAME_ACROSS_SKUS')) add('EN-DUPLICATE', 'INFO', 'OPS', 'designNameEn', '存在同名英文款，请按货号复核。', en);
  if (marked('EN_DOUBLE_SPACE')) add('EN-SPACE', 'INFO', 'OPS', 'designNameEn', '原英文名含连续空格。', en);
  if (marked('MATERIAL_TRAILING_SEMICOLON')) add('MAT-PUNCT', 'INFO', 'DESIGNER', 'rawMaterialText', '用料末尾多出分号。', rawMaterial);
  if (finished && master.packagingStatus && master.packagingStatus !== 'VERIFIED') {
    add('PKG-GAP', 'INFO', 'LOGISTICS', 'cartons', '包装箱数及外箱尺寸未经核实，发货前须补测并确认拆装方式。');
  }
  if (finished && (master.naturalDisclosureRequired || master.muyeTier !== '净')) {
    add('TIER-DISCLOSURE', 'INFO', 'OPS', 'muyeTier', '下单前须告知消费者天然纹理、结疤及色差。', master.muyeTier);
  }
  return flags;
}
