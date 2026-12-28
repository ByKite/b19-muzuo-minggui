import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import {
  AlertTriangle,
  Check,
  Copy,
  Headphones,
  Link2,
  Loader2,
  Lock,
  MessageSquare,
  Radio,
  Send,
  ShieldCheck,
  User,
  UserMinus,
  UserPlus,
  Users,
  Webhook,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  SEAT_DIRECTORY,
  SEAT_ORDER,
  SEAT_QUICK_REPLIES,
  type HandoffSession,
} from '../../shared/handoffTypes';
import type { Market, Role } from '../../shared/types';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { SegmentedControl } from './ui/segmented-control';

const MARKET_LABEL: Record<Market, string> = {
  CN: '中国站',
  SG: '新加坡',
  TH: '泰国',
  MY: '马来西亚',
};

interface HumanHandoffModalProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly sessions: readonly HandoffSession[];
  readonly activeSessionId: string | null;
  readonly onSelectSessionId: (sessionId: string) => void;
  readonly streamConnected: boolean;
  readonly feishuWebhookUrl: string;
  readonly feishuWebhookSecret: string;
  readonly onUpsertSession: (session: HandoffSession) => void;
}

export const HumanHandoffModal: React.FC<HumanHandoffModalProps> = ({
  open,
  onOpenChange,
  sessions,
  activeSessionId,
  onSelectSessionId,
  streamConnected,
  feishuWebhookUrl,
  feishuWebhookSecret,
  onUpsertSession,
}) => {
  const activeSession = useMemo(
    () => sessions.find((s) => s.sessionId === activeSessionId) ?? sessions[0] ?? null,
    [sessions, activeSessionId],
  );

  const [perspective, setPerspective] = useState<'AGENT' | 'CUSTOMER'>('AGENT');
  const [activeSeatRole, setActiveSeatRole] = useState<Role>('CS');
  const [replyChannel, setReplyChannel] = useState<'PUBLIC' | 'INTERNAL_WHISPER'>('PUBLIC');
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [seatBusyRole, setSeatBusyRole] = useState<Role | null>(null);
  const [pushingFeishu, setPushingFeishu] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [mobileSeatsExpanded, setMobileSeatsExpanded] = useState(false);
  const [gateError, setGateError] = useState<{ text: string; tags: readonly string[] } | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);

  // Sync active speaking seat to primary seat when switching session
  useEffect(() => {
    if (!activeSession) return;
    const stillJoined = activeSession.seats.some((s) => s.role === activeSeatRole);
    if (!stillJoined) {
      const primary = activeSession.seats.find((s) => s.isPrimary) ?? activeSession.seats[0];
      if (primary) setActiveSeatRole(primary.role);
    }
    setGateError(null);
  }, [activeSession?.sessionId, activeSession?.seats.length]);

  useEffect(() => {
    if (!open || !activeSession) return;
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [open, activeSession?.messages.length, perspective]);

  const visibleMessages = useMemo(() => {
    if (!activeSession) return [];
    if (perspective === 'CUSTOMER') {
      return activeSession.messages.filter((m) => m.channel !== 'INTERNAL_WHISPER');
    }
    return activeSession.messages;
  }, [activeSession, perspective]);

  const joinedRoles = useMemo(
    () => new Set(activeSession?.seats.map((s) => s.role) ?? []),
    [activeSession?.seats],
  );

  const handleSeatAction = async (
    role: Role,
    action: 'JOIN' | 'LEAVE' | 'SET_PRIMARY',
  ) => {
    if (!activeSession || seatBusyRole) return;
    setSeatBusyRole(role);
    try {
      const resp = await fetch(`/api/handoff/sessions/${encodeURIComponent(activeSession.sessionId)}/seats`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          role,
          action,
          invitedByRole: action === 'JOIN' ? activeSeatRole : undefined,
        }),
      });
      const data = (await resp.json().catch(() => null)) as { session?: HandoffSession; error?: string } | null;
      if (!resp.ok || !data?.session) {
        toast(data?.error || '坐席协同更新失败');
        return;
      }
      onUpsertSession(data.session);
      if (action === 'JOIN' || action === 'SET_PRIMARY') {
        setActiveSeatRole(role);
      }
      const label = SEAT_DIRECTORY[role].seatLabelZh;
      toast(
        action === 'JOIN'
          ? `已拉入${label}同席协助`
          : action === 'SET_PRIMARY'
            ? `已将主接待席位交接给${label}`
            : `${label}已退出当前协助`,
      );
    } catch {
      toast('网络连接失败，请稍后重试');
    } finally {
      setSeatBusyRole(null);
    }
  };

  const handleSend = async (overrideText?: string, overrideChannel?: 'PUBLIC' | 'INTERNAL_WHISPER') => {
    if (!activeSession || sending) return;
    const text = (overrideText ?? draft).trim();
    if (!text) return;
    const channel = perspective === 'CUSTOMER' ? 'PUBLIC' : (overrideChannel ?? replyChannel);
    setSending(true);
    setGateError(null);

    try {
      const resp = await fetch(`/api/handoff/sessions/${encodeURIComponent(activeSession.sessionId)}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          senderKind: perspective === 'CUSTOMER' ? 'CUSTOMER' : 'SEAT',
          senderRole: perspective === 'CUSTOMER' ? undefined : activeSeatRole,
          channel,
          text,
          enforceGate: true,
        }),
      });
      const data = (await resp.json().catch(() => null)) as {
        session?: HandoffSession;
        error?: string;
        gateCheck?: { blockedRuleTags?: readonly string[] };
      } | null;

      if (resp.status === 422 && data?.error) {
        setGateError({
          text: data.error,
          tags: data.gateCheck?.blockedRuleTags ?? [],
        });
        toast('合规门禁已拦截违规承诺，请修改措辞或改发席间悄悄话');
        return;
      }
      if (!resp.ok || !data?.session) {
        toast(data?.error || '发送失败');
        return;
      }
      onUpsertSession(data.session);
      if (!overrideText) {
        setDraft((prev) => (prev.trim() === text ? '' : prev));
      }
    } catch {
      toast('网络异常，消息未送达');
    } finally {
      setSending(false);
    }
  };

  const handleToggleStatus = async () => {
    if (!activeSession) return;
    const nextStatus = activeSession.status === 'RESOLVED' ? 'ACTIVE' : 'RESOLVED';
    try {
      const resp = await fetch(`/api/handoff/sessions/${encodeURIComponent(activeSession.sessionId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus }),
      });
      const data = (await resp.json().catch(() => null)) as { session?: HandoffSession } | null;
      if (resp.ok && data?.session) {
        onUpsertSession(data.session);
        toast(nextStatus === 'RESOLVED' ? `会话 ${activeSession.sessionId} 已标记办结` : `会话 ${activeSession.sessionId} 已重新开启`);
      }
    } catch {
      toast('更新会话状态失败');
    }
  };

  const handlePushToFeishu = async () => {
    if (!activeSession || pushingFeishu) return;
    setPushingFeishu(true);
    try {
      const resp = await fetch(`/api/handoff/sessions/${encodeURIComponent(activeSession.sessionId)}/push-feishu`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          webhookUrl: feishuWebhookUrl.trim() || undefined,
          webhookSecret: feishuWebhookSecret.trim() || undefined,
        }),
      });
      const data = (await resp.json().catch(() => null)) as { ok?: boolean; message?: string } | null;
      if (!resp.ok || !data?.ok) {
        toast(data?.message || '推送飞书协同失败，请检查 Webhook 配置');
        return;
      }
      onUpsertSession({ ...activeSession, feishuNotified: true });
      toast('已将当前多席对话摘要与直达链接推送至飞书群');
    } catch {
      toast('飞书协同推送网络异常');
    } finally {
      setPushingFeishu(false);
    }
  };

  const handleCopyShareLink = async () => {
    if (!activeSession) return;
    const url = `${window.location.origin}/?handoff=${encodeURIComponent(activeSession.sessionId)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      toast('已复制多席协同直达链接，其他同事打开即可加入同一对话');
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      toast(`协同链接：${url}`);
    }
  };

  const activeSeatProfile = SEAT_DIRECTORY[activeSeatRole];
  const quickReplies =
    perspective === 'CUSTOMER'
      ? [
          {
            label: '追问桌腿用材',
            text: '请问 MY-DT-140 桌腿到底是不是实木？我要确认后再下单。',
            channel: 'PUBLIC' as const,
          },
          {
            label: '补充电梯净宽 82 cm',
            text: '我刚重测了电梯门最窄 82 cm，拆腿 2 箱能不能顺利进梯？',
            channel: 'PUBLIC' as const,
          },
        ]
      : SEAT_QUICK_REPLIES[activeSeatRole];

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-[#1F211C]/42 backdrop-blur-[2px]" />
        <DialogPrimitive.Content
          aria-describedby="handoff-dialog-desc"
          className="fixed left-1/2 top-1/2 z-50 flex h-[min(92dvh,740px)] w-[min(96vw,980px)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-[var(--radius-modal)] border border-[#D6D0C3] bg-[#FFFDF7] text-[#1F211C] shadow-[var(--shadow-popover)] focus:outline-none"
        >
          {/* Header */}
          <div className="shrink-0 border-b border-[#E5DFD2] bg-[#F8F5EE] px-4 py-3 sm:px-5">
            <div className="flex items-start justify-between gap-3 md:items-center">
              <div className="flex min-w-0 flex-1 items-center gap-2.5">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-[#23533A] text-[#FAF8F4]">
                  <Headphones className="h-4 w-4" aria-hidden="true" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <DialogPrimitive.Title className="font-serif-muye truncate text-[15.5px] font-semibold text-[#1F211C] sm:text-[16px]">
                      人工多席协助对话框
                    </DialogPrimitive.Title>
                    {activeSession && (
                      <Badge tone={activeSession.status === 'RESOLVED' ? 'neutral' : 'pass'}>
                        {activeSession.sessionId} · {activeSession.status === 'RESOLVED' ? '已办结' : `${activeSession.seats.length} 席在线`}
                      </Badge>
                    )}
                    <span className="hidden items-center gap-1 rounded-full border border-[#D6D0C3] bg-[#FFFDF7] px-2 py-0.5 text-[11px] text-[#5C5E55] xl:inline-flex">
                      <Radio
                        className={`h-3 w-3 ${streamConnected ? 'text-[#23533A]' : 'text-[#8E8A80]'}`}
                        aria-hidden="true"
                      />
                      {streamConnected ? '多席实时同步' : '本地同步'}
                    </span>
                  </div>
                  <DialogPrimitive.Description id="handoff-dialog-desc" className="truncate text-[11.5px] text-[#5C5E55] sm:text-[12px]">
                    客服、设计师、物流、运营同席协作 · 对外回复自动过防伪与运费门禁
                  </DialogPrimitive.Description>
                </div>
              </div>

              {/* Desktop inline controls (>=768px) */}
              <div className="hidden shrink-0 items-center gap-2 md:flex">
                <div className="w-[192px]">
                  <SegmentedControl
                    ariaLabel="切换查看视角"
                    size="sm"
                    fullWidth
                    value={perspective}
                    onValueChange={(v) => {
                      const next = v as 'AGENT' | 'CUSTOMER';
                      setPerspective(next);
                      if (gateError) {
                        setGateError(null);
                        setDraft('');
                      }
                    }}
                    options={[
                      { value: 'AGENT', label: '多席工作台' },
                      { value: 'CUSTOMER', label: '客户视角' },
                    ]}
                  />
                </div>
                {activeSession && (
                  <>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={handlePushToFeishu}
                      disabled={pushingFeishu}
                      className="gap-1 whitespace-nowrap"
                    >
                      {pushingFeishu ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Webhook className="h-3.5 w-3.5 text-[#23533A]" aria-hidden="true" />
                      )}
                      <span>{activeSession.feishuNotified ? '再推飞书' : '推飞书协同'}</span>
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={handleToggleStatus}
                      className="whitespace-nowrap text-[12px]"
                    >
                      {activeSession.status === 'RESOLVED' ? '重开' : '办结'}
                    </Button>
                  </>
                )}
                <DialogPrimitive.Close
                  aria-label="关闭人工协作对话框"
                  className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-[var(--radius-md)] text-[#5C5E55] transition-colors hover:bg-[#E8E3D8] hover:text-[#1F211C]"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </DialogPrimitive.Close>
              </div>

              {/* Mobile top-right close button (<768px) */}
              <DialogPrimitive.Close
                aria-label="关闭人工协作对话框"
                className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-[var(--radius-md)] text-[#5C5E55] transition-colors hover:bg-[#E8E3D8] hover:text-[#1F211C] md:hidden"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </DialogPrimitive.Close>
            </div>

            {/* Mobile second action bar (<768px) */}
            <div className="mt-2.5 flex items-center justify-between gap-2 md:hidden">
              <div className="w-[172px] shrink-0">
                <SegmentedControl
                  ariaLabel="切换查看视角"
                  size="sm"
                  fullWidth
                  value={perspective}
                  onValueChange={(v) => {
                    const next = v as 'AGENT' | 'CUSTOMER';
                    setPerspective(next);
                    if (gateError) {
                      setGateError(null);
                      setDraft('');
                    }
                  }}
                  options={[
                    { value: 'AGENT', label: '多席工作台' },
                    { value: 'CUSTOMER', label: '客户视角' },
                  ]}
                />
              </div>
              {activeSession && (
                <div className="flex items-center gap-1.5">
                  <Button
                    variant="secondary"
                    size="xs"
                    onClick={handlePushToFeishu}
                    disabled={pushingFeishu}
                    className="gap-1 whitespace-nowrap"
                  >
                    {pushingFeishu ? (
                      <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                    ) : (
                      <Webhook className="h-3 w-3 text-[#23533A]" aria-hidden="true" />
                    )}
                    <span>{activeSession.feishuNotified ? '再推飞书' : '推飞书'}</span>
                  </Button>
                  <Button
                    variant="ghost"
                    size="xs"
                    onClick={handleToggleStatus}
                    className="whitespace-nowrap text-[11.5px]"
                  >
                    {activeSession.status === 'RESOLVED' ? '重开' : '办结'}
                  </Button>
                </div>
              )}
            </div>
          </div>

          {!activeSession ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 p-8 text-center">
              <Users className="h-8 w-8 text-[#8E8A80]" aria-hidden="true" />
              <p className="text-[14px] font-medium text-[#1F211C]">当前暂无进行中的人工协助会话</p>
              <p className="max-w-md text-[12.5px] text-[#5C5E55]">
                当客户在「导购客服」或飞书群说出「转人工 / 找设计师 / 找物流」时，本多席对话框会自动弹出并带入商品与入户上下文。
              </p>
            </div>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
              {/* Mobile Compact Multi-Seat Strip (<1024px) */}
              <div className="shrink-0 border-b border-[#E5DFD2] bg-[#FAF7F0] px-3.5 py-2 lg:hidden">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-1.5 overflow-x-auto">
                    {activeSession.seats.map((s) => {
                      const prof = SEAT_DIRECTORY[s.role];
                      const selected = perspective === 'AGENT' && activeSeatRole === s.role;
                      return (
                        <button
                          key={s.role}
                          type="button"
                          onClick={() => {
                            setPerspective('AGENT');
                            setActiveSeatRole(s.role);
                          }}
                          className={`inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 text-[11.5px] font-medium transition-colors ${
                            selected
                              ? 'border-[#1F2A22] bg-[#1F2A22] text-[#FAF8F4]'
                              : prof.badgeClass
                          }`}
                        >
                          <span className={`inline-block size-1.5 rounded-full ${selected ? 'bg-[#8FD1A8]' : prof.dotClass}`} />
                          <span>{prof.shortLabelZh}</span>
                        </button>
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    onClick={() => setMobileSeatsExpanded((v) => !v)}
                    className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-[var(--radius-sm)] border border-[#D6D0C3] bg-[#FFFDF7] px-2 py-1 text-[11.5px] font-medium text-[#1F211C]"
                  >
                    <UserPlus className="h-3.5 w-3.5 text-[#7C5D43]" aria-hidden="true" />
                    <span>{mobileSeatsExpanded ? '收起席位' : '拉人协助'}</span>
                  </button>
                </div>

                {mobileSeatsExpanded && (
                  <div className="mt-2 grid grid-cols-2 gap-1.5 border-t border-[#E5DFD2] pt-2">
                    {SEAT_ORDER.map((role) => {
                      const prof = SEAT_DIRECTORY[role];
                      const joined = joinedRoles.has(role);
                      return (
                        <button
                          key={role}
                          type="button"
                          disabled={seatBusyRole === role}
                          onClick={() => {
                            if (joined) {
                              setPerspective('AGENT');
                              setActiveSeatRole(role);
                            } else {
                              void handleSeatAction(role, 'JOIN');
                            }
                          }}
                          className={`flex cursor-pointer items-center justify-between gap-1.5 rounded-[var(--radius-sm)] border px-2 py-1.5 text-left text-[11.5px] ${
                            joined ? 'border-[#23533A]/35 bg-[#EDF4EF] text-[#1F211C]' : 'border-[#DFD9CC] bg-[#FFFDF7] text-[#5C5E55]'
                          }`}
                        >
                          <span className="truncate font-medium">{prof.seatLabelZh}</span>
                          <span className="shrink-0 text-[10.5px] text-[#23533A]">
                            {joined ? '已在线' : '+拉入'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Desktop Multi-Seat & Sessions Sidebar (>=1024px) */}
              <aside className="hidden w-[264px] shrink-0 flex-col border-r border-[#E5DFD2] bg-[#FAF7F0] lg:flex">
                <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-3.5">
                  {/* Session Switcher when multiple handoff requests exist */}
                  {sessions.length > 1 && (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] font-semibold tracking-wider text-[#6E6F66] uppercase">
                        <span>接入队列</span>
                        <span>{sessions.length} 组</span>
                      </div>
                      <div className="space-y-1">
                        {sessions.slice(0, 6).map((s) => {
                          const selected = s.sessionId === activeSession.sessionId;
                          return (
                            <button
                              key={s.sessionId}
                              type="button"
                              onClick={() => onSelectSessionId(s.sessionId)}
                              className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-[var(--radius-md)] border px-2.5 py-2 text-left transition-colors ${
                                selected
                                  ? 'border-[#1F2A22] bg-[#FFFDF7] shadow-xs'
                                  : 'border-transparent bg-transparent hover:border-[#DFD9CC] hover:bg-[#FFFDF7]/60'
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className="font-mono-num text-[11.5px] font-semibold text-[#1F211C]">
                                    {s.sessionId}
                                  </span>
                                  <span className="text-[11px] text-[#6E6F66]">{MARKET_LABEL[s.market]}</span>
                                </div>
                                <p className="truncate text-[11.5px] text-[#5C5E55]">{s.triggerQuestion}</p>
                              </div>
                              <span
                                className={`inline-block size-2 shrink-0 rounded-full ${
                                  s.status === 'RESOLVED' ? 'bg-[#8E8A80]' : 'bg-[#23533A]'
                                }`}
                              />
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Multi-Seat Roster */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-1.5 text-[12px] font-semibold text-[#1F211C]">
                        <Users className="h-3.5 w-3.5 text-[#7C5D43]" aria-hidden="true" />
                        多席协作（{activeSession.seats.length}/4 席）
                      </span>
                      <span className="text-[11px] text-[#6E6F66]">点选切换发言</span>
                    </div>

                    <div className="space-y-2">
                      {SEAT_ORDER.map((role) => {
                        const prof = SEAT_DIRECTORY[role];
                        const seat = activeSession.seats.find((s) => s.role === role);
                        const isRecommended = activeSession.recommendedSeats.includes(role);
                        const isSpeaking = perspective === 'AGENT' && activeSeatRole === role && Boolean(seat);
                        const busyThis = seatBusyRole === role;

                        return (
                          <div
                            key={role}
                            className={`rounded-[var(--radius-md)] border p-2.5 transition-colors ${
                              isSpeaking
                                ? 'border-[#1F2A22] bg-[#FFFDF7] ring-1 ring-[#1F2A22]/15'
                                : seat
                                  ? 'border-[#D9D3C5] bg-[#FFFDF7]'
                                  : 'border-dashed border-[#D6D0C3] bg-[#F5F1E8]/70'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <button
                                type="button"
                                disabled={!seat}
                                onClick={() => {
                                  if (seat) {
                                    setPerspective('AGENT');
                                    setActiveSeatRole(role);
                                  }
                                }}
                                className={`min-w-0 flex-1 text-left ${seat ? 'cursor-pointer' : 'cursor-default'}`}
                              >
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className={`inline-block size-2 rounded-full ${seat ? prof.dotClass : 'bg-[#B9B3A5]'}`} />
                                  <span className="text-[12.5px] font-semibold text-[#1F211C]">
                                    {prof.seatLabelZh}
                                  </span>
                                  {seat?.isPrimary && (
                                    <span className="rounded bg-[#23533A]/12 px-1.5 py-0.5 text-[10px] font-medium text-[#23533A]">
                                      主接待
                                    </span>
                                  )}
                                  {!seat && isRecommended && (
                                    <span className="rounded bg-[#9A5B13]/12 px-1.5 py-0.5 text-[10px] font-medium text-[#9A5B13]">
                                      推荐拉入
                                    </span>
                                  )}
                                </div>
                                <p className="mt-0.5 text-[11px] text-[#5C5E55]">
                                  {prof.dutyZh}
                                </p>
                              </button>
                            </div>

                            <div className="mt-2 flex items-center justify-between gap-1.5 border-t border-[#EFEAE0] pt-1.5">
                              {seat ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setPerspective('AGENT');
                                      setActiveSeatRole(role);
                                    }}
                                    className={`cursor-pointer rounded-[var(--radius-sm)] px-2 py-0.5 text-[11px] font-medium transition-colors ${
                                      isSpeaking
                                        ? 'bg-[#1F2A22] text-[#FAF8F4]'
                                        : 'bg-[#F3EFE4] text-[#1F211C] hover:bg-[#E7E0D0]'
                                    }`}
                                  >
                                    {isSpeaking ? '当前发言席' : '切此席发言'}
                                  </button>
                                  <div className="flex items-center gap-1">
                                    {!seat.isPrimary && (
                                      <button
                                        type="button"
                                        disabled={busyThis}
                                        onClick={() => void handleSeatAction(role, 'SET_PRIMARY')}
                                        className="cursor-pointer rounded px-1.5 py-0.5 text-[10.5px] text-[#5C5E55] hover:bg-[#EDE8DC] hover:text-[#1F211C]"
                                        title="移交为主接待席"
                                      >
                                        转主责
                                      </button>
                                    )}
                                    {activeSession.seats.length > 1 && (
                                      <button
                                        type="button"
                                        disabled={busyThis}
                                        onClick={() => void handleSeatAction(role, 'LEAVE')}
                                        className="inline-flex cursor-pointer items-center rounded p-1 text-[#6E6F66] hover:bg-[#F5E8E7] hover:text-[#B8352B]"
                                        title="退出本会话协作"
                                        aria-label={`移除${prof.seatLabelZh}`}
                                      >
                                        <UserMinus className="h-3 w-3" aria-hidden="true" />
                                      </button>
                                    )}
                                  </div>
                                </>
                              ) : (
                                <button
                                  type="button"
                                  disabled={busyThis}
                                  onClick={() => void handleSeatAction(role, 'JOIN')}
                                  className="inline-flex w-full cursor-pointer items-center justify-center gap-1 rounded-[var(--radius-sm)] border border-[#7C5D43]/40 bg-[#FFFDF7] px-2 py-1 text-[11.5px] font-medium text-[#6B4A2F] transition-colors hover:bg-[#F6EFE6] disabled:opacity-50"
                                >
                                  {busyThis ? (
                                    <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                                  ) : (
                                    <UserPlus className="h-3 w-3" aria-hidden="true" />
                                  )}
                                  <span>拉入同席协助</span>
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Multi-device / Multi-tab Join Link */}
                <div className="shrink-0 border-t border-[#E5DFD2] bg-[#F5F1E8] p-3">
                  <button
                    type="button"
                    onClick={handleCopyShareLink}
                    className="btn-press flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-[var(--radius-md)] border border-[#D6D0C3] bg-[#FFFDF7] px-2.5 py-2 text-[12px] font-medium text-[#1F211C] transition-colors hover:border-[#7C5D43]"
                  >
                    {copiedLink ? (
                      <Check className="h-3.5 w-3.5 text-[#23533A]" aria-hidden="true" />
                    ) : (
                      <Link2 className="h-3.5 w-3.5 text-[#7C5D43]" aria-hidden="true" />
                    )}
                    <span>{copiedLink ? '已复制多端协同链接' : '复制多席直达链接'}</span>
                  </button>
                  <p className="mt-1.5 text-[11px] leading-4 text-[#6E6F66]">
                    第二台设备或同事浏览器打开此链接，可选择不同席位实时加入同一对话。
                  </p>
                </div>
              </aside>

              {/* Right Main Conversation Column */}
              <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-[#FFFDF7]">
                {/* Context Strip */}
                <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#EFEAE0] bg-[#FCFBF7] px-4 py-2 text-[12px]">
                  <div className="flex flex-wrap items-center gap-1.5 text-[#5C5E55]">
                    <Badge tone="neutral">{activeSession.source === 'FEISHU' ? '飞书转入' : 'Web 展厅'}</Badge>
                    <Badge tone="neutral">{MARKET_LABEL[activeSession.market]}</Badge>
                    <span className="font-mono-num font-semibold text-[#1F211C]">{activeSession.sku}</span>
                    <span className="hidden text-[#5C5E55] sm:inline">· {activeSession.skuNameZh}</span>
                    {activeSession.fitSummaryZh && (
                      <span className="text-[11.5px] text-[#7C5D43]">｜{activeSession.fitSummaryZh}</span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyShareLink}
                    className="inline-flex cursor-pointer items-center gap-1 text-[11.5px] text-[#6E6F66] hover:text-[#1F211C] lg:hidden"
                  >
                    <Copy className="h-3 w-3" aria-hidden="true" />
                    <span>协同链接</span>
                  </button>
                </div>

                {/* Messages Stream */}
                <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3.5">
                  {visibleMessages.map((msg) => {
                    if (msg.senderKind === 'SYSTEM' && msg.channel === 'SYSTEM') {
                      return (
                        <div key={msg.id} className="flex justify-center">
                          <div className="rounded-full border border-[#E5DFD2] bg-[#F5F1E8] px-3 py-1 text-center text-[11.5px] text-[#5C5E55]">
                            <span>{msg.text}</span>
                            <span className="ml-1.5 font-mono-num text-[10.5px] text-[#8E8A80]">
                              {msg.timestamp}
                            </span>
                          </div>
                        </div>
                      );
                    }

                    if (msg.channel === 'INTERNAL_WHISPER') {
                      const roleProf = msg.senderRole ? SEAT_DIRECTORY[msg.senderRole] : null;
                      return (
                        <div key={msg.id} className="flex justify-start">
                          <div className="max-w-[90%] rounded-[var(--radius-lg)] border border-dashed border-[#9A5B13]/55 bg-[#FFF8EB] px-3.5 py-2.5 text-[12.5px] text-[#5E3A08]">
                            <div className="mb-1 flex flex-wrap items-center gap-1.5 text-[11px]">
                              <Lock className="h-3 w-3 text-[#9A5B13]" aria-hidden="true" />
                              {roleProf ? (
                                <>
                                  <span className={`rounded border px-1.5 py-0 text-[10.5px] font-medium ${roleProf.badgeClass}`}>
                                    {roleProf.seatLabelZh}
                                  </span>
                                  {msg.senderNameZh && msg.senderNameZh !== roleProf.seatLabelZh && (
                                    <span className="font-semibold">{msg.senderNameZh}</span>
                                  )}
                                </>
                              ) : (
                                <span className="font-semibold">{msg.senderNameZh}</span>
                              )}
                              <span className="rounded bg-[#9A5B13]/14 px-1.5 py-0.5 text-[10px] font-medium text-[#9A5B13]">
                                席间悄悄话 · 客户不可见
                              </span>
                              <span className="font-mono-num text-[10.5px] text-[#8E744B]">{msg.timestamp}</span>
                            </div>
                            <p className="whitespace-pre-wrap leading-relaxed">{msg.text}</p>
                          </div>
                        </div>
                      );
                    }

                    if (msg.senderKind === 'CUSTOMER') {
                      return (
                        <div key={msg.id} className="flex justify-end">
                          <div className="max-w-[85%] rounded-[var(--radius-lg)] rounded-tr-[4px] bg-[#1F2A22] px-3.5 py-2.5 text-[13px] text-[#FAF8F4]">
                            <div className="mb-1 flex items-center justify-end gap-1.5 text-[11px] text-[#C6CEC8]">
                              <User className="h-3 w-3" aria-hidden="true" />
                              <span>{msg.senderNameZh}</span>
                              <span className="font-mono-num text-[10.5px] opacity-80">{msg.timestamp}</span>
                            </div>
                            <p className="whitespace-pre-wrap leading-relaxed">{msg.text}</p>
                          </div>
                        </div>
                      );
                    }

                    // Public Seat Reply
                    const roleProf = msg.senderRole ? SEAT_DIRECTORY[msg.senderRole] : SEAT_DIRECTORY.CS;
                    return (
                      <div key={msg.id} className="flex justify-start">
                        <div className="max-w-[88%] rounded-[var(--radius-lg)] rounded-tl-[4px] border border-[#DFD9CC] bg-[#FAF7F0] px-3.5 py-2.5 text-[13px] text-[#1F211C]">
                          <div className="mb-1 flex flex-wrap items-center gap-1.5 text-[11px]">
                            <span className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10.5px] font-medium ${roleProf.badgeClass}`}>
                              <span className={`inline-block size-1.5 rounded-full ${roleProf.dotClass}`} />
                              {roleProf.seatLabelZh}
                            </span>
                            {msg.senderNameZh && msg.senderNameZh !== roleProf.seatLabelZh && (
                              <span className="font-medium text-[#1F211C]">{msg.senderNameZh}</span>
                            )}
                            {msg.gateCheck?.passed && (
                              <span className="inline-flex items-center gap-0.5 text-[10.5px] text-[#23533A]">
                                <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                                合规放行
                              </span>
                            )}
                            <span className="font-mono-num text-[10.5px] text-[#8E8A80]">{msg.timestamp}</span>
                          </div>
                          <p className="whitespace-pre-wrap leading-relaxed">{msg.text}</p>
                        </div>
                      </div>
                    );
                  })}
                  <div ref={scrollEndRef} />
                </div>

                {/* Redline Compliance Alert */}
                {gateError && (
                  <div className="mx-4 mb-2 flex items-start justify-between gap-2 rounded-[var(--radius-md)] border border-[#B8352B]/35 bg-[#FDF1F0] px-3 py-2 text-[12px] text-[#8E231B]">
                    <div className="flex items-start gap-2">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#B8352B]" aria-hidden="true" />
                      <div>
                        <p className="font-semibold">
                          对外回复已触发合规拦截{gateError.tags.length > 0 ? `（${gateError.tags.join(' / ')}）` : ''}
                        </p>
                        <p className="mt-0.5 leading-snug">{gateError.text}</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setGateError(null)}
                      className="shrink-0 cursor-pointer text-[#8E231B] hover:opacity-70"
                      aria-label="关闭合规提醒"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                )}

                {/* Quick Chips + Composer */}
                <div className="shrink-0 border-t border-[#E5DFD2] bg-[#F8F5EE] px-4 py-3">
                  {/* Context-aware quick replies */}
                  <div className="mb-2 flex flex-wrap items-center gap-1.5">
                    {quickReplies.map((q) => (
                      <button
                        key={q.label}
                        type="button"
                        disabled={sending}
                        onClick={() => {
                          if (perspective === 'AGENT') {
                            setReplyChannel(q.channel);
                          }
                          setDraft(q.text);
                          setGateError(null);
                        }}
                        className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 text-[11.5px] transition-colors ${
                          q.channel === 'INTERNAL_WHISPER'
                            ? 'border-[#9A5B13]/35 bg-[#FFF8EB] text-[#7A490C] hover:border-[#9A5B13]'
                            : 'border-[#D6D0C3] bg-[#FFFDF7] text-[#3F413B] hover:border-[#7C5D43] hover:text-[#1F211C]'
                        }`}
                      >
                        {q.channel === 'INTERNAL_WHISPER' && (
                          <Lock className="h-3 w-3 text-[#9A5B13]" aria-hidden="true" />
                        )}
                        <span>{q.label}</span>
                      </button>
                    ))}
                  </div>

                  {/* Speaking Identity & Public/Internal Mode Bar */}
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
                    {perspective === 'CUSTOMER' ? (
                      <div className="flex items-center gap-1.5 text-[#1F211C]">
                        <User className="h-3.5 w-3.5 text-[#23533A]" aria-hidden="true" />
                        <span>
                          当前身份：<strong>{activeSession.customerLabelZh}</strong>（仅可见对外消息）
                        </span>
                      </div>
                    ) : (
                      <>
                        <div className="flex items-center gap-1.5">
                          <span className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-medium ${activeSeatProfile.badgeClass}`}>
                            <span className={`inline-block size-1.5 rounded-full ${activeSeatProfile.dotClass}`} />
                            当前发言：{activeSeatProfile.seatLabelZh}
                          </span>
                        </div>
                        <div className="inline-flex rounded-[var(--radius-md)] border border-[#D6D0C3] bg-[#FFFDF7] p-0.5">
                          <button
                            type="button"
                            onClick={() => {
                              setReplyChannel('PUBLIC');
                              setGateError(null);
                            }}
                            className={`inline-flex cursor-pointer items-center gap-1 rounded-[var(--radius-sm)] px-2 py-1 text-[11px] font-medium transition-colors ${
                              replyChannel === 'PUBLIC'
                                ? 'bg-[#1F2A22] text-[#FAF8F4]'
                                : 'text-[#5C5E55] hover:text-[#1F211C]'
                            }`}
                          >
                            <MessageSquare className="h-3 w-3" aria-hidden="true" />
                            <span>回复客户（对外）</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setReplyChannel('INTERNAL_WHISPER');
                              setGateError(null);
                            }}
                            className={`inline-flex cursor-pointer items-center gap-1 rounded-[var(--radius-sm)] px-2 py-1 text-[11px] font-medium transition-colors ${
                              replyChannel === 'INTERNAL_WHISPER'
                                ? 'bg-[#9A5B13] text-[#FFFDF7]'
                                : 'text-[#5C5E55] hover:text-[#1F211C]'
                            }`}
                          >
                            <Lock className="h-3 w-3" aria-hidden="true" />
                            <span>席间协同（内部）</span>
                          </button>
                        </div>
                      </>
                    )}
                  </div>

                  {/* Input Box */}
                  <div className="flex items-end gap-2">
                    <textarea
                      rows={2}
                      value={draft}
                      onChange={(e) => {
                        setDraft(e.target.value);
                        if (gateError) setGateError(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          void handleSend();
                        }
                      }}
                      placeholder={
                        perspective === 'CUSTOMER'
                          ? '以客户身份继续提问（Enter 发送）…'
                          : replyChannel === 'INTERNAL_WHISPER'
                            ? `以 ${activeSeatProfile.seatLabelZh} 发送席间悄悄话，客户不可见…`
                            : `以 ${activeSeatProfile.seatLabelZh} 回复客户（发送前自动过防伪与运费门禁）…`
                      }
                      className={`min-h-[48px] flex-1 resize-none rounded-[var(--radius-md)] border px-3 py-2 text-[13px] text-[#1F211C] placeholder:text-[#8E8A80] focus:outline-none ${
                        perspective === 'AGENT' && replyChannel === 'INTERNAL_WHISPER'
                          ? 'border-[#9A5B13]/55 bg-[#FFFDF5] focus:border-[#9A5B13]'
                          : 'border-[#D6D0C3] bg-[#FFFDF7] focus:border-[#1F2A22]'
                      }`}
                    />
                    <Button
                      variant={perspective === 'AGENT' && replyChannel === 'INTERNAL_WHISPER' ? 'secondary' : 'primary'}
                      size="md"
                      onClick={() => void handleSend()}
                      disabled={sending || !draft.trim()}
                      className="h-[48px] shrink-0 gap-1.5 px-4"
                    >
                      {sending ? (
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <Send className="h-4 w-4" aria-hidden="true" />
                      )}
                      <span>
                        {perspective === 'CUSTOMER'
                          ? '发送'
                          : replyChannel === 'INTERNAL_WHISPER'
                            ? '内部发'
                            : '回复'}
                      </span>
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
};
