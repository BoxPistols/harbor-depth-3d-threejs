// 風の波：風速から数万本の波の強さを決め、逆FFTでまとめて、高さ・傾き・泡の画像にする。
// 解き方は dev-album（MIT、同じ作者）の island/waves.ts から移した。1枚が表す海の大きさは、数百m上から見下ろす画面に合わせて変えてある。
// low の段では、本数を絞った式の波を1枚の画像に足し合わせておき、それを風下へ流して代える
import * as THREE from "three";
import { makePass, type Drawer, type Uniforms } from "./passes";

/** 風下の向き（x＝東、z＝南）。遠州灘の昼に多い、南寄りの海風 */
export const DOWNWIND: readonly [number, number] = [0.3827, -0.9239];

const PATCH = [397, 71, 13] as const;    // 大・中・小の3枚。1枚が表す海の一辺（m）。互いに割り切れない数にして、模様が重ならないようにする
const CUT = [0, 0.53, 2.9, 1e9];         // 受け持つ波の細かさの境目（波数）。同じ波を2枚で数えない
const FETCH = 30;                        // 風が吹き渡る距離（km）
const RIPPLE = 118;                      // low の波の画像が表す海の一辺（m）

// 同じ画像を、向きと大きさを変えて2回重ね、遠くまで見下ろしたときに繰り返しの模様が見えないようにする（ずれは19度と1.237倍）
const LAYER_GLSL = /* glsl */ `
  const vec3 PATCH = vec3(${PATCH.map((v) => v.toFixed(1)).join(", ")});
  const mat2 TURN = mat2(0.9455, 0.3256, -0.3256, 0.9455);
  vec2 second(vec2 p, float size) { return TURN * p / (size * 1.237) + 0.37; }
`;

// 風速 (m/s) と、風が吹き渡る距離 (m) から、角周波数 w の波の強さを返す（JONSWAP スペクトル）
function jonswap(w: number, wind: number, fetch: number) {
  const peakW = 22 * Math.cbrt(9.81 * 9.81 / (wind * fetch));                  // いちばん強い波の揺れの速さ
  const alpha = 0.076 * (wind * wind / (fetch * 9.81)) ** 0.22, s = w <= peakW ? 0.07 : 0.09;
  const sharp = Math.exp(-((w - peakW) ** 2) / (2 * s * s * peakW * peakW));
  return { power: alpha * 9.81 ** 2 / w ** 5 * Math.exp(-1.25 * (peakW / w) ** 4) * 3.3 ** sharp, peakW };
}

// 風の向きからのずれ角で、波を配る割合。大きな波ほど向きがそろい、細かい波ほど散らばる
function spread(angle: number, ratio: number) {
  const b = ratio < 0.95 ? 2.61 * Math.max(0.56, ratio) ** 1.3
    : ratio < 1.6 ? 2.28 * ratio ** -1.3 : 10 ** (-0.4 + 0.8393 * Math.exp(-0.567 * Math.log(ratio * ratio)));
  return b / (2 * Math.tanh(b * Math.PI)) / Math.cosh(b * angle) ** 2;
}

