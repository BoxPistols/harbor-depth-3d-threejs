// 海底：実測の水深（1m 格子）を、縦だけ強調した起伏にして描く。色は砂のまま・水深の段階・必要水深との差の3通り。
// 年数ぶんの堆積と、しゅんせつで掘ったあとの形も、ここで高さに足し引きする（計算は src/site/ と同じ式）
import * as THREE from "three";
import { SeaKind, type GridMeta } from "../../site/types";
import { patch } from "../engine/patch";
import type { Tier } from "../engine/types";

/** 色の付け方。real は砂の色のまま（本物の見え方）、depth は水深の色、need は必要水深との差 */
export type SeabedColor = "real" | "depth" | "need";
export const MODE: Record<SeabedColor, number> = { real: 0, depth: 1, need: 2 };

export interface SeabedInput {
  meta: GridMeta;
  /** 海底の高さ（m。海面より下が負） */
  height: Float32Array;
  /** 升の種類（SeaKind） */
  kind: Uint8Array;
}

export interface SeabedStyle {
  /** 浅い → 深いの色（リニア）。MAX_DEPTH まで等間隔に並べる */
  ramp: THREE.Color[];
  danger: THREE.Color;
  caution: THREE.Color;
  safe: THREE.Color;
  /** 測っていない海 */
  unknown: THREE.Color;
  line: THREE.Color;
  clay: THREE.Color;
  mesh: THREE.Color;
  /** 色で水深を読ませるときに、起伏の陰影を付ける光の向き（長さ1） */
  relief: readonly [number, number, number];
}

/** 区画と堆積の場。どちらも海底の格子と同じ範囲を覆う */
export interface SeabedZones {
  /** 海底と同じ並びの、区画の番号。0 は区画の外、1 から順に区画 */
  index: Uint8Array;
  /** 粗い升（field）の数 */
  cols: number;
  rows: number;
  /** 1年に浅くなる量（m） */
  rate: Float32Array;
  /** 区画の縁から内側へ入った距離（m）。外は 0 */
  edge: Float32Array;
}

/** 濁りの少ない水で、光が 1m 進むごとに減る強さ（赤・緑・青）。澄んだ外海のおよその値で、「潜る」の外海と同じ。福田で測ったものではない */
export const CLEAN_LOSS = [0.32, 0.075, 0.06] as const;
/** 光が海面から底へ届き、目のある海面まで戻る道のり（深さに対する倍率）。日差しも視線も、水の中では縦に近づく */
export const THERE_AND_BACK = 2.2;
/** 色の段階のいちばん深い側（m） */
export const MAX_DEPTH = 10;
/** 区画の数の上限（番号 0 の「区画の外」を含む） */
export const MAX_ZONES = 16;

export interface SeabedState {
  /** 色の付け方。0＝砂、1＝水深、2＝必要水深との差。間の値は混ぜる */
  mode: number;
  exag: number;
  years: number;
  contours: number;
  /** 区画ごとの必要水深（m）。0 は判定しない */
  needs: number[];
  /** 区画ごとの、しゅんせつの進み（0〜1） */
  digs: number[];
  /** 明るくする区画の番号 */
  focus: number;
  /** 砂の色の代わりに、形だけを見せる粘土にする割合（0〜1） */
  clay: number;
  /** 描いている網の目の線の濃さ（0〜1） */
  mesh: number;
  /** 上の水を、濁りの少ない水として見せる割合（0〜1）。光が海底まで届いて戻る間に、赤から先に消える */
  clean: number;
}

/** 段ごとの、描く網の目の大きさ（m） */
export const SPACING: Record<Tier, number> = { high: 2.5, medium: 4, low: 8 };

export interface Seabed {
  object: THREE.Mesh;
  material: THREE.MeshStandardMaterial;
  /** 海面の計算にも使う、海底の高さ（R）と置き方 */
  texture: THREE.DataTexture;
  rect: [number, number, number, number];
  set(o: Partial<SeabedState>): void;
  setStyle(s: SeabedStyle): void;
  setZones(z: SeabedZones): void;
  dispose(): void;
}

const HALF_ONE = THREE.DataUtils.toHalfFloat(1);

