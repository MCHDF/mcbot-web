import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import express from "express";
import { createApp } from "../server/app.js";
import { loadConfig, type Config } from "../server/config.js";
import { Discord, DiscordError } from "../server/discord.js";
import { SessionLiveness } from "../server/liveness.js";
import { parseCookies, Sealer, type Session } from "../server/session.js";

const BOT_TOKEN = "b".repeat(40);
const OWNER = "111";
const GUILD = "999";
/** 소유하지 않았지만 접근 권한을 받은 서버 */
const SHARED = "666";
/** 소유하지 않았지만 관리자인 서버 */
const ADMIN = "555";

/** 가짜 봇 API와 가짜 Discord가 받은 요청 */
const seen: { bot: string[]; putBodies: unknown[]; administratorOf: unknown[] } = { bot: [], putBodies: [], administratorOf: [] };
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 1, 2, 3]);
let discordGuildsStatus = 200;
/** 토큰 확인(/users/@me)에 돌려줄 상태와, 물어본 횟수 */
let discordUserStatus = 200;
let discordUserCalls = 0;
let discordGuildsCalls = 0;
/** 토큰 철회에 차례로 돌려줄 상태. 비어 있으면 200 */
const revokeStatuses: number[] = [];
let revokeCalls = 0;
let config: Config;
let web: string;
const servers: { close(): void }[] = [];

function listen(app: express.Express): Promise<string> {
  return new Promise((resolve) => {
    const server = app.listen(0, "127.0.0.1", () => {
      servers.push(server);
      resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
    });
  });
}

before(async () => {
  const bot = express();
  bot.use(express.json());
  bot.use((req, res, next) => {
    seen.bot.push(`${req.method} ${req.path} user=${req.headers["x-user-id"] ?? "-"}`);
    if (req.headers.authorization !== `Bearer ${BOT_TOKEN}`) {
      res.status(401).json({});
      return;
    }
    next();
  });
  bot.get("/api/meta", (_req, res) => res.json({ name: "MCBOT", avatarUrl: "", inviteUrl: "https://invite", guildCount: 3 }));
  bot.get("/api/users/:id/guilds", (req, res) =>
    (seen.administratorOf.push(req.query.administrator), res).json(req.params.id === OWNER ? [
      { id: GUILD, name: "내 서버", iconUrl: null, memberCount: 10 }, // owner를 모르는 예전 봇의 응답
      { id: SHARED, name: "맡은 서버", iconUrl: null, memberCount: 20, owner: false },
      // 실제 봇처럼, 확인해 달라고 한 서버만 관리자인지 본다.
      ...(String(req.query.administrator ?? "").split(",").includes(ADMIN)
        ? [{ id: ADMIN, name: "돕는 서버", iconUrl: null, memberCount: 30, owner: false, administrator: true }] : []),
    ] : []));
  bot.get("/api/guilds/:id", (req, res) => {
    if (req.headers["x-user-id"] !== OWNER) {
      res.status(403).json({ error: "not_owner", message: "서버 소유자만 설정을 바꿀 수 있어요.", problems: [] });
      return;
    }
    res.json({ guild: { id: req.params.id } });
  });
  bot.get("/api/guilds/:id/access", (req, res) => {
    if (req.params.id !== GUILD) {
      res.status(403).json({ error: "not_owner", message: "접근 권한은 서버 소유자만 관리할 수 있어요.", problems: [] });
      return;
    }
    res.json({ roleIds: ["1"] });
  });
  bot.get("/api/guilds/:id/members", (req, res) => res.json([{ id: "5", name: req.query.q }]));
  bot.get("/api/guilds/:id/ticket", (_req, res) => res.json({ panel: null }));
  bot.post(["/api/guilds/:id/ticket/panel", "/api/guilds/:id/roles"], (req, res) => res.json(req.body));
  bot.get("/api/users/:id/card", (req, res) => res.json({ card: { theme: "dark", accent: 0, banner: true }, owner: req.params.id }));
  bot.put("/api/users/:id/card", (req, res) => {
    seen.putBodies.push(req.body);
    if (req.body.theme === "nope") {
      res.status(422).json({ error: "invalid_settings", message: "설정을 저장할 수 없어요.", problems: ["없는 카드 테마예요."] });
      return;
    }
    res.json({ card: req.body, owner: req.params.id });
  });
  bot.get("/api/users/:id/card/preview", (req, res) => {
    seen.bot.push(`preview ${new URLSearchParams(req.query as Record<string, string>)}`);
    if (req.query.theme === "nope") {
      res.status(422).json({ error: "invalid_settings", message: "설정을 저장할 수 없어요.", problems: ["없는 카드 테마예요."] });
      return;
    }
    if (req.query.theme === "html") {
      res.type("text/html").send("<script>alert(1)</script>");
      return;
    }
    res.type("image/png").send(PNG);
  });
  bot.put("/api/guilds/:id/:setting", (req, res) => {
    seen.putBodies.push(req.body);
    res.json({ infoOthers: false });
  });

  const discord = express();
  discord.use(express.urlencoded({ extended: false }));
  discord.post("/oauth2/token", (req, res) => {
    if (req.body.code !== "good" || req.body.client_secret !== "secret") {
      res.status(400).json({});
      return;
    }
    res.json({ access_token: "access-" + OWNER, expires_in: 604800, scope: "identify guilds" });
  });
  discord.post("/oauth2/token/revoke", (_req, res) => {
    revokeCalls++;
    res.status(revokeStatuses.shift() ?? 200).json({});
  });
  discord.get("/users/@me", (_req, res) => {
    discordUserCalls++;
    res.status(discordUserStatus).json({ id: OWNER, username: "owner", global_name: "소유자", avatar: null });
  });
  discord.get("/users/@me/guilds", (_req, res) =>
    (discordGuildsCalls++, res).status(discordGuildsStatus).json([
      { id: GUILD, name: "내 서버", icon: null, owner: true },
      { id: "888", name: "봇 없는 서버", icon: "abc", owner: true },
      { id: "777", name: "남의 서버", icon: null, owner: false, permissions: String(0x7fffffff - 8) },
      { id: ADMIN, name: "돕는 서버", icon: null, owner: false, permissions: "2251799813685256" },
      { id: "444", name: "봇이 확인하지 못한 서버", icon: null, owner: false, permissions: "8" },
    ]));

  config = {
    port: 0, host: null,
    publicUrl: "http://web.test",
    discordClientId: "client",
    discordClientSecret: "secret",
    discordApiUrl: await listen(discord),
    discordAuthorizeUrl: "https://discord.test/authorize",
    sessionSecret: "s".repeat(40),
    botApiUrl: await listen(bot),
    botApiToken: BOT_TOKEN,
    supportUrl: null,
    clientDir: null,
  };
  web = await listen(createApp(config));
});

