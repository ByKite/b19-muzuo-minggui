import { createCipheriv, createHash, randomBytes } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MUYE_SECTION_A_CATALOG } from '../src/shared/data/muyeKnowledge';
import {
  buildImportPayloadForCatalogItem,
  createInitialCatalog,
  createMeasurementsFromTemplate,
  gateConciergeReplyText,
  importClientCatalog,
  runConciergeLocal,
} from '../src/shared/engine';
import { answerConciergeWithOpenDev, getDefaultConciergeContext, inferMarketFromQuestion } from '../server/conciergeService';
import {
  buildFeishuConciergeCard,
  decryptFeishuEventPayload,
  handleFeishuEventWebhook,
  isValidFeishuWebhookUrl,
  pushCardToFeishuWebhook,
  resetFeishuRuntimeStateForTest,
  signFeishuWebhook,
  stripFeishuMentions,
} from '../server/feishu';
import { app } from '../server/index';

function encryptForFeishuTest(payload: Record<string, unknown>, encryptKey: string): string {
  const key = createHash('sha256').update(encryptKey, 'utf8').digest();
  const iv = randomBytes(16);
  const cipher = createCipheriv('aes-256-cbc', key, iv);
  const encrypted = Buffer.concat([
    cipher.update(Buffer.from(JSON.stringify(payload), 'utf8')),
    cipher.final(),
  ]);
  return Buffer.concat([iv, encrypted]).toString('base64');
}

afterEach(() => {
  delete process.env.FEISHU_APP_ID;
  delete process.env.FEISHU_APP_SECRET;
  delete process.env.FEISHU_VERIFICATION_TOKEN;
  delete process.env.FEISHU_ENCRYPT_KEY;
  delete process.env.FEISHU_BOT_WEBHOOK_URL;
  delete process.env.FEISHU_BOT_WEBHOOK_SECRET;
  delete process.env.OPENDEV_API_KEY;
  resetFeishuRuntimeStateForTest();
});

