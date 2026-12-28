import { createDecipheriv, createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { MARKET_META, type ConciergeResponse } from '../src/shared/engine';
import type { Market, WorkflowTicket } from '../src/shared/types';
import { answerConciergeWithOpenDev, getDefaultConciergeContext, inferMarketFromQuestion } from './conciergeService';
import { buildFeishuHandoffAlertCard, createHandoffSession } from './handoff';

export interface FeishuActivityLogItem {
  readonly id: string;
  readonly timestamp: string;
  readonly direction: 'INBOUND_EVENT' | 'OUTBOUND_WEBHOOK' | 'SIMULATION';
  readonly market: Market;
  readonly question: string;
  readonly answerPreview: string;
  readonly gatePassed: boolean;
  readonly source: 'opendev-live' | 'deterministic-local';
  readonly delivered: boolean;
  readonly noteZh: string;
}

const ALLOWED_FEISHU_WEBHOOK_HOSTS = new Set(['open.feishu.cn', 'open.larksuite.com']);
const ALLOWED_WEBHOOK_PATH_RE = /^\/open-apis\/bot\/v2\/hook\/[A-Za-z0-9_-]{8,128}$/;

const processedEvents = new Map<string, number>();
const MAX_EVENT_CACHE = 500;
const recentActivity: FeishuActivityLogItem[] = [];
const MAX_ACTIVITY_LOG = 20;

let cachedTenantToken: { token: string; expiresAtMs: number } | null = null;

export function resetFeishuRuntimeStateForTest(): void {
  processedEvents.clear();
  recentActivity.length = 0;
  cachedTenantToken = null;
}

export function recordFeishuActivity(item: FeishuActivityLogItem): void {
  recentActivity.unshift(item);
  if (recentActivity.length > MAX_ACTIVITY_LOG) {
    recentActivity.length = MAX_ACTIVITY_LOG;
  }
}

export function getFeishuActivityLog(): readonly FeishuActivityLogItem[] {
  return [...recentActivity];
}

export function getFeishuConfigStatus() {
  const appId = process.env.FEISHU_APP_ID?.trim() ?? '';
  const appSecret = process.env.FEISHU_APP_SECRET?.trim() ?? '';
  const webhookUrl = process.env.FEISHU_BOT_WEBHOOK_URL?.trim() ?? '';
  const publicBaseUrl = (process.env.PUBLIC_BASE_URL?.trim() || 'https://b19.thecode.blog').replace(/\/+$/, '');
  return {
    appBotConfigured: Boolean(appId && appSecret),
    webhookConfigured: isValidFeishuWebhookUrl(webhookUrl),
    verificationTokenConfigured: Boolean(process.env.FEISHU_VERIFICATION_TOKEN?.trim()),
    encryptKeyConfigured: Boolean(process.env.FEISHU_ENCRYPT_KEY?.trim()),
    callbackUrl: `${publicBaseUrl}/api/feishu/events`,
    requiredEventType: 'im.message.receive_v1',
    publicBaseUrl,
    recentCount: recentActivity.length,
  };
}

/** Strict SSRF guard: only official Feishu / Lark group custom bot webhook URLs are accepted */
export function isValidFeishuWebhookUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    return (
      parsed.protocol === 'https:' &&
      ALLOWED_FEISHU_WEBHOOK_HOSTS.has(parsed.hostname) &&
      ALLOWED_WEBHOOK_PATH_RE.test(parsed.pathname) &&
      !parsed.search &&
      !parsed.hash
    );
  } catch {
    return false;
  }
}

/** Official Feishu Webhook v2 HMAC-SHA256 signature */
export function signFeishuWebhook(timestampSec: string, secret: string): string {
  const stringToSign = `${timestampSec}\n${secret}`;
  return createHmac('sha256', stringToSign).update('').digest('base64');
}

/** Official Feishu Event Subscription AES-256-CBC decryption */
export function decryptFeishuEventPayload(encryptBase64: string, encryptKey: string): Record<string, unknown> {
  const key = createHash('sha256').update(encryptKey, 'utf8').digest();
  const raw = Buffer.from(encryptBase64, 'base64');
  if (raw.length <= 16) {
    throw new Error('Encrypted Feishu payload is too short.');
  }
  const iv = raw.subarray(0, 16);
  const cipherText = raw.subarray(16);
  const decipher = createDecipheriv('aes-256-cbc', key, iv);
  const decrypted = Buffer.concat([decipher.update(cipherText), decipher.final()]).toString('utf8');
  return JSON.parse(decrypted) as Record<string, unknown>;
}

