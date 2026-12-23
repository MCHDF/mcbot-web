import { useEffect, useRef, useState } from "react";
import { api, ApiError } from "../../api";
import { AdminOnlyHint, isAdministrator } from "../../components/AdminOnly";
import { ChannelSelect } from "../../components/ChannelSelect";
import { Switch } from "../../components/Chrome";
import { RoleSelect } from "../../components/RoleSelect";
import { SaveBar } from "../../components/SaveBar";
import type { TicketButton, TicketDetail, TicketRole, TicketSettings } from "../../types";
import { useSettingForm } from "../../useSettingForm";
import type { SectionProps } from "../Guild";

/** 티켓: 안내문과 버튼, 티켓을 만들 수 있는 역할, 대화 기록을 남길 채널 */
export function TicketSection(props: SectionProps) {
  const { detail, onUnauthorized } = props;
  const path = `/api/servers/${detail.guild.id}/ticket`;
  const [ticket, setTicket] = useState<TicketDetail | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setTicket(null);
    setError(null);
    api
      .get<TicketDetail>(path)
      .then((result) => !cancelled && setTicket(result))
      .catch((caught: ApiError) => {
        if (cancelled) return;
        if (caught.status === 401 || caught.status === 403) onUnauthorized(caught);
        else setError(caught);
      });
    return () => {
      cancelled = true;
    };
  }, [path, attempt, onUnauthorized]);

  return (
    <>
      <h1>티켓</h1>
      <p className="page-lead">
        멤버가 버튼을 누르면 그 멤버와 담당자만 보는 문의 채널이 열립니다. 안내문과 버튼을 서버에 맞게 바꿀 수 있어요.
      </p>
      {error ? (
        <div className="notice error" role="alert">
          <p>{error.message}</p>
          <button className="button" onClick={() => setAttempt(attempt + 1)}>
            다시 시도
          </button>
        </div>
      ) : ticket === null ? (
        <div className="loading" aria-busy="true">
          티켓 설정을 불러오는 중…
        </div>
      ) : (
        <TicketForm {...props} path={path} ticket={ticket} onTicket={(change) => setTicket((current) => current && change(current))} />
      )}
    </>
  );
}

/** 함께 허용되는 역할 중 이름을 보여 줄 수 */
const SHOWN_ROLES = 5;

/** 응답을 기다리는 사이 다른 요청이 바꾼 값을 되돌리지 않도록, 일부만 바꿀 때는 함수로 지금 값에 더한다. */
type OnTicket = (change: (ticket: TicketDetail) => TicketDetail) => void;