/** 毎回同じ並びになる乱数。開き直しても同じ海になる */
export function seededRandom(seed: number) {
  return () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
/** 弱い風の波は、短い距離で育ちきる */
const reachOf = (wind: number) => Math.min(FETCH, 2.32 * wind * wind) * 1000;

/** 時刻0の波（波ごとの大きさとずれ）を1枚の表に入れる。3枚分を横に並べる */
export function fillSpectrum(out: Float32Array, n: number, wind: number, downwind = DOWNWIND) {
  const dir = Math.atan2(downwind[1], downwind[0]), reach = reachOf(wind);
  for (let c = 0; c < 3; c++) {
    const random = seededRandom(7 + c * 101), dk = 2 * Math.PI / PATCH[c], h0 = new Float32Array(n * n * 2);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const r = Math.sqrt(-2 * Math.log(1 - random())), a = 2 * Math.PI * random();   // 平均0・ばらつき1の乱数の組
      const kx = (i < n / 2 ? i : i - n) * dk, kz = (j < n / 2 ? j : j - n) * dk, k = Math.hypot(kx, kz);
      if (k < CUT[c] || k >= CUT[c + 1] || k < 1e-4 || k > dk * n * 0.45) continue;
      const w = Math.sqrt(9.81 * k + 7.4e-5 * k ** 3);                 // 波の揺れの速さを決める式（7.4e-5 の項は、細かい波に効く表面張力）
      const dwdk = (9.81 + 2.22e-4 * k * k) / (2 * w), sea = jonswap(w, wind, reach);
      const s = sea.power * spread(wrap(Math.atan2(kz, kx) - dir), w / sea.peakW);
      const size = r * Math.sqrt(s * dwdk / k / 2) * dk / Math.SQRT2;   // 強さを、この1マス分の振幅に直す
      h0[(j * n + i) * 2] = size * Math.cos(a);
      h0[(j * n + i) * 2 + 1] = size * Math.sin(a);
    }
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {          // 逆向きの波も隣に入れておく（結果を実数にするため）
      const a = (j * n + i) * 2, b = (((n - j) % n) * n + ((n - i) % n)) * 2, q = (j * n * 3 + c * n + i) * 4;
      out[q] = h0[a];
      out[q + 1] = h0[a + 1];
      out[q + 2] = h0[b];
      out[q + 3] = -h0[b + 1];
    }
  }
}

const complex = (n: number) => /* glsl */ `
  #define TAU 6.28318531
  const int N = ${n};
  layout(location = 0) out vec4 o0; layout(location = 1) out vec4 o1;
  vec2 cmul(vec2 a, vec2 b) { return vec2(a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x); }
  vec2 mulI(vec2 a) { return vec2(-a.y, a.x); }
`;

// 時刻 t の波：波ごとに、決まった速さで位相を回す
const EVOLVE = /* glsl */ `
  uniform sampler2D tH0; uniform float uTime; uniform vec3 uPatch;
  void main() {
    ivec2 id = ivec2(gl_FragCoord.xy); int c = id.x / N; ivec2 n = ivec2(id.x - c * N, id.y);
    n -= N * ivec2(greaterThanEqual(n, ivec2(N / 2)));
    vec2 k = TAU * vec2(n) / uPatch[c]; float len = length(k);
    o0 = o1 = vec4(0.0);
    if (len < 1e-4) return;
    vec4 h0 = texelFetch(tH0, id, 0);
    float w = sqrt(9.81 * len + 7.4e-5 * len * len * len) * uTime;
    vec2 e = vec2(cos(w), -sin(w));
    vec2 h = cmul(h0.xy, e) + cmul(h0.zw, vec2(e.x, -e.y)), ih = mulI(h), d = k / len;
    // 実数になる結果を2つずつ、1つの複素数に詰める。8種類の量が、2枚の画像で一度に求まる
    o0 = vec4(ih * d.x + mulI(ih * d.y), h - mulI(h) * (k.x * d.y));                    // 横のずれ x・z、高さ・ずれの傾き xz
    o1 = vec4(ih * k.x + mulI(ih * k.y), -h * (k.x * d.x) - mulI(h) * (k.y * d.y));      // 高さの傾き x・z、ずれの傾き xx・zz
  }`;

