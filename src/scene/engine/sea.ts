// 海面：水平線まで続く1枚の網を波の高さへ動かし、画素ごとに、水の色・空の映り込み・太陽の反射・泡・水の透けを重ねる。
// 光の計算の骨組みは dev-album（MIT、同じ作者）の island/Ocean.tsx から移し、港の形・屈折するうねり・濁り・海底の透けを足した
import * as THREE from "three";
import { skyGlsl, HASH_GLSL, type Sky } from "./sky";
import { makePass, type Drawer, type Uniforms } from "./passes";
import type { Detail } from "./quality";
import { bakeSeaMaps, SWELLS, WARP_GLSL, waveSpeed, type WaterAt } from "./swell";
import type { SeaLook, SeaPlace, SeaSite, Weather } from "./types";
import { DOWNWIND, waveGlsl, waveLiftGlsl, type Waves } from "./waves";

/** 福田の沖（遠州灘）。砂を含んで濁った緑の海 */
const ENSHU: SeaPlace = {
  downwind: DOWNWIND, swells: SWELLS, murk: 2.1,
  offshore: [0.020, 0.066, 0.071], deep: [0.010, 0.038, 0.054], coast: [0.060, 0.088, 0.059], sand: [0.160, 0.182, 0.126],
  harbor: { water: [0.038, 0.062, 0.041], shoal: [0.076, 0.088, 0.057], ripple: 1.1 },
};

// 泡の模様。r：泡の残りやすさ（大きなむらと、ちぎれた網の目）、g：細かい気泡、b：大きなむら。端がつながる
const FOAM = /* glsl */ `
  in vec2 vUv; out vec4 o;
  float soft(vec2 p, int n, int seed) {
    p *= float(n); ivec2 i = ivec2(floor(p)); vec2 f = fract(p), u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0); float c[4];
    for (int k = 0; k < 4; k++) {
      ivec2 b = ivec2(k & 1, k >> 1);
      c[k] = dot(hash3(ivec3((i + b + n) % n, seed)).xy * 2.0 - 1.0, f - vec2(b));
    }
    return mix(mix(c[0], c[1], u.x), mix(c[2], c[3], u.x), u.y);
  }
  float layers(vec2 p, int n, int seed) {
    float v = 0.0, a = 0.9;
    for (int k = 0; k < 5; k++) { v += a * soft(p, n, seed + k); n *= 2; a *= 0.5; }
    return v;
  }
  // 細胞のような模様。いちばん近い点までの距離と、2番目との差（差が 0 の所が、泡と泡の境目）
  vec2 cell(vec2 p, int n) {
    p *= float(n); ivec2 i = ivec2(floor(p)); vec2 f = fract(p); float a = 9.0, b = 9.0;
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      ivec2 c = ivec2(x, y); float d = length(vec2(c) + hash3(ivec3((i + c + n) % n, n)).xy - f);
      if (d < a) { b = a; a = d; } else if (d < b) b = d;
    }
    return vec2(a, b - a);
  }
  void main() {
    vec2 warp = vec2(layers(vUv, 6, 1), layers(vUv, 6, 11));             // 渦でかき混ぜるように位置をずらし、規則正しさを消す
    float web = 0.0, patches = clamp(layers(vUv, 5, 21) + 0.5, 0.0, 1.0);
    for (int k = 0; k < 3; k++) {
      float edge = cell(vUv + warp * 0.05 / float(k + 1), 7 << k).y;
      web = max(web, (1.0 - smoothstep(0.0, 0.42, edge)) * (1.0 - 0.18 * float(k)));
    }
    float bubbles = clamp(1.0 - 0.6 * cell(vUv, 90).x - 0.5 * cell(vUv, 170).x, 0.0, 1.0);
    o = vec4(clamp(web * 0.75 + patches * 0.35 - 0.05, 0.0, 1.0), bubbles, patches, 1.0);
  }`;

/** 輪と1周の分割で作る網。x が中心からの順（0〜1）、y が回る向きの順（0〜1）。場所はカメラに合わせて頂点シェーダーが決める */
function fanGrid(rings: number, sectors: number) {
  const position = new Float32Array((rings + 1) * (sectors + 1) * 3), index = new Uint32Array(rings * sectors * 6);
  let v = 0, t = 0;
  for (let r = 0; r <= rings; r++) for (let s = 0; s <= sectors; s++) { position[v++] = r / rings; position[v++] = s / sectors; v++; }
  for (let r = 0; r < rings; r++) for (let s = 0; s < sectors; s++) {      // 手前から順に描く
    const a = r * (sectors + 1) + s, b = a + sectors + 1;
    index.set((r + s) % 2 ? [a, a + 1, b, a + 1, b + 1, b] : [a, a + 1, b + 1, a, b + 1, b], t);
    t += 6;
  }
  const grid = new THREE.BufferGeometry();
  grid.setAttribute("position", new THREE.BufferAttribute(position, 3));
  grid.setIndex(new THREE.BufferAttribute(index, 1));
  return grid;
}

const vec2 = ([x, y]: readonly [number, number], k = 1) => `vec2(${(x * k).toFixed(7)}, ${(y * k).toFixed(7)})`;
const vec3 = (c: readonly [number, number, number]) => `vec3(${c.map((v) => v.toFixed(3)).join(", ")})`;
/** 沖の平らなうねりの、1m あたりの進み（周期を1とした数） */
const plain = ({ dir, period }: SeaPlace["swells"][number]) => vec2(dir, 1 / (waveSpeed(400, period) * period));

