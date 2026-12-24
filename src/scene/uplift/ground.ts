// 地震の隆起の地面：高さの画像から起伏を作り、地震前と地震後の空中写真を貼る。
// 高さは「地震前の高さ + 断層モデルの変位 × 進み」を頂点と画素で計算するので、動かしている間も形を作り直さない
import * as THREE from "three";
import { uplift as U } from "../../design/tokens";
import { threeColor } from "../../design/three";
import { AROUND, GRID, type Terrain } from "../../domain/uplift/noto";
import type { Engine, Tier } from "../engine";
import { makePass, type Drawer } from "../engine/passes";
import { patch } from "../engine/patch";
import { TONE_GLSL } from "../engine/tone";
import type { UpliftData, UpliftPhotos, Wall } from "./load";

/** 色を付ける隆起の量の幅（m）。この範囲はおよそ3〜4.5m隆起したので、差が見えるよう2mから色を付ける */
export const UP_MIN = 2;
export const UP_MAX = 4.5;

/** 段ごとの細かさ：網の目の大きさと、漁港のまわりだけの目の大きさ（m）、外側で目を広げていく割合、日陰の画像の一辺 */
const DETAIL: Record<Tier, { spacing: number; port: number; grow: number; shade: number }> = {
  high: { spacing: 5, port: 2.5, grow: 1.12, shade: 1536 }, medium: { spacing: 8, port: 3, grow: 1.16, shade: 768 }, low: { spacing: 14, port: 5, grow: 1.25, shade: 256 },
};
/** 漁港のまわり（西・東と、北・南の端。m）。幅 10m ほどの防波堤の形が崩れないように、網の目を細かくする */
const PORT_X = [180, 580] as const, PORT_Z = [-780, -280] as const;
/** 写真を貼る範囲（西・北・東・南の端。m）。tools/noto/photo.py の PHOTO と同じ */
const PHOTO = [(136.7125 - (GRID.bbox.west + GRID.bbox.east) / 2) / (GRID.bbox.east - GRID.bbox.west) * GRID.widthM, -GRID.heightM / 2, GRID.widthM / 2, GRID.heightM / 2];
/** 細かい網を置く西の端（m）。これより西は、隆起しても海の下 */
const FINE_WEST = -260;
const CELL = GRID.widthM / (GRID.cols - 1);
/** 高さの画像が覆う範囲：西の端・北の端・幅・奥行（m）。画素の中心が格子の点にあたる */
const RECT: [number, number, number, number] = [-GRID.widthM / 2 - CELL / 2, -GRID.heightM / 2 - CELL / 2, CELL * GRID.cols, CELL * GRID.rows];

const glsl = (v: readonly number[]) => v.map((x) => x.toFixed(3)).join(", ");

/** 地面の高さを引く GLSL。頂点・画素・日陰の計算で同じ物を使う */
const HEIGHT = /* glsl */ `
  uniform highp sampler2D tBed, tAround, tCover; uniform float uRise, uExag, uUp;
  const vec4 RECT = vec4(${glsl(RECT)});
  vec2 bedUv(vec2 p) { return (p - RECT.xy) / RECT.zw; }
  vec2 aroundUv(vec2 p) { vec2 q = abs(p) / ${AROUND.core.toFixed(1)}; return 0.5 + 0.5 * sign(p) * min(log(q + sqrt(q * q + 1.0)) / ${AROUND.span.toFixed(6)}, 1.0); }
  // 細かい格子の範囲の内側で 1。縁では、まわりの粗い地形へなだらかにつなぐ
  float coreAt(vec2 p) { vec2 e = vec2(${glsl([GRID.widthM / 2, GRID.heightM / 2])}) - abs(p); return smoothstep(8.0, 160.0, min(e.x, e.y)); }
  // x：地震前の高さ、y：断層モデルの変位（m）
  vec2 rawAt(vec2 p, float lod) {
    float core = coreAt(p);
    if (core >= 1.0) return textureLod(tBed, bedUv(p), lod).rg;
    vec2 far = textureLod(tAround, (aroundUv(p) * ${(AROUND.points - 1).toFixed(1)} + 0.5) / ${AROUND.points.toFixed(1)}, 0.0).rg;
    return core > 0.0 ? mix(far, textureLod(tBed, bedUv(p), lod).rg, core) : far;
  }
  // 描く高さ。隆起の強調は、海面より上に出た分だけにかけ、水ぎわの位置は変えない
  float drawn(vec2 raw) {
    float up = raw.y * uRise, after = raw.x + up;
    return uExag * (after + (uUp - 1.0) * up * clamp(after / max(up, 0.001), 0.0, 1.0));
  }
  float coverAt(vec2 p, float lod) { return textureLod(tCover, bedUv(p), lod).r * 127.5 * coreAt(p) * uExag; }
`;

