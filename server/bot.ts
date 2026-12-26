import type { Config } from "./config.js";

/** 봇 내부 API의 응답. 본문은 그대로 브라우저에 넘긴다. */
export interface BotResponse {
  status: number;
  body: unknown;
}

/** 봇이 그려 준 이미지 (XP 카드 미리보기). 실패하면 다른 응답처럼 JSON 오류가 온다. */
export interface BotImage {
  status: 200;
  png: Buffer;
}

/** 미리보기 한 장의 최대 크기. 카드는 보통 100KB 안팎 */
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

/** 봇 정보(이름, 서버 수)를 다시 묻지 않는 시간 */
const META_FRESH_MS = 60_000;
/** 이 시간까지는 기다리지 않게 전에 받은 봇 정보를 주고, 뒤에서 새로 묻는다. */
const META_STALE_MS = 10 * 60_000;

/**
 * 봇(Java)의 내부 API 호출.
 * 설정은 모두 봇이 저장한다. 봇이 메모리에 든 설정을 주기적으로 DB에 덮어쓰기 때문에,
 * 웹 서버가 DB를 직접 고치면 값이 되돌아간다.
 */
export class Bot {
  private metaCache: { at: number; response: BotResponse } | null = null;
  private metaPending: Promise<BotResponse> | null = null;

  constructor(private readonly config: Config, private readonly now = Date.now) {}

  /** 누구에게나 같은 정보이고 첫 화면마다 필요하므로 기억해 둔다. */
  async meta(): Promise<BotResponse> {
    const cached = this.metaCache;
    const age = cached ? this.now() - cached.at : Infinity;
    if (cached && age < META_FRESH_MS) return cached.response;
    // 동시에 여러 번 묻지 않는다. 실패는 기억하지 않아서, 봇이 꺼지면 다음 요청부터 드러난다.
    this.metaPending ??= this.request("GET", "/api/meta")
      .then((response) => {
        this.metaCache = response.status === 200 ? { at: this.now(), response } : null;
        return response;
      })
      .finally(() => {
        this.metaPending = null;
      });
    return cached && age < META_STALE_MS ? cached.response : this.metaPending;
  }

  /**
   * 이 사용자가 소유했거나, 관리자이거나, 소유자에게 접근 권한을 받은 서버.
   * 봇은 멤버를 모두 기억하지 않으므로, 관리자인지는 administratorOf로 알려 준 서버만 직접 확인한다.
   */
  managedGuilds(userId: string, administratorOf: string[]): Promise<BotResponse> {
    const query = administratorOf.length > 0 ? `?administrator=${administratorOf.join(",")}` : "";
    return this.request("GET", `/api/users/${userId}/guilds${query}`);
  }

  guild(guildId: string, userId: string): Promise<BotResponse> {
    return this.request("GET", `/api/guilds/${guildId}`, userId);
  }

  /** 접근 권한 (소유자만) */
  access(guildId: string, userId: string): Promise<BotResponse> {
    return this.request("GET", `/api/guilds/${guildId}/access`, userId);
  }

  /** 접근 권한을 줄 멤버 찾기 (소유자만) */
  searchMembers(guildId: string, userId: string, query: string): Promise<BotResponse> {
    return this.request("GET", `/api/guilds/${guildId}/members?${new URLSearchParams({ q: query })}`, userId);
  }

  ticket(guildId: string, userId: string): Promise<BotResponse> {
    return this.request("GET", `/api/guilds/${guildId}/ticket`, userId);
  }

  /** 저장된 설정으로 티켓 안내문을 채널에 올린다. */
  postTicketPanel(guildId: string, userId: string, body: unknown): Promise<BotResponse> {
    return this.request("POST", `/api/guilds/${guildId}/ticket/panel`, userId, body);
  }

  /** 권한이 없는 새 역할을 만든다. */
  createRole(guildId: string, userId: string, body: unknown): Promise<BotResponse> {
    return this.request("POST", `/api/guilds/${guildId}/roles`, userId, body);
  }

  updateSetting(guildId: string, setting: string, userId: string, body: unknown): Promise<BotResponse> {
    return this.request("PUT", `/api/guilds/${guildId}/${setting}`, userId, body);
  }

  /** 로그인한 사용자 자신의 XP 카드 설정 */
  card(userId: string): Promise<BotResponse> {
    return this.request("GET", `/api/users/${userId}/card`);
  }

  updateCard(userId: string, body: unknown): Promise<BotResponse> {
    return this.request("PUT", `/api/users/${userId}/card`, undefined, body);
  }

  /** 고른 모양으로 그린 XP 카드. 저장하지는 않는다. */
  async cardPreview(userId: string, query: URLSearchParams): Promise<BotResponse | BotImage> {
    const path = `/api/users/${userId}/card/preview`;
    try {
      const response = await fetch(`${this.config.botApiUrl}${path}?${query}`, {
        headers: { Authorization: `Bearer ${this.config.botApiToken}` },
        signal: AbortSignal.timeout(20_000),
      });
      if (response.status === 401) {
        console.error("봇 API가 토큰을 거부했습니다. BOT_API_TOKEN 과 봇의 DASHBOARD_API_TOKEN 을 확인하세요.");
        return unavailable();
      }
      if (!response.ok) return { status: response.status, body: await response.json() };
      const png = Buffer.from(await response.arrayBuffer());
      // 이미지가 아닌 것을 이미지라고 내보내지 않는다. (예전 봇은 이 주소를 모른다 → 위에서 404로 끝남)
      if (response.headers.get("content-type") !== "image/png" || png.length > MAX_IMAGE_BYTES) {
        console.error(`봇 API가 카드 이미지가 아닌 응답을 보냈습니다 (GET ${path})`);
        return unavailable();
      }
      return { status: 200, png };
    } catch (error) {
      console.error(`봇 API 호출 실패 (GET ${path}):`, error instanceof Error ? error.message : error);
      return unavailable();
    }
  }

  private async request(method: string, path: string, userId?: string, body?: unknown): Promise<BotResponse> {
    const headers: Record<string, string> = { Authorization: `Bearer ${this.config.botApiToken}` };
    if (userId) headers["X-User-Id"] = userId;
    if (body !== undefined) headers["Content-Type"] = "application/json";
    try {
      const response = await fetch(`${this.config.botApiUrl}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(10_000),
      });
      if (response.status === 401) {
        // 토큰이 안 맞는 건 설정 문제이므로 사용자에게는 봇 연결 오류로 보여 준다.
        console.error("봇 API가 토큰을 거부했습니다. BOT_API_TOKEN 과 봇의 DASHBOARD_API_TOKEN 을 확인하세요.");
        return unavailable();
      }
      return { status: response.status, body: await response.json() };
    } catch (error) {
      console.error(`봇 API 호출 실패 (${method} ${path}):`, error instanceof Error ? error.message : error);
      return unavailable();
    }
  }
}

function unavailable(): BotResponse {
  return {
    status: 502,
    body: { error: "bot_unavailable", message: "봇에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.", problems: [] },
  };
}
