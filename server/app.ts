import { randomBytes, timingSafeEqual } from "node:crypto";
import path from "node:path";
import compression from "compression";
import express, { type NextFunction, type Request, type Response } from "express";
import { Bot, type BotResponse } from "./bot.js";
import type { Config } from "./config.js";
import { Discord, DiscordError, type DiscordGuild } from "./discord.js";
import { SessionLiveness } from "./liveness.js";
import { cookie, parseCookies, Sealer, type Session } from "./session.js";

const SESSION_COOKIE = "mcbot_session";
const STATE_COOKIE = "mcbot_oauth_state";
/** 브라우저의 다른 사이트는 이 헤더를 붙여 보낼 수 없다 (CORS를 열지 않았으므로). 설정 변경 요청의 CSRF 방지용 */
const CSRF_HEADER = "x-mcbot-request";
const SNOWFLAKE = /^[0-9]{1,20}$/;
const SETTINGS = new Set(["log", "count-channel", "info-others", "access", "ticket"]);
/** XP 카드 미리보기는 봇이 그때그때 그리므로, 한 사용자가 1분에 요청할 수 있는 횟수를 둔다. */
const PREVIEWS_PER_MINUTE = 90;
/** 멤버 찾기는 봇이 Discord에 물어보는데, 그 요청 한도를 봇의 다른 기능과 함께 쓴다. */
const SEARCHES_PER_MINUTE = 40;
/** 안내문 올리기와 역할 만들기는 누를 때마다 Discord에 새로 만들어지므로 적게 둔다. */
const CREATIONS_PER_MINUTE = 10;
/** 소유했거나 관리자인 서버 목록을 Discord에 다시 묻지 않는 시간. Discord 요청 제한에 걸리지 않게 함 */
const GUILD_CACHE_MS = 30_000;
/** 목록을 읽지 못했을 때 다시 물어보기까지 기다리는 시간 */
const GUILD_RETRY_MS = 10_000;

interface ManagedBotGuild {
  id: string;
  name: string;
  iconUrl: string | null;
  memberCount: number;
  /** 접근 권한 기능이 없는 예전 봇은 보내지 않는다. 그런 봇은 소유한 서버만 알려 준다. */
  owner?: boolean;
  /** 소유자이거나 관리자인지. 관리자가 들어올 수 없던 예전 봇은 보내지 않는다. */
  administrator?: boolean;
}

type AuthedRequest = Request & { session: Session };

