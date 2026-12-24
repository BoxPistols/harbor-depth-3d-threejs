// 建物：点群に当てはめた屋根（buildings.json）を立て、屋根には空中写真、壁には用途ごとの柄を貼る。
// 屋根の形と高さは 2021年の実測。壁の色・窓・ひさしの出は写真に写らないので、控えめに推定で補っている
import * as THREE from "three";
import type { Tier } from "../engine/types";
import { patch } from "../engine/patch";
import { PHOTO_HALF } from "./land";
import type { ScenePart } from "./types";

type Rgb = [number, number, number];
type V3 = [number, number, number];
/** [s0, s1, t0, t1]、長手の折れ線、奥行きの折れ線（どちらも 位置, 高さ, …）、足もとの高さ、外に面した辺のビット、縁の立ち上がり */
type Part = [box: number[], along: number[], across: number[], ground: number, free: number, rim: number];
interface Building { x: number; z: number; a: number; kind: number; wall: Rgb; lean: [number, number]; parts: Part[]; canopy?: V3[][] }
interface Tower {
  x: number; z: number; ground: number; floor: number; roof: number; r: number; slot: [number, number]; pillars: number[];
  core: number; rail: [number, number]; pent: [number, number]; dome: [number, number]; lean: [number, number];
}
interface Deck { line: V3[]; width: number; thick: number; rail: number; piers: [number, number][]; lean: [number, number] }
interface Doc { styles: string[]; buildings: Building[]; rounds: number[][]; frames: number[][]; tower: Tower; decks: Deck[] }

export interface BuildingOptions {
  /** 陸に貼っている空中写真。渡すと読み直さず、dispose でも捨てない */
  photo?: THREE.Texture;
  /** 北の水路にかかる道の橋を描くか（既定は描く） */
  bridge?: boolean;
}
export interface Buildings extends ScenePart {
  /** 窓の灯り（0＝消えている、1＝夕方） */
  setLamps(v: number): void;
}

/** 壁の柄の並び。buildings.json の styles と同じ順 */
const METAL = 0, OFFICE = 1, /* 住まい = 2, */ GLASS = 3, PLAIN = 4, OPEN = 5, SOLAR = 6;
/** 屋根の粗さ。太陽光の板とビニールは空を映す */
const ROUGH = [0.5, 0.86, 0.72, 0.34, 0.8, 0.62, 0.16];
/** ひさしの出（m）。上からの点群では軒下の壁が見えないので、屋根の種類ごとの一般的な値 */
const EAVES = [0.32, 0.02, 0.5, 0.05, 0.08, 0.35, 0];
/** 写真を反射率として使うための係数。陸の面（land.ts）とそろえる */
const ALBEDO = 0.8;
const TRIM: Rgb = [0.52, 0.52, 0.5], CONCRETE: Rgb = [0.33, 0.325, 0.3], WHITE: Rgb = [0.62, 0.64, 0.64];

const face = (a: V3, b: V3, c: V3): V3 => {
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const n: V3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n) || 1;
  return [n[0] / l, n[1] / l, n[2] / l];
};

/** 頂点をためて、1つの形にまとめる */
class Sheet {
  position: number[] = []; normal: number[] = []; color: number[] = []; extra: number[] = []; uv: number[] = []; index: number[] = [];
  /** 平らな多角形を足す。並びの向きは法線 n に合わせて直す */
  quad(p: V3[], n: V3, color: Rgb, extra: number[][], uv?: number[][]) {
    const k = this.position.length / 3, f = face(p[0], p[1], p[2]), back = f[0] * n[0] + f[1] * n[1] + f[2] * n[2] < 0;
    for (let i = 0; i < p.length; i++) {
      this.position.push(...p[i]); this.normal.push(...n); this.color.push(...color); this.extra.push(...extra[i]);
      if (uv) this.uv.push(...uv[i]);
    }
    for (let i = 2; i < p.length; i++) this.index.push(k, k + (back ? i : i - 1), k + (back ? i - 1 : i));
  }
  geometry(name: string, size: number) {
    const g = new THREE.BufferGeometry(), f = (a: number[], n: number) => new THREE.BufferAttribute(new Float32Array(a), n);
    g.setAttribute("position", f(this.position, 3)); g.setAttribute("normal", f(this.normal, 3)); g.setAttribute("color", f(this.color, 3)); g.setAttribute(name, f(this.extra, size));
    if (this.uv.length) g.setAttribute("uv", f(this.uv, 2));
    g.setIndex(this.index.length > 0 && this.position.length / 3 > 65535 ? new THREE.BufferAttribute(new Uint32Array(this.index), 1) : new THREE.BufferAttribute(new Uint16Array(this.index), 1));
    return g;
  }
}

