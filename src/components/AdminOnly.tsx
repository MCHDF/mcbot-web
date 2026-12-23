import type { GuildDetail } from "../types";

/**
 * 서버 소유자나 "관리자" 권한이 있는 사람인지. 접근 권한만 받은 사람은 바꿀 수 없는 설정이 있다.
 * 이 값을 보내지 않는 예전 봇은 막지 않으므로 바꿀 수 있는 것으로 본다. 실제 확인은 저장할 때 봇이 한다.
 */
export function isAdministrator(detail: GuildDetail): boolean {
  return detail.viewer?.administrator !== false;
}

/** 잠긴 설정 옆에 붙이는 이유 */
export function AdminOnlyHint({ what }: { what: string }) {
  return <p className="hint">{what} 서버 소유자나 관리자 권한이 있는 사람만 바꿀 수 있어요.</p>;
}