after(() => servers.forEach((server) => server.close()));

function setCookies(response: Response): Record<string, string> {
  return parseCookies(response.headers.getSetCookie().map((line) => line.split(";")[0]).join("; "));
}

const get = (path: string, cookie = "") => fetch(web + path, { redirect: "manual", headers: { cookie } });

/** 로그인 과정을 끝까지 밟고 세션 쿠키를 돌려준다. */
async function login(): Promise<string> {
  const start = await get("/auth/login");
  const state = new URL(start.headers.get("location")!).searchParams.get("state")!;
  const callback = await get(`/auth/callback?code=good&state=${state}`, `mcbot_oauth_state=${setCookies(start).mcbot_oauth_state}`);
  assert.equal(callback.headers.get("location"), "/servers");
  return `mcbot_session=${setCookies(callback).mcbot_session}`;
}

test("로그인 주소는 identify, guilds 권한과 콜백 주소를 담는다", async () => {
  const response = await get("/auth/login");
  assert.equal(response.status, 302);
  const url = new URL(response.headers.get("location")!);
  assert.equal(url.origin + url.pathname, "https://discord.test/authorize");
  assert.equal(url.searchParams.get("redirect_uri"), "http://web.test/auth/callback");
  assert.equal(url.searchParams.get("scope"), "identify guilds");
  assert.equal(url.searchParams.get("state"), setCookies(response).mcbot_oauth_state);
  assert.match(response.headers.getSetCookie()[0], /HttpOnly; SameSite=Lax/);
});