const line = (q: number[], x: number) => {
  let i = 0;
  while (i < q.length - 4 && x > q[i + 2]) i += 2;
  return q[i + 1] + (q[i + 3] - q[i + 1]) * ((x - q[i]) / (q[i + 2] - q[i]));
};
/** 写真を撮ったときの太陽（方角 142°・高さ 50°） */
const SUN: V3 = [Math.sin(2.478) * Math.cos(0.873), Math.sin(0.873), -Math.cos(2.478) * Math.cos(0.873)];
/** 写真の屋根には、傾きによる明るさの差がもう写っている。同じ光をもう一度当てて二重にならないよう、水平な面の明るさに直す係数 */
const flatten = (n: V3) => {
  const light = (m: V3) => 5 * Math.max(0, m[0] * SUN[0] + m[1] * SUN[1] + m[2] * SUN[2]) + 0.5 + 0.5 * m[1];
  return THREE.MathUtils.clamp(light([0, 1, 0]) / light(n), 0.62, 1.7);
};

/** 壁の柄。1枚 12.8m 四方・5cm 刻み。色は壁の色への掛け率（÷1.25）、不透明度は窓ガラスの所 */
function patterns(): THREE.DataArrayTexture {
  const N = 256, M = 6, d = new Uint8Array(N * N * 4 * M);
  const rnd = (x: number, y: number) => { const v = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return v - Math.floor(v); };
  /** [明るさ, ガラス] を返す。u, v は m（v は下から上） */
  const styles: ((u: number, v: number, i: number, j: number) => [number, number])[] = [
    (u, v, i) => { // 折板・波板の壁。大きなシャッター・出入り口・横長の窓
      let c = [1, 0.95, 0.86, 0.93][i % 4];
      if (v % 3.2 < 0.05) c *= 0.8;
      if (u > 1.4 && u < 5 && v < 3.1) return [u < 1.5 || u > 4.9 || v > 3 ? 0.5 : (v * 20 | 0) % 3 ? 0.86 : 0.74, 0];
      if (u > 6.3 && u < 7.2 && v < 2.05) return [u < 6.36 || u > 7.14 || v > 2 ? 0.45 : 0.62, 0];
      if (u > 8.4 && u < 11.8 && v > 1.1 && v < 2.1) return u % 0.85 < 0.06 || v < 1.16 || v > 2.04 ? [1.02, 0] : [0.5, 1];
      return [c, 0];
    },
    (u, v) => { // 事務所：階ごとに並ぶ窓
      const x = u % 3.2, y = v % 3.2;
      if (x > 0.7 && x < 2.6 && y > 0.95 && y < 2.4) return x < 0.76 || x > 2.54 || y < 1.01 || y > 2.34 || Math.abs(x - 1.65) < 0.04 ? [0.9, 0] : [0.5, 1];
      if (x > 0.6 && x < 2.7 && y > 0.85 && y < 0.95) return [0.78, 0];
      return [y < 0.05 || x < 0.05 ? 0.88 : 1, 0];
    },
    (u, v, _i, j) => { // 住まい：横張りの壁に、まばらな窓
      const k = Math.floor(u / 3.2), f = Math.floor(v / 3.2), x = u % 3.2, y = v % 3.2;
      if (rnd(k, f + 3) > 0.35 && x > 0.8 && x < 2.5 && y > 1 && y < 2.2) return x < 0.87 || x > 2.43 || y < 1.07 || y > 2.13 || Math.abs(x - 1.65) < 0.05 ? [0.75, 0] : [0.45, 1];
      return [j % 4 === 0 ? 0.84 : 1, 0];
    },
    (u, v, i) => { // 温室：膜と、それを留める細い管。すそは土と草の色が透ける
      const pipe = i % 10 === 0 ? 0.78 : 1, low = v < 0.7 ? 0.66 : v < 0.76 ? 0.5 : 1;
      return [pipe * low * (0.94 + 0.1 * rnd(i, 7)) * (Math.abs((v % 1.6) - 0.8) < 0.04 ? 0.84 : 1), 0.42 * low * (u > 0 ? 1 : 1)];
    },
    (u, v) => [u % 1.8 < 0.05 || v % 0.9 < 0.05 ? 0.93 : 1, 0], // 打ちっぱなし・塗り壁
    (u, v) => { // 柱が並び、間が開いている荷さばき所・車庫
      const x = u % 6.4;
      if (x < 0.5) return [0.95, 0];
      if (v < 3.5) return [0.16 - 0.03 * v, 0];
      return [v < 3.7 ? 0.7 : 1, 0];
    },
  ];
  styles.forEach((f, m) => {
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const u = (i + 0.5) * 0.05, v = (j + 0.5) * 0.05, [c, a] = f(u, v, i, j), k = (m * N * N + j * N + i) * 4;
      const g = Math.min(1, (c * (0.97 + 0.06 * rnd(i, j))) / 1.25) * 255;
      d[k] = d[k + 1] = d[k + 2] = g; d[k + 3] = a * 255;
    }
  });
  const t = new THREE.DataArrayTexture(d, N, N, M);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}

