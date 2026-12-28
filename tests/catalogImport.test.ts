import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { app } from '../server';
import {
  applyMasterVariant, applyRedTeamAttack, auditCatalogMaster, cleanListing, CLIENT_CATALOG_TEMPLATE_JSON, CONTROLLED_GLOSSARY,
  createInitialCatalog, createMeasurementsFromTemplate, draftControlledCopyLocal, evaluateAllMarkets, evaluateFullRoute,
  evaluateMarketListing, formatLocalizedVariantLabel, importClientCatalog, localizePriceDisplay, parseImportedCatalogJson,
  restoreListingFromMaster, runBatchCatalogAudit,
} from '../src/shared/engine';
import type { CatalogImportResult, FurnitureMaster, PartId } from '../src/shared/types';

const read = (file: string) => readFileSync(new URL(`../public/data/${file}`, import.meta.url), 'utf8');
const json = read('muye-catalog-2026-11.json');
const csv = read('muye-section-a-2026-11.csv');
const full = importClientCatalog(json);
const section = importClientCatalog(csv);
const template = JSON.parse(CLIENT_CATALOG_TEMPLATE_JSON)[0];
const lookup = (sku: string, catalog = full) => catalog.masters.find(m => m.sku === sku)!;
const serviceFor = (master: FurnitureMaster) => full.services.find(s => s.sku === master.sku && s.market === 'SG')!;
const blockers = (catalog: CatalogImportResult) => catalog.summary.criticalFindings
  .filter(i => i.flag.severity === 'BLOCK').map(i => [i.sku, i.flag.code, i.flag.field]);

