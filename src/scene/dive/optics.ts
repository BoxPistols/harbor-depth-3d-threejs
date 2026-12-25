// 潜る画面の光：水の中での光の減り方と、海面の波が作る光の模様を、どの物の描画でも同じ式で使う。
// - 下向きの光は、深さ1mごとに決まった割合で減る（赤が最も早く、青緑が残る）
// - 物から目へ届く光も、距離1mごとに減り、代わりに水が散らした光（水の色）が足される
// - 海面の波がレンズになって、光が集まる所と散る所ができる（海底の模様と、水中の光の筋）
// 光の届き方は海ごとに違う（開けた海か、洞窟か）ので、その式だけを差し替えられるようにしてある（Lighting）
import * as THREE from "three";
import { dive as COLOR } from "../../design/tokens";
import { threeColor } from "../../design/three";
import type { Tier } from "../engine/types";
import { CAUSTIC_MAX, CAUSTIC_SIZES, CAUSTIC_TILE } from "./caustics";

/** 水の屈折率 */
const WATER_IOR = 1.333;

/** 水の性質。1mあたりの減り方（下向きの光kd・視線c）と、水が散らして目に届く光の色 */
export interface WaterKind { kd: THREE.Vector3; c: THREE.Vector3; tint: THREE.Color }

interface DiveUniforms {
  [name: string]: THREE.IUniform;
  uTime: THREE.IUniform<number>;
  /** 画面に出すときの明るさ。目の慣れに合わせて変わる */
  uExposure: THREE.IUniform<number>;
  /** 海面の上で、太陽のある向き */
  uSunDir: THREE.IUniform<THREE.Vector3>;
  /** 水の中を、太陽の光が進む向き（海面で屈折して、下へ向かう） */
  uSunRefr: THREE.IUniform<THREE.Vector3>;
  uSunColor: THREE.IUniform<THREE.Color>;
  uSkyHorizon: THREE.IUniform<THREE.Color>;
  uSkyZenith: THREE.IUniform<THREE.Color>;
  /** 深さで光が減る割合（1mあたり） */
  uKd: THREE.IUniform<THREE.Vector3>;
  /** 視線に沿って光が減る割合（1mあたり） */
  uC: THREE.IUniform<THREE.Vector3>;
  /** 水が散らして目に届く光の色 */
  uWater: THREE.IUniform<THREE.Color>;
  /** 底で照り返した光の色と強さ。下を向いた面を照らす */
  uBounce: THREE.IUniform<THREE.Color>;
  /** 光の網模様（caustics.ts）と、その濃さ */
  uCausticMap: THREE.IUniform<THREE.Texture | null>;
  uCaustic: THREE.IUniform<number>;
  /** 海面の波立ち（1が外海） */
  uChop: THREE.IUniform<number>;
}

/** 海面で屈折した光の向き。入る向きi（下向き）と、屈折率の比から求める（スネルの法則） */
export function refractDown(sunDir: THREE.Vector3): THREE.Vector3 {
  const i = sunDir.clone().negate(), eta = 1 / WATER_IOR;
  const cosI = -i.y, k = 1 - eta * eta * (1 - cosI * cosI);
  return new THREE.Vector3(eta * i.x, eta * i.y + (eta * cosI - Math.sqrt(k)), eta * i.z).normalize();
}

/** 海の光を作る。sunは太陽のある向き、waterは水の性質 */
export function makeDiveUniforms(sun: THREE.Vector3, water: WaterKind): DiveUniforms {
  return {
    uTime: { value: 0 },
    uExposure: { value: 1 },
    uSunDir: { value: sun },
    uSunRefr: { value: refractDown(sun) },
    uSunColor: { value: threeColor(COLOR.sun) },
    uSkyHorizon: { value: threeColor(COLOR.skyHorizon) },
    uSkyZenith: { value: threeColor(COLOR.skyZenith) },
    uKd: { value: water.kd.clone() },
    uC: { value: water.c.clone() },
    uWater: { value: water.tint.clone() },
    uBounce: { value: new THREE.Color(0, 0, 0) },
    uCausticMap: { value: null },
    uCaustic: { value: 1 },
    uChop: { value: 1 },
  };
}

