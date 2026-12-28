import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  detectHumanHandoffRequest,
  runConciergeLocal,
} from '../src/shared/engine';
import { getDefaultConciergeContext } from '../server/conciergeService';
import {
  handleFeishuEventWebhook,
  resetFeishuRuntimeStateForTest,
} from '../server/feishu';
import {
  evaluateSeatReplyGate,
  listHandoffSessions,
  resetHandoffStoreForTest,
} from '../server/handoff';
import { SEAT_ORDER, SEAT_QUICK_REPLIES } from '../src/shared/handoffTypes';
import type { Market } from '../src/shared/types';
import { app } from '../server/index';

afterEach(() => {
  resetHandoffStoreForTest();
  resetFeishuRuntimeStateForTest();
  delete process.env.FEISHU_APP_ID;
  delete process.env.FEISHU_APP_SECRET;
  delete process.env.FEISHU_BOT_WEBHOOK_URL;
  delete process.env.FEISHU_VERIFICATION_TOKEN;
});

describe('Human handoff intent & multi-seat collaboration', () => {
  it('triggers human handoff on explicit phrases and ignores non-handoff phrases like 人工搬楼', () => {
    const req1 = detectHumanHandoffRequest('转人工，请确认桌腿材质和清迈运费', 'TH');
    expect(req1?.triggered).toBe(true);
    expect(req1?.recommendedSeats).toContain('CS');
    expect(req1?.recommendedSeats).toContain('DESIGNER');
    expect(req1?.recommendedSeats).toContain('LOGISTICS');

    const req2 = detectHumanHandoffRequest('找设计师确认定制柜体用材', 'CN');
    expect(req2?.primarySeat).toBe('DESIGNER');

    expect(detectHumanHandoffRequest('人工搬楼上 5 楼要加多少钱？', 'CN')).toBeNull();
    expect(detectHumanHandoffRequest('预算 3000 绿柄桑长桌推荐', 'CN')).toBeNull();
  });

  it('runConciergeLocal attaches handoffRequest when customer asks for human agent', () => {
    const ctx = getDefaultConciergeContext('SG');
    const res = runConciergeLocal('转人工客服', ctx);
    expect(res.intents).toContain('HUMAN_HANDOFF');
    expect(res.handoffRequest?.triggered).toBe(true);
    expect(res.handoffRequest?.recommendedSeats.length).toBeGreaterThanOrEqual(2);
    expect(res.answerText).toContain('多席人工协助');
  });

  it('supports creating handoff sessions, multi-seat join/transfer/leave, internal whispers, and compliance gate blocking', async () => {
    // 1. Create session
    const createResp = await app.request('/api/handoff/sessions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        source: 'WEB',
        market: 'TH',
        sku: 'MY-DT-140',
        skuNameZh: '沐野「净」橡木贴面餐桌 140',
        fitSummaryZh: '拆腿 2 箱：预计可通行（+34.9 cm）',
        triggerQuestion: '转人工，我想确认桌腿材质和清迈运费',
        primarySeat: 'CS',
        recommendedSeats: ['CS', 'DESIGNER', 'LOGISTICS'],
        priorHistory: [{ role: 'user', text: '清迈山区包邮吗？' }],
        notifyFeishu: false,
      }),
    });
    expect(createResp.status).toBe(201);
    const { session } = (await createResp.json()) as {
      session: {
        sessionId: string;
        seats: { role: string; isPrimary: boolean }[];
        messages: { channel: string; senderKind: string; text: string }[];
      };
    };
    expect(session.sessionId).toBe('HO-101');
    expect(session.seats).toHaveLength(1);
    expect(session.seats[0]?.role).toBe('CS');
    expect(session.messages.some((m) => m.channel === 'INTERNAL_WHISPER')).toBe(true);

    // 2. Invite DESIGNER and LOGISTICS to co-assist
    const joinDesigner = await app.request(`/api/handoff/sessions/${session.sessionId}/seats`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'DESIGNER', action: 'JOIN', invitedByRole: 'CS' }),
    });
    expect(joinDesigner.status).toBe(200);
    const joinLogistics = await app.request(`/api/handoff/sessions/${session.sessionId}/seats`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'LOGISTICS', action: 'JOIN', invitedByRole: 'CS' }),
    });
    expect(joinLogistics.status).toBe(200);
    const afterJoin = (await joinLogistics.json()) as { session: { seats: { role: string }[] } };
    expect(afterJoin.session.seats.map((s) => s.role)).toEqual(['CS', 'DESIGNER', 'LOGISTICS']);

    // 3. Transfer primary host to DESIGNER
    const transferResp = await app.request(`/api/handoff/sessions/${session.sessionId}/seats`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'DESIGNER', action: 'SET_PRIMARY' }),
    });
    expect(transferResp.status).toBe(200);
    const afterTransfer = (await transferResp.json()) as {
      session: { seats: { role: string; isPrimary: boolean }[] };
    };
    expect(afterTransfer.session.seats.find((s) => s.role === 'DESIGNER')?.isPrimary).toBe(true);
    expect(afterTransfer.session.seats.find((s) => s.role === 'CS')?.isPrimary).toBe(false);

    // 4. Seat public reply with forbidden claim is blocked with HTTP 422
    const blockedReply = await app.request(`/api/handoff/sessions/${session.sessionId}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        senderKind: 'SEAT',
        senderRole: 'CS',
        channel: 'PUBLIC',
        text: '放心下单，MY-DT-140 是整桌全实木餐桌，清迈山区也全国包邮！',
      }),
    });
    expect(blockedReply.status).toBe(422);
    const blockedBody = (await blockedReply.json()) as { error: string; gateCheck: { blockedRuleTags: string[] } };
    expect(blockedBody.gateCheck.blockedRuleTags.length).toBeGreaterThan(0);

    // 5. Internal whisper between seats succeeds without blocking
    const whisperResp = await app.request(`/api/handoff/sessions/${session.sessionId}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        senderKind: 'SEAT',
        senderRole: 'DESIGNER',
        channel: 'INTERNAL_WHISPER',
        text: '@物流 注意提醒客户清迈山区运费未核实，且切勿把橡木贴面说成纯实木。',
      }),
    });
    expect(whisperResp.status).toBe(201);

    // 6. Compliant public reply from LOGISTICS passes gate
    const okReply = await app.request(`/api/handoff/sessions/${session.sessionId}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        senderKind: 'SEAT',
        senderRole: 'LOGISTICS',
        channel: 'PUBLIC',
        text: '物流陈工确认：清迈山区需凭具体邮编核实附加运费，核准后再下单，页面不提供包邮承诺。',
      }),
    });
    expect(okReply.status).toBe(201);
    const okData = (await okReply.json()) as {
      message: { gateCheck?: { passed: boolean }; senderRole?: string };
    };
    expect(okData.message.gateCheck?.passed).toBe(true);
    expect(okData.message.senderRole).toBe('LOGISTICS');

    // 7. Resolve and verify list
    const resolveResp = await app.request(`/api/handoff/sessions/${session.sessionId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'RESOLVED' }),
    });
    expect(resolveResp.status).toBe(200);
    const listResp = await app.request('/api/handoff/sessions');
    const listed = (await listResp.json()) as { sessions: { sessionId: string; status: string }[] };
    expect(listed.sessions[0]).toMatchObject({ sessionId: 'HO-101', status: 'RESOLVED' });
  });

  it('Feishu inbound message asking for 转人工 automatically opens a shared Web handoff session', async () => {
    process.env.FEISHU_BOT_WEBHOOK_URL = 'https://open.feishu.cn/open-apis/bot/v2/hook/feishu-ho-001';
    let pushedBody = '';
    const mockFetch = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      pushedBody = String(init?.body ?? '');
      return new Response(JSON.stringify({ code: 0, msg: 'ok' }), { status: 200 });
    }) as unknown as typeof fetch;

    const ev = handleFeishuEventWebhook(
      {
        schema: '2.0',
        header: { event_id: 'ev-handoff-feishu-01', event_type: 'im.message.receive_v1' },
        event: {
          sender: { sender_type: 'user' },
          message: {
            message_id: 'om_ho_01',
            message_type: 'text',
            content: JSON.stringify({ text: '@_user_1 转人工，请帮我核实清迈运费' }),
          },
        },
      },
      { fetchImpl: mockFetch },
    );
    expect(ev.status).toBe(200);
    await ev.backgroundPromise;

    const activeSessions = listHandoffSessions();
    expect(activeSessions).toHaveLength(1);
    expect(activeSessions[0]?.source).toBe('FEISHU');
    expect(activeSessions[0]?.market).toBe('TH');
    expect(pushedBody).toContain('?handoff=HO-101');
  });

  it('every PUBLIC entry in SEAT_QUICK_REPLIES passes compliance gate across all 4 markets', () => {
    const markets: readonly Market[] = ['CN', 'SG', 'TH', 'MY'];
    for (const market of markets) {
      for (const role of SEAT_ORDER) {
        for (const item of SEAT_QUICK_REPLIES[role]) {
          if (item.channel !== 'PUBLIC') continue;
          const res = evaluateSeatReplyGate(item.text, market, 'MY-DT-140');
          expect(res.passed, `[${market}][${role}] ${item.label}: ${res.blockedRuleTags.join(',')}`).toBe(true);
        }
      }
    }
    // Ensure negation does not allow sneaking a real violation later in the same sentence
    const sneaky = evaluateSeatReplyGate('页面不提供安装，但清迈山区也全国包邮', 'TH', 'MY-DT-140');
    expect(sneaky.passed).toBe(false);
    expect(sneaky.blockedRuleTags).toContain('SHIP-04');
  });
});