// 場所の様子（港の形の場）と、屈折しながら岸へ寄るうねり。頂点と画素の両方で使う
const PLACE_GLSL = (both: boolean, place: SeaPlace) => /* glsl */ `
  uniform highp sampler2D tField, tFar, tSwell0, tSwell1, tFoam;
  uniform highp sampler2D tDepth; uniform vec4 uDepthRect; uniform float uRise, uMoving, uHalf;
  uniform float uSite, uTall; uniform vec2 uTurn, uCount;
  ${WARP_GLSL}
  // 岸までの距離（m）・外海への開き・測った範囲・砕波
  struct Place { float shore, open, seen, surf; };
  // 海底の高さ（m）
  float bedOf(vec2 uv) { vec2 b = textureLod(tDepth, uv, 0.0).rg; return b.r + b.g * uRise; }
  float bedAt(vec2 p) { return bedOf((p - uDepthRect.xy) / uDepthRect.zw); }
  // 粗い場（±8192m）の縁へ近づく割合
  float beyondAt(vec2 p) { return smoothstep(7000.0, 8160.0, max(abs(p.x), abs(p.y))); }
  Place placeAt(vec2 p) {
    if (uSite < 0.5) return Place(4000.0, 1.0, 0.0, 0.0);
    vec4 f = textureLod(tField, p / (2.0 * uHalf) + 0.5, 0.0); vec2 g = textureLod(tFar, p / 16384.0 + 0.5, 0.0).rg;
    float near = (f.r * 255.0 - 128.0) * 0.5, far = (g.r * 255.0 - 128.0) * 8.0, core = 1.0 - smoothstep(uHalf - 44.0, uHalf - 2.0, max(abs(p.x), abs(p.y)));
    if (uMoving > 0.5) {
      // 地面が動く所：深さを底の傾きで割ると、水ぎわまでのおよその距離になる。波は 2.5m より浅い所で砕ける
      float h = bedAt(p); vec2 e = vec2(5.0, 0.0), rise = vec2(bedAt(p + e) - bedAt(p - e), bedAt(p + e.yx) - bedAt(p - e.yx)) / 10.0;
      near = clamp(-h / max(length(rise), 0.02), -20.0, 63.0);
      f.a = f.g * smoothstep(-2.5, -0.5, h);
      // 粗い場の外は、どこも外海として描く。陸は、地面の起伏が海面より手前に出て隠す
      float beyond = beyondAt(p); far = mix(far, 4000.0, beyond); g.g = mix(g.g, 1.0, beyond);
    }
    near = mix(near, max(near, far), smoothstep(52.0, 63.0, near));        // 細かい場は 64m で頭打ちなので、その先は粗い場で補う
    float shore = mix(far, near, core), coast = smoothstep(150.0, 30.0, far) * g.g;
    return Place(shore, mix(g.g, f.g, core), f.b * core, mix(coast, f.a, core));
  }
  float wallAt(vec2 p) { return (textureLod(tField, p / (2.0 * uHalf) + 0.5, 0.0).r * 255.0 - 128.0) * 0.5; }
  // うねりの1組。lift：高さ（m）、slope：傾き、behind：山から後ろへ何周期分か（0〜1）、mark：山ごとに違う、砕け方を決める模様の位置
  struct Train { float lift; vec2 slope; float behind; vec2 mark; };
  Train train(vec2 p, vec2 dir, vec4 map, float turn, float count, float tall, float shallow, float size, float wobble) {
    float at = dot(p, dir) + map.x - turn + wobble, along = dot(p, vec2(-dir.y, dir.x)) / length(dir), id = ceil(at) - count;
    float rough = textureLod(tFoam, vec2(along / 430.0, (at - count) * 0.043), 1.0).b;
    float a = at * 6.28318531, k = length(map.yz), fade = 1.0 - smoothstep(0.9, 2.4, k * size);
    float m = 0.7 * shallow, high = tall * (0.35 + 1.3 * rough) * fade;
    return Train(high * (cos(a) + 0.5 * m * cos(2.0 * a - 0.9)), high * map.yz * -(sin(a) + m * sin(2.0 * a - 0.9)), 1.0 - fract(at), vec2(along / 230.0 + id * 0.31, id * 0.617));
  }
  const vec2 PLAIN0 = ${plain(place.swells[0])}, PLAIN1 = ${plain(place.swells[1])};
  vec4 swellMap0(vec2 p) { return uSite > 0.5 ? textureLod(tSwell0, warpUv(p), 0.0) : vec4(0.0, PLAIN0 * 6.28318531, 0.0); }
  ${both ? "vec4 swellMap1(vec2 p) { return uSite > 0.5 ? textureLod(tSwell1, warpUv(p), 0.0) : vec4(0.0, PLAIN1 * 6.28318531, 0.0); }" : ""}
  // 山の並びが定規で引いた線に見えないように、場所ごとに少し早めたり遅らせたりする量（周期を1とした数）
  float wobbleAt(vec2 p) { return (textureLod(tFoam, p / 310.0 + 0.17, 1.0).b - 0.5) * 0.7 + (textureLod(tFoam, p.yx / 97.0, 1.0).b - 0.5) * 0.22; }
  // 浅い所ほど、波の間隔が詰まり、高くなり、山がとがる（0〜1）
  float shallowOf(vec4 map) { return clamp(length(map.yz) / (length(PLAIN0) * 6.28318531) - 1.0, 0.0, 1.0); }
`;

