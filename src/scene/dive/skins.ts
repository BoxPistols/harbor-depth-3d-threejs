// 岩やサンゴの、表面の細かい模様の画像。乱数から計算して作り、端がつながるので、どこまでも繰り返せる。
// Three.jsに依存しない純粋な計算なので、別の働き手（parts.worker.ts）で作れる
import { hash3, mix, randoms, smooth } from "./noise";

/** 画像の一辺の画素の数 */
export const SIZE = 256;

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
function pixels(height: (x: number, y: number) => number, blotch: (x: number, y: number) => number, slope: number): Uint8Array<ArrayBuffer> {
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
  return data;
}

/** 岩の肌：ごつごつした起伏に、波と生き物が掘った丸い穴が開く */
export const rockSkin = () => pixels(
  (x, y) => {
    let h = 0.5 * (1 - Math.abs(2 * tiled(x, y, 5, 1) - 1)) + 0.28 * (1 - Math.abs(2 * tiled(x, y, 11, 2) - 1)) + 0.14 * tiled(x, y, 27, 3) + 0.08 * tiled(x, y, 64, 4);
    h -= 0.22 * smooth(0.34, 0.12, cellular(x, y, 13, 5)) + 0.1 * smooth(0.36, 0.1, cellular(x, y, 34, 7));
    return h;
  },
  (x, y) => 0.5 * tiled(x, y, 4, 11) + 0.3 * tiled(x, y, 9, 12) + 0.2 * tiled(x, y, 31, 13),
  2.4,
);

/** サンゴの肌：ポリプ（サンゴの虫）の丸い粒が並ぶ */
export const polypSkin = () => pixels(
  (x, y) => smooth(0.62, 0.05, cellular(x, y, 26, 21)) * 0.8 + 0.2 * tiled(x, y, 7, 22),
  (x, y) => 0.55 * tiled(x, y, 5, 31) + 0.3 * tiled(x, y, 13, 32) + 0.15 * tiled(x, y, 50, 33),
  1.6,
);

/** 脳サンゴの肌：同じ幅の溝が、迷路のように曲がりくねる。同じ波長の波を、いろいろな向きに重ねて作る */
export function mazeSkin(): Uint8Array<ArrayBuffer> {
  const next = randoms(77), waves: [number, number, number][] = [];
  // 端がつながるよう、縦横とも整数回くり返す波だけを使う
  for (let i = -14; i <= 14; i++) for (let j = 0; j <= 14; j++) if (Math.abs(Math.hypot(i, j) - 13) < 0.7) waves.push([i, j, next() * 6.2832]);
  const turn = (2 * Math.PI) / SIZE;
  return pixels((x, y) => {
    let sum = 0;
    for (const [i, j, phase] of waves) sum += Math.cos((i * x + j * y) * turn + phase);
    return smooth(0, 0.75, Math.abs(sum) / Math.sqrt(waves.length)) * 0.9 + 0.1 * tiled(x, y, 60, 41);
  }, (x, y) => 0.6 * tiled(x, y, 5, 42) + 0.4 * tiled(x, y, 17, 43), 1.8);
}
