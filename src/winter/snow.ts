/** 눈 내리는 화면을 캔버스에 그린다. React와 무관하며, 화면에 붙이는 일은 Winter.tsx가 한다. */

/** 12월부터 2월까지. 보는 사람의 시간대로 센다. */
export function isWinter(date: Date): boolean {
  const month = date.getMonth();
  return month === 11 || month <= 1;
}

/** 시점이 좌우 · 위아래로 치우친 정도(-1~1). 뒤에 3D 장면이 있으면 그 장면이 바꾼다. */
export interface Sway {
  x: number;
  y: number;
}

/** 쌓인 눈의 높이를 재는 간격(px) */
const STEP = 2;

/** 눈이 쌓이는 가로 턱. 카드의 윗변이나 위쪽 막대의 아랫변 */
export class Ledge {
  /** 칸마다 쌓인 높이(px) */
  readonly depth: Float32Array;

  constructor(
    readonly width: number,
    /** 가장 많이 쌓였을 때의 높이 */
    readonly max: number,
    /** 모서리의 둥근 정도. 눈이 곡선을 따라 얹힌다. */
    readonly radius: number,
  ) {
    this.depth = new Float32Array(Math.max(2, Math.ceil(width / STEP) + 1));
    // 처음부터 어느 정도 쌓여 있게 한다. 화면을 옮겨도 모양이 튀지 않도록 무작위로 정하지 않는다.
    for (let i = 0; i < this.depth.length; i++) {
      const x = i * STEP;
      const lumps = 0.62 + 0.2 * Math.sin(x / 37) + 0.12 * Math.sin(x / 17 + 1.3) + 0.06 * Math.sin(x / 7 + 4);
      this.depth[i] = this.limit(i) * lumps;
    }
  }

  /** 끝으로 갈수록 눈이 얇아지는 한도. 모서리가 둥글지 않으면 끝까지 쌓인다. */
  private limit(i: number): number {
    if (this.radius === 0) return this.max;
    const fromEdge = Math.min(i * STEP, this.width - i * STEP);
    const t = Math.min(1, Math.max(0, fromEdge / (this.radius * 2.5)));
    return this.max * Math.sqrt(t);
  }

  /** 둥근 모서리 때문에 윗변이 그 자리에서 내려앉은 정도 */
  drop(x: number): number {
    const inset = this.radius - Math.min(x, this.width - x);
    if (inset <= 0) return 0;
    return this.radius - Math.sqrt(Math.max(0, this.radius ** 2 - inset ** 2));
  }

  /** 이 자리에 쌓인 눈의 높이 */
  heightAt(x: number): number {
    return this.depth[Math.min(this.depth.length - 1, Math.max(0, Math.round(x / STEP)))];
  }

  /** 눈송이 하나가 내려앉는다. 둘레까지 완만하게 쌓인다. */
  land(x: number, amount: number): void {
    const center = Math.round(x / STEP);
    for (let k = -4; k <= 4; k++) {
      const i = center + k;
      if (i < 0 || i >= this.depth.length) continue;
      this.depth[i] = Math.min(this.limit(i), this.depth[i] + amount * Math.exp(-(k * k) / 6));
    }
  }

  /** 쌓인 눈을 대부분 털어 낸다. 떨어져 나간 자리와 양을 돌려준다. */
  shake(random: () => number = Math.random): { x: number; amount: number }[] {
    const fallen: { x: number; amount: number }[] = [];
    for (let i = 0; i < this.depth.length; i++) {
      const amount = this.depth[i] * (0.72 + 0.2 * random());
      if (amount < 0.5) continue;
      this.depth[i] -= amount;
      fallen.push({ x: i * STEP, amount });
    }
    // 털린 자리가 톱니처럼 보이지 않게 고른다.
    for (let i = 1; i < this.depth.length - 1; i++) {
      this.depth[i] = (this.depth[i - 1] + this.depth[i] * 2 + this.depth[i + 1]) / 4;
    }
    return fallen;
  }
}