/** Clean Feishu @mention placeholder tokens such as @_user_1 */
export function stripFeishuMentions(text: string): string {
  return text.replace(/@_user_\d+\s*/g, '').replace(/\s+/g, ' ').trim();
}

function safeTokenEquals(expected: string, actual: string): boolean {
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(actual, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

export function buildFeishuConciergeCard(
  question: string,
  market: Market,
  result: ConciergeResponse,
  publicBaseUrl = (process.env.PUBLIC_BASE_URL?.trim() || 'https://b19.thecode.blog').replace(/\/+$/, ''),
): Record<string, unknown> {
  const headerTemplate = result.gateCheck.rewritten
    ? 'red'
    : result.suggestedTicket
      ? 'orange'
      : 'green';

  const elements: Record<string, unknown>[] = [
    {
      tag: 'markdown',
      content: `**买家咨询（${MARKET_META[market].labelZh}站）**\n${question}`,
    },
    { tag: 'hr' },
    {
      tag: 'markdown',
      content: result.answerText.slice(0, 2600),
    },
  ];

  if (result.products.length > 0) {
    const prodLines = result.products.slice(0, 4).map((p) => {
      const fitTag = p.fitSummaryZh ? `｜${p.fitSummaryZh}` : '';
      return `• **${p.nameZh}**（\`${p.sku}\` · ${p.priceText} · ${p.dimsText}）${fitTag}`;
    });
    elements.push({ tag: 'hr' });
    elements.push({
      tag: 'markdown',
      content: `**命中沐野款号与入户预检**\n${prodLines.join('\n')}`,
    });
  }

  if (result.quoteCard) {
    elements.push({ tag: 'hr' });
    elements.push({
      tag: 'markdown',
      content: `**${result.quoteCard.titleZh}**\n${result.quoteCard.subtitleZh}\n${result.quoteCard.breakdownLines.slice(0, 3).map((l) => `• ${l}`).join('\n')}\n> ${result.quoteCard.materialDisclosureZh}`,
    });
  }

  if (result.suggestedTicket) {
    const roleZh =
      result.suggestedTicket.toRole === 'DESIGNER'
        ? '商品主创'
        : result.suggestedTicket.toRole === 'LOGISTICS'
          ? '物流负责人'
          : '电商运营';
    elements.push({
      tag: 'note',
      elements: [
        {
          tag: 'plain_text',
          content: `待人工确认（${result.suggestedTicket.ruleTag} → ${roleZh}）：${result.suggestedTicket.reasonZh}`,
        },
      ],
    });
  }

  elements.push({
    tag: 'note',
    elements: [
      {
        tag: 'plain_text',
        content: `${result.gateCheck.noteZh} ｜ 引擎：${result.source === 'opendev-live' ? 'OpenDev 受控润色' : '本地确定性引擎'} (${result.latencyMs} ms)`,
      },
    ],
  });

  elements.push({
    tag: 'action',
    actions: [
      {
        tag: 'button',
        text: { tag: 'plain_text', content: '打开《木作明规》实机展厅与入户测算' },
        type: 'primary',
        url: publicBaseUrl,
      },
    ],
  });

  return {
    config: { wide_screen_mode: true },
    header: {
      template: headerTemplate,
      title: {
        tag: 'plain_text',
        content: `沐野 · 木作明规受控导购（${MARKET_META[market].labelZh}）`,
      },
    },
    elements,
  };
}

export function buildFeishuTicketCard(
  ticket: WorkflowTicket,
  publicBaseUrl = (process.env.PUBLIC_BASE_URL?.trim() || 'https://b19.thecode.blog').replace(/\/+$/, ''),
): Record<string, unknown> {
  const roleZh =
    ticket.toRole === 'DESIGNER'
      ? '商品主创'
      : ticket.toRole === 'LOGISTICS'
        ? '物流负责人'
        : ticket.toRole === 'OPS'
          ? '电商运营'
          : '售前客服';
  return {
    config: { wide_screen_mode: true },
    header: {
      template: 'orange',
      title: {
        tag: 'plain_text',
        content: `木作明规工单派发 · ${ticket.ticketId}（${ticket.ruleTag}）`,
      },
    },
    elements: [
      {
        tag: 'markdown',
        content: [
          `**款号与市场**：\`${ticket.sku}\` · ${MARKET_META[ticket.market].labelZh}站`,
          `**派发责任岗**：${roleZh}（来源：${ticket.fromRole} · ${ticket.createdAt}）`,
          `**待处理事项**：${ticket.summaryZh}`,
        ].join('\n'),
      },
      {
        tag: 'action',
        actions: [
          {
            tag: 'button',
            text: { tag: 'plain_text', content: '前往《木作明规》处理工单' },
            type: 'primary',
            url: publicBaseUrl,
          },
        ],
      },
    ],
  };
}

/** Push an interactive card to a Feishu group custom bot webhook */
export async function pushCardToFeishuWebhook(
  card: Record<string, unknown>,
  options: {
    readonly webhookUrl?: string;
    readonly webhookSecret?: string;
    readonly fetchImpl?: typeof fetch;
  } = {},
): Promise<{ ok: boolean; status: number; message: string }> {
  const targetUrl = (options.webhookUrl?.trim() || process.env.FEISHU_BOT_WEBHOOK_URL?.trim() || '').trim();
  if (!isValidFeishuWebhookUrl(targetUrl)) {
    return {
      ok: false,
      status: 400,
      message: '请提供有效的飞书官方群机器人 Webhook（https://open.feishu.cn/open-apis/bot/v2/hook/...）',
    };
  }

  const secret = (options.webhookSecret?.trim() || process.env.FEISHU_BOT_WEBHOOK_SECRET?.trim() || '').trim();
  const payload: Record<string, unknown> = {
    msg_type: 'interactive',
    card,
  };
  if (secret) {
    const timestamp = String(Math.floor(Date.now() / 1000));
    payload.timestamp = timestamp;
    payload.sign = signFeishuWebhook(timestamp, secret);
  }

  const fetchFn = options.fetchImpl ?? fetch;
  try {
    const resp = await fetchFn(targetUrl, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const body = (await resp.json().catch(() => ({}))) as { code?: number; StatusCode?: number; msg?: string };
    const code = body.code ?? body.StatusCode ?? (resp.ok ? 0 : resp.status);
    if (!resp.ok || code !== 0) {
      return {
        ok: false,
        status: resp.ok ? 502 : resp.status || 502,
        message: body.msg || `飞书接口返回错误码 ${code}`,
      };
    }
    return { ok: true, status: 200, message: '已成功推送互动卡片到飞书群' };
  } catch (err) {
    return {
      ok: false,
      status: 502,
      message: err instanceof Error ? `飞书 Webhook 网络请求失败：${err.message}` : '飞书 Webhook 网络请求失败',
    };
  }
}

async function getTenantAccessToken(
  fetchFn: typeof fetch = fetch,
): Promise<{ token: string | null; errorZh?: string }> {
  const appId = process.env.FEISHU_APP_ID?.trim();
  const appSecret = process.env.FEISHU_APP_SECRET?.trim();
  if (!appId || !appSecret) {
    return { token: null, errorZh: '未配置 FEISHU_APP_ID / FEISHU_APP_SECRET' };
  }

  if (cachedTenantToken && cachedTenantToken.expiresAtMs > Date.now() + 300_000) {
    return { token: cachedTenantToken.token };
  }

  const resp = await fetchFn('https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal', {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ app_id: appId, app_secret: appSecret }),
  });
  const data = (await resp.json().catch(() => ({}))) as {
    code?: number;
    msg?: string;
    tenant_access_token?: string;
    expire?: number;
  };
  if (!resp.ok || data.code !== 0 || !data.tenant_access_token) {
    return {
      token: null,
      errorZh: `飞书应用鉴权受限（code ${data.code ?? resp.status}${data.msg ? `: ${data.msg}` : ''}）`,
    };
  }
  cachedTenantToken = {
    token: data.tenant_access_token,
    expiresAtMs: Date.now() + (data.expire ?? 7200) * 1000,
  };
  return { token: cachedTenantToken.token };
}

async function replyFeishuMessageCard(
  messageId: string,
  card: Record<string, unknown>,
  fetchFn: typeof fetch = fetch,
): Promise<{ delivered: boolean; noteZh: string }> {
  const auth = await getTenantAccessToken(fetchFn);
  if (auth.token) {
    const resp = await fetchFn(
      `https://open.feishu.cn/open-apis/im/v1/messages/${encodeURIComponent(messageId)}/reply`,
      {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(8000),
        headers: {
          Authorization: `Bearer ${auth.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          msg_type: 'interactive',
          content: JSON.stringify(card),
        }),
      },
    );
    const data = (await resp.json().catch(() => ({}))) as { code?: number; msg?: string };
    if (resp.ok && data.code === 0) {
      return { delivered: true, noteZh: '已自动回复飞书互动卡片' };
    }
    const appErr = `飞书回信失败（${data.msg || resp.status}）`;
    if (isValidFeishuWebhookUrl(process.env.FEISHU_BOT_WEBHOOK_URL?.trim() ?? '')) {
      const fb = await pushCardToFeishuWebhook(card, { fetchImpl: fetchFn });
      if (fb.ok) {
        return { delivered: true, noteZh: `${appErr}，已自动改由群自定义机器人 Webhook 回发卡片` };
      }
    }
    return { delivered: false, noteZh: appErr };
  }

  // Fallback for personal / Doubao-linked Feishu tenants where tenant_access_token returns 21001:
  // if a default group custom bot webhook is configured, still deliver the reply card into the group.
  if (isValidFeishuWebhookUrl(process.env.FEISHU_BOT_WEBHOOK_URL?.trim() ?? '')) {
    const fb = await pushCardToFeishuWebhook(card, { fetchImpl: fetchFn });
    if (fb.ok) {
      return {
        delivered: true,
        noteZh: `${auth.errorZh ?? '应用令牌不可用'}，已自动通过群自定义机器人 Webhook 回发卡片`,
      };
    }
    return {
      delivered: false,
      noteZh: `${auth.errorZh ?? '应用令牌不可用'}；Webhook 回落亦失败（${fb.message}）`,
    };
  }

  return {
    delivered: false,
    noteZh: `${auth.errorZh ?? '未配置应用令牌'}，已完成本地答复记录`,
  };
}

export interface FeishuEventResult {
  readonly status: number;
  readonly body: Record<string, unknown>;
  readonly backgroundPromise?: Promise<void>;
}

/**
 * Handles Feishu Event Subscription v2.0 webhooks:
 * - Decrypts AES-256-CBC payload when FEISHU_ENCRYPT_KEY is set
 * - Verifies FEISHU_VERIFICATION_TOKEN when configured
 * - Responds synchronously to `url_verification` challenge
 * - Deduplicates `im.message.receive_v1` by event_id and replies asynchronously with a gated concierge card
 */
export function handleFeishuEventWebhook(
  rawBody: Record<string, unknown>,
  options: { readonly fetchImpl?: typeof fetch; readonly awaitReply?: boolean } = {},
): FeishuEventResult {
  let payload = rawBody;
  if (typeof rawBody.encrypt === 'string') {
    const encryptKey = process.env.FEISHU_ENCRYPT_KEY?.trim();
    if (!encryptKey) {
      return { status: 400, body: { error: '收到加密事件但服务端未配置 FEISHU_ENCRYPT_KEY' } };
    }
    try {
      payload = decryptFeishuEventPayload(rawBody.encrypt, encryptKey);
    } catch {
      return { status: 400, body: { error: '飞书加密事件解密失败，请核对 FEISHU_ENCRYPT_KEY' } };
    }
  }

  const header = (payload.header && typeof payload.header === 'object' ? payload.header : {}) as Record<string, unknown>;
  const expectedToken = process.env.FEISHU_VERIFICATION_TOKEN?.trim();
  if (expectedToken) {
    const incomingToken = String(header.token ?? payload.token ?? '');
    if (!incomingToken || !safeTokenEquals(expectedToken, incomingToken)) {
      return { status: 403, body: { error: '飞书 Verification Token 校验失败' } };
    }
  }

  // 1. URL Verification handshake
  if (payload.type === 'url_verification' && typeof payload.challenge === 'string') {
    return { status: 200, body: { challenge: payload.challenge } };
  }

  // 2. Event Subscription v2.0 message receive
  const eventType = String(header.event_type ?? '');
  const eventId = String(header.event_id ?? '');
  if (eventType !== 'im.message.receive_v1') {
    return { status: 200, body: { ok: true, ignored: true, eventType } };
  }

  if (eventId) {
    if (processedEvents.has(eventId)) {
      return { status: 200, body: { ok: true, deduplicated: true, eventId } };
    }
    processedEvents.set(eventId, Date.now());
    if (processedEvents.size > MAX_EVENT_CACHE) {
      const oldestKey = processedEvents.keys().next().value;
      if (oldestKey) processedEvents.delete(oldestKey);
    }
  }

  const event = (payload.event && typeof payload.event === 'object' ? payload.event : {}) as Record<string, unknown>;
  const sender = (event.sender && typeof event.sender === 'object' ? event.sender : {}) as Record<string, unknown>;
  if (sender.sender_type === 'app') {
    return { status: 200, body: { ok: true, ignored: 'self_message' } };
  }

  const message = (event.message && typeof event.message === 'object' ? event.message : {}) as Record<string, unknown>;
  const messageId = typeof message.message_id === 'string' ? message.message_id : '';
  const messageType = typeof message.message_type === 'string' ? message.message_type : '';
  if (!messageId || messageType !== 'text' || typeof message.content !== 'string') {
    return { status: 200, body: { ok: true, ignored: 'non_text_message' } };
  }

  let rawText = '';
  try {
    const contentObj = JSON.parse(message.content) as { text?: string };
    rawText = stripFeishuMentions(contentObj.text ?? '');
  } catch {
    return { status: 200, body: { ok: true, ignored: 'invalid_content_json' } };
  }
  if (!rawText) {
    return { status: 200, body: { ok: true, ignored: 'empty_text' } };
  }

  const market = inferMarketFromQuestion(rawText, 'CN');
  const ctx = getDefaultConciergeContext(market);

  const backgroundPromise = (async () => {
    try {
      const answer = await answerConciergeWithOpenDev(rawText, ctx, { fetchImpl: options.fetchImpl });
      let card = buildFeishuConciergeCard(rawText, market, answer);
      if (answer.handoffRequest?.triggered) {
        const session = createHandoffSession({
          source: 'FEISHU',
          market,
          sku: ctx.activeMaster.sku,
          skuNameZh: ctx.activeMaster.designNameZh,
          triggerQuestion: rawText,
          reasonZh: answer.handoffRequest.reasonZh,
          primarySeat: answer.handoffRequest.primarySeat,
          recommendedSeats: answer.handoffRequest.recommendedSeats,
          feishuNotified: true,
        });
        card = buildFeishuHandoffAlertCard(session);
      }
      const replyRes = await replyFeishuMessageCard(messageId, card, options.fetchImpl);
      recordFeishuActivity({
        id: eventId || `EV-${Date.now()}`,
        timestamp: new Date().toISOString().slice(11, 19),
        direction: 'INBOUND_EVENT',
        market,
        question: rawText,
        answerPreview: answer.answerText.slice(0, 140),
        gatePassed: answer.gateCheck.passed,
        source: answer.source,
        delivered: replyRes.delivered,
        noteZh: replyRes.noteZh,
      });
    } catch (err) {
      recordFeishuActivity({
        id: eventId || `EV-${Date.now()}`,
        timestamp: new Date().toISOString().slice(11, 19),
        direction: 'INBOUND_EVENT',
        market,
        question: rawText,
        answerPreview: '处理异常',
        gatePassed: false,
        source: 'deterministic-local',
        delivered: false,
        noteZh: err instanceof Error ? err.message : '未知处理错误',
      });
    }
  })();

  return {
    status: 200,
    body: { ok: true, accepted: true, eventId, market },
    backgroundPromise,
  };
}