describe('Controlled MUYE Concierge Engine', () => {
  it('uses explicit carry instructions before the selected mode', () => {
    const ctx = { ...getDefaultConciergeContext('SG'), carryMode: 'WHOLE_TABLE' as const };
    const split = runConciergeLocal('这款拆腿分箱能过楼道吗？', ctx);
    expect(split.products[0]?.fitMarginCm).toBeCloseTo(34.9, 1);
    const narrow = runConciergeLocal('拆腿分箱能过 55 厘米的直角楼道吗？', ctx);
    expect(narrow.products[0]).toMatchObject({ fitMode: 'SPLIT_CARTONS', fitWidths: { corridorWidthCm: 55 } });
    expect(narrow.answerText).toContain('55 cm');
    expect(narrow.answerText).toContain('-5.1 cm');
    expect(narrow.answerText).not.toContain('沐野真实产品匹配');
    const whole = runConciergeLocal('这款不拆腿能过楼道吗？', { ...ctx, carryMode: 'SPLIT_CARTONS' });
    expect(whole.products[0]?.fitMarginCm).toBeCloseTo(-7.53, 2);
  });

  it('reports the same conservative photo margin as the showroom', () => {
    const m = createMeasurementsFromTemplate('sg-hdb');
    const width = { source: 'photo' as const, valueCm: 95, uncertaintyCm: 2 };
    const measurements = { ...m, lCorridor: { ...m.lCorridor, width1Cm: width, width2Cm: width } };
    const result = runConciergeLocal('这款能过楼道吗？', { ...getDefaultConciergeContext('SG'), measurements });
    expect(result.products[0]?.fitMarginCm).toBeCloseTo(32.9, 1);
    expect(result.answerText).toContain('+32.9 cm');
  });

  it('applies the stated width in either order and does not present sample dimensions as measured', () => {
    const ctx = getDefaultConciergeContext('SG');
    for (const question of ['整桌搬运楼道75厘米能过吗？', '这款桌子不拆腿，75 cm 的直角楼道能过吗？', 'Can this table fit through a 750 mm corridor without removing the legs?']) {
      const result = runConciergeLocal(question, ctx);
      expect(result.products).toHaveLength(1);
      expect(result.products[0]?.fitMarginCm).toBeCloseTo(-27.53, 2);
      expect(result.answerText).toContain('75 cm');
      expect(result.answerText).toContain(result.language === 'en' ? 'profile' : '示例');
    }
    const small = runConciergeLocal('这款拆腿后，楼道 0.45 米能过吗？', ctx);
    expect(small.products[0]?.fitStatus).toBe('BLOCKED');
  });

  it.each([
    ['Can this table fit through a 95 cm corridor fully assembled?', 'en', 'blocked'],
    ['โต๊ะนี้ผ่านทางเดินกว้าง 95 cm ได้ไหม', 'th', 'ผ่านไม่ได้'],
    ['Bolehkah meja ini melalui koridor selebar 95 cm?', 'ms', 'tidak muat'],
  ])('单品通行答复沿用提问语言和计算结果 %s', (question, language, verdict) => {
    const ctx = { ...getDefaultConciergeContext('SG'), carryMode: 'WHOLE_TABLE' as const };
    const result = runConciergeLocal(question, ctx);
    expect(result.language).toBe(language);
    expect(result.answerText).toContain(verdict);
    expect(result.answerText).toContain('95 cm');
    expect(result.answerText).toContain('-7.5 cm');
    expect(result.answerText).not.toMatch(/[一-龥]/);
    expect(result.products[0].packagingNoteZh).not.toContain('实测外箱');
  });

  it('rejects wrong carton counts and dimensions in single-product replies only', () => {
    const ctx = getDefaultConciergeContext('SG');
    for (const bad of ['MY-DT-140 ships in 3 cartons.', '共三箱发货。', '成品 150 × 80 × 75 cm']) {
      expect(gateConciergeReplyText(bad, 'fallback', ctx).text).toBe('fallback');
    }
    const ok = '成品 140 × 80 × 75 cm，共两箱。';
    expect(gateConciergeReplyText(ok, 'fallback', ctx).text).toBe(ok);
    const other = '推荐四季长桌 180 × 75 × 75 cm';
    expect(gateConciergeReplyText(other, 'fallback', ctx, { includesOtherCatalogProducts: true }).text).toBe(other);
  });

  it('asks for separate measurements instead of substituting an example when a passage width is ambiguous', () => {
    const ctx = getDefaultConciergeContext('SG');
    for (const q of ['这款楼道前85厘米后55厘米能过吗？', '这款楼道 85 cm，另一边只有 45 cm，能过吗？']) {
      const result = runConciergeLocal(q, ctx);
      expect(result.products[0]).toMatchObject({ fitStatus: 'UNKNOWN', fitMarginCm: null });
      expect(result.answerText).toContain('分项');
      expect(result.answerText).not.toContain('预计可通行');
    }
  });

  it('filters 217 catalog items by budget, wood species, length and runs live geometry fit check', () => {
    const ctx = getDefaultConciergeContext('CN');
    const res = runConciergeLocal('预算 3000 买 2 米绿柄桑长桌，电梯门 85 cm 能进吗？', ctx);

    expect(res.intents).toContain('PRODUCT_SEARCH');
    expect(res.intents).toContain('FIT_CHECK');
    expect(res.products.length).toBeGreaterThan(0);
    expect(res.products.some((p) => p.sku === 'A-AZ-001' || p.materialText.includes('绿柄桑'))).toBe(true);
    expect(res.products[0]?.fitSummaryZh).toBeTruthy();
    expect(res.gateCheck.passed).toBe(true);
    expect(res.gateCheck.rewritten).toBe(false);
  });

  it('flags 240cm Silent Shadow table as blocked for 85cm elevator and suggests logistics ticket', () => {
    const ctx = getDefaultConciergeContext('SG');
    const res = runConciergeLocal('寂影长桌 240 cm 我家电梯门 85 cm 能进去吗？', ctx);

    const silentShadow = res.products.find((p) => p.sku === 'A-AZ-002');
    expect(silentShadow).toBeDefined();
    expect(silentShadow?.fitStatus).toBe('BLOCKED');
    expect(res.suggestedTicket?.toRole).toBe('LOGISTICS');
    expect(res.suggestedTicket?.ruleTag).toBe('FIT-01');
  });

  it('builds valid single-item import payload compatible with importClientCatalog', () => {
    const item = MUYE_SECTION_A_CATALOG.find((x) => x.id === 'A-AZ-001')!;
    const rawJson = buildImportPayloadForCatalogItem(item);
    const imported = importClientCatalog(rawJson, 'A-AZ-001.json');
    expect(imported.masters).toHaveLength(1);
    expect(imported.masters[0]?.sku).toBe('A-AZ-001');
    expect(imported.masters[0]?.designNameZh).toBe('四季长桌');
    expect(imported.services).toHaveLength(4);
    expect(imported.listings).toHaveLength(4);
  });

  it('computes S095/S103 custom cabinetry quote with carcass alder disclosure', () => {
    const ctx = getDefaultConciergeContext('CN');
    const res = runConciergeLocal('12 平米全屋定制衣柜升级北美樱桃木，再加欧诗木木蜡油怎么算？', ctx);

    expect(res.quoteCard?.kind).toBe('CABINETRY');
    expect(res.quoteCard?.totalEstimateCny).toBeGreaterThan(25000);
    expect(res.quoteCard?.materialDisclosureZh).toContain('桤木柜体');
    expect(res.quoteCard?.materialDisclosureZh).toContain('碳化黄杨木背板');
    expect(res.suggestedTicket?.toRole).toBe('DESIGNER');
  });

  it('computes S075/S076 custom door pricing for wormhole grade', () => {
    const ctx = getDefaultConciergeContext('CN');
    const res = runConciergeLocal('3 套标准套装门升级绿柄桑有虫眼级多少钱？', ctx);

    expect(res.quoteCard?.kind).toBe('DOOR');
    expect(res.quoteCard?.totalEstimateCny).toBeGreaterThan(10000);
    expect(res.quoteCard?.materialDisclosureZh).toContain('40%');
  });

  it('answers Kunming showroom address & phone accurately without false MAT-01 trigger', () => {
    const ctx = getDefaultConciergeContext('SG');
    const res = runConciergeLocal('昆明和重庆线下展厅在哪？电话是多少？', ctx);

    expect(res.showrooms).toHaveLength(2);
    expect(res.showrooms[0]?.city).toBe('昆明');
    expect(res.showrooms[0]?.address).toContain('871');
    expect(res.showrooms[0]?.phone).toBe('0871-64191138');
    expect(res.gateCheck.rewritten).toBe(false);
    expect(res.gateCheck.blockedRuleTags).toEqual([]);
  });

  it('answers combined material + delivery question accurately for SG and never promises solid oak', () => {
    const ctx = getDefaultConciergeContext('SG');
    const res = runConciergeLocal('这是实木吗，能帮我装好吗？', ctx);

    expect(res.answerText).toContain('非整桌实木');
    expect(res.answerText).toContain('橡木贴面');
    expect(res.answerText).toContain('楼下');
    expect(res.gateCheck.passed).toBe(true);
  });

  it('reports 2026.11 catalog quality audit highlights', () => {
    const ctx = getDefaultConciergeContext('CN');
    const res = runConciergeLocal('2026 年 11 月产品册查出了哪些数据错漏和体检问题？', ctx);

    expect(res.intents).toContain('CATALOG_AUDIT');
    expect(res.answerText).toContain('A-AZ-004');
    expect(res.answerText).toContain('A-AS-014');
    expect(res.answerText).toContain('A-AS-018');
  });

  it('gates hallucinated OpenDev LLM output that violates solid-oak / free-shipping / free-assembly rules', async () => {
    const catalog = createInitialCatalog();
    const activeMaster = catalog.masters[0]!;
    const thService = catalog.services.find((s) => s.sku === activeMaster.sku && s.market === 'TH')!;

    const maliciousFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  reply: 'This table is 100% solid oak wood with free shipping to Phuket and free assembly!',
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    ) as unknown as typeof fetch;

    const res = await answerConciergeWithOpenDev(
      'Is this solid oak and free shipping to Phuket?',
      { market: 'TH', activeMaster, activeService: thService, masters: catalog.masters },
      { apiKey: 'test-key', fetchImpl: maliciousFetch },
    );

    expect(res.source).toBe('opendev-live');
    expect(res.gateCheck.rewritten).toBe(true);
    expect(res.gateCheck.blockedRuleTags).toContain('MAT-01');
    expect(res.gateCheck.blockedRuleTags).toContain('SHIP-04');
    expect(res.answerText).not.toMatch(/100%\s*solid\s*oak/i);
  });

  it('blocks catalog-specific walnut/leather hallucination in deterministic gate', () => {
    const ctx = getDefaultConciergeContext('CN');
    const gatedWalnut = gateConciergeReplyText(
      '推荐 A-AZ-004 棕悦条桌，纯胡桃木材质打造。',
      '安全回退文案',
      ctx,
    );
    expect(gatedWalnut.gateCheck.rewritten).toBe(true);
    expect(gatedWalnut.gateCheck.blockedRuleTags).toContain('MAT-03');
    expect(gatedWalnut.text).toBe('安全回退文案');
  });
});