test("state가 다르거나 없으면 로그인되지 않는다", async () => {
  const start = await get("/auth/login");
  const stateCookie = `mcbot_oauth_state=${setCookies(start).mcbot_oauth_state}`;
  for (const [path, cookie] of [
    ["/auth/callback?code=good&state=wrong", stateCookie],
    ["/auth/callback?code=good&state=anything", ""],
    ["/auth/callback?code=bad&state=" + setCookies(start).mcbot_oauth_state, stateCookie],
  ]) {
    const response = await get(path, cookie);
    assert.equal(response.headers.get("location"), "/?login=failed", path);
    assert.equal(setCookies(response).mcbot_session, undefined, path);
  }
  const cancelled = await get("/auth/callback?error=access_denied", stateCookie);
  assert.equal(cancelled.headers.get("location"), "/?login=cancelled");
});

test("로그인하지 않으면 API와 관리 화면 주소가 막힌다", async () => {
  assert.equal((await get("/api/servers")).status, 401);
  assert.equal((await get(`/api/servers/${GUILD}`)).status, 401);
  assert.equal((await get("/api/servers", "mcbot_session=forged")).status, 401);
  assert.equal((await get("/api/me/card")).status, 401);
  assert.equal((await get("/api/me/card/preview")).status, 401);
  for (const path of ["/servers", `/servers/${GUILD}`, `/servers/${GUILD}/log`, "/me", "/me/card"]) {
    const response = await get(path);
    assert.equal(response.status, 302, path);
    assert.equal(response.headers.get("location"), "/", path);
  }
  const session = await (await get("/api/session")).json();
  assert.equal(session.user, null);
  assert.equal(session.bot.inviteUrl, "https://invite");
});

test("만료된 세션은 받지 않는다", async () => {
  const expired = new Sealer("s".repeat(40)).seal({ userId: OWNER, name: "x", avatarUrl: null, accessToken: "t", expiresAt: Date.now() - 1 });
  assert.equal((await get("/api/servers", `mcbot_session=${expired}`)).status, 401);
  const otherKey = new Sealer("x".repeat(40)).seal({ userId: OWNER, name: "x", avatarUrl: null, accessToken: "t", expiresAt: Date.now() + 60_000 });
  assert.equal((await get("/api/servers", `mcbot_session=${otherKey}`)).status, 401);
});

test("로그인하면 소유했거나 관리자이거나 권한을 받은 서버가 보이고, 봇이 없는 서버는 따로 표시된다", async () => {
  const cookie = await login();
  const session = await (await get("/api/session", cookie)).json();
  assert.deepEqual(session.user, { id: OWNER, name: "소유자", avatarUrl: null });
  assert.equal(JSON.stringify(session).includes("access-"), false, "액세스 토큰이 브라우저로 나가면 안 됨");

  const { servers } = await (await get("/api/servers", cookie)).json();
  assert.deepEqual(servers, [
    { id: GUILD, name: "내 서버", iconUrl: null, memberCount: 10, owner: true, administrator: true, botPresent: true },
    { id: SHARED, name: "맡은 서버", iconUrl: null, memberCount: 20, owner: false, administrator: false, botPresent: true },
    { id: ADMIN, name: "돕는 서버", iconUrl: null, memberCount: 30, owner: false, administrator: true, botPresent: true },
    { id: "888", name: "봇 없는 서버", iconUrl: "https://cdn.discordapp.com/icons/888/abc.png?size=96", memberCount: null, owner: true, administrator: true, botPresent: false },
  ]);
  assert.equal(seen.administratorOf.at(-1), `${ADMIN},444`, "관리자 권한이 있는 서버만 봇에 확인을 부탁한다");
});

test("주소를 직접 입력해도 볼 권한이 없는 서버의 관리 화면으로 갈 수 없다", async () => {
  const cookie = await login();
  for (const path of ["/servers/888", "/servers/777/log", "/servers/abc", "/servers/12345678901234567890123"]) {
    const response = await get(path, cookie);
    assert.equal(response.status, 302, path);
    assert.equal(response.headers.get("location"), "/servers", path);
  }
  // 소유한 서버, 권한을 받은 서버, 관리자인 서버, 서버 목록은 통과 (화면 파일은 이 테스트에서 서빙하지 않으므로 404)
  assert.equal((await get(`/servers/${GUILD}/log`, cookie)).status, 404);
  assert.equal((await get(`/servers/${SHARED}`, cookie)).status, 404);
  assert.equal((await get(`/servers/${ADMIN}/log`, cookie)).status, 404);
  assert.equal((await get("/servers", cookie)).status, 404);
});

