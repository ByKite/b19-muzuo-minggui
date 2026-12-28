import {
  gateConciergeReplyText,
  MARKET_META,
} from '../src/shared/engine';
import {
  SEAT_DIRECTORY,
  type HandoffEventPayload,
  type HandoffMessage,
  type HandoffMessageChannel,
  type HandoffMessageGate,
  type HandoffSeatParticipant,
  type HandoffSession,
} from '../src/shared/handoffTypes';
import type { Market, Role } from '../src/shared/types';
import { getDefaultConciergeContext } from './conciergeService';

type HandoffListener = (event: HandoffEventPayload) => void;

const MAX_SESSIONS = 40;
const sessions: HandoffSession[] = [];
const listeners = new Set<HandoffListener>();
let sessionSeq = 101;
let msgSeq = 1;

function nowClock(): string {
  return new Date().toLocaleTimeString('zh-CN', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    timeZone: 'Asia/Shanghai',
  });
}

function broadcast(event: HandoffEventPayload): void {
  for (const listener of listeners) {
    try {
      listener(event);
    } catch {
      // Ignore individual subscriber errors
    }
  }
}

export function resetHandoffStoreForTest(): void {
  sessions.length = 0;
  listeners.clear();
  sessionSeq = 101;
  msgSeq = 1;
}