/** 日陰と、空の見える広さ。高さの画像の上で、日差しの向きと8つの向きへ少しずつ進んで調べる */
const SHADE = /* glsl */ `
  in vec2 vUv; out vec4 o; uniform vec3 uSun;
  ${HEIGHT}
  float groundAt(vec2 p, float lod) { return drawn(rawAt(p, lod)); }
  void main() {
    vec2 p = (vUv - 0.5) * vec2(${glsl([GRID.widthM, GRID.heightM])}); float h = groundAt(p, 1.0) + 1.5, lit = 1.0, d = 8.0;
    vec2 dir = normalize(uSun.xz); float rise = uSun.y / length(uSun.xz);
    for (int i = 0; i < 44; i++) {
      lit = min(lit, (h + d * rise - groundAt(p + dir * d, 2.0)) / (d * 0.03 + 0.5));
      d *= 1.14;
    }
    float open = 0.0;
    for (int i = 0; i < 8; i++) {
      float a = (float(i) + 0.5) * 0.785398, high = 0.0; vec2 way = vec2(cos(a), sin(a)); d = 14.0;
      for (int k = 0; k < 9; k++) { high = max(high, (groundAt(p + way * d, 3.0) - h) / d); d *= 1.6; }
      open += 1.0 / (1.0 + high * high) / 8.0;                               // 地平線の高さから決まる、空の見える割合
    }
    o = vec4(clamp(lit, 0.0, 1.0), open, 0.0, 1.0);
  }`;

const FRAGMENT = /* glsl */ `
  ${HEIGHT}
  varying vec2 vPlace;
  uniform sampler2D tBefore, tAfter, tFarBefore, tFarAfter, tShade; uniform float uMix, uMode, uCoast, uWater; uniform vec3 uUpColor[4], uCoastBefore, uCoastAfter;
  float groundLit = 1.0, groundOpen = 1.0;
  ${TONE_GLSL}
  float grainHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float grain(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(grainHash(i), grainHash(i + vec2(1, 0)), f.x), mix(grainHash(i + vec2(0, 1)), grainHash(i + vec2(1, 1)), f.x), f.y); }
  float grain3(vec3 p) { float i = floor(p.y), f = fract(p.y); return mix(grain(p.xz + i * 17.3), grain(p.xz + (i + 1.0) * 17.3), f * f * (3.0 - 2.0 * f)); }
  vec3 photoAt(sampler2D core, sampler2D far, vec2 p, float k) {
    vec2 a = (p - vec2(${glsl(PHOTO.slice(0, 2))})) / vec2(${glsl([PHOTO[2] - PHOTO[0], PHOTO[3] - PHOTO[1]])}), b = aroundUv(p);
    return mix(texture2D(far, vec2(b.x, 1.0 - b.y)).rgb, texture2D(core, vec2(a.x, 1.0 - a.y)).rgb, k);
  }
  vec3 upliftColor(float up) {
    float t = clamp((up - ${UP_MIN.toFixed(1)}) / ${(UP_MAX - UP_MIN).toFixed(1)}, 0.0, 1.0) * 3.0; int i = int(min(t, 2.0));
    return mix(uUpColor[i], uUpColor[i + 1], t - float(i));
  }
`;

const linear = (t: THREE.DataTexture) => { t.minFilter = t.magFilter = THREE.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true; return t; };
const pair = (a: Float32Array, b: Float32Array, swap: readonly [number, number][] = [], out = new Uint16Array(a.length * 2)) => {
  const half = THREE.DataUtils.toHalfFloat;
  for (let i = 0; i < a.length; i++) { out[i * 2] = half(a[i]); out[i * 2 + 1] = half(b[i]); }
  for (const [cell, from] of swap) out[cell * 2] = out[from * 2];
  return out;
};

