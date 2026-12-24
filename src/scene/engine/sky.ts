// 空：天気から、背景・映り込み・まわりからの光・日差しの色を、ひとつの計算で作る。
// 雲の無い空は atmosphere.ts の表を引き、雲は横長の1枚の画像に描いておいて重ねる（low では雲を描かない）。
// 雲の形と光の当て方は dev-album（MIT、同じ作者）の island/sky.ts から移した
import * as THREE from "three";
import { computeAir, SKY_TABLE, sunDirection } from "./atmosphere";
import { SKY_GLSL } from "./air";
import { hdrTarget, makePass, type Drawer, type Uniforms } from "./passes";
import type { Detail } from "./quality";
import type { EngineUniforms, Weather } from "./types";

export const HASH_GLSL = /* glsl */ `
  // 整数の演算だけで作る乱数。sin を使う書き方と違い、どの GPU でも同じ模様になる
  uvec3 pcg3(uvec3 v) {
    v = v * 1664525u + 1013904223u;
    v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
    v ^= v >> 16u;
    v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
    return v;
  }
  vec3 hash3(ivec3 p) { return vec3(pcg3(uvec3(p + 4096)) & 0xffffffu) / 16777215.0; }
`;

// 一辺64の立方体の画像に、2種類のノイズを焼いておく（端がつながる）
const NOISE_SIZE = 64;
const NOISE = /* glsl */ `
  uniform float uZ; in vec2 vUv; out vec4 o;
  float perlin(vec3 p, int n) {
    ivec3 i = ivec3(floor(p)); vec3 f = fract(p), u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0); float c[8];
    for (int k = 0; k < 8; k++) {
      ivec3 b = ivec3(k & 1, (k >> 1) & 1, k >> 2);
      c[k] = dot(hash3((i + b) % n) * 2.0 - 1.0, f - vec3(b));
    }
    return mix(mix(mix(c[0], c[1], u.x), mix(c[2], c[3], u.x), u.y), mix(mix(c[4], c[5], u.x), mix(c[6], c[7], u.x), u.y), u.z);
  }
  float worley(vec3 p, int n) {
    ivec3 i = ivec3(floor(p)); vec3 f = fract(p); float d = 1.0;
    for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      ivec3 b = ivec3(x, y, z); vec3 r = vec3(b) + hash3((i + b + n) % n) - f;
      d = min(d, dot(r, r));
    }
    return 1.0 - sqrt(d);
  }
  void main() {
    vec3 p = vec3(vUv, uZ); float soft = 0.0, a = 0.5; int n = 4;
    for (int i = 0; i < 4; i++) { soft += a * perlin(p * float(n), n); n *= 2; a *= 0.5; }
    soft = clamp(soft * 0.9 + 0.5, 0.0, 1.0);
    float w1 = worley(p * 4.0, 4), w2 = worley(p * 8.0, 8), w3 = worley(p * 16.0, 16), puffy = w1 * 0.625 + w2 * 0.25 + w3 * 0.125;
    // g：もこもこ、b：縁を削る細かい形、a：晴れ間の分布
    o = vec4(clamp((soft - (1.0 - puffy)) / puffy * 0.55 + soft * 0.45, 0.0, 1.0), puffy, w2 * 0.625 + w3 * 0.375, soft);
  }`;