export function subscribeHandoffEvents(listener: HandoffListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function listHandoffSessions(): readonly HandoffSession[] {
  return [...sessions];
}

export function getHandoffSession(sessionId: string): HandoffSession | null {
  return sessions.find((s) => s.sessionId === sessionId) ?? null;
}

export interface CreateHandoffSessionInput {
  readonly source: 'WEB' | 'FEISHU';
  readonly market: Market;
  readonly sku?: string;
  readonly skuNameZh?: string;
  readonly fitSummaryZh?: string;
  readonly customerLabelZh?: string;
  readonly triggerQuestion: string;
  readonly reasonZh?: string;
  readonly primarySeat?: Role;
  readonly recommendedSeats?: readonly Role[];
  readonly initialSeats?: readonly Role[];
  readonly priorHistory?: readonly { readonly role: 'user' | 'assistant'; readonly text: string }[];
  readonly feishuNotified?: boolean;
}

export function createHandoffSession(input: CreateHandoffSessionInput): HandoffSession {
  const ts = nowClock();
  const id = `HO-${sessionSeq++}`;
  const primarySeat: Role = input.primarySeat ?? 'CS';
  const recommendedSeats = Array.from(
    new Set<Role>([primarySeat, ...(input.recommendedSeats ?? ['CS', 'DESIGNER', 'LOGISTICS'])]),
  );
  const autoJoinedRoles = Array.from(new Set<Role>(input.initialSeats ?? [primarySeat]));
  const seats: HandoffSeatParticipant[] = autoJoinedRoles.map((role) => {
    const profile = SEAT_DIRECTORY[role];
    return {
      role,
      agentNameZh: profile.agentNameZh,
      seatLabelZh: profile.seatLabelZh,
      isPrimary: role === primarySeat,
      joinedAt: ts,
      online: true,
    };
  });

  const messages: HandoffMessage[] = [
    {
      id: `HM-${msgSeq++}`,
      timestamp: ts,
      senderKind: 'SYSTEM',
      senderNameZh: '多席路由引擎',
      channel: 'SYSTEM',
      text: `客户通过 ${input.source === 'FEISHU' ? '飞书群' : 'Web 展厅'} 发起转人工，已接入主接待【${SEAT_DIRECTORY[primarySeat].seatLabelZh}】，推荐协同席位：${recommendedSeats.map((r) => SEAT_DIRECTORY[r].seatLabelZh).join(' / ')}。`,
    },
  ];

  // Attach concise recent AI history context (last 2 turns) so customer does not repeat themselves
  const recentHistory = (input.priorHistory ?? []).slice(-2);
  if (recentHistory.length > 0) {
    const recap = recentHistory
      .map((h) => `${h.role === 'user' ? '客户' : 'AI 导购'}：${h.text.slice(0, 140)}`)
      .join('\n');
    messages.push({
      id: `HM-${msgSeq++}`,
      timestamp: ts,
      senderKind: 'SYSTEM',
      senderNameZh: '上下文带入',
      channel: 'INTERNAL_WHISPER',
      text: `转接前 AI 对话摘要（仅坐席可见）：\n${recap}`,
    });
  }

  messages.push({
    id: `HM-${msgSeq++}`,
    timestamp: ts,
    senderKind: 'CUSTOMER',
    senderNameZh: input.customerLabelZh?.trim() || (input.source === 'FEISHU' ? '飞书群客户' : 'Web 展厅访客'),
    channel: 'PUBLIC',
    text: input.triggerQuestion.trim(),
  });

  const session: HandoffSession = {
    sessionId: id,
    status: 'ACTIVE',
    source: input.source,
    createdAt: ts,
    updatedAt: ts,
    customerLabelZh: input.customerLabelZh?.trim() || (input.source === 'FEISHU' ? '飞书群客户' : 'Web 展厅访客'),
    market: input.market,
    sku: input.sku?.trim() || 'MY-DT-140',
    skuNameZh: input.skuNameZh?.trim() || '沐野「净」橡木贴面餐桌 140',
    fitSummaryZh: input.fitSummaryZh,
    triggerQuestion: input.triggerQuestion.trim(),
    reasonZh: input.reasonZh?.trim() || `客户请求转人工：${input.triggerQuestion.trim().slice(0, 60)}`,
    recommendedSeats,
    seats,
    messages,
    feishuNotified: Boolean(input.feishuNotified),
  };

  sessions.unshift(session);
  if (sessions.length > MAX_SESSIONS) {
    sessions.length = MAX_SESSIONS;
  }

  broadcast({
    type: 'SESSION_CREATED',
    session,
    timestamp: new Date().toISOString(),
  });

  return session;
}

function replaceSession(next: HandoffSession): HandoffSession {
  const idx = sessions.findIndex((s) => s.sessionId === next.sessionId);
  if (idx >= 0) {
    sessions[idx] = next;
  } else {
    sessions.unshift(next);
  }
  broadcast({
    type: 'SESSION_UPDATED',
    session: next,
    timestamp: new Date().toISOString(),
  });
  return next;
}

export function updateHandoffSeat(
  sessionId: string,
  params: {
    readonly role: Role;
    readonly action: 'JOIN' | 'LEAVE' | 'SET_PRIMARY';
    readonly agentNameZh?: string;
    readonly invitedByRole?: Role;
  },
): HandoffSession | null {
  const current = getHandoffSession(sessionId);
  if (!current) return null;

  const ts = nowClock();
  const profile = SEAT_DIRECTORY[params.role];
  const resolvedName = params.agentNameZh?.trim() || profile.agentNameZh;
  let nextSeats = [...current.seats];
  let sysText = '';

  const displaySeat = (label: string, name: string) => (name && name !== label ? `${label}（${name}）` : label);

  if (params.action === 'JOIN') {
    const existing = nextSeats.find((s) => s.role === params.role);
    if (existing) {
      nextSeats = nextSeats.map((s) =>
        s.role === params.role ? { ...s, online: true, agentNameZh: resolvedName } : s,
      );
      sysText = `${displaySeat(profile.seatLabelZh, resolvedName)}已回到多席对话。`;
    } else {
      nextSeats.push({
        role: params.role,
        agentNameZh: resolvedName,
        seatLabelZh: profile.seatLabelZh,
        isPrimary: nextSeats.length === 0,
        joinedAt: ts,
        online: true,
      });
      const inviter = params.invitedByRole ? `由${SEAT_DIRECTORY[params.invitedByRole].seatLabelZh}邀请，` : '';
      sysText = `${inviter}${displaySeat(profile.seatLabelZh, resolvedName)}已加入多席协同。`;
    }
  } else if (params.action === 'LEAVE') {
    if (nextSeats.length <= 1) {
      // Keep at least one seat in active collaboration
      return current;
    }
    const wasPrimary = nextSeats.find((s) => s.role === params.role)?.isPrimary ?? false;
    nextSeats = nextSeats.filter((s) => s.role !== params.role);
    if (wasPrimary && nextSeats.length > 0) {
      nextSeats[0] = { ...nextSeats[0]!, isPrimary: true };
    }
    sysText = `${displaySeat(profile.seatLabelZh, resolvedName)}已退出本会话协助。`;
  } else if (params.action === 'SET_PRIMARY') {
    const exists = nextSeats.some((s) => s.role === params.role);
    if (!exists) {
      nextSeats.push({
        role: params.role,
        agentNameZh: resolvedName,
        seatLabelZh: profile.seatLabelZh,
        isPrimary: true,
        joinedAt: ts,
        online: true,
      });
    }
    nextSeats = nextSeats.map((s) => ({
      ...s,
      isPrimary: s.role === params.role,
      online: s.role === params.role ? true : s.online,
    }));
    sysText = `主接待席位已移交至${displaySeat(profile.seatLabelZh, resolvedName)}。`;
  }

  const nextMessages: HandoffMessage[] = [
    ...current.messages,
    {
      id: `HM-${msgSeq++}`,
      timestamp: ts,
      senderKind: 'SYSTEM',
      senderNameZh: '多席协同',
      channel: 'SYSTEM',
      text: sysText,
    },
  ];

  return replaceSession({
    ...current,
    status: current.status === 'RESOLVED' ? 'ACTIVE' : current.status,
    updatedAt: ts,
    seats: nextSeats,
    messages: nextMessages,
  });
}

export function evaluateSeatReplyGate(
  text: string,
  market: Market,
  sku: string,
): HandoffMessageGate {
  const ctx = getDefaultConciergeContext(market);
  const gated = gateConciergeReplyText(text, text, ctx, {
    includesOtherCatalogProducts: sku !== ctx.activeMaster.sku || /\bA-[A-Z]{2,3}-\d{3}\b/.test(text),
  });
  const violated = gated.gateCheck.rewritten || gated.gateCheck.blockedRuleTags.length > 0;
  return {
    passed: !violated,
    blockedRuleTags: gated.gateCheck.blockedRuleTags,
    noteZh: gated.gateCheck.noteZh,
  };
}

export function appendHandoffMessage(
  sessionId: string,
  params: {
    readonly senderKind: 'CUSTOMER' | 'SEAT';
    readonly senderRole?: Role;
    readonly senderNameZh?: string;
    readonly channel?: HandoffMessageChannel;
    readonly text: string;
    readonly enforceGate?: boolean;
  },
): { ok: true; session: HandoffSession; message: HandoffMessage } | { ok: false; status: number; error: string; gateCheck?: HandoffMessageGate } {
  const current = getHandoffSession(sessionId);
  if (!current) {
    return { ok: false, status: 404, error: '未找到该人工协助会话' };
  }
  const cleanText = params.text.trim();
  if (!cleanText) {
    return { ok: false, status: 400, error: '消息内容不能为空' };
  }

  const ts = nowClock();
  let nextSeats = [...current.seats];
  let extraSystemMessages: HandoffMessage[] = [];
  let senderNameZh = params.senderNameZh?.trim() || current.customerLabelZh;
  let channel: HandoffMessageChannel = params.senderKind === 'CUSTOMER' ? 'PUBLIC' : (params.channel ?? 'PUBLIC');
  let gateCheck: HandoffMessageGate | undefined;

  if (params.senderKind === 'SEAT') {
    const role: Role = params.senderRole ?? 'CS';
    const profile = SEAT_DIRECTORY[role];
    senderNameZh = params.senderNameZh?.trim() || profile.seatLabelZh;

    if (channel === 'PUBLIC') {
      gateCheck = evaluateSeatReplyGate(cleanText, current.market, current.sku);
      if (params.enforceGate !== false && !gateCheck.passed) {
        return {
          ok: false,
          status: 422,
          error: `对外回复触发合规红线（${gateCheck.blockedRuleTags.join(' / ')}）：严禁把贴面说成纯实木或在未核实区承诺包邮/免费安装。请修改措辞或改发「席间内部协同」。`,
          gateCheck,
        };
      }
    }

    if (!nextSeats.some((s) => s.role === role)) {
      nextSeats.push({
        role,
        agentNameZh: profile.agentNameZh,
        seatLabelZh: profile.seatLabelZh,
        isPrimary: nextSeats.length === 0,
        joinedAt: ts,
        online: true,
      });
      extraSystemMessages = [
        {
          id: `HM-${msgSeq++}`,
          timestamp: ts,
          senderKind: 'SYSTEM',
          senderNameZh: '多席协同',
          channel: 'SYSTEM',
          text: `${profile.seatLabelZh}已自动加入并回复。`,
        },
      ];
    }
  } else {
    channel = 'PUBLIC';
  }

  const newMessage: HandoffMessage = {
    id: `HM-${msgSeq++}`,
    timestamp: ts,
    senderKind: params.senderKind,
    senderRole: params.senderKind === 'SEAT' ? (params.senderRole ?? 'CS') : undefined,
    senderNameZh,
    channel,
    text: cleanText,
    gateCheck,
  };

  const updated = replaceSession({
    ...current,
    status: current.status === 'RESOLVED' ? 'ACTIVE' : current.status,
    updatedAt: ts,
    seats: nextSeats,
    messages: [...current.messages, ...extraSystemMessages, newMessage],
  });

  return { ok: true, session: updated, message: newMessage };
}

export function updateHandoffSessionMeta(
  sessionId: string,
  patch: { readonly status?: 'WAITING' | 'ACTIVE' | 'RESOLVED'; readonly feishuNotified?: boolean },
): HandoffSession | null {
  const current = getHandoffSession(sessionId);
  if (!current) return null;
  const ts = nowClock();
  const extraMsgs: HandoffMessage[] = [];
  if (patch.status && patch.status !== current.status) {
    extraMsgs.push({
      id: `HM-${msgSeq++}`,
      timestamp: ts,
      senderKind: 'SYSTEM',
      senderNameZh: '会话状态',
      channel: 'SYSTEM',
      text: patch.status === 'RESOLVED' ? '本轮多席人工协助已标记办结。' : '会话已重新开启，多席可继续协同。',
    });
  }
  return replaceSession({
    ...current,
    status: patch.status ?? current.status,
    feishuNotified: patch.feishuNotified ?? current.feishuNotified,
    updatedAt: ts,
    messages: [...current.messages, ...extraMsgs],
  });
}

export function buildFeishuHandoffAlertCard(
  session: HandoffSession,
  publicBaseUrl = (process.env.PUBLIC_BASE_URL?.trim() || 'https://b19.thecode.blog').replace(/\/+$/, ''),
): Record<string, unknown> {
  const seatSummary = session.seats
    .map((s) => `${s.seatLabelZh}${s.isPrimary ? '（主接待）' : ''}`)
    .join('、');
  const recentPublic = session.messages
    .filter((m) => m.channel === 'PUBLIC')
    .slice(-4)
    .map((m) => `• **${m.senderNameZh}**（${m.timestamp}）：${m.text.slice(0, 120)}`)
    .join('\n');

  return {
    config: { wide_screen_mode: true },
    header: {
      template: session.status === 'RESOLVED' ? 'green' : 'orange',
      title: {
        tag: 'plain_text',
        content: `木作明规 · 客户转人工多席协作（${session.sessionId} · ${MARKET_META[session.market].labelZh}）`,
      },
    },
    elements: [
      {
        tag: 'markdown',
        content: [
          `**触发来源**：${session.source === 'FEISHU' ? '飞书群' : 'Web 展厅'}｜**关注款号**：\`${session.sku}\`（${session.skuNameZh}）`,
          session.fitSummaryZh ? `**入户预检**：${session.fitSummaryZh}` : '',
          `**在线坐席（${session.seats.length} 席）**：${seatSummary}`,
          `**推荐拉入**：${session.recommendedSeats.map((r) => SEAT_DIRECTORY[r].seatLabelZh).join(' + ')}`,
        ]
          .filter(Boolean)
          .join('\n'),
      },
      { tag: 'hr' },
      {
        tag: 'markdown',
        content: `**近期对话记录**\n${recentPublic || session.triggerQuestion}`,
      },
      {
        tag: 'action',
        actions: [
          {
            tag: 'button',
            text: { tag: 'plain_text', content: '进入 Web 多席对话框协助' },
            type: 'primary',
            url: `${publicBaseUrl}/?handoff=${encodeURIComponent(session.sessionId)}`,
          },
        ],
      },
    ],
  };
}
