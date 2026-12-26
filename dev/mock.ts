/**
 * Discord 앱이나 봇 없이 화면을 띄워 보는 개발용 서버.
 *   npm run dev:mock  →  http://localhost:5173
 * 가짜 Discord(8091)와 가짜 봇 API(8090)를 띄우고, 진짜 웹 서버(8080)를 거기에 연결한다.
 * '로그인'을 누르면 묻지 않고 가짜 사용자로 로그인된다.
 *
 * 포트가 이미 쓰이고 있으면(같은 장비에서 실제 홈페이지 · 봇이 도는 경우) 환경 변수로 바꾼다.
 *   MOCK_PORT=8180 MOCK_BOT_PORT=8190 MOCK_DISCORD_PORT=8191 npm run dev:mock
 */
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";
import express from "express";
import { createApp } from "../server/app.js";
import type { AccessDetail, AccessUser, CardChoice, CardDetail, CardThemeDef, Channel, GuildDetail, LogCategoryDef, Settings, TicketDetail, TicketRole, TicketSettings } from "../src/types.js";

const USER = { id: "100000000000000001", username: "mchdf", global_name: "MCHDF", avatar: null };
const BOT_TOKEN = "mock-bot-token-mock-bot-token-mock";
const WEB = "http://localhost:5173";
const PORT = Number(process.env.MOCK_PORT ?? 8080);
const BOT_PORT = Number(process.env.MOCK_BOT_PORT ?? 8090);
const DISCORD_PORT = Number(process.env.MOCK_DISCORD_PORT ?? 8091);

const logCategories: LogCategoryDef[] = [
  {
    key: "message", label: "메시지", color: "#F0B232", botsToggleable: false,
    botsTitle: "봇 메시지 무시", botsHint: "봇 메시지는 저장하지 않아서 항상 기록되지 않아요",
    exclusionChannelTypes: ["TEXT", "NEWS", "FORUM", "MEDIA", "VOICE", "STAGE"],
    requiredPermissions: [
      { key: "VIEW_CHANNEL", label: "채널 보기" }, { key: "MESSAGE_SEND", label: "메시지 보내기" },
      { key: "MESSAGE_EMBED_LINKS", label: "링크 첨부" }, { key: "MESSAGE_ATTACH_FILES", label: "파일 첨부" },
    ],
    events: [
      { key: "message_delete", label: "메시지 삭제", description: "내용 · 작성자" },
      { key: "message_update", label: "메시지 수정", description: "수정 전후 비교" },
      { key: "message_bulk_delete", label: "대량 삭제", description: "삭제된 개수 · 전체 내용" },
    ],
  },
  {
    key: "member", label: "멤버 입장·퇴장", color: "#23A55A", botsToggleable: true,
    botsTitle: "봇 무시", botsHint: "봇 계정의 입장·퇴장은 기록하지 않아요",
    exclusionChannelTypes: [],
    requiredPermissions: [
      { key: "VIEW_CHANNEL", label: "채널 보기" }, { key: "MESSAGE_SEND", label: "메시지 보내기" },
      { key: "MESSAGE_EMBED_LINKS", label: "링크 첨부" },
    ],
    events: [
      { key: "member_join", label: "멤버 입장", description: "몇 번째 멤버 · 계정 생성일" },
      { key: "member_leave", label: "멤버 퇴장", description: "서버 가입일" },
    ],
  },
  {
    key: "voice", label: "음성 채널", color: "#5865F2", botsToggleable: true,
    botsTitle: "봇 무시", botsHint: "음악 봇 같은 봇의 음성 채널 활동은 기록하지 않아요",
    exclusionChannelTypes: ["VOICE", "STAGE"],
    requiredPermissions: [
      { key: "VIEW_CHANNEL", label: "채널 보기" }, { key: "MESSAGE_SEND", label: "메시지 보내기" },
      { key: "MESSAGE_EMBED_LINKS", label: "링크 첨부" },
    ],
    events: [
      { key: "voice_join", label: "음성 채널 입장", description: "들어간 채널" },
      { key: "voice_leave", label: "음성 채널 퇴장", description: "나간 채널" },
      { key: "voice_move", label: "채널 이동", description: "이전 채널 → 이후 채널" },
    ],
  },
];

const channel = (id: string, name: string, type: string, parentId: string | null, missing: string[] = []): Channel =>
  ({ id, name, type, parentId, missingPermissions: missing });