/** 網の目盛り。from から to までは等間隔（port の間だけ細かい）で、外側は少しずつ広げて ±reach まで伸ばす */
function ticks(from: number, to: number, port: readonly [number, number], { spacing, port: fine, grow }: { spacing: number; port: number; grow: number }, reach: number) {
  const out = [from];
  for (const [end, step] of [[port[0], spacing], [port[1], fine], [to, spacing]]) {
    const start = out[out.length - 1], n = Math.round((end - start) / step);
    for (let i = 1; i <= n; i++) out.push(start + (end - start) * i / n);
  }
  for (let at = to, step = spacing; at < reach;) { step *= grow; at = Math.min(at + step, reach); out.push(at); }
  for (let at = from, step = spacing; at > -reach;) { step *= grow; at = Math.max(at - step, -reach); out.unshift(at); }
  return out;
}

/** 点が、凸の多角形の中か、縁から margin 以内にあるか */
function near(corners: Wall["at"], x: number, z: number, margin: number) {
  const edges = corners.map((p, i) => [...p, ...corners[(i + 1) % corners.length]]), turn = Math.sign(edges.reduce((sum, [a, b, c, d]) => sum + a * d - b * c, 0));
  return edges.every(([a, b, c, d]) => ((c - a) * (z - b) - (d - b) * (x - a)) / Math.hypot(c - a, d - b) * turn > -margin);
}

/** 防波堤は別の形で描く。その下とまわりは、測った高さに防波堤が混ざっているので、描くときだけ外側のいちばん近い升の高さに替える。[替える升, 使う升] の並び */
function besideWalls(walls: readonly Wall[], margin = 6) {
  const { cols, rows } = GRID, tall = GRID.heightM / (rows - 1), mixed = new Set<number>(), out: [number, number][] = [];
  const spots = (x0: number, x1: number, z0: number, z1: number, visit: (cell: number, x: number, z: number) => void) => {
    for (let j = Math.ceil((z0 + GRID.heightM / 2) / tall); j <= (z1 + GRID.heightM / 2) / tall; j++) for (let i = Math.ceil((x0 + GRID.widthM / 2) / CELL); i <= (x1 + GRID.widthM / 2) / CELL; i++) visit(j * cols + i, i * CELL - GRID.widthM / 2, j * tall - GRID.heightM / 2);
  };
  for (const { at } of walls) {
    const xs = at.map((p) => p[0]), zs = at.map((p) => p[1]);
    spots(Math.min(...xs) - margin, Math.max(...xs) + margin, Math.min(...zs) - margin, Math.max(...zs) + margin, (cell, x, z) => { if (near(at, x, z, margin)) mixed.add(cell); });
  }
  for (const cell of mixed) {
    const i = cell % cols, j = (cell - i) / cols;
    let best = Infinity, from = cell;
    for (let dj = -12; dj <= 12; dj++) for (let di = -12; di <= 12; di++) {
      const other = (j + dj) * cols + i + di, d = di * di + dj * dj;
      if (d < best && !mixed.has(other)) { best = d; from = other; }
    }
    out.push([cell, from]);
  }
  return out;
}

/** 防波堤の底にする高さ（地震前。m）。海底より下 */
const FOOT = -6;
/** 防波堤と突堤の形。y には地震前の高さを入れ、隆起は頂点シェーダで足す */
function wallGeometry(walls: readonly Wall[]) {
  const position: number[] = [], normal: number[] = [];
  const face = (points: number[][], n: number[]) => { for (let i = 1; i < points.length - 1; i++) for (const p of [points[0], points[i], points[i + 1]]) { position.push(...p); normal.push(...n); } };
  for (const { at, top } of walls) {
    face(at.map(([x, z]) => [x, top, z]), [0, 1, 0]);
    const x = at.reduce((sum, p) => sum + p[0], 0) / at.length, z = at.reduce((sum, p) => sum + p[1], 0) / at.length;
    at.forEach(([x0, z0], i) => {
      const [x1, z1] = at[(i + 1) % at.length], d = Math.hypot(x1 - x0, z1 - z0), nx = (z1 - z0) / d, nz = (x0 - x1) / d, out = Math.sign(nx * (x0 - x) + nz * (z0 - z));
      face([[x0, FOOT, z0], [x1, FOOT, z1], [x1, top, z1], [x0, top, z0]], [nx * out, 0, nz * out]);
    });
  }
  return new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(position, 3)).setAttribute("normal", new THREE.Float32BufferAttribute(normal, 3));
}