// 雲の地図：一辺48kmの空に、大・中・小の積雲を並べる。1つの雲は、高さの違う楕円のふくらみを6つ集めたもの。
// 4つの数は、雲の底から 0・0.4・0.8・1.3km の高さで横に切ったときの、外形までの距離（km。中が正）
const CLOUD_MAP = /* glsl */ `
  uniform sampler3D tNoise; in vec2 vUv; out vec4 o;
  const float PI = 3.14159265;
  void main() {
    const vec4 CUT = vec4(0.0, 0.4, 0.8, 1.3);
    vec2 at = vUv + (textureLod(tNoise, vec3(vUv * 7.0, 0.5), 0.0).ag - 0.5) * 0.006;
    o = vec4(-1.2);
    for (int s = 0; s < 3; s++) {
      int n = s == 0 ? 7 : s == 1 ? 16 : 33; float size = 48.0 / float(n);
      vec2 g = at * float(n), f = fract(g); ivec2 i = ivec2(floor(g));
      for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
        ivec2 c = (i + ivec2(x, y) + n) % n; vec3 h = hash3(ivec3(c, 40 + s)), k = hash3(ivec3(c, 90 + s));
        float crowd = textureLod(tNoise, vec3((vec2(c) + 0.5) / float(n), 0.37), 0.0).a;
        if (h.z > clamp((crowd - 0.5) * 3.0 + 0.5, 0.0, 1.0) * 1.1) continue;
        vec2 from = (f - vec2(x, y) - 0.3 - 0.4 * h.xy) * size, axis = vec2(cos(k.y * PI), sin(k.y * PI));
        float reach = size * mix(0.15, 0.34, k.x * k.x);
        for (int j = 0; j < 6; j++) {
          vec3 b = hash3(ivec3(c + 64 * j, 200 + s)); float t = (float(j) + 0.5) / 3.0 - 1.0 + (b.x - 0.5) * 0.5;
          vec2 q = from - axis * t * reach * 0.8 - vec2(-axis.y, axis.x) * (b.y - 0.5) * reach * 0.9;
          float r = reach * mix(0.3, 0.66, b.z) * (1.0 - 0.42 * abs(t)), tall = r * mix(0.7, 1.35, fract(b.z * 7.31 + b.x * 3.7));
          o = max(o, (1.0 - sqrt(dot(q, q) / (r * r) + CUT * CUT / (tall * tall))) * min(r, tall));
        }
      }
    }
  }`;

const PANORAMA_GLSL = /* glsl */ `
  // 雲の画像の引き方：横が方位、縦が仰角。変化の大きい地平線の近くほど、細かく持つ
  vec2 panoUv(vec3 d) { return vec2(atan(d.z, d.x) / 6.28318531 + 0.5, sqrt(clamp(asin(clamp(d.y, 0.0, 1.0)) / 1.57079633, 0.0, 1.0))); }
`;