/** どのシェーダーにも入れる共通の式（頂点でも使える） */
const COMMON = /* glsl */ `
uniform float uTime, uExposure, uCaustic, uChop;
uniform vec3 uSunDir, uSunRefr, uSunColor, uSkyHorizon, uSkyZenith, uKd, uC, uWater, uBounce;
uniform sampler2D uCausticMap;
// 水が散らす光の強さ。砂の底に比べて、何もない水がどれだけ明るく見えるかを決める
#define SCATTER 0.8

float hash21(vec2 p) {
  p = fract(p * vec2(0.3183, 0.3679));
  p += dot(p, p.yx + 19.19);
  return fract((p.x + p.y) * p.x * 7.31);
}
// なめらかな乱数（格子の4点の値を補間する）
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x), mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm2(vec2 p) {
  return vnoise(p) * 0.55 + vnoise(p * 2.1 + 17.0) * 0.3 + vnoise(p * 4.3 + 41.0) * 0.15;
}

// 深さdepth（m）まで届く、下向きの光の割合
vec3 downwelling(float depth) { return exp(-uKd * max(depth, 0.0)); }
// 点pに届く日差しが、海面のどこから来たか
vec2 surfaceOf(vec3 p) { return p.xz - uSunRefr.xz / uSunRefr.y * p.y; }

// 海面の波が光を集めた所と散らした所の濃淡（平均が1）。海面の位置qで引く。筋は網模様よりずっと太いので、ぼかして引く。
// 点と点の間隔が広いときは、blurでさらにぼかして、間の濃淡を取りこぼさないようにする
float beamAt(vec2 q, float blur) {
  float a = textureLod(uCausticMap, q / ${(CAUSTIC_TILE * 1.7).toFixed(2)} + uTime * 0.002, 4.2 - CAUSTIC_FINER + blur).g, b = textureLod(uCausticMap, q.yx / ${(CAUSTIC_TILE * 4.3).toFixed(2)} - uTime * 0.0013, 3.4 - CAUSTIC_FINER + blur).g;
  return clamp(1.0 + (a * ${CAUSTIC_MAX.toFixed(1)} - 1.0) * 1.5 + (b * ${CAUSTIC_MAX.toFixed(1)} - 1.0) * 1.1, 0.0, 4.0);
}
float beamAt(vec2 q) { return beamAt(q, BEAM_BLUR); }

// 視線に沿って、水が散らす光を足し合わせる。深さdepth0の点から、向きvへ距離sまで。
// 下向きの光はexp(-Kd·深さ)に、目に届くまでにexp(-c·距離)に減る。この積の積分は式で解ける
vec3 inscatter(float depth0, vec3 v, float s) {
  vec3 k = max(uC - uKd * v.y, vec3(0.02));
  return uWater * SCATTER * uC * exp(-uKd * max(depth0, 0.0)) * (1.0 - exp(-k * s)) / k;
}
`;

/** 海の光の届き方。どの海にも同じ名前の関数を書き、材質はそれを呼ぶ */
export interface Lighting {
  /**
   * 頂点でも使う式。
   * - float sunOpen(vec3 p)：日が当たっているか（0〜1）
   * - vec3 ambientLight(vec3 p, vec3 n)：nを向いた面に届く、日差しのほかの光
   */
  point: string;
  /**
   * 画素ごとに使う式。
   * - float sunSoft(vec3 p, vec3 n)：面に日が当たる割合
   * - vec3 waterLight(vec3 v, float s)：目から向きvへ距離sまでの水が散らす光
   * - vec3 mirrorLight(vec3 p, vec3 r)：海面の点pで下へ返った向きrに見える明るさ
   * - vec3 aboveLight(vec3 p, vec3 r)：海面の点pから上へ出た向きrに見える明るさ
   */
  ray: string;
}

