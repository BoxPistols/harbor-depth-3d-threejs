// 表面の細かい模様の画像。岩やサンゴに3方向から貼る。乱数から計算して作り、端がつながるので、どこまでも繰り返せる。
// 画像にしておくと、遠くでは縮小した画像が使われるので、式で模様を描くより速く、ちらつかない
import * as THREE from "three";
import { hash3, mix, randoms, smooth } from "./noise";

const SIZE = 256;

/** 端がつながる、なめらかな乱数（0〜1）。cellsは、画像の一辺に入る格子の数 */
function tiled(x: number, y: number, cells: number, seed: number): number {
  const fx = (x / SIZE) * cells, fy = (y / SIZE) * cells, ix = Math.floor(fx), iy = Math.floor(fy);
  const at = (i: number, j: number) => hash3((i + cells) % cells, (j + cells) % cells, seed);
  const u = smooth(0, 1, fx - ix), v = smooth(0, 1, fy - iy);
  return mix(mix(at(ix, iy), at(ix + 1, iy), u), mix(at(ix, iy + 1), at(ix + 1, iy + 1), u), v);
}

/** 散らした点のうち、いちばん近い点までの距離（格子の間隔を1とする） */
function cellular(x: number, y: number, cells: number, seed: number): number {
  const fx = (x / SIZE) * cells, fy = (y / SIZE) * cells, ix = Math.floor(fx), iy = Math.floor(fy);
  let near = 9;
  for (let j = iy - 1; j <= iy + 1; j++) for (let i = ix - 1; i <= ix + 1; i++) {
    const a = (i + cells) % cells, b = (j + cells) % cells;
    near = Math.min(near, Math.hypot(i + hash3(a, b, seed) - fx, j + hash3(a, b, seed + 1) - fy));
  }
  return near;
}

