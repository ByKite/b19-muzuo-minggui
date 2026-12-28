import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  CLIENT_CATALOG_TEMPLATE_JSON, CONTROLLED_GLOSSARY, MARKETS, RED_TEAM_META, SG_STAGE2_ZONE_ID,
  applyRedTeamAttack, applySingaporeServiceStage, cleanListing, createInitialCatalog,
  draftControlledCopyLocal, evaluateAllMarkets, evaluateMarketListing,
  getSingaporeServiceStage, hasSingaporeZoneAPaidInstall, parseImportedCatalogJson,
  restoreListingFromMaster, runBatchCatalogAudit, trialCustomerServiceReply,
  verifyDesignerSolidWoodLegs,
} from '../src/shared/engine';
import type { GlossaryEntry, MarketListing } from '../src/shared/types';

const { masters, services, listings, faqStats } = createInitialCatalog();
const master = masters[0], sg = services[1], page = listings[1];
const evaluate = (changes: Partial<MarketListing>) => evaluateMarketListing(master, sg, { ...page, ...changes });
const blocks = (changes: Partial<MarketListing>) => evaluate(changes).issues.filter(i => i.severity === 'BLOCK');

describe('四地上架审校', () => {
  it('默认仅载入大赛 B19 测试商品 MY-DT-140；新加坡首版送至楼下且不含安装；待核运费不等于免运费', () => {
    expect(masters.map(m => m.sku)).toEqual(['MY-DT-140']);
    expect(sg.deliveryPoint).toBe('DOWNSTAIRS');
    expect(sg.installation).toBe('NONE');
    expect(sg.coverageSummaryZh).toBe('送至楼下，不含安装');
    expect(getSingaporeServiceStage(sg)).toBe('STAGE_1_DOWNSTAIRS_ONLY');
    expect(hasSingaporeZoneAPaidInstall(sg)).toBe(false);
    expect(page.purchaseHint).toContain('Ground-floor drop-off only');
    expect(page.purchaseHint).toContain('Assembly not included');
    const audit = runBatchCatalogAudit(masters, services, listings);
    expect(audit).toMatchObject({ total: 4, publishable: 4, blocked: 0, zoneInquiries: 2 });
    for (const row of audit.rows) {
      expect(row.effectiveReviewState).toBe('APPROVED');
      if (row.market === 'TH' || row.market === 'MY') expect(row.freeShippingAllowed).toBe(false);
    }
  });

  it('新加坡第二版切换：仅示例邮区 A 可预约付费安装，其余三地 Δ0 且免费安装承诺仍被拦截', () => {
    const baseline = evaluateAllMarkets(master, services, listings);
    const sgStage2 = applySingaporeServiceStage(sg, 'STAGE_2_ZONE_A_PAID_INSTALL');
    expect(sgStage2.deliveryPoint).toBe('DOWNSTAIRS');
    expect(sgStage2.installation).toBe('PAID');
    expect(sgStage2.coverageSummaryZh).toBe('送至楼下，示例邮区 A 可预约付费安装');
    expect(hasSingaporeZoneAPaidInstall(sgStage2)).toBe(true);
    expect(getSingaporeServiceStage(sgStage2)).toBe('STAGE_2_ZONE_A_PAID_INSTALL');
    expect(sgStage2.zones.map(z => z.zoneId)).toContain(SG_STAGE2_ZONE_ID);

    const sgStage2Copy = draftControlledCopyLocal(master, sgStage2, 'SG', 'controlled');
    expect(sgStage2Copy.purchaseHint).toContain('Ground-floor drop-off only');
    expect(sgStage2Copy.purchaseHint).toContain('Sample Postal Zone A only');

    const sgStage2Listing = cleanListing(master, sgStage2, page.revision + 1, page.specImage.revision);
    const updatedServices = services.map(s => (s.market === 'SG' ? sgStage2 : s));
    const updatedListings = listings.map(l => (l.market === 'SG' ? sgStage2Listing : l));
    const after = evaluateAllMarkets(master, updatedServices, updatedListings);

    expect(after.SG.publishAllowed).toBe(true);
    expect(after.SG.requiresZoneInquiry).toBe(false);
    expect(after.SG.projectionDigest).not.toBe(baseline.SG.projectionDigest);
    for (const other of ['CN', 'TH', 'MY'] as const) {
      expect(after[other].projectionDigest).toBe(baseline[other].projectionDigest);
      expect(after[other]).toStrictEqual(baseline[other]);
    }

    // 第二版仍仅限示例邮区 A 付费安装，任何“包安装 / Free assembly”承诺仍被 INST-01 拦截
    for (const badClaim of ['Free assembly', 'Free installation', '包安装']) {
      const blocked = evaluateMarketListing(master, sgStage2, { ...sgStage2Listing, purchaseHint: badClaim });
      expect(blocked.publishAllowed).toBe(false);
      expect(blocked.issues.some(i => i.code === 'INSTALL_PROMISE_CONFLICT' && i.ruleTag === 'INST-01')).toBe(true);
    }

    // 模拟官方演示复合问法：「这是实木吗，能帮我装好吗？」
    const q = '这是实木吗，能帮我装好吗？';
    const cnReply = trialCustomerServiceReply(master, services[0], q);
    const sg1Reply = trialCustomerServiceReply(master, sg, q);
    const sg2Reply = trialCustomerServiceReply(master, sgStage2, q);
    const thReply = trialCustomerServiceReply(master, services[2], q);
    expect(cnReply.replyZh).toContain('非整桌实木');
    expect(cnReply.replyZh).toContain('含安装');
    expect(sg1Reply.replyZh).toContain('送至楼下，不含安装');
    expect(sg2Reply.replyZh).toContain('示例邮区 A 可预约付费安装');
    expect(thReply.replyZh).toContain('清迈山区及普吉离岛待核实');
  });

  it('导入客户产品资料 JSON 后自动生成四地商品页并纳入全店批量巡检', () => {
    const imported = parseImportedCatalogJson(CLIENT_CATALOG_TEMPLATE_JSON);
    expect(imported.masters).toHaveLength(1);
    expect(imported.masters[0].sku).toBe('MY-CUST-160');
    const mergedMasters = [...masters, ...imported.masters];
    const mergedServices = [...services, ...imported.services];
    const mergedListings = [...listings, ...imported.listings];
    const audit = runBatchCatalogAudit(mergedMasters, mergedServices, mergedListings);
    expect(audit).toMatchObject({ total: 8, publishable: 8, blocked: 0, zoneInquiries: 4 });
    expect(() => parseImportedCatalogJson('[]')).toThrow();
    expect(() => parseImportedCatalogJson('[{"sku":""}]')).toThrow();
  });

  it.each(RED_TEAM_META)('$market · $ruleTag 拦截并按主档恢复', ({ id, ruleTag, market }) => {
    const service = services.find(s => s.market === market)!;
    const original = listings.find(l => l.market === market)!;
    const attacked = applyRedTeamAttack(original, id, master);
    const gate = evaluateMarketListing(master, service, attacked);
    const expectedState = id === 'SG_SPEC_IMAGE_3_CARTONS' ? 'RE_REVIEW' : 'RETURNED';
    expect(gate).toMatchObject({ publishAllowed: false, effectiveReviewState: expectedState });
    expect(gate.issues.find(i => i.ruleTag === ruleTag)?.severity).toBe('BLOCK');
    if (id === 'SG_SPEC_IMAGE_3_CARTONS') {
      expect(gate.issues[0]).toMatchObject({ code: 'IMAGE_CARTON_CONFLICT', owner: 'OPS',
        imageRegion: { x: 0.653, y: 0.524, w: 0.307, h: 0.143 } });
    }
    const restored = restoreListingFromMaster(master, service, attacked);
    expect(restored.revision).toBeGreaterThan(attacked.revision);
    expect(evaluateMarketListing(master, service, restored).publishAllowed).toBe(true);
  });

  it.each(['实木餐桌', '原木餐桌', '100％ REAL OAK', 'ＳＯＬＩＤ ＯＡＫ', 'So\u200Blid\uFEFF Oak', 'ไม้โอ๊คแท้',
    'ไม้จริง', 'Kayu Oak Padu', 'Kayu Pepejal'])('规范化并高亮原文：%s', title => {
    const issue = blocks({ title: `🪵 ${title}` })[0];
    expect(issue).toMatchObject({ code: 'MAT_CONFLICT_SOLID_VS_VENEER', ruleTag: 'MAT-01', owner: 'DESIGNER' });
    expect(`🪵 ${title}`.slice(...issue.highlightSpan!)).toBe(issue.observedText);
    expect(issue.highlightSpan?.[0]).toBe(3);
  });

  it.each([
    'Not solid oak, made with oak veneer',
    'Not full solid oak tabletop',
    'Not 100% solid wood, oak veneer surface',
    '不是实木，是橡木贴面',
    '橡木贴面桌面（非整板实木）',
    '并非整块实木，表面为橡木贴面',
    '不是纯实木餐桌',
    'ไม่ใช่ไม้โอ๊คแท้',
    'Bukan Kayu Oak Padu',
    'Bukan sepenuhnya kayu oak padu',
  ])('否定句（含带修饰词否定）不误报：%s', title => expect(blocks({ title })).toHaveLength(0));

  it('反面否定不掩盖正向虚假实木宣称', () => {
    expect(blocks({ title: '非贴面，是实木餐桌' })[0]).toMatchObject({
      code: 'MAT_CONFLICT_SOLID_VS_VENEER',
      ruleTag: 'MAT-01',
      owner: 'DESIGNER',
    });
  });

  it.each([
    '胡桃木贴面餐桌',
    'Walnut Veneer Dining Table',
    'ไม้วีเนียร์วอลนัท 140',
    'Venir Kayu Walnut 140',
    '沙比利贴面餐桌',
    '绿柄桑桌面 140',
  ])('贴面或部位换木种拦截（MAT-03）：%s', title => {
    expect(blocks({ title })[0]).toMatchObject({
      code: 'MAT_SPECIES_MISMATCH',
      ruleTag: 'MAT-03',
      owner: 'DESIGNER',
    });
  });

  it('受控词表覆盖沐野 11 月产品册真实在产木种、混料及在线新增词条校验', () => {
    const ids = CONTROLLED_GLOSSARY.map(g => g.termId);
    expect(ids).toEqual(expect.arrayContaining([
      'SOLID_SAPELE', 'SOLID_IROKO', 'SOLID_MERBAU', 'SOLID_ALDER',
      'SOLID_CHERRY', 'CARBONIZED_BOXWOOD', 'RECLAIMED_WOOD', 'TOP_GRAIN_LEATHER_MIX',
    ]));

    // 导入沐野真实沙比利实木餐桌与接触面头层牛皮混料单品
    const imported = parseImportedCatalogJson(JSON.stringify([
      {
        sku: 'MY-AZ-SAPELE-180',
        designNameZh: '沐野「然」四季沙比利长桌 180',
        muyeTier: '然',
        lengthCm: 180, widthCm: 75, heightCm: 75,
        topConstruction: 'SOLID_WOOD', topSpecies: 'SAPELE',
        legsConstruction: 'SOLID_WOOD', legsSpecies: 'SAPELE',
        cartons: [{ id: 'A', labelZh: 'A 箱', lengthCm: 186, widthCm: 81, heightCm: 12 }],
      },
      {
        sku: 'MY-SF-LEATHER-210',
        designNameZh: '沐野「然」油蜡皮沙发 210',
        muyeTier: '然',
        lengthCm: 210, widthCm: 90, heightCm: 78,
        topConstruction: 'LEATHER_MIX', topSpecies: 'OTHER',
        legsConstruction: 'SOLID_WOOD', legsSpecies: 'ALDER',
        cartons: [{ id: 'A', labelZh: 'A 箱', lengthCm: 216, widthCm: 96, heightCm: 82 }],
      },
    ]));

    const sapeleMaster = imported.masters[0]!;
    const sapeleSgSrv = imported.services.find(s => s.sku === 'MY-AZ-SAPELE-180' && s.market === 'SG')!;
    const sapeleSgPage = imported.listings.find(l => l.sku === 'MY-AZ-SAPELE-180' && l.market === 'SG')!;
    expect(sapeleSgPage.title).toContain('Solid Sapele');
    expect(evaluateMarketListing(sapeleMaster, sapeleSgSrv, sapeleSgPage).publishAllowed).toBe(true);
    // 沙比利误写橡木 -> MAT-03 拦截
    const wrongSpecies = evaluateMarketListing(sapeleMaster, sapeleSgSrv, {
      ...sapeleSgPage,
      title: 'MUYE Oak Dining Table 180',
    });
    expect(wrongSpecies.publishAllowed).toBe(false);
    expect(wrongSpecies.issues.some(i => i.code === 'MAT_SPECIES_MISMATCH' && i.ruleTag === 'MAT-03')).toBe(true);

    // 接触面头层牛皮+仿皮混料，宣称 100% Full Leather / 全真皮 -> MAT-02 拦截
    const leatherMaster = imported.masters[1]!;
    const leatherCnSrv = imported.services.find(s => s.sku === 'MY-SF-LEATHER-210' && s.market === 'CN')!;
    const leatherCnPage = imported.listings.find(l => l.sku === 'MY-SF-LEATHER-210' && l.market === 'CN')!;
    expect(evaluateMarketListing(leatherMaster, leatherCnSrv, leatherCnPage).publishAllowed).toBe(true);
    const badLeather = evaluateMarketListing(leatherMaster, leatherCnSrv, {
      ...leatherCnPage,
      title: '沐野 100% Full Leather 全真皮沙发',
    });
    expect(badLeather.publishAllowed).toBe(false);
    expect(badLeather.issues.some(i => i.code === 'MAT_UNSUPPORTED_CLAIM' && i.ruleTag === 'MAT-02')).toBe(true);

    // 在线新增自定义受控词条生效（含禁用别名拦截）
    const customTerm: GlossaryEntry = {
      termId: 'CUSTOM_TEAK_VENEER',
      construction: 'WOOD_VENEER',
      species: 'OAK',
      zh: '橡木贴面（定制哑光）',
      en: 'Matte Oak Veneer',
      th: 'ไม้วีเนียร์โอ๊คด้าน',
      ms: 'Venir Kayu Oak Matte',
      forbiddenAliases: ['皇家老柚木', 'Royal Burmese Teak'],
      approvedBy: '在线新增',
    };
    const customBlocked = evaluateMarketListing(
      master,
      sg,
      { ...page, title: 'MUYE Royal Burmese Teak Table 140' },
      [customTerm, ...CONTROLLED_GLOSSARY],
    );
    expect(customBlocked.publishAllowed).toBe(false);
    expect(customBlocked.issues.some(i => i.code === 'MAT_UNSUPPORTED_CLAIM')).toBe(true);
  });

  it.each(['Solid wood legs with an oak veneer tabletop', '桌面橡木贴面，桌腿实木', '实木橡木桌腿', 'ขาโต๊ะไม้จริง',
    'ขาโต๊ะทำจากไม้จริง', 'Kaki meja kayu pepejal'])(
    '部位级证据：%s', title => {
      expect(blocks({ title })[0]).toMatchObject({ code: 'MAT_UNSUPPORTED_CLAIM', owner: 'DESIGNER', ruleTag: 'MAT-02' });
      const updated = verifyDesignerSolidWoodLegs(master, true);
      const approved = restoreListingFromMaster(updated, sg, page);
      expect(evaluateMarketListing(updated, sg, { ...approved, title }).publishAllowed).toBe(true);
      for (const claim of ['Solid oak dining table', 'Solid oak tabletop', '实木桌面']) {
        expect(evaluateMarketListing(updated, sg, { ...approved, title: claim }).issues[0].code).toBe('MAT_CONFLICT_SOLID_VS_VENEER');
      }
      expect(verifyDesignerSolidWoodLegs(updated, false).materials[1].construction).toBe('UNKNOWN');
    });

  it.each(['140 cm × 800 mm × 75 cm', '140 × 80 × 75 cm', '1400×800×750mm', '55.12 x 31.50 x 29.53 in'])(
    '单位换算：%s', specText => expect(blocks({ specText })).toHaveLength(0));
  it.each([
    ['1400 × 80 × 75 cm', 'DIM_UNIT_SCALE_10', 'UNIT-02'],
    ['1400 × 800 × 750 cm', 'DIM_UNIT_SCALE_10', 'UNIT-02'],
    ['55.12 × 31.50 × 29.53 cm', 'DIM_UNIT_INCH_AS_CM', 'UNIT-03'],
    ['146 × 86 × 12 cm', 'DIM_PACKAGING_AS_FINISHED', 'PKG-03'],
    ['146 × 80 × 75 cm', 'DIM_PACKAGING_AXIS_SUSPECTED', 'PKG-04'],
    ['140 × 80 × 75', 'DIM_UNIT_MISSING', 'UNIT-01'],
    ['139 × 80 × 75 cm', 'DIM_VALUE_DRIFT', 'DIM-01'],
    ['共 3 箱', 'CARTON_TEXT_MISMATCH', 'CARTON-01'],
    ['3 cartons', 'CARTON_TEXT_MISMATCH', 'CARTON-01'],
    ['3 กล่อง', 'CARTON_TEXT_MISMATCH', 'CARTON-01'],
    ['3 kotak', 'CARTON_TEXT_MISMATCH', 'CARTON-01'],
  ])('规格诊断：%s', (specText, code, ruleTag) => {
    expect(blocks({ specText })[0]).toMatchObject({ code, ruleTag, owner: ruleTag === 'CARTON-01' ? 'LOGISTICS' : 'OPS' });
  });

  it.each(['包邮', '免运费', 'Free Shipping', 'Free delivery', 'ส่งฟรี', 'Penghantaran percuma'])('未核实禁用：%s', title => {
    for (const service of [{ ...sg, verification: 'PENDING' as const }, { ...sg, afterSalesKnown: false },
      ...[{ verification: 'EXPIRED' as const }, { freightMinor: null }, { extraFeeKnown: false }]
        .map(change => ({ ...sg, zones: [{ ...sg.zones[0], ...change }] }))]) {
      const gate = evaluateMarketListing(master, service, { ...page, title });
      expect(gate).toMatchObject({ freeShippingAllowed: false, requiresZoneInquiry: true, publishAllowed: false });
      expect(gate.issues[0]).toMatchObject({ code: 'SHIPPING_PROMISE_UNVERIFIED', owner: 'LOGISTICS' });
    }
  });
  it.each(['包安装', '含安装', 'Free installation', 'Free assembly', 'ติดตั้งฟรี', 'Pemasangan percuma'])(
    '付费安装不作免费承诺：%s', purchaseHint => {
      expect(blocks({ purchaseHint })[0]).toMatchObject({ code: 'INSTALL_PROMISE_CONFLICT', owner: 'OPS' });
    });

  it.each(['title', 'specText', 'purchaseHint'] as const)('改字测试清空 %s 后不能重新核准', field => {
    const result = evaluate({ [field]: ' \u200B　' });
    expect(result.publishAllowed).toBe(false);
    expect(result.issues[0]).toMatchObject({ code: 'LISTING_FIELD_EMPTY', field, severity: 'BLOCK' });
  });

  it.each(['Solid white oak dining table', 'Solid oakwood tabletop'])('贴面误称实木：%s', title => {
    expect(blocks({ title })[0]?.code).toBe('MAT_CONFLICT_SOLID_VS_VENEER');
    expect(blocks({ title: 'Not ' + title })).toHaveLength(0);
  });

  it.each([
    ['Length 1400 cm, width 80 cm, height 75 cm', 'DIM_UNIT_SCALE_10'],
    ['成品长140厘米，宽800厘米，高75厘米', 'DIM_UNIT_SCALE_10'],
    ['成品长146 cm', 'DIM_PACKAGING_AXIS_SUSPECTED'],
    ['Height: 77 cm', 'DIM_VALUE_DRIFT'],
  ])('单轴尺寸与主档核对：%s', (specText, code) => {
    const issue = blocks({ specText })[0];
    expect(issue).toMatchObject({ code, field: 'specText' });
    expect(specText.slice(...issue.highlightSpan!)).toBe(issue.observedText);
  });

  it.each(['Length 1400 mm, width 80 cm, height 75 cm', '成品长140厘米，宽800毫米，高75厘米',
    '外箱长146厘米，宽86厘米，高12厘米', 'Carton length 146 cm, width 86 cm, height 12 cm',
    'Seat height 45 cm', '桌腿高70厘米'])('正确尺寸或非成品尺寸：%s',
    specText => expect(blocks({ specText })).toHaveLength(0));

  it('三轴成品规格前含轴名时仅标记一次', () => {
    expect(blocks({ specText: 'Length 1400 cm x 80 cm x 75 cm' }).map(i => i.code)).toEqual(['DIM_UNIT_SCALE_10']);
  });

  it.each(['Assembly is included', 'Installation is free', 'Delivery to your door',
    'Free delivery and installation', '送到家门口', '包含安装'])('新加坡禁止超出约定的送装：%s',
    purchaseHint => expect(blocks({ purchaseHint })[0]?.code).toBe('INSTALL_PROMISE_CONFLICT'));

  it.each(['Assembly is not included', 'No free assembly', 'No delivery to your door',
    '不包含安装', '不送到家门口，送至楼下'])('送装否定句：%s',
    purchaseHint => expect(blocks({ purchaseHint })).toHaveLength(0));

  it('待核地区不承诺免费送货到家', () => {
    const result = evaluateMarketListing(master, services[2], { ...listings[2], purchaseHint: 'Free home delivery' });
    expect(result.issues[0]?.code).toBe('SHIPPING_PROMISE_UNVERIFIED');
  });

  it('审批戳五项独立失效，冲突优先退回', () => {
    for (const [key, value] of Object.entries(page.approvalStamp!)) {
      const approvalStamp = { ...page.approvalStamp!, [key]: typeof value === 'number' ? value + 1 : `${value}-new` };
      expect(evaluate({ approvalStamp })).toMatchObject({ effectiveReviewState: 'RE_REVIEW', publishAllowed: false });
      expect(evaluate({ approvalStamp, title: 'Solid Oak' }).effectiveReviewState).toBe('RETURNED');
    }
    expect(evaluateMarketListing({ ...master, approval: 'DRAFT' }, sg, page).publishAllowed).toBe(false);
    expect(evaluate({ approvalStamp: null }).publishAllowed).toBe(false);
  });

  it('INV-02：修改任一市场的服务或页面，其余三地的摘要和整个投影 Δ0', () => {
    const baseline = evaluateAllMarkets(master, services, listings);
    fc.assert(fc.property(fc.constantFrom(...MARKETS), fc.string(), fc.boolean(), (market, text, serviceOnly) => {
      const after = evaluateAllMarkets(master,
        services.map(s => serviceOnly && s.market === market ? { ...s, coverageSummaryZh: text, revision: s.revision + 1 } : s),
        listings.map(l => !serviceOnly && l.market === market ? { ...l, title: text, revision: l.revision + 1 } : l));
      expect(after[market].projectionDigest).not.toBe(baseline[market].projectionDigest);
      for (const other of MARKETS) if (other !== market) {
        expect(after[other].projectionDigest).toBe(baseline[other].projectionDigest);
        expect(after[other]).toStrictEqual(baseline[other]);
      }
    }), { numRuns: 120 });
  });

  it('客服分流与批量治理', () => {
    const a = trialCustomerServiceReply(master, sg, '桌腿是实木吗？', faqStats);
    expect(a.ticket).toMatchObject({ toRole: 'DESIGNER', status: 'OPEN', fromRole: 'CS' });
    const b = trialCustomerServiceReply(master, services[2], '清迈运费多少？', a.faqStats);
    expect(b.ticket?.toRole).toBe('LOGISTICS');
    const c = trialCustomerServiceReply(master, sg, '能进电梯吗？', b.faqStats);
    expect(c.faqStats.unresolvedLog).toHaveLength(3);
    expect(trialCustomerServiceReply(master, sg, '桌面什么材质？').ticket).toBeNull();
    const audit = runBatchCatalogAudit(masters, services, listings.map(l => l === page ? { ...l, title: 'solid oak' } : l));
    expect(audit).toMatchObject({ total: 4, blocked: 1, publishable: 3 });
  });
});