const NOISE = `float bHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float bNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(bHash(i), bHash(i + vec2(1, 0)), f.x), mix(bHash(i + vec2(0, 1)), bHash(i + vec2(1, 1)), f.x), f.y); }`;

/** 屋根：写真 × 傾きの補正。近くでは折板の山が見える */
const roofMaterial = (photo: THREE.Texture) => patch(new THREE.MeshStandardMaterial({ map: photo, vertexColors: true, roughness: 1, metalness: 0 }), "roof", (s) => {
  s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute vec3 aRoof; varying vec3 vRoof;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvRoof = aRoof;");
  s.fragmentShader = s.fragmentShader
    .replace("#include <common>", "#include <common>\nvarying vec3 vRoof;")
    .replace("#include <map_fragment>", `#include <map_fragment>
{ // x＝山の並ぶ向きの位置（m）、y＝粗さ、z＝山の強さ。画面で細かくなりすぎる距離では消す
  float w = fwidth(vRoof.x) / .4, rib = smoothstep(.3, .5, abs(fract(vRoof.x / .4) - .5));
  diffuseColor.rgb *= ${ALBEDO.toFixed(2)} * (1. - vRoof.z * (1. - smoothstep(.15, .5, w)) * (.3 * rib - .06));
}`)
    .replace("#include <roughnessmap_fragment>", "float roughnessFactor = vRoof.y;");
});

/** 壁：用途ごとの柄 × 壁の色。足もとと軒下を暗くし、雨だれのむらを付ける */
const wallMaterial = (tile: THREE.Texture, lamps: { value: number }) => patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0 }), "wall", (s) => {
  s.uniforms.tWall = { value: tile };
  s.uniforms.uLamps = lamps;
  s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute vec4 aWall; varying vec4 vWall;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvWall = aWall;");
  s.fragmentShader = s.fragmentShader
    .replace("#include <common>", `#include <common>
uniform sampler2DArray tWall; uniform float uLamps; varying vec4 vWall; float wallGlass; vec3 wallLit;
${NOISE}`)
    .replace("#include <color_fragment>", `#include <color_fragment>
{ // x＝壁に沿った位置、y＝地面からの高さ、z＝その場所の軒の高さ、w＝柄の番号（m）
  vec4 t = texture(tWall, vec3(vWall.xy / 12.8, floor(vWall.w + .5)));
  wallGlass = t.a;
  float streak = bNoise(vec2(vWall.x * 1.3, vWall.y * .16)) * .6 + bNoise(vec2(vWall.x * .23, vWall.y * .3)) * .4;
  float shade = mix(.62, 1., smoothstep(-.2, 1.3, vWall.y)) * mix(.7, 1., smoothstep(0., .9, vWall.z - vWall.y));
  diffuseColor.rgb = mix(diffuseColor.rgb * t.rgb * 1.25 * (.86 + .24 * streak), mix(diffuseColor.rgb * .5, vec3(.035, .05, .06), step(.6, wallGlass)), wallGlass) * shade;
  float cell = bHash(floor(vWall.xy / vec2(3.2)) + floor(vWall.w * 7.));
  wallLit = vec3(1., .66, .34) * step(.6, wallGlass) * step(cell, .34) * uLamps * (1.2 + 2. * cell);
}`)
    .replace("#include <roughnessmap_fragment>", "float roughnessFactor = mix(roughness, .16, wallGlass);")
    .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += wallLit;");
});

