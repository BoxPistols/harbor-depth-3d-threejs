// 潜る画面の光：水の中での光の減り方と、海面の波が作る光の模様を、どの物の描画でも同じ式で使う。
// - 下向きの光は、深さ1mごとに決まった割合で減る（赤が最も早く、青緑が残る）
// - 物から目へ届く光も、距離1mごとに減り、代わりに水が散らした光（水の色）が足される
// - 海面の波がレンズになって、光が集まる所と散る所ができる（海底の模様と、水中の光の筋）
import * as THREE from "three";
import { dive as COLOR } from "../../design/tokens";
import { threeColor } from "../../design/three";

/** 水の屈折率 */
export const WATER_IOR = 1.333;

/** 水の性質（1mあたりの減り方）。外海は澄み、港の中は濁って緑に寄る */
export const WATER = {
  open: { kd: new THREE.Vector3(0.32, 0.075, 0.06), c: new THREE.Vector3(0.42, 0.115, 0.105), tint: threeColor(COLOR.waterOpen) },
  harbor: { kd: new THREE.Vector3(0.3, 0.17, 0.24), c: new THREE.Vector3(0.5, 0.3, 0.38), tint: threeColor(COLOR.waterHarbor) },
};

export interface DiveUniforms {
  uTime: THREE.IUniform<number>;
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
  /** 海底に落ちる光の模様の強さ（0で消す） */
  uCaustic: THREE.IUniform<number>;
  /** 水中の光の筋の強さ（0で消す） */
  uShaft: THREE.IUniform<number>;
}

/** 海面で屈折した光の向き。入る向きi（下向き）と、屈折率の比から求める（スネルの法則） */
export function refractDown(sunDir: THREE.Vector3): THREE.Vector3 {
  const i = sunDir.clone().negate(), eta = 1 / WATER_IOR;
  const cosI = -i.y, k = 1 - eta * eta * (1 - cosI * cosI);
  return new THREE.Vector3(eta * i.x, eta * i.y + (eta * cosI - Math.sqrt(k)), eta * i.z).normalize();
}

export function makeDiveUniforms(): DiveUniforms {
  // 業務の画面と同じ向きから日が差す
  const sun = new THREE.Vector3(-6, 7, 3).normalize();
  return {
    uTime: { value: 0 },
    uSunDir: { value: sun },
    uSunRefr: { value: refractDown(sun) },
    uSunColor: { value: threeColor(COLOR.sun) },
    uSkyHorizon: { value: threeColor(COLOR.skyHorizon) },
    uSkyZenith: { value: threeColor(COLOR.skyZenith) },
    uKd: { value: WATER.open.kd.clone() },
    uC: { value: WATER.open.c.clone() },
    uWater: { value: WATER.open.tint.clone() },
    uCaustic: { value: 1 },
    uShaft: { value: 1 },
  };
}

