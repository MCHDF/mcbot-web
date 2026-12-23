import { useEffect, useState } from "react";
import { api, ApiError } from "../../api";
import { SaveBar } from "../../components/SaveBar";
import type { AccessDetail, AccessUser } from "../../types";
import { useSettingForm } from "../../useSettingForm";
import type { SectionProps } from "../Guild";

type SectionErrors = Pick<SectionProps, "onUnauthorized">;

/** 대시보드에 들어올 수 있는 역할 · 유저. 서버 소유자에게만 보인다. */
export function AccessSection({ detail, onUnauthorized }: SectionProps) {
  const path = `/api/servers/${detail.guild.id}/access`;
  const [access, setAccess] = useState<AccessDetail | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setAccess(null);
    setError(null);
    api
      .get<AccessDetail>(path)
      .then((result) => !cancelled && setAccess(result))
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
      <h1>접근 권한</h1>
      <p className="page-lead">
        이 서버의 설정을 함께 관리할 사람을 정합니다. 고른 사람은 모든 설정을 보고 바꿀 수 있어요. 이 화면은 서버 소유자에게만
        보여요.
      </p>
      {error ? (
        <div className="notice error" role="alert">
          <p>{error.message}</p>
          <button className="button" onClick={() => setAttempt(attempt + 1)}>
            다시 시도
          </button>
        </div>
      ) : access === null ? (
        <div className="loading" aria-busy="true">
          접근 권한을 불러오는 중…
        </div>
      ) : (
        <AccessForm guildId={detail.guild.id} path={path} access={access} onSaved={setAccess} onUnauthorized={onUnauthorized} />
      )}
    </>
  );
}