/** 高さの式から画像を作る。赤・緑＝高さの傾き、青＝高さ、アルファ＝色のむら */
function detailTexture(height: (x: number, y: number) => number, blotch: (x: number, y: number) => number, slope: number): THREE.DataTexture {
  const h = new Float32Array(SIZE * SIZE), data = new Uint8Array(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) h[y * SIZE + x] = height(x, y);
  const at = (x: number, y: number) => h[((y + SIZE) % SIZE) * SIZE + ((x + SIZE) % SIZE)];
  const byte = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)));
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const o = (y * SIZE + x) * 4;
    data[o] = byte(0.5 + (at(x + 1, y) - at(x - 1, y)) * slope);
    data[o + 1] = byte(0.5 + (at(x, y + 1) - at(x, y - 1)) * slope);
    data[o + 2] = byte(at(x, y));
    data[o + 3] = byte(blotch(x, y));
  }
  const t = new THREE.DataTexture(data, SIZE, SIZE, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = 8;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/** 岩の肌：ごつごつした起伏に、波と生き物が掘った丸い穴が開く */
export const rockDetail = () => detailTexture(
  (x, y) => {
    let h = 0.5 * (1 - Math.abs(2 * tiled(x, y, 5, 1) - 1)) + 0.28 * (1 - Math.abs(2 * tiled(x, y, 11, 2) - 1)) + 0.14 * tiled(x, y, 27, 3) + 0.08 * tiled(x, y, 64, 4);
    h -= 0.22 * smooth(0.34, 0.12, cellular(x, y, 13, 5)) + 0.1 * smooth(0.36, 0.1, cellular(x, y, 34, 7));
    return h;
  },
  (x, y) => 0.5 * tiled(x, y, 4, 11) + 0.3 * tiled(x, y, 9, 12) + 0.2 * tiled(x, y, 31, 13),
  2.4,
);

/** サンゴの肌：ポリプ（サンゴの虫）の丸い粒が並ぶ */
export const polypDetail = () => detailTexture(
  (x, y) => smooth(0.62, 0.05, cellular(x, y, 26, 21)) * 0.8 + 0.2 * tiled(x, y, 7, 22),
  (x, y) => 0.55 * tiled(x, y, 5, 31) + 0.3 * tiled(x, y, 13, 32) + 0.15 * tiled(x, y, 50, 33),
  1.6,
);

/** 脳サンゴの肌：同じ幅の溝が、迷路のように曲がりくねる。同じ波長の波を、いろいろな向きに重ねて作る */
export function mazeDetail(): THREE.DataTexture {
  const next = randoms(77), waves: [number, number, number][] = [];
  // 端がつながるよう、縦横とも整数回くり返す波だけを使う
  for (let i = -14; i <= 14; i++) for (let j = 0; j <= 14; j++) if (Math.abs(Math.hypot(i, j) - 13) < 0.7) waves.push([i, j, next() * 6.2832]);
  const turn = (2 * Math.PI) / SIZE;
  return detailTexture((x, y) => {
    let sum = 0;
    for (const [i, j, phase] of waves) sum += Math.cos((i * x + j * y) * turn + phase);
    return smooth(0, 0.75, Math.abs(sum) / Math.sqrt(waves.length)) * 0.9 + 0.1 * tiled(x, y, 60, 41);
  }, (x, y) => 0.6 * tiled(x, y, 5, 42) + 0.4 * tiled(x, y, 17, 43), 1.8);
}

/** 白い砂。粒の明暗と、流れの作った細かい砂漣（波長およそ23cm）。nは、砂漣の傾きに合わせて傾ける */
export const WHITE_SAND = /* glsl */ `
uniform vec3 uSand, uSandShade;
vec3 whiteSand(vec2 p, float grain, inout vec3 n) {
  float phase = dot(p, vec2(0.45, 0.89)) * 27.0 + (vnoise(p * 0.9) - 0.5) * 9.0 + (vnoise(p * 0.23) - 0.5) * 21.0, seen = 1.0 - smoothstep(0.5, 1.5, fwidth(phase));
  n = normalize(n + vec3(0.45, 0.0, 0.89) * cos(phase) * 0.22 * seen);
  vec3 c = mix(uSandShade, uSand, 0.4 + 0.6 * grain) * (1.0 + 0.16 * sin(phase) * seen);
  // 近くでは、粒と、サンゴや貝のかけらが見える
  float close = 1.0 - smoothstep(0.004, 0.02, fwidth(p.x) + fwidth(p.y));
  c *= 1.0 + ((vnoise(p * 150.0) - 0.5) * 0.42 + (vnoise(p * 47.0) - 0.5) * 0.24) * close;
  return mix(c, uSandShade * 0.45, smoothstep(0.8, 0.88, vnoise(p * 31.0 + 9.0)) * close * 0.5);
}
`;

/** 3方向から貼って混ぜる。法線の傾きをbumpに入れ、xに高さ、yに色のむらを返す */
export const TRIPLANAR = /* glsl */ `
vec2 triplanar(sampler2D map, vec3 p, vec3 n, out vec3 bump) {
  // 斜めの面で模様が引き伸ばされて見えないよう、いちばん正面に近い向きをほとんどそのまま使う
  vec3 w = pow(abs(n), vec3(9.0));
  w /= w.x + w.y + w.z;
  vec4 a = texture2D(map, p.zy), b = texture2D(map, p.xz + 0.31), c = texture2D(map, p.xy + 0.67);
  bump = w.x * vec3(0.0, a.y - 0.5, a.x - 0.5) + w.y * vec3(b.x - 0.5, 0.0, b.y - 0.5) + w.z * vec3(c.x - 0.5, c.y - 0.5, 0.0);
  return w.x * a.zw + w.y * b.zw + w.z * c.zw;
}
// 高さの傾きで、法線を傾ける
vec3 bumped(vec3 n, vec3 bump, float strength) { return normalize(n - strength * (bump - n * dot(bump, n))); }
`;

/**
 * 海の中の岩。死んだサンゴや石灰岩の地に、短い藻と石灰藻、薄く広がるサンゴがまだらに付く。TRIPLANARの後に入れる。
 * broadは細かい凹凸を除いた面の向き、lifeは薄いサンゴの付く割合、nearは近さ（1が目の前）。rnに凹凸のある法線、grainに岩のむら（xが大きい、yが細かい）を返す
 */
export const REEF_ROCK = /* glsl */ `
uniform sampler2D uRockMap, uPolypMap;
uniform vec3 uRock, uAlgaeCoralline, uAlgaeBrown;
vec3 reefRock(vec3 wp, vec3 n, vec3 broad, float near, float life, out vec3 rn, out vec3 fine, out vec2 grain) {
  vec3 coarse, dots, unused;
  vec2 a = triplanar(uRockMap, wp / 2.9, broad, coarse), b = triplanar(uRockMap, wp / 0.7, broad, fine), d = triplanar(uPolypMap, wp / 0.35, broad, dots), wide = triplanar(uRockMap, wp / 5.3 + 0.4, broad, unused);
  grain = vec2(a.x, b.x);
  // くぼみと細かい穴は暗い。離れると、くり返しの柄に見えないよう、大きなむらだけを残す
  vec3 rock = uRock * mix(0.3, 1.1, mix(wide.x, a.x, 0.4 + 0.6 * near)) * mix(0.8, mix(0.25, 1.3, smoothstep(0.2, 0.75, b.x)), near);
  rock = mix(rock, uAlgaeBrown, smoothstep(0.4, 0.62, mix(wide.y, b.y, near)) * 0.55);
  rock = mix(rock, uAlgaeCoralline * (0.6 + 0.7 * b.x), smoothstep(0.5, 0.66, a.y) * mix(0.35, 0.75, near));
  vec3 crust = mix(mix(vec3(0.38, 0.25, 0.29), vec3(0.42, 0.37, 0.16), smoothstep(0.42, 0.47, wide.y)), vec3(0.48, 0.32, 0.18), smoothstep(0.55, 0.6, wide.y));
  float grown = smoothstep(0.5, 0.56, wide.x * 0.55 + a.y * 0.55) * life;
  rn = bumped(n, mix(coarse * 1.5 + fine * 0.6 * near, coarse + dots * near, grown), 1.8);
  return mix(rock, crust * (0.55 + 0.7 * d.x), grown * 0.85);
}
`;