test("서버 조회와 저장은 로그인한 사용자의 ID로 봇에 전달된다", async () => {
  const cookie = await login();
  seen.bot.length = 0;
  assert.equal((await get(`/api/servers/${GUILD}`, cookie)).status, 200);
  assert.equal((await get("/api/servers/not-a-number", cookie)).status, 404);

  const put = (path: string, headers: Record<string, string>, body = '{"allowed":false}') =>
    fetch(web + path, { method: "PUT", headers: { cookie, "content-type": "application/json", ...headers }, body });

  assert.equal((await put(`/api/servers/${GUILD}/info-others`, {})).status, 403, "CSRF 헤더 없이는 거부");
  assert.equal((await put(`/api/servers/${GUILD}/unknown`, { "x-mcbot-request": "1" })).status, 404);
  assert.equal((await put(`/api/servers/${GUILD}/info-others`, { "x-mcbot-request": "1" }, "{broken")).status, 400);
  const saved = await put(`/api/servers/${GUILD}/info-others`, { "x-mcbot-request": "1" });
  assert.equal(saved.status, 200);
  assert.deepEqual(await saved.json(), { infoOthers: false });
  assert.deepEqual(seen.putBodies.at(-1), { allowed: false });
  assert.deepEqual(seen.bot, [
    `GET /api/guilds/${GUILD} user=${OWNER}`,
    `PUT /api/guilds/${GUILD}/info-others user=${OWNER}`,
  ]);
});

test("접근 권한은 로그인한 사용자의 ID로 봇에 전달되고, 소유자가 아니면 봇의 거부가 그대로 나온다", async () => {
  assert.equal((await get(`/api/servers/${GUILD}/access`)).status, 401);
  assert.equal((await get(`/api/servers/${GUILD}/members?q=a`)).status, 401);

  const cookie = await login();
  seen.bot.length = 0;
  assert.deepEqual(await (await get(`/api/servers/${GUILD}/access`, cookie)).json(), { roleIds: ["1"] });
  const denied = await get(`/api/servers/${SHARED}/access`, cookie);
  assert.equal(denied.status, 403);
  assert.equal((await denied.json()).error, "not_owner");

  const put = (headers: Record<string, string>) =>
    fetch(`${web}/api/servers/${GUILD}/access`, {
      method: "PUT", headers: { cookie, "content-type": "application/json", ...headers }, body: '{"roleIds":["1"],"userIds":[]}',
    });
  assert.equal((await put({})).status, 403, "CSRF 헤더 없이는 거부");
  assert.equal((await put({ "x-mcbot-request": "1" })).status, 200);
  assert.deepEqual(seen.putBodies.at(-1), { roleIds: ["1"], userIds: [] });
  assert.deepEqual(seen.bot, [
    `GET /api/guilds/${GUILD}/access user=${OWNER}`,
    `GET /api/guilds/${SHARED}/access user=${OWNER}`,
    `PUT /api/guilds/${GUILD}/access user=${OWNER}`,
  ]);
});

