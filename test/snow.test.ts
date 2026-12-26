import assert from "node:assert/strict";
import { test } from "node:test";
import { isWinter, Ledge } from "../src/winter/snow.js";

test("겨울 장식은 12월부터 2월까지만 나온다", () => {
  const months = Array.from({ length: 12 }, (_, month) => isWinter(new Date(2027, month, 15)));
  assert.deepEqual(months, [true, true, false, false, false, false, false, false, false, false, false, true]);
  assert.equal(isWinter(new Date(2026, 10, 30, 23, 59)), false);
  assert.equal(isWinter(new Date(2027, 1, 28, 23, 59)), true);
  assert.equal(isWinter(new Date(2027, 2, 1)), false);
});

test("눈은 한도까지만 쌓이고 둥근 모서리 끝에는 쌓이지 않는다", () => {
  const ledge = new Ledge(400, 17, 16);
  for (let round = 0; round < 400; round++) {
    for (let x = 0; x <= 400; x += 10) ledge.land(x, 1);
  }
  assert.ok(Math.max(...ledge.depth) <= 17.001);
  assert.ok(ledge.heightAt(200) > 16.9);
  assert.equal(ledge.heightAt(0), 0);
  assert.equal(ledge.heightAt(400), 0);
});

test("털면 눈이 대부분 떨어지고 다시 쌓인다", () => {
  const ledge = new Ledge(400, 17, 16);
  const sum = () => ledge.depth.reduce((total, depth) => total + depth, 0);
  const before = sum();
  const fallen = ledge.shake(() => 0.5).reduce((total, piece) => total + piece.amount, 0);
  const after = sum();
  assert.ok(after < before * 0.3);
  assert.ok(fallen > before * 0.7);
  ledge.land(200, 1);
  assert.ok(sum() > after);
});
