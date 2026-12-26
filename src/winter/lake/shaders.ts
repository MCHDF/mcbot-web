/** 언 호수 장면의 셰이더 (WebGL2). 디자인 시안 "오로라와 언 호수"의 값을 그대로 옮겼다. */

export const HEAD = "#version 300 es\nprecision highp float;\n";

/** 원점에서 -z를 보는 카메라. mir이 -1이면 호수에 비친 모습을 그린다. */
const VIEW = `uniform vec2 cam, F, P; uniform float mir;
vec4 view(vec3 p){ vec3 r = vec3(p.x - cam.x, p.y * mir - cam.y, p.z); float w = -r.z;
  return vec4(r.x * F.x + P.x * w, r.y * F.y + P.y * w, (300.5 * w - 300.) / 299.5, w); }
`;

const NOISE = `float h1(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float ns(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(h1(i), h1(i + vec2(1, 0)), f.x), mix(h1(i + vec2(0, 1)), h1(i + vec2(1, 1)), f.x), f.y); }
`;

/** 달빛 + 하늘빛 + 그 위 하늘에 있는 오로라의 색 + 멀리 갈수록 짙어지는 안개 */
const LIGHT = `uniform sampler2D au;
const vec3 SUN = normalize(vec3(-.52, .60, .46));
vec3 aur(vec3 w){ float u = w.x / -w.z / 2.4 + .5; // 넓게 뭉갠 오로라를 조명으로 쓴다
  vec3 a = textureLod(au, vec2(u, .21), 4.5).rgb * .8 + textureLod(au, vec2(u, .42), 6.).rgb * .3;
  return max(mix(vec3(dot(a, vec3(.3, .5, .2))), a, 1.75), 0.); }
vec3 haze(vec3 c, vec3 a, float d){ return mix(c, vec3(.105, .150, .215) + a * .34, 1. - exp(-pow(d * .0067, 1.8))); }
vec3 lit(vec3 c, vec3 n, vec3 w){
  vec3 a = aur(w); float up = max(n.y, 0.);
  vec3 l = vec3(.095, .118, .172) + vec3(.56, .59, .65) * max(dot(n, SUN), 0.) + vec3(.055, .07, .10) * up + a * (.22 + .80 * up);
  c *= l; c = mix(c, 1. - .45 * exp(-(c - .55) / .45), step(.55, c)); // 밝은 눈이 하얗게 날아가지 않게
  return haze(c, a, -w.z); }
`;

const SKY = `uniform sampler2D au; uniform float t;
vec3 sky(vec2 d){
  vec3 c = mix(vec3(.130, .190, .275), vec3(.075, .098, .160), smoothstep(0., .42, d.y));
  c = mix(c, vec3(.056, .069, .115), smoothstep(.35, 1., d.y));
  return c + textureLod(au, vec2(d.x / 2.4 + .5, d.y * .5), 0.).rgb; }
`;

/** 화면을 꽉 채우는 삼각형 하나 */
const FULL = `out vec2 q; void main(){ q = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(q * 2. - 1., 0., 1.); }`;

interface Source {
  vertex: string;
  fragment: string;
}

/**
 * 하늘에 겹겹이 드리운 빛의 커튼. 커튼마다 접히는 모양이 노이즈로 계속 바뀐다.
 * 방향(좌우, 위아래) 지도에 그려 하늘과 호수가 함께 쓴다.
 */