const channels: Channel[] = [
  channel("201", "공지", "CATEGORY", null),
  channel("211", "공지사항", "NEWS", "201"),
  channel("212", "규칙", "TEXT", "201"),
  channel("202", "커뮤니티", "CATEGORY", null),
  channel("221", "잡담", "TEXT", "202"),
  channel("222", "게임-모집", "TEXT", "202"),
  channel("223", "질문", "FORUM", "202"),
  channel("203", "운영", "CATEGORY", null),
  channel("231", "서버-로그", "TEXT", "203"),
  channel("232", "메시지-로그", "TEXT", "203"),
  channel("233", "운영진-전용", "TEXT", "203", ["VIEW_CHANNEL", "MESSAGE_SEND"]),
  channel("204", "음성", "CATEGORY", null),
  channel("241", "멤버 수 : 1284", "VOICE", "204"),
  channel("242", "수다방", "VOICE", "204"),
  channel("243", "게임방", "VOICE", "204", ["MANAGE_CHANNEL"]),
  channel("244", "무대", "STAGE", "204"),
];

const settings: Settings = {
  log: {
    defaultChannelId: "231",
    categories: {
      message: { enabled: true, channelId: "232", events: ["message_delete", "message_update", "message_bulk_delete"], excludedChannels: ["233"], ignoreBots: true },
      member: { enabled: true, channelId: null, events: ["member_join", "member_leave"], excludedChannels: [], ignoreBots: true },
      voice: { enabled: false, channelId: null, events: ["voice_join", "voice_leave", "voice_move"], excludedChannels: [], ignoreBots: false },
    },
  },
  countChannel: { channelId: "241", title: "멤버 수 :", defaultTitle: "멤버 수 :", memberCount: 1284 },
  infoOthers: true,
};

const GUILD_ID = "300000000000000001";
/** 다른 사람이 소유하고, 나는 접근 권한만 받은 서버. 설정 값은 위 서버와 함께 쓴다. */
const SHARED_ID = "300000000000000003";
/** 다른 사람이 소유하고, 나는 관리자인 서버. 설정 값은 위 서버와 함께 쓴다. */
const ADMIN_ID = "300000000000000004";
const GUILD_NAMES: Record<string, string> = { [GUILD_ID]: "카운터온라인", [SHARED_ID]: "남의 서버", [ADMIN_ID]: "운영 돕는 서버" };
const detail = (id: string): GuildDetail => ({
  viewer: { owner: id === GUILD_ID, administrator: id !== SHARED_ID },
  features: ["ticket", "ticket-button-toggle"],
  guild: {
    id, name: GUILD_NAMES[id], iconUrl: null, memberCount: 1284, onlineCount: 312,
    textChannelCount: 8, voiceChannelCount: 4, roleCount: 17, boostCount: 9, boostTier: 2,
    createdAt: "2019-03-14T09:00:00Z", botJoinedAt: "2021-08-02T12:30:00Z",
  },
  // 권한만 받은 서버에서는 '운영' 카테고리를 볼 수 없는 것으로 한다.
  channels: id !== SHARED_ID ? channels : channels.filter((item) => item.id !== "203" && item.parentId !== "203"),
  settings, logCategories,
});

// ------------------------------------------------------------------ 접근 권한

const person = (id: string, name: string, username: string, inServer = true): AccessUser => ({ id, name, username, avatarUrl: null, inServer });
const members = [
  person("400000000000000001", "별빛고양이", "starcat"),
  person("400000000000000002", "별사탕", "candy_star"),
  person("400000000000000003", "운영진 하루", "haru"),
  person("400000000000000004", "MomoDev", "momo.dev"),
];
const access: AccessDetail = {
  roles: [
    { id: "501", name: "관리자", color: "#ED4245" },
    { id: "502", name: "운영진", color: "#3498DB" },
    { id: "503", name: "인증됨", color: null },
  ],
  roleIds: ["502"],
  users: [members[2], person("400000000000000009", "떠난 사람", "gone", false)],
  maxRoles: 20,
  maxUsers: 50,
};

// ------------------------------------------------------------------ 티켓

