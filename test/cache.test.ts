import assert from "node:assert/strict";
import { test } from "node:test";
import { Bot } from "../server/bot.js";
import type { Config } from "../server/config.js";
import { DataCache } from "../src/cache.js";

test("받아 둔 화면 데이터는 서버별로 지워지고, 비운 뒤에는 저장 결과로 되살아나지 않는다", () => {
  const cache = new DataCache();
  cache.set("/api/servers/1", { n: 1 });
  cache.set("/api/servers/1/ticket", { n: 1 });
  cache.set("/api/servers/12", { n: 12 });
  cache.change<{ n: number }>("/api/servers/12", (data) => ({ n: data.n + 1 }));
  assert.deepEqual(cache.get("/api/servers/12"), { n: 13 });

  cache.forget("/api/servers/1");
  assert.equal(cache.get("/api/servers/1"), null);
  assert.equal(cache.get("/api/servers/1/ticket"), null);
  assert.deepEqual(cache.get("/api/servers/12"), { n: 13 });

  cache.clear();
  cache.change("/api/servers/12", () => ({ n: 99 }));
  assert.equal(cache.get("/api/servers/12"), null);
});

test("봇 정보는 기억해 두고, 오래되면 뒤에서 새로 묻고, 실패는 기억하지 않는다", async (t) => {
  let calls = 0;
  let status = 200;
  t.mock.method(globalThis, "fetch", async () => Response.json({ guildCount: ++calls }, { status }));
  t.mock.method(console, "error", () => {});
  let now = 0;
  const bot = new Bot({ botApiUrl: "http://bot.test", botApiToken: "t" } as Config, () => now);
  const count = async () => ((await bot.meta()).body as { guildCount: number }).guildCount;
  const settle = () => new Promise((resolve) => setImmediate(resolve));

  assert.deepEqual(await Promise.all([count(), count()]), [1, 1]);
  now = 59_000;
  assert.equal(await count(), 1);
  assert.equal(calls, 1);

  // 1분이 지나면 전에 받은 것을 바로 주고 뒤에서 새로 묻는다.
  now = 61_000;
  assert.equal(await count(), 1);
  await settle();
  assert.equal(calls, 2);
  assert.equal(await count(), 2);

  // 너무 오래된 것은 주지 않고 기다린다.
  now += 11 * 60_000;
  assert.equal(await count(), 3);

  // 봇이 꺼지면 다음 요청부터 드러나고, 돌아오면 바로 다시 보인다.
  now += 61_000;
  status = 503;
  assert.equal((await bot.meta()).status, 200);
  await settle();
  assert.equal((await bot.meta()).status, 503);
  status = 200;
  assert.equal((await bot.meta()).status, 200);
});