export interface GroundState {
  /** 隆起が進んだ割合（変化の進み × すべり量の倍率） */
  rise: number;
  /** 地形の高さの強調と、隆起だけの強調（倍） */
  exag: number;
  upExag: number;
  /** 0 で地震前の写真、1 で地震後の写真 */
  photo: number;
  /** 0 で写真、1 で隆起の量の色 */
  mode: number;
  coast: boolean;
  water: boolean;
}

export interface Ground {
  object: THREE.Object3D;
  /** 海面の計算にも使う、高さ（R）と変位（G）の画像と、その置き方 */
  texture: THREE.DataTexture;
  rect: [number, number, number, number];
  set(s: GroundState): void;
  setPhotos(photos: UpliftPhotos): void;
  /** 測深で海底を置き換えたとき */
  setTerrain(terrain: Terrain): void;
  /** 日陰を描き直す。sun は太陽への向き */
  shade(sun: THREE.Vector3): void;
  dispose(): void;
}

export function createGround(data: UpliftData, tier: Tier, { draw }: Drawer, air: Engine["air"], mipmaps: boolean): Ground {
  const detail = DETAIL[tier], size = detail.shade, { cols, rows } = GRID, { points, reach } = AROUND;
  const beside = besideWalls(data.walls);
  const bed = linear(new THREE.DataTexture(pair(data.terrain.elevation, data.uplift, beside), cols, rows, THREE.RGFormat, THREE.HalfFloatType));
  const cover = linear(new THREE.DataTexture(data.canopy, cols, rows, THREE.RedFormat));
  if (mipmaps) for (const t of [bed, cover]) { t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; }
  const around = linear(new THREE.DataTexture(pair(data.around.height, data.around.uplift), points, points, THREE.RGFormat, THREE.HalfFloatType));
  const shaded = new THREE.WebGLRenderTarget(size, size, { depthBuffer: false });
  const none = new THREE.DataTexture(new Uint8Array([60, 60, 56, 255]), 1, 1);
  none.needsUpdate = true;

  const height = { tBed: { value: bed }, tAround: { value: around }, tCover: { value: cover }, uRise: { value: 0 }, uExag: { value: 1 }, uUp: { value: 1 } };
  const shadePass = makePass(SHADE, { ...height, uSun: { value: new THREE.Vector3(0, 1, 0) } });
  const u = {
    ...height, tShade: { value: shaded.texture }, uMix: { value: 0 }, uMode: { value: 0 }, uCoast: { value: 1 }, uWater: { value: 1 },
    tBefore: { value: none as THREE.Texture }, tAfter: { value: none as THREE.Texture }, tFarBefore: { value: none as THREE.Texture }, tFarAfter: { value: none as THREE.Texture },
    uUpColor: { value: U.up.map((c) => threeColor(c)) }, uCoastBefore: { value: threeColor(U.coastBefore) }, uCoastAfter: { value: threeColor(U.coastAfter) },
  };

  const xs = ticks(FINE_WEST, GRID.widthM / 2, PORT_X, detail, reach), zs = ticks(-GRID.heightM / 2, GRID.heightM / 2, PORT_Z, detail, reach), w = xs.length;
  const position = new Float32Array(w * zs.length * 3), index = new Uint32Array((w - 1) * (zs.length - 1) * 6);
  let v = 0, k = 0;
  for (const z of zs) for (const x of xs) {
    position[v] = x;
    // 防波堤は別の形で描く。そこの地面に印（1）を付け、頂点シェーダで海面の下まで下げて隠す
    position[v + 1] = x > PORT_X[0] && x < PORT_X[1] && z > PORT_Z[0] && z < PORT_Z[1] && data.walls.some(({ at }) => near(at, x, z, 0)) ? 1 : 0;
    position[v + 2] = z;
    v += 3;
  }
  for (let j = 0; j < zs.length - 1; j++) for (let i = 0; i < w - 1; i++) {
    const a = j * w + i, b = a + w;
    index.set((i + j) % 2 ? [a, b, a + 1, a + 1, b, b + 1] : [a, b, b + 1, a, b + 1, a + 1], k);
    k += 6;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(position, 3));
  geometry.setIndex(new THREE.BufferAttribute(index, 1));

  // 地面と防波堤は、色の付け方が同じ。形と、色の元になる高さの引き方だけが違う
  const surface = (wall: boolean) => patch(air(new THREE.MeshStandardMaterial({ roughness: 0.94, metalness: 0, side: wall ? THREE.DoubleSide : THREE.FrontSide })), wall ? "uplift-wall" : "uplift-ground", (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader
      .replace("#include <common>", `#include <common>\n${HEIGHT}\nvarying vec2 vPlace;${wall ? " varying vec4 vWall;" : ""}`)
      .replace("#include <beginnormal_vertex>", wall ? "#include <beginnormal_vertex>" : "vec3 objectNormal = vec3(0.0, 1.0, 0.0);")
      .replace("#include <begin_vertex>", wall ? `vPlace = position.xz; vWall = vec4(normal, position.y);
        vec3 transformed = vec3(position.x, drawn(vec2(position.y, rawAt(vPlace, 0.0).y)), position.z);` : `vPlace = position.xz;
        bool port = vPlace.x > ${PORT_X[0].toFixed(1)} && vPlace.x < ${PORT_X[1].toFixed(1)} && vPlace.y > ${PORT_Z[0].toFixed(1)} && vPlace.y < ${PORT_Z[1].toFixed(1)};
        float cell = port ? ${detail.port.toFixed(1)} : ${detail.spacing.toFixed(1)}, lod = max(log2(cell / ${CELL.toFixed(4)}) - 1.0, 0.0);
        vec2 raw = rawAt(vPlace, lod); float tall = drawn(raw), after = raw.x + raw.y * uRise;
        // 網の目は水ぎわより粗いので、そのままだと海のはずの所で地面が海面から出る。低い所の頂点は、まわりの低い高さに合わせて少し下げる
        if (after < 1.5) {
          float least = tall;
          for (int i = 0; i < 4; i++) least = min(least, drawn(rawAt(vPlace + (i < 2 ? vec2(float(i) - 0.5, 0.0) : vec2(0.0, float(i) - 2.5)) * 2.0 * cell, lod)));
          tall = mix(max(least, tall - 0.8 * uExag), tall, smoothstep(0.3, 1.5, after));
        }
        vec3 transformed = vec3(position.x, position.y > 0.5 ? min(tall, -0.4 * uExag) : tall + coverAt(vPlace, 1.5), position.z);`);
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>\n${FRAGMENT}${wall ? "varying vec4 vWall;" : ""}`)
      .replace("#include <map_fragment>", `
  float mpp = max(length(dFdx(vPlace)), length(dFdy(vPlace))), lod = max(log2(mpp / ${CELL.toFixed(4)}), 0.0);
  vec2 raw = ${wall ? "vec2(vWall.w, rawAt(vPlace, 0.0).y)" : "rawAt(vPlace, max(lod - 1.0, 0.0))"}, shadeUv = (vPlace${wall ? " + vWall.xz * 5.0" : ""}) / vec2(${glsl([GRID.widthM, GRID.heightM])}) + 0.5;
  float after = raw.x + raw.y * uRise, inner = coreAt(vPlace);
${wall ? "  vec3 face = normalize(vWall.xyz);" : /* glsl */ `  // 地面の向き。遠くほど粗い起伏から求め、ちらつかないようにする
  vec2 far = vPlace / ${AROUND.core.toFixed(1)};
  float cell = mix(${(2 * AROUND.span * AROUND.core / AROUND.points).toFixed(4)} * sqrt(1.0 + max(far.x * far.x, far.y * far.y)), ${CELL.toFixed(4)} * exp2(lod), inner);
  #define TALL(o) (drawn(rawAt(vPlace + (o), lod)) + coverAt(vPlace + (o), lod))
  vec2 side = vec2(cell, 0.0);
  vec3 face = normalize(vec3(TALL(-side) - TALL(side), 2.0 * cell, TALL(-side.yx) - TALL(side.yx)));`}
  {
    vec2 e = min(vPlace - vec2(${glsl(PHOTO.slice(0, 2))}), vec2(${glsl(PHOTO.slice(2))}) - vPlace);
    float k = smoothstep(4.0, 90.0, min(e.x, e.y));
    vec3 c = mix(photoAt(tBefore, tFarBefore, vPlace, k), photoAt(tAfter, tFarAfter, vPlace, k), uMix);
    // 写真の1画素（約1m）より近づいたときに、のっぺりしないよう細かい濃淡を足す
    float close = 1.0 - smoothstep(0.25, 1.2, mpp);
    c *= 1.0 + close * (grain(vPlace * 1.7) * 0.6 + grain(vPlace * 6.1) * 0.4 - 0.5) * 0.3;
    // 真上からの写真は、急な斜面で縦に引き伸ばされて筋になる。どの向きの面でも同じ大きさに見える細かい濃淡（見た目のための模様）を重ねて崩す
    float steep = smoothstep(0.95, 0.75, face.y);
    if (steep > 0.0 && mpp < 6.0) {
      vec3 spot = vec3(vPlace.x, raw.x, vPlace.y);
      #define SPECK(size) ((grain3(spot / (size)) - 0.5) * smoothstep(0.9 * (size), 0.3 * (size), mpp))
      c *= 1.0 + steep * (SPECK(1.0) * 0.8 + SPECK(2.6) * 1.0 + SPECK(6.5) * 0.8);
    }
    // 細かい写真の外の山は、写真が粗い。木立の濃淡（見た目のための模様）を、写真の色の上に足す
    if (k < 1.0 && mpp < 50.0) {
      vec2 e = vec2(40.0, 0.0), fold = vec2(rawAt(vPlace + e, 4.0).x - rawAt(vPlace - e, 4.0).x, rawAt(vPlace + e.yx, 4.0).x - rawAt(vPlace - e.yx, 4.0).x) / 80.0;
      float woods = (1.0 - k) * smoothstep(0.08, 0.25, length(fold)) * smoothstep(0.12, 0.05, dot(c, vec3(0.333)));
      c *= 1.0 + woods * ((grain(vPlace / 7.0) - 0.5) * smoothstep(6.0, 2.0, mpp) + (grain(vPlace / 19.0) - 0.5) * smoothstep(17.0, 6.0, mpp) + (grain(vPlace / 60.0) - 0.5) * 0.7 * smoothstep(50.0, 20.0, mpp)) * 0.9;
    }
    // 真上から撮った写真には、岸壁と防波堤の側面が写らない。漁港の急な面は、コンクリートの色（見た目のための値）で塗り、地震前に海の中だった所は暗くする
    vec2 quay = smoothstep(vec2(0.0), vec2(12.0), min(vPlace - vec2(${PORT_X[0].toFixed(1)}, ${PORT_Z[0].toFixed(1)}), vec2(${PORT_X[1].toFixed(1)}, ${PORT_Z[1].toFixed(1)}) - vPlace));
    float port = quay.x * quay.y, bare = ${wall ? "mix(1.0, 0.45, face.y)" : "0.85 * port * smoothstep(0.86, 0.62, face.y) * smoothstep(8.5, 7.0, after)"};
    vec2 rough = ${wall ? "mix(vec2(dot(vPlace, vec2(-face.z, face.x)), raw.x), vPlace, face.y)" : "vPlace"};
    c = mix(c, vec3(0.25, 0.245, 0.23) * (0.75 + 0.5 * grain(rough * 0.9)) * mix(0.55, 1.0, smoothstep(-0.4, 0.5, raw.x + grain(rough * 0.5) * 0.6)), bare);
    // 水ぎわと海の底は、濡れて暗い
    c *= mix(1.0, 0.62, smoothstep(0.55, 0.05, after));
    // 漁港の中の海の底は、地震後の写真で水ぎわに見えている底と同じように、藻で暗い
    c = mix(c, vec3(0.030, 0.036, 0.028), 0.8 * smoothstep(1.35, 0.85, length((vPlace - vec2(360.0, -590.0)) / vec2(150.0, 125.0))) * smoothstep(0.1, -0.7, after));
    diffuseColor.rgb = c;
    vec2 seen = mix(vec2(1.0, 0.95), texture2D(tShade, shadeUv).rg, inner);
    groundLit = seen.r; groundOpen = seen.g;
  }`)
      .replace("#include <normal_fragment_begin>", `#include <normal_fragment_begin>
  normal = normalize((viewMatrix * vec4(face, 0.0)).xyz);`)
      .replace("#include <lights_fragment_begin>", THREE.ShaderChunk.lights_fragment_begin.replace("getDirectionalLightInfo( directionalLight, directLight );", "getDirectionalLightInfo( directionalLight, directLight );\ndirectLight.color *= groundLit;"))
      .replace("#include <aomap_fragment>", "reflectedLight.indirectDiffuse *= groundOpen; reflectedLight.indirectSpecular *= groundOpen;")
      .replace("#include <tonemapping_fragment>", `
  // ここから下は霞のあとに塗る。色と線が、離れても薄れず、凡例と同じに見える
  if (uMode > 0.0) {
    // 隆起の量を色で読ませる表示：平らな所の色を凡例と同じにし、起伏は弱い陰影だけで見せる
    float shade = 1.0;
#if NUM_DIR_LIGHTS > 0
    vec3 top = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz), sun = directionalLights[0].direction;
    shade = clamp(0.6 + 0.4 * max(dot(normal, sun), 0.0) / max(dot(top, sun), 0.15), 0.6, 1.15);
#endif
    if (after < 0.0) shade = mix(shade, 1.0, uWater);                      // 海面を出しているときは、海の下の起伏を見せない
    gl_FragColor.rgb = mix(gl_FragColor.rgb, toneInverse(min(upliftColor(raw.y * uRise) * shade, vec3(0.98))), uMode * mix(0.75, 1.0, inner));
  }
  if (uCoast > 0.0) {
    // 海岸線：高さが 0 の所。x が地震前、y が今。画面の上で4画素ずれた所と高さを比べ、0 をまたぐ位置までの画素数を求める
${wall ? /* glsl */ `    vec2 here = vec2(raw.x, after), k = abs(here) / max(fwidth(here), vec2(1e-4)) + 1e3 * step(0.5, face.y);` : /* glsl */ `    float smoothed = max(lod, 0.3) + 0.3; vec2 k = vec2(1e-6);
    vec2 a = rawAt(vPlace, smoothed), here = vec2(a.x, a.x + a.y * uRise);
    for (int i = 0; i < 2; i++) {
      vec2 way = i == 0 ? dFdx(vPlace) : dFdy(vPlace), least = vec2(1e3);
      for (int side = -1; side <= 1; side += 2) {
        vec2 last = here;
        for (int far = 2; far <= 4; far += 2) {
          a = rawAt(vPlace + way * float(side * far), smoothed); vec2 next = vec2(a.x, a.x + a.y * uRise);
          least = min(least, mix(vec2(1e3), float(far) - 2.0 * abs(next) / max(abs(last - next), 1e-4), lessThan(last * next, vec2(0.0))));
          last = next;
        }
      }
      k += 1.0 / max(least * least, 1e-3);
    }
    k = inversesqrt(k);`}
    // どの色の上でも読めるように、線の外側に白い縁を付ける
    vec2 core = 1.0 - smoothstep(vec2(0.7), vec2(1.5), k), edge = 1.0 - smoothstep(vec2(1.5), vec2(2.6), k);
    vec2 on = vec2(1.0, smoothstep(0.0, 0.02, uRise)) * inner * uCoast;
    gl_FragColor.rgb = mix(gl_FragColor.rgb, toneInverse(vec3(0.93)), max(edge.x * on.x, edge.y * on.y) * 0.6);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, toneInverse(uCoastBefore), core.x * on.x);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, toneInverse(uCoastAfter), core.y * on.y);
  }
