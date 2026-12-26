/** 언 호수 장면의 땅과 나무. 카메라는 원점에서 -z를 보고, 호수의 수면은 높이 0이다. */

/** 같은 씨앗이면 항상 같은 순서로 나오는 난수(0~1). 접속할 때마다 지형이 달라지지 않게 한다. */
export function seeded(seed: number): () => number {
  return () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t;

function smooth(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

function hash(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

function noise(x: number, y: number): number {
  const i = Math.floor(x);
  const j = Math.floor(y);
  const u = smooth(0, 1, x - i);
  const v = smooth(0, 1, y - j);
  return mix(mix(hash(i, j), hash(i + 1, j), u), mix(hash(i, j + 1), hash(i + 1, j + 1), u), v);
}

/** 산등성이처럼 날이 선 노이즈 */
function ridged(x: number, y: number): number {
  let sum = 0;
  let amplitude = 0.55;
  let weight = 1;
  for (let k = 0; k < 3; k++) {
    const n = 1.02 - Math.sqrt((noise(x, y) * 2 - 1) ** 2 + 0.003);
    sum += n * n * amplitude * weight;
    weight = Math.min(1, n * 1.4);
    amplitude *= 0.5;
    x = x * 2.03 + 17;
    y = y * 2.03 + 9;
  }
  return sum;
}

/** 호숫가에서 떨어진 거리. 호수 안이면 음수 */
export function shore(x: number, z: number): number {
  const d = -z;
  const wobble = (noise(x * 0.25 + 5, z * 0.25) - 0.5) * 2.2 * Math.min(1, d / 14);
  return Math.max(Math.abs(x + 0.4) - (4 + (d - 6) * 0.8), d - 45 - 4 * (noise(x * 0.06, 3) - 0.5)) + wobble;
}

/** 봉우리: [좌우, 거리, 높이, 폭] */
const PEAKS = [
  [-70, 84, 34, 44], [-41, 92, 24, 30], [-17, 98, 21, 28], [5, 88, 24, 27], [30, 96, 31, 36],
  [60, 88, 30, 34], [86, 90, 40, 46], [-104, 100, 40, 50], [118, 104, 40, 50],
];

/** 땅의 높이. 호수는 0보다 아래로 파여 있다. */
export function ground(x: number, z: number): number {
  const s = shore(x, z);
  const d = -z;
  if (s < 0) return Math.max(-1.2, s * 0.5);
  const bank = 0.75 * (1 - Math.exp(-s * 0.7)) + (noise(x * 0.35, z * 0.35) - 0.3) * 0.55 * Math.min(1, s * 0.5);
  let top = 0;
  const cut = ridged(x * 0.042 + 3.3, z * 0.042 + 1.7);
  for (const [px, pd, height, width] of PEAKS) {
    const t = 1 - Math.hypot(x - px, (d - pd) * 1.15) / width;
    if (t > 0) top = Math.max(top, height * Math.pow(t, 1.42) * (0.86 + 0.44 * cut));
  }
  return bank + smooth(46, 62, d) * (top + cut * 1.8);
}

const COLUMNS = 210;
const ROWS = 170;

/** 땅의 그물. 가까울수록 촘촘하다. 꼭짓점마다 위치 3개, 법선 3개 */
export function landMesh(random: () => number): { vertices: number[]; indices: number[] } {
  const vertices: number[] = [];
  const indices: number[] = [];
  for (let j = 0; j <= ROWS; j++) {
    for (let i = 0; i <= COLUMNS; i++) {
      const jitterX = i && i < COLUMNS ? (random() - 0.5) * 0.25 : 0;
      const jitterZ = j && j < ROWS ? (random() - 0.5) * 0.25 : 0;
      const d = 4.6 * Math.pow(30, (j + jitterZ) / ROWS);
      const x = ((i + jitterX) / COLUMNS - 0.5) * 2.7 * d;
      const z = -d;
      const e = 0.02 * d;
      const nx = ground(x - e, z) - ground(x + e, z);
      const nz = ground(x, z - e) - ground(x, z + e);
      const length = Math.hypot(nx, 2 * e, nz);
      vertices.push(x, ground(x, z), z, nx / length, (2 * e) / length, nz / length);
      if (i < COLUMNS && j < ROWS) {
        const a = j * (COLUMNS + 1) + i;
        const b = a + COLUMNS + 1;
        if ((i + j) % 2) indices.push(a, a + 1, b, a + 1, b + 1, b);
        else indices.push(a, a + 1, b + 1, a, b + 1, b);
      }
    }
  }
  return { vertices, indices };
}

/** 꼭짓점: 위치 3개와 눈의 정도(0~1). 음수는 그늘(-1)과 기둥(-2) */
type Point = [number, number, number, number];

/** 침엽수: 아래로 처진 가지를 층층이 쌓는다. 높이는 1이다. */
export function pine(tiers: number, segments: number, seed: number): number[] {
  const random = seeded(seed);
  const out: number[] = [];
  const triangle = (...points: Point[]) => points.forEach((point) => out.push(...point));

  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * 6.283;
    const b = ((i + 1) / 6) * 6.283;
    const r = 0.02;
    const A: Point = [Math.cos(a) * r, -0.03, Math.sin(a) * r, -2];
    const B: Point = [Math.cos(b) * r, -0.03, Math.sin(b) * r, -2];
    const C: Point = [B[0], 0.2, B[2], -2];
    const D: Point = [A[0], 0.2, A[2], -2];
    triangle(A, B, C);
    triangle(A, C, D);
  }

  for (let k = 0; k < tiers; k++) {
    const f = k / tiers;
    const last = k === tiers - 1;
    const y = 0.1 + 0.8 * Math.pow(f, 0.88);
    const radius = 0.215 * Math.pow(1 - f, 0.82) + 0.018;
    const top = last ? 1 : y + 0.92 / tiers + 0.075 * (1 - f);
    const offset = random() * 6;
    const ring = Array.from({ length: segments }, (_, i): Point => {
      const angle = offset + (i / segments) * 6.283;
      const tip = i % 2 === 0;
      const reach = radius * (tip ? 1 + (random() - 0.5) * 0.3 : 0.62);
      const height = y + (tip ? -0.028 * (1 - f * 0.6) : 0.012) + (random() - 0.5) * 0.012;
      return [Math.cos(angle) * reach, height, Math.sin(angle) * reach, tip ? 0.85 : 0.35];
    });
    const middle = ring.map((p): Point => [p[0] * 0.5, mix(p[1], top, 0.42), p[2] * 0.5, 0.62]);
    const shaded = (p: Point): Point => [p[0], p[1], p[2], -1];
    for (let i = 0; i < segments; i++) {
      const n = (i + 1) % segments;
      triangle(ring[i], ring[n], middle[n]);
      triangle(ring[i], middle[n], middle[i]);
      triangle(middle[i], middle[n], [0, top, 0, last ? 0.9 : 0.1]);
      triangle(shaded(ring[n]), shaded(ring[i]), [0, y + 0.05, 0, -1]);
    }
  }
  return out;
}

/** 가까이 있는 나무: [호숫가에서 떨어진 거리(음수는 왼쪽), 카메라와의 거리, 키] */
const NEAR = [
  [-0.9, 9.6, 3.2], [-0.7, 12, 2.1], [-2.2, 13.4, 3.9], [-1.4, 16.5, 2.8], [-2.6, 20, 4],
  [1.3, 9.4, 4.2], [0.8, 11.6, 1.9], [2, 13, 3.4], [1.2, 16, 2.6], [2.8, 19, 4.3],
];

/** 나무를 심을 자리. 나무마다 위치 3개, 키, 돌린 각도, 굵기 */
export function plantTrees(random: () => number): { near: number[]; far: number[] } {
  const near: number[] = [];
  const far: number[] = [];
  const plant = (list: number[], x: number, z: number, height: number) =>
    list.push(x, ground(x, z) - 0.04 * height, z, height, random() * 6.283, 0.88 + random() * 0.3);

  for (const [side, d, height] of NEAR) plant(near, Math.sign(side) * (4 + (d - 6) * 0.8) + side - 0.4, -d, height);
  for (let planted = 0, tries = 0; planted < 420 && tries < 9000; tries++) {
    const d = 20 + random() * 42;
    const x = (random() - 0.5) * 2.5 * d;
    const s = shore(x, -d);
    if (s < 0.7 || s > 15 || noise(x * 0.13 + 50, d * 0.13) < 0.36 || ground(x, -d) > 6) continue;
    plant(far, x, -d, 1.9 + random() * random() * 3.2 + noise(x * 0.1, 8) * 1.1);
    planted++;
  }
  return { near, far };
}
