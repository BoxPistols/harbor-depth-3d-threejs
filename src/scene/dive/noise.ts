// なめらかな乱数。同じ位置にはいつも同じ値を返すので、作り直しても同じ形・同じ並びになる

/** 整数3つから0〜1の乱数を作る */
export function hash3(x: number, y: number, z: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1440662683);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const ease = (t: number) => t * t * (3 - 2 * t);
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
export const smooth = (a: number, b: number, v: number) => ease(clamp01((v - a) / (b - a)));

/** 格子の8点の乱数を補間した値（-1〜1）。格子の間隔は1 */
export function noise3(x: number, y: number, z: number): number {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const u = ease(x - ix), v = ease(y - iy), w = ease(z - iz);
  const near = mix(mix(hash3(ix, iy, iz), hash3(ix + 1, iy, iz), u), mix(hash3(ix, iy + 1, iz), hash3(ix + 1, iy + 1, iz), u), v);
  const far = mix(mix(hash3(ix, iy, iz + 1), hash3(ix + 1, iy, iz + 1), u), mix(hash3(ix, iy + 1, iz + 1), hash3(ix + 1, iy + 1, iz + 1), u), v);
  return mix(near, far, w) * 2 - 1;
}

/** 0〜1の乱数の列。同じ種からは同じ列になる */
export function randoms(seed: number): () => number {
  let s = seed | 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) | 0) >>> 0) / 4294967296;
}