function TicketForm(props: SectionProps & { path: string; ticket: TicketDetail; onTicket: OnTicket }) {
  const { detail, path, ticket, onTicket, onUnauthorized } = props;
  const { limits, roles } = ticket;
  const form = useSettingForm<TicketSettings, TicketDetail>({
    path,
    saved: ticket.settings,
    onSaved: (result) => onTicket(() => result),
    onUnauthorized,
  });
  const { draft } = form;
  const administrator = isAdministrator(detail);
  const set = (change: Partial<TicketSettings>) => form.update({ ...draft, ...change });
  const roleTools = {
    guildId: detail.guild.id,
    canCreate: ticket.canCreateRoles,
    onUnauthorized,
    onCreated: (role: TicketRole) =>
      onTicket((current) => (current.roles.some((item) => item.id === role.id) ? current : { ...current, roles: [...current.roles, role] })),
  };

  return (
    <>
      {/* 저장이 끝나면 저장된 값으로 다시 맞추므로, 그동안 고친 것이 사라지지 않게 잠가 둔다. */}
      <fieldset disabled={form.state.kind === "saving"}>
        <div className="field-row">
          <Switch label="티켓 사용" checked={draft.enabled} onChange={(enabled) => set({ enabled })} />
          <p className="hint">끄면 새 티켓을 만들 수 없어요. 이미 열린 티켓은 그대로 쓸 수 있어요.</p>
        </div>
        {ticket.notice && (
          <p className="warning" role="status">
            {ticket.notice}
          </p>
        )}

        <section className="ticket-part" aria-labelledby="ticket-panel">
          <h2 id="ticket-panel">안내문</h2>
          <div className="field">
            <label htmlFor="ticket-panel-title">제목</label>
            <input
              id="ticket-panel-title"
              className="input wide"
              value={draft.panelTitle}
              maxLength={limits.title}
              onChange={(event) => set({ panelTitle: event.target.value })}
            />
          </div>
          <div className="field">
            <label htmlFor="ticket-panel-text">내용</label>
            <TextArea id="ticket-panel-text" rows={7} max={limits.text} value={draft.panelDescription} onChange={(panelDescription) => set({ panelDescription })} />
            <p className="hint">**굵게**, - 목록 같은 Discord 서식을 쓸 수 있어요. 미리 보기에는 서식이 적용되지 않아요.</p>
          </div>
          <Preview title={draft.panelTitle} text={draft.panelDescription}>
            {draft.buttons.length > 0 && (
              <div className="embed-buttons">
                {draft.buttons.map((button, index) => (
                  <span key={index}>
                    <ButtonFace button={button} />
                  </span>
                ))}
              </div>
            )}
          </Preview>
        </section>

        <ButtonEditor
          buttons={draft.buttons}
          ticket={ticket}
          onChange={(buttons) => set({ buttons })}
          roleTools={roleTools}
          administrator={administrator}
          canToggle={detail.features?.includes("ticket-button-toggle") === true}
        />

        <section className="ticket-part" aria-labelledby="ticket-people">
          <h2 id="ticket-people">역할</h2>
          <div className="field">
            <label htmlFor="ticket-creators">티켓을 만들 수 있는 역할</label>
            <RoleSelect
              id="ticket-creators"
              roles={roles}
              value={draft.creatorRoleIds}
              max={limits.roles}
              onChange={(creatorRoleIds) => set({ creatorRoleIds })}
            />
            <p className="hint">{creatorHint(roles, draft.creatorRoleIds)}</p>
            <RoleCreator
              {...roleTools}
              id="ticket-creators-new"
              onPick={(role) => {
                if (draft.creatorRoleIds.length < limits.roles) set({ creatorRoleIds: [...draft.creatorRoleIds, role.id] });
              }}
            />
          </div>
          <div className="field">
            <label htmlFor="ticket-staff">담당 역할</label>
            <RoleSelect
              id="ticket-staff"
              roles={roles}
              value={draft.staffRoleIds}
              max={limits.roles}
              disabled={!administrator}
              onChange={(staffRoleIds) => set({ staffRoleIds })}
            />
            <p className="hint">
              모든 티켓을 보고 답하고 닫을 수 있어요. 멘션은 하지 않아요. 고르지 않으면 서버 관리자와, 버튼마다 고른 멘션할 역할만
              티켓을 볼 수 있어요.
            </p>
            {!administrator && <AdminOnlyHint what="담당 역할은" />}
          </div>
        </section>

        <section className="ticket-part" aria-labelledby="ticket-places">
          <h2 id="ticket-places">채널</h2>
          <div className="field">
            <label htmlFor="ticket-category">티켓 채널을 만들 카테고리</label>
            <ChannelSelect
              id="ticket-category"
              channels={detail.channels}
              types={["CATEGORY"]}
              value={draft.categoryId}
              onChange={(categoryId) => set({ categoryId })}
              emptyLabel="카테고리 없이 만들기"
            />
          </div>
          <div className="field">
            <label htmlFor="ticket-log">티켓 로그를 보관할 채널</label>
            <ChannelSelect
              id="ticket-log"
              channels={detail.channels}
              types={["TEXT"]}
              value={draft.logChannelId}
              disabled={!administrator}
              onChange={(logChannelId) => set({ logChannelId })}
              emptyLabel="보관하지 않음"
            />
            <p className="hint">
              티켓마다 이 채널에 스레드를 만들어 대화를 옮겨 적어요. 티켓을 닫아도 스레드는 남아요. 이 채널을 볼 수 있는 사람은 모든
              티켓의 내용을 볼 수 있으니, 담당자만 보는 채널을 고르세요. 바꾸면 새로 여는 티켓부터 적용돼요.
            </p>
            {!administrator && <AdminOnlyHint what="로그를 보관할 채널은" />}
          </div>
        </section>

        <PanelPoster {...props} dirty={form.dirty} />
      </fieldset>

      <SaveBar dirty={form.dirty} state={form.state} onSave={() => void form.save()} onReset={form.reset} />
    </>
  );
}