/** 開けた海。日差しと空の光が、さえぎられずに届く */
export const OPEN_SEA: Lighting = {
  point: /* glsl */ `
#ifndef SUN_MAP
float sunOpen(vec3 p) { return 1.0; }
#endif
vec3 ambientLight(vec3 p, vec3 n) {
  return (mix(uSkyHorizon, uSkyZenith, 0.5) * (0.5 + 0.5 * n.y) * 0.75 + uBounce * (0.5 - 0.5 * n.y)) * downwelling(-p.y);
}`,
  ray: /* glsl */ `
#ifndef SUN_MAP
float sunSoft(vec3 p, vec3 n) { return 1.0; }
#endif
// 水中の光の筋。視線を目から距離sまで何点かに分け、それぞれの点で水が散らす光に、太陽の光の濃淡を掛けて足す。
// 平均との比から1を引いてあるので、筋の明るい所と暗い所ができるだけで、全体の明るさは変えない
vec3 shafts(vec3 v, float s) {
#if RAY_STEPS > 0
  // 濁った水では遠くの筋は見えないので、見える所までに点を集める。近い所ほど細かく取る
  float reach = min(min(s, 24.0), 4.0 / uC.g);
  vec3 sum = vec3(0.0);
  for (int i = 0; i < RAY_STEPS; i++) {
    float u = (float(i) + RAY_JITTER) / float(RAY_STEPS), t = reach * u * sqrt(u);
    vec3 p = cameraPosition + v * t;
    sum += (beamAt(surfaceOf(p)) * sunOpen(p) - 1.0) * exp(-uKd * max(-p.y, 0.0) - uC * t) * sqrt(u);
  }
  // 太陽の方を見るほど強く見える（水の粒は光を前へ散らす）
  float toward = max(dot(v, -uSunRefr), 0.0);
  // 水平の近くでは、たくさんの筋が重なって均される。底の物との境目に段が出ないよう、なだらかに消す
  return uWater * SCATTER * uC * sum * (1.5 * reach / float(RAY_STEPS)) * (0.25 + 1.1 * toward * toward) * smoothstep(-0.08, 0.14, v.y);
#else
  return vec3(0.0);
#endif
}
vec3 waterLight(vec3 v, float s) { return inscatter(max(-cameraPosition.y, 0.0), v, s) + shafts(v, s); }
#ifdef FLOOR_DEPTH
// 浅い海では、海面に底が映る。白い砂の明るい所と、サンゴの暗い所が、波に揺れて見える
vec3 mirrorLight(vec3 p, vec3 r) {
  float s = FLOOR_DEPTH / max(-r.y, 0.03), reef = smoothstep(0.42, 0.62, fbm2((p.xz + r.xz * s) * 0.11));
  vec3 floorLight = mix(vec3(0.72, 0.68, 0.58), vec3(0.14, 0.15, 0.1), reef) * (uSunColor * 1.9 + mix(uSkyHorizon, uSkyZenith, 0.5) * 0.75) * downwelling(FLOOR_DEPTH);
  return inscatter(0.0, r, s) + floorLight * exp(-uC * s);
}
#else
vec3 mirrorLight(vec3 p, vec3 r) { return inscatter(0.0, r, 60.0); }
#endif
vec3 aboveLight(vec3 p, vec3 r) {
  vec3 sky = mix(uSkyHorizon, uSkyZenith, pow(max(r.y, 0.0), 0.6));
  float toSun = max(dot(r, uSunDir), 0.0);
  return sky * 1.15 + uSunColor * (pow(toSun, 900.0) * 30.0 + pow(toSun, 40.0) * 1.1);
}`,
};