test("티켓 설정 · 안내문 · 역할 만들기는 로그인한 사용자의 ID로 봇에 전달된다", async () => {
  assert.equal((await get(`/api/servers/${GUILD}/ticket`)).status, 401);
  const cookie = await login();
  const send = (method: string, path: string, body: string, headers: Record<string, string> = { "x-mcbot-request": "1" }) =>
    fetch(`${web}/api/servers/${path}`, { method, headers: { cookie, "content-type": "application/json", ...headers }, body });

  seen.bot.length = 0;
  assert.deepEqual(await (await get(`/api/servers/${GUILD}/ticket`, cookie)).json(), { panel: null });
  assert.equal((await send("PUT", `${GUILD}/ticket`, '{"enabled":true}')).status, 200);
  assert.deepEqual(seen.putBodies.at(-1), { enabled: true });
  assert.deepEqual(await (await send("POST", `${GUILD}/ticket/panel`, '{"channelId":"7"}')).json(), { channelId: "7" });
  assert.deepEqual(await (await send("POST", `${GUILD}/roles`, '{"name":"문의"}')).json(), { name: "문의" });
  assert.deepEqual(seen.bot, [
    `GET /api/guilds/${GUILD}/ticket user=${OWNER}`,
    `PUT /api/guilds/${GUILD}/ticket user=${OWNER}`,
    `POST /api/guilds/${GUILD}/ticket/panel user=${OWNER}`,
    `POST /api/guilds/${GUILD}/roles user=${OWNER}`,
  ]);

  // CSRF 헤더가 없거나 서버 ID가 아니면 봇까지 가지 않는다.
  assert.equal((await send("POST", `${GUILD}/ticket/panel`, "{}", {})).status, 403);
  assert.equal((await send("POST", `${GUILD}/roles`, "{}", {})).status, 403);
  assert.equal((await send("POST", "abc/roles", "{}")).status, 404);
  assert.equal(seen.bot.length, 4);

  // 두 요청을 합쳐 1분에 10번까지
  const statuses: number[] = [];
  for (let i = 0; i < 9; i++) statuses.push((await send("POST", `${GUILD}/roles`, "{}")).status);
  assert.equal(statuses.filter((status) => status === 200).length, 8);
  assert.equal(statuses.at(-1), 429);
});

test("멤버 찾기는 검색어를 확인하고 너무 자주 하면 막는다", async () => {
  const cookie = await login();
  const search = (query: string) => get(`/api/servers/${GUILD}/members${query}`, cookie);
  assert.deepEqual(await (await search(`?q=${encodeURIComponent("별 & 빛")}`)).json(), [{ id: "5", name: "별 & 빛" }]);
  for (const query of ["", "?q=", "?q=%20", "?q=a&q=b", `?q=${"a".repeat(33)}`]) {
    assert.equal((await search(query)).status, 400, query);
  }
  const statuses: number[] = [];
  for (let i = 0; i < 40; i++) statuses.push((await search("?q=a")).status);
  assert.equal(statuses.filter((status) => status === 200).length, 39);
  assert.equal(statuses.at(-1), 429);
});

test("XP 카드는 로그인한 사용자 자신의 것만 조회 · 저장된다", async () => {
  const cookie = await login();
  seen.bot.length = 0;
  const card = await get("/api/me/card", cookie);
  assert.equal(card.status, 200);
  assert.equal((await card.json()).owner, OWNER);
  // 개인 설정 화면은 서버 소유 여부와 상관없이 통과 (화면 파일은 이 테스트에서 서빙하지 않으므로 404)
  assert.equal((await get("/me/card", cookie)).status, 404);

  const put = (headers: Record<string, string>, body: string) =>
    fetch(web + "/api/me/card", { method: "PUT", headers: { cookie, "content-type": "application/json", ...headers }, body });
  assert.equal((await put({}, '{"theme":"bold","accent":1}')).status, 403, "CSRF 헤더 없이는 거부");
  const saved = await put({ "x-mcbot-request": "1" }, '{"theme":"bold","accent":1,"banner":false}');
  assert.equal(saved.status, 200);
  assert.deepEqual(await saved.json(), { card: { theme: "bold", accent: 1, banner: false }, owner: OWNER });
  const invalid = await put({ "x-mcbot-request": "1" }, '{"theme":"nope","accent":0}');
  assert.equal(invalid.status, 422);
  assert.deepEqual((await invalid.json()).problems, ["없는 카드 테마예요."]);
  assert.deepEqual(seen.bot, [
    `GET /api/users/${OWNER}/card user=-`,
    `PUT /api/users/${OWNER}/card user=-`,
    `PUT /api/users/${OWNER}/card user=-`,
  ]);
});