/** 等深線を引くための、ならした高さ。測量の細かいばらつき（±10cm ほど）で線がちぎれないようにする */
function smoothed(h: Float32Array, cols: number, rows: number, r = 3): Float32Array {
  const a = new Float32Array(h), b = new Float32Array(h.length);
  const line = (src: Float32Array, dst: Float32Array, from: number, step: number, n: number) => {
    let sum = 0;
    const at = (i: number) => src[from + Math.min(n - 1, Math.max(0, i)) * step];
    for (let i = -r; i <= r; i++) sum += at(i);
    for (let i = 0; i < n; i++) { dst[from + i * step] = sum / (2 * r + 1); sum += at(i + r + 1) - at(i - r); }
  };
  for (let pass = 0; pass < 2; pass++) {
    for (let y = 0; y < rows; y++) line(a, b, y * cols, 1, cols);
    for (let x = 0; x < cols; x++) line(b, a, x, cols, rows);
  }
  return a;
}

const GLSL_NOISE = `
float bedHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float bedNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(bedHash(i), bedHash(i + vec2(1, 0)), f.x), mix(bedHash(i + vec2(0, 1)), bedHash(i + vec2(1, 1)), f.x), f.y); }`;

const linear = (t: THREE.DataTexture) => { t.minFilter = t.magFilter = THREE.LinearFilter; t.generateMipmaps = false; t.needsUpdate = true; return t; };

/**
 * 海底を作る。spacing は描く網の目の大きさ（m）。
 * fine にすると、陰影の向きを画素ごとに 1m 格子から求める（網の目が粗くても、しゅんせつの溝や砂の筋が見える）
 */
