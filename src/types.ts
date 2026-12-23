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
  /** 소유자인지. false면 소유자에게 접근 권한을 받은 서버 */
  owner: boolean;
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
  viewer?: { owner: boolean };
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