const vertexShader = (rich: boolean, detail: Detail, place: SeaPlace) => /* glsl */ `
  precision highp sampler2D;
  uniform vec4 uGrid; uniform vec2 uFan; uniform vec3 uChop;
  out vec3 vW; out vec2 vP; out float vLift;                               // 動いた後の位置、動く前の位置、高さ
  ${rich ? waveLiftGlsl(detail.waves) + PLACE_GLSL(true, place) : ""}
  void main() {
    float s = mix(uGrid.y, uGrid.z, position.x), r = uGrid.x * sinh(s), a = uFan.x + uFan.y * position.y;
    vP = cameraPosition.xz + r * vec2(cos(a), sin(a));
    vW = vec3(vP.x, 0.0, vP.y); vLift = 0.0;
    ${rich ? /* glsl */ `
    // 頂点の間隔より細かい波は、ならしてから動かす
    float size = max(uGrid.x * cosh(s) * (uGrid.z - uGrid.y) / ${detail.rings}.0, r * uFan.y / ${detail.sectors}.0);
    Place at = placeAt(vP); float calm = clamp(at.open, 0.0, 1.0), edge = smoothstep(0.0, 10.0, at.shore);
    vec4 m0 = swellMap0(vP), m1 = swellMap1(vP); float shallow = shallowOf(m0), tall = uTall * calm * edge * (1.0 + 0.2 * shallow), wobble = wobbleAt(vP);
    vec3 w = size < 40.0 ? chopOffset(vP, size, uChop * vec3(calm * sqrt(calm), mix(0.24, 1.0, calm), 0.0)) * edge : vec3(0.0);
    w.y += train(vP, PLAIN0, m0, uTurn.x, uCount.x, tall, shallow, size, wobble).lift + train(vP, PLAIN1, m1, uTurn.y, uCount.y, tall * 0.7, shallow, size, wobble).lift;
    if (uMoving > 0.5) w.y = max(w.y, 0.5 * min(bedAt(vP), 0.0));          // 浅い岩場では、波の谷が海の底より下がらないようにする
    vLift = w.y; vW += w;` : ""}
    gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
    gl_Position.z = min(gl_Position.z, gl_Position.w * 0.999999);           // 水平線の近くが、カメラの見える限りより遠くても、切り取られないようにする
  }`;