export const AURORA: Source = {
  vertex: FULL,
  fragment:
    NOISE +
    `in vec2 q; out vec4 o; uniform float t, seed; uniform vec2 cam; uniform vec4 pu[4];
float fold(float x, float k){ return (ns(vec2(x * .10 + k * 7.3, t * .055 + k)) - .5) * 15. + (ns(vec2(x * .34 - k * 3.1, t * .10)) - .5) * 5.5 + (ns(vec2(x * 1.1 + k, t * .21 + k)) - .5) * 1.3; }
void main(){
  vec2 d = vec2((q.x - .5) * 2.4, q.y * 2.); vec3 sum = vec3(0);
  for (int i = 0; i < 6; i++) {
    float k = float(i) + seed, z = 15. + float(i) * 4.2, s = z, x = 0.;
    for (int n = 0; n < 4; n++) { x = d.x * s + cam.x * .5; s = mix(s, max(7., z + fold(x, k)), .7); }
    float bend = abs(fold(x + .2, k) - fold(x - .2, k)) * 2.5;
    float low = 5.6 + float(i) * .5 + (ns(vec2(x * .13 + k * 5., t * .07)) - .5) * 4.;
    float r1 = ns(vec2(x * 1.7 + t * .16, k + t * .13)), r2 = ns(vec2(x * 5.5 - t * .25, k * 2. + t * .22)), r3 = ns(vec2(x * 15. + k, t * .35));
    float ray = .25 + 1.15 * r1 * (.45 + .75 * r2) + .22 * r2 * r3;
    float y = d.y * s + (cam.y - 1.55) * .5 - low - (r2 - .5) * .5, len = (2.6 + 5.5 * r1) * (.75 + .5 * ns(vec2(x * .3, t * .09 + k)));
    float body = smoothstep(-.55, .35, y) * exp(-max(y, 0.) / len), hem = exp(-pow((y - .25) / .55, 2.));
    float here = smoothstep(.34, .72, ns(vec2(x * .075 + k * 2.7, t * .045 + k))), puls = 0.;
    for (int n = 0; n < 4; n++) puls += pu[n].z * exp(-pow((d.x - pu[n].x) / pu[n].y, 2.));
    float up = clamp(y / (len * 1.5), 0., 1.);
    vec3 teal = vec3(.24, .92, .72), blue = vec3(.30, .50, .95), pink = vec3(1., .46, .72);
    vec3 c = i % 3 == 1 ? mix(mix(teal, pink, .55), pink, up) : mix(teal, mix(blue, pink, smoothstep(.35, 1., up)), smoothstep(.1, .8, up));
    sum += c * (body * ray + hem * .30 * ray) * (.45 + min(bend, 2.6) * .42) * (here * .8 + .06) * (.62 + puls) * exp(-float(i) * .10);
  }
  sum *= 1.25 * smoothstep(.02, .22, q.y) * smoothstep(1., .62, q.y);
  o = vec4(1. - exp(-sum), 1.); }`,
};

/** 하늘과 별, 초승달. txt는 글이 있는 자리로, 그 뒤에서는 오로라를 낮춘다. */
export const SKY_DOME: Source = {
  vertex: FULL,
  fragment:
    SKY +
    NOISE +
    `in vec2 q; out vec4 o; uniform vec2 F, P, res; uniform float mir; uniform vec4 txt; uniform vec3 moon;
void main(){ vec2 d = (q * 2. - 1. - P) / F; d.y = abs(d.y);
  vec3 base = mix(vec3(.130, .190, .275), vec3(.075, .098, .160), smoothstep(0., .42, d.y));
  base = mix(base, vec3(.056, .069, .115), smoothstep(.35, 1., d.y));
  vec3 c = sky(d); float dark = 0.;
  if (mir > 0.) { // 글 뒤에서는 오로라를 낮춰 읽기 쉽게
    vec2 px = vec2(q.x, 1. - q.y) * res; vec2 e = max(max(txt.xy - px, px - txt.zw), 0.);
    c = mix(base + (c - base) * .30, c, smoothstep(0., 130., length(e)));
    // 초승달: 오른쪽이 밝다. 어두운 면도 지구빛으로 희미하게 보인다.
    vec2 k = (px - moon.xy) / moon.z; float a = 1.3 / moon.z, l = length(k), disc = 1. - smoothstep(1. - a, 1. + a, l);
    float cut = smoothstep(.94 - a * 1.5, .94 + a * 1.5, length(k - vec2(-.36, -.15)));
    float spot = .90 + .10 * ns(k * 3.2 + 4.);
    dark = disc;
    c += vec3(.028, .034, .048) * disc;
    c = mix(c, vec3(1., .975, .90) * spot, disc * cut);
    vec2 g = k - vec2(.45, .17);
    c += vec3(.62, .70, .88) * (.34 * exp(-dot(g, g) * .32) + .17 * exp(-length(g) * .26)) * (1. - disc * .55); }
  vec2 s = d * 46., i = floor(s); float h = h1(i + 3.);
  if (h > .86) { vec2 f = fract(s) - .5 - (vec2(h1(i + 9.), h1(i + 21.)) - .5) * .7;
    c += vec3(.8, .87, 1.) * smoothstep(.055, .0, length(f)) * (.25 + .75 * h1(i + 5.)) * (.7 + .3 * sin(t * (1. + h * 2.) + h * 90.)) * smoothstep(.05, .3, d.y) * (1. - dark); }
  o = vec4(c, 1.); }`,
};