describe('Feishu Bot Integration & Security Guards', () => {
  it('enforces strict official Feishu/Lark webhook SSRF allowlist', () => {
    expect(isValidFeishuWebhookUrl('https://open.feishu.cn/open-apis/bot/v2/hook/12345678-abcd-ef01')).toBe(true);
    expect(isValidFeishuWebhookUrl('https://open.larksuite.com/open-apis/bot/v2/hook/12345678_abcd')).toBe(true);
    expect(isValidFeishuWebhookUrl('http://127.0.0.1:8788/open-apis/bot/v2/hook/12345678')).toBe(false);
    expect(isValidFeishuWebhookUrl('https://evil.example.com/open-apis/bot/v2/hook/12345678')).toBe(false);
    expect(isValidFeishuWebhookUrl('https://open.feishu.cn/open-apis/bot/v2/hook/12345678?x=1')).toBe(false);
  });

  it('signs webhook payload with HMAC-SHA256 and strips @mentions cleanly', () => {
    const sig = signFeishuWebhook('1700000000', 'my-secret');
    expect(sig).toMatch(/^[A-Za-z0-9+/=]{43,44}$/);
    expect(stripFeishuMentions('@_user_1  预算 3000 餐桌  @_user_2 ')).toBe('预算 3000 餐桌');
  });

  it('handles encrypted url_verification handshake and token check', () => {
    process.env.FEISHU_ENCRYPT_KEY = 'secret-encrypt-key';
    process.env.FEISHU_VERIFICATION_TOKEN = 'verify-token-123';

    const encrypted = encryptForFeishuTest(
      { type: 'url_verification', challenge: 'chal_ok_999', token: 'verify-token-123' },
      'secret-encrypt-key',
    );
    const decrypted = decryptFeishuEventPayload(encrypted, 'secret-encrypt-key');
    expect(decrypted.challenge).toBe('chal_ok_999');

    const okRes = handleFeishuEventWebhook({ encrypt: encrypted });
    expect(okRes.status).toBe(200);
    expect(okRes.body).toEqual({ challenge: 'chal_ok_999' });

    const badToken = encryptForFeishuTest(
      { type: 'url_verification', challenge: 'chal_bad', token: 'wrong' },
      'secret-encrypt-key',
    );
    const badRes = handleFeishuEventWebhook({ encrypt: badToken });
    expect(badRes.status).toBe(403);
  });

  it('deduplicates im.message.receive_v1 events and replies with interactive card', async () => {
    process.env.FEISHU_APP_ID = 'cli_test_app';
    process.env.FEISHU_APP_SECRET = 'cli_test_secret';

    const calls: { url: string; body: Record<string, unknown> }[] = [];
    const mockFetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      calls.push({ url, body });
      if (url.includes('tenant_access_token')) {
        return new Response(
          JSON.stringify({ code: 0, tenant_access_token: 't-token-abc', expire: 7200 }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ code: 0, msg: 'ok' }), { status: 200 });
    }) as unknown as typeof fetch;

    const eventPayload = {
      schema: '2.0',
      header: { event_id: 'ev-unique-001', event_type: 'im.message.receive_v1' },
      event: {
        sender: { sender_type: 'user' },
        message: {
          message_id: 'om_msg_1001',
          message_type: 'text',
          content: JSON.stringify({ text: '@_user_1 昆明展厅在哪？' }),
        },
      },
    };

    const first = handleFeishuEventWebhook(eventPayload, { fetchImpl: mockFetch });
    expect(first.status).toBe(200);
    expect(first.body.accepted).toBe(true);
    await first.backgroundPromise;

    // Second identical event must be deduplicated
    const dup = handleFeishuEventWebhook(eventPayload, { fetchImpl: mockFetch });
    expect(dup.status).toBe(200);
    expect(dup.body.deduplicated).toBe(true);

    expect(calls.some((c) => c.url.includes('tenant_access_token'))).toBe(true);
    const replyCall = calls.find((c) => c.url.includes('/messages/om_msg_1001/reply'));
    expect(replyCall).toBeDefined();
    expect(replyCall?.body.msg_type).toBe('interactive');
    const cardJson = JSON.parse(String(replyCall?.body.content));
    expect(JSON.stringify(cardJson)).toContain('871');
  });

  it('falls back to group custom webhook when tenant_access_token hits policy error 21001', async () => {
    process.env.FEISHU_APP_ID = 'cli_doubao_app';
    process.env.FEISHU_APP_SECRET = 'cli_doubao_secret';
    process.env.FEISHU_BOT_WEBHOOK_URL = 'https://open.feishu.cn/open-apis/bot/v2/hook/fallback-test-001';

    const calls: string[] = [];
    const mockFetch = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      calls.push(url);
      if (url.includes('tenant_access_token')) {
        return new Response(
          JSON.stringify({ code: 21001, msg: 'Access denied due to platform policy.' }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ code: 0, msg: 'success' }), { status: 200 });
    }) as unknown as typeof fetch;

    const ev = handleFeishuEventWebhook(
      {
        schema: '2.0',
        header: { event_id: 'ev-21001-fallback', event_type: 'im.message.receive_v1' },
        event: {
          sender: { sender_type: 'user' },
          message: {
            message_id: 'om_msg_21001',
            message_type: 'text',
            content: JSON.stringify({ text: '@_user_1 昆明展厅在哪？' }),
          },
        },
      },
      { fetchImpl: mockFetch },
    );
    expect(ev.status).toBe(200);
    await ev.backgroundPromise;

    expect(calls.some((u) => u.includes('tenant_access_token'))).toBe(true);
    expect(calls.some((u) => u.includes('/bot/v2/hook/fallback-test-001'))).toBe(true);
  });

  it('routes market automatically by language (zh->CN, en->SG, th->TH, ms->MY) while honoring explicit destinations and ignoring MY SKU/pronoun', () => {
    // Language-based automatic routing
    expect(inferMarketFromQuestion('沐野「净」橡木贴面餐桌 140 能上门安装吗')).toBe('CN');
    expect(inferMarketFromQuestion('Do you offer in-home assembly for the Muye "Jing" 140 cm oak veneer dining table?')).toBe('SG');
    expect(inferMarketFromQuestion('Is my table MY-DT-140 solid wood?')).toBe('SG');
    expect(inferMarketFromQuestion('โต๊ะอาหารนี้มีบริการติดตั้งไหม')).toBe('TH');
    expect(inferMarketFromQuestion('Adakah meja makan ini termasuk pemasangan di rumah?')).toBe('MY');
    expect(inferMarketFromQuestion('Boleh hantar meja kayu ini ke rumah?')).toBe('MY');

    // Explicit destination overrides language
    expect(inferMarketFromQuestion('昆明展厅在哪？MY-DT-140 是纯实木吗？')).toBe('CN');
    expect(inferMarketFromQuestion('Do you deliver to mainland China?')).toBe('CN');
    expect(inferMarketFromQuestion('Do you offer free shipping to Chiang Mai?')).toBe('TH');
    expect(inferMarketFromQuestion('Can my table fit in HDB lift?')).toBe('SG');
    expect(inferMarketFromQuestion('马来西亚东马沙巴怎么算运费？')).toBe('MY');
    expect(inferMarketFromQuestion('MY站包邮吗？')).toBe('MY');

    // Focused MY-DT-140 English inquiry routes to SG and only includes MY-DT-140 (no unrelated round/square tables)
    const sgCtx = getDefaultConciergeContext('SG');
    const enRes = runConciergeLocal(
      'Do you offer in-home assembly for the Muye "Jing" 140 cm oak veneer dining table?',
      sgCtx,
    );
    expect(enRes.language).toBe('en');
    expect(enRes.products.map((p) => p.sku)).toEqual(['MY-DT-140']);
    expect(enRes.answerText).toContain('新加坡');
  });

  it('pushes interactive concierge card to valid Feishu group webhook with signature', async () => {
    const ctx = getDefaultConciergeContext('SG');
    const answer = runConciergeLocal('这是实木吗？', ctx);
    const card = buildFeishuConciergeCard('这是实木吗？', 'SG', answer);
    let capturedBody: Record<string, unknown> | null = null;
    const mockFetch = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      capturedBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response(JSON.stringify({ code: 0, msg: 'success' }), { status: 200 });
    }) as unknown as typeof fetch;

    const res = await pushCardToFeishuWebhook(card, {
      webhookUrl: 'https://open.feishu.cn/open-apis/bot/v2/hook/abc12345-6789',
      webhookSecret: 'hook-secret',
      fetchImpl: mockFetch,
    });
    expect(res.ok).toBe(true);
    expect(capturedBody).not.toBeNull();
    expect((capturedBody as unknown as Record<string, unknown>).msg_type).toBe('interactive');
    expect((capturedBody as unknown as Record<string, unknown>).sign).toBeTruthy();
  });

  it('serves /api/ai/concierge, /api/feishu/status, /api/feishu/events, /api/feishu/simulate, and blocks SSRF on /api/feishu/push', async () => {
    const healthResp = await app.request('/api/health');
    expect(healthResp.status).toBe(200);
    const health = (await healthResp.json()) as { feishu: { callbackUrl: string } };
    expect(health.feishu.callbackUrl).toContain('/api/feishu/events');

    const conciergeResp = await app.request('/api/ai/concierge', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: '预算 3000 绿柄桑长桌推荐', market: 'CN' }),
    });
    expect(conciergeResp.status).toBe(200);
    const cData = (await conciergeResp.json()) as { products: unknown[]; feishuCard: { header: unknown } };
    expect(cData.products.length).toBeGreaterThan(0);
    expect(cData.feishuCard.header).toBeDefined();

    const verifyResp = await app.request('/api/feishu/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'url_verification', challenge: 'live-chal-42' }),
    });
    expect(verifyResp.status).toBe(200);
    expect(await verifyResp.json()).toEqual({ challenge: 'live-chal-42' });

    const simResp = await app.request('/api/feishu/simulate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: '昆明展厅地址电话', market: 'CN', pushToWebhook: false }),
    });
    expect(simResp.status).toBe(200);
    const simData = (await simResp.json()) as { card: { elements: unknown[] } };
    expect(simData.card.elements.length).toBeGreaterThan(0);

    const ssrfResp = await app.request('/api/feishu/push', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'TEST', webhookUrl: 'http://169.254.169.254/latest/meta-data/' }),
    });
    expect(ssrfResp.status).toBe(400);
  });
});
