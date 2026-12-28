import type { Market, Role } from './types';

export interface SeatProfile {
  readonly role: Role;
  readonly seatLabelZh: string;
  readonly shortLabelZh: string;
  readonly agentNameZh: string;
  readonly dutyZh: string;
  readonly badgeClass: string;
  readonly dotClass: string;
}

export const SEAT_ORDER: readonly Role[] = ['CS', 'DESIGNER', 'LOGISTICS', 'OPS'];

export const SEAT_DIRECTORY: Record<Role, SeatProfile> = {
  CS: {
    role: 'CS',
    seatLabelZh: '售前客服席',
    shortLabelZh: '客服',
    agentNameZh: '林顾问',
    dutyZh: '主接待 · 选品答疑与跨席总协调',
    badgeClass: 'border-[#23533A]/30 bg-[#EDF4EF] text-[#23533A]',
    dotClass: 'bg-[#23533A]',
  },
  DESIGNER: {
    role: 'DESIGNER',
    seatLabelZh: '商品主创席',
    shortLabelZh: '主创',
    agentNameZh: '李主创',
    dutyZh: '材质核准 · 门窗/全屋定制深化与量尺',
    badgeClass: 'border-[#7C5D43]/35 bg-[#F6EFE6] text-[#6B4A2F]',
    dotClass: 'bg-[#7C5D43]',
  },
  LOGISTICS: {
    role: 'LOGISTICS',
    seatLabelZh: '物流核价席',
    shortLabelZh: '物流',
    agentNameZh: '陈物流',
    dutyZh: '外箱补测 · 电梯楼道搬运与跨境偏远区核价',
    badgeClass: 'border-[#2C4C6B]/30 bg-[#EDF2F7] text-[#2C4C6B]',
    dotClass: 'bg-[#2C4C6B]',
  },
  OPS: {
    role: 'OPS',
    seatLabelZh: '电商运营席',
    shortLabelZh: '运营',
    agentNameZh: '周运营',
    dutyZh: '四地条款 · 合规放行与异常跟单',
    badgeClass: 'border-[#6B3F5E]/30 bg-[#F6EEF4] text-[#6B3F5E]',
    dotClass: 'bg-[#6B3F5E]',
  },
};

export const SEAT_QUICK_REPLIES: Record<Role, readonly { readonly label: string; readonly text: string; readonly channel: 'PUBLIC' | 'INTERNAL_WHISPER' }[]> = {
  CS: [
    {
      label: '欢迎接入+拉席',
      text: '您好，售前顾问林顾问已接入为您服务。我已看到您刚才的咨询与入户测算记录，并可随时拉入商品主创和物流同事同席核对。',
      channel: 'PUBLIC',
    },
    {
      label: '内部呼主创/物流',
      text: '@主创 @物流 这位客户在核对桌腿用材与入户搬运方案，请进席给一句确认口径。',
      channel: 'INTERNAL_WHISPER',
    },
  ],
  DESIGNER: [
    {
      label: '确认贴面与实木口径',
      text: '主创李工确认：当前商品各部位材质严格以单源主档与核准凭证为准（贴面部位非整桌纯实木）；如需整木结构替代款或全屋定制深化，可立即为您切换对应主档并发送图纸与分项报价。',
      channel: 'PUBLIC',
    },
    {
      label: '预约定制量尺',
      text: '主创席已登记您的全屋定制/木作需求，可按实测面积出深化图纸并列明柜体、门板、五金与欧诗木（OSMO +10%）分项清单。',
      channel: 'PUBLIC',
    },
    {
      label: '席间提醒客服',
      text: '内部同步：该款 11 月原册未录外箱，切勿按整桌承诺可进窄梯，需等物流补测外箱。',
      channel: 'INTERNAL_WHISPER',
    },
  ],
  LOGISTICS: [
    {
      label: '确认新加坡/待核区运费',
      text: '物流陈工确认：新加坡首版送至楼下卸货点（邮区 A 可选 S$60 预约安装）；泰国清迈山区、普吉离岛及东马砂拉越/沙巴需凭具体邮编核实附加费后再下单，不支持口头承诺包邮。',
      channel: 'PUBLIC',
    },
    {
      label: '补测外箱+搬运方案',
      text: '物流席已收到您的通道尺寸，将在发货前复测成品外箱三边尺寸并确认是否支持拆腿分箱或人工步梯搬运方案。',
      channel: 'PUBLIC',
    },
    {
      label: '席间同步物流底价',
      text: '内部核价：该户型直转楼道偏紧，建议优先引导客户看拆腿分 2 箱方案或提前留好护角。',
      channel: 'INTERNAL_WHISPER',
    },
  ],
  OPS: [
    {
      label: '四地条款口径确认',
      text: '运营周工确认：四地页面均按单源主档自动锁定用料与服务边界，确认邮编及入户结论后可直接为您生成对应站点下单链接。',
      channel: 'PUBLIC',
    },
    {
      label: '内部同步合规状态',
      text: '内部同步：当前站点已通过防伪与运费门禁，注意对外回复不要出现「包邮」「全实木」等越界承诺。',
      channel: 'INTERNAL_WHISPER',
    },
  ],
};

export interface HandoffSeatParticipant {
  readonly role: Role;
  readonly agentNameZh: string;
  readonly seatLabelZh: string;
  readonly isPrimary: boolean;
  readonly joinedAt: string;
  readonly online: boolean;
}

export type HandoffMessageChannel = 'PUBLIC' | 'INTERNAL_WHISPER' | 'SYSTEM';

export interface HandoffMessageGate {
  readonly passed: boolean;
  readonly blockedRuleTags: readonly string[];
  readonly noteZh: string;
}

export interface HandoffMessage {
  readonly id: string;
  readonly timestamp: string;
  readonly senderKind: 'CUSTOMER' | 'SEAT' | 'SYSTEM';
  readonly senderRole?: Role;
  readonly senderNameZh: string;
  readonly channel: HandoffMessageChannel;
  readonly text: string;
  readonly gateCheck?: HandoffMessageGate;
}

export interface HandoffSession {
  readonly sessionId: string;
  readonly status: 'WAITING' | 'ACTIVE' | 'RESOLVED';
  readonly source: 'WEB' | 'FEISHU';
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly customerLabelZh: string;
  readonly market: Market;
  readonly sku: string;
  readonly skuNameZh: string;
  readonly fitSummaryZh?: string;
  readonly triggerQuestion: string;
  readonly reasonZh: string;
  readonly recommendedSeats: readonly Role[];
  readonly seats: readonly HandoffSeatParticipant[];
  readonly messages: readonly HandoffMessage[];
  readonly feishuNotified: boolean;
}

export interface HandoffEventPayload {
  readonly type: 'SNAPSHOT' | 'SESSION_CREATED' | 'SESSION_UPDATED' | 'PING';
  readonly sessions?: readonly HandoffSession[];
  readonly session?: HandoffSession;
  readonly timestamp: string;
}
