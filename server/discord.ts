import type { Config } from "./config.js";

export interface DiscordUser {
  id: string;
  name: string;
  avatarUrl: string | null;
}

export interface DiscordGuild {
  id: string;
  name: string;
  iconUrl: string | null;
  owner: boolean;
  /** "관리자" 권한이 있는지. 소유자도 true */
  administrator: boolean;
}

/** Discord 권한 값에서 "관리자"(ADMINISTRATOR)에 해당하는 비트 */
const ADMINISTRATOR = 1n << 3n;

export interface Token {
  accessToken: string;
  expiresInSeconds: number;
}

/** status는 Discord가 돌려준 HTTP 상태. 답을 받지 못했으면 0 */
export class DiscordError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
  }
}

/** 로그인에 쓰는 Discord OAuth2 호출. scope: identify(누구인지), guilds(어느 서버의 소유자 · 관리자인지) */
export class Discord {
  static readonly SCOPE = "identify guilds";

  constructor(private readonly config: Config) {}

  get redirectUri(): string {
    return `${this.config.publicUrl}/auth/callback`;
  }

  authorizeUrl(state: string): string {
    const url = new URL(this.config.discordAuthorizeUrl);
    url.searchParams.set("client_id", this.config.discordClientId);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("redirect_uri", this.redirectUri);
    url.searchParams.set("scope", Discord.SCOPE);
    url.searchParams.set("state", state);
    url.searchParams.set("prompt", "none");
    return url.toString();
  }

  async exchangeCode(code: string): Promise<Token> {
    const response = await fetch(`${this.config.discordApiUrl}/oauth2/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: this.redirectUri,
        client_id: this.config.discordClientId,
        client_secret: this.config.discordClientSecret,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      throw new DiscordError(response.status, "Discord 로그인 코드를 확인하지 못했어요.");
    }
    const json = (await response.json()) as { access_token: string; expires_in: number; scope?: string };
    const scopes = (json.scope ?? "").split(" ");
    if (!scopes.includes("identify") || !scopes.includes("guilds")) {
      throw new DiscordError(403, "필요한 권한(identify, guilds)을 허용하지 않았어요.");
    }
    return { accessToken: json.access_token, expiresInSeconds: json.expires_in };
  }

  async user(accessToken: string): Promise<DiscordUser> {
    const json = await this.get<{ id: string; username: string; global_name?: string | null; avatar?: string | null }>(
      "/users/@me",
      accessToken,
    );
    return {
      id: json.id,
      name: json.global_name || json.username,
      avatarUrl: json.avatar ? `https://cdn.discordapp.com/avatars/${json.id}/${json.avatar}.png?size=64` : null,
    };
  }

  /** 이 사용자가 소유했거나 관리자인 서버 (봇이 없는 서버 포함) */
  async administeredGuilds(accessToken: string): Promise<DiscordGuild[]> {
    const guilds = await this.get<{ id: string; name: string; icon?: string | null; owner?: boolean; permissions?: string }[]>(
      "/users/@me/guilds",
      accessToken,
    );
    return guilds
      .map((guild) => ({
        id: guild.id,
        name: guild.name,
        iconUrl: guild.icon ? `https://cdn.discordapp.com/icons/${guild.id}/${guild.icon}.png?size=96` : null,
        owner: guild.owner === true,
        administrator: guild.owner === true || (BigInt(guild.permissions ?? 0) & ADMINISTRATOR) !== 0n,
      }))
      .filter((guild) => guild.administrator);
  }

  /**
   * 로그아웃할 때 토큰을 없앤다. 서버를 다시 켠 뒤에도 그 쿠키를 거부하려면 토큰이 실제로 철회돼 있어야 하므로,
   * 실패하면 뒤에서 몇 번 더 시도한다. 첫 시도만 기다린다.
   */
  async revoke(accessToken: string, retryDelays: readonly number[] = [10_000, 60_000, 600_000]): Promise<void> {
    if (await this.tryRevoke(accessToken)) return;
    const [delay, ...rest] = retryDelays;
    if (delay === undefined) {
      console.error("로그아웃한 Discord 토큰을 철회하지 못했습니다.");
      return;
    }
    setTimeout(() => void this.revoke(accessToken, rest), delay).unref();
  }

  private async tryRevoke(accessToken: string): Promise<boolean> {
    try {
      const response = await fetch(`${this.config.discordApiUrl}/oauth2/token/revoke`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          token: accessToken,
          client_id: this.config.discordClientId,
          client_secret: this.config.discordClientSecret,
        }),
        signal: AbortSignal.timeout(5_000),
      });
      return response.ok;
    } catch {
      return false;
    }
  }

  private async get<T>(path: string, accessToken: string): Promise<T> {
    try {
      const response = await fetch(`${this.config.discordApiUrl}${path}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) {
        throw new DiscordError(response.status, "Discord에서 정보를 가져오지 못했어요.");
      }
      return (await response.json()) as T;
    } catch (error) {
      if (error instanceof DiscordError) throw error;
      // 연결 실패, 시간 초과, 깨진 응답
      throw new DiscordError(0, `Discord에 연결하지 못했어요. (${error instanceof Error ? error.message : error})`);
    }
  }
}