const ticket: TicketDetail = {
  settings: {
    enabled: true,
    panelTitle: "카운터온라인 문의",
    panelDescription: "도움이 필요하면 아래 버튼을 눌러 주세요.\n\n**[ 유의사항 ]**\n- 문의 내용에 맞는 버튼을 골라 주세요.",
    buttons: [
      { id: "1", enabled: true, label: "일반 문의", emoji: "📩", ticketTitle: "문의 티켓을 열었어요", ticketMessage: "문의할 내용을 남겨 주세요.", mentionRoleIds: ["502"] },
      { id: "2", enabled: false, label: "이용 정지 소명", emoji: "📝", ticketTitle: "소명 티켓을 열었어요", ticketMessage: "육하원칙에 맞게 적어 주세요.", mentionRoleIds: [] },
    ],
    categoryId: "203", logChannelId: "233", creatorRoleIds: [], staffRoleIds: ["501"],
  },
  panel: null,
  roles: [
    { id: "501", name: "관리자", color: "#ED4245", mentionable: true },
    { id: "502", name: "운영진", color: "#3498DB", mentionable: false },
    { id: "503", name: "인증됨", color: null, mentionable: true },
  ],
  canCreateRoles: true,
  notice: null,
  limits: { buttons: 5, label: 80, title: 256, text: 2000, roles: 20, mentionRoles: 10 },
};
let nextId = 900;

// ------------------------------------------------------------------ XP 카드 (개인 설정)

const theme = (key: string, label: string, description: string, light: boolean, ...accents: string[]): CardThemeDef & { light: boolean } =>
  ({ key, label, description, usesBanner: key === "bold", accents, light });

// 봇의 CardTheme 과 같은 목록
const cardThemes = [
  theme("dark", "미니멀 다크", "어두운 바탕에 진행 막대 하나", false, "#8C9BFF", "#5EE6B0", "#FFB86B", "#FF8FB1"),
  theme("bold", "볼드 블록", "프로필 배너를 흐리게 깔고 큰 레벨 숫자", false, "#D4F53C", "#FFD43B", "#7CF2E0", "#FFB3C7"),
  theme("mono", "모노 라인", "고정폭 글꼴과 칸 나눔 막대", true, "#161616", "#2F5BEA", "#E4572E", "#1F8A5B"),
  theme("ring", "링 프로그레스", "프로필 사진을 감싸는 원형 진행도", false, "#4FD1C5", "#8C9BFF", "#FFC857", "#FF7A90"),
  theme("hero", "랭크 히어로", "순위를 가장 크게", true, "#5B3DF5", "#C2361A", "#0B7A5C", "#1F4FD1"),
  theme("gauge", "풀 게이지", "카드 전체가 진행 막대", false, "#FFB86B", "#8C9BFF", "#5EE6B0", "#FF8FB1"),
  theme("scene", "일러스트 등반", "밤 산길을 따라 정상까지", false, "#FFB86B", "#7BE0A4", "#FF9EB5", "#8CC8FF"),
  theme("weekly", "주간 활동", "최근 7일 동안 얻은 XP 그래프", false, "#7BE0A4", "#FFC857", "#8CC8FF", "#FF9EB5"),
  theme("track", "마일스톤 트랙", "밝은 바탕에 눈금 있는 트랙", true, "#2F5BEA", "#C2361A", "#0B7A5C", "#7A3FD1"),
  theme("boarding", "보딩 패스", "다음 레벨로 가는 탑승권", true, "#1F4FD1", "#C2361A", "#0B7A5C", "#5B3DF5"),
];

let card: CardChoice = { theme: "dark", accent: 0, banner: true };
const cardDetail = (): CardDetail => ({
  profile: { name: USER.global_name, level: 24, xp: 4460, requiredXp: 7200, rank: 3 },
  card,
  themes: cardThemes.map(({ light: _light, ...rest }) => rest),
});

const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function pngChunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  let crc = 0xffffffff;
  for (const byte of body) crc = CRC[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE((crc ^ 0xffffffff) >>> 0, body.length + 4);
  return out;
}

/**
 * 카드 미리보기. 봇(Java)의 렌더러로 예시 프로필을 미리 그려 둔 그림(dev/cards)을 내려 준다.
 * 파일 이름: <테마>-<색 번호>.png, 배경을 고르는 테마는 <테마>-<색 번호>-banner.png · -solid.png
 * 봇에 테마가 새로 생겨 그림이 아직 없으면 단순한 카드를 대신 그린다.
 */
function mockCardPng(choice: CardChoice): Buffer {
  const def = cardThemes.find((item) => item.key === choice.theme)!;
  const name = `${def.key}-${choice.accent}${def.usesBanner ? (choice.banner ? "-banner" : "-solid") : ""}.png`;
  const file = new URL(`./cards/${name}`, import.meta.url);
  return existsSync(file) ? readFileSync(file) : placeholderCardPng(choice);
}

