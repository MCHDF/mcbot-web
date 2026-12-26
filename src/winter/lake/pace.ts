/** 가장 좋은 화질에 곱하는 값. 느리면 다음 단계로 내려간다. */
const SCALES = [1, 0.72, 0.5];
/** 이만큼 모아 평균을 낸다. */
const SAMPLES = 40;
/** 단계를 바꾸거나 다시 시작한 직후의 불안정한 장면은 세지 않는다. */
const WARM_UP = 12;
/** 장면 사이가 평균 이보다 길면(약 1초에 35번 미만) 화질을 낮춘다. */
const SLOW_MS = 28;
/** 가장 낮은 화질에서도 이보다 길면(1초에 20번 미만) 멈춘다. */
const TOO_SLOW_MS = 50;

/** 한 번 길게 멈칫한 것만으로 느린 기기로 보지 않게, 장면 하나는 이만큼까지만 센다. */
const STALL_MS = 100;

/** 기기가 장면을 제때 그리는지 보고 화질을 정한다. */
export class Pace {
  private level = 0;
  private skip = WARM_UP;
  private count = 0;
  private total = 0;
  stopped = false;

  /** 지금 화질(0~1) */
  get scale(): number {
    return SCALES[this.level];
  }

  restart(): void {
    this.skip = WARM_UP;
    this.count = 0;
    this.total = 0;
  }

  /** 앞 장면에서 걸린 시간을 더한다. 화질을 낮췄으면 "lower", 멈춰야 하면 "stop" */
  add(ms: number): "lower" | "stop" | null {
    if (this.skip > 0) {
      this.skip--;
      return null;
    }
    this.total += Math.min(ms, STALL_MS);
    if (++this.count < SAMPLES) return null;
    const average = this.total / this.count;
    this.restart();
    if (average > SLOW_MS && this.level < SCALES.length - 1) {
      this.level++;
      return "lower";
    }
    if (average > TOO_SLOW_MS) {
      this.stopped = true;
      return "stop";
    }
    return null;
  }
}