export function createSeabed(input: SeabedInput, spacing: number, fine: boolean, toneInverse: string): Seabed {
  const { meta, height, kind } = input;
  const smooth = smoothed(height, meta.cols, meta.rows);
  const half = new Uint16Array(height.length * 4), toHalf = THREE.DataUtils.toHalfFloat;
  for (let i = 0; i < height.length; i++) {
    half[i * 4] = toHalf(height[i]);
    half[i * 4 + 1] = kind[i] === SeaKind.measured || kind[i] === SeaKind.filled ? HALF_ONE : 0;
    half[i * 4 + 2] = toHalf(smooth[i]);
    half[i * 4 + 3] = kind[i] === SeaKind.land ? 0 : HALF_ONE;
  }
  const texture = linear(new THREE.DataTexture(half, meta.cols, meta.rows, THREE.RGBAFormat, THREE.HalfFloatType));
  const W = meta.cols * meta.step, D = meta.rows * meta.step;
  const rect: [number, number, number, number] = [meta.x0, meta.z0, W, D];

  const nx = Math.round(W / spacing), nz = Math.round(D / spacing);
  const geometry = new THREE.PlaneGeometry(W, D, nx, nz).rotateX(-Math.PI / 2).translate(meta.x0 + W / 2, 0, meta.z0 + D / 2);
  // 高さは頂点シェーダで付けるので、見える範囲の判定用の球はこちらで決める
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(meta.x0 + W / 2, 0, meta.z0 + D / 2), Math.hypot(W, D) / 2 + 200);

  let field = linear(new THREE.DataTexture(new Uint16Array(2), 1, 1, THREE.RGFormat, THREE.HalfFloatType));
  let zone = new THREE.DataTexture(new Uint8Array(1), 1, 1, THREE.RedFormat);
  zone.needsUpdate = true;
  const u = {
    uBed: { value: texture }, uField: { value: field }, uZone: { value: zone },
    uRect: { value: new THREE.Vector4(...rect) },
    uStep: { value: meta.step }, uExag: { value: 5 }, uYears: { value: 0 },
    uMode: { value: 1 }, uContours: { value: 1 }, uFocus: { value: -1 },
    uNeeds: { value: new Array<number>(MAX_ZONES).fill(0) }, uDigs: { value: new Array<number>(MAX_ZONES).fill(0) },
    uRamp: { value: Array.from({ length: 6 }, () => new THREE.Color()) },
    uDanger: { value: new THREE.Color() }, uCaution: { value: new THREE.Color() }, uSafe: { value: new THREE.Color() },
    uUnknown: { value: new THREE.Color() }, uLine: { value: new THREE.Color() },
    uClay: { value: 0 }, uClayColor: { value: new THREE.Color() }, uClean: { value: 0 }, uRelief: { value: new THREE.Vector3(0, 1, 0) }, uMesh: { value: 0 }, uMeshColor: { value: new THREE.Color() }, uCell: { value: new THREE.Vector2(W / nx, D / nz) },
  };
  const COMMON = `
uniform sampler2D uBed, uField, uZone; uniform vec4 uRect; uniform float uStep, uExag, uYears, uNeeds[${MAX_ZONES}], uDigs[${MAX_ZONES}];
vec2 bedUv(vec2 p) { return (p - uRect.xy) / uRect.zw; }
int bedZone(vec2 uv) { return int(texture2D(uZone, uv).r * 255. + .5); }
// しゅんせつと年数ぶんの堆積を反映した海底の高さ（m）
float bedHeight(vec2 p) {
  vec2 uv = bedUv(p); float h = texture2D(uBed, uv).r;
  vec2 f = texture2D(uField, uv).rg; int id = bedZone(uv);
  if (h < -.3) h = min(h + f.r * uYears, -.3);
  // 掘る：その年の海底から、必要水深＋余掘り 0.5m まで（断面図・土量と同じ順）。区画の縁は 1:2 の斜面で残す
  return uDigs[id] > 0. ? mix(h, min(h, max(-uNeeds[id] - .5, h - f.g * .5)), uDigs[id]) : h;
}
float bedY(float h) { return h < 0. ? h * uExag : h; }`;
  const material = patch(new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0 }), fine ? "seabed-fine" : "seabed", (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader
      .replace("#include <common>", `#include <common>${COMMON}\nvarying vec2 vBed;`)
      .replace("#include <beginnormal_vertex>", `vec2 bp = position.xz; float bh = bedHeight(bp), be = uStep * 1.5;
vec3 objectNormal = normalize(vec3(bedY(bedHeight(bp - vec2(be, 0.))) - bedY(bedHeight(bp + vec2(be, 0.))), 2. * be, bedY(bedHeight(bp - vec2(0., be))) - bedY(bedHeight(bp + vec2(0., be)))));`)
      .replace("#include <begin_vertex>", "vec3 transformed = vec3(position.x, bedY(bh) - .02, position.z); vBed = position.xz;");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>${COMMON}${GLSL_NOISE}
varying vec2 vBed;
uniform float uMode, uContours, uFocus, uClay, uMesh, uClean; uniform vec2 uCell; uniform vec3 uRamp[6], uDanger, uCaution, uSafe, uUnknown, uLine, uClayColor, uMeshColor, uRelief;
${toneInverse}
vec3 depthColor(float d) {
  float t = clamp(d / ${MAX_DEPTH.toFixed(1)}, 0., 1.) * 5.; int i = int(min(t, 4.));
  return mix(uRamp[i], uRamp[i + 1], t - float(i));
}
// 等深線。太さは画面でおよそ width 画素に保つ
float contour(float d, float every, float width) {
  float v = d / every, w = fwidth(v) * width;
  return (1. - smoothstep(w * .5, w * 1.2, abs(fract(v - .5) - .5))) * (1. - smoothstep(.25, .6, w));
}
// 網の目の線。細い線が三角形の辺で、10目ごとに太くする。遠くて詰まる所では、細い線から消していく
float meshLines(vec2 p) {
  vec2 v = (p - uRect.xy) / uCell; float across = v.x + v.y;
  float edges = max(contour(v.x, 1., 1.), contour(v.y, 1., 1.)), slant = contour(across, 1., .8);
  return max(max(edges * .62, slant * .34), max(contour(v.x, 10., 1.3), contour(v.y, 10., 1.3)));
}`)
      .replace("#include <map_fragment>", `
{
  vec2 q = vBed, uv = bedUv(q); vec4 raw = texture2D(uBed, uv);
  float h = bedHeight(q), deep = max(-h, 0.), seen = smoothstep(.35, .65, raw.g);
  // 砂：波でできた細かい筋と、泥のむら
  float mud = bedNoise(q * .021) * .6 + bedNoise(q * .07) * .4;
  float fine = bedNoise(q * .9) * .5 + bedNoise(q * 3.7) * .5;
  vec3 c = mix(vec3(.30, .265, .195), vec3(.17, .16, .125), smoothstep(.35, .75, mud)) * (.82 + .36 * fine);
  // 濁りの少ない水：底へ届いて戻る光は、深いほど赤から先に消え、緑と青が残る
  c *= mix(vec3(1.), exp(-vec3(${CLEAN_LOSS.join(", ")}) * ${THERE_AND_BACK} * deep), uClean);
  if (uClay > 0.) {
    // 粘土：陸や防波堤のきわほど暗くして、海底との境を読めるようにする
    float walled = 0.;
    for (int i = 0; i < 14; i++) { float turn = float(i) * 2.4; walled += 1. - texture2D(uBed, uv + vec2(cos(turn), sin(turn)) * (1. + float(i)) / uRect.zw).a; }
    c = mix(c, uClayColor * (1. - .55 * smoothstep(0., .6, walled / 14.)), uClay);
  }
  if (uMode > 0.) {
    int id = bedZone(uv); float need = uNeeds[id];
    vec3 told = depthColor(deep);
    if (uMode > 1. && need > 0.) {
      // 足りない所ほど濃い赤、1年のうちに足りなくなる所は橙、ほかは青
      float over = deep - need, rate = texture2D(uField, uv).r;
      vec3 judged = over < 0. ? mix(uDanger, uDanger * vec3(.62, .5, .56), clamp(-over / 2.5, 0., 1.)) : over < rate ? uCaution : mix(uSafe, uSafe * .7, clamp(over / 3., 0., 1.));
      told = mix(told, judged, uMode - 1.);
    }
    // 測っていない所は、色を付けず斜線で示す
    float stripe = smoothstep(.42, .5, abs(fract((q.x + q.y) / 22.) - .5));
    told = mix(uUnknown * (.62 + .2 * stripe), told, seen);
    float even = max(-raw.b - (h - raw.r), 0.);
    float bold = contour(even, 5., 1.6), thin = contour(even, 1., 1.);
    told = mix(told, uLine, max(bold * .85, thin * .5) * seen * uContours);
    if (float(id) == uFocus) told = mix(told, uLine, .1);
    c = mix(c, told, min(uMode, 1.));
  }
  diffuseColor.rgb = c;
}`)
      .replace("#include <normal_fragment_begin>", `#include <normal_fragment_begin>${fine ? `
{
  vec2 e = vec2(uStep, 0.);
  #define BED(o) bedY(bedHeight(vBed + (o)))
  vec3 n = normalize(vec3(BED(-e) - BED(e), 2. * uStep, BED(-e.yx) - BED(e.yx)));
  normal = normalize((viewMatrix * vec4(n, 0.)).xyz);
}` : ""}`)
      .replace("#include <opaque_fragment>", `
if (uMode > 0.) {
  // 色で水深を読ませる表示：光の計算は起伏の陰影だけに使い、色は凡例と同じ明るさにそろえる
  vec3 up = normalize((viewMatrix * vec4(0., 1., 0., 0.)).xyz);
  vec3 toLight = normalize((viewMatrix * vec4(uRelief, 0.)).xyz);
  float flatLit = max(dot(up, toLight), .15), lit = max(dot(normal, toLight), 0.), shade = clamp(.45 + .55 * lit / flatLit, .35, 1.28);
  outgoingLight = mix(outgoingLight, toneInverse(min(diffuseColor.rgb * shade, vec3(.98))), min(uMode, 1.));
}
outgoingLight = mix(outgoingLight, toneInverse(uMeshColor), meshLines(vBed) * uMesh);
#include <opaque_fragment>`);
  });
  const object = new THREE.Mesh(geometry, material);
  object.name = "seabed";
  object.receiveShadow = true;

  return {
    object, material, texture, rect,
    set(o) {
      if (o.mode !== undefined) u.uMode.value = o.mode;
      if (o.exag !== undefined) u.uExag.value = o.exag;
      if (o.years !== undefined) u.uYears.value = o.years;
      if (o.contours !== undefined) u.uContours.value = o.contours;
      if (o.focus !== undefined) u.uFocus.value = o.focus;
      if (o.clay !== undefined) u.uClay.value = o.clay;
      if (o.mesh !== undefined) u.uMesh.value = o.mesh;
      if (o.clean !== undefined) u.uClean.value = o.clean;
      if (o.needs) o.needs.forEach((v, i) => { u.uNeeds.value[i] = v; });
      if (o.digs) o.digs.forEach((v, i) => { u.uDigs.value[i] = v; });
    },
    setStyle(s) {
      s.ramp.forEach((c, i) => u.uRamp.value[i].copy(c));
      u.uDanger.value.copy(s.danger); u.uCaution.value.copy(s.caution); u.uSafe.value.copy(s.safe);
      u.uUnknown.value.copy(s.unknown); u.uLine.value.copy(s.line); u.uClayColor.value.copy(s.clay); u.uMeshColor.value.copy(s.mesh);
      u.uRelief.value.set(...s.relief);
    },
    setZones({ cols, rows, index, rate, edge }) {
      field.dispose(); zone.dispose();
      const f = new Uint16Array(cols * rows * 2);
      for (let i = 0; i < rate.length; i++) { f[i * 2] = toHalf(rate[i]); f[i * 2 + 1] = toHalf(edge[i]); }
      field = u.uField.value = linear(new THREE.DataTexture(f, cols, rows, THREE.RGFormat, THREE.HalfFloatType));
      zone = u.uZone.value = new THREE.DataTexture(new Uint8Array(index), meta.cols, meta.rows, THREE.RedFormat);
      zone.unpackAlignment = 1;
      zone.needsUpdate = true;
    },
    dispose() { geometry.dispose(); material.dispose(); texture.dispose(); field.dispose(); zone.dispose(); },
  };
}
