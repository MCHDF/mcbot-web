import { createHash } from "node:crypto";
import { DiscordError } from "./discord.js";
import type { Session } from "./session.js";

/** 살아 있는 세션을 Discord에 다시 확인하는 간격. 다른 기기에서 토큰이 철회된 것을 늦어도 이 안에 알아챈다. */
const RECHECK_MS = 10 * 60_000;
/** Discord가 답하지 않을 때 다시 물어보기까지 기다리는 시간 */
const RETRY_MS = 10_000;
/** 기억해 두는 세션 수. 밀려난 세션은 다음 요청 때 Discord에 다시 확인할 뿐이다. */
const MAX_ENTRIES = 10_000;

/** alive: 써도 됨, dead: 로그아웃했거나 토큰이 철회됨, unknown: 한 번도 확인하지 못했고 지금 Discord도 답하지 않음 */
export type Liveness = "alive" | "dead" | "unknown";

interface Entry {
  dead: boolean;
  /** 마지막으로 살아 있음을 확인한 시각. 한 번도 확인하지 못했으면 0 */
  checkedAt: number;
  retryAt: number;
  pending: Promise<void> | null;
}

/**
 * 쿠키만으로는 로그아웃한 세션을 구분할 수 없으므로, 로그아웃한 세션을 서버가 기억한다.
 * 서버를 다시 켜면 기억이 사라지지만, 모르는 세션은 Discord 토큰이 아직 통하는지 먼저 확인하므로
 * 로그아웃할 때 철회한 토큰이 든 쿠키는 계속 거부된다.
 */
export class SessionLiveness {
  private readonly entries = new Map<string, Entry>();

  /** @param verify 토큰이 통하지 않으면 status가 401인 DiscordError를 던지는 확인 */
  constructor(private readonly verify: (accessToken: string) => Promise<unknown>, private readonly now = Date.now) {}

  /** 세션을 구분하는 값. sid가 없는 예전 쿠키는 토큰으로 구분한다. */
  static key(session: Session): string {
    return session.sid ?? createHash("sha256").update(session.accessToken).digest("base64url");
  }

  /** 방금 Discord로 로그인한 세션 */
  markAlive(session: Session): void {
    this.entry(session).checkedAt = this.now();
  }

  markDead(session: Session): void {
    this.entry(session).dead = true;
  }

  async check(session: Session): Promise<Liveness> {
    const entry = this.entry(session);
    const now = this.now();
    if (!entry.dead && now - entry.checkedAt >= RECHECK_MS && now >= entry.retryAt) {
      entry.pending ??= this.ask(session, entry).finally(() => {
        entry.pending = null;
      });
      await entry.pending;
    }
    // 기다리는 동안 로그아웃했을 수 있으므로 여기서 다시 본다.
    if (entry.dead) return "dead";
    return entry.checkedAt > 0 ? "alive" : "unknown";
  }

  private async ask(session: Session, entry: Entry): Promise<void> {
    try {
      await this.verify(session.accessToken);
      entry.checkedAt = this.now();
    } catch (error) {
      if (error instanceof DiscordError && error.status === 401) entry.dead = true;
      else entry.retryAt = this.now() + RETRY_MS;
    }
  }

  private entry(session: Session): Entry {
    const key = SessionLiveness.key(session);
    let entry = this.entries.get(key);
    if (!entry) {
      entry = { dead: false, checkedAt: 0, retryAt: 0, pending: null };
      this.entries.set(key, entry);
      if (this.entries.size > MAX_ENTRIES) this.entries.delete(this.entries.keys().next().value!);
    }
    return entry;
  }
}
