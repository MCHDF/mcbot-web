import { useCallback } from "react";
import { Link, Navigate, NavLink, Route, Routes, useNavigate, useParams } from "react-router-dom";
import type { ApiError } from "../api";
import { useSession } from "../App";
import { dataCache } from "../cache";
import { GuildIcon, TopBar } from "../components/Chrome";
import type { GuildDetail, Settings } from "../types";
import { useCached } from "../useCached";
import { AccessSection } from "./sections/AccessSection";
import { CountChannelSection } from "./sections/CountChannelSection";
import { InfoSection } from "./sections/InfoSection";
import { LogSection } from "./sections/LogSection";
import { Overview } from "./sections/Overview";
import { TicketSection } from "./sections/TicketSection";

export interface SectionProps {
  detail: GuildDetail;
  onSaved: (settings: Settings) => void;
  /** 저장하려는데 로그인이 풀렸거나 더는 볼 권한이 없을 때 */
  onUnauthorized: (error: ApiError) => void;
}

export function Guild() {
  const { guildId = "" } = useParams();
  const { expire } = useSession();
  const navigate = useNavigate();

  // 주소를 직접 입력해 들어온 경우를 포함해, 볼 수 없는 서버면 목록으로 돌려보낸다.
  const turnAway = useCallback(
    (caught: ApiError) => {
      if (caught.status === 401) {
        expire();
        return;
      }
      // 더는 볼 수 없는 서버의 설정이 다음에 잠깐이라도 보이지 않게 한다.
      dataCache.forget(`/api/servers/${guildId}`);
      navigate("/servers", {
        replace: true,
        state: {
          notice:
            caught.status === 403
              ? "이 서버의 설정을 볼 권한이 없어요. 서버 소유자에게 접근 권한을 요청해 주세요."
              : "MCBOT이 없는 서버이거나 찾을 수 없는 서버예요.",
        },
      });
    },
    [expire, guildId, navigate],
  );

  const { data: detail, fresh, version, error, change, retry } = useCached<GuildDetail>(`/api/servers/${guildId}`, (caught) => {
    if (caught.status !== 401 && caught.status !== 403 && caught.status !== 404) return false;
    turnAway(caught);
    return true;
  });

  const onSaved = useCallback(
    (settings: Settings) => change((current) => ({ ...current, settings })),
    [change],
  );

  if (error) {
    return (
      <>
        <TopBar />
        <main className="page narrow">
          <div className="notice error" role="alert">
            <p>{error.message}</p>
            <button className="button" onClick={retry}>
              다시 시도
            </button>
          </div>
        </main>
      </>
    );
  }

  const base = `/servers/${guildId}`;
  const isOwner = detail?.viewer?.owner === true;
  const hasTicket = detail?.features?.includes("ticket") === true;
  const section: SectionProps | null = detail && { detail, onSaved, onUnauthorized: turnAway };

  return (
    <>
      <TopBar>
        {detail && (
          <Link to="/servers" className="topbar-guild" title="다른 서버 고르기">
            <GuildIcon name={detail.guild.name} iconUrl={detail.guild.iconUrl} size={26} />
            <span>{detail.guild.name}</span>
            <span className="topbar-switch">서버 바꾸기</span>
          </Link>
        )}
      </TopBar>
      <div className="guild-layout">
        <nav className="guild-nav" aria-label="설정 메뉴">
          {/* 상대 주소는 지금 열린 메뉴 아래로 붙으므로 항상 전체 주소를 쓴다. */}
          <NavLink to={base} end>
            개요
          </NavLink>
          <NavLink to={`${base}/log`}>로그</NavLink>
          <NavLink to={`${base}/count-channel`}>멤버 수 채널</NavLink>
          <NavLink to={`${base}/info`}>/info 공개 범위</NavLink>
          {hasTicket && <NavLink to={`${base}/ticket`}>티켓</NavLink>}
          {isOwner && <NavLink to={`${base}/access`}>접근 권한</NavLink>}
        </nav>
        <main className="guild-main refreshable" inert={section !== null && !fresh}>
          {section === null ? (
            <div className="loading" aria-busy="true">
              서버 정보를 불러오는 중…
            </div>
          ) : (
            <Routes>
              <Route index element={<Overview key={version} {...section} />} />
              <Route path="log" element={<LogSection key={version} {...section} />} />
              <Route path="count-channel" element={<CountChannelSection key={version} {...section} />} />
              <Route path="info" element={<InfoSection key={version} {...section} />} />
              {hasTicket && <Route path="ticket" element={<TicketSection {...section} />} />}
              {isOwner && <Route path="access" element={<AccessSection {...section} />} />}
              <Route path="*" element={<Navigate to={base} replace />} />
            </Routes>
          )}
        </main>
      </div>
    </>
  );
}