// 雲を、横長の1枚の画像に描く。rgb が雲から来る光、a が雲を抜けて残る空の割合
const PANORAMA = /* glsl */ `
  uniform sampler3D tNoise; uniform sampler2D tCloudMap; uniform float uCover, uTime, uJitter; uniform vec3 uSunLow, uSunHigh;
  in vec2 vUv; out vec4 o;
  const float R_GROUND = 6360.0, C_LOW = 1.2, C_HIGH = 3.4;               // 地面の半径と、雲の底・いちばん高い頂の高さ（km）
  const float RELIEF = 0.3, SIGMA = 62.0;                                 // 表面が出入りする幅（km）と、雲が光をさえぎる強さ（1km あたり）
  vec2 hitSphere(vec3 p, vec3 d, float r) {
    float b = dot(p, d), h = b * b - dot(p, p) + r * r;
    return h < 0.0 ? vec2(-1.0) : vec2(-b - sqrt(h), -b + sqrt(h));
  }
  float phaseR(float c) { return 0.0596831 * (1.0 + c * c); }
  float phaseM(float c, float g) { float k = 1.0 + g * g - 2.0 * g * c; return 0.0795775 * (1.0 - g * g) / (k * sqrt(k)); }
  vec3 drifted(vec3 p) { return p - uTime * 0.008 * vec3(0.38, 0.0, -0.92); }   // 波と同じ向きの風で流す
  float heightOf(vec3 p) { return length(p) - R_GROUND - C_LOW; }
  // なめらかな外形までの、およその距離（km。中が正）。h は、雲の底からの高さ（km）
  float cloudHull(vec3 p, float h) {
    vec4 w = textureLod(tCloudMap, drifted(p).xz / 48.0, 0.0);
    float d = h < 0.4 ? mix(w.x, w.y, max(h, 0.0) / 0.4) : h < 0.8 ? mix(w.y, w.z, (h - 0.4) / 0.4) : w.z + (w.w - w.z) * (h - 0.8) / 0.5;
    // 雲の量に合わせて、1つずつを太らせたり、やせさせたりする。8乗の項は、量が8割を超えたときに、すき間を層で埋める分
    return d + 1.2 * uCover - 0.36 + 0.56 * pow(uCover, 8.0) * (1.0 - h * 0.9) - 0.5 * pow(1.0 - uCover, 10.0);
  }
  float cloudDensity(vec3 p, float h, float hull, float detail) {
    if (h <= -0.03 || hull < -RELIEF) return 0.0;
    vec3 q = drifted(p) * vec3(1.0, 1.15, 1.0) - vec3(0.0, uTime * 0.003, 0.0);
    float lump = textureLod(tNoise, q / 2.3, 0.0).g - 0.52, base = h + lump * mix(0.06, 0.4, pow(uCover, 8.0));
    float surface = hull + lump * 0.42 + (textureLod(tNoise, q / 0.85 + 0.37, 0.0).g - 0.46) * 0.24;
    if (surface < -0.122) return 0.0;
    if (detail > 0.0 && (surface < 0.15 || base < 0.08)) {
      float fine = (textureLod(tNoise, q / 1.25, 0.0).b - 0.45) * detail;
      surface += fine * 0.17 + (textureLod(tNoise, q / 0.35 + 0.4, 0.0).b - 0.45) * 0.05 * detail;
      base += fine * 0.05;
    }
    return clamp(surface / 0.05, 0.0, 1.0) * smoothstep(0.0, 0.05, base);
  }
  float densityAt(vec3 p, float detail) { float h = heightOf(p); return cloudDensity(p, h, cloudHull(p, h), detail); }
  // 高さ8.5kmの薄い巻雲。風に引き伸ばされた、氷の粒の筋
  float cirrusAt(vec3 p0, vec3 d) {
    vec2 c = drifted(p0 + d * hitSphere(p0, d, R_GROUND + 8.5).y).xz, q = vec2(dot(c, vec2(0.42, -0.9075)), dot(c, vec2(0.9075, 0.42)));
    q += (textureLod(tNoise, vec3(q / 95.0, 0.2), 0.0).ag - 0.5) * vec2(16.0, 9.0);
    float strand = textureLod(tNoise, vec3(q / vec2(110.0, 24.0), 0.5), 0.0).a * 0.6 + textureLod(tNoise, vec3(q / vec2(38.0, 9.5), 0.8), 0.0).a * 0.4;
    float where = textureLod(tNoise, vec3(q / 170.0, 0.65), 0.0).a;
    return 0.6 * smoothstep(0.5, 0.86, strand + (where - 0.5) * 0.9) * smoothstep(0.015, 0.14, d.y) * smoothstep(0.0, 0.2, uCover);
  }
  void main() {
    float a = (vUv.x - 0.5) * 6.28318531, e = vUv.y * vUv.y * 1.57079633;
    vec3 d = vec3(cos(a) * cos(e), sin(e), sin(a) * cos(e)), sky = airSky(d), high = airSky(vec3(0.0, 1.0, 0.0)), p0 = vec3(0.0, R_GROUND + 0.02, 0.0), L = vec3(0.0);
    float t0 = hitSphere(p0, d, R_GROUND + C_LOW - 0.03).y, t1 = min(hitSphere(p0, d, R_GROUND + C_HIGH).y, t0 + 45.0);
    float mu = dot(d, uSunDir), thin = cirrusAt(p0, d), T = 1.0, far = 0.0, weight = 0.0, seen = 1.0 - smoothstep(60.0, 95.0, t0);
    vec3 cirrus = uSunHigh * (0.55 * phaseR(mu) + 0.45 * phaseM(mu, 0.76) + 0.05) * 1.35 + high * 0.9;
    float full = pow(uCover, 6.0);                                        // 空一面を雲が覆うと、かすみは暗い灰色になる
    vec3 mist = mix(sky, vec3(dot(sky, vec3(0.2126, 0.7152, 0.0722))) * vec3(0.32, 0.35, 0.38), full);
    if (seen > 0.0 && uCover > 0.01) {
      // 刻みの始まりを画素ごとにずらし、段の模様をノイズに変える
      float last = 0.02, t = t0 + 0.02 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))) + uJitter), light = 0.0;
      vec3 around = mix(airSky(normalize(vec3(-d.x, 0.75, -d.z))), high, 0.55);
      bool inside = false;
      for (int i = 0; i < STEPS; i++) {
        if (t > t1 || T < 0.01) break;
        vec3 p = p0 + d * t; float h = heightOf(p), hull = cloudHull(p, h), small = 0.015 + 0.0028 * t, fine = 1.0 - smoothstep(12.0, 45.0, t);
        // 雲から離れている間は、外形までの距離だけ一気に進む
        if (hull < -RELIEF) { inside = false; last = max(small * 2.0, (-hull - RELIEF) * 0.85 + 0.01 + 0.006 * t); t += last; continue; }
        float den = cloudDensity(p, h, hull, fine);
        if (den <= 0.0) { inside = false; last = small * 1.3; t += last; continue; }
        if (!inside) {                                                   // 表面を通り過ぎた分を、半分ずつ戻って詰める
          float outer = t - last, inner = t;
          for (int j = 0; j < 4; j++) { float m = 0.5 * (outer + inner); if (densityAt(p0 + d * m, fine) > 0.0) inner = m; else outer = m; }
          inside = true; t = inner + 0.002; continue;
        }
        if (T > 0.3) {
          // 太陽の方へ、歩幅を広げながら進み、さえぎる雲の量を測る
          float depth = 0.0, ls = 0.026, deep = 0.0;
          for (int j = 0; j < 7; j++) {
            vec3 q = p + uSunDir * ls; float up = heightOf(q); deep = cloudHull(q, up);
            depth += (j < 3 ? cloudDensity(q, up, deep, j < 2 ? fine : 0.0) : clamp(deep / ls + 0.5, 0.0, 1.0) * smoothstep(-ls, ls, up)) * ls * 0.62;
            ls *= 1.68;
          }
          depth += max(deep, 0.0);
          // 雲の中で何度も散る光を、弱い影の重ね合わせで近似する
          float k0 = 1.0, k1 = 1.0, g = 1.0; light = 0.0;
          for (int k = 0; k < 5; k++) {
            light += k0 * exp(-depth * SIGMA * k1) * mix(phaseM(mu, 0.8 * g), phaseM(mu, -0.2 * g), 0.4);
            k0 *= 0.66; k1 *= 0.34; g *= 0.5;
          }
        }
        // 空の光は、上を向いた高い所ほど、くぼみの外ほど届く
        float open = mix(0.3, 1.0, smoothstep(-0.05, 0.9, h)) * mix(1.0, 0.42, smoothstep(-0.02, 0.2, hull));
        float dt = max(min(small, 0.0095 / max(den, 0.2)), 0.0011 * t), pass = exp(-den * SIGMA * dt), w = T * (1.0 - pass);
        L += w * ((uSunLow * 1.7 + high * 7.0 * full) * light + around * open * 1.1); far += t * w; weight += w;
        T *= pass; t += dt;
      }
      if (T < 0.012) T = 0.0;
      if (weight > 0.0) {                                                // 遠い雲は、間の空気でかすむ
        vec3 pass = exp(-uAirLoss * 700.0 * far / weight);
        L = L * pass + mist * (1.0 - pass) * (1.0 - T);
      }
    }
    L = mix(mist * full, L, seen); T = mix(1.0 - full, T, seen);
    o = vec4(L + cirrus * thin * T, T * (1.0 - thin));
  }`;

