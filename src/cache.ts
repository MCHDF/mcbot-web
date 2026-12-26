/**
 * 한 번 받아 온 화면 데이터. 다시 들어온 화면이 봇의 응답을 기다리지 않고 바로 뜨게 한다.
 * 이 탭의 메모리에만 두므로 새로 고치면 사라지고, 로그인이 풀리면 비운다.
 */
export class DataCache {
  private readonly entries = new Map<string, unknown>();

  get<T>(path: string): T | null {
    return (this.entries.get(path) as T | undefined) ?? null;
  }

  set(path: string, data: unknown): void {
    this.entries.set(path, data);
  }

  /** 저장한 결과를 반영한다. 기다리는 사이 비워졌으면 되살리지 않는다. */
  change<T>(path: string, change: (data: T) => T): void {
    if (this.entries.has(path)) this.entries.set(path, change(this.entries.get(path) as T));
  }

  /** 이 주소와 그 아래 주소의 데이터를 지운다. */
  forget(path: string): void {
    for (const key of [...this.entries.keys()]) {
      if (key === path || key.startsWith(path + "/")) this.entries.delete(key);
    }
  }

  clear(): void {
    this.entries.clear();
  }
}

export const dataCache = new DataCache();