/** 物の表面の光。画素ごとに使う */
const SURFACE = /* glsl */ `
// 底に落ちる光の網模様（平均が1）。深いほど、水が光を散らして模様がぼける。
// 同じ画像のくり返しに見えないよう、向きと大きさを変えた2枚を、場所ごとに混ぜ替える
vec3 causticAt(vec3 wp) {
  vec2 q = surfaceOf(wp);
  float blur = max(log2(1.0 + max(-wp.y, 0.0) * 0.55) - CAUSTIC_FINER, 0.0);
  float pick = smoothstep(0.38, 0.62, vnoise(q * 0.16));
  vec3 a = texture2D(uCausticMap, q / ${CAUSTIC_TILE.toFixed(1)}, blur).rgb, b = texture2D(uCausticMap, mat2(0.8, 0.6, -0.6, 0.8) * q / ${(CAUSTIC_TILE * 0.86).toFixed(2)} + 0.37, blur).rgb;
  return mix(vec3(1.0), mix(a, b, pick) * ${CAUSTIC_MAX.toFixed(1)}, uCaustic);
}

// 物の表面に届く光。太陽の光（海面の模様つき）と、まわりから来る散乱光。openは、くぼみなどで隠れていない割合
vec3 diveLight(vec3 wp, vec3 n, float open) {
  // 海面より上は、水に減らされない光がそのまま当たる
  if (wp.y > 0.0) return uSunColor * (0.9 + 1.4 * max(dot(n, uSunDir), 0.0));
  float ndl = max(dot(n, -uSunRefr), 0.0);
  vec3 sun = ndl > 0.0 ? uSunColor * 2.3 * ndl * causticAt(wp) * sunSoft(wp, n) * downwelling(-wp.y) : vec3(0.0);
  return sun * min(open * 1.6, 1.0) + ambientLight(wp, n) * open;
}

// 物の色を、目に届くまでの水で減らし、水の色を足す
vec3 diveWater(vec3 color, vec3 wp) {
  vec3 v = wp - cameraPosition;
  float s = length(v);
  v /= max(s, 1e-4);
  float camDepth = max(-cameraPosition.y, 0.0);
  // 海面より上の物は、視線のうち水の中を通る分だけ減らす
  if (wp.y > 0.0) s *= camDepth / (camDepth + wp.y);
  return max(color * exp(-uC * s) + waterLight(v, s), 0.0);
}

// 海面より上の物は、真上の丸い範囲（スネルの窓。真上から約48度）の中にしか見えない
bool hiddenAboveSurface(vec3 wp) {
  return wp.y > 0.0 && normalize(wp - cameraPosition).y < 0.66;
}
`;

/** 岩の色。明暗のむらに、藻が付く。緑の藻は光の届く浅い所、石灰藻と褐色の藻は深い所にも付く */
export const STONE = /* glsl */ `
uniform vec3 uRock, uAlgaeGreen, uAlgaeCoralline, uAlgaeBrown;
vec3 stoneAlbedo(vec3 wp) {
  vec2 p = wp.xz;
  float depth = -wp.y;
  float r1 = fbm2(p * 1.6 + wp.y * 0.7), r2 = fbm2(p * 6.5 - wp.y * 2.0);
  // 近くでは、岩の肌の細かいむらと、付いた生き物の小さな点が見える
  float close = 1.0 - smoothstep(2.0, 9.0, length(wp - cameraPosition));
  float pit = vnoise(p * 23.0 + wp.y * 9.0) * 0.6 + vnoise(p * 61.0 - wp.y * 17.0) * 0.4;
  vec3 c = uRock * (0.6 + 0.8 * r2) * (1.0 + (pit - 0.5) * 0.9 * close);
  c = mix(c, uAlgaeCoralline, smoothstep(0.52, 0.72, fbm2(p * 0.8 + 11.0)) * 0.75);
  c = mix(c, uAlgaeBrown, smoothstep(0.5, 0.7, fbm2(p * 1.1 + 31.0)) * 0.7);
  c = mix(c, uAlgaeGreen, smoothstep(0.45, 0.7, r1) * (1.0 - smoothstep(4.0, 12.0, depth)));
  return c * (1.0 + (pit - 0.5) * 0.5 * close);
}
`;

/** コンクリート（防波堤・消波ブロック・岸壁）の色。縦に流れる汚れ、浅いほど多い藻、海面のすぐ下のフジツボ */
export const CONCRETE = /* glsl */ `
uniform vec3 uConcrete, uGrowth, uBarnacle;
vec3 concreteAlbedo(vec3 wp, vec3 n, float seed) {
  float depth = -wp.y;
  // 面に沿った2つの軸で模様を引く（上向きの面は水平、壁は横と高さ）
  vec2 q = abs(n.y) > 0.6 ? wp.xz : (abs(n.x) > abs(n.z) ? wp.zy : wp.xy);
  vec3 c = uConcrete * (0.78 + 0.34 * fbm2(q * vec2(0.9, 0.3) + seed));
  float grown = smoothstep(0.3, 0.68, fbm2(q * 1.5 + 7.0 + seed) + (1.0 - smoothstep(0.0, 9.0, depth)) * 0.4);
  c = mix(c, uGrowth * (0.7 + 0.6 * vnoise(q * 9.0)), grown * 0.85);
  return mix(c, uBarnacle, (1.0 - smoothstep(0.1, 1.4, depth)) * smoothstep(0.42, 0.7, vnoise(q * 15.0)) * 0.6);
}
`;