/** 周りの4×4画素からなめらかに補間する。引き伸ばした雲の画像の粗さを隠す */
const SMOOTH_GLSL = /* glsl */ `
  vec4 smoothSample(sampler2D t, vec2 uv) {
    vec2 s = vec2(textureSize(t, 0)), p = uv * s - 0.5, f = fract(p); p -= f;
    vec2 w0 = (1.0 - f) * (1.0 - f) * (1.0 - f) / 6.0, w1 = (4.0 - 6.0 * f * f + 3.0 * f * f * f) / 6.0, w3 = f * f * f / 6.0, w2 = 1.0 - w0 - w1 - w3;
    vec2 g0 = w0 + w1, g1 = w2 + w3, a = (p - 0.5 + w1 / g0) / s, b = (p + 1.5 + w3 / g1) / s; a.y = max(a.y, 0.5 / s.y);
    return (textureLod(t, a, 0.0) * g0.x + textureLod(t, vec2(b.x, a.y), 0.0) * g1.x) * g0.y
      + (textureLod(t, vec2(a.x, b.y), 0.0) * g0.x + textureLod(t, b, 0.0) * g1.x) * g1.y;
  }
`;

/** 向きと、ぼかしの強さ（雲の画像を縮めた段）から空の色を引く GLSL。雲の無い段では、雲の画像を持たない */
export const skyGlsl = (clouds: boolean) => SKY_GLSL + (clouds ? `${PANORAMA_GLSL}
  uniform highp sampler2D tCloud;
  vec3 skyAt(vec3 d, float lod) { vec4 c = textureLod(tCloud, panoUv(d), lod); return airSky(d) * c.a + c.rgb; }` : `
  vec3 skyAt(vec3 d, float lod) { return airSky(d); }`);