// 逆FFTの1段：離れた2点を組み合わせて足す。横に log2(N) 回、縦に log2(N) 回くり返す
const BUTTERFLY = /* glsl */ `
  uniform sampler2D tA, tB; uniform int uHalf; uniform bool uVertical;
  void main() {
    ivec2 id = ivec2(gl_FragCoord.xy);
    int base = uVertical ? 0 : id.x / N * N, i = uVertical ? id.y : id.x - base;
    int j = i / (2 * uHalf) * uHalf + i % uHalf;
    ivec2 p = uVertical ? ivec2(id.x, j) : ivec2(base + j, id.y);
    ivec2 q = p + (uVertical ? ivec2(0, N / 2) : ivec2(N / 2, 0));
    float a = TAU * float(i % (2 * uHalf)) / float(2 * uHalf);
    vec2 w = vec2(cos(a), sin(a));
    vec4 b0 = texelFetch(tA, q, 0), b1 = texelFetch(tB, q, 0);
    o0 = texelFetch(tA, p, 0) + vec4(cmul(w, b0.xy), cmul(w, b0.zw));
    o1 = texelFetch(tB, p, 0) + vec4(cmul(w, b1.xy), cmul(w, b1.zw));
  }`;

// まとめ：3枚に分け、位置のずれ・傾き・泡にする
const ASSEMBLE = /* glsl */ `
  uniform sampler2D tA, tB, tPrev; uniform int uIndex; uniform float uChop, uDt, uKeep, uFoamAt;
  void main() {
    ivec2 id = ivec2(gl_FragCoord.xy), p = id + ivec2(uIndex * N, 0);
    vec4 a = texelFetch(tA, p, 0), b = texelFetch(tB, p, 0);
    vec2 s = 1.0 + uChop * b.zw;
    float area = s.x * s.y - uChop * uChop * a.w * a.w;                  // 面の縮み具合。負なら折りたたまれている
    float foam = texelFetch(tPrev, id, 0).a * uKeep;                     // 前のコマの泡を、少しずつ薄める
    foam = clamp(foam + max(0.0, uFoamAt - area) * 20.0 * uDt, 0.0, 1.0);
    vec2 slope = b.xy / max(s, 0.25);
    o0 = vec4(a.x * uChop, a.z, a.y * uChop, uIndex == 2 ? 0.0 : foam);
    o1 = vec4(slope, slope * slope);                                     // 傾きと、その2乗。縮小した画像から、ばらつきを求めるのに使う
  }`;

/** 波の高さと位置のずれを引く、頂点シェーダー用の GLSL（high・medium だけ） */
export const waveLiftGlsl = (n: number) => /* glsl */ `
  uniform highp sampler2D tDisp0, tDisp1;
  ${LAYER_GLSL}
  float lodFor(float size, float patchSize) { return max(0.0, log2(size * ${n}.0 / patchSize)); }
  // 位置のずれ（高さは y）。size は、これより細かい波をならす大きさ（m）
  vec3 chopOffset(vec2 p, float size, vec3 amount) {
    vec3 a = textureLod(tDisp0, p / PATCH.x, lodFor(size, PATCH.x)).xyz, b = textureLod(tDisp0, second(p, PATCH.x), lodFor(size, PATCH.x)).xyz;
    b.xz = b.xz * TURN;
    return (a + b) * 0.7071 * amount.x + textureLod(tDisp1, p / PATCH.y, lodFor(size, PATCH.y)).xyz * amount.y;
  }
`;

/**
 * 波の傾きと泡を引く、画素用の GLSL。
 * chopSlope は、傾きの平均（xy）と、画素より細かい波の傾きのばらつき（zw）。amount は大・中・小の波の強さ
 */