const fragmentShader = (rich: boolean, detail: Detail, skyWidth: number, place: SeaPlace) => /* glsl */ `
  precision highp sampler2D; precision highp sampler2DShadow;
  #define TAU 6.28318531
  ${skyGlsl(rich)}${waveGlsl(detail.waves)}${PLACE_GLSL(rich, place)}
  uniform sampler2D tWater; uniform float uClear, uClean, uExag, uTime, uFoam; uniform vec3 uChop;
  ${detail.shadow ? "uniform sampler2DShadow tShade; uniform mat4 uShadeMatrix; uniform float uShadeTexel, uShadeDark;" : ""}
  const float MURK = ${place.murk.toFixed(2)};                                 // 濁り。深さ1mで光が減る割合
  in vec3 vW; in vec2 vP; in float vLift; out vec4 o;

  float schlick(float c) { return 0.02 + 0.98 * pow(1.0 - clamp(c, 0.0, 1.0), 5.0); }   // フレネル：水は、浅い角度ほど鏡になる
  float pdf(float x) { return 0.39894228 * exp(-0.5 * x * x); }
  float cdf(float x) {
    float t = 1.0 / (1.0 + 0.33267 * abs(x)), r = 1.0 - pdf(x) * t * (0.4361836 + t * (-0.1201676 + t * 0.9372980));
    return x < 0.0 ? 1.0 - r : r;
  }
  float lobe(vec2 z, vec2 var) { return exp(-0.5 * dot(z * z / var, vec2(1.0))) / (TAU * sqrt(var.x * var.y)); }
  float hidden(float a) { return max(pdf(a) / a - (1.0 - cdf(a)), 0.0); }   // 波どうしが隠し合う量

  // 陸や防波堤の影。Three.js の関数は画素ごとの乱数でぼかすので、きらめく水面では粒が目立つ。決まった点でならす
  float shadeAt(vec3 p) {
    ${detail.shadow ? /* glsl */ `
    vec4 q = uShadeMatrix * vec4(p, 1.0); vec3 c = q.xyz / q.w; float lit = 0.0;
    if (any(lessThan(c, vec3(0.0))) || any(greaterThan(c, vec3(1.0)))) return 1.0;
    for (int i = 0; i < 9; i++) lit += texture(tShade, vec3(c.xy + (vec2(i % 3, i / 3) - 1.0) * uShadeTexel * 1.3, c.z - 0.0002));
    return mix(1.0, lit / 9.0, uShadeDark);` : "return 1.0;"}
  }

  // 視線の先で、描いてある（縦に強調された）海底に当たるまでの、本当の水の深さ（m）
  float waterDepth(vec2 p, vec3 v, float most) {
    vec2 run = -v.xz / max(v.y, 0.08) * uExag / uDepthRect.zw, uv = (p - uDepthRect.xy) / uDepthRect.zw;
    float before = 0.0, d = 0.0, over = -bedOf(uv);      // over は、そこの深さが d をどれだけ上回るか
    if (over <= 0.0) return 0.0;
    for (int i = 1; i <= ${rich ? 12 : 5}; i++) {
      d = most * float(i) / ${rich ? "12.0" : "5.0"};
      float next = -bedOf(uv + run * d) - d;
      if (next <= 0.0) return mix(before, d, over / (over - next));
      before = d; over = next;
    }
    return most;
  }

  // 砕ける波の1本。core：先端の塊、tail：後ろへ引く筋、comb：筋の模様を引く位置（山に沿う向きと、山から後ろへの向き。m）
  struct Roll { float core, tail; vec2 comb; };
  Roll rollOf(Train t, vec2 k, float surf, float rag) {
    float ease = mix(0.90, 0.57, surf), pick = textureLod(tFoam, t.mark, 0.0).b, strong = smoothstep(ease, ease + 0.16, pick) * smoothstep(0.08, 0.3, surf);
    float fine = max(length(k), 0.02), back = t.behind * TAU / fine + rag * 3.0, thick = mix(1.0, 6.5, strong) * mix(1.3, 0.55, surf), edge = smoothstep(0.0, 0.6, back);
    vec2 dir = k / fine;
    return Roll(strong * edge * (1.0 - smoothstep(thick * 0.4, thick * 1.4, back)), strong * edge * exp(-back / (thick * 1.9)), vec2(dot(vP, vec2(-dir.y, dir.x)), back * 0.3));
  }

  void main() {
    Place at = placeAt(vP);
    vec4 muddy = uSite > 0.5 ? textureLod(tWater, warpUv(vP), 0.0) : vec4(0.0, 9.0, 0.0, 0.0);
    if (uMoving < 0.5) at.surf = muddy.b;
    else muddy = mix(muddy, vec4(0.0, 9.0, 0.0, 0.0), beyondAt(vP));
    if (uMoving > 0.5 && bedAt(vP) > 0.0 && max(abs(vP.x), abs(vP.y)) < uHalf) discard;   // 地面の網が粗くても、水ぎわは画素ごとに決める
    if (at.shore < -10.0) discard;                                           // 陸の奥。陸の面に隠れるので、計算を省く
    vec3 toEye = cameraPosition - vW; float dist = length(toEye); vec3 v = toEye / dist;
    vec2 dx = dFdx(vP), dy = dFdy(vP); float foot = max(length(dx), length(dy));
    float calm = clamp(at.open, 0.0, 1.0);

    // 大きなむら。水の濁り・風の強弱・波の高さを、場所ごとに少しずつ変える
    float wide = texture(tFoam, vP / 2310.0 + 0.21).b, mid = texture(tFoam, vP * mat2(0.8, 0.6, -0.6, 0.8) / 640.0).b;
    float gust = 0.62 + 0.76 * texture(tFoam, (vP - uTime * ${vec2(place.downwind, 3)}) * vec2(1.0, 0.8) / 870.0 + 0.4).b;

    // うねり
    vec4 m0 = swellMap0(vP); float shallow = shallowOf(m0), edge = smoothstep(0.0, 10.0, at.shore), tall = uTall * calm * edge * (1.0 + 0.2 * shallow);
    float across0 = abs(dot(m0.yz, dx)) + abs(dot(m0.yz, dy)), wobble = wobbleAt(vP);
    Train t0 = train(vP, PLAIN0, m0, uTurn.x, uCount.x, tall, shallow, across0 / max(length(m0.yz), 1e-5), wobble);
    vec2 heave = t0.slope; float lift = t0.lift;
    ${rich ? /* glsl */ `
    vec4 m1 = swellMap1(vP); float across1 = abs(dot(m1.yz, dx)) + abs(dot(m1.yz, dy));
    Train t1 = train(vP, PLAIN1, m1, uTurn.y, uCount.y, tall * 0.7, shallow, across1 / max(length(m1.yz), 1e-5), wobble);
    heave += t1.slope; lift += t1.lift;` : ""}

    // 風の波。港の中では大きい波から順に消え、さざ波だけが残る。うねりの山では細かい波が立つ
    vec3 amount = uChop * vec3(calm * sqrt(calm), mix(0.24, 1.0, calm), mix(${place.harbor.ripple.toFixed(2)}, 1.0, calm)) * vec3(1.0, gust, gust);
    amount.yz *= 1.0 + clamp(lift / max(uTall, 0.01), -1.0, 1.0) * 0.25 * calm;
    amount.xy *= 1.0 + 0.35 * shallow;                                         // 浅い所では、波が立って見える
    vec4 chop = chopSlope(vP, amount);
    vec2 s = chop.xy + heave, var = chop.zw + 0.0011;
    var += 0.5 * uTall * uTall * calm * dot(m0.yz, m0.yz) * smoothstep(0.9, 2.4, across0);   // 1画素より細かくなったうねりは、面の粗さに置き換える

    // 見えているのは、こちらを向いた斜面だけ。その分、平均の傾きを手前へ寄せる
    vec2 e = normalize(v.xz + 1e-5);
    float sv = sqrt(dot(var, e * e)), t = v.y / max(length(v.xz), 1e-4) - dot(s, e), a = t / sv;
    float shift = max(sv * sv * cdf(a) / max(t * cdf(a) + sv * pdf(a), 1e-4), 0.4 * sv - t);
    vec2 seen = s - var * e / (sv * sv) * shift;
    vec3 n = normalize(vec3(-seen.x, 1.0, -seen.y));

    // 空の映り込み。ばらつきが大きいほど、ぼけた空を引く
    vec3 r = reflect(-v, n); float rough = sqrt(max(var.x, var.y));
    r.y = sqrt(r.y * r.y + rough * rough * 0.5); r = normalize(r);
    vec3 sky = skyAt(r, ${rich ? `clamp(log2(rough * 2.0 * ${skyWidth}.0 / TAU * max(0.5 / max(panoUv(r).y, 0.05), 1.0)), 0.0, 7.0)` : "0.0"});
    float mirror = schlick(max(dot(n, v), 0.02));
    ${rich ? /* glsl */ `
    // 岸壁や防波堤の映り込み。反射した視線の先を、岸までの距離の場でたどり、低い所で陸に当たるなら、空の代わりに陰った壁を映す
    if (at.shore < 24.0 && uSite > 0.5) {
      vec2 ahead = normalize(r.xz + 1e-5); float go = max(at.shore, 0.4), rise = r.y / max(length(r.xz), 1e-3);
      for (int i = 0; i < 3; i++) go += max(wallAt(vP + ahead * go), 0.0);
      float hit = (1.0 - smoothstep(0.3, 1.6, wallAt(vP + ahead * go))) * (1.0 - smoothstep(1.4, 3.4, go * rise));
      sky = mix(sky, (uSunColor * 0.10 + uSkyColor) * vec3(0.20, 0.19, 0.16), hit);
    }
    // 地形の高さが分かる所では、岸の山の映り込みも同じように求める。山に囲まれた港の水が、空を映して白くならないようにする
    if (uMoving > 0.5 && at.seen > 0.01) {
      vec2 ahead = normalize(r.xz + 1e-5); float rise = r.y / max(length(r.xz), 1e-3), over = -1.0, go = 22.0;
      for (int i = 0; i < 6; i++) { over = max(over, bedAt(vP + ahead * go) / go - rise); go *= 1.75; }
      // 外海では、波の面ごとに映る・映らないが白黒に分かれないように、境目を広げて弱める
      float soft = mix(0.04, 0.30, calm);
      sky = mix(sky, (uSunColor * 0.12 + uSkyColor) * vec3(0.10, 0.105, 0.075), smoothstep(-soft, soft, over) * at.seen * mix(1.0, 0.55, calm));
    }` : ""}

    // 太陽の反射。傾きの分布から、ちょうど太陽を映す面の割合を求める
    float lit = at.shore < 90.0 ? shadeAt(vec3(vW.x, 0.05, vW.z)) : 1.0;
    vec3 h = normalize(uSunDir + v); vec2 z = -h.xz / h.y - s, sh = normalize(uSunDir.xz + 1e-5), least = max(var, 0.003);
    // 海の傾きの分布は、釣り鐘の形より裾が広い。裾を足すと、太陽を映す中心から離れた所にも、きらめきが散る
    float D = 0.7 * lobe(z, least) + 0.3 * lobe(z, least * 3.4 + 0.004);
    float ls = hidden(max((uSunDir.y / max(length(uSunDir.xz), 1e-4) - dot(s, sh)) / sqrt(dot(var, sh * sh)), 0.01)), lv = hidden(max(a, 0.01));
    float glint = D * schlick(dot(v, h)) / ((1.0 + ls + lv) * 4.0 * pow(max(h.y, 0.05), 4.0) * max(v.y - dot(s, v.xz), 0.03)) * lit * 0.7;

    // 水の色（光をはね返す割合）。沖の青緑 → 岸に近い緑 → 砂を巻き上げた黄緑。港の中は暗い緑で、川から来る水は灰色がかる
    float drift = muddy.g * 1000.0 * (0.62 + 0.9 * wide) * (0.8 + 0.5 * mid), sand = max(at.surf * (0.6 + 0.6 * mid), muddy.a * (1.3 + 0.8 * mid));
    vec3 offshore = mix(${vec3(place.offshore)}, ${vec3(place.deep)}, smoothstep(900.0, 4200.0, drift));
    vec3 body = mix(offshore, ${vec3(place.coast)}, smoothstep(800.0, 100.0, drift));
    body = mix(body, ${vec3(place.sand)}, clamp(sand, 0.0, 1.0));
    vec3 inner = mix(${vec3(place.harbor.water)}, vec3(0.074, 0.104, 0.072), muddy.r * (0.8 + 0.3 * mid));
    float shoal = at.seen * smoothstep(-7.5, -1.0, bedAt(vP)) * (0.75 + 0.5 * mid);
    inner = mix(inner, ${vec3(place.harbor.shoal)}, shoal * (1.0 - 0.5 * muddy.r));                      // 浅い所は、底の泥が混じって茶色がかる
    body = mix(inner, body * (0.80 + 0.28 * wide + 0.18 * mid) * mix(vec3(1.0), vec3(1.10, 1.0, 0.86), (mid - 0.5) * 0.8), smoothstep(0.02, 0.4, calm));
    body = mix(body, vec3(0.006, 0.040, 0.052), uClean);                       // 濁りの少ない水：砂や泥が混じらず、水そのものが散らす青緑だけになる

    // 水の中へ入って返ってくる光。影の中でも、周りの水から回り込む。傾いた面ほど、日差しの入り方が変わって陰影がつく
    float facing = max(dot(normalize(vec3(-s.x * 1.4, 1.0, -s.y * 1.4)), uSunDir), 0.0);
    vec3 light = uSunColor * facing / 3.14159265 * mix(0.28, 1.0, lit) + uSkyColor;

    // 水の透け。測った範囲だけ、海底までの本当の深さから、残る光を求める
    float through = 0.0;
    if (at.seen > 0.01 && uSite > 0.5) {
      float lucid = uMoving > 0.5 ? 0.0 : 0.035;                               // 海底を読む表示。地面が動く所では、凡例とぴったり同じ色にする
      float deep = waterDepth(vP, v, mix(6.3 / MURK, 11.0, step(0.01, uClear + uClean)));
      float loss = mix(MURK, mix(lucid, 0.12, uClean), max(uClear, uClean));
      through = exp(-loss * (deep + 0.3 * (1.0 - max(uClear, uClean)))) * at.seen;
    }
    vec3 water = body * light * (1.0 - through);
    // 海底を読む表示では、映り込みときらめきを控える。地面が動く所では、海底の色が凡例とぴったり同じに見えるように、すっかり消す
    float quiet = 1.0 - (uMoving > 0.5 ? 1.0 : 0.85) * uClear * at.seen;
    vec3 c = mix(water, sky, mirror * quiet) + uSunColor * vec3(1.04, 1.0, 0.90) * glint * quiet;
    float cover = 1.0 - through * (1.0 - mirror * quiet);

    // 泡。砕ける波：うねりの山のところどころで先端に白い塊ができ、沖の側へ筋を引いて薄れる。沖では少なく太く、岸に近いほど多く細い
    float rag = texture(tFoam, vP / 37.0).b * 0.6 + texture(tFoam, vP / 13.0).r * 0.4 - 0.5;
    Roll roll = rollOf(t0, m0.yz, at.surf, rag);
    ${rich ? "Roll other = rollOf(t1, m1.yz, at.surf * 0.85, rag); if (other.tail > roll.tail) roll = other;" : ""}
    // 砕けたあとに漂う薄い泡。ゆっくり岸へ流れる
    float foam = at.surf * at.surf * 0.62 * smoothstep(0.42, 0.8, texture(tFoam, (vP - uTime * ${vec2(place.downwind, 0.35)}) / 210.0 + 0.6).b);
    // 水ぎわ：波が寄せるたびに広がる白い縁。外海に向いた岸ほど太い。陸の側（shore が負）の、低い斜路の上などには描かない
    float d = at.shore + rag * mix(0.6, 5.0, calm), surge = 0.5 + 0.5 * cos((t0.behind + at.shore * 0.012) * TAU);
    float wash = smoothstep(0.02, 0.4, calm) * smoothstep(-6.0, -1.0, at.shore), reach = exp(-max(d, 0.0) / 7.0);
    foam += ((1.0 - smoothstep(0.0, 1.2 + 2.6 * surge, d)) * 0.75 + reach * (0.22 + 0.42 * surge)) * wash;
    ${rich ? /* glsl */ `
    vec2 white = chopFoam(vP); foam += (white.x * 0.8 + white.y * 0.35 * smoothstep(-0.1, 0.3, lift)) * calm * calm * (0.4 + 1.1 * wide);` : ""}
    foam = clamp(foam * uFoam, 0.0, 1.0); roll.core *= uFoam; roll.tail *= uFoam;
    // 模様の濃い所から順に、量と同じ割合の面積を塗る。漂う泡は網の目、砕ける波は沖へ伸びる筋にする
    vec2 swirl = vP + (vec2(rag, mid) - 0.25) * 5.0;                            // 模様の升目がそろって見えないように、ゆがめて回す
    vec3 big = texture(tFoam, mat2(0.83, 0.56, -0.56, 0.83) * swirl / 17.3).rgb, small = texture(tFoam, mat2(0.31, 0.95, -0.95, 0.31) * swirl / 6.7 + 0.3).rgb;
    vec3 streak = texture(tFoam, (roll.comb + vec2(rag * 3.0, 0.0)) / 11.0).rgb;
    float grain = big.r * 0.5 + small.r * 0.35 + small.g * 0.15, cut = 0.81 - 0.36 * foam - 0.12 * pow(foam, 8.0);
    float lace = smoothstep(cut - 0.07, cut + 0.14, grain) * smoothstep(0.02, 0.12, foam), thick = smoothstep(cut - 0.05, cut + 0.3, grain);
    float fringe = streak.r * 0.45 + big.r * 0.25 + small.r * 0.3, cut1 = 0.88 - 0.62 * roll.tail;
    float curl = smoothstep(cut1 - 0.10, cut1 + 0.22, fringe) * smoothstep(0.0, 0.1, roll.tail) * mix(0.35, 0.8, roll.tail);
    float solid = roll.core * smoothstep(0.18, 0.66, fringe + roll.core * 0.22);
    float far = smoothstep(1.2, 7.0, foot);                                      // 1画素が模様より広い遠くでは、塗られた割合だけを残す
    float white2 = clamp(max(mix(lace * mix(0.25, 0.85, thick), foam * 0.55, far), mix(max(curl, solid), max(roll.core * 0.8, roll.tail * 0.45), far)), 0.0, 1.0);
    vec3 fn = normalize(vec3(-s.x * 1.4, 1.0, -s.y * 1.4) + vec3(small.g - 0.5 + big.r - 0.45, 0.0, small.r - 0.45) * 0.9);
    float speck = mix(0.62, 0.26, roll.core) + 0.44 * big.r + (0.2 + 0.4 * roll.core) * small.r;
    vec3 foamL = vec3(0.68, 0.72, 0.72) * (uSunColor * lit * (0.65 * max(dot(fn, uSunDir), 0.0) + 0.35 * uSunDir.y) / 3.14159265 + uSkyColor) * speck;
    // 巻き込まれた気泡で、泡の周りの水が、明るい青緑に変わる
    float milk = max(max(foam * 0.7, roll.tail), 0.75 * wash * exp(-max(d, 0.0) / 15.0) * (0.4 + 0.9 * mid));
    c += vec3(0.040, 0.085, 0.068) * light * milk * (1.0 - through);
    white2 *= 1.0 - (uMoving > 0.5 ? 1.0 : 0.75) * uClear * at.seen;
    c = mix(c, foamL, white2); cover = mix(cover, 1.0, white2);

    // 遠くは、間の空気でかすむ
    vec3 pass = exp(-uAirLoss * dist * airThin(cameraPosition.y, 0.0));
    c = c * pass + airSky(vec3(-v.x, 0.0, -v.z)) * (1.0 - pass) * cover;
    ${rich ? "o = vec4(min(c, 600.0), cover);" : /* glsl */ `
    // 画面へ直接描くので、ここで明るさを画面に合わせ、そのあとで透ける割合を掛ける
    o = vec4(c / max(cover, 1e-3), 1.0);
    #define gl_FragColor o
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    o = vec4(o.rgb * cover, cover);`}
  }`;

