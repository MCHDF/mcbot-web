import { Link, NavLink } from "react-router-dom";
import { useSession } from "../App";
import { BarSnow, useWinter, WinterToggle } from "../winter/Winter";

/** 로그인한 화면 위쪽의 막대 */
export function TopBar({ children }: { children?: React.ReactNode }) {
  const { session, logout } = useSession();
  const user = session.user;
  const winter = useWinter();
  return (
    <header className="topbar">
      {winter && <BarSnow />}
      <Link to={user ? "/servers" : "/"} className="wordmark">
        MCBOT <span>관리</span>
      </Link>
      {user && (
        <nav className="topbar-nav" aria-label="주 메뉴">
          <NavLink to="/servers">서버 관리</NavLink>
          <NavLink to="/me">내 XP 카드</NavLink>
        </nav>
      )}
      <div className="topbar-middle">{children}</div>
      {user && (
        <div className="topbar-user">
          {user.avatarUrl && <img src={user.avatarUrl} alt="" width={28} height={28} />}
          <span className="topbar-name">{user.name}</span>
          <WinterToggle compact />
          <button className="button quiet" onClick={() => void logout()}>
            로그아웃
          </button>
        </div>
      )}
    </header>
  );
}

/** 서버 아이콘. 아이콘이 없으면 Discord처럼 이름 첫 글자를 보여 준다. */
export function GuildIcon({ name, iconUrl, size = 44 }: { name: string; iconUrl: string | null; size?: number }) {
  if (iconUrl) {
    return <img className="guild-icon" src={iconUrl} alt="" width={size} height={size} />;
  }
  return (
    <span className="guild-icon placeholder" style={{ width: size, height: size, fontSize: size * 0.42 }} aria-hidden="true">
      {[...name.trim()][0] ?? "?"}
    </span>
  );
}

export function Switch(props: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  disabled?: boolean;
  /** 저장하는 동안처럼 잠깐 못 누르게 할 때. disabled와 달리 키보드 포커스를 잃지 않는다. */
  busy?: boolean;
  /** 화면에 글자를 따로 적었을 때는 스위치 옆 글자를 숨김 */
  hideLabel?: boolean;
}) {
  return (
    <label className={"switch" + (props.disabled || props.busy ? " disabled" : "")}>
      <input
        type="checkbox"
        role="switch"
        checked={props.checked}
        disabled={props.disabled}
        aria-disabled={props.busy || undefined}
        onChange={(event) => !props.busy && props.onChange(event.target.checked)}
      />
      <span className="switch-track" aria-hidden="true" />
      <span className={props.hideLabel ? "visually-hidden" : "switch-label"}>{props.label}</span>
    </label>
  );
}
