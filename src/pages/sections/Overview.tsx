import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, ApiError } from "../../api";
import { channelLabel } from "../../components/ChannelSelect";
import { Switch } from "../../components/Chrome";
import type { Settings } from "../../types";
import type { SectionProps } from "../Guild";

const date = (iso: string) => new Date(iso).toLocaleDateString("ko-KR", { year: "numeric", month: "long", day: "numeric" });
const number = (value: number) => value.toLocaleString("ko-KR");

export function Overview({ detail, onSaved, onUnauthorized }: SectionProps) {
  const { guild, settings, channels, logCategories } = detail;
  const base = `/servers/${guild.id}`;
  const navigate = useNavigate();
  // 스위치는 누르는 즉시 저장한다. 저장하는 동안에는 그 줄의 스위치만 잠근다.
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState<ApiError | null>(null);

  const save = async (row: string, setting: string, body: unknown) => {
    setSaving(row);
    setError(null);
    try {
      onSaved(await api.put<Settings>(`/api/servers/${guild.id}/${setting}`, body));
    } catch (caught) {
      const apiError = caught instanceof ApiError ? caught : new ApiError(0, "unknown", "저장하지 못했어요.", []);
      if (apiError.status === 401 || apiError.status === 403 || apiError.status === 404) {
        onUnauthorized(apiError);
        return;
      }
      setError(apiError);
    } finally {
      setSaving(null);
    }
  };

  const toggleLog = (key: string, enabled: boolean) =>
    void save(`log-${key}`, "log", {
      ...settings.log,
      categories: { ...settings.log.categories, [key]: { ...settings.log.categories[key], enabled } },
    });
  const toggleCount = (enabled: boolean) => {
    // 켜려면 채널을 골라야 하므로, 스위치를 켠 상태로 세부 설정을 연다.
    if (enabled) navigate(`${base}/count-channel`, { state: { enable: true } });
    else void save("count", "count-channel", { channelId: null });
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
    const channel = channels.find((item) => item.id === id);
    return channel ? channelLabel(channel) : null;
  };

  const logLines = logCategories.map((category) => {
    const current = settings.log.categories[category.key];
    const target = name(current.channelId ?? settings.log.defaultChannelId);
    return { category, on: current.enabled, target };
  });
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
              disabled={saving !== null}
              onChange={(enabled) => toggleLog(category.key, enabled)}
            />
            <span className="status-name">{category.label} 로그</span>
            <span className="status-value">{on ? (target ? `${target}에 기록 중` : "채널이 정해지지 않음") : "꺼짐"}</span>
            {detailLink("log", `${category.label} 로그`)}
          </li>
        ))}
        <li>
          <Switch label="멤버 수 채널" hideLabel checked={countChannel !== null} disabled={saving !== null} onChange={toggleCount} />
          <span className="status-name">멤버 수 채널</span>
          <span className="status-value">{countChannel ? `${countChannel}` : "꺼짐"}</span>
          {detailLink("count-channel", "멤버 수 채널")}
        </li>
        <li>
          <Switch
            label="/info로 다른 멤버의 정보도 볼 수 있음"
            hideLabel
            checked={settings.infoOthers}
            disabled={saving !== null}
            onChange={(allowed) => void save("info", "info-others", { allowed })}
          />
          <span className="status-name">/info 공개 범위</span>
          <span className="status-value">{settings.infoOthers ? "다른 멤버의 정보도 볼 수 있음" : "자기 정보만 볼 수 있음"}</span>
          {detailLink("info", "/info 공개 범위")}
        </li>
      </ul>
      {error && (
        <div className="notice error" role="alert">
          <div>
            <p>{error.message}</p>
            {error.problems.length > 0 && (
              <ul className="notice-problems">
                {error.problems.map((problem) => (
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