test("XP 카드 미리보기는 PNG로만 내보낸다", async () => {
  const cookie = await login();
  seen.bot.length = 0;
  const image = await get("/api/me/card/preview?theme=bold&accent=2&banner=false&user=222", cookie);
  assert.equal(image.status, 200);
  assert.equal(image.headers.get("content-type"), "image/png");
  assert.equal(image.headers.get("cache-control"), "private, max-age=60");
  assert.deepEqual(Buffer.from(await image.arrayBuffer()), PNG);
  assert.equal((await get("/api/me/card/preview", cookie)).status, 200, "값이 없으면 저장된 모양");
  assert.deepEqual(seen.bot.filter((line) => line.startsWith("preview")), ["preview theme=bold&accent=2&banner=false", "preview "]);
  assert.ok(seen.bot.includes(`GET /api/users/${OWNER}/card/preview user=-`));

  for (const query of ["theme=../../guilds", "theme=bold&theme=dark", "accent=-1", "accent=1e3", "banner=yes"]) {
    assert.equal((await get(`/api/me/card/preview?${query}`, cookie)).status, 400, query);
  }
  const invalid = await get("/api/me/card/preview?theme=nope", cookie);
  assert.equal(invalid.status, 422);
  assert.equal((await invalid.json()).error, "invalid_settings");
  const notImage = await get("/api/me/card/preview?theme=html", cookie);
  assert.equal(notImage.status, 502);
  assert.match(notImage.headers.get("content-type")!, /json/);
});

test("XP 카드 미리보기는 한 사용자가 너무 자주 요청하면 잠시 막는다", async () => {
  const cookie = "mcbot_session=" + new Sealer("s".repeat(40)).seal({ userId: "333", name: "x", avatarUrl: null, accessToken: "t", expiresAt: Date.now() + 60_000 });
  const statuses = new Set<number>();
  for (let i = 0; i < 90; i++) statuses.add((await get("/api/me/card/preview?theme=dark", cookie)).status);
  assert.deepEqual([...statuses], [200]);
  const blocked = await get("/api/me/card/preview?theme=dark", cookie);
  assert.equal(blocked.status, 429);
  assert.ok(Number(blocked.headers.get("retry-after")) > 0);
  // 다른 사용자는 영향을 받지 않는다.
  assert.equal((await get("/api/me/card/preview?theme=dark", await login())).status, 200);
});

test("Discord 토큰이 더는 안 통하면 로그아웃시킨다", async () => {
  const cookie = await login();
  discordGuildsStatus = 401;
  try {
    const response = await get("/api/servers", cookie);
    assert.equal(response.status, 401);
    assert.equal(setCookies(response).mcbot_session, "");
  } finally {
    discordGuildsStatus = 200;
  }
  // 한 번 안 통한 세션은 다른 요청에서도 계속 막힌다.
  assert.equal((await get("/api/me/card", cookie)).status, 401);
});

test("로그아웃하면 복사해 둔 쿠키도 더는 쓸 수 없다", async () => {
  const cookie = await login();
  const other = await login();
  assert.equal((await get("/api/me/card", cookie)).status, 200);
  await fetch(web + "/auth/logout", { method: "POST", headers: { cookie, "x-mcbot-request": "1" } });

  const calls = discordUserCalls;
  const denied = await get("/api/me/card", cookie);
  assert.equal(denied.status, 401);
  assert.equal(setCookies(denied).mcbot_session, "");
  assert.equal((await fetch(`${web}/api/servers/${GUILD}/log`, {
    method: "PUT", headers: { cookie, "content-type": "application/json", "x-mcbot-request": "1" }, body: "{}",
  })).status, 401);
  assert.equal((await (await get("/api/session", cookie)).json()).user, null);
  assert.equal((await get("/servers", cookie)).headers.get("location"), "/");
  assert.equal((await get("/me/card", cookie)).headers.get("location"), "/");
  assert.equal(discordUserCalls, calls, "로그아웃한 세션 때문에 Discord에 묻지 않는다");
  // 따로 로그인한 다른 세션은 그대로
  assert.equal((await get("/api/me/card", other)).status, 200);
});

test("토큰 철회에 실패하면 뒤에서 다시 시도한다", async () => {
  const discord = new Discord(config);
  const calls = revokeCalls;
  revokeStatuses.push(500, 429);
  await discord.revoke("t", [1, 1, 1]);
  for (let i = 0; i < 100 && revokeCalls < calls + 3; i++) await new Promise((resolve) => setTimeout(resolve, 10));
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(revokeCalls, calls + 3, "성공하면 그만둔다");
});

