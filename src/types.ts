/** 봇 API와 웹 서버가 내려 주는 데이터의 모양. ID는 모두 문자열 (JavaScript 숫자 범위를 넘음) */

export interface User {
  id: string;
  name: string;
  avatarUrl: string | null;
}

export interface BotMeta {
  name: string;
  avatarUrl: string;
  inviteUrl: string;
  guildCount: number;
}

export interface SessionInfo {
  user: User | null;
  /** 봇에 연결하지 못하면 null */
  bot: BotMeta | null;
  supportUrl: string | null;
}

export interface ServerSummary {
  id: string;
  name: string;
  iconUrl: string | null;
  memberCount: number | null;
  botPresent: boolean;
  owner: boolean;
  /** 소유자이거나 관리자인지. false면 소유자에게 접근 권한을 받은 서버 */
  administrator: boolean;
}

export type ChannelType = "TEXT" | "VOICE" | "CATEGORY" | "NEWS" | "STAGE" | "FORUM" | "MEDIA" | string;

export interface Channel {
  id: string;
  name: string;
  type: ChannelType;
  parentId: string | null;
  /** 봇에게 없는 권한 (Permission 이름) */
  missingPermissions: string[];
}

export interface LogCategorySettings {
  enabled: boolean;
  /** null이면 기본 로그 채널 */
  channelId: string | null;
  events: string[];
  excludedChannels: string[];
  ignoreBots: boolean;
}

export interface LogSettings {
  defaultChannelId: string | null;
  categories: Record<string, LogCategorySettings>;
}

export interface CountChannelSettings {
  channelId: string | null;
  title: string;
  defaultTitle: string;
  memberCount: number;
}

export interface Settings {
  log: LogSettings;
  countChannel: CountChannelSettings;
  infoOthers: boolean;
}

export interface LogCategoryDef {
  key: string;
  label: string;
  color: string;
  botsToggleable: boolean;
  botsTitle: string;
  botsHint: string;
  exclusionChannelTypes: string[];
  requiredPermissions: { key: string; label: string }[];
  events: { key: string; label: string; description: string }[];
}

export interface GuildOverview {
  id: string;
  name: string;
  iconUrl: string | null;
  memberCount: number;
  onlineCount: number | null;
  textChannelCount: number;
  voiceChannelCount: number;
  roleCount: number;
  boostCount: number;
  boostTier: number;
  createdAt: string;
  botJoinedAt: string;
}

export interface GuildDetail {
  guild: GuildOverview;
  channels: Channel[];
  settings: Settings;
  logCategories: LogCategoryDef[];
  /** 지금 보고 있는 사람. 접근 권한 기능이 없는 예전 봇은 보내지 않는다. */
  viewer?: {
    owner: boolean;
    /** 소유자이거나 관리자 권한이 있는지. 모든 설정을 바꿀 수 있던 예전 봇은 보내지 않는다. */
    administrator?: boolean;
  };
  /** 봇이 지원하는 기능. 예전 봇은 보내지 않는다. */
  features?: string[];
}

export interface TicketButton {
  /** 아직 저장하지 않은 버튼은 null */
  id: string | null;
  /** 끄면 안내문에 눌리지 않는 버튼으로 남는다. 버튼을 하나씩 끌 수 없던 예전 봇은 보내지 않는다. */
  enabled?: boolean;
  label: string;
  /** 유니코드 이모지 또는 <:이름:ID> */
  emoji: string | null;
  ticketTitle: string;
  ticketMessage: string;
  mentionRoleIds: string[];
}

export interface TicketSettings {
  enabled: boolean;
  panelTitle: string;
  panelDescription: string;
  buttons: TicketButton[];
  /** 티켓 채널을 만들 카테고리 */
  categoryId: string | null;
  /** 대화 기록 스레드를 만들 채널. null이면 기록하지 않음 */
  logChannelId: string | null;
  /** 티켓을 만들 수 있는 최소한의 역할. 더 높은 역할과 관리자도 만들 수 있고, 비어 있으면 모두 */
  creatorRoleIds: string[];
  /** 모든 티켓을 볼 수 있는 역할 */
  staffRoleIds: string[];
}

export interface TicketRole extends AccessRole {
  /** 봇이 이 역할을 멘션하면 실제로 알림이 가는지 */
  mentionable: boolean;
}

export interface TicketDetail {
  settings: TicketSettings;
  /** 올려 둔 안내문 */
  panel: { channelId: string; url: string } | null;
  roles: TicketRole[];
  /** 봇에게 역할을 만들 권한이 있는지 */
  canCreateRoles: boolean;
  /** 저장은 됐지만 알려야 할 일 */
  notice: string | null;
  limits: { buttons: number; label: number; title: number; text: number; roles: number; mentionRoles: number };
}

export interface AccessRole {
  id: string;
  name: string;
  /** #RRGGBB. 색이 없는 역할은 null */
  color: string | null;
}

export interface AccessUser {
  id: string;
  /** 서버에서 보이는 이름 */
  name: string;
  /** Discord 사용자명 */
  username: string;
  avatarUrl: string | null;
  inServer: boolean;
}

/** 소유자가 정한 대시보드 접근 권한 */
export interface AccessDetail {
  /** 고를 수 있는 역할 (Discord 순서) */
  roles: AccessRole[];
  roleIds: string[];
  users: AccessUser[];
  maxRoles: number;
  maxUsers: number;
}

/** 고른 XP 카드 모양 */
export interface CardChoice {
  /** CardThemeDef.key */
  theme: string;
  /** 테마의 accents 중 몇 번째 색인지 */
  accent: number;
  /** 프로필 배너를 배경으로 쓸지 (usesBanner 테마에서만 의미가 있음) */
  banner: boolean;
}

export interface CardThemeDef {
  key: string;
  label: string;
  description: string;
  usesBanner: boolean;
  /** 고를 수 있는 강조 색 (#RRGGBB). 첫 번째가 기본 */
  accents: string[];
}

export interface CardDetail {
  profile: {
    name: string;
    level: number;
    xp: number;
    requiredXp: number;
    rank: number;
  };
  card: CardChoice;
  themes: CardThemeDef[];
}

export interface ApiErrorBody {
  error: string;
  message: string;
  problems: string[];
}