const photoUv = (x: number, z: number) => [x / (2 * PHOTO_HALF) + 0.5, 0.5 - z / (2 * PHOTO_HALF)];

function addBuilding(b: Building, seed: number, roofs: Sheet, walls: Sheet, tier: Tier) {
  const ca = Math.cos(b.a), sa = Math.sin(b.a), kind = b.kind;
  const at = (s: number, y: number, t: number): V3 => [b.x + s * ca - t * sa, y, b.z + s * sa + t * ca];
  const spin = (s: number, t: number): V3 => [s * ca - t * sa, 0, s * sa + t * ca];
  const lowest = Math.min(...b.parts.map((p) => p[3]));
  // 写真の中の屋根は、高さに比例してずれて写っている
  const uv = (p: V3) => photoUv(p[0] + b.lean[0] * (p[1] - lowest), p[2] + b.lean[1] * (p[1] - lowest));
  const top = (p: V3[], rib: number[], rough = ROUGH[kind], ribs = kind === METAL || kind === OPEN ? 1 : 0) => {
    const f = face(p[0], p[1], p[2]), n: V3 = f[1] < 0 ? [-f[0], -f[1], -f[2]] : f, k = flatten(n);
    roofs.quad(p, n, [k, k, k], rib.map((r) => [r, rough, ribs]), p.map(uv));
  };
  const small: Rgb = kind === GLASS ? [0.55, 0.57, 0.56] : kind === SOLAR ? [0.3, 0.31, 0.32] : TRIM;

  b.parts.forEach(([box, A, B, ground, free, rim], n) => {
    const [s0, s1, t0, t1] = box, h = (s: number, t: number) => line(A, s) + line(B, t);
    const S = A.filter((_, i) => i % 2 === 0), T = B.filter((_, i) => i % 2 === 0);
    const range = (q: number[]) => { const y = q.filter((_, i) => i % 2 === 1); return Math.max(...y) - Math.min(...y); };
    const alongS = range(B) >= range(A); // 山は水の流れる向きに通る
    for (let i = 0; i + 1 < S.length; i++) for (let j = 0; j + 1 < T.length; j++) {
      const c = [[S[i], T[j]], [S[i], T[j + 1]], [S[i + 1], T[j + 1]], [S[i + 1], T[j]]];
      top(c.map(([s, t]) => at(s, h(s, t), t)), c.map(([s, t]) => (alongS ? s : t)));
    }
    if (kind === SOLAR) { // 架台に載った板：側面と裏
      const c: [number, number][] = [[s0, t0], [s1, t0], [s1, t1], [s0, t1]], low = c.map(([s, t]) => at(s, h(s, t) - 0.09, t));
      walls.quad([low[0], low[1], low[2], low[3]], [0, -1, 0], [0.2, 0.2, 0.2], low.map((p) => [p[0], 2, 9, PLAIN]));
      for (let i = 0; i < 4; i++) {
        const j = (i + 1) % 4, [a, d] = [c[i], c[j]], out = spin(...([[0, -1], [1, 0], [0, 1], [-1, 0]][i] as [number, number]));
        walls.quad([at(a[0], h(...a), a[1]), at(d[0], h(...d), d[1]), low[j], low[i]], out, small, [[0, 2, 9, PLAIN], [1, 2, 9, PLAIN], [1, 2, 9, PLAIN], [0, 2, 9, PLAIN]]);
      }
      if (tier === "high") for (let s = s0 + 1.5; s < s1; s += 5.2) for (const t of [t0 + 0.7, t1 - 0.7]) {
        const y = h(s, t) - 0.05;
        for (const [ds, dt, o] of [[0.05, 0, [0, -1]], [-0.05, 0, [0, 1]]] as const) {
          walls.quad([at(s - ds, y, t - dt), at(s + ds, y, t + dt), at(s + ds, ground - 0.3, t + dt), at(s - ds, ground - 0.3, t - dt)], spin(o[0], o[1]), [0.4, 0.41, 0.42], Array(4).fill([0, 2, 9, PLAIN]));
        }
      }
      return;
    }
    // 4つの辺：0＝s0、1＝s1、2＝t0、3＝t1。外に面した辺は、屋根より少し内側に壁を立てて、ひさしの陰を作る
    const u0 = ((seed * 5.37 + n * 2.9) % 4) * 3.2;
    for (let e = 0; e < 4; e++) {
      const isS = e < 2, open = (free >> e) & 1, nodes = isS ? T : S, sign = e % 2 ? 1 : -1;
      const out = isS ? spin(sign, 0) : spin(0, sign), inset = open && !rim ? EAVES[kind] : 0;
      const cut = (k: number) => (((free >> (isS ? 2 : 0)) >> k) & 1 && !rim ? EAVES[kind] : 0); // 角では、となりの辺の引っこみに合わせる
      const edge = box[e], ends = [nodes[0], nodes[nodes.length - 1]], thick = kind === GLASS ? 0.06 : kind === PLAIN || kind === OFFICE ? 0.14 : 0.2;
      const put = (v: number, y: number, d: number): V3 => (isS ? at(edge - sign * d, y, v) : at(v, y, edge - sign * d));
      const roofAt = (v: number) => (isS ? h(edge, v) : h(v, edge));
      const add = (a: V3, c: V3, d: V3, f: V3, nrm: V3, color: Rgb, x: number[][]) => walls.quad([a, c, d, f], nrm, color, x);
      const base = ground - 0.7, layer = kind;
      for (let i = 0; i + 1 < nodes.length; i++) {
        const a = nodes[i], c = nodes[i + 1], ya = roofAt(a), yc = roofAt(c);
        const wa = i === 0 ? a + cut(0) : a, wc = i === nodes.length - 2 ? c - cut(1) : c;
        const ta = ya + rim, tc = yc + rim, ua = u0 + e * 3.2 + (wa - ends[0]), uc = u0 + e * 3.2 + (wc - ends[0]);
        const top4 = (y: number, u: number, high: number) => [u, y - ground, high - ground, layer];
        add(put(wa, ta - (rim ? 0 : 0.02), inset), put(wc, tc - (rim ? 0 : 0.02), inset), put(wc, base, inset), put(wa, base, inset), out, b.wall,
          [top4(ta, ua, ta), top4(tc, uc, tc), top4(base, uc, tc), top4(base, ua, ta)]);
        if (!open) continue;
        const flat4 = Array(4).fill([ua, 2, 9, PLAIN]);
        if (rim) { // 縁の立ち上がり：上の面と内側の面
          add(put(a, ta, 0), put(c, tc, 0), put(c, tc, 0.3), put(a, ta, 0.3), [0, 1, 0], small, flat4);
          add(put(c, tc, 0.3), put(a, ta, 0.3), put(a, ya - 0.02, 0.3), put(c, yc - 0.02, 0.3), [-out[0], 0, -out[2]], b.wall, flat4);
          continue;
        }
        add(put(a, ya, 0), put(c, yc, 0), put(c, yc - thick, 0), put(a, ya - thick, 0), out, small, flat4);
        if (inset > 0.1) add(put(a, ya - thick, 0), put(c, yc - thick, 0), put(c, yc - thick, inset), put(a, ya - thick, inset), [0, -1, 0], small, flat4);
      }
    }
  });
  for (const c of b.canopy ?? []) {
    // ひさし：上は写真、下と縁は塗装の色
    const q = c.map(([s, t, y]) => at(s, y, t)), m = q.length, cx = q.reduce((v, k) => v + k[0], 0) / m, cz = q.reduce((v, k) => v + k[2], 0) / m;
    top(q, q.map((v) => v[0]));
    const low = q.map(([x, y, z]): V3 => [x, y - 0.28, z]);
    walls.quad(low, [0, -1, 0], small, Array(m).fill([0, 2, 9, PLAIN]));
    for (let i = 0; i < m; i++) {
      const j = (i + 1) % m, f = face(q[j], q[i], low[i]), away = f[0] * (q[i][0] + q[j][0] - 2 * cx) + f[2] * (q[i][2] + q[j][2] - 2 * cz) > 0;
      walls.quad([q[j], q[i], low[i], low[j]], away ? f : [-f[0], -f[1], -f[2]], small, Array(4).fill([0, 2, 9, PLAIN]));
    }
  }
}