/** 고른 역할은 최소한의 역할이다. 봇은 그중 가장 낮은 것보다 위에 있는 역할과 관리자도 티켓을 만들 수 있게 한다. */
function creatorHint(roles: TicketRole[], creatorRoleIds: string[]): string {
  // roles는 Discord 순서(높은 역할부터)이므로, 마지막으로 고른 것이 가장 낮은 역할이다.
  const lowest = roles.reduce((last, role, index) => (creatorRoleIds.includes(role.id) ? index : last), -1);
  if (lowest < 0) return "고르지 않으면 서버의 모든 멤버가 만들 수 있어요.";
  const higher = roles.slice(0, lowest).filter((role) => !creatorRoleIds.includes(role.id));
  const rule = "Discord 역할 목록에서 고른 역할보다 위에 있는 역할과 서버 관리자도 만들 수 있어요.";
  if (higher.length === 0) return rule;
  const names = higher.slice(0, SHOWN_ROLES).map((role) => role.name).join(", ");
  const rest = higher.length - SHOWN_ROLES;
  return `${rule} 함께 허용되는 역할: ${names}${rest > 0 ? ` 외 ${rest}개` : ""}`;
}

type RoleTools = Pick<Parameters<typeof RoleCreator>[0], "guildId" | "canCreate" | "onUnauthorized" | "onCreated">;

