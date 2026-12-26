import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError } from "./api";
import { dataCache } from "./cache";

interface Loaded<T> {
  path: string;
  data: T | null;
  /** 이번에 화면을 연 뒤 받은 값인지. 아니면 전에 받아 둔 값이라 지금과 다를 수 있음 */
  fresh: boolean;
  /** 받아 둔 값과 다른 값이 와서 바뀔 때마다 1씩 늘어남 */
  version: number;
  error: ApiError | null;
}

/**
 * 전에 받아 둔 값이 있으면 먼저 보여 주고, 뒤에서 새로 받아 바꾼다.
 *
 * fresh가 될 때까지는 고칠 수 없게 해야 한다(inert). 옛 값에서 고치기 시작하면 새 값이 올 때 고친 것이 사라지거나,
 * 그 사이 다른 사람이 바꾼 설정을 옛 값으로 덮어쓸 수 있다.
 *
 * @param onError 오류를 직접 처리했으면(다른 화면으로 보냈으면) true. 아니면 error로 돌려준다.
 */
export function useCached<T>(path: string, onError: (error: ApiError) => boolean) {
  const start = (): Loaded<T> => ({ path, data: dataCache.get<T>(path), fresh: false, version: 0, error: null });
  const [state, setState] = useState(start);
  const [attempt, setAttempt] = useState(0);
  // 주소가 바뀐 직후의 한 번은 앞 주소의 값이 들어 있으므로 쓰지 않는다.
  const loaded = state.path === path ? state : start();

  const handler = useRef(onError);
  useEffect(() => {
    handler.current = onError;
  });

  useEffect(() => {
    let cancelled = false;
    setState(start());
    api
      .get<T>(path)
      .then((data) => {
        if (cancelled) return;
        const old = dataCache.get<T>(path);
        const changed = JSON.stringify(old) !== JSON.stringify(data);
        dataCache.set(path, data);
        setState((current) => ({
          path,
          data: changed ? data : old,
          fresh: true,
          version: current.version + (changed ? 1 : 0),
          error: null,
        }));
      })
      .catch((caught: ApiError) => {
        if (cancelled || handler.current(caught)) return;
        setState((current) => ({ ...current, error: caught }));
      });
    return () => {
      cancelled = true;
    };
  }, [path, attempt]);

  /** 저장한 결과를 화면과 받아 둔 값에 함께 반영한다. */
  const change = useCallback(
    (update: (data: T) => T) => {
      dataCache.change(path, update);
      setState((current) => (current.path === path && current.data !== null ? { ...current, data: update(current.data) } : current));
    },
    [path],
  );
  const retry = useCallback(() => setAttempt((count) => count + 1), []);

  return { data: loaded.data, fresh: loaded.fresh, version: loaded.version, error: loaded.error, change, retry };
}