/** 縦の軸のまわりに回した面。profile は [半径, 高さ] を下から上へ */
function lathe(walls: Sheet, x: number, z: number, profile: [number, number][], color: Rgb, ground: number, segments: number, layer = PLAIN, from = 0, to = Math.PI * 2) {
  for (let i = 0; i < segments; i++) {
    const a = from + ((to - from) * i) / segments, b = from + ((to - from) * (i + 1)) / segments;
    for (let j = 0; j + 1 < profile.length; j++) {
      const [r0, y0] = profile[j], [r1, y1] = profile[j + 1], p = (r: number, y: number, t: number): V3 => [x + r * Math.cos(t), y, z + r * Math.sin(t)];
      const q = [p(r1, y1, a), p(r1, y1, b), p(r0, y0, b), p(r0, y0, a)], m = (a + b) / 2, l = Math.hypot(r1 - r0, y1 - y0) || 1;
      const n: V3 = [(Math.cos(m) * (y1 - y0)) / l, (r0 - r1) / l, (Math.sin(m) * (y1 - y0)) / l], w = Math.max(r0, r1);
      walls.quad([q[0], q[1], q[2], q[3]], n, color, [[a * w, y1 - ground, 99, layer], [b * w, y1 - ground, 99, layer], [b * w, y0 - ground, 99, layer], [a * w, y0 - ground, 99, layer]]);
    }
  }
}