const EMPTY = () => {
  const texture = new THREE.DataTexture(new Uint8Array([255, 255, 0, 0]), 1, 1);
  texture.needsUpdate = true;
  return texture;
};

/** 画像の1つ目の成分を、場面の座標で引く関数（CPU 側。双一次で補間） */
function reader(texture: THREE.DataTexture, [x0, z0, w, d]: readonly [number, number, number, number], channel = 0) {
  const { width, height } = texture.image, data = texture.image.data as ArrayLike<number>, per = data.length / (width * height);
  const read = data instanceof Uint16Array ? THREE.DataUtils.fromHalfFloat : (v: number) => v;
  return (x: number, z: number) => {
    const u = THREE.MathUtils.clamp((x - x0) / w * width - 0.5, 0, width - 1), v = THREE.MathUtils.clamp((z - z0) / d * height - 0.5, 0, height - 1);
    const i = Math.min(Math.floor(u), width - 2), j = Math.min(Math.floor(v), height - 2), fx = u - i, fz = v - j, at = (j * width + i) * per + channel;
    const down = width * per;
    return (read(data[at]) * (1 - fx) + read(data[at + per]) * fx) * (1 - fz) + (read(data[at + down]) * (1 - fx) + read(data[at + down + per]) * fx) * fz;
  };
}