describe('沐野 2026 年 11 月产品册与板块 CSV', () => {
  it.each([['MUYE_FULL_CATALOG_JSON', full], ['MUYE_SECTION_CSV', section]] as const)(
    '%s：217 款逐项核对，跳过无数值尺寸款，保留原册问题和页码', (sourceFormat, catalog) => {
      expect(catalog.summary).toMatchObject({
        sourceFormat, importedCount: 216, skippedCount: 1, ambiguousSpeciesCount: 41,
        missingPackagingCount: 216, naturalDisclosureCount: 211,
        seriesCounts: { AZ: 34, AY: 35, AD: 17, AJ: 16, AS: 18, AC: 10, AG: 72, APP: 14 },
      });
      expect(catalog.summary.skippedReasons[0]).toMatch(/A-APP-014.*木框石板画.*小、中、大/);
      expect(catalog.masters).toHaveLength(216);
      expect(catalog.services).toHaveLength(864);
      expect(catalog.listings).toHaveLength(864);
      expect(catalog.masters.filter(m => m.isFeatured)).toHaveLength(61);
      expect(catalog.masters.filter(m => m.catalogAuditFlags?.some(f => f.code === 'MAT-02'))).toHaveLength(40);
      expect(catalog.summary.criticalFindings.filter(i => i.flag.code === 'MAT-02')).toHaveLength(41);
      expect(catalog.summary.criticalFindings.find(i => i.sku === 'A-AZ-004')).toMatchObject({
        nameZh: '棕悦条桌', seriesCode: 'AZ', slideNumber: 6,
        flag: { code: 'MAT-03', severity: 'BLOCK', rawSnippet: 'Walnut Joy Console Table' },
      });
      expect(blockers(catalog)).toEqual(expect.arrayContaining([
        ['A-AS-014', 'UNIT-02', 'rawDimensionsText'], ['A-AS-015', 'COPY-01', 'rawMaterialText'],
        ['A-AC-008', 'DIM-01', 'rawDimensionsText'], ['A-AC-008', 'COPY-01', 'designNameEn'],
      ]));
      expect(lookup('A-AS-014', catalog)).toMatchObject({ rawDimensionsText: '900 / 200W × 103D × 83H', approval: 'RETURNED' });
      expect(lookup('A-AC-008', catalog)).toMatchObject({ finished: { heightMm: 270 }, designNameEn: 'Tatami Bed' });
      expect(lookup('A-AC-009', catalog).approval).toBe('APPROVED');
      expect(catalog.masters.every(m => m.packagingStatus === 'ESTIMATED_FROM_BARE' && !m.detachableLegs &&
        m.cartons.length === 1 && m.cartons[0].outerDimensions?.heightMm === m.finished.heightMm + 60 &&
        m.cartons[0].labelZh === 'A 箱 · 整件估测外箱（原册未披露，待物流补测）')).toBe(true);
    });

  it('CSV 含价格千位分隔、升降高度区间、同尺寸两档价格，归一化结果与原生 JSON 一致', () => {
    expect(section.masters).toEqual(full.masters);
    expect(lookup('A-AZ-034').finished.heightMm).toBe(720);
    expect(lookup('A-AY-016').variants?.map(v => v.priceCny)).toEqual([880, 1180]);
    expect(lookup('A-AJ-014')).toMatchObject({ shape: 'CYLINDRICAL', diameterMm: 300 });
  });

  it('去除质量批注和原始审计汇总仍能检出同一批硬错误与 41 个缺木种商品', () => {
    const rows = JSON.parse(json).section_a_finished_furniture;
    for (const row of rows) delete row.quality_flags;
    const fresh = importClientCatalog(JSON.stringify({ section_a_finished_furniture: rows }));
    expect(blockers(fresh)).toEqual(blockers(full));
    expect(fresh.summary.ambiguousSpeciesCount).toBe(41);
    expect(fresh.summary.criticalFindings.filter(i => i.flag.code === 'MAT-MIX')).toHaveLength(1);
    const corrected = { ...lookup('A-AZ-004'), designNameEn: 'Alder Console Table', catalogAuditFlags: [] };
    expect(auditCatalogMaster(corrected).some(f => f.code === 'MAT-03')).toBe(false);
  });

  it('英文站保留原册错译并高亮 Walnut，重新起草可消除冲突，其他站不受影响', () => {
    const master = lookup('A-AZ-004');
    const sg = serviceFor(master);
    const gates = evaluateAllMarkets(master, full.services, full.listings);
    expect(gates.SG.publishAllowed).toBe(false);
    expect(gates.SG.issues[0]).toMatchObject({ ruleTag: 'MAT-03', field: 'title', observedText: 'Walnut' });
    for (const market of ['CN', 'TH', 'MY'] as const) expect(gates[market].publishAllowed).toBe(true);
    const copy = draftControlledCopyLocal(master, sg, 'SG', 'controlled');
    expect(evaluateMarketListing(master, sg, { ...cleanListing(master, sg), ...copy }).publishAllowed).toBe(true);
    const audit = runBatchCatalogAudit(full.masters, full.services, full.listings);
    expect(audit).toMatchObject({ total: 864, blocked: 1, pending: 24, publishable: 839 });
  });

  it('四地按系列起草，椅子有座高和原始色号，一箱用单数且标明待核', () => {
    const chair = lookup('A-AY-001');
    expect(chair).toMatchObject({ category: 'CHAIR', seatHeightMm: 420, sourceSlide: 12, sourcePrintedPage: 'P016',
      colorsZh: ['旧柚', '茶棕'], naturalDisclosureRequired: true, isFeatured: true, seriesNameZh: '椅系列' });
    const words = { CN: '椅', SG: 'Chair', TH: 'เก้าอี้', MY: 'Kerusi' };
    for (const page of full.listings.filter(l => l.sku === chair.sku)) {
      expect(page.title).toContain(words[page.market]);
      expect(page.title + page.sceneStory).not.toMatch(/餐桌|Dining Table|โต๊ะอาหาร|Meja Makan/);
      expect(page.specImage.observedRawText).toBe('1 Carton / 共 1 箱');
      if (page.market === 'SG') expect(page.specText).toMatch(/1 Carton\b.*unverified/);
    }
    const expected = { AZ: 'TABLE', AY: 'CHAIR', AD: 'STOOL', AJ: 'SIDE_TABLE', AS: 'SOFA', AC: 'BED', AG: 'CABINET', APP: 'ACCESSORY' };
    for (const m of full.masters) expect(m.category).toBe(expected[m.seriesCode as keyof typeof expected]);
    expect(full.listings.some(l => /1 Cartons/.test(l.specText + l.specImage.observedRawText))).toBe(false);
  });

  it('识别布、藤、石板和玻璃辅材，保留混合皮革披露与实木待核木种', () => {
    for (const [sku, kind] of Object.entries({
      'A-AY-023': 'RATTAN', 'A-AY-028': 'FABRIC', 'A-AS-010': 'FABRIC', 'A-AG-044': 'GLASS',
      'A-APP-013': 'STONE', 'A-AS-018': 'LEATHER_MIX',
    })) expect(lookup(sku).materials.some(m => m.construction === kind)).toBe(true);
    expect(lookup('A-AS-018').catalogAuditFlags).toContainEqual(expect.objectContaining({ code: 'MAT-MIX', severity: 'WARN' }));
    expect(full.listings.find(l => l.sku === 'A-AS-018' && l.market === 'CN')?.title).not.toContain('「净」');
    expect(full.listings.find(l => l.sku === 'A-APP-013' && l.market === 'CN')?.purchaseHint).toContain('不含安装');
    expect(lookup('A-AC-008').materials[0]).toMatchObject({ construction: 'SOLID_WOOD', species: 'UNKNOWN' });
    expect(CONTROLLED_GLOSSARY.find(t => t.construction === 'SOLID_WOOD' && t.species === 'UNKNOWN')?.zh).toContain('待主创补录');
  });

  it('圆桌直径双轴等价，直径漂移、十倍单位与缺单位仍被拦截', () => {
    const round = lookup('A-AZ-020');
    expect(round).toMatchObject({ shape: 'ROUND', diameterMm: 800, finished: { lengthMm: 800, widthMm: 800, heightMm: 750 } });
    const sg = serviceFor(round);
    const check = (specText: string) => evaluateMarketListing(round, sg, { ...cleanListing(round, sg), specText });
    for (const text of ['Φ80 × 75 cm', '80 × 80 × 75 cm', 'Ø800 × 750 mm']) expect(check(text).publishAllowed).toBe(true);
    expect(check('Φ88 × 75 cm').issues[0].ruleTag).toBe('DIM-01');
    expect(check('Φ800 × 75 cm').issues[0].ruleTag).toBe('UNIT-02');
    expect(check('Φ80 × 75').issues[0].ruleTag).toBe('UNIT-01');
  });

  it('切换木种、尺寸与圆径，更新估测外箱、版本、用料，原件不变', () => {
    const table = lookup('A-AZ-004');
    const variant = table.variants!.find(v => v.species === 'SAPELE' && v.dimensions.lengthMm === 2200)!;
    expect(variant).toMatchObject({ priceCny: 3330, materialLabelZh: '沙比利', dimensions: { widthMm: 850 } });
    const next = applyMasterVariant(table, variant.id);
    expect(next).toMatchObject({ revision: 2, activeVariantId: variant.id, finished: variant.dimensions });
    expect(next.materials[0].species).toBe('SAPELE');
    expect(next.cartons[0].outerDimensions).toEqual({ lengthMm: 2260, widthMm: 910, heightMm: 810 });
    expect(table.materials[0].species).toBe('ALDER');
    expect(table.finished.lengthMm).toBe(1800);
    const round = lookup('A-AZ-022');
    const big = applyMasterVariant(round, round.variants![1].id);
    expect(big).toMatchObject({ diameterMm: 1350, finished: { lengthMm: 1350, widthMm: 1350 } });
    expect(evaluateMarketListing(big, serviceFor(round), cleanListing(big, serviceFor(round))).publishAllowed).toBe(true);
    expect(() => applyMasterVariant(round, 'unknown')).toThrow();
  });

  it('路线使用含 6 cm 余量的整件估测尺寸，明确提示物流复测', () => {
    const m = lookup('A-AY-001');
    const path = createMeasurementsFromTemplate('sg-hdb');
    const report = evaluateFullRoute(m, path, 'WHOLE_TABLE');
    expect(report.basisNoticeZh).toMatch(/未披露.*\+6 cm.*物流复测/);
    expect(report.stages.ELEVATOR.elevatorDetail?.dimsCm).toEqual([81, 63, 58]);
    expect(evaluateFullRoute({ ...m, packagingStatus: 'MISSING' }, path, 'WHOLE_TABLE').basisNoticeZh).toContain('裸尺');
  });
});