#include <tonemapping_fragment>`);
  });
  const base = new THREE.Mesh(geometry, surface(false)), walls = new THREE.Mesh(wallGeometry(data.walls), surface(true)), object = new THREE.Group().add(base, walls);
  object.name = "ground";
  base.frustumCulled = walls.frustumCulled = false;                                            // 高さは頂点シェーダで付けるので、見える範囲の判定ができない
  let photos: UpliftPhotos | null = null;

  return {
    object, texture: bed, rect: RECT,
    set({ rise, exag, upExag, photo, mode, coast, water }) {
      u.uRise.value = rise; u.uExag.value = exag; u.uUp.value = upExag;
      u.uMix.value = photo; u.uMode.value = mode; u.uCoast.value = coast ? 1 : 0; u.uWater.value = water ? 1 : 0;
    },
    setPhotos(next) {
      photos = next;
      u.tBefore.value = next.before; u.tAfter.value = next.after; u.tFarBefore.value = next.aroundBefore; u.tFarAfter.value = next.aroundAfter;
    },
    setTerrain(terrain) { pair(terrain.elevation, data.uplift, beside, bed.image.data as unknown as Uint16Array<ArrayBuffer>); bed.needsUpdate = true; },
    shade(sun) { shadePass.uniforms.uSun.value.copy(sun); draw(shadePass, shaded); },
    dispose() {
      [geometry, base.material, walls.geometry, walls.material, bed, cover, around, shaded, none, shadePass].forEach((item) => item.dispose());
      if (photos) Object.values(photos).forEach((texture: THREE.Texture) => texture.dispose());
    },
  };
}