/** 港の形の画像から、うねりを解くのに要る「場所の様子」を読む */
export function waterOf({ field, far, depth, depthRect, half = 820 }: SeaSite): WaterAt {
  const near: [number, number, number, number] = [-half, -half, half * 2, half * 2], wide: [number, number, number, number] = [-8192, -8192, 16384, 16384];
  const shore = reader(field, near), open = reader(field, near, 1), surf = reader(field, near, 3), shoreFar = reader(far, wide), openFar = reader(far, wide, 1), bed = reader(depth, depthRect);
  const [x0, z0, w, d] = depthRect;
  return (x, z) => {
    const inside = Math.abs(x) < half - 2 && Math.abs(z) < half - 2, land = inside ? shore(x, z) < 128 : shoreFar(x, z) < 128;
    const measured = x > x0 && x < x0 + w && z > z0 && z < z0 + d;
    const opened = (inside ? open(x, z) : openFar(x, z)) / 255, coast = (shoreFar(x, z) - 128) * 8;
    return {
      depth: land ? -1 : measured ? Math.max(-bed(x, z), 0.35) : NaN, open: opened,
      surf: inside ? surf(x, z) / 255 : opened * (1 - THREE.MathUtils.smoothstep(coast, 30, 150)),
    };
  };
}

export interface Sea {
  object: THREE.Mesh;
  setSite(site: SeaSite | null): void;
  /** 泡の模様を描き直す（描画の環境が失われて戻ったとき） */
  restore(): void;
  setLook(look: Partial<SeaLook>): void;
  /** 風の強さを変え、波を進める */
  update(weather: Weather, time: number, dt: number, camera: THREE.PerspectiveCamera): void;
  dispose(): void;
}