function AccessForm(props: { guildId: string; path: string; access: AccessDetail; onSaved: (access: AccessDetail) => void } & SectionErrors) {
  const { access } = props;
  const form = useSettingForm<Pick<AccessDetail, "roleIds" | "users">, AccessDetail>({
    path: props.path,
    saved: { roleIds: access.roleIds, users: access.users },
    toBody: (draft) => ({ roleIds: draft.roleIds, userIds: draft.users.map((user) => user.id) }),
    onSaved: props.onSaved,
    onUnauthorized: props.onUnauthorized,
  });
  const { draft } = form;
  // 고른 순서와 상관없이 Discord의 역할 순서로 보여 준다. 되돌려 놓으면 바뀐 것이 없는 상태가 되게 하는 역할도 한다.
  const setRoles = (ids: string[]) =>
    form.update({ ...draft, roleIds: access.roles.map((role) => role.id).filter((id) => ids.includes(id)) });
  const setUsers = (users: AccessUser[]) => {
    const order = new Map(access.users.map((user, index) => [user.id, index]));
    const at = (user: AccessUser) => order.get(user.id) ?? Number.MAX_SAFE_INTEGER;
    form.update({ ...draft, users: [...users].sort((a, b) => at(a) - at(b)) });
  };
  const selected = access.roles.filter((role) => draft.roleIds.includes(role.id));

  return (
    <>
      <div className="field">
        <label htmlFor="access-role">역할</label>
        {selected.length > 0 && (
          <ul className="chips">
            {selected.map((role) => (
              <li key={role.id}>
                <span className="role-dot" style={{ background: role.color ?? undefined }} aria-hidden="true" />
                {role.name}
                <button
                  type="button"
                  aria-label={`${role.name} 역할 빼기`}
                  onClick={() => setRoles(draft.roleIds.filter((id) => id !== role.id))}
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}
        {draft.roleIds.length < access.maxRoles ? (
          <select
            id="access-role"
            className="select"
            value=""
            onChange={(event) => event.target.value && setRoles([...draft.roleIds, event.target.value])}
          >
            <option value="">역할 추가…</option>
            {access.roles
              .filter((role) => !draft.roleIds.includes(role.id))
              .map((role) => (
                <option key={role.id} value={role.id}>
                  {role.name}
                </option>
              ))}
          </select>
        ) : (
          <p className="hint">{access.maxRoles}개까지 고를 수 있어요.</p>
        )}
        <p className="hint">
          이 역할을 가진 멤버는 모두 설정을 바꿀 수 있어요. Discord에서 이 역할을 줄 수 있는 운영진은 다른 사람에게 접근 권한도 줄 수
          있게 되니, 역할을 신중하게 골라 주세요.
        </p>
      </div>

      <div className="field">
        <label htmlFor="access-user">유저</label>
        {draft.users.length > 0 && (
          <ul className="people">
            {draft.users.map((user) => (
              <li key={user.id}>
                <Person user={user} />
                <button
                  type="button"
                  className="button quiet"
                  aria-label={`${user.name} 빼기`}
                  onClick={() => setUsers(draft.users.filter((item) => item.id !== user.id))}
                >
                  빼기
                </button>
              </li>
            ))}
          </ul>
        )}
        {draft.users.length < access.maxUsers ? (
          <MemberSearch
            guildId={props.guildId}
            picked={draft.users.map((user) => user.id)}
            onPick={(user) => setUsers([...draft.users, user])}
            onUnauthorized={props.onUnauthorized}
          />
        ) : (
          <p className="hint">{access.maxUsers}명까지 고를 수 있어요.</p>
        )}
        <p className="hint">서버를 나간 유저는 들어올 수 없어요. 다시 들어오면 권한이 살아나니, 필요 없으면 목록에서 빼 주세요.</p>
      </div>

      <SaveBar dirty={form.dirty} state={form.state} onSave={() => void form.save()} onReset={form.reset} />
    </>
  );
}

function Person({ user }: { user: AccessUser }) {
  return (
    <>
      {user.avatarUrl ? <img src={user.avatarUrl} alt="" width={32} height={32} /> : <span className="person-blank" aria-hidden="true" />}
      <span className="person-name">
        <strong>{user.name}</strong>
        <span>
          {user.username}
          {!user.inServer && " · 서버에 없음"}
        </span>
      </span>
    </>
  );
}

/** 이름의 앞부분이나 유저 ID로 서버 멤버를 찾아 고른다. */
function MemberSearch(props: { guildId: string; picked: string[]; onPick: (user: AccessUser) => void } & SectionErrors) {
  const { guildId, onUnauthorized } = props;
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<{ query: string; users: AccessUser[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const text = query.trim();

  useEffect(() => {
    setError(null);
    if (!text) {
      setResult(null);
      return;
    }
    let cancelled = false;
    // 글자를 칠 때마다 묻지 않고, 잠깐 멈췄을 때 찾는다.
    const timer = window.setTimeout(() => {
      api
        .get<AccessUser[]>(`/api/servers/${guildId}/members?q=${encodeURIComponent(text)}`)
        .then((users) => !cancelled && setResult({ query: text, users }))
        .catch((caught: ApiError) => {
          if (cancelled) return;
          if (caught.status === 401 || caught.status === 403) onUnauthorized(caught);
          else setError(caught.message);
        });
    }, 350);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [text, guildId, onUnauthorized]);

  const found = result?.query === text ? result.users.filter((user) => !props.picked.includes(user.id)) : null;

  return (
    <div className="member-search">
      <input
        id="access-user"
        className="input"
        type="search"
        autoComplete="off"
        maxLength={32}
        placeholder="이름의 앞부분이나 유저 ID로 찾기"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      <div role="status">
        {error ? (
          <p className="warning">{error}</p>
        ) : text && found === null ? (
          <p className="hint">찾는 중…</p>
        ) : found?.length === 0 ? (
          <p className="hint">추가할 수 있는 멤버를 찾지 못했어요. 봇과 서버 소유자, 이미 고른 유저는 나오지 않아요.</p>
        ) : null}
      </div>
      {!error && found && found.length > 0 && (
        <ul className="people" aria-label="검색 결과">
          {found.map((user) => (
            <li key={user.id}>
              <Person user={user} />
              <button
                type="button"
                className="button"
                aria-label={`${user.name} 추가`}
                onClick={() => {
                  props.onPick(user);
                  setQuery("");
                }}
              >
                추가
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