export const waveGlsl = (n: number) => n > 0 ? /* glsl */ `
  uniform highp sampler2D tDisp0, tDisp1, tSlope0, tSlope1, tSlope2;
  ${LAYER_GLSL}
  vec4 spreadOf(vec4 s) { return vec4(s.xy, max(s.zw - s.xy * s.xy, 0.0)); }
  // 細かい波ほど、わざと粗い点を拾って、きらめきを点に見せる
  vec4 chopSlope(vec2 p, vec3 amount) {
    vec4 a = spreadOf(texture(tSlope0, p / PATCH.x, -0.6)), b = spreadOf(texture(tSlope0, second(p, PATCH.x), -0.6));
    vec4 c = spreadOf(texture(tSlope1, p / PATCH.y, -1.5)), d = spreadOf(texture(tSlope1, second(p, PATCH.y), -1.5));
    vec4 e = spreadOf(texture(tSlope2, p / PATCH.z, -1.7)), f = spreadOf(texture(tSlope2, second(p, PATCH.z), -1.7));
    vec3 power = amount * amount * 0.5;
    return vec4(((a.xy + b.xy * TURN) * amount.x + (c.xy + d.xy * TURN) * amount.y + (e.xy + f.xy * TURN) * amount.z) * 0.7071,
      (a.zw + b.zw) * power.x + (c.zw + d.zw) * power.y + (e.zw + f.zw) * power.z);
  }
  // 砕けた波の泡（大きい波と、中くらいの波）
  vec2 chopFoam(vec2 p) { return vec2(max(texture(tDisp0, p / PATCH.x).a, texture(tDisp0, second(p, PATCH.x)).a), texture(tDisp1, p / PATCH.y).a); }
` : /* glsl */ `
  uniform highp sampler2D tSlope0; uniform vec4 uDrift;
  const mat2 TURN = mat2(0.921, 0.391, -0.391, 0.921);
  vec4 chopSlope(vec2 p, vec3 amount) {
    vec4 a = texture(tSlope0, p / ${RIPPLE.toFixed(1)} - uDrift.xy, -0.6), b = texture(tSlope0, TURN * p / ${(RIPPLE * 0.31).toFixed(1)} - uDrift.zw, -1.0);
    a.zw = max(a.zw - a.xy * a.xy, 0.0); b.zw = max(b.zw - b.xy * b.xy, 0.0);
    vec2 use = vec2(amount.x * 0.5 + amount.y * 0.5, amount.z);
    return vec4(a.xy * use.x + (b.xy * TURN) * use.y, a.zw * use.x * use.x + b.zw * use.y * use.y);
  }
`;

export interface Waves {
  uniforms: Uniforms;
  /** 波を進める。wind は風速（m/s）。風が変わったときだけ、波の強さの表を作り直す */
  update(wind: number, time: number, dt: number): void;
  /** 描画の環境が失われて戻ったあと、次の update で波の画像を作り直す */
  restore(): void;
  dispose(): void;
}

/** 風の波。n は画像の一辺で、0 なら式の波（low） */
export const createWaves = (gl: THREE.WebGLRenderer, drawer: Drawer, n: number, downwind = DOWNWIND): Waves => n > 0 ? createChop(gl, drawer, n, downwind) : createRipples(downwind);