export function createSea(gl: THREE.WebGLRenderer, { draw }: Drawer, detail: Detail, sky: Sky, waves: Waves, sun: THREE.DirectionalLight, place = ENSHU): Sea {
  const rich = detail.waves > 0;
  const foam = new THREE.WebGLRenderTarget(detail.foam, detail.foam, {
    depthBuffer: false, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, minFilter: THREE.LinearMipmapLinearFilter,
    generateMipmaps: true, anisotropy: rich ? Math.min(8, gl.capabilities.getMaxAnisotropy()) : 1,
  });
  const foamPass = makePass(HASH_GLSL + FOAM);
  const empty = EMPTY();
  const own: Uniforms = {
    tFoam: { value: foam.texture }, tField: { value: empty }, tFar: { value: empty }, tDepth: { value: empty }, tSwell0: { value: empty }, tSwell1: { value: empty }, tWater: { value: empty },
    uDepthRect: { value: new THREE.Vector4(0, 0, 1, 1) }, uSite: { value: 0 }, uClear: { value: 0 }, uClean: { value: 0 }, uExag: { value: 1 }, uFoam: { value: 1 },
    uRise: { value: 0 }, uMoving: { value: 0 }, uHalf: { value: 820 },
    uGrid: { value: new THREE.Vector4(1, 0, 1, 0) }, uFan: { value: new THREE.Vector2(0, Math.PI * 2) }, uChop: { value: new THREE.Vector3(1.25, 1.4, 1.3) },
    uTall: { value: 0.22 }, uTurn: { value: new THREE.Vector2() }, uCount: { value: new THREE.Vector2() },
    tShade: { value: null }, uShadeMatrix: { value: sun.shadow.matrix }, uShadeTexel: { value: 1 / Math.max(detail.shadow, 1) }, uShadeDark: { value: 1 },
  };
  const chop = (own.uChop.value as THREE.Vector3).clone();
  let waving = 1;
  const grid = fanGrid(detail.rings, detail.sectors);
  const water = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, transparent: true, premultipliedAlpha: true, depthWrite: true,
    polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,      // 高さがほとんど同じ砂浜では、陸の面を手前に残す
    uniforms: { ...sky.uniforms, tCloud: (sky.backdrop.material as THREE.ShaderMaterial).uniforms.tCloud, ...waves.uniforms, ...own },
    vertexShader: vertexShader(rich, detail, place), fragmentShader: fragmentShader(rich, detail, sky.width, place),
  });
  const object = new THREE.Mesh(grid, water);
  object.name = "sea";
  object.frustumCulled = false;
  object.renderOrder = -10;
  object.onBeforeRender = () => { own.tShade.value = sun.shadow.map?.depthTexture ?? null; own.uShadeDark.value = sun.shadow.intensity; };   // 影の画像は、場面を描き始めたときに作られる
  draw(foamPass, foam);

  let baked: THREE.Texture[] = [];
  const clearMaps = () => { baked.forEach((texture) => texture.dispose()); baked = []; };
  const ray = new THREE.Vector3();

  /** 画面に入る海の範囲だけを覆うように、網の広がりを決める */
  function aim(camera: THREE.PerspectiveCamera) {
    camera.updateMatrixWorld();
    const eye = camera.position, high = Math.max(eye.y, 0.8), reach = THREE.MathUtils.clamp(Math.sqrt(2 * 6.371e6 * high), 8000, 140000);
    ray.set(0, -1, 0).transformDirection(camera.matrixWorldInverse);
    const p = camera.projectionMatrix.elements, below = ray.z < 0 && Math.abs(-ray.x / ray.z * p[0] - p[8]) < 1.15 && Math.abs(-ray.y / ray.z * p[5] - p[9]) < 1.15;
    camera.getWorldDirection(ray);
    const ahead = Math.atan2(ray.z, ray.x);
    let from = 0, to = 0, near = Infinity, far = 0;
    for (let i = 0; i < 48; i++) {                                          // 画面の縁をひと回りして、海に当たる所を調べる
      const side = i >> 2 & 3, t = ((i & 3) + (i >> 4) * 4) / 12 * 2 - 1;
      ray.set(side === 0 ? t : side === 1 ? 1 : side === 2 ? -t : -1, side === 0 ? -1 : side === 1 ? t : side === 2 ? 1 : -t, 0.5).unproject(camera).sub(eye).normalize();
      const flat = Math.hypot(ray.x, ray.z), r = ray.y < -1e-5 ? high * flat / -ray.y : Infinity, turn = Math.atan2(ray.z, ray.x) - ahead;
      const angle = Math.atan2(Math.sin(turn), Math.cos(turn));
      from = Math.min(from, angle);
      to = Math.max(to, angle);
      near = Math.min(near, r);
      far = Math.max(far, r);
    }
    const all = below || to - from > 5.5, start = all ? 0 : Math.max(near * 0.94 - 8, 0), end = Math.min(far * 1.05 + 20, reach);
    own.uGrid.value.set(high, Math.asinh(Math.min(start, end * 0.98) / high), Math.asinh(end / high), 0);
    if (all) own.uFan.value.set(0, Math.PI * 2);
    else own.uFan.value.set(ahead + from - 0.04, to - from + 0.08);
  }

  return {
    object,
    restore() { draw(foamPass, foam); waves.restore(); },
    setSite(site) {
      clearMaps();
      own.uSite.value = site ? 1 : 0;
      own.tField.value = site?.field ?? empty;
      own.tFar.value = site?.far ?? empty;
      own.tDepth.value = site?.depth ?? empty;
      own.tSwell0.value = own.tSwell1.value = own.tWater.value = empty;
      if (!site) return;
      for (const texture of [site.field, site.far]) {                       // 升目が見えないように、なめらかに補間する
        texture.minFilter = texture.magFilter = THREE.LinearFilter;
        texture.needsUpdate = true;
      }
      own.uDepthRect.value.set(...site.depthRect);
      own.uHalf.value = site.half ?? 820;
      own.uMoving.value = site.moving ? 1 : 0;
      water.polygonOffset = !site.moving;                                   // 地面が動く所の水ぎわは、画素ごとに切り取って決める
      const { water: muddy, swells } = bakeSeaMaps(waterOf(site), place.swells.slice(0, rich ? 2 : 1));
      own.tWater.value = muddy;
      swells.forEach((texture, i) => { own[`tSwell${i}`].value = texture; });
      baked = [muddy, ...swells];
    },
    setLook({ visible, clarity, clean, exag, waves: power, rise }) {
      if (visible !== undefined) object.visible = visible;
      if (clarity !== undefined) own.uClear.value = THREE.MathUtils.clamp(clarity, 0, 1);
      if (clean !== undefined) own.uClean.value = clean;
      if (exag !== undefined) own.uExag.value = Math.max(exag, 0.1);
      // 風の波は、大きい方から順に弱め、いちばん細かいさざ波は残す（港の中で波が消えていく順と同じ）
      if (power !== undefined) { waving = own.uFoam.value = power; own.uChop.value.set(chop.x * power, chop.y * THREE.MathUtils.lerp(0.24, 1, power), chop.z); }
      if (rise !== undefined) own.uRise.value = rise;
    },
    update({ wind }, time, dt, camera) {
      if (!object.visible) return;
      waves.update(wind, time, dt);
      place.swells.forEach(({ period }, i) => {                                  // 1周期の中の位置と、何番目の山か。長い時間がたっても細かさを失わないように、分けて渡す
        own.uTurn.value.setComponent(i, (time / period) % 1);
        own.uCount.value.setComponent(i, Math.floor(time / period) % 4096);
      });
      own.uTall.value = (0.24 + 0.022 * Math.min(wind, 16)) * waving;
      aim(camera);
    },
    dispose() {
      clearMaps();
      [grid, foam, foamPass, water, empty].forEach((item) => item.dispose());
    },
  };
}
