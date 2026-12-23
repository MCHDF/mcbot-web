import type { AccessRole } from "../types";

/** 역할 여러 개 고르기. 고른 순서와 상관없이 늘 Discord의 역할 순서로 돌려준다. */
export function RoleSelect(props: {
  id: string;
  /** 고를 수 있는 역할 (Discord 순서) */
  roles: AccessRole[];
  value: string[];
  max: number;
  /** 고른 역할을 보여 주기만 할 때 */
  disabled?: boolean;
  onChange: (roleIds: string[]) => void;
}) {
  const { roles, value } = props;
  const selected = roles.filter((role) => value.includes(role.id));
  // 순서가 고정이라, 뺐다가 다시 넣으면 바뀐 것이 없는 상태로 돌아온다.
  const set = (ids: string[]) => props.onChange(roles.map((role) => role.id).filter((id) => ids.includes(id)));

  return (
    <>
      {selected.length > 0 && (
        <ul className="chips">
          {selected.map((role) => (
            <li key={role.id}>
              <span className="role-dot" style={{ background: role.color ?? undefined }} aria-hidden="true" />
              {role.name}
              {!props.disabled && (
                <button type="button" aria-label={`${role.name} 역할 빼기`} onClick={() => set(value.filter((id) => id !== role.id))}>
                  ×
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {value.length < props.max ? (
        <select
          id={props.id}
          className="select"
          value=""
          disabled={props.disabled}
          onChange={(event) => event.target.value && set([...value, event.target.value])}
        >
          <option value="">역할 추가…</option>
          {roles
            .filter((role) => !value.includes(role.id))
            .map((role) => (
              <option key={role.id} value={role.id}>
                {role.name}
              </option>
            ))}
        </select>
      ) : (
        <p className="hint">{props.max}개까지 고를 수 있어요.</p>
      )}
    </>
  );
}