const BACKDROP_VERTEX = /* glsl */ `
  uniform float uFloor; out vec3 vDir;
  void main() {
    vec2 at = vec2(position.x, mix(uFloor, 1.0, position.y * 0.5 + 0.5));    // 地平線より下は海が覆うので、塗らない
    vec4 far = inverse(projectionMatrix) * vec4(at, 1.0, 1.0);
    vDir = transpose(mat3(viewMatrix)) * far.xyz;
    gl_Position = vec4(at, 1.0, 1.0);                                        // いちばん奥に置き、物が無い所にだけ描く
  }`;

const backdropFragment = (clouds: boolean) => /* glsl */ `
  precision highp sampler2D;
  ${clouds ? SMOOTH_GLSL : ""}${skyGlsl(clouds)}
  uniform vec3 uSunDisc; in vec3 vDir; out vec4 o;
  void main() {
    vec3 d = normalize(vDir); d.y = max(d.y, 0.0);
    vec4 cloud = ${clouds ? "smoothSample(tCloud, panoUv(d))" : "vec4(0.0, 0.0, 0.0, 1.0)"};
    // 太陽の丸い面（視半径は、およそ0.27度）と、その近くの光のにじみ
    vec3 q = cross(d, uSunDir); float away = dot(d, uSunDir) > 0.0 ? length(q) : 1.0;
    vec3 disc = uSunDisc * (1.0 - smoothstep(0.0044, 0.0050, away)) * smoothstep(-0.004, 0.002, vDir.y / length(vDir));
    o = vec4(min((airSky(d) + disc) * cloud.a + cloud.rgb, 600.0), 1.0);
    #define gl_FragColor o
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

// 物に映り込む周りの景色：上半分は空、下半分は、日の当たった地面と海の平均
const SURROUNDINGS = /* glsl */ `
  in vec2 vUv; out vec4 o;
  void main() {
    float a = (vUv.x - 0.5) * 6.28318531, e = (vUv.y - 0.5) * 3.14159265;
    vec3 d = vec3(cos(a) * cos(e), sin(e), sin(a) * cos(e));
    vec3 ground = vec3(0.115, 0.12, 0.09) * (uSunColor * max(uSunDir.y, 0.0) / 3.14159265 + uSkyColor);
    vec3 up = skyAt(vec3(d.x, abs(d.y), d.z), 2.0);
    o = vec4(min(d.y > 0.0 ? up : mix(ground, up, pow(1.0 + d.y, 8.0) * 0.6), 60.0), 1.0);
  }`;

export type Sky = ReturnType<typeof createSky>;

/** 空を作る。detail.sky が 0 なら、雲と環境マップを作らない */
export function createSky(gl: THREE.WebGLRenderer, { draw }: Drawer, detail: Detail) {
  const clouds = detail.sky > 0, width = detail.sky, height = width / 4;
  const columns = 8, rows = 8, tiles = columns * rows;                 // 雲の画像は、列×行に分けて少しずつ描く
  const { width: tw, height: th } = SKY_TABLE;
  const table = new THREE.DataTexture(new Uint16Array(tw * th * 4), tw, th, THREE.RGBAFormat, THREE.HalfFloatType);
  table.minFilter = table.magFilter = THREE.LinearFilter;

  const uniforms: EngineUniforms = {
    uTime: { value: 0 }, uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunColor: { value: new THREE.Color() }, uSkyColor: { value: new THREE.Color() },
    uDusk: { value: 0 }, uAirLoss: { value: new THREE.Vector3() }, tAir: { value: table },
  };
  const own: Uniforms = {
    uCover: { value: 0 }, uJitter: { value: 0 }, uSunLow: { value: new THREE.Color() }, uSunHigh: { value: new THREE.Color() }, uSunDisc: { value: new THREE.Color() },
    tNoise: { value: null }, tCloudMap: { value: null }, tCloud: { value: null }, uFloor: { value: -1 },
    uAirLoss: { value: new THREE.Vector3() },                            // 空と雲に使う分。物の霞だけを弱めても（setAir）、雲は描き変わらない
  };
  const all = { ...uniforms, ...own };

  const board = new THREE.PlaneGeometry(2, 2);
  const paint = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, depthWrite: false, uniforms: all, vertexShader: BACKDROP_VERTEX, fragmentShader: backdropFragment(clouds) });
  const backdrop = new THREE.Mesh(board, paint);
  backdrop.name = "sky";
  backdrop.frustumCulled = false;
  backdrop.renderOrder = 1000;                                          // 不透明な物の最後に描き、隠れる所を塗らずに済ませる

  const made = clouds ? cloudParts(width, height, detail.clouds, all) : null;
  let environment: ReturnType<THREE.PMREMGenerator["fromEquirectangular"]> | null = null;

  let current = "", tile = 0, sharp = -1, clock = 0;                    // sharp は、細かく描き直した区画の数。-1 は、まだ1度も描いていないとき
  let mist = 1;                                                         // 物にかかる霞の強さ（setAir）
  function drawTile(index: number, amount: number, last: boolean) {
    const { panorama: target } = made!.targets, pass = made!.passes.panorama, w = width / columns, h = height / rows;
    pass.blendAlpha = amount;
    target.scissorTest = true;
    target.scissor.set((index % columns) * w, Math.floor(index / columns) * h, w, h);
    target.texture.generateMipmaps = last;                              // 縮小した画像は、続けて描く分の最後に1回だけ作る
    draw(pass, target);
  }
  function light() {
    draw(made!.passes.surroundings, made!.targets.around);
    environment = made!.prefilter.fromEquirectangular(made!.targets.around.texture, environment);
  }

  return {
    uniforms, backdrop,
    get environment() { return environment?.texture ?? null; },
    /** 空の画像の横幅（画素）。0 なら、雲の画像が無い */
    width,
    /** 天気が変わったときに、空と光をまとめて作り直す。変わっていなければ false */
    setWeather(weather: Weather): boolean {
      const { sun, azimuth, cover, haze } = weather, key = [sun, azimuth, cover, haze].join();
      if (key === current) return false;
      const air = computeAir(weather), half = table.image.data as Uint16Array, toHalf = THREE.DataUtils.toHalfFloat;
      for (let i = 0; i < tw * th; i++) for (let k = 0; k < 4; k++) half[i * 4 + k] = toHalf(k < 3 ? Math.min(air.sky[i * 3 + k], 600) : 1);
      table.needsUpdate = true;
      uniforms.uSunDir.value.set(...sunDirection(weather));
      uniforms.uSunColor.value.setRGB(...air.sun);
      uniforms.uSkyColor.value.setRGB(...air.ambient);
      own.uAirLoss.value.set(...air.loss);
      this.setAir(mist);
      uniforms.uDusk.value = 1 - THREE.MathUtils.smoothstep(sun, 2, 12);
      own.uCover.value = cover;
      own.uSunLow.value.setRGB(...air.sunAt2km);
      own.uSunHigh.value.setRGB(...air.sunAt8km);
      own.uSunDisc.value.setRGB(...air.sun).multiplyScalar(60);
      if (made) {
        if (!current) made.bake(draw);
        if (sharp < 0) {                                                // 始めの1枚は、すべての区画を細かく描く
          for (let i = 0; i < tiles; i++) drawTile(i, 1, i === tiles - 1);
          sharp = tiles;
        } else {                                                        // 途中で変わったら、粗い絵ですぐに置き換え、続くコマで1区画ずつ細かくする
          made.passes.panorama.blendAlpha = 1;
          draw(made.passes.panorama, made.targets.rough);
          made.targets.panorama.scissorTest = false;
          made.targets.panorama.texture.generateMipmaps = true;
          draw(made.passes.grow, made.targets.panorama);
          sharp = tile = 0;
        }
        light();
      }
      current = key;
      return true;
    },
    /** 物にかかる霞の強さ（0〜1）。1 で、天気から計算した濃さ */
    setAir(v: number) { mist = v; uniforms.uAirLoss.value.copy(own.uAirLoss.value).multiplyScalar(v); },
    /** ためた画像が失われたとき、次の setWeather で始めから描き直させる */
    reset() { current = ""; sharp = -1; tile = 0; },
    /** 雲を少しずつ描き進める。moving が false（動きを減らす設定など）でも、粗い絵は細かくし終える */
    update(time: number, moving: boolean) {
      if (!made || !current) return;
      if (sharp >= tiles && !moving) return;
      if (sharp >= tiles && time - clock < 0.15 && time >= clock) return;   // 流れる雲は遅いので、毎コマは描かない
      clock = time;
      own.uJitter.value = (own.uJitter.value + 0.61803399) % 1;
      drawTile(tile, sharp < tiles ? 1 : 0.35, true);
      tile = (tile + 1) % tiles;
      if (++sharp === tiles) light();
    },
    /** 空を塗る下の端を、カメラから見た地平線の少し下に合わせる。平らな海の果ては地平線より下に見えるので、2700m の高さから見てもすき間が空かない幅にする */
    aim(camera: THREE.PerspectiveCamera) {
      const e = camera.matrixWorld.elements, p = camera.projectionMatrix.elements;
      const level = Math.abs(e[1]) < 1e-3 && e[5] > 1e-3;               // カメラが傾いていて、地平線が画面で水平にならないときは、全体を塗る
      own.uFloor.value = level ? THREE.MathUtils.clamp(e[9] / e[5] * p[5] - p[9] - 0.08, -1, 1) : -1;
    },
    dispose() {
      environment?.dispose();
      environment = null;
      made?.dispose();
      [table, board, paint].forEach((item) => item.dispose());
    },
  };

  /** 雲のある段だけが持つ、画像と計算 */
  function cloudParts(w: number, h: number, map: number, shared: Uniforms) {
    const targets = {
      clouds: hdrTarget(map, map, { wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping }),
      rough: hdrTarget(w / 4, h / 4, { wrapS: THREE.RepeatWrapping }),
      panorama: hdrTarget(w, h, { wrapS: THREE.RepeatWrapping, minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true }),
      around: hdrTarget(512, 256),
    };
    const noise = new THREE.WebGL3DRenderTarget(NOISE_SIZE, NOISE_SIZE, NOISE_SIZE, { depthBuffer: false });
    Object.assign(noise.texture, { minFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, wrapR: THREE.RepeatWrapping });
    const passes = {
      noise: makePass(HASH_GLSL + NOISE, { uZ: { value: 0 } }),
      clouds: makePass(HASH_GLSL + CLOUD_MAP, shared),
      grow: makePass(`${SMOOTH_GLSL}uniform sampler2D tRough; in vec2 vUv; out vec4 o; void main() { o = smoothSample(tRough, vUv); }`, { tRough: { value: targets.rough.texture } }),
      // 新しい絵を、前の絵に少しずつ混ぜる（blendAlpha が混ぜる割合）
      panorama: makePass(SKY_GLSL + PANORAMA, shared, {
        defines: { STEPS: w > 2000 ? 260 : 160 },
        transparent: true, blending: THREE.CustomBlending, blendAlpha: 1,
        blendSrc: THREE.ConstantAlphaFactor, blendDst: THREE.OneMinusConstantAlphaFactor,
        blendSrcAlpha: THREE.ConstantAlphaFactor, blendDstAlpha: THREE.OneMinusConstantAlphaFactor,
      }),
      surroundings: makePass(skyGlsl(true) + SURROUNDINGS, shared),
    };
    const prefilter = new THREE.PMREMGenerator(gl);
    return {
      targets, passes, prefilter,
      /** 天気によらない下ごしらえ。最初に1回だけ */
      bake(paintInto: Drawer["draw"]) {
        for (let z = 0; z < NOISE_SIZE; z++) {
          passes.noise.uniforms.uZ.value = (z + 0.5) / NOISE_SIZE;
          paintInto(passes.noise, noise, z);
        }
        shared.tNoise.value = noise.texture;
        paintInto(passes.clouds, targets.clouds);
        shared.tCloudMap.value = targets.clouds.texture;
        shared.tCloud.value = targets.panorama.texture;
      },
      dispose() {
        [...Object.values(targets), noise, ...Object.values(passes), prefilter].forEach((item) => item.dispose());
      },
    };
  }
}