interface Flake {
  x: number;
  y: number;
  /** 0은 멀리, 1은 눈앞. 가까울수록 크고 빠르고, 시점에 따라 크게 움직인다. */
  near: number;
  radius: number;
  speed: number;
  phase: number;
  pink: boolean;
}

interface Clump {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  /** 떨어지기 전에 버티는 시간(초). 한 줄로 떨어지지 않고 우수수 떨어지게 한다. */
  wait: number;
  /** 남은 시간(초) */
  life: number;
}

const SNOW = "#eef2fb";
/** 쌓인 눈의 아래쪽 그늘 */
const SNOW_SHADE = "#c3cde4";
/** 드물게 섞이는 눈송이. 홈페이지의 포인트 색을 밝게 한 것 */
const PINK_SNOW = "#ffd0e2";
const MAX_FLAKES = 170;
/** 가장 작은 눈송이의 반지름(px) */
const MIN_RADIUS = 0.8;

export interface SnowOptions {
  /** 눈이 내리는 캔버스. 부모 요소를 꽉 채운다. */
  back: HTMLCanvasElement;
  /** 털어 낸 눈이 떨어지는 캔버스. 글자와 카드보다 앞에 있다. */
  front?: HTMLCanvasElement | null;
  /** 윗변에 눈이 쌓이는 요소. 없으면 부모 요소의 바닥에 쌓인다. */
  target?: HTMLElement | null;
  /** 글이 있는 요소. 그 뒤로 지나는 눈송이는 읽는 데 방해되지 않게 흐려진다. */
  text?: HTMLElement | null;
  /** 눈송이 하나가 차지하는 넓이(px²). 작을수록 많이 내린다. */
  spread: number;
  /** 가장 많이 쌓였을 때의 높이(px) */
  depth: number;
  /** 눈앞의 눈송이가 가장 작은 것보다 얼마나 더 큰지(px) */
  size: number;
  /** 있으면 눈송이가 시점을 따라 움직인다. */
  sway?: Sway;
}

/** 캔버스 하나에 내리는 눈. 화면 밖에 있거나 탭이 가려져 있으면 멈춘다. */
export class SnowScene {
  private readonly host: HTMLElement;
  private readonly still = window.matchMedia("(prefers-reduced-motion: reduce)");
  private readonly resizes: ResizeObserver;
  private readonly visibility: IntersectionObserver;
  private width = 0;
  private height = 0;
  private ledge: Ledge | null = null;
  private ledgeX = 0;
  private ledgeY = 0;
  private text = { left: Infinity, top: 0, right: 0, bottom: 0 };
  private flakes: Flake[] = [];
  private clumps: Clump[] = [];
  /** 앞 장면에서의 시점 */
  private seen: Sway = { x: 0, y: 0 };
  private onScreen = true;
  private frame = 0;
  private last = 0;
  private time = 0;

  constructor(private readonly options: SnowOptions) {
    this.host = options.back.parentElement!;
    this.resizes = new ResizeObserver(() => this.measure());
    this.resizes.observe(this.host);
    if (options.target) this.resizes.observe(options.target);
    this.visibility = new IntersectionObserver((entries) => {
      this.onScreen = entries[entries.length - 1].isIntersecting;
      this.run();
    });
    this.visibility.observe(this.host);
    document.addEventListener("visibilitychange", this.run);
    this.still.addEventListener("change", this.run);
    this.measure();
    this.run();
  }

  destroy(): void {
    cancelAnimationFrame(this.frame);
    this.resizes.disconnect();
    this.visibility.disconnect();
    document.removeEventListener("visibilitychange", this.run);
    this.still.removeEventListener("change", this.run);
  }

