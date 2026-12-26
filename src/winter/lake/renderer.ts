import { AURORA, HEAD, ICE, LAND, SKY_DOME, TREE } from "./shaders";
import { landMesh, pine, plantTrees, seeded } from "./terrain";

/** 글이 있는 자리: 왼쪽, 위, 오른쪽, 아래(px) */
export type TextBox = [number, number, number, number];

interface Program {
  program: WebGLProgram;
  uniforms: Record<string, WebGLUniformLocation | null>;
}

interface Target {
  texture: WebGLTexture;
  framebuffer: WebGLFramebuffer;
  depth: WebGLRenderbuffer | null;
  width: number;
  height: number;
}

/** 오로라가 밝아지는 곳. 자리 · 폭 · 세기 · 수명을 매번 무작위로 다시 뽑는다. */
interface Pulse {
  x: number;
  drift: number;
  width: number;
  strength: number;
  life: number;
  age: number;
}

/** [변수 이름, 숫자 개수] */
type Layout = [string, number][];

function pulse(): Pulse {
  return {
    x: (Math.random() - 0.5) * 1.9,
    drift: (Math.random() - 0.5) * 0.07,
    width: 0.16 + Math.random() * 0.34,
    strength: 0.5 + Math.random(),
    life: 6 + Math.random() * 9,
    age: 0,
  };
}

/** 언 호수 장면을 그린다. 3D를 쓸 수 없는 기기에서는 생성자가 오류를 던진다. */
export class LakeRenderer {
  private readonly gl: WebGL2RenderingContext;
  private readonly aurora: Program;
  private readonly sky: Program;
  private readonly land: Program;
  private readonly tree: Program;
  private readonly ice: Program;
  private readonly landVertices: WebGLVertexArrayObject;
  private readonly landCount: number;
  private readonly iceVertices: WebGLVertexArrayObject;
  private readonly forests: { vertices: WebGLVertexArrayObject; points: number; trees: number }[];
  private readonly empty: WebGLVertexArrayObject;
  private readonly skyMap: Target;
  private mirror: Target | null = null;
  /** 화면에서의 크기(px) */
  private width = 1;
  private height = 1;
  private readonly seed = Math.random() * 60;
  private flow = Math.random() * 200;
  private rate = 1;
  private nextRate = 1;
  private readonly pulses = Array.from({ length: 4 }, () => {
    const created = pulse();
    created.age = created.life * (0.2 + Math.random() * 0.36);
    return created;
  });

  constructor(private readonly canvas: HTMLCanvasElement) {
    // 그래픽 카드 없이 CPU로 흉내 내는 환경은 너무 느리므로 쓰지 않는다.
    const gl = canvas.getContext("webgl2", { antialias: true, alpha: false, failIfMajorPerformanceCaveat: true });
    if (!gl) throw new Error("WebGL2를 쓸 수 없음");
    this.gl = gl;
    this.aurora = this.build(AURORA);
    this.sky = this.build(SKY_DOME);
    this.land = this.build(LAND);
    this.tree = this.build(TREE);
    this.ice = this.build(ICE);

    const random = seeded(77);
    const land = landMesh(random);
    this.landCount = land.indices.length;
    this.landVertices = this.vertices(this.land, [{ data: land.vertices, layout: [["pos", 3], ["nor", 3]] }], land.indices);
    this.iceVertices = this.vertices(this.ice, [
      { data: [-90, 0, -3, 90, 0, -3, -90, 0, -62, 90, 0, -62], layout: [["pos", 3]] },
    ]);
    const { near, far } = plantTrees(random);
    this.forests = [this.forest(pine(9, 18, 5), near), this.forest(pine(5, 10, 9), far)];

    this.empty = gl.createVertexArray();
    this.skyMap = this.target(900, 230, false);
    gl.bindTexture(gl.TEXTURE_2D, this.skyMap.texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.generateMipmap(gl.TEXTURE_2D);
  }

  /** scale: 화면의 1px을 몇 칸으로 그릴지 */
  resize(width: number, height: number, scale: number): void {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.canvas.width = Math.max(1, Math.round(width * scale));
    this.canvas.height = Math.max(1, Math.round(height * scale));
    if (this.mirror) this.free(this.mirror);
    this.mirror = this.target(Math.ceil(this.canvas.width / 2), Math.ceil(this.canvas.height / 2), true);
  }

  /** seconds: 앞 장면에서 흐른 시간, swayX · swayY: 시점이 치우친 정도(-1~1) */
  draw(seconds: number, time: number, swayX: number, swayY: number, text: TextBox): void {
    const { gl, width, height, mirror } = this;
    if (!mirror) return;
    this.advance(seconds);

    const focus = Math.max(width * 0.6, 620);
    const below = Math.max(178, height * 0.225);
    const lens = [focus / (width / 2), focus / (height / 2)];
    const camera = [swayX * 0.62, 1.55 - swayY * 0.32];
    const shift = [(-swayX * 12) / (width / 2), (below / height) * 2 - 1 + (swayY * 6) / (height / 2)];
    const wide = width > 860;
    const moon = [(wide ? text[2] + 6 : width * 0.56) - swayX * 9, (wide ? 60 : 62) - swayY * 4, wide ? 25 : 19];

    const use = ({ program, uniforms }: Program, mir: number) => {
      gl.useProgram(program);
      // 셰이더가 쓰지 않는 변수는 위치가 없고, 그러면 아무 일도 하지 않는다.
      gl.uniform2fv(uniforms.cam ?? null, camera);
      gl.uniform2fv(uniforms.F ?? null, lens);
      gl.uniform2fv(uniforms.P ?? null, shift);
      gl.uniform1f(uniforms.mir ?? null, mir);
      gl.uniform1i(uniforms.au ?? null, 1);
      gl.uniform1f(uniforms.t ?? null, time);
      return uniforms;
    };
    const fill = () => {
      gl.bindVertexArray(this.empty);
      gl.disable(gl.DEPTH_TEST);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.enable(gl.DEPTH_TEST);
    };

    gl.activeTexture(gl.TEXTURE0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.skyMap.framebuffer);
    gl.viewport(0, 0, this.skyMap.width, this.skyMap.height);
    const aurora = use(this.aurora, 1);
    gl.uniform1f(aurora.t, this.flow);
    gl.uniform1f(aurora.seed, this.seed);
    gl.uniform4fv(aurora.pu, this.pulses.flatMap(({ x, width: w, strength, life, age }) => [x, w, strength * Math.sin((age / life) * Math.PI) ** 2, 0]));
    fill();
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.skyMap.texture);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.activeTexture(gl.TEXTURE0);

    const world = (mir: number) => {
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.bindTexture(gl.TEXTURE_2D, null);
      const sky = use(this.sky, mir);
      gl.uniform2f(sky.res, width, height);
      gl.uniform4fv(sky.txt, text);
      gl.uniform3fv(sky.moon, moon);
      fill();
      use(this.land, mir);
      gl.bindVertexArray(this.landVertices);
      gl.drawElements(gl.TRIANGLES, this.landCount, gl.UNSIGNED_INT, 0);
      use(this.tree, mir);
      for (const { vertices, points, trees } of this.forests) {
        gl.bindVertexArray(vertices);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, points, trees);
      }
    };
    // 호수에 비칠 모습을 먼저 반 크기로 그려 둔다.
    gl.bindFramebuffer(gl.FRAMEBUFFER, mirror.framebuffer);
    gl.viewport(0, 0, mirror.width, mirror.height);
    world(-1);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    world(1);
    gl.bindTexture(gl.TEXTURE_2D, mirror.texture);
    const ice = use(this.ice, 1);
    gl.uniform2f(ice.res, this.canvas.width, this.canvas.height);
    gl.bindVertexArray(this.iceVertices);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  /** 그래픽 메모리를 바로 돌려준다. 이 캔버스는 다시 쓸 수 없다. */
  destroy(): void {
    this.gl.getExtension("WEBGL_lose_context")?.loseContext();
  }