function ButtonEditor(props: {
  buttons: TicketButton[];
  ticket: TicketDetail;
  onChange: (buttons: TicketButton[]) => void;
  roleTools: RoleTools;
  administrator: boolean;
  /** 봇이 버튼을 하나씩 켜고 끌 수 있는지 */
  canToggle: boolean;
}) {
  const { buttons, ticket, onChange, roleTools, administrator, canToggle } = props;
  const { limits, roles } = ticket;
  const [open, setOpen] = useState<number | null>(null);

  const change = (index: number, next: Partial<TicketButton>) =>
    onChange(buttons.map((button, at) => (at === index ? { ...button, ...next } : button)));
  const move = (from: number, to: number) => {
    const next = [...buttons];
    [next[from], next[to]] = [next[to], next[from]];
    onChange(next);
    setOpen(open === from ? to : open === to ? from : open);
  };
  const remove = (index: number) => {
    onChange(buttons.filter((_, at) => at !== index));
    setOpen(open === null || open === index ? null : open > index ? open - 1 : open);
  };
  const add = () => {
    onChange([
      ...buttons,
      { id: null, enabled: true, label: "", emoji: null, ticketTitle: "티켓이 열렸어요", ticketMessage: "문의할 내용을 남겨 주세요. 담당자가 확인하고 답변할게요.", mentionRoleIds: [] },
    ]);
    setOpen(buttons.length);
  };

  return (
    <section className="ticket-part" aria-labelledby="ticket-buttons">
      <h2 id="ticket-buttons">
        버튼 {buttons.length}/{limits.buttons}
      </h2>
      <p className="hint">버튼마다 열리는 티켓의 안내문과 멘션할 역할을 따로 정할 수 있어요.</p>
      <ol className="ticket-buttons">
        {buttons.map((button, index) => {
          const id = `ticket-button-${index}`;
          const name = button.label.trim() || `${index + 1}번째 버튼`;
          const silent = roles.filter((role) => button.mentionRoleIds.includes(role.id) && !role.mentionable);
          return (
            // 저장하지 않은 버튼은 번호가 없어서 순서를 key로 쓴다. 입력값은 모두 draft에 있어 섞이지 않는다.
            <li key={index}>
              <div className="ticket-button-head">
                <button type="button" className="ticket-button-toggle" aria-expanded={open === index} aria-controls={id} onClick={() => setOpen(open === index ? null : index)}>
                  <ButtonFace button={button} fallback={name} />
                  {button.enabled === false && <span className="ticket-button-off">꺼짐</span>}
                  <span className="ticket-button-state">{open === index ? "접기" : "수정"}</span>
                </button>
                <button type="button" className="button quiet" disabled={index === 0} aria-label={`${name} 앞으로 옮기기`} onClick={() => move(index, index - 1)}>
                  ↑
                </button>
                <button type="button" className="button quiet" disabled={index === buttons.length - 1} aria-label={`${name} 뒤로 옮기기`} onClick={() => move(index, index + 1)}>
                  ↓
                </button>
                <button type="button" className="button quiet" aria-label={`${name} 삭제`} onClick={() => remove(index)}>
                  삭제
                </button>
              </div>
              {open === index && (
                <div className="ticket-button-body" id={id}>
                  {canToggle && (
                    <div className="field-row">
                      <Switch label="버튼 사용" checked={button.enabled !== false} onChange={(enabled) => change(index, { enabled })} />
                      <p className="hint">
                        끄면 안내문에 흐리게 남고 누를 수 없어요. 이 버튼으로 이미 연 티켓은 그대로 쓸 수 있어요.
                      </p>
                    </div>
                  )}
                  <div className="ticket-button-name">
                    <div className="field">
                      <label htmlFor={`${id}-label`}>버튼 이름</label>
                      <input
                        id={`${id}-label`}
                        className="input"
                        value={button.label}
                        maxLength={limits.label}
                        placeholder="일반 문의"
                        onChange={(event) => change(index, { label: event.target.value })}
                      />
                    </div>
                    <div className="field">
                      <label htmlFor={`${id}-emoji`}>이모지 (선택)</label>
                      <input
                        id={`${id}-emoji`}
                        className="input"
                        value={button.emoji ?? ""}
                        maxLength={100}
                        placeholder="📩"
                        onChange={(event) => change(index, { emoji: event.target.value || null })}
                      />
                    </div>
                  </div>
                  <p className="hint">티켓 채널 이름은 “버튼 이름-멤버 이름”이 돼요. 서버 이모지는 &lt;:이름:ID&gt; 모양으로 넣어요.</p>
                  <div className="field">
                    <label htmlFor={`${id}-title`}>열린 티켓의 제목</label>
                    <input
                      id={`${id}-title`}
                      className="input wide"
                      value={button.ticketTitle}
                      maxLength={limits.title}
                      onChange={(event) => change(index, { ticketTitle: event.target.value })}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor={`${id}-message`}>열린 티켓의 안내문</label>
                    <TextArea id={`${id}-message`} rows={6} max={limits.text} value={button.ticketMessage} onChange={(ticketMessage) => change(index, { ticketMessage })} />
                  </div>
                  <div className="field">
                    <label htmlFor={`${id}-roles`}>멘션할 역할 (선택)</label>
                    <RoleSelect
                      id={`${id}-roles`}
                      roles={roles}
                      value={button.mentionRoleIds}
                      max={limits.mentionRoles}
                      disabled={!administrator}
                      onChange={(mentionRoleIds) => change(index, { mentionRoleIds })}
                    />
                    <p className="hint">티켓이 열리면 멘션하고, 이 버튼으로 연 티켓을 보고 닫을 수 있게 돼요. 고르지 않아도 돼요.</p>
                    {silent.length > 0 && (
                      <p className="warning">
                        {silent.map((role) => role.name).join(", ")} 역할은 멘션해도 알림이 가지 않아요. Discord에서 봇에게
                        “@everyone, @here, 모든 역할 멘션하기” 권한을 주거나, 역할 설정에서 누구나 멘션할 수 있게 해 주세요.
                      </p>
                    )}
                    {administrator ? (
                      <RoleCreator
                        {...roleTools}
                        id={`${id}-roles-new`}
                        onPick={(role) => {
                          if (button.mentionRoleIds.length < limits.mentionRoles) change(index, { mentionRoleIds: [...button.mentionRoleIds, role.id] });
                        }}
                      />
                    ) : (
                      <AdminOnlyHint what="멘션할 역할은" />
                    )}
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ol>
      {buttons.length < limits.buttons ? (
        <button type="button" className="button" onClick={add}>
          버튼 추가
        </button>
      ) : (
        <p className="hint">버튼은 {limits.buttons}개까지 만들 수 있어요.</p>
      )}
    </section>
  );
}

/** 저장된 안내문을 Discord 채널에 올린다. 올린 뒤에는 저장할 때마다 봇이 알아서 고친다. */
function PanelPoster(props: SectionProps & { path: string; ticket: TicketDetail; onTicket: OnTicket; dirty: boolean }) {
  const { detail, path, ticket, onTicket, onUnauthorized, dirty } = props;
  const [channelId, setChannelId] = useState(ticket.panel?.channelId ?? null);
  const [state, setState] = useState<"idle" | "posting" | "posted" | ApiError>("idle");
  const posting = state === "posting";
  const blocked = dirty
    ? "바뀐 내용을 먼저 저장해 주세요."
    : !ticket.settings.enabled
      ? "티켓 사용을 켜고 저장하면 올릴 수 있어요."
      : null;

  const post = async () => {
    setState("posting");
    try {
      const { panel, notice } = await api.post<TicketDetail>(`${path}/panel`, { channelId });
      onTicket((current) => ({ ...current, panel, notice }));
      setState("posted");
    } catch (caught) {
      const error = caught instanceof ApiError ? caught : new ApiError(0, "unknown", "안내문을 올리지 못했어요.", []);
      if ([401, 403, 404].includes(error.status)) onUnauthorized(error);
      else setState(error);
    }
  };

  return (
    <section className="ticket-part" aria-labelledby="ticket-post">
      <h2 id="ticket-post">안내문 올리기</h2>
      <div className="field">
        <label htmlFor="ticket-post-channel">안내문을 올릴 채널</label>
        <div className="input-row">
          <ChannelSelect
            id="ticket-post-channel"
            channels={detail.channels}
            types={["TEXT"]}
            value={channelId}
            onChange={(next) => {
              setChannelId(next);
              if (!posting) setState("idle");
            }}
            emptyLabel="채널을 고르세요"
            flagMissing
          />
          <button type="button" className="button primary" disabled={posting || blocked !== null || channelId === null} onClick={() => void post()}>
            {posting ? "올리는 중…" : ticket.panel ? "새로 올리기" : "올리기"}
          </button>
        </div>
        {blocked && <p className="hint">{blocked}</p>}
        <p className="hint">
          {ticket.panel ? (
            <>
              <a href={ticket.panel.url} target="_blank" rel="noreferrer">
                지금 올려 둔 안내문
              </a>
              은 저장할 때마다 바로 바뀌어요. 새로 올리면 이전 안내문은 지워져요.
            </>
          ) : (
            "한 번 올려 두면, 저장할 때마다 올린 안내문도 함께 바뀌어요. Discord에서 /ticket-start 명령어로도 올릴 수 있어요."
          )}
        </p>
        <div role="status">
          {state === "posted" && <p className="hint">안내문을 올렸어요.</p>}
          {state instanceof ApiError && (
            <div className="warning">
              <p>{state.message}</p>
              {state.problems.map((problem) => (
                <p key={problem}>{problem}</p>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

/** Discord에 새 역할을 만든다. 저장 버튼과 상관없이 바로 만들어진다. */
function RoleCreator(props: {
  id: string;
  guildId: string;
  canCreate: boolean;
  /** 만든 역할을 고를 수 있는 목록에 더한다. */
  onCreated: (role: TicketRole) => void;
  /** 만든 역할을 바로 고른다. */
  onPick: (role: TicketRole) => void;
  onUnauthorized: (error: ApiError) => void;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  // 만드는 동안 다른 입력을 고쳤으면, 그 값에 역할을 더해야 한다.
  // 그 사이 이 버튼을 접거나 옮기거나 지웠으면 null이 되어, 역할은 목록에만 남는다.
  const onPick = useRef<typeof props.onPick | null>(null);
  useEffect(() => {
    onPick.current = props.onPick;
    return () => {
      onPick.current = null;
    };
  });

  if (!open) {
    return (
      <button type="button" className="button role-creator-open" onClick={() => setOpen(true)}>
        새 역할 만들기
      </button>
    );
  }
  if (!props.canCreate) {
    return <p className="warning">봇이나 회원님에게 역할 관리하기 권한이 없어서 역할을 만들 수 없어요. Discord에서 권한을 준 뒤 새로 고쳐 주세요.</p>;
  }

  const create = async () => {
    if (creating || !name.trim()) return;
    setCreating(true);
    setError(null);
    try {
      const role = await api.post<TicketRole>(`/api/servers/${props.guildId}/roles`, { name: name.trim() });
      props.onCreated(role);
      onPick.current?.(role);
      setName("");
      setOpen(false);
    } catch (caught) {
      const apiError = caught instanceof ApiError ? caught : new ApiError(0, "unknown", "역할을 만들지 못했어요.", []);
      if ([401, 403, 404].includes(apiError.status)) props.onUnauthorized(apiError);
      else setError(apiError);
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="role-creator">
      <label htmlFor={props.id}>새 역할 이름</label>
      <div className="input-row">
        <input
          id={props.id}
          className="input"
          value={name}
          maxLength={100}
          autoFocus
          onChange={(event) => setName(event.target.value)}
          // 한글을 조합하는 중에 누른 Enter는 글자를 확정하는 것이므로 넘긴다.
          onKeyDown={(event) => event.key === "Enter" && !event.nativeEvent.isComposing && void create()}
        />
        <button type="button" className="button" disabled={creating || !name.trim()} onClick={() => void create()}>
          {creating ? "만드는 중…" : "만들기"}
        </button>
        <button type="button" className="button quiet" onClick={() => setOpen(false)}>
          취소
        </button>
      </div>
      <p className="hint">권한이 없는 역할이 Discord에 바로 만들어져요. 멤버에게 역할을 주는 것은 Discord에서 해 주세요.</p>
      {error && <p className="warning">{[error.message, ...error.problems].join(" ")}</p>}
    </div>
  );
}

function TextArea(props: { id: string; rows: number; max: number; value: string; onChange: (value: string) => void }) {
  return (
    <>
      <textarea
        id={props.id}
        className="input wide"
        rows={props.rows}
        maxLength={props.max}
        value={props.value}
        onChange={(event) => props.onChange(event.target.value)}
      />
      <p className="text-count">
        {props.value.length.toLocaleString("ko-KR")}/{props.max.toLocaleString("ko-KR")}
      </p>
    </>
  );
}

/** Discord에 올라가는 모양 */
function Preview({ title, text, children }: { title: string; text: string; children?: React.ReactNode }) {
  return (
    <div className="preview embed-preview">
      <span className="preview-label">미리 보기</span>
      <div className="embed">
        <strong>{title || "제목"}</strong>
        <p>{text || "내용"}</p>
      </div>
      {children}
    </div>
  );
}

const CUSTOM_EMOJI = /^<(a?):\w+:(\d+)>$/;

function ButtonFace({ button, fallback = "버튼" }: { button: TicketButton; fallback?: string }) {
  const custom = button.emoji?.trim().match(CUSTOM_EMOJI);
  return (
    <span className={"discord-button" + (button.enabled === false ? " off" : "")}>
      {custom ? (
        <img src={`https://cdn.discordapp.com/emojis/${custom[2]}.${custom[1] ? "gif" : "png"}?size=32`} alt="" width={18} height={18} />
      ) : (
        button.emoji && <span aria-hidden="true">{button.emoji}</span>
      )}
      {button.label.trim() || fallback}
    </span>
  );
}