export function createApp(config: Config) {
  const app = express();
  const sealer = new Sealer(config.sessionSecret);
  const discord = new Discord(config);
  const bot = new Bot(config);
  const secure = config.publicUrl.startsWith("https://");
  const liveness = new SessionLiveness((accessToken) => discord.user(accessToken));
  /** 세션별로 소유했거나 관리자인 서버 목록. 읽는 중인 요청도 담아 두어 동시에 여러 번 묻지 않는다. */
  const guildCache = new Map<string, { until: number; guilds: Promise<DiscordGuild[]> }>();
  const previewLimit = perMinute(PREVIEWS_PER_MINUTE);
  const searchLimit = perMinute(SEARCHES_PER_MINUTE);
  const creationLimit = perMinute(CREATIONS_PER_MINUTE);

  app.disable("x-powered-by");
  // 리버스 프록시(nginx 등) 한 단계 뒤에서 동작
  app.set("trust proxy", 1);
  app.use(express.json({ limit: "64kb" }));

  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "same-origin");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; img-src 'self' https://cdn.discordapp.com data:; style-src 'self' 'unsafe-inline'; " +
        "frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
    );
    if (secure) res.setHeader("Strict-Transport-Security", "max-age=15552000");
    next();
  });

  /** 컨테이너 상태 확인용. 웹 서버가 떠 있는지만 본다 (봇 연결 여부와 무관) */
  app.get("/healthz", (_req, res) => {
    res.type("text/plain").send("ok");
  });

  // ------------------------------------------------------------------ 세션

  const readSession = (req: Request): Session | null => {
    const session = sealer.open<Session>(parseCookies(req.headers.cookie)[SESSION_COOKIE]);
    if (!session || typeof session.userId !== "string" || !SNOWFLAKE.test(session.userId)) return null;
    if (typeof session.expiresAt !== "number" || session.expiresAt <= Date.now()) return null;
    return session;
  };

  const clearSession = (res: Response) => {
    res.append("Set-Cookie", cookie(SESSION_COOKIE, "", { maxAgeSeconds: 0, secure }));
  };

  /** 로그아웃했거나 토큰이 철회된 세션이면 쿠키를 지우고 null. Discord에 확인하지 못한 세션은 verified가 false */
  const liveSession = async (req: Request, res: Response): Promise<{ session: Session; verified: boolean } | null> => {
    const session = readSession(req);
    if (!session) return null;
    const state = await liveness.check(session);
    if (state === "dead") {
      clearSession(res);
      return null;
    }
    return { session, verified: state === "alive" };
  };

  const requireSession = async (req: Request, res: Response, next: NextFunction) => {
    const live = await liveSession(req, res);
    if (!live) {
      res.status(401).json({ error: "unauthenticated", message: "로그인이 필요해요.", problems: [] });
      return;
    }
    if (!live.verified) {
      discordUnavailable(res);
      return;
    }
    const { session } = live;
    (req as AuthedRequest).session = session;
    next();
  };

  const requireCsrfHeader = (req: Request, res: Response, next: NextFunction) => {
    if (req.headers[CSRF_HEADER] !== "1") {
      res.status(403).json({ error: "forbidden", message: "허용되지 않은 요청이에요.", problems: [] });
      return;
    }
    next();
  };

  /** Discord 기준으로 이 사용자가 소유했거나 관리자인 서버. Discord 토큰이 더는 안 통하면 null */
  const discordGuilds = async (session: Session): Promise<DiscordGuild[] | null> => {
    const key = SessionLiveness.key(session);
    let cached = guildCache.get(key);
    if (!cached || Date.now() >= cached.until) {
      const entry = { until: Infinity, guilds: discord.administeredGuilds(session.accessToken) };
      entry.guilds.then(
        () => (entry.until = Date.now() + GUILD_CACHE_MS),
        () => (entry.until = Date.now() + GUILD_RETRY_MS),
      );
      guildCache.set(key, entry);
      if (guildCache.size > 5000) guildCache.delete(guildCache.keys().next().value!);
      cached = entry;
    }
    try {
      return await cached.guilds;
    } catch (error) {
      if (error instanceof DiscordError && error.status === 401) {
        liveness.markDead(session);
        return null;
      }
      throw error;
    }
  };

  // ------------------------------------------------------------------ 로그인

  app.get("/auth/login", (_req, res) => {
    const state = randomBytes(24).toString("base64url");
    res.append("Set-Cookie", cookie(STATE_COOKIE, state, { maxAgeSeconds: 600, secure }));
    res.redirect(discord.authorizeUrl(state));
  });

  app.get("/auth/callback", async (req, res) => {
    const expected = parseCookies(req.headers.cookie)[STATE_COOKIE] ?? "";
    res.append("Set-Cookie", cookie(STATE_COOKIE, "", { maxAgeSeconds: 0, secure }));

    const state = typeof req.query.state === "string" ? req.query.state : "";
    const code = typeof req.query.code === "string" ? req.query.code : "";
    if (typeof req.query.error === "string") {
      // Discord 화면에서 '취소'를 누른 경우
      res.redirect("/?login=cancelled");
      return;
    }
    if (!expected || !code || !sameText(state, expected)) {
      res.redirect("/?login=failed");
      return;
    }
    try {
      const token = await discord.exchangeCode(code);
      const user = await discord.user(token.accessToken);
      const maxAgeSeconds = Math.max(60, Math.min(token.expiresInSeconds, 7 * 24 * 3600));
      const session: Session = {
        sid: randomBytes(18).toString("base64url"),
        userId: user.id,
        name: user.name,
        avatarUrl: user.avatarUrl,
        accessToken: token.accessToken,
        expiresAt: Date.now() + maxAgeSeconds * 1000,
      };
      liveness.markAlive(session);
      res.append("Set-Cookie", cookie(SESSION_COOKIE, sealer.seal(session), { maxAgeSeconds, secure }));
      res.redirect("/servers");
    } catch (error) {
      console.error("로그인 실패:", error instanceof Error ? error.message : error);
      res.redirect("/?login=failed");
    }
  });

  app.post("/auth/logout", requireCsrfHeader, async (req, res) => {
    const session = readSession(req);
    if (session) {
      // Discord의 답을 기다리는 동안에도 이 쿠키를 쓸 수 없게 먼저 막는다.
      liveness.markDead(session);
      guildCache.delete(SessionLiveness.key(session));
      await discord.revoke(session.accessToken);
    }
    clearSession(res);
    res.json({ ok: true });
  });

  // ------------------------------------------------------------------ API

  app.use("/api", (_req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    next();
  });

  /** 첫 화면에 필요한 정보. 로그인하지 않아도 볼 수 있음 */
  app.get("/api/session", async (req, res) => {
    const [live, meta] = await Promise.all([liveSession(req, res), bot.meta()]);
    const session = live?.session;
    res.json({
      user: session ? { id: session.userId, name: session.name, avatarUrl: session.avatarUrl } : null,
      bot: meta.status === 200 ? meta.body : null,
      supportUrl: config.supportUrl,
    });
  });

  /** 소유했거나, 관리자이거나, 접근 권한을 받은 서버 목록. 소유한 서버 중 봇이 없는 서버는 초대 링크를 보여 준다. */
  app.get("/api/servers", requireSession, async (req, res) => {
    const { session } = req as AuthedRequest;
    const guilds = await discordGuilds(session);
    if (guilds === null) {
      clearSession(res);
      res.status(401).json({ error: "unauthenticated", message: "로그인이 만료됐어요. 다시 로그인해 주세요.", problems: [] });
      return;
    }
    const administratorOf = guilds.filter((guild) => !guild.owner).map((guild) => guild.id);
    const managed = await bot.managedGuilds(session.userId, administratorOf);
    if (managed.status !== 200) {
      res.status(managed.status).json(managed.body);
      return;
    }
    const botGuilds = new Map((managed.body as ManagedBotGuild[]).map((guild) => [guild.id, guild]));
    const servers = [
      // 봇이 아는 서버가 기준. Discord 목록은 30초 늦을 수 있음
      ...[...botGuilds.values()].map((guild) => {
        const owner = guild.owner !== false;
        return { ...guild, owner, administrator: guild.administrator ?? owner, botPresent: true };
      }),
      // 관리자이기만 한 서버는 봇이 있는데도 확인하지 못해 빠졌을 수 있어 "봇이 없는 서버"로 보여 주지 않는다.
      ...guilds
        .filter((guild) => guild.owner && !botGuilds.has(guild.id))
        .map((guild) => ({ ...guild, memberCount: null, botPresent: false })),
    ];
    res.json({ servers });
  });

  app.get("/api/servers/:id", requireSession, async (req, res) => {
    const { session } = req as AuthedRequest;
    const id = String(req.params.id);
    if (!SNOWFLAKE.test(id)) {
      res.status(404).json({ error: "guild_not_found", message: "서버를 찾을 수 없어요.", problems: [] });
      return;
    }
    // 볼 권한이 있는지는 봇이 직접 확인한다.
    const result = await bot.guild(id, session.userId);
    res.status(result.status).json(result.body);
  });

  app.get("/api/servers/:id/access", requireSession, async (req, res) => {
    const { session } = req as AuthedRequest;
    const id = String(req.params.id);
    if (!SNOWFLAKE.test(id)) {
      res.status(404).json({ error: "guild_not_found", message: "서버를 찾을 수 없어요.", problems: [] });
      return;
    }
    const result = await bot.access(id, session.userId);
    res.status(result.status).json(result.body);
  });

  app.get("/api/servers/:id/members", requireSession, async (req, res) => {
    const { session } = req as AuthedRequest;
    const id = String(req.params.id);
    if (!SNOWFLAKE.test(id)) {
      res.status(404).json({ error: "guild_not_found", message: "서버를 찾을 수 없어요.", problems: [] });
      return;
    }
    const query = typeof req.query.q === "string" ? req.query.q.trim() : "";
    if (!query || query.length > 32) {
      res.status(400).json({ error: "bad_request", message: "검색어는 1~32자로 입력해 주세요.", problems: [] });
      return;
    }
    const wait = searchLimit(session.userId);
    if (wait > 0) {
      res.setHeader("Retry-After", String(wait));
      res.status(429).json({ error: "too_many_requests", message: "너무 자주 찾았어요. 잠시 후 다시 시도해 주세요.", problems: [] });
      return;
    }
    const result = await bot.searchMembers(id, session.userId, query);
    res.status(result.status).json(result.body);
  });

  app.get("/api/servers/:id/ticket", requireSession, async (req, res) => {
    const { session } = req as AuthedRequest;
    const id = String(req.params.id);
    if (!SNOWFLAKE.test(id)) {
      res.status(404).json({ error: "guild_not_found", message: "서버를 찾을 수 없어요.", problems: [] });
      return;
    }
    const result = await bot.ticket(id, session.userId);
    res.status(result.status).json(result.body);
  });

  /** Discord에 무언가를 새로 만드는 요청 */
  const creation = (create: (guildId: string, userId: string, body: unknown) => Promise<BotResponse>) =>
    async (req: Request, res: Response) => {
      const { session } = req as AuthedRequest;
      const id = String(req.params.id);
      if (!SNOWFLAKE.test(id)) {
        res.status(404).json({ error: "guild_not_found", message: "서버를 찾을 수 없어요.", problems: [] });
        return;
      }
      const wait = creationLimit(session.userId);
      if (wait > 0) {
        res.setHeader("Retry-After", String(wait));
        res.status(429).json({ error: "too_many_requests", message: "너무 자주 요청했어요. 잠시 후 다시 시도해 주세요.", problems: [] });
        return;
      }
      const result = await create(id, session.userId, req.body ?? {});
      res.status(result.status).json(result.body);
    };

  app.post("/api/servers/:id/ticket/panel", requireSession, requireCsrfHeader,
    creation((id, userId, body) => bot.postTicketPanel(id, userId, body)));
  app.post("/api/servers/:id/roles", requireSession, requireCsrfHeader,
    creation((id, userId, body) => bot.createRole(id, userId, body)));

  app.put("/api/servers/:id/:setting", requireSession, requireCsrfHeader, async (req, res) => {
    const { session } = req as AuthedRequest;
    const id = String(req.params.id);
    const setting = String(req.params.setting);
    if (!SNOWFLAKE.test(id) || !SETTINGS.has(setting)) {
      res.status(404).json({ error: "not_found", message: "없는 주소예요.", problems: [] });
      return;
    }
    const result = await bot.updateSetting(id, setting, session.userId, req.body ?? {});
    res.status(result.status).json(result.body);
  });

  // ---- 개인 설정. 서버 소유자가 아니어도 쓸 수 있고, 항상 로그인한 사용자 자신의 것만 다룬다.

  app.get("/api/me/card", requireSession, async (req, res) => {
    const { session } = req as AuthedRequest;
    const result = await bot.card(session.userId);
    res.status(result.status).json(result.body);
  });

  app.put("/api/me/card", requireSession, requireCsrfHeader, async (req, res) => {
    const { session } = req as AuthedRequest;
    const result = await bot.updateCard(session.userId, req.body ?? {});
    res.status(result.status).json(result.body);
  });

  /** 고른 테마 · 색으로 그린 내 XP 카드 (PNG). 화면이 <img> 로 바로 쓴다. */
  app.get("/api/me/card/preview", requireSession, async (req, res) => {
    const { session } = req as AuthedRequest;
    const query = new URLSearchParams();
    for (const [name, pattern] of [["theme", /^[a-z0-9_-]{1,16}$/], ["accent", /^[0-9]{1,2}$/], ["banner", /^(true|false)$/]] as const) {
      const value = req.query[name];
      if (value === undefined) continue;
      if (typeof value !== "string" || !pattern.test(value)) {
        res.status(400).json({ error: "bad_request", message: "요청 형식이 잘못됐어요.", problems: [] });
        return;
      }
      query.set(name, value);
    }

    const wait = previewLimit(session.userId);
    if (wait > 0) {
      res.setHeader("Retry-After", String(wait));
      res.status(429).json({ error: "too_many_requests", message: "미리보기를 너무 자주 요청했어요. 잠시 후 다시 시도해 주세요.", problems: [] });
      return;
    }

    const result = await bot.cardPreview(session.userId, query);
    if ("png" in result) {
      // 같은 모양을 다시 고르면 브라우저가 받아 둔 그림을 쓴다. 로그인한 본인만 보는 그림이므로 private
      res.setHeader("Cache-Control", "private, max-age=60");
      res.type("image/png").send(result.png);
      return;
    }
    res.status(result.status).json(result.body);
  });

  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "not_found", message: "없는 주소예요.", problems: [] });
  });

  // ------------------------------------------------------------------ 화면

  /**
   * 주소를 직접 입력해 들어오는 경우의 확인.
   * 로그인하지 않았으면 첫 화면으로, 볼 권한이 없는 서버(또는 봇이 없는 서버)면 서버 목록으로 돌려보낸다.
   * 화면(src/)과 API도 같은 확인을 하므로 여기를 지나쳐도 설정은 보이지 않는다.
   */
  app.get(["/servers", "/servers/*rest"], async (req, res, next) => {
    const session = (await liveSession(req, res))?.session;
    if (!session) {
      res.redirect("/");
      return;
    }
    const guildId = req.path.split("/")[2];
    if (guildId) {
      const managed = SNOWFLAKE.test(guildId) ? await bot.managedGuilds(session.userId, [guildId]) : null;
      // 봇에 연결하지 못했을 때는 화면이 오류를 안내하도록 그대로 보낸다.
      const reachable = managed?.status === 200;
      const allowed = reachable && (managed.body as ManagedBotGuild[]).some((guild) => guild.id === guildId);
      if (!managed || (reachable && !allowed)) {
        res.redirect("/servers");
        return;
      }
    }
    next();
  });

  /** 개인 설정 화면도 로그인해야 볼 수 있다. */
  app.get(["/me", "/me/*rest"], async (req, res, next) => {
    if (!(await liveSession(req, res))) {
      res.redirect("/");
      return;
    }
    next();
  });

  if (config.clientDir) {
    const clientDir = config.clientDir;
    // 화면 파일만 압축한다. 로그인한 사람의 정보가 든 /api 응답은 위에서 이미 끝나 여기까지 오지 않는다.
    app.use(compression());
    // 빌드가 만든 파일은 내용이 바뀌면 이름도 바뀌므로, 브라우저가 다시 묻지 않게 한다.
    app.use("/assets", express.static(path.join(clientDir, "assets"), { index: false, maxAge: "1y", immutable: true }));
    app.use(express.static(clientDir, { index: false, maxAge: "1h" }));
    app.get("/{*rest}", (_req, res) => {
      res.setHeader("Cache-Control", "no-cache");
      res.sendFile(path.join(clientDir, "index.html"));
    });
  }

  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (error instanceof DiscordError) {
      console.error("Discord 요청 실패:", error.status, error.message);
      discordUnavailable(res);
      return;
    }
    const status = (error as { status?: number }).status;
    if (status && status >= 400 && status < 500) {
      // 잘못된 JSON, 너무 큰 본문 등
      res.status(status).json({ error: "bad_request", message: "요청 형식이 잘못됐어요.", problems: [] });
      return;
    }
    console.error("요청 처리 실패:", error);
    res.status(500).json({ error: "internal", message: "요청을 처리하지 못했어요.", problems: [] });
  });

  return app;
}

function discordUnavailable(res: Response): void {
  res.status(503).json({ error: "discord_unavailable", message: "Discord에 확인하지 못했어요. 잠시 후 다시 시도해 주세요.", problems: [] });
}

/** 한 사용자가 1분에 max번까지만 하게 한다. 돌려주는 값은 더 기다려야 하는 초이고, 0이면 해도 된다. */
function perMinute(max: number): (userId: string) => number {
  const windows = new Map<string, { since: number; count: number }>();
  return (userId) => {
    const now = Date.now();
    let window = windows.get(userId);
    if (!window || now - window.since >= 60_000) {
      window = { since: now, count: 0 };
      windows.set(userId, window);
      if (windows.size > 5000) windows.delete(windows.keys().next().value!);
    }
    return ++window.count > max ? Math.ceil((window.since + 60_000 - now) / 1000) : 0;
  };
}

function sameText(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