  /** 오로라가 흐르는 빠르기와 밝아지는 곳을 바꾼다. */
  private advance(seconds: number): void {
    if (Math.random() < seconds / 4) this.nextRate = 0.5 + Math.random() * 1.5;
    this.rate += (this.nextRate - this.rate) * Math.min(1, seconds * 0.6);
    this.flow += seconds * this.rate * 1.5;
    this.pulses.forEach((current, i) => {
      current.age += seconds;
      current.x += current.drift * seconds;
      if (current.age > current.life) this.pulses[i] = pulse();
    });
  }

  private build(source: { vertex: string; fragment: string }): Program {
    const { gl } = this;
    const program = gl.createProgram();
    for (const [type, code] of [[gl.VERTEX_SHADER, source.vertex], [gl.FRAGMENT_SHADER, source.fragment]] as const) {
      const shader = gl.createShader(type);
      if (!shader) throw new Error("셰이더를 만들 수 없음");
      gl.shaderSource(shader, HEAD + code);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? "셰이더 오류");
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? "셰이더 연결 오류");
    const uniforms: Program["uniforms"] = {};
    for (let i = 0; i < gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS); i++) {
      const name = gl.getActiveUniform(program, i)!.name;
      uniforms[name.replace("[0]", "")] = gl.getUniformLocation(program, name);
    }
    return { program, uniforms };
  }

  private vertices(
    { program }: Program,
    buffers: { data: number[]; layout: Layout; perTree?: boolean }[],
    indices?: number[],
  ): WebGLVertexArrayObject {
    const { gl } = this;
    const array = gl.createVertexArray();
    gl.bindVertexArray(array);
    for (const { data, layout, perTree } of buffers) {
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
      const stride = layout.reduce((sum, [, size]) => sum + size, 0) * 4;
      let offset = 0;
      for (const [name, size] of layout) {
        const location = gl.getAttribLocation(program, name);
        if (location >= 0) {
          gl.enableVertexAttribArray(location);
          gl.vertexAttribPointer(location, size, gl.FLOAT, false, stride, offset);
          if (perTree) gl.vertexAttribDivisor(location, 1);
        }
        offset += size * 4;
      }
    }
    if (indices) {
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(indices), gl.STATIC_DRAW);
    }
    gl.bindVertexArray(null);
    return array;
  }

  private forest(model: number[], places: number[]) {
    const vertices = this.vertices(this.tree, [
      { data: model, layout: [["pos", 4]] },
      { data: places, layout: [["ins", 4], ["ext", 2]], perTree: true },
    ]);
    return { vertices, points: model.length / 4, trees: places.length / 6 };
  }

  private target(width: number, height: number, withDepth: boolean): Target {
    const { gl } = this;
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const framebuffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    let depth: WebGLRenderbuffer | null = null;
    if (withDepth) {
      depth = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, width, height);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
    }
    return { texture, framebuffer, depth, width, height };
  }

  private free({ texture, framebuffer, depth }: Target): void {
    this.gl.deleteTexture(texture);
    this.gl.deleteFramebuffer(framebuffer);
    this.gl.deleteRenderbuffer(depth);
  }
}