function createChop(gl: THREE.WebGLRenderer, { draw }: Drawer, n: number, downwind: readonly [number, number]): Waves {
  const type = gl.extensions.has("EXT_color_buffer_float") ? THREE.FloatType : THREE.HalfFloatType;   // 32ビットの小数で描けるか
  const spectrum = new THREE.DataTexture(new Float32Array(n * 3 * n * 4), n * 3, n, THREE.RGBAFormat, THREE.FloatType);
  const workTarget = () => new THREE.WebGLRenderTarget(n * 3, n, {
    count: 2, type, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false,
  });
  const waveTarget = () => new THREE.WebGLRenderTarget(n, n, {
    count: 2, type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter,
    wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, generateMipmaps: true, anisotropy: Math.min(8, gl.capabilities.getMaxAnisotropy()),
  });
  let work = workTarget(), spare = workTarget();
  const waves = PATCH.map(() => [waveTarget(), waveTarget()]);         // 泡は前のコマを読むので、2組を交互に使う
  const all = [work, spare, ...waves.flat()];

  const evolve = makePass(complex(n) + EVOLVE, { tH0: { value: spectrum }, uTime: { value: 0 }, uPatch: { value: new THREE.Vector3(...PATCH) } });
  const butterfly = makePass(complex(n) + BUTTERFLY, { tA: { value: null }, tB: { value: null }, uHalf: { value: 1 }, uVertical: { value: false } });
  const assemble = makePass(complex(n) + ASSEMBLE, {
    tA: { value: null }, tB: { value: null }, tPrev: { value: null },
    uIndex: { value: 0 }, uChop: { value: 1 }, uDt: { value: 0 }, uKeep: { value: 1 }, uFoamAt: { value: 0.766 },   // 泡が海を覆う割合が、風速から求める観測の式に近づく値
  });
  const uniforms: Uniforms = {
    tDisp0: { value: null }, tDisp1: { value: null }, tDisp2: { value: null }, tSlope0: { value: null }, tSlope1: { value: null }, tSlope2: { value: null },
  };

  let current = -1, side = 0, at = NaN;
  /** keep は、前の泡を残す割合。0 なら、泡の無い海から始める */
  function step(time: number, dt: number, keep = Math.exp(-dt * 0.3)) {
    evolve.uniforms.uTime.value = time;
    draw(evolve, work);
    for (const vertical of [false, true]) for (let half = 1; half < n; half *= 2) {
      butterfly.uniforms.tA.value = work.textures[0];
      butterfly.uniforms.tB.value = work.textures[1];
      butterfly.uniforms.uHalf.value = half;
      butterfly.uniforms.uVertical.value = vertical;
      draw(butterfly, spare);
      [work, spare] = [spare, work];
    }
    const u = assemble.uniforms;
    u.tA.value = work.textures[0];
    u.tB.value = work.textures[1];
    u.uDt.value = dt;
    u.uKeep.value = keep;
    waves.forEach((pair, c) => {
      u.uIndex.value = c;
      u.tPrev.value = pair[side].textures[0];
      draw(assemble, pair[1 - side]);
      uniforms[`tDisp${c}`].value = pair[1 - side].textures[0];
      uniforms[`tSlope${c}`].value = pair[1 - side].textures[1];
    });
    side = 1 - side;
  }

  return {
    uniforms,
    update(wind, time, dt) {
      const first = current < 0;
      if (wind === current && time === at) return;                      // 止まっている間は、同じ計算をくり返さない
      if (wind !== current) {
        fillSpectrum(spectrum.image.data as Float32Array, n, Math.max(wind, 0.5), downwind);
        spectrum.needsUpdate = true;
        // 最初と、止めている間に風が変わったときは、少し前の時刻から計算して、泡をためておく
        if (first || dt === 0) for (let i = 6; i > 0; i--) step(time - i * 0.5, 0.5, i === 6 ? 0 : undefined);
        current = wind;
      }
      step(time, dt);
      at = time;
    },
    restore() { current = -1; at = NaN; },
    dispose() {
      [...all, spectrum, evolve, butterfly, assemble].forEach((item) => item.dispose());
    },
  };
}