describe('客户主档兼容与边界校验', () => {
  it.each([['b19_import_az_tables_34.json', 34], ['b19_import_section_a_216.json', 216]] as const)(
    '%s：保留客户货号，识别原册估测外箱，只有棕悦条桌英文站发生木种冲突', (file, count) => {
      const catalog = parseImportedCatalogJson(read(file));
      expect(catalog.summary).toMatchObject({ sourceFormat: 'B19_STANDARD_JSON', importedCount: count, missingPackagingCount: count });
      expect(lookup('MUYE-A-AZ-020', catalog)).toMatchObject({ category: 'TABLE', shape: 'ROUND', diameterMm: 800 });
      if (count === 216) expect(lookup('MUYE-A-AY-001', catalog).category).toBe('CHAIR');
      const audit = runBatchCatalogAudit(catalog.masters, catalog.services, catalog.listings);
      expect(audit.rows.filter(r => r.issues.some(i => i.severity === 'BLOCK')).map(r => r.sku)).toEqual(['MUYE-A-AZ-004']);
    });

  it('模板、单条平铺和完整主档输入保留已核实外箱，切换规格不改实测数据', () => {
    const batch = importClientCatalog(CLIENT_CATALOG_TEMPLATE_JSON);
    const single = importClientCatalog(JSON.stringify(template));
    expect(single.summary.sourceFormat).toBe('SINGLE_MASTER_JSON');
    expect(single.masters).toEqual(batch.masters);
    const [m] = single.masters;
    expect(m).toMatchObject({ sku: 'MY-CUST-160', packagingStatus: 'VERIFIED' });
    expect(single.listings[1].specImage.observedRawText).toBe('2 Cartons / 共 2 箱');
    expect(applyMasterVariant(m, m.variants![1].id).cartons).toEqual(m.cartons);
    expect(importClientCatalog(JSON.stringify(m)).masters[0]).toEqual(m);
    expect(runBatchCatalogAudit(single.masters, single.services, single.listings).publishable).toBe(4);
  });

  it('平铺主档按名称识别品类、中文木种，明确缺失的包装不虚构箱数', () => {
    const row = { sku: 'C-001', designNameZh: '定制柜', rawMaterialText: '北美樱桃木｜然｜旧木',
      lengthCm: 165, widthCm: 40, heightCm: 180, packagingStatus: 'MISSING' };
    const catalog = importClientCatalog(JSON.stringify(row));
    expect(catalog.masters[0]).toMatchObject({ category: 'CUSTOM_CABINET', cartons: [], packagingStatus: 'MISSING',
      muyeTier: '然', naturalDisclosureRequired: true });
    expect(catalog.masters[0].materials[0]).toMatchObject({ partId: 'CARCASS', species: 'CHERRY' });
    expect(catalog.listings[1].specText).not.toContain('0 Cartons');
    const door = importClientCatalog(JSON.stringify({ ...row, designNameZh: '定制门', rawMaterialText: '旧木｜野｜旧咖',
      packagingStatus: undefined, cartons: [{ labelZh: '原册未披露，待补录' }] }));
    expect(door.masters[0]).toMatchObject({ category: 'CUSTOM_DOOR', packagingStatus: 'ESTIMATED_FROM_BARE' });
    expect(door.masters[0].materials[0]).toMatchObject({ partId: 'DOOR_PANEL', species: 'RECLAIMED_WOOD' });
  });

  it('单条规格切换座高并重新核对木种，保留框架以外的部件', () => {
    const chair = lookup('A-AY-001');
    const variant = { id: 'tall', labelZh: '高座', dimensions: { ...chair.finished, heightMm: 810 }, seatHeightMm: 480 };
    const next = applyMasterVariant({ ...chair, variants: [variant] }, variant.id);
    expect(next).toMatchObject({ seatHeightMm: 480, finished: { heightMm: 810 }, materials: chair.materials });
    expect(next.cartons[0].outerDimensions?.heightMm).toBe(870);
    const [table] = importClientCatalog(CLIENT_CATALOG_TEMPLATE_JSON).masters;
    const changed = applyMasterVariant(table, 'walnut-160');
    expect(changed.materials[0]).toMatchObject({ construction: 'WOOD_VENEER', species: 'WALNUT' });
    expect(changed.materials[1]).toEqual(table.materials[1]);
  });

  it('原有沙比利、绿柄桑和混合皮革示例的四地基线均可发布', () => {
    const rows = [
      { sku: 'MY-AZ-SAPELE-180', designNameZh: '四季沙比利长桌', topSpecies: 'SAPELE', legsSpecies: 'SAPELE' },
      { sku: 'MY-IROKO-240', designNameZh: '寂影绿柄桑大长桌', topSpecies: 'IROKO', legsSpecies: 'IROKO' },
      { sku: 'MY-SF-LEATHER-210', designNameZh: '油蜡皮沙发', topConstruction: 'LEATHER_MIX', topSpecies: 'OTHER', legsSpecies: 'ALDER' },
    ].map(row => ({ lengthCm: 180, widthCm: 75, heightCm: 75, muyeTier: '然',
      topConstruction: 'SOLID_WOOD', legsConstruction: 'SOLID_WOOD', cartons: [template.cartons[0]], ...row }));
    const data = importClientCatalog(JSON.stringify(rows));
    expect(runBatchCatalogAudit(data.masters, data.services, data.listings)).toMatchObject({ total: 12, publishable: 12 });
  });

  it('无来源标记的 CSV 支持 BOM、CRLF、双引号、嵌入换行和价格中的逗号', () => {
    const header = 'catalog_id,name_zh,name_en,widths_cm,depths_cm,heights_cm,material_raw,price_raw';
    const line = 'A-AZ-888,测试桌,"Walnut ""Joy"",\r\nTable",180,80,75,沙比利｜然｜旧木,"¥2,800"';
    const catalog = importClientCatalog(`\uFEFF${header}\r\n${line}\r\n`, 'test.csv');
    expect(catalog.masters[0]).toMatchObject({ designNameEn: 'Walnut "Joy",\r\nTable', rawPriceText: '¥2,800' });
    expect(blockers(catalog)).toEqual([['A-AZ-888', 'MAT-03', 'designNameEn']]);
    expect(() => importClientCatalog(`${header}\n"unfinished`)).toThrow(/引号/);
    expect(() => importClientCatalog(`${header}\nabc,123`)).toThrow(/列数/);
  });

  it('拒绝重复货号、非有限尺寸、损坏的实测外箱和非法规格', () => {
    expect(() => importClientCatalog(JSON.stringify([template, template]))).toThrow(/重复/);
    for (const override of [{ lengthCm: 'Infinity' }, { cartons: [{ lengthCm: -1 }] }, { topSpecies: 'INVALID' },
      { activeVariantId: 'missing' }, { variants: [{ ...template.variants[0], dimensions: {} }] }]) {
      expect(() => importClientCatalog(JSON.stringify({ ...template, ...override }))).toThrow();
    }
  });

  it('新增部位参与整件审校，单独声明框架用料时不误判为整件', () => {
    const m = lookup('A-AY-001');
    const sg = serviceFor(m);
    const main = m.materials[0];
    const mixed = { ...m, materials: [main, { ...main, partId: 'BACK_PANEL' as const, construction: 'WOOD_VENEER' as const }] };
    const check = (master: FurnitureMaster, title: string) =>
      evaluateMarketListing(master, sg, { ...cleanListing(master, sg), title });
    expect(check(mixed, 'Solid Sapele Chair').issues[0].ruleTag).toBe('MAT-01');
    expect(check(mixed, 'Solid Sapele Frame').publishAllowed).toBe(true);
    for (const partId of ['MAIN', 'FRAME', 'UPHOLSTERY', 'CARCASS', 'DOOR_PANEL', 'BACK_PANEL'] as PartId[]) {
      const one = { ...m, materials: [{ ...main, partId }] };
      expect(check(one, 'Solid Sapele Chair').publishAllowed).toBe(true);
      expect(check(one, 'Walnut Chair').issues[0].ruleTag).toBe('MAT-03');
    }
  });

  it('服务端保留扩展主档与圆径，拒绝非法枚举和负座高', async () => {
    const m = lookup('A-AZ-020'), service = serviceFor(m);
    const master = { ...m, materials: [...m.materials, ...['A-AY-028', 'A-AG-044', 'A-APP-013', 'A-AY-024']
      .flatMap(sku => lookup(sku).materials)],
      cartons: [{ ...m.cartons[0], partIds: ['TOP', 'MAIN', 'FRAME', 'UPHOLSTERY', 'CARCASS', 'DOOR_PANEL', 'BACK_PANEL'] }] };
    const listing = cleanListing(m, service);
    const post = (data: unknown) => app.request('/api/ai/inspect-spec', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ master: data, service, listing, variant: 'custom', observedRawText: 'Φ80 × 75 cm · 1 Carton' }),
    });
    const response = await post(master);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ specImage: { observedCartonCount: 1, observedDimensionText: 'Φ80 × 75 cm' } });
    expect((await post({ ...master, category: 'OTHER' })).status).toBe(400);
    expect((await post({ ...master, seatHeightMm: -10 })).status).toBe(400);
  });

  it('拦截中文数字箱数、英文含装/上楼承诺、座高漂移与缺树种擅冠胡桃木，棕悦点恢复立即消除 MAT-03，且不误伤六箱边柜', () => {
    const initial = createInitialCatalog();
    const m0 = initial.masters[0], cn0 = initial.services[0], sg0 = initial.services[1];
    expect(cleanListing(m0, cn0).purchaseHint).toContain('需预约');
    expect(evaluateMarketListing(m0, sg0, { ...cleanListing(m0, sg0), specText: '140 × 80 × 75 cm · 三箱' }).issues.map(i => i.ruleTag)).toContain('CARTON-01');
    expect(evaluateMarketListing(m0, sg0, { ...cleanListing(m0, sg0), purchaseHint: 'Assembly included.' }).issues.map(i => i.ruleTag)).toContain('INST-01');
    expect(evaluateMarketListing(m0, sg0, { ...cleanListing(m0, sg0), purchaseHint: 'We deliver upstairs.' }).issues.map(i => i.ruleTag)).toContain('INST-01');
    const az04 = lookup('A-AZ-004'), sg04 = serviceFor(az04);
    const bad04 = full.listings.find(l => l.sku === 'A-AZ-004' && l.market === 'SG')!;
    expect(evaluateMarketListing(az04, sg04, bad04).publishAllowed).toBe(false);
    const restored04 = restoreListingFromMaster(az04, sg04, bad04);
    expect(evaluateMarketListing(az04, sg04, restored04).publishAllowed).toBe(true);
    const ay01 = lookup('A-AY-001'), sgAy01 = serviceFor(ay01);
    expect(evaluateMarketListing(ay01, sgAy01, { ...cleanListing(ay01, sgAy01), specText: 'Assembled 52 × 57 × 75 cm · seat height 99 cm' }).issues.map(i => i.ruleTag)).toContain('DIM-01');
    const az12 = lookup('A-AZ-012'), sg12 = serviceFor(az12);
    expect(evaluateMarketListing(az12, sg12, { ...cleanListing(az12, sg12), title: 'Walnut Dressing Table' }).issues.map(i => i.ruleTag)).toContain('MAT-02');
    const batch = runBatchCatalogAudit(full.masters, full.services, full.listings);
    const sixBox = full.masters.filter(m => /六箱|七箱/.test(m.designNameZh));
    expect(sixBox.length).toBeGreaterThan(0);
    for (const item of sixBox) {
      expect(batch.rows.filter(r => r.sku === item.sku && r.issues.some(i => i.severity === 'BLOCK'))).toHaveLength(0);
    }
  });

  it('高大于长的边桌与座椅在门洞与直角楼道测算中与长宽互换保持旋转不变', () => {
    const sg = createMeasurementsFromTemplate('sg-hdb');
    for (const sku of ['A-AZ-031', 'A-AY-001', 'A-AZ-020']) {
      const m = lookup(sku);
      const swapped = { ...m, finished: { ...m.finished, lengthMm: m.finished.widthMm, widthMm: m.finished.lengthMm } };
      const r1 = evaluateFullRoute(m, sg, 'WHOLE_TABLE');
      const r2 = evaluateFullRoute(swapped, sg, 'WHOLE_TABLE');
      expect(r1.stages.DOORWAY.marginCm).toBeCloseTo(r2.stages.DOORWAY.marginCm!, 6);
      expect(r1.stages.L_CORRIDOR.marginCm).toBeCloseTo(r2.stages.L_CORRIDOR.marginCm!, 6);
    }
  });

  it('导入 216 款全册与扁平 JSON 均透传真实实拍图路径，且不改动默认官方款图片', () => {
    const initial = createInitialCatalog();
    expect(initial.masters[0].heroImage).toBe('/assets/table-140.webp');
    for (const sku of ['A-AZ-001', 'A-AZ-004', 'A-AZ-020', 'A-AZ-031', 'A-AY-001', 'A-APP-012']) {
      expect(lookup(sku, full).heroImage).toBe(`/assets/muye/${sku}.webp`);
      expect(lookup(sku, section).heroImage).toBe(`/assets/muye/${sku}.webp`);
    }
    const flat = importClientCatalog(read('b19_import_section_a_216.json'));
    expect(flat.masters).toHaveLength(216);
    expect(lookup('MUYE-A-AZ-004', flat).heroImage).toBe('/assets/muye/A-AZ-004.webp');
    expect(lookup('MUYE-A-AY-001', flat).heroImage).toBe('/assets/muye/A-AY-001.webp');
  });

  it('海外三地（SG/TH/MY）导入款待定价与全部 216 款规格选项均完成本地化，零中文残留', () => {
    const cjk = /[\u4e00-\u9fff]/;
    for (const catalog of [full, importClientCatalog(read('b19_import_section_a_216.json'))]) {
      for (const svc of catalog.services) {
        if (svc.market === 'CN') continue;
        expect(svc.priceDisplay).not.toMatch(cjk);
      }
    }
    expect(full.services.find(s => s.sku === 'A-AZ-004' && s.market === 'SG')?.priceDisplay).toBe('S$ TBD');
    expect(full.services.find(s => s.sku === 'A-AZ-004' && s.market === 'TH')?.priceDisplay).toBe('฿ รอยืนยันราคา');
    expect(full.services.find(s => s.sku === 'A-AZ-004' && s.market === 'MY')?.priceDisplay).toBe('RM Belum ditetapkan');
    expect(localizePriceDisplay('S$待核定价', 'SG')).toBe('S$ TBD');

    const az04 = lookup('A-AZ-004');
    const sgLabels = az04.variants!.map(v => formatLocalizedVariantLabel(v, 'SG', CONTROLLED_GLOSSARY));
    expect(sgLabels[0]).toBe('Solid Alder · 180 × 80 × 75 cm · CN ref. ¥2,630 (pairing TBD)');
    expect(sgLabels[5]).toBe('Solid Sapele · 220 × 85 × 75 cm · CN ref. ¥3,330 (pairing TBD)');

    for (const master of full.masters) {
      for (const variant of master.variants ?? []) {
        for (const mkt of ['SG', 'TH', 'MY'] as const) {
          const label = formatLocalizedVariantLabel(variant, mkt, CONTROLLED_GLOSSARY);
          expect(label, `${master.sku} ${variant.id} ${mkt}`).not.toMatch(cjk);
          expect(label.length).toBeGreaterThan(5);
        }
      }
    }
  });
});