/** 頂点シェーダー：世界の位置と法線を渡す。インスタンス（同じ形を何個も置く描き方）にも対応する */
const WORLD_VERTEX = /* glsl */ `
varying vec3 vWorld;
varying vec3 vNormal;
#ifdef USE_INSTANCING
attribute float aShade;
varying vec3 vOrigin;
varying float vShade;
#endif
void main() {
  mat4 m = modelMatrix;
#ifdef USE_INSTANCING
  m = m * instanceMatrix;
  vOrigin = m[3].xyz;
  vShade = aShade;
#endif
  vec4 w = m * vec4(position, 1.0);
  vWorld = w.xyz;
  // 岩は軸ごとに伸び縮みさせて置くので、各軸の伸びの2乗で割ってから回す（面の向きがゆがまない）
  mat3 nm = mat3(m);
  vNormal = normalize(nm * (normal / vec3(dot(nm[0], nm[0]), dot(nm[1], nm[1]), dot(nm[2], nm[2]))));
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

/** 色の出力の終わりに入れる（明るさの丸めと、画面の色空間への変換） */
export const OUTPUT = /* glsl */ `
gl_FragColor.rgb *= uExposure;
#include <tonemapping_fragment>
#include <colorspace_fragment>`;

/** 光の筋を、視線に沿って何点で取るか。物の表面は少なく、背景の水は多く取る */
const RAY_STEPS: Record<Tier, { surface: number; backdrop: number }> = {
  high: { surface: 6, backdrop: 20 },
  medium: { surface: 0, backdrop: 14 },
  low: { surface: 0, backdrop: 8 },
};

/** 海ひとつ分の光。その海のどの材質も、同じ物を使う */
export interface Optics {
  uniforms: DiveUniforms;
  lighting: Lighting;
  tier: Tier;
  /** この海のどの材質にも付ける切り替え */
  defines?: Record<string, number | string>;
  /** 光の筋を何点で取るか（既定はRAY_STEPS） */
  steps?: { surface: number; backdrop: number };
}

/** 海の光の式を組み込んだ材質を作る */
export function diveMaterial(
  o: Optics,
  p: { vertexShader?: string; fragmentShader: string; uniforms?: Record<string, THREE.IUniform>; backdrop?: boolean } & Partial<THREE.ShaderMaterialParameters>,
): THREE.ShaderMaterial {
  const { vertexShader, fragmentShader, uniforms, backdrop, ...rest } = p;
  const steps = o.steps ?? RAY_STEPS[o.tier], taken = backdrop ? steps.backdrop : steps.surface;
  return new THREE.ShaderMaterial({
    ...rest,
    defines: {
      ...(o.tier === "low" ? { DIVE_LOW: 1 } : {}),
      // 網模様の画像が小さい段では、その分だけぼかしを弱めて、どの段でも同じ太さの線に見せる
      CAUSTIC_FINER: Math.log2(CAUSTIC_SIZES.high.size / CAUSTIC_SIZES[o.tier].size).toFixed(2),
      RAY_STEPS: taken,
      BEAM_BLUR: Math.max(0, Math.log2(RAY_STEPS.high.backdrop / steps.backdrop)).toFixed(2),
      // 背景の水では、画素ごとに取る位置をずらして、段の縞をなくす（隣の画素と値が離れる並べ方）。
      // ずらした跡は細かい網目に見えるので、仕上げ（post）で、まわり9画素を平均して消す。
      // 物の表面では平均すると模様までぼけるので、ずらさない
      RAY_JITTER: backdrop ? "fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))))" : "0.5",
      ...o.defines, ...rest.defines,
    },
    uniforms: { ...o.uniforms, ...uniforms },
    vertexShader: `${COMMON}\n${o.lighting.point}\n${vertexShader ?? WORLD_VERTEX}`,
    fragmentShader: `${COMMON}\n${o.lighting.point}\n${o.lighting.ray}\n${SURFACE}\n${fragmentShader}`,
  });
}

/** 色のトークンをuniformにする */
export const colorUniform = (value: string): THREE.IUniform<THREE.Color> => ({ value: threeColor(value) });