/** 式の波を足し合わせた、傾きの画像（傾き x・z と、その2乗）。端がつながるように、波の数を整数にする */
export function rippleSlopes(n: number, wind: number, downwind = DOWNWIND, count = 72) {
  const random = seededRandom(11), dir = Math.atan2(downwind[1], downwind[0]), out = new Float32Array(n * n * 4);
  const variance = 0.0015 + 0.0031 * Math.min(wind, 14);                 // 風速から決まる、傾きのばらつき（Cox と Munk の観測の式）のうち、この画像が受け持つ分
  let long = 0, sum = 0;
  for (let w = 0; w < count; w++) {
    const f = (w + random()) / count, k = 3.5 * (n / 2 / 3.5 * 0.8) ** f, a = dir + (random() + random() + random() - 1.5) * (0.6 + 0.9 * f);
    const i = Math.round(k * Math.cos(a)), j = Math.round(k * Math.sin(a)), len = Math.hypot(i, j);
    if (!len) continue;
    const tall = Math.sqrt(2 * variance / count) * (0.55 + 0.9 * random()) * (1.35 - 0.7 * f), shift = random() * 2 * Math.PI, du = 2 * Math.PI * i / n;
    const cs = Math.cos(du), sn = Math.sin(du), sx = tall * i / len, sz = tall * j / len;
    long += tall * tall * Math.sqrt(9.81 * RIPPLE / (2 * Math.PI * len));   // 進む速さの、傾きの強さによる平均
    sum += tall * tall;
    for (let y = 0; y < n; y++) {
      const start = 2 * Math.PI * j * y / n + shift;
      let c = Math.cos(start), s = Math.sin(start);
      for (let x = 0; x < n; x++) {
        const at = (y * n + x) * 4;
        out[at] += sx * c;
        out[at + 1] += sz * c;
        [c, s] = [c * cs - s * sn, s * cs + c * sn];
      }
    }
  }
  for (let i = 0; i < out.length; i += 4) {
    out[i + 2] = out[i] ** 2;
    out[i + 3] = out[i + 1] ** 2;
  }
  return { data: out, speed: long / Math.max(sum, 1e-9) };
}

/** 半分ずつに縮めた画像の列。小数の画像を GPU で縮められない端末でも、遠くの波をならせるように、ここで作る */
export function shrink(data: Float32Array, n: number) {
  const levels = [{ data, n }];
  for (let last = levels[0]; last.n > 1; levels.push(last)) {
    const half = last.n / 2, next = new Float32Array(half * half * 4);
    for (let y = 0; y < half; y++) for (let x = 0; x < half; x++) for (let k = 0; k < 4; k++) {
      const a = (y * 2 * last.n + x * 2) * 4 + k, b = a + last.n * 4;
      next[(y * half + x) * 4 + k] = (last.data[a] + last.data[a + 4] + last.data[b] + last.data[b + 4]) / 4;
    }
    last = { data: next, n: half };
  }
  return levels;
}

function createRipples(downwind: readonly [number, number]): Waves {
  const n = 256, uniforms: Uniforms = { tSlope0: { value: null }, uDrift: { value: new THREE.Vector4() } };
  let current = -1, speed = 0, texture: THREE.DataTexture | null = null;
  return {
    uniforms,
    update(wind, time) {
      if (wind !== current) {
        const made = rippleSlopes(n, wind, downwind), half = (v: Float32Array) => Uint16Array.from(v, THREE.DataUtils.toHalfFloat);
        texture?.dispose();
        texture = new THREE.DataTexture(null, n, n, THREE.RGBAFormat, THREE.HalfFloatType, THREE.UVMapping, THREE.RepeatWrapping, THREE.RepeatWrapping, THREE.LinearFilter, THREE.LinearMipmapLinearFilter, 4);
        texture.mipmaps = shrink(made.data, n).map((level) => ({ data: half(level.data), width: level.n, height: level.n }));
        texture.needsUpdate = true;
        uniforms.tSlope0.value = texture;
        speed = made.speed;
        current = wind;
      }
      // 1周分を超えた長さは、模様が同じなので捨てる（長い時間がたっても、小数の細かさを保つため）
      const go = (size: number, turn: number, axis: 0 | 1) => {
        const [x, z] = downwind, c = Math.cos(turn), s = Math.sin(turn);
        return (time * speed * Math.sqrt(size / RIPPLE) * (axis ? x * s + z * c : x * c - z * s) / size) % 1;
      };
      uniforms.uDrift.value.set(go(RIPPLE, 0, 0), go(RIPPLE, 0, 1), go(RIPPLE * 0.31, 0.75, 0), go(RIPPLE * 0.31, 0.75, 1));
    },
    restore() {},                                                      // 画像は手元の値から、描画の側が送り直す
    dispose() { texture?.dispose(); },
  };
}