/** 向きのついた箱。a から b へ、幅 w、上の高さ ya・yb、厚さ d */
function beam(walls: Sheet, a: V3, b: V3, w: number, d: number, color: Rgb, side = 0) {
  const l = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1, ux = (b[0] - a[0]) / l, uz = (b[2] - a[2]) / l;
  const p = (e: V3, s: number, y: number): V3 => [e[0] - uz * s, e[1] + y, e[2] + ux * s], x = Array(4).fill([a[0], 3, 9, PLAIN]);
  const s0 = side - w / 2, s1 = side + w / 2;
  walls.quad([p(a, s0, 0), p(a, s1, 0), p(b, s1, 0), p(b, s0, 0)], [0, 1, 0], color, x);
  walls.quad([p(a, s1, -d), p(a, s0, -d), p(b, s0, -d), p(b, s1, -d)], [0, -1, 0], color, x);
  walls.quad([p(b, s1, 0), p(a, s1, 0), p(a, s1, -d), p(b, s1, -d)], [-uz, 0, ux], color, x);
  walls.quad([p(a, s0, 0), p(b, s0, 0), p(b, s0, -d), p(a, s0, -d)], [uz, 0, -ux], color, x);
  walls.quad([p(a, s1, 0), p(a, s0, 0), p(a, s0, -d), p(a, s1, -d)], [-ux, 0, -uz], color, x);
  walls.quad([p(b, s0, 0), p(b, s1, 0), p(b, s1, -d), p(b, s0, -d)], [ux, 0, uz], color, x);
}

