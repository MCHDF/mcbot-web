import { useEffect, useRef, useSyncExternalStore } from "react";
import { isWinter, SnowScene } from "./snow";

/** 눈을 꺼 둔 것을 이 브라우저에 기억한다. */
const STORAGE_KEY = "mcbot-snow";

const listeners = new Set<() => void>();
let snowing = readChoice();

function readChoice(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) !== "off";
  } catch {
    return true; // 저장소를 막아 둔 브라우저
  }
}

function choose(on: boolean): void {
  snowing = on;
  try {
    localStorage.setItem(STORAGE_KEY, on ? "on" : "off");
  } catch {
    // 기억하지 못해도 이번에는 바뀐다.
  }
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** 지금 겨울 장식을 보여 줄지. 겨울이 아니거나 꺼 두었으면 false */
export function useSnow(): boolean {
  const on = useSyncExternalStore(subscribe, () => snowing);
  return on && isWinter(new Date());
}

/** 눈을 끄고 켜는 버튼. 겨울에만 나온다. */
export function SnowToggle({ compact = false }: { compact?: boolean }) {
  const on = useSnow();
  if (!isWinter(new Date())) return null;
  const label = on ? "눈 끄기" : "눈 켜기";
  return (
    <button
      type="button"
      className={"button quiet snow-toggle" + (compact ? " compact" : "")}
      onClick={() => choose(!on)}
      title={compact ? label : undefined}
    >
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" className={on ? undefined : "off"}>
        <path d="M12 2.5v19M3.8 7.25l16.4 9.5M20.2 7.25l-16.4 9.5M9 4.2l3 2.6 3-2.6M9 19.8l3-2.6 3 2.6M3.6 11.1l3.8-1.3-.8-3.9M20.4 12.9l-3.8 1.3.8 3.9M20.4 11.1l-3.8-1.3.8-3.9M3.6 12.9l3.8 1.3-.8 3.9" />
      </svg>
      <span className={compact ? "visually-hidden" : undefined}>{label}</span>
    </button>
  );
}

/** 첫 화면의 눈. target 위에 쌓이고, shakes가 늘어날 때마다 털린다. text 뒤에서는 흐려진다. 부모는 position이 있어야 한다. */
export function HeroSnow(props: {
  target: React.RefObject<HTMLElement | null>;
  text: React.RefObject<HTMLElement | null>;
  shakes: number;
}) {
  const { target, text, shakes } = props;
  const back = useRef<HTMLCanvasElement>(null);
  const front = useRef<HTMLCanvasElement>(null);
  const scene = useRef<SnowScene | null>(null);

  useEffect(() => {
    const created = new SnowScene({
      back: back.current!,
      front: front.current,
      target: target.current,
      text: text.current,
      spread: 7000,
      depth: 17,
    });
    scene.current = created;
    return () => {
      created.destroy();
      scene.current = null;
    };
  }, [target, text]);

  const shaken = useRef(shakes);
  useEffect(() => {
    if (shakes === shaken.current) return;
    shaken.current = shakes;
    scene.current?.shake();
  }, [shakes]);

  return (
    <>
      <Hills />
      <canvas ref={back} className="snow" aria-hidden="true" />
      <canvas ref={front} className="snow snow-front" aria-hidden="true" />
    </>
  );
}

/** 위쪽 막대 안에만 조금 내리는 눈 */
export function BarSnow() {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const scene = new SnowScene({ back: canvas.current!, spread: 3600, depth: 5 });
    return () => scene.destroy();
  }, []);
  return <canvas ref={canvas} className="snow" aria-hidden="true" />;
}

/** 달빛을 받은 눈 덮인 언덕. 맨 앞 언덕은 아래로 갈수록 바탕색이 되어, 페이지가 눈밭에서 이어진다. */
function Hills() {
  return (
    <svg className="hills" viewBox="0 0 1440 220" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        {["far", "mid", "near"].map((hill) => (
          <linearGradient key={hill} id={`hill-${hill}`} className={`hill-${hill}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" />
            <stop offset="1" />
          </linearGradient>
        ))}
      </defs>
      <path fill="url(#hill-far)" d="M0 96C140 44 270 32 420 72s260 58 420 10 330-70 600 22v116H0z" />
      <path fill="url(#hill-mid)" d="M0 128c190-46 340-30 520 6s330 30 500-14 290-40 420-8v108H0z" />
      <path fill="url(#hill-near)" d="M0 166c210-30 400 14 640 10s470-52 800-18v62H0z" />
    </svg>
  );
}