/** どのシェーダーにも入れる共通の式 */
export const OPTICS = /* glsl */ `
uniform float uTime, uCaustic, uShaft;
// 光の模様を作る波の数
#ifdef DIVE_LOW
#define CAUSTIC_WAVES 4
#else
#define CAUSTIC_WAVES 6
#endif
// 水が散らす光の強さ。砂の底に比べて、何もない水がどれだけ明るく見えるかを決める
#define SCATTER 0.8
uniform vec3 uSunDir, uSunRefr, uSunColor, uSkyHorizon, uSkyZenith, uKd, uC, uWater;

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

// 海底に落ちる光の模様。海面の波はレンズになり、波の曲がり方（高さの2階微分）で光が集まったり散ったりする。
// 海面を、向きと波長の違う波の重ね合わせとして、光の束の断面がどれだけ縮むか（行列式）を求める。
// 縮むほど明るく、0に近づく所が、明るい曲線（光の筋が折り重なる所）になる
float causticPattern(vec2 p, float t) {
  // 波の列がそろいすぎないよう、位置をゆっくり揺らす
  p += (vec2(vnoise(p * 0.21 + t * 0.05), vnoise(p * 0.21 + 7.3 - t * 0.04)) - 0.5) * 2.2;
  float hxx = 0.0, hzz = 0.0, hxz = 0.0;
  for (int i = 0; i < CAUSTIC_WAVES; i++) {
    float fi = float(i);
    // 向きは黄金角ずつ回し、波数は少しずつ上げる（波長およそ6m〜1m）
    float ang = fi * 2.399963 + 0.5, k = 1.05 * pow(1.36, fi);
    vec2 d = vec2(cos(ang), sin(ang));
    float curve = 0.54 * sin(dot(p, d) * k + t * (0.8 + 0.33 * fi) + fi * 1.7);
    hxx -= curve * d.x * d.x; hzz -= curve * d.y * d.y; hxz -= curve * d.x * d.y;
  }
  float det = (1.0 + hxx) * (1.0 + hzz) - hxz * hxz;
  return min(0.9 / (abs(det) + 0.13), 5.0);
}

// 深さdepth（m）まで届く、下向きの光の割合
vec3 downwelling(float depth) { return exp(-uKd * max(depth, 0.0)); }

// 物の表面に届く光。太陽の光（海面の模様つき）と、上から来る散乱光
vec3 diveLight(vec3 wp, vec3 n) {
  float depth = max(-wp.y, 0.0);
  vec3 down = downwelling(depth);
  // 太陽の光が進んできた道を海面まで戻り、そこの波の模様を引く。深いほど模様はぼける
  vec2 uv = wp.xz - uSunRefr.xz / uSunRefr.y * wp.y;
  float sharp = exp(-depth / 13.0) * uCaustic;
  float ca = mix(1.0, causticPattern(uv * 1.5, uTime), sharp);
  float ndl = max(dot(n, -uSunRefr), 0.0);
  vec3 sun = uSunColor * 2.3 * ndl * ca;
  vec3 amb = mix(uSkyHorizon, uSkyZenith, 0.5) * (0.5 + 0.5 * n.y) * 0.75;
  // 海面より上は、水に減らされない光がそのまま当たる
  return wp.y > 0.0 ? uSunColor * (0.9 + 1.4 * max(dot(n, uSunDir), 0.0)) : (sun + amb) * down;
}

// 視線に沿って、水が散らす光を足し合わせる。深さdepth0の点から、向きvへ距離sまで。
// 下向きの光はexp(-Kd·深さ)に、目に届くまでにexp(-c·距離)に減る。この積の積分は式で解ける
vec3 inscatter(float depth0, vec3 v, float s) {
  vec3 k = max(uC - uKd * v.y, vec3(0.02));
  return uWater * SCATTER * uC * exp(-uKd * max(depth0, 0.0)) * (1.0 - exp(-k * s)) / k;
}

// 海面の波が光を集めた所（1に近い）と散らした所（0に近い）。海面の位置qで引く。ゆっくり流れる
float beamAt(vec2 q) {
  float a = vnoise(q * 0.38 + vec2(uTime * 0.05, uTime * 0.03));
  float b = vnoise(q * 0.9 - vec2(uTime * 0.04, uTime * 0.07));
  return smoothstep(0.42, 0.8, a * 0.62 + b * 0.38);
}

// 水中の光の筋。視線を目から距離sまで何点かに分け、それぞれの点で水が散らす光に、太陽の光の濃淡を掛けて足す。
// 平均（0.3）との比から1を引いてあるので、筋の明るい所と暗い所ができるだけで、全体の明るさは変えない
vec3 shafts(vec3 v, float s) {
#ifdef DIVE_SHAFTS
  float reach = min(s, 24.0), stepLen = reach / float(DIVE_SHAFTS);
  // 背景の水では、画素ごとに取る位置をずらして、段の縞を目立たなくする（隣の画素と値が離れる並べ方）。
  // 物の表面でずらすと、細かい網目の模様が面に乗って見えるので、ずらさない
#ifdef DIVE_SHAFT_JITTER
  float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
#else
  float jitter = 0.5;
#endif
  vec3 sum = vec3(0.0);
  for (int i = 0; i < DIVE_SHAFTS; i++) {
    float t = (float(i) + jitter) * stepLen;
    vec3 p = cameraPosition + v * t;
    vec2 q = p.xz - uSunRefr.xz / uSunRefr.y * p.y;
    sum += (beamAt(q) / 0.3 - 1.0) * exp(-uKd * max(-p.y, 0.0) - uC * t);
  }
  // 太陽の方を見るほど強く見える（水の粒は光を前へ散らす）
  float toward = max(dot(v, -uSunRefr), 0.0);
  return uWater * SCATTER * uC * sum * stepLen * (0.25 + 1.1 * toward * toward) * uShaft;
#else
  return vec3(0.0);
#endif
}

// 物の色を、目に届くまでの水で減らし、水の色を足す
vec3 diveWater(vec3 color, vec3 wp) {
  vec3 v = wp - cameraPosition;
  float s = length(v);
  v /= max(s, 1e-4);
  float camDepth = max(-cameraPosition.y, 0.0);
  // 海面より上の物は、視線のうち水の中を通る分だけ減らす
  if (wp.y > 0.0) s *= camDepth / (camDepth + wp.y);
  return max(color * exp(-uC * s) + inscatter(camDepth, v, s) + shafts(v, s), 0.0);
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
export const WORLD_VERTEX = /* glsl */ `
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
#include <tonemapping_fragment>
#include <colorspace_fragment>`;

/** 光の筋を、視線に沿って何点で取るか。物の表面は少なく、背景の水は多く取る */
export const SHAFT_STEPS = { surface: 6, backdrop: 14, backdropLow: 6 };

/**
 * 共通のuniformを持つマテリアルを作る。
 * lowは描画の軽い設定（光の模様を1層にし、物の表面では光の筋を省く）。shaftsで光の筋の点の数を決める
 */
export function diveMaterial(
  u: DiveUniforms,
  o: { vertexShader?: string; fragmentShader: string; uniforms?: Record<string, THREE.IUniform>; low?: boolean; shafts?: number } & Partial<THREE.ShaderMaterialParameters>,
): THREE.ShaderMaterial {
  const { vertexShader, fragmentShader, uniforms, low, shafts = low ? 0 : SHAFT_STEPS.surface, ...rest } = o;
  return new THREE.ShaderMaterial({
    ...rest,
    defines: { ...(low ? { DIVE_LOW: 1 } : {}), ...(shafts > 0 ? { DIVE_SHAFTS: shafts } : {}), ...rest.defines },
    uniforms: { ...u, ...uniforms },
    vertexShader: vertexShader ?? WORLD_VERTEX,
    fragmentShader: `${OPTICS}\n${fragmentShader}`,
  });
}

/** 色のトークンをuniformにする */
export const colorUniform = (value: string): THREE.IUniform<THREE.Color> => ({ value: threeColor(value) });