/** 円い塔（津波のときに上がる広場）。4本の柱と中央の筒で、窓の並ぶ輪の部屋を持ち上げている */
function addTower(t: Tower, roofs: Sheet, walls: Sheet, segments: number) {
  const { x, z, ground: g, floor, roof, r, slot } = t;
  lathe(walls, x, z, [[t.core, g - 0.5], [t.core, floor]], [0.5, 0.49, 0.45], g, segments);
  for (const deg of t.pillars) {
    const a = THREE.MathUtils.degToRad(deg), c = Math.cos(a), s = Math.sin(a);
    beam(walls, [x + c * (r - 1.7), floor, z + s * (r - 1.7)], [x + c * (r + 0.25), floor, z + s * (r + 0.25)], 0.65, floor - g + 0.5, WHITE);
  }
  lathe(walls, x, z, [[0, floor], [r, floor]].reverse() as [number, number][], [0.42, 0.42, 0.41], g, segments); // 床の裏
  lathe(walls, x, z, [[r, floor], [r, slot[0]]], WHITE, g, segments);
  lathe(walls, x, z, [[r, slot[1]], [r, roof], [r + 0.12, roof], [r + 0.12, roof + 0.12]], WHITE, g, segments);
  // 窓は8つ。点群で、窓台の点が 45°ごとに固まっている
  lathe(walls, x, z, [[r - 0.3, slot[0]], [r - 0.3, slot[1]]], [0.05, 0.065, 0.075], g, segments);
  for (let i = 0; i < 8; i++) {
    const a = THREE.MathUtils.degToRad(17 + 45 * i);
    lathe(walls, x, z, [[r, slot[0]], [r, slot[1]]], WHITE, g, 3, PLAIN, a + 0.23, a + Math.PI / 4 - 0.23);
  }
  const disc = (radius: number, y: number, n: number, turn = 0) => {
    for (let i = 0; i < n; i++) {
      const p: V3[] = [[x, y, z], ...[i + 1, i].map((k): V3 => [x + radius * Math.cos(turn + (k / n) * Math.PI * 2), y, z + radius * Math.sin(turn + (k / n) * Math.PI * 2)])];
      roofs.quad(p, [0, 1, 0], [1, 1, 1], Array(3).fill([0, 0.75, 0]), p.map((v) => photoUv(v[0] + t.lean[0] * (y - g), v[2] + t.lean[1] * (y - g))));
    }
  };
  disc(r + 0.12, roof + 0.12, segments);
  const turn = Math.PI / 8;
  lathe(walls, x, z, [[t.pent[0], roof], [t.pent[0], t.pent[1]]], [0.55, 0.6, 0.62], g, 8, PLAIN, turn, turn + Math.PI * 2);
  disc(t.pent[0] + 0.15, t.pent[1], 8, turn);
  lathe(walls, x, z, [[t.dome[0], t.pent[1]], [t.dome[0] * 0.92, t.pent[1] + 0.5], [t.dome[0] * 0.6, t.pent[1] + 0.85], [0, t.dome[1]]], WHITE, g, 12);
  // 手すり
  for (const y of [t.rail[1], t.rail[1] - 0.55]) lathe(walls, x, z, [[t.rail[0], y - 0.06], [t.rail[0], y]], [0.45, 0.5, 0.52], g, segments);
  for (let i = 0; i < 20; i++) lathe(walls, x + t.rail[0] * Math.cos((i / 20) * Math.PI * 2), z + t.rail[0] * Math.sin((i / 20) * Math.PI * 2), [[0.045, roof], [0.045, t.rail[1]]], [0.45, 0.5, 0.52], g, 4);
}

/** 屋根の無い日よけの枠。[x, z, 向き, s0, s1, t0, t1, 上の高さ, 地面] */
function addFrame([x, z, a, s0, s1, t0, t1, y, ground]: number[], walls: Sheet) {
  const ca = Math.cos(a), sa = Math.sin(a), at = (s: number, t: number, h = y): V3 => [x + s * ca - t * sa, h, z + s * sa + t * ca];
  const color: Rgb = [0.5, 0.36, 0.1], n = 4;
  for (const t of [t0 + 0.15, (t0 + t1) / 2, t1 - 0.15]) beam(walls, at(s0, t), at(s1, t), 0.22, 0.3, color);
  for (let i = 0; i <= n; i++) {
    const s = s0 + 0.12 + ((s1 - s0 - 0.24) * i) / n;
    beam(walls, at(s, t0), at(s, t1), 0.22, 0.3, color);
    beam(walls, at(s - 0.13, t1 - 0.2, y - 0.3), at(s + 0.13, t1 - 0.2, y - 0.3), 0.26, y - ground, color);
  }
}

