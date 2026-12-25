// 青の洞窟の光の届き方。前もって計算した、点ごとの明るさと光の来る向き（light.ts）を3次元の画像で引く。
// 視線に沿って水が散らす光を足し合わせるので、口の外の明るい水がにじみ、奥の岩が影の形になって浮かぶ
import type { Lighting } from "../optics";
import { SUNMAP_GLSL } from "../sunmap";
import { CRACK, CRACK_MAP } from "./shape";

export const CAVE_LIGHT: Lighting = {
  point: /* glsl */ `
${SUNMAP_GLSL}
uniform sampler3D uField, uRockField;
uniform vec3 uFieldMin, uFieldSpan, uRockMin, uRockSpan, uMouth;
uniform sampler2D uCrack;
uniform vec3 uShaft;
// 点pの明るさ：光の来る向き（x・y・z）と、全方向の平均
vec4 fieldAt(vec3 p) { return texture(uField, (p - uFieldMin) / uFieldSpan); }
// 海面から点pまで、光が水の中を通ってきた道のおよその長さ（m）。奥ほど長く、青くなる
float lightPath(vec3 p) {
  float inside = min(5.0 + distance(p, uMouth) * 0.7, 2.0 + distance(p, vec3(${CRACK.x.toFixed(2)}, 0.0, ${CRACK.z.toFixed(2)})) * 0.9);
  return mix(max(-p.y, 0.0), inside, smoothstep(0.0, 5.0, uMouth.z + 1.5 - p.z));
}
vec3 ambientLight(vec3 p, vec3 n) {
  vec4 f = fieldAt(p + n * 0.6);
  // 光の来る向きがそろっているほど、そちらを向いた面だけが明るくなる
  float m = max(f.w, 1e-4), r = min(length(f.xyz) / m, 0.98), q = 0.5 + 0.5 * dot(f.xyz, n) / (r * m + 1e-5);
  // 裏を向いた面も、岩どうしの照り返しで真っ黒にはならない
  float a = max((1.0 - r) / (1.0 + r), 0.2);
  return uSkyZenith * 1.25 * m * (a + (1.0 - a) * (2.0 + 2.0 * r) * pow(max(q, 0.0), 1.0 + 2.0 * r)) * exp(-uKd * lightPath(p));
}`,
  ray: /* glsl */ `
float sunSoft(vec3 p, vec3 n) { return sunSoft(p, n, 2.2); }
// 口の外の水か（0〜1）
float outer(vec3 p) { return smoothstep(uMouth.z - 4.0, uMouth.z + 3.0, p.z); }
// 点oから向きvへ距離sまでの、割れ目から差す日の柱が散らす光。柱を通る区間だけを細かく取り、間隔に合わせてぼかした絵を引くので、
// 点の数が少なくても、点々や段が出ない
vec3 shaftLight(vec3 o, vec3 v, float s) {
  // 柱の中の点は、日差しをさかのぼると、海面の円（uShaft：中心と半径）の中に着く。視線を海面へ写した線が、円を通る区間を求める
  vec2 q = surfaceOf(o), d = v.xz - uSunRefr.xz / uSunRefr.y * v.y, a = q - uShaft.xy;
  float bb = max(dot(d, d), 1e-5), ab = dot(a, d), in2 = ab * ab - bb * (dot(a, a) - uShaft.z * uShaft.z);
  if (in2 <= 0.0) return vec3(0.0);
  float from = max((-ab - sqrt(in2)) / bb, 0.0), to = min((-ab + sqrt(in2)) / bb, min(s, 40.0));
  if (to <= from) return vec3(0.0);
  float gap = (to - from) / float(SHAFT_STEPS), wide = gap * length(d);
  float soft = max(log2(wide * ${(CRACK_MAP.size / CRACK_MAP.half / 2).toFixed(2)}), 1.0), blur = max(log2(wide / 0.3), 0.0);
  vec3 sum = vec3(0.0);
  for (int i = 0; i < SHAFT_STEPS; i++) {
    float t = from + gap * (float(i) + 0.5), depth = max(-o.y - v.y * t, 0.0);
    vec2 at = q + d * t;
    float lit = textureLod(uCrack, (at - vec2(${CRACK.x.toFixed(2)}, ${CRACK.z.toFixed(2)})) / ${(CRACK_MAP.half * 2).toFixed(1)} + 0.5, soft).r;
#ifndef DIVE_LOW
    lit *= beamAt(at, blur);
#endif
    sum += lit * exp(-uKd * depth * 1.2 - uC * t);
  }
  float toward = max(dot(v, -uSunRefr), 0.0);
  // 暗さに慣れた目には、外の筋より強く見える
  return sum * gap * 6.0 * (0.16 + 0.9 * toward * toward);
}
// 点pの水が、目の方へ散らす光（割れ目から差す日の柱は除く。shaftLightで足す）。水の粒は光を前へ散らすので、光の来る方を見るほど明るい
vec3 glowAt(vec3 p, vec3 v) {
  vec4 f = fieldAt(p);
  // 面の明るさほどには持ち上げない（LIFTをほとんど戻す）。奥の水まで光ると、岩の影が霞んでしまう
  f *= pow(max(f.w, 1e-4), 0.8);
  vec3 light = max(f.w + 1.9 * dot(f.xyz, v), 0.15 * f.w) * exp(-uKd * lightPath(p));
  // 外の水は、海面の方ほど白っぽく明るい。下を向くほど、光は深い水を遠回りしてから目に届くので、濃い青へ落ちる
  light *= mix(vec3(1.0), mix(vec3(0.3, 0.34, 0.45), vec3(6.0, 2.3, 1.35), smoothstep(-0.16, 0.42, v.y)), outer(p));
  float toward = max(dot(v, -uSunRefr), 0.0);
#ifdef DIVE_LOW
  float beam = 1.0;   // 取る点が少ないと、筋の濃淡がざらつきになる
#else
  float beam = beamAt(surfaceOf(p));
#endif
  return light + step(uShaft.z, distance(surfaceOf(p), uShaft.xy)) * sunOpen(p) * beam * mix(4.5, 1.0, outer(p)) * (0.16 + 0.9 * toward * toward) * exp(-uKd * max(-p.y, 0.0) * 1.2);
}
vec3 waterLight(vec3 v, float s) {
  float reach = min(s, 36.0), last = 0.0;
  vec3 sum = vec3(0.0);
  // 近くを細かく、遠くを粗く
  for (int i = 0; i < RAY_STEPS; i++) {
    float u = (float(i) + 1.0) / float(RAY_STEPS), next = reach * u * sqrt(u), t = mix(last, next, RAY_JITTER);
    sum += glowAt(cameraPosition + v * t, v) * exp(-uC * t) * (next - last);
    last = next;
  }
  sum = (sum + shaftLight(cameraPosition, v, s)) * uWater * SCATTER * uC;
  return s > reach ? sum + inscatter(max(-cameraPosition.y - v.y * reach, 0.0), v, s - reach) * exp(-uC * reach) : sum;
}
// 岩に当たるまで進む。当たらなければ-1。
// 岩をかすめて進む向きでは、少しずつしか進めないまま回数を使い切る。すぐ近くに岩があるので、当たったものとして扱う
float toRock(vec3 p, vec3 v, float far) {
  float t = 0.3;
  for (int i = 0; i < ROCK_STEPS; i++) {
    float d = texture(uRockField, (p + v * t - uRockMin) / uRockSpan).r;
    if (d < 0.08) return t;
    t += max(d * 0.9, 0.15);
    if (t > far) return -1.0;
  }
  return t;
}
vec3 mirrorLight(vec3 p, vec3 r) {
  float t = toRock(p, r, 45.0), s = t < 0.0 ? 45.0 : t;
  vec3 sum = vec3(0.0);
  for (int i = 0; i < 5; i++) {
    float u = (float(i) + 0.5) * 0.2, at = s * u * u;
    sum += glowAt(p + r * at, r) * exp(-uC * at) * 0.4 * u * s;
  }
  sum = (sum + shaftLight(p, r, s)) * uWater * SCATTER * uC;
  vec3 end = p + r * s;
  return sum + (t < 0.0 ? inscatter(max(-end.y, 0.0), r, 60.0) : vec3(0.1) * ambientLight(end, -r)) * exp(-uC * s);
}
vec3 aboveLight(vec3 p, vec3 r) {
  // 外の海と、天井の割れ目の向こうには、空が見える。洞窟の中では、水から漏れた青い光が、ゆれながら天井を照らす
  vec2 gap = (p + r * (4.6 / max(r.y, 0.05))).xz - vec2(${CRACK.x.toFixed(2)}, ${CRACK.z.toFixed(2)});
  bool open = p.z > uMouth.z || length(vec2(gap.x - 0.5 * gap.y, gap.y) / vec2(${CRACK.rx.toFixed(2)}, ${CRACK.rz.toFixed(2)})) < 1.0;
  float t = open ? toRock(p, r, 9.0) : max(toRock(p, r, 12.0), 0.5);
  if (t < 0.0) {
    float toSun = max(dot(r, uSunDir), 0.0);
    return mix(uSkyHorizon, uSkyZenith, pow(max(r.y, 0.0), 0.6)) * 1.15 + uSunColor * (pow(toSun, 900.0) * 30.0 + pow(toSun, 40.0) * 1.1);
  }
  vec3 q = p + r * t;
  float web = textureLod(uCausticMap, q.xz / 5.0 + uTime * 0.01, 2.2).g * 6.0;
  vec3 below = vec3(q.x, -0.8, q.z);
  return vec3(0.85, 0.83, 0.75) * uSkyZenith * fieldAt(below).w * (0.35 + 0.65 * web) * exp(-uKd * lightPath(below)) / (1.0 + 0.12 * t * t);
}`,
};
