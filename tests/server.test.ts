import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { app } from '../server';
import { applySingaporeServiceStage, createInitialCatalog, parseImportedCatalogJson } from '../src/shared/engine';

const data = createInitialCatalog();
const master = data.masters[0], service = data.services[1], listing = data.listings[1];
const draft = { master, service, market: 'SG', mode: 'controlled' };
const inspect = { master, service, listing, variant: 'tampered-3-cartons' };
const post = (route: string, body: unknown) => app.request(`/api/ai/${route}`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
});

beforeEach(() => {
  vi.stubEnv('OPENDEV_API_KEY', '');
  vi.stubGlobal('fetch', vi.fn());
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('离线接口', () => {
  it('健康检查不触发外部请求', async () => {
    const response = await app.request('/api/health');
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({ ok: true, service: 'b19-muzuo-minggui', aiMode: 'deterministic-fallback' });
    expect(new Date(body.timestamp).toISOString()).toBe(body.timestamp);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('四地受控草稿全通过，裸译均拦截', async () => {
    for (const regional of data.services.slice(0, 4)) for (const mode of ['controlled', 'naive-raw']) {
      const res = await post('draft-copy', { master, service: regional, market: regional.market, mode });
      expect(res.status).toBe(200);
      const { evaluation, source, latencyMs } = await res.json();
      expect(source).toBe('deterministic-fallback');
      expect(latencyMs).toBeGreaterThanOrEqual(0);
      expect(evaluation.publishAllowed).toBe(mode === 'controlled');
      if (mode === 'naive-raw') expect(evaluation.issues[0].code).toBe('MAT_CONFLICT_SOLID_VS_VENEER');
    }
    const sgStage2 = applySingaporeServiceStage(service, 'STAGE_2_ZONE_A_PAID_INSTALL');
    const sg2Res = await post('draft-copy', { master, service: sgStage2, market: 'SG', mode: 'controlled' });
    expect(sg2Res.status).toBe(200);
    const sg2Body = await sg2Res.json();
    expect(sg2Body.draft.purchaseHint).toContain('Sample Postal Zone A only');
    expect(sg2Body.evaluation.publishAllowed).toBe(true);

    const muyeImported = parseImportedCatalogJson(JSON.stringify([{
      sku: 'MY-IROKO-240',
      designNameZh: '寂影绿柄桑大长桌 240',
      muyeTier: '然',
      lengthCm: 240, widthCm: 80, heightCm: 75,
      topConstruction: 'SOLID_WOOD', topSpecies: 'IROKO',
      legsConstruction: 'SOLID_WOOD', legsSpecies: 'IROKO',
      cartons: [{ id: 'A', labelZh: 'A 箱', lengthCm: 246, widthCm: 86, heightCm: 14 }],
    }]));
    const irokoSg = muyeImported.services.find(s => s.market === 'SG')!;
    const irokoRes = await post('draft-copy', {
      master: muyeImported.masters[0], service: irokoSg, market: 'SG', mode: 'controlled',
    });
    expect(irokoRes.status).toBe(200);
    const irokoBody = await irokoRes.json();
    expect(irokoBody.draft.title).toContain('Solid Iroko');
    expect(irokoBody.evaluation.publishAllowed).toBe(true);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('规格图 3 箱定位冲突；换回 2 箱后旧印章仍需重审', async () => {
    const res = await post('inspect-spec', inspect);
    expect(await res.json()).toMatchObject({
      specImage: { observedCartonCount: 3, source: 'LOCAL_PARSE' }, source: 'deterministic-fallback',
      evaluation: { publishAllowed: false, effectiveReviewState: 'RE_REVIEW',
        issues: expect.arrayContaining([expect.objectContaining({ code: 'IMAGE_CARTON_CONFLICT', owner: 'OPS',
          imageRegion: { x: 0.653, y: 0.524, w: 0.307, h: 0.143 } })]) },
    });
    const clean = await post('inspect-spec', { ...inspect, variant: 'clean-2-cartons' });
    expect(await clean.json()).toMatchObject({ specImage: { observedCartonCount: 2, conflictRegion: null },
      evaluation: { effectiveReviewState: 'RE_REVIEW' } });
  });

  it('自定义规格文字提取尺寸，无法读出箱数时不沿用旧值', async () => {
    const custom = { ...inspect, variant: 'custom', observedRawText: '３ Cartons · 140 × 80 × 75 cm' };
    expect(await (await post('inspect-spec', custom)).json()).toMatchObject({
      specImage: { observedCartonCount: 3, observedDimensionText: '140 × 80 × 75 cm' },
    });
    expect((await post('inspect-spec', { ...custom, observedRawText: '无法识别' })).status).toBe(422);
  });

  it('拒绝缺字段、跨市场拼接、无效图片及损坏 JSON', async () => {
    expect((await post('draft-copy', { ...draft, master: {} })).status).toBe(400);
    expect((await post('draft-copy', { ...draft, market: 'MY' })).status).toBe(400);
    expect((await post('inspect-spec', { ...inspect, listing: data.listings[2] })).status).toBe(400);
    expect((await post('inspect-spec', { ...inspect, imageDataUrl: 'not an image' })).status).toBe(400);
    expect((await post('locate-passage', { scene: 'DOORWAY', refType: 'A4_PAPER', imageDataUrl: 'bad' })).status).toBe(400);
    expect((await post('concierge', { question: '能进电梯吗', measurements: { broken: true } })).status).toBe(400);
    expect((await app.request('/api/ai/draft-copy', { method: 'POST', body: '{' })).status).toBe(400);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('通道锚点定位在离线时零外部请求并返回纯坐标回退', async () => {
    const res = await post('locate-passage', {
      scene: 'DOORWAY',
      targetField: 'widthCm',
      refType: 'A4_PAPER',
      imageDataUrl: 'data:image/png;base64,AAAA',
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      available: false,
      source: 'deterministic-fallback',
      sceneTypeDetected: 'DOORWAY',
      refQuadNorm: null,
      passageSegmentNorm: null,
    });
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('按需调用与回退', () => {
  beforeEach(() => vi.stubEnv('OPENDEV_API_KEY', crypto.randomUUID()));
  it('单品入户问题沿用页面搬运方式，直接返回几何结果，不让模型改写', async () => {
    const query = { question: '这款桌子能过楼道吗？', market: 'SG', carryMode: 'WHOLE_TABLE' };
    const resp = await post('concierge', query);
    const { products, answerText, source } = await resp.json();
    expect(products).toHaveLength(1);
    expect(products[0]).toMatchObject({ sku: 'MY-DT-140', fitStatus: 'BLOCKED' });
    expect(products[0].fitMarginCm).toBeCloseTo(-7.53, 2);
    expect(answerText).toContain('-7.5 cm');
    expect(source).toBe('deterministic-local');
    expect((await post('concierge', { ...query, carryMode: 'OTHER' })).status).toBe(400);
    expect(fetch).not.toHaveBeenCalled();
  });
  function mockJson(output: unknown) {
    vi.mocked(fetch).mockResolvedValueOnce(Response.json({ choices: [{ message: { content: JSON.stringify(output) } }] }));
  }

  it('在线草稿也逐项校验，不泄露鉴权信息', async () => {
    expect((await (await app.request('/api/health')).json()).aiMode).toBe('opendev-live');
    expect(fetch).not.toHaveBeenCalled();
    mockJson({ title: 'Solid Oak', specText: '140 × 80 × 75 cm', purchaseHint: 'Ask about stairs.', sceneStory: 'Dinner for four.' });
    const res = await post('draft-copy', draft);
    const json = await res.json();
    expect(json).toMatchObject({ source: 'opendev-live', evaluation: { effectiveReviewState: 'RETURNED', publishAllowed: false } });
    expect(JSON.stringify(json)).not.toContain(process.env.OPENDEV_API_KEY);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('视觉提取结果进入同一图文校验', async () => {
    mockJson({ observedCartonCount: 4, observedRawText: '4 Cartons', observedDimensionText: '140 × 80 × 75 cm',
      conflictRegion: { x: 0.1, y: 0.2, w: 0.3, h: 0.4 } });
    const res = await post('inspect-spec', { ...inspect, variant: 'custom', imageDataUrl: 'data:image/png;base64,AAAA' });
    expect(await res.json()).toMatchObject({ source: 'opendev-live',
      specImage: { source: 'OPENDEV_VISION', observedCartonCount: 4, conflictRegion: { x: 0.1 } },
      evaluation: { publishAllowed: false, effectiveReviewState: 'RE_REVIEW' } });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('在线通道锚点定位仅返回归一化像素坐标，不含厘米估值', async () => {
    mockJson({
      sceneTypeDetected: 'DOORWAY',
      refQuadNorm: [[0.42, 0.78], [0.58, 0.78], [0.59, 0.88], [0.41, 0.88]],
      passageSegmentNorm: [[0.24, 0.70], [0.76, 0.70]],
      notesZh: '定位到木门内框贴地左右端点',
    });
    const res = await post('locate-passage', {
      scene: 'DOORWAY',
      targetField: 'widthCm',
      refType: 'A4_PAPER',
      imageDataUrl: 'data:image/png;base64,AAAA',
    });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json).toMatchObject({
      available: true,
      source: 'opendev-live',
      sceneTypeDetected: 'DOORWAY',
      passageSegmentNorm: [[0.24, 0.7], [0.76, 0.7]],
    });
    expect('spanCm' in json).toBe(false);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it.each([429, 500, 503, 'timeout', 'invalid'])('上游 %s 时单次调用，无重试', async status => {
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    if (status === 'timeout') vi.mocked(fetch).mockRejectedValueOnce(new DOMException('timeout', 'TimeoutError'));
    else if (status === 'invalid') mockJson({ title: 'incomplete' });
    else vi.mocked(fetch).mockResolvedValueOnce(new Response(null, { status: Number(status) }));
    const res = await post('draft-copy', draft);
    expect(await res.json()).toMatchObject({ source: 'deterministic-fallback', evaluation: { publishAllowed: true } });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(timeout).toHaveBeenCalledWith(8000);
  });
});