describe('切换到客户货号后的审校演示', () => {
  it.each(['A-AY-001', 'A-AZ-020'])('%s 的十倍和外箱案例取当前款尺寸', (sku) => {
    const master = lookup(sku);
    const service = serviceFor(master);
    const listing = cleanListing(master, service);
    for (const [id, code] of [
      ['TH_MM_AS_CM_10X', 'DIM_UNIT_SCALE_10'],
      ['MY_PACKAGING_AS_FINISHED', 'DIM_PACKAGING_AS_FINISHED'],
    ] as const) {
      const changed = applyRedTeamAttack(listing, id, master);
      expect(evaluateMarketListing(master, service, changed).issues.map(i => i.code)).toContain(code);
    }
  });

  it.each([1, 2, 3])('主档 %i 箱时，误标、复核和恢复按当前款处理', (count) => {
    const boxes = Array.from({ length: count }, (_, i) => ({ ...template.cartons[0], id: String(i) }));
    const { masters: [master], services: [, sg] } = importClientCatalog(JSON.stringify({ ...template, cartons: boxes }));
    const listing = cleanListing(master, sg);
    const changed = applyRedTeamAttack(listing, 'SG_SPEC_IMAGE_3_CARTONS', master);
    expect(changed.specImage.observedCartonCount).toBe(count + 1);
    expect(evaluateMarketListing(master, sg, changed).effectiveReviewState).toBe('RE_REVIEW');
    const restored = restoreListingFromMaster(master, sg, changed);
    expect(restored.specImage.observedCartonCount).toBe(count);
    expect(evaluateMarketListing(master, sg, restored).publishAllowed).toBe(true);
  });
});
