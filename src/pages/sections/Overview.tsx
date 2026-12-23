import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, ApiError } from "../../api";
import { AdminOnlyHint, isAdministrator } from "../../components/AdminOnly";
import { channelLabel, UNKNOWN_CHANNEL } from "../../components/ChannelSelect";
import { Switch } from "../../components/Chrome";
import type { Settings } from "../../types";
import type { SectionProps } from "../Guild";

const date = (iso: string) => new Date(iso).toLocaleDateString("ko-KR", { year: "numeric", month: "long", day: "numeric" });
const number = (value: number) => value.toLocaleString("ko-KR");

export function Overview({ detail, onSaved, onUnauthorized }: SectionProps) {
  const { guild, settings, channels, logCategories } = detail;
  const base = `/servers/${guild.id}`;
  const administrator = isAdministrator(detail);
  const navigate = useNavigate();
  // 스위치는 누르는 즉시 저장한다. 저장하는 동안에는 스위치를 잠깐 잠근다.
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<{ label: string; cause: ApiError } | null>(null);
  // 화면 낭독기에 저장 결과를 알려 주는 글
  const [announcement, setAnnouncement] = useState("");

  const save = async (label: string, setting: string, body: unknown, done: string) => {
    setSaving(true);
    setError(null);
    setAnnouncement("");
    try {
      onSaved(await api.put<Settings>(`/api/servers/${guild.id}/${setting}`, body));
      setAnnouncement(done);
    } catch (caught) {
      const apiError = caught instanceof ApiError ? caught : new ApiError(0, "unknown", "저장하지 못했어요.", []);
      if (apiError.status === 401 || apiError.status === 403 || apiError.status === 404) {
        onUnauthorized(apiError);
        return;
      }
      setError({ label, cause: apiError });
    } finally {
      setSaving(false);
    }
  };

  const toggleLog = (key: string, label: string, enabled: boolean) =>
    void save(
      `${label} 로그`,
      "log",
      {
        ...settings.log,
        categories: { ...settings.log.categories, [key]: { ...settings.log.categories[key], enabled } },
      },
      `${label} 로그를 ${enabled ? "켰어요" : "껐어요"}.`,
    );
  const toggleCount = (enabled: boolean) => {
    // 켜려면 채널을 골라야 하므로, 스위치를 켠 상태로 세부 설정을 연다.
    if (enabled) navigate(`${base}/count-channel`, { state: { enable: true } });
    else void save("멤버 수 채널", "count-channel", { channelId: null }, "멤버 수 채널을 껐어요.");
  };
  const detailLink = (to: string, label: string) => (
    <Link className="status-link" to={`${base}/${to}`} aria-label={`${label} 세부 설정`}>
      세부 설정
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M6 3.5 10.5 8 6 12.5" />
      </svg>
    </Link>
  );
  const name = (id: string | null) => {
    if (id === null) return null;
    const channel = channels.find((item) => item.id === id);
    return channel ? channelLabel(channel) : UNKNOWN_CHANNEL;
  };

  const logLines = logCategories.map((category) => {
    const current = settings.log.categories[category.key];
    const target = name(current.channelId ?? settings.log.defaultChannelId);
    return { category, on: current.enabled, target };
  });
  // 채널이 Discord에서 지워졌어도 봇에는 설정이 남아 있으므로, 켜짐 여부는 저장된 값으로 본다.
  const countOn = settings.countChannel.channelId !== null;
  const countChannel = name(settings.countChannel.channelId);

  return (
    <>
      <h1>{guild.name}</h1>
      <p className="page-lead">
        {date(guild.createdAt)}에 만든 서버 · MCBOT은 {date(guild.botJoinedAt)}부터 함께하고 있어요.
      </p>

      <dl className="stats">
        <div>
          <dt>멤버</dt>
          <dd>{number(guild.memberCount)}</dd>
          {guild.onlineCount !== null && <dd className="stat-sub">지금 접속 {number(guild.onlineCount)}명</dd>}
        </div>
        <div>
          <dt>채널</dt>
          <dd>{number(guild.textChannelCount + guild.voiceChannelCount)}</dd>
          <dd className="stat-sub">
            텍스트 {guild.textChannelCount} · 음성 {guild.voiceChannelCount}
          </dd>
        </div>
        <div>
          <dt>역할</dt>
          <dd>{number(guild.roleCount)}</dd>
        </div>
        <div>
          <dt>부스트</dt>
          <dd>{number(guild.boostCount)}</dd>
          <dd className="stat-sub">{guild.boostTier > 0 ? `${guild.boostTier}레벨` : "레벨 없음"}</dd>
        </div>
      </dl>

      <h2>지금 설정</h2>
      <ul className="status-list">
        {logLines.map(({ category, on, target }) => (
          <li key={category.key}>
            <Switch
              label={`${category.label} 로그`}
              hideLabel
              checked={on}
              disabled={!administrator}
              busy={saving}
              onChange={(enabled) => toggleLog(category.key, category.label, enabled)}
            />
            <span className="status-name">{category.label} 로그</span>
            <span className="status-value">{on ? (target ? `${target}에 기록 중` : "채널이 정해지지 않음") : "꺼짐"}</span>
            {detailLink("log", `${category.label} 로그`)}
          </li>
        ))}
        <li>
          <Switch label="멤버 수 채널" hideLabel checked={countOn} busy={saving} onChange={toggleCount} />
          <span className="status-name">멤버 수 채널</span>
          <span className="status-value">{countOn ? countChannel : "꺼짐"}</span>
          {detailLink("count-channel", "멤버 수 채널")}
        </li>
        <li>
          <Switch
            label="/info로 다른 멤버의 정보도 볼 수 있음"
            hideLabel
            checked={settings.infoOthers}
            busy={saving}
            onChange={(allowed) =>
              void save(
                "/info 공개 범위",
                "info-others",
                { allowed },
                allowed ? "/info로 다른 멤버의 정보도 볼 수 있게 했어요." : "/info로 자기 정보만 볼 수 있게 했어요.",
              )
            }
          />
          <span className="status-name">/info 공개 범위</span>
          <span className="status-value">{settings.infoOthers ? "다른 멤버의 정보도 볼 수 있음" : "자기 정보만 볼 수 있음"}</span>
          {detailLink("info", "/info 공개 범위")}
        </li>
      </ul>
      {!administrator && <AdminOnlyHint what="로그 설정은" />}
      <p className="visually-hidden" role="status">
        {announcement}
      </p>
      {error && (
        <div className="notice error" role="alert">
          <div>
            <p>
              {error.label}: {error.cause.message}
            </p>
            {error.cause.problems.length > 0 && (
              <ul className="notice-problems">
                {error.cause.problems.map((problem) => (
                  <li key={problem}>{problem}</li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </>
  );
}