  /** 쌓인 눈을 털어 떨어뜨린다. 움직임을 줄인 환경에서는 아무것도 하지 않는다. */
  shake(): void {
    if (!this.ledge || !this.options.front || this.still.matches) return;
    for (const { x, amount } of this.ledge.shake()) {
      if (Math.random() < 0.35) continue;
      this.clumps.push({
        x: this.ledgeX + x,
        y: this.ledgeY + this.ledge.drop(x) - amount * Math.random(),
        vx: (Math.random() - 0.5) * 46,
        vy: -30 * Math.random(),
        radius: 0.8 + Math.random() * Math.min(2.4, amount / 5),
        wait: Math.random() ** 2 * 0.35,
        life: 0.7 + Math.random() * 0.8,
      });
    }
  }

  private readonly run = (): void => {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    if (this.still.matches) {
      this.clumps = [];
      this.draw();
      return;
    }
    if (!this.onScreen || document.hidden) return;
    this.last = performance.now();
    this.frame = requestAnimationFrame(this.tick);
  };

  private readonly tick = (now: number): void => {
    // 잠깐 멈췄다 돌아와도 눈이 한꺼번에 건너뛰지 않게 한다.
    const seconds = Math.min(0.05, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    this.move(seconds);
    this.draw();
    this.frame = requestAnimationFrame(this.tick);
  };

  private measure(): void {
    const box = this.host.getBoundingClientRect();
    this.width = box.width;
    this.height = box.height;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    for (const canvas of [this.options.back, this.options.front]) {
      if (!canvas) continue;
      canvas.width = Math.round(box.width * ratio);
      canvas.height = Math.round(box.height * ratio);
      canvas.getContext("2d")?.setTransform(ratio, 0, 0, ratio, 0, 0);
    }

    const target = this.options.target;
    const rect = target?.getBoundingClientRect();
    const width = rect ? rect.width : box.width;
    this.ledgeX = rect ? rect.left - box.left : 0;
    this.ledgeY = rect ? rect.top - box.top : box.height;
    // 높이만 바뀌었으면 쌓인 눈은 그대로 둔다.
    if (!this.ledge || Math.abs(this.ledge.width - width) > 0.5) {
      const radius = target ? parseFloat(getComputedStyle(target).borderTopLeftRadius) || 0 : 0;
      this.ledge = new Ledge(width, this.options.depth, radius);
    }

    const text = this.options.text?.getBoundingClientRect();
    if (text) {
      this.text = { left: text.left - box.left, top: text.top - box.top, right: text.right - box.left, bottom: text.bottom - box.top };
    }

    const count = Math.min(MAX_FLAKES, Math.round((this.width * this.height) / this.options.spread));
    this.flakes.length = Math.min(this.flakes.length, count);
    while (this.flakes.length < count) this.flakes.push(this.flake(Math.random() * this.height));
    this.draw();
  }

  private flake(y: number): Flake {
    // 작고 느린 눈송이(멀리 있는 것)가 더 많다.
    const near = Math.random() ** 2.4;
    return {
      x: Math.random() * this.width,
      y,
      near,
      radius: MIN_RADIUS + near * this.options.size,
      speed: 16 + near * this.options.size * 18 + Math.random() * 6,
      phase: Math.random() * Math.PI * 2,
      pink: Math.random() < 0.1,
    };
  }

  private move(seconds: number): void {
    this.time += seconds;
    const wind = Math.sin(this.time / 7) * 9;
    const ledge = this.ledge;
    const sway = this.options.sway ?? this.seen;
    const turnX = sway.x - this.seen.x;
    const turnY = sway.y - this.seen.y;
    this.seen = { x: sway.x, y: sway.y };
    this.flakes.forEach((flake, i) => {
      const before = flake.y;
      const reach = 6 + flake.near * 74;
      flake.x -= turnX * reach;
      flake.y -= turnY * reach * 0.5;
      flake.y += flake.speed * seconds;
      flake.x += (Math.sin(this.time * 0.8 + flake.phase) * 9 + wind) * seconds;
      if (flake.x < -4) flake.x = this.width + 4;
      if (flake.x > this.width + 4) flake.x = -4;

      const x = flake.x - this.ledgeX;
      if (ledge && x >= 0 && x <= ledge.width) {
        const surface = this.ledgeY + ledge.drop(x) - ledge.heightAt(x);
        // 턱 위에서 내려온 것만 쌓인다. 옆에서 카드 뒤로 흘러든 것은 그대로 지나간다.
        if (flake.y >= surface && before <= surface + 1) {
          ledge.land(x, Math.min(1.1, flake.radius * 0.45));
          this.flakes[i] = this.flake(-4);
          return;
        }
      }
      if (flake.y > this.height + 4) this.flakes[i] = this.flake(-4);
    });

    for (const clump of this.clumps) {
      if (clump.wait > 0) {
        clump.wait -= seconds;
        continue;
      }
      clump.vy += 520 * seconds;
      clump.x += clump.vx * seconds;
      clump.y += clump.vy * seconds;
      clump.life -= seconds;
    }
    this.clumps = this.clumps.filter((clump) => clump.life > 0);
  }

  private draw(): void {
    const back = this.options.back.getContext("2d");
    if (!back) return;
    back.clearRect(0, 0, this.width, this.height);
    for (const flake of this.flakes) {
      // 눈앞의 큰 눈송이는 초점이 맞지 않은 것처럼 옅게 한다.
      back.globalAlpha = (flake.near > 0.8 ? 0.5 : 0.35 + flake.near * 0.55) * this.clarity(flake);
      back.fillStyle = flake.pink ? PINK_SNOW : SNOW;
      back.beginPath();
      back.arc(flake.x, flake.y, flake.radius, 0, Math.PI * 2);
      back.fill();
    }
    back.globalAlpha = 1;
    if (this.ledge) this.drawLedge(back, this.ledge);

    const front = this.options.front?.getContext("2d");
    if (!front) return;
    front.clearRect(0, 0, this.width, this.height);
    front.fillStyle = SNOW;
    for (const clump of this.clumps) {
      front.globalAlpha = Math.min(1, clump.life * 2.2);
      front.beginPath();
      front.arc(clump.x, clump.y, clump.radius, 0, Math.PI * 2);
      front.fill();
    }
    front.globalAlpha = 1;
  }

  /** 글 뒤에서는 흐리게(글 가장자리에서 24px에 걸쳐), 바닥에 쌓이지 않는 눈은 바닥에서 잘려 보이지 않게 사라진다. */
  private clarity({ x, y }: Flake): number {
    const { left, top, right, bottom } = this.text;
    const inside = Math.min(x - left, right - x, y - top, bottom - y);
    const behindText = Math.min(1, Math.max(0, (inside + 24) / 24));
    const nearFloor = this.options.target ? Math.min(1, Math.max(0, (this.height - y - 4) / 40)) : 1;
    return (1 - 0.75 * behindText) * nearFloor;
  }

  private drawLedge(context: CanvasRenderingContext2D, ledge: Ledge): void {
    const right = this.ledgeX + ledge.width;
    const shade = context.createLinearGradient(0, this.ledgeY - ledge.max, 0, this.ledgeY + 2);
    shade.addColorStop(0, "#ffffff");
    shade.addColorStop(1, SNOW_SHADE);
    context.fillStyle = shade;
    context.beginPath();
    context.moveTo(this.ledgeX, this.ledgeY + ledge.radius);
    for (let i = 0; i < ledge.depth.length; i++) {
      const x = Math.min(i * STEP, ledge.width);
      context.lineTo(this.ledgeX + x, this.ledgeY + ledge.drop(x) - ledge.depth[i]);
    }
    context.lineTo(right, this.ledgeY + ledge.radius);
    context.closePath();
    context.fill();
  }
}