test("서버를 다시 켜면 모르는 세션을 Discord에 확인한다", async () => {
  const cookie = await login();
  const restarted = await listen(createApp(config));
  const card = () => fetch(`${restarted}/api/me/card`, { headers: { cookie } });
  try {
    // Discord가 답하지 않으면 통과시키지도, 로그아웃시키지도 않는다.
    discordUserStatus = 500;
    const unknown = await card();
    assert.equal(unknown.status, 503);
    assert.equal((await unknown.json()).error, "discord_unavailable");
    assert.equal(unknown.headers.getSetCookie().length, 0);
    assert.notEqual((await (await fetch(`${restarted}/api/session`, { headers: { cookie } })).json()).user, null);

    // 로그아웃하면서 철회한 토큰
    const again = await listen(createApp(config));
    discordUserStatus = 401;
    const calls = discordUserCalls;
    const statuses = await Promise.all([1, 2, 3].map(async () => (await fetch(`${again}/api/me/card`, { headers: { cookie } })).status));
    assert.deepEqual(statuses, [401, 401, 401]);
    assert.equal(discordUserCalls, calls + 1, "동시에 온 요청은 한 번만 묻는다");
  } finally {
    discordUserStatus = 200;
  }
  const third = await listen(createApp(config));
  assert.equal((await fetch(`${third}/api/me/card`, { headers: { cookie } })).status, 200);
});

test("Discord에서 서버 목록을 읽지 못하면 503이고, 잠시 다시 묻지 않는다", async () => {
  const cookie = await login();
  const calls = discordGuildsCalls;
  discordGuildsStatus = 429;
  try {
    for (let i = 0; i < 3; i++) {
      const response = await get("/api/servers", cookie);
      assert.equal(response.status, 503);
      assert.equal((await response.json()).error, "discord_unavailable");
    }
    assert.equal(discordGuildsCalls, calls + 1);
  } finally {
    discordGuildsStatus = 200;
  }
});

test("확인한 지 오래된 세션은 다시 확인하고, 그때 Discord가 답하지 않으면 계속 쓰게 한다", async () => {
  let now = 1_000_000;
  let calls = 0;
  let answer: () => Promise<unknown> = async () => ({});
  const liveness = new SessionLiveness(() => (calls++, answer()), () => now);
  // sid가 없는 예전 쿠키
  const session: Session = { userId: OWNER, name: "x", avatarUrl: null, accessToken: "old", expiresAt: 0 };
  assert.equal(await liveness.check(session), "alive");
  assert.equal(await liveness.check(session), "alive");
  assert.equal(calls, 1);

  now += 10 * 60_000;
  answer = () => Promise.reject(new DiscordError(0, "연결 실패"));
  assert.equal(await liveness.check(session), "alive");
  assert.equal(await liveness.check(session), "alive");
  assert.equal(calls, 2, "10초 동안은 다시 묻지 않는다");

  now += 10_000;
  answer = () => Promise.reject(new DiscordError(401, "철회됨"));
  assert.equal(await liveness.check(session), "dead");
  assert.equal(calls, 3);

  // 확인하는 사이에 로그아웃하면 확인이 성공해도 막는다.
  let finish = () => {};
  answer = () => new Promise<void>((resolve) => (finish = resolve));
  const leaving: Session = { ...session, sid: "leaving" };
  const checking = liveness.check(leaving);
  liveness.markDead(leaving);
  finish();
  assert.equal(await checking, "dead");
  assert.equal(await liveness.check(leaving), "dead");
});

test("로그아웃은 CSRF 헤더가 필요하고 쿠키를 지운다", async () => {
  const cookie = await login();
  assert.equal((await fetch(web + "/auth/logout", { method: "POST", headers: { cookie } })).status, 403);
  const response = await fetch(web + "/auth/logout", { method: "POST", headers: { cookie, "x-mcbot-request": "1" } });
  assert.equal(response.status, 200);
  assert.match(response.headers.getSetCookie()[0], /^mcbot_session=; .*Max-Age=0/);
});