/** 눈밭과 숲이 덮인 산 */
export const LAND: Source = {
  vertex:
    VIEW +
    `in vec3 pos, nor; out vec3 w, m; void main(){ w = pos; m = nor; gl_Position = view(pos); }`,
  fragment:
    LIGHT +
    NOISE +
    `in vec3 w, m; out vec4 o; uniform float mir;
void main(){ if (mir < 0. && w.y < 0.) discard;
  float d = -w.z; vec3 n = normalize(m);
  float hill = smoothstep(1.4, 3.2, w.y), wood = ns(w.xz * 1.5) * .6 + ns(w.xz * 3.7 + w.y) * .4;
  // 산은 짙은 초록 숲. 정상 쪽으로 갈수록 눈이 덮이고, 가파른 곳은 늦게 덮인다.
  float line = w.y + (ns(w.xz * .16) - .5) * 5. + (ns(w.xz * .8) - .5) * 2.6 + (n.y - .72) * 7.;
  float snow = smoothstep(7.5, 18., line);
  snow = clamp(snow + (wood - .5) * .55 * snow * (1. - snow) * 4. * .7, 0., 1.);
  vec3 green = mix(vec3(.050, .125, .098), vec3(.115, .230, .170), wood);
  vec3 c = mix(vec3(.80, .87, .97), mix(green, vec3(.98, 1.02, 1.08), snow), hill);
  c *= mix(.93 + .09 * ns(w.xz * 3.), 1., smoothstep(10., 26., d));
  c = lit(c, n, w);
  if (d < 14. && h1(floor(w.xz * 34.)) > .985) c += .22; // 눈 결정
  o = vec4(c, 1.); }`,
};

export const TREE: Source = {
  vertex:
    VIEW +
    `in vec4 pos; in vec4 ins; in vec2 ext; out vec3 w, l; out float s, id;
void main(){ float a = ext.x, h = ins.w; vec3 p = pos.xyz; p.xz *= ext.y; p.xz = mat2(cos(a), sin(a), -sin(a), cos(a)) * p.xz;
  l = p; w = ins.xyz + p * h; s = pos.w; id = ext.x; gl_Position = view(w); }`,
  fragment:
    LIGHT +
    NOISE +
    `in vec3 w, l; in float s, id; out vec4 o; uniform float mir; uniform vec2 cam;
void main(){ if (mir < 0. && w.y < 0.) discard;
  vec3 n = normalize(cross(dFdx(w), dFdy(w))), v = vec3(cam.x, cam.y * mir, 0.) - w; if (dot(n, v) < 0.) n = -n;
  float d = -w.z, k = s < 0. ? 0. : smoothstep(.30, .62, s + (ns(l.xz * 60. + l.y * 47. + id * 7.) - .5) * .08);
  vec3 c = s < -1.5 ? vec3(.20, .16, .17) : s < 0. ? vec3(.055, .085, .12) : mix(vec3(.085, .15, .175), vec3(.86, .92, 1.), k);
  o = vec4(lit(c, n, w), 1.); }`,
};

/** 금이 간 얼음. 뒤집어 그려 둔 장면(ref)을 흐리게 비춘다. */
export const ICE: Source = {
  vertex:
    VIEW +
    `in vec3 pos; out vec3 w; void main(){ w = pos; gl_Position = view(pos); }`,
  fragment:
    LIGHT +
    NOISE +
    `in vec3 w; out vec4 o; uniform sampler2D ref; uniform vec2 res, cam; uniform float t;
float crack(vec2 p){ vec2 b = floor(p); float a = 9., c = 9.;
  for (int y = -1; y < 2; y++) for (int x = -1; x < 2; x++) { vec2 i = b + vec2(x, y); float e = distance(p, i + vec2(h1(i), h1(i + 31.)));
    if (e < a) { c = a; a = e; } else c = min(c, e); }
  return c - a; }
void main(){ float d = -w.z; vec2 uv = gl_FragCoord.xy / res;
  vec2 b = (vec2(ns(w.xz * vec2(1.3, 2.6)), ns(w.xz * vec2(1.7, 3.4) + 40.)) - .5) * vec2(.010, .028);
  vec3 r = vec3(0); for (int i = 0; i < 7; i++) { float k = float(i) - 3.; r += texture(ref, uv + b + vec2(k * .0009, k * .0042)).rgb; } r /= 7.;
  float fr = .30 + .62 * pow(1. - clamp(cam.y / length(vec3(w.x - cam.x, cam.y, d)), 0., 1.), 3.);
  vec3 a = aur(w), c = mix(vec3(.055, .15, .20), r * 1.12, fr) + a * .20;
  vec2 p = w.xz * .42 + ns(w.xz * .7) * .7; float near = smoothstep(26., 7., d);
  float ln = smoothstep(.035, .0, crack(p)) * (.3 + .7 * ns(w.xz * .5)) + .4 * smoothstep(.03, .0, crack(p * 2.7 + 9.)) * ns(w.xz * .9 + 3.);
  c += vec3(.55, .78, .86) * ln * .34 * near;
  float dr = smoothstep(.56, .80, ns(w.xz * vec2(.16, .5) + 2.) * .7 + ns(w.xz * vec2(.7, 1.7)) * .3);
  c = mix(c, lit(vec3(.72, .81, .92), vec3(0, 1, 0), w), dr * .55);
  o = vec4(haze(c, a, d), 1.); }`,
};
