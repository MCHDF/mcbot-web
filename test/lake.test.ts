import assert from "node:assert/strict";
import { test } from "node:test";
import { Pace } from "../src/winter/lake/pace.js";
import { ground, landMesh, pine, plantTrees, seeded, shore } from "../src/winter/lake/terrain.js";

/** 다음 판정이 나올 때까지 같은 간격으로 장면을 넣는다. */
function run(pace: Pace, ms: number, frames = 60) {
  for (let i = 0; i < frames; i++) {
    const verdict = pace.add(ms);
    if (verdict) return verdict;
  }
  return null;
}

test("제때 그리면 화질을 그대로 두고, 느리면 낮추다가 멈춘다", () => {
  const smooth = new Pace();
  assert.equal(run(smooth, 17, 1000), null);
  assert.equal(smooth.scale, 1);

  const slow = new Pace();
  assert.equal(run(slow, 80), "lower");
  assert.equal(run(slow, 80), "lower");
  assert.ok(slow.scale < 1);
  assert.equal(run(slow, 80), "stop");
  assert.equal(slow.stopped, true);
});

test("한 번 길게 멈칫해도 화질을 낮추지 않는다", () => {
  const pace = new Pace();
  assert.equal(run(pace, 17, 20), null);
  assert.equal(pace.add(3000), null);
  assert.equal(run(pace, 17, 1000), null);
  assert.equal(pace.scale, 1);
});

test("화질을 낮춰서 볼 만해지면 멈추지 않는다", () => {
  const pace = new Pace();
  assert.equal(run(pace, 40), "lower");
  assert.equal(run(pace, 40), "lower");
  assert.equal(run(pace, 40, 1000), null);
  assert.equal(pace.stopped, false);
});

test("호수는 수면보다 낮고, 나무는 호수 밖에만 있다", () => {
  assert.ok(shore(0, -20) < 0 && ground(0, -20) < 0);
  assert.ok(ground(-70, -84) > 15);
  const { near, far } = plantTrees(seeded(77));
  assert.equal(near.length, 10 * 6);
  assert.ok(far.length > 100 * 6);
  for (let i = 0; i < far.length; i += 6) assert.ok(shore(far[i], far[i + 2]) > 0);
});

test("모델의 숫자는 모두 유한하고 삼각형이 맞아떨어진다", () => {
  const { vertices, indices } = landMesh(seeded(77));
  assert.ok(vertices.every(Number.isFinite));
  assert.equal(indices.length % 3, 0);
  assert.ok(indices.every((index) => index < vertices.length / 6));
  const tree = pine(5, 10, 9);
  assert.ok(tree.every(Number.isFinite));
  assert.equal(tree.length % 12, 0);
});
