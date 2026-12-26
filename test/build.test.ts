import assert from "node:assert/strict";
import { test } from "node:test";
import { build } from "vite";

test("글꼴을 CSS 안에 넣지 않는다 (서버의 CSP가 data: 글꼴을 막음)", async () => {
  const result = await build({ logLevel: "silent", build: { write: false } });
  assert.ok("output" in result);
  const css = result.output.filter((file) => file.fileName.endsWith(".css")).map((file) => String("source" in file ? file.source : ""));
  assert.ok(css.length > 0);
  assert.match(css.join(""), /url\([^)]*\.woff2/);
  assert.doesNotMatch(css.join(""), /url\(["']?data:/);
});
