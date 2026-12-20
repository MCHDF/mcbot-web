import { useEffect, useRef } from "react";
import { useLocation } from "react-router-dom";
import { ChannelSelect } from "../../components/ChannelSelect";
import { Switch } from "../../components/Chrome";
import { SaveBar } from "../../components/SaveBar";
import { useSettingForm } from "../../useSettingForm";
import type { SectionProps } from "../Guild";

interface Draft {
  enabled: boolean;
  channelId: string | null;
  title: string;
}

// 봇의 GuildData.MAX_COUNT_CHANNEL_TITLE_LENGTH (DB 컬럼 길이)와 같은 값
const MAX_TITLE = 50;

export function CountChannelSection({ detail, onSaved, onUnauthorized }: SectionProps) {
  const saved = detail.settings.countChannel;
  const form = useSettingForm<Draft>({
    path: `/api/servers/${detail.guild.id}/count-channel`,
    saved: { enabled: saved.channelId !== null, channelId: saved.channelId, title: saved.title },
    toBody: (draft) => (draft.enabled ? { channelId: draft.channelId, title: draft.title } : { channelId: null }),
    onSaved,
    onUnauthorized,
  });
  const { draft } = form;
  // 개요에서 스위치를 켜서 넘어왔으면, 채널만 고르면 되도록 켠 상태로 시작하고 채널 선택으로 포커스를 옮긴다.
  const location = useLocation();
  const cameToEnable = useRef((location.state as { enable?: boolean } | null)?.enable === true);
  useEffect(() => {
    if (!cameToEnable.current) return;
    if (saved.channelId === null) form.update({ enabled: true, channelId: null, title: saved.title });
    // 새로 고침이나 뒤로 가기로 다시 켜지지 않도록 방문 기록에서 표시를 지운다.
    // (navigate로 지우면 서버 정보를 다시 불러오면서 이 화면이 새로 만들어져 켠 상태가 사라진다.)
    window.history.replaceState({ ...window.history.state, usr: null }, "");
    // 화면에 들어올 때 한 번만
  }, []);
  useEffect(() => {
    if (!cameToEnable.current || !draft.enabled) return;
    cameToEnable.current = false;
    document.getElementById("count-channel")?.focus();
  }, [draft.enabled]);
  const channel = detail.channels.find((item) => item.id === draft.channelId);
  const title = draft.title.trim() || saved.defaultTitle;
  // 켰는데 채널을 고르지 않았으면 저장할 수 없음
  const incomplete = draft.enabled && draft.channelId === null;

  return (
    <>
      <h1>멤버 수 채널</h1>
      <p className="page-lead">
        음성 채널 하나의 이름을 현재 멤버 수로 바꿔 둡니다. 멤버가 들어오거나 나가면 숫자가 바뀌어요.
      </p>

      <div className="field-row">
        <Switch
          label="멤버 수 채널 사용"
          checked={draft.enabled}
          onChange={(enabled) => form.update({ ...draft, enabled })}
        />
      </div>

      {draft.enabled && (
        <>
          <div className="field">
            <label htmlFor="count-channel">표시할 음성 채널</label>
            <ChannelSelect
              id="count-channel"
              channels={detail.channels}
              types={["VOICE"]}
              value={draft.channelId}
              onChange={(channelId) => form.update({ ...draft, channelId })}
              emptyLabel="채널을 고르세요"
              flagMissing
            />
            <p className="hint">
              이 채널의 이름이 통째로 바뀌어요. 표시 전용으로 쓸 채널을 고르고, 멤버가 들어오지 못하게 하려면 Discord에서
              @everyone의 연결 권한을 꺼 두세요.
            </p>
            {channel && channel.missingPermissions.length > 0 && (
              <p className="warning">
                봇에게 이 채널의 채널 보기 · 연결 · 채널 관리하기 권한이 모두 있어야 이름을 바꿀 수 있어요. Discord에서
                권한을 준 뒤 저장해 주세요.
              </p>
            )}
          </div>

          <div className="field">
            <label htmlFor="count-title">숫자 앞에 붙는 제목</label>
            <input
              id="count-title"
              className="input"
              value={draft.title}
              maxLength={MAX_TITLE}
              placeholder={saved.defaultTitle}
              onChange={(event) => form.update({ ...draft, title: event.target.value })}
            />
            <p className="hint">비워 두면 “{saved.defaultTitle}”을 써요.</p>
          </div>

          <div className="preview">
            <span className="preview-label">채널 이름 미리 보기</span>
            <span className="preview-channel">
              🔊 {title} {saved.memberCount.toLocaleString("en-US").replace(/,/g, "")}
            </span>
          </div>
        </>
      )}

      {incomplete && form.dirty ? (
        <div className="savebar" role="status">
          <div className="savebar-text">표시할 음성 채널을 골라야 저장할 수 있어요.</div>
          <div className="savebar-actions">
            <button className="button quiet" onClick={form.reset}>
              되돌리기
            </button>
          </div>
        </div>
      ) : (
        <SaveBar dirty={form.dirty} state={form.state} onSave={() => void form.save()} onReset={form.reset} />
      )}
    </>
  );
}