test("봇에 연결하지 못하면 502로 알린다", async () => {
  const down = createApp({
    port: 0, host: null, publicUrl: "http://web.test", discordClientId: "c", discordClientSecret: "s",
    discordApiUrl: config.discordApiUrl, discordAuthorizeUrl: "https://discord.test/authorize",
    sessionSecret: "s".repeat(40), botApiUrl: "http://127.0.0.1:1", botApiToken: BOT_TOKEN, supportUrl: null, clientDir: null,
  });
  const url = await listen(down);
  const cookie = "mcbot_session=" + new Sealer("s".repeat(40)).seal({ userId: OWNER, name: "x", avatarUrl: null, accessToken: "t", expiresAt: Date.now() + 60_000 });
  const response = await fetch(`${url}/api/servers/${GUILD}`, { headers: { cookie } });
  assert.equal(response.status, 502);
  assert.equal((await response.json()).error, "bot_unavailable");
  assert.equal((await (await fetch(`${url}/api/session`)).json()).bot, null);
});

test("설정값을 확인한다", () => {
  const env = {
    PUBLIC_URL: "https://mcbot.example/", DISCORD_CLIENT_ID: "1", DISCORD_CLIENT_SECRET: "2",
    SESSION_SECRET: "s".repeat(32), BOT_API_URL: "http://127.0.0.1:8090/", BOT_API_TOKEN: "t",
  };
  const config = loadConfig(env, null);
  assert.equal(config.publicUrl, "https://mcbot.example");
  assert.equal(config.botApiUrl, "http://127.0.0.1:8090");
  assert.equal(config.port, 8080);
  assert.equal(config.host, null);
  assert.equal(loadConfig({ ...env, HOST: "127.0.0.1" }, null).host, "127.0.0.1");
  assert.throws(() => loadConfig({ ...env, SESSION_SECRET: "short" }, null), /32자/);
  assert.throws(() => loadConfig({ ...env, DISCORD_CLIENT_SECRET: "" }, null), /DISCORD_CLIENT_SECRET/);
  assert.throws(() => loadConfig({ ...env, PUBLIC_URL: "mcbot.example" }, null), /PUBLIC_URL/);
});

test("빌드된 화면은 모든 화면 주소에서 index.html 로 서빙된다", async () => {
  const { mkdirSync, mkdtempSync, writeFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const clientDir = mkdtempSync(join(tmpdir(), "mcbot-client-"));
  writeFileSync(join(clientDir, "index.html"), "<!doctype html><title>MCBOT</title>");
  writeFileSync(join(clientDir, "app.js"), "console.log(1)");
  mkdirSync(join(clientDir, "assets"));
  writeFileSync(join(clientDir, "assets", "index-abc.js"), "console.log(1);".repeat(500));
  const url = await listen(createApp({
    port: 0, host: null, publicUrl: "http://web.test", discordClientId: "c", discordClientSecret: "s",
    discordApiUrl: "http://127.0.0.1:1", discordAuthorizeUrl: "https://discord.test/authorize",
    sessionSecret: "s".repeat(40), botApiUrl: "http://127.0.0.1:1", botApiToken: BOT_TOKEN, supportUrl: null, clientDir,
  }));
  for (const path of ["/", "/anything/else"]) {
    const response = await fetch(url + path);
    assert.equal(response.status, 200, path);
    assert.match(await response.text(), /<title>MCBOT<\/title>/, path);
  }
  assert.match((await fetch(url + "/app.js")).headers.get("content-type")!, /javascript/);
  // 이름에 해시가 붙는 파일은 오래 보관하고 압축한다. 새 버전을 가리키는 index.html 은 매번 확인하게 한다.
  const asset = await fetch(url + "/assets/index-abc.js", { headers: { "accept-encoding": "br" } });
  assert.equal(asset.headers.get("cache-control"), "public, max-age=31536000, immutable");
  assert.equal(asset.headers.get("content-encoding"), "br");
  assert.match(asset.headers.get("vary")!, /accept-encoding/i);
  assert.equal(await asset.text(), "console.log(1);".repeat(500));
  assert.equal((await fetch(url + "/")).headers.get("cache-control"), "no-cache");
  assert.equal((await fetch(url + "/assets/index-old.js")).headers.get("cache-control"), "no-cache");
  assert.equal((await fetch(url + "/api/nope")).status, 404);
  assert.equal(await (await fetch(url + "/healthz")).text(), "ok");
  assert.equal((await fetch(url + "/servers", { redirect: "manual" })).headers.get("location"), "/");
});