function addDeck(d: Deck, roofs: Sheet, walls: Sheet) {
  for (let i = 0; i + 1 < d.line.length; i++) {
    const a = d.line[i], b = d.line[i + 1], l = Math.hypot(b[0] - a[0], b[2] - a[2]), ox = (-(b[2] - a[2]) / l) * (d.width / 2), oz = ((b[0] - a[0]) / l) * (d.width / 2);
    const p: V3[] = [[a[0] - ox, a[1], a[2] - oz], [a[0] + ox, a[1], a[2] + oz], [b[0] + ox, b[1], b[2] + oz], [b[0] - ox, b[1], b[2] - oz]];
    roofs.quad(p, [0, 1, 0], [1, 1, 1], Array(4).fill([0, 0.9, 0]), p.map((v) => photoUv(v[0] + d.lean[0] * v[1], v[2] + d.lean[1] * v[1])));
    beam(walls, [a[0], a[1] - 0.03, a[2]], [b[0], b[1] - 0.03, b[2]], d.width, d.thick, CONCRETE);
    for (const s of [-1, 1]) beam(walls, [a[0], a[1] + d.rail, a[2]], [b[0], b[1] + d.rail, b[2]], 0.38, d.rail, TRIM, s * (d.width / 2 - 0.2));
  }
  for (const [x, z] of d.piers) {
    const y = d.line.reduce((m, v) => (Math.abs(v[2] - z) < Math.abs(m[2] - z) ? v : m))[1] - d.thick;
    beam(walls, [x - d.width / 2 + 0.6, y, z], [x + d.width / 2 - 0.6, y, z], 1.8, y + 12, CONCRETE);
  }
}

export async function createBuildings(base: string, tier: Tier, options: BuildingOptions = {}): Promise<Buildings> {
  const load = options.photo ? null : new THREE.TextureLoader().loadAsync(base + (tier === "high" ? "photo.webp" : "photo-s.webp"));
  const [doc, own] = await Promise.all([fetch(base + "buildings.json").then((r) => { if (!r.ok) throw new Error(`buildings.json ${r.status}`); return r.json() as Promise<Doc>; }), load]);
  if (own) { own.colorSpace = THREE.SRGBColorSpace; own.anisotropy = 4; }
  const roofs = new Sheet(), walls = new Sheet();
  doc.buildings.forEach((b, i) => addBuilding(b, i, roofs, walls, tier));
  const segments = tier === "low" ? 24 : 48;
  for (const [x, z, r, y, dome, cr, cg, cb, ground] of doc.rounds) {
    lathe(walls, x, z, [[r, ground - 0.5], [r, y], [r * 0.72, y + dome * 0.62], [r * 0.3, y + dome * 0.94], [0, y + dome]], [cr, cg, cb], ground, segments / 2);
  }
  addTower(doc.tower, roofs, walls, segments);
  for (const f of doc.frames) addFrame(f, walls);
  if (options.bridge !== false) for (const d of doc.decks) addDeck(d, roofs, walls);

  const lamps = { value: 0 }, tile = patterns(), photo = options.photo ?? own!;
  const object = new THREE.Group();
  object.name = "buildings";
  const roof = new THREE.Mesh(roofs.geometry("aRoof", 3), roofMaterial(photo)), wall = new THREE.Mesh(walls.geometry("aWall", 4), wallMaterial(tile, lamps));
  for (const m of [roof, wall]) { m.castShadow = m.receiveShadow = true; object.add(m); }
  return {
    object,
    setLamps(v) { lamps.value = v; },
    dispose() {
      for (const m of [roof, wall]) { m.geometry.dispose(); m.material.dispose(); }
      tile.dispose(); own?.dispose();
    },
  };
}
