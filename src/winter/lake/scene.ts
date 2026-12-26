import type { Sway } from "../snow";
import { Pace } from "./pace";
import { LakeRenderer, type TextBox } from "./renderer";

/** 화면의 1px을 몇 칸까지 나눠 그릴지. 이보다 촘촘하면 차이는 안 보이고 느려지기만 한다. */
const MAX_RATIO = 1.75;

export interface LakeOptions {
  /** 장면이 깔리는 요소. 캔버스를 이 안에 만든다. */
  container: HTMLElement;
  /** 커서를 따라가는 넓이의 요소. container는 이 요소를 꽉 채운다. */
  host: HTMLElement;
  /** 글이 있는 요소. 그 뒤의 오로라는 어두워진다. */
  text: HTMLElement | null;
  /** 시점이 치우친 정도. 여기서 바꾸고, 내리는 눈도 같은 값을 읽어 함께 움직인다. */
  sway: Sway;
  /** 그리는 도중 3D를 더 쓸 수 없게 됐을 때 */
  onLost: () => void;
}

/** 언 호수 장면을 움직인다. 화면 밖에 있거나 탭이 가려져 있으면 멈추고, 느린 기기에서는 화질을 낮춘다. */
export class LakeScene {
  private readonly canvas = document.createElement("canvas");
  private readonly renderer: LakeRenderer;
  private readonly still = window.matchMedia("(prefers-reduced-motion: reduce)");
  private readonly resizes: ResizeObserver;
  private readonly visibility: IntersectionObserver;
  private readonly pace = new Pace();
  private text: TextBox = [0, 0, 0, 0];
  /** 커서 위치(-1~1). 커서가 없으면 천천히 스스로 흔들린다. */
  private goal: { x: number; y: number } | null = null;
  private onScreen = true;
  private frame = 0;
  private last = 0;
  private time = 0;

  /** 3D를 쓸 수 없는 기기에서는 오류를 던진다. */
  constructor(private readonly options: LakeOptions) {
    try {
      this.renderer = new LakeRenderer(this.canvas);
    } catch (error) {
      // 준비하다 실패하면 그래픽 메모리가 남지 않게 돌려준다.
      this.canvas.getContext("webgl2")?.getExtension("WEBGL_lose_context")?.loseContext();
      throw error;
    }
    options.container.append(this.canvas);
    this.canvas.addEventListener("webglcontextlost", options.onLost);
    options.host.addEventListener("pointermove", this.look);
    options.host.addEventListener("pointerleave", this.rest);
    this.resizes = new ResizeObserver(() => this.measure());
    this.resizes.observe(options.host);
    if (options.text) this.resizes.observe(options.text);
    this.visibility = new IntersectionObserver((entries) => {
      this.onScreen = entries[entries.length - 1].isIntersecting;
      this.run();
    });
    this.visibility.observe(options.host);
    document.addEventListener("visibilitychange", this.run);
    this.still.addEventListener("change", this.run);
    this.measure();
    this.run();
  }

  destroy(): void {
    cancelAnimationFrame(this.frame);
    const { host } = this.options;
    this.canvas.removeEventListener("webglcontextlost", this.options.onLost);
    host.removeEventListener("pointermove", this.look);
    host.removeEventListener("pointerleave", this.rest);
    this.resizes.disconnect();
    this.visibility.disconnect();
    document.removeEventListener("visibilitychange", this.run);
    this.still.removeEventListener("change", this.run);
    this.renderer.destroy();
    this.canvas.remove();
  }

  private readonly look = (event: PointerEvent): void => {
    // 손가락은 화면을 넘기는 중이므로 따라가지 않는다.
    if (event.pointerType !== "mouse") return;
    const box = this.options.host.getBoundingClientRect();
    this.goal = {
      x: ((event.clientX - box.left) / box.width) * 2 - 1,
      y: ((event.clientY - box.top) / box.height) * 2 - 1,
    };
  };

  private readonly rest = (): void => {
    this.goal = null;
  };

  private readonly run = (): void => {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    if (this.still.matches) {
      this.options.sway.x = 0;
      this.options.sway.y = 0;
      this.draw(0);
      return;
    }
    if (!this.onScreen || document.hidden || this.pace.stopped) return;
    this.last = performance.now();
    this.pace.restart();
    this.frame = requestAnimationFrame(this.tick);
  };

  private readonly tick = (now: number): void => {
    this.frame = requestAnimationFrame(this.tick);
    const elapsed = now - this.last;
    // 120Hz 이상의 화면에서도 1초에 60번 남짓만 그린다.
    if (elapsed < 10) return;
    this.last = now;
    const seconds = Math.min(0.05, elapsed / 1000);
    this.time += seconds;
    this.follow(seconds);
    this.draw(seconds);

    const verdict = this.pace.add(elapsed);
    if (verdict === "lower") this.measure();
    // 가장 낮은 화질로도 버거우면 마지막 장면을 그림처럼 남겨 둔다.
    if (verdict === "stop") cancelAnimationFrame(this.frame);
  };

  private follow(seconds: number): void {
    const { sway } = this.options;
    const goal = this.goal ?? { x: Math.sin(this.time * 0.35) * 0.45, y: Math.sin(this.time * 0.27 + 1) * 0.3 };
    const ease = 1 - Math.exp(-seconds * (this.goal ? 3 : 1));
    sway.x += (goal.x - sway.x) * ease;
    sway.y += (goal.y - sway.y) * ease;
  }

  private measure(): void {
    const box = this.options.host.getBoundingClientRect();
    const text = this.options.text?.getBoundingClientRect();
    if (text) this.text = [text.left - box.left, text.top - box.top, text.right - box.left, text.bottom - box.top];
    this.renderer.resize(box.width, box.height, Math.min(MAX_RATIO, window.devicePixelRatio || 1) * this.pace.scale);
    // 크기를 바꾸면 캔버스가 비므로 바로 다시 그린다.
    this.draw(0);
  }

  private draw(seconds: number): void {
    const { sway } = this.options;
    this.renderer.draw(seconds, this.time, sway.x, sway.y, this.text);
  }
}