/** 같은 크기(934×282)의 단순한 카드: 바탕, 프로필 자리, 강조 색 진행 막대 */
function placeholderCardPng(choice: CardChoice): Buffer {
  const W = 934, H = 282, R = 24;
  const def = cardThemes.find((item) => item.key === choice.theme)!;
  const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const accent = rgb(def.accents[choice.accent]);
  const solid = def.usesBanner && !choice.banner;
  const base = solid ? accent : def.light ? [244, 244, 240] : [24, 26, 32];
  const ink = solid || def.light ? [22, 22, 22] : [70, 74, 86];
  const row = W * 4 + 1;
  const raw = Buffer.alloc(row * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      // 둥근 모서리 바깥은 투명
      const cx = Math.max(R - x, x - (W - 1 - R), 0), cy = Math.max(R - y, y - (H - 1 - R), 0);
      const inside = cx * cx + cy * cy <= R * R;
      let color = base;
      if (def.usesBanner && choice.banner) color = [40 + (x * 90) / W, 30 + (y * 60) / H, 90 + (x * 80) / W]; // 배너 대신 그라데이션
      if ((x - 141) ** 2 + (y - 141) ** 2 <= 84 ** 2) color = ink; // 프로필 사진 자리
      if (x >= 270 && x < 880 && y >= 96 && y < 120) color = ink; // 이름 자리
      if (x >= 270 && x < 880 && y >= 180 && y < 204) color = x < 270 + 610 * 0.62 ? (solid ? [255, 255, 255] : accent) : ink; // 진행 막대
      const at = y * row + 1 + x * 4;
      raw[at] = color[0]; raw[at + 1] = color[1]; raw[at + 2] = color[2]; raw[at + 3] = inside ? 255 : 0;
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(W, 0); header.writeUInt32BE(H, 4);
  header[8] = 8; header[9] = 6; // 8비트 RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", header), pngChunk("IDAT", deflateSync(raw)), pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

/** 봇처럼 고른 값을 확인한다. 잘못됐으면 null */
function readChoice(themeKey: unknown, accent: unknown, banner: unknown): CardChoice | null {
  const def = cardThemes.find((item) => item.key === (themeKey ?? card.theme));
  const index = accent === undefined ? (def?.key === card.theme ? card.accent : 0) : Number(accent);
  if (!def || !Number.isInteger(index) || index < 0 || index >= def.accents.length) return null;
  return { theme: def.key, accent: index, banner: banner === undefined ? card.banner : banner === true || banner === "true" };
}

// ------------------------------------------------------------------ 가짜 봇 API

const bot = express();
bot.use(express.json());
bot.use((req, res, next) => {
  if (req.headers.authorization !== `Bearer ${BOT_TOKEN}`) {
    res.status(401).json({ error: "unauthorized", message: "", problems: [] });
    return;
  }
  setTimeout(next, 250); // 실제와 비슷한 지연
});
bot.get("/api/meta", (_req, res) => {
  res.json({ name: "MCBOT", avatarUrl: "", inviteUrl: "https://discord.com/oauth2/authorize?client_id=0&scope=bot", guildCount: 42 });
});
bot.get("/api/users/:id/guilds", (req, res) => {
  res.json(req.params.id === USER.id ? [
    { id: GUILD_ID, name: "카운터온라인", iconUrl: null, memberCount: 1284, owner: true, administrator: true },
    { id: SHARED_ID, name: "남의 서버", iconUrl: null, memberCount: 87, owner: false, administrator: false },
    // 봇처럼, 웹이 확인해 달라고 한 서버만 관리자인지 본다.
    ...(String(req.query.administrator ?? "").split(",").includes(ADMIN_ID)
      ? [{ id: ADMIN_ID, name: GUILD_NAMES[ADMIN_ID], iconUrl: null, memberCount: 412, owner: false, administrator: true }]
      : []),
  ] : []);
});
bot.get("/api/users/:id/card", (_req, res) => res.json(cardDetail()));
bot.put("/api/users/:id/card", (req, res) => {
  const body = req.body as Partial<CardChoice>;
  const choice = readChoice(body.theme, body.accent, body.banner);
  if (!choice) {
    res.status(422).json({ error: "invalid_settings", message: "설정을 저장할 수 없어요.", problems: ["없는 카드 테마이거나 이 테마에 없는 강조 색이에요."] });
    return;
  }
  // 봇처럼, 배경 선택이 없는 테마를 저장할 때는 저장된 배경 값을 건드리지 않는다.
  card = cardThemes.find((item) => item.key === choice.theme)!.usesBanner ? choice : { ...choice, banner: card.banner };
  res.json(cardDetail());
});
bot.get("/api/users/:id/card/preview", (req, res) => {
  const choice = readChoice(req.query.theme, req.query.accent, req.query.banner);
  if (!choice) {
    res.status(422).json({ error: "invalid_settings", message: "설정을 저장할 수 없어요.", problems: ["없는 카드 테마이거나 이 테마에 없는 강조 색이에요."] });
    return;
  }
  res.type("image/png").send(mockCardPng(choice));
});
bot.use("/api/guilds/:id", (req, res, next) => {
  if (!GUILD_NAMES[req.params.id]) {
    res.status(404).json({ error: "guild_not_found", message: "봇이 이 서버에 없어요.", problems: [] });
    return;
  }
  next();
});
bot.get("/api/guilds/:id", (req, res) => res.json(detail(req.params.id)));
bot.use(["/api/guilds/:id/access", "/api/guilds/:id/members"], (req, res, next) => {
  if (req.params.id !== GUILD_ID) {
    res.status(403).json({ error: "not_owner", message: "접근 권한은 서버 소유자만 관리할 수 있어요.", problems: [] });
    return;
  }
  next();
});
bot.get("/api/guilds/:id/access", (_req, res) => res.json(access));
bot.put("/api/guilds/:id/access", (req, res) => {
  const { roleIds, userIds } = req.body as { roleIds: string[]; userIds: string[] };
  const known = new Map([...members, ...access.users].map((user) => [user.id, user]));
  access.roleIds = access.roles.map((role) => role.id).filter((id) => roleIds.includes(id));
  access.users = userIds.flatMap((id) => known.get(id) ?? []).sort((a, b) => a.name.localeCompare(b.name));
  res.json(access);
});
bot.get("/api/guilds/:id/members", (req, res) => {
  const query = String(req.query.q).toLowerCase();
  res.json(members.filter((user) => user.id === query || [user.name, user.username].some((name) => name.toLowerCase().startsWith(query))));
});
bot.get("/api/guilds/:id/ticket", (_req, res) => res.json(ticket));
bot.put("/api/guilds/:id/ticket", (req, res) => {
  const next = req.body as TicketSettings;
  const problems: string[] = [];
  if (next.enabled && next.buttons.length === 0) problems.push("버튼을 하나 이상 만들어 주세요.");
  next.buttons.forEach((button, index) => {
    if (!button.label.trim()) problems.push(`${index + 1}번째 버튼: 이름을 적어 주세요.`);
  });
  if (problems.length > 0) {
    res.status(422).json({ error: "invalid_settings", message: "설정을 저장할 수 없어요.", problems });
    return;
  }
  ticket.settings = {
    ...next,
    panelTitle: next.panelTitle.trim(),
    buttons: next.buttons.map((button) => ({ ...button, id: button.id ?? String(nextId++), label: button.label.trim() })),
  };
  res.json(ticket);
});
bot.post("/api/guilds/:id/ticket/panel", (req, res) => {
  const { channelId } = req.body as { channelId: string };
  ticket.panel = { channelId, url: `https://discord.com/channels/${req.params.id}/${channelId}/${nextId++}` };
  res.json(ticket);
});
bot.post("/api/guilds/:id/roles", (req, res) => {
  const role: TicketRole = { id: String(nextId++), name: (req.body as { name: string }).name, color: null, mentionable: true };
  ticket.roles.push(role);
  res.json(role);
});
bot.put("/api/guilds/:id/log", (req, res) => {
  const next = req.body as Settings["log"];
  const problems: string[] = [];
  for (const def of logCategories) {
    const category = next.categories[def.key];
    if (!category?.enabled) continue;
    const target = channels.find((c) => c.id === (category.channelId ?? next.defaultChannelId));
    if (category.events.length === 0) problems.push(`${def.label}: 기록할 이벤트를 하나 이상 골라 주세요.`);
    if (!target) problems.push(`${def.label}: 기록할 채널이 없어요. 기본 로그 채널을 고르거나 이 카테고리의 채널을 지정해 주세요.`);
    else if (target.missingPermissions.length > 0) problems.push(`${def.label}: 봇에게 #${target.name} 채널의 채널 보기, 메시지 보내기 권한이 없어요.`);
  }
  if (problems.length > 0) {
    res.status(422).json({ error: "invalid_settings", message: "설정을 저장할 수 없어요.", problems });
    return;
  }
  settings.log = next;
  res.json(settings);
});
bot.put("/api/guilds/:id/count-channel", (req, res) => {
  const { channelId, title } = req.body as { channelId: string | null; title?: string };
  const target = channels.find((c) => c.id === channelId);
  if (target && target.missingPermissions.length > 0) {
    res.status(422).json({ error: "invalid_settings", message: "설정을 저장할 수 없어요.", problems: [`봇에게 ${target.name} 채널의 채널 관리하기 권한이 없어서 채널 이름을 바꿀 수 없어요.`] });
    return;
  }
  // 봇처럼, 끌 때는 쓰던 제목을 기억해 둔다.
  const nextTitle = channelId === null ? settings.countChannel.title : title?.trim() || "멤버 수 :";
  settings.countChannel = { ...settings.countChannel, channelId, title: nextTitle };
  res.json(settings);
});
bot.put("/api/guilds/:id/info-others", (req, res) => {
  settings.infoOthers = Boolean((req.body as { allowed: boolean }).allowed);
  res.json(settings);
});
bot.listen(BOT_PORT, "127.0.0.1");

// ------------------------------------------------------------------ 가짜 Discord

const discord = express();
discord.use(express.urlencoded({ extended: false }));
discord.post("/oauth2/token", (_req, res) => res.json({ access_token: "mock-access", expires_in: 604800, scope: "identify guilds" }));
discord.post("/oauth2/token/revoke", (_req, res) => res.json({}));
discord.get("/users/@me", (_req, res) => res.json(USER));
discord.get("/users/@me/guilds", (_req, res) =>
  res.json([
    { id: GUILD_ID, name: "카운터온라인", icon: null, owner: true },
    { id: "300000000000000002", name: "친구들 서버", icon: null, owner: true },
    { id: SHARED_ID, name: "남의 서버", icon: null, owner: false, permissions: "0" },
    { id: ADMIN_ID, name: GUILD_NAMES[ADMIN_ID], icon: null, owner: false, permissions: "8" },
  ]),
);
discord.listen(DISCORD_PORT, "127.0.0.1");

// ------------------------------------------------------------------ 진짜 웹 서버

// 가짜 Discord 로그인 화면은 웹 서버와 같은 주소 안에서 처리한다.
// 브라우저가 다른 포트로 넘어가지 않아야, 원격 접속(VS Code 포트 전달 등)으로 5173 포트만 보일 때도 로그인된다.
const MOCK_AUTHORIZE = "http://mock-discord.invalid/auth/mock-authorize";
const web = express();
web.use((_req, res, next) => {
  const redirect = res.redirect.bind(res) as (url: string) => void;
  // 로그인 주소를 상대 주소로 바꿔, 브라우저가 지금 접속한 주소 그대로 이동하게 한다.
  res.redirect = ((url: string) => redirect(url.replace("http://mock-discord.invalid", ""))) as typeof res.redirect;
  next();
});
web.get("/auth/mock-authorize", (req, res) => {
  res.redirect(`/auth/callback?code=mock-code&state=${encodeURIComponent(String(req.query.state))}`);
});

web.use(createApp({
  port: PORT, host: null,
  publicUrl: WEB,
  discordClientId: "0",
  discordClientSecret: "mock",
  discordApiUrl: `http://localhost:${DISCORD_PORT}`,
  discordAuthorizeUrl: MOCK_AUTHORIZE,
  sessionSecret: "mock-session-secret-mock-session-secret",
  botApiUrl: `http://localhost:${BOT_PORT}`,
  botApiToken: BOT_TOKEN,
  supportUrl: "https://discord.gg/example",
  // npm run preview:mock 은 빌드한 화면을 실제 홈페이지처럼(압축 · 캐시 포함) 웹 서버가 직접 보낸다.
  clientDir: process.env.MOCK_BUILT ? fileURLToPath(new URL("../dist/client", import.meta.url)) : null,
})).listen(PORT, "127.0.0.1", () => console.log(`가짜 Discord · 가짜 봇으로 실행 중 → ${WEB}`));
