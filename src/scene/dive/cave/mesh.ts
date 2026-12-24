// 距離の格子から、岩の表面の網を作る（サーフェスネット法）。
// 表面が通る格子の区画ごとに点を1つ置き、隣り合う区画の点を四角形でつなぐ
import { awayFromRock, type Distance, type Vec3 } from "../terrain";
import type { DistanceGrid } from "./grid";

interface RockMesh {
  position: Float32Array;
  normal: Float32Array;
  index: Uint32Array;
}

/** 法線は、格子より細かい凹凸も出るよう、式から求める */
export function surfaceNets(g: DistanceGrid, dist: Distance): RockMesh {
  const { nx, ny, nz, d, step } = g, row = nx, slab = nx * ny;
  const cell = new Int32Array(nx * ny * nz).fill(-1), pos: number[] = [], index: number[] = [];
  const corner = [0, 1, row, row + 1, slab, slab + 1, slab + row, slab + row + 1];
  const edges = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const o = k * slab + j * row + i;
    let mask = 0;
    for (let n = 0; n < 8; n++) if (d[o + corner[n]] < 0) mask |= 1 << n;
    if (mask === 0 || mask === 255) continue;
    // 点は、区画の辺を表面が横切る位置の平均に置く
    let x = 0, y = 0, z = 0, count = 0;
    for (const [a, b] of edges) {
      if (((mask >> a) & 1) === ((mask >> b) & 1)) continue;
      const da = d[o + corner[a]], t = da / (da - d[o + corner[b]]);
      x += (a & 1) + t * ((b & 1) - (a & 1)); y += ((a >> 1) & 1) + t * (((b >> 1) & 1) - ((a >> 1) & 1)); z += (a >> 2) + t * ((b >> 2) - (a >> 2));
      count++;
    }
    cell[o] = pos.length / 3;
    pos.push(g.x0 + (i + x / count) * step, g.y0 + (j + y / count) * step, g.z0 + (k + z / count) * step);
  }
  const quad = (a: number, b: number, c: number, e: number, flip: boolean) => {
    if (flip) index.push(a, c, b, a, e, c); else index.push(a, b, c, a, c, e);
  };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const o = k * slab + j * row + i, here = d[o] < 0;
    if (here !== d[o + 1] < 0) quad(cell[o], cell[o - row], cell[o - row - slab], cell[o - slab], !here);
    if (here !== d[o + row] < 0) quad(cell[o], cell[o - slab], cell[o - slab - 1], cell[o - 1], !here);
    if (here !== d[o + slab] < 0) quad(cell[o], cell[o - 1], cell[o - 1 - row], cell[o - row], !here);
  }
  return trimmed(pos, index, (p) => awayFromRock(dist, p[0], p[1], p[2], step * 0.45));
}

/** 頂点がこの数より少ないかたまりは、本体から離れて浮いた岩のかけらとみなして捨てる */
const CRUMB = 200;

/** つながっている頂点をかたまりに分け、小さいかけらを捨てて、残りの頂点に法線を付ける */
function trimmed(pos: number[], index: number[], normalAt: (p: number[]) => Vec3): RockMesh {
  const n = pos.length / 3, group = Int32Array.from({ length: n }, (_, i) => i), size = new Int32Array(n), to = new Int32Array(n).fill(-1);
  const root = (i: number) => { while (group[i] !== i) i = group[i] = group[group[i]]; return i; };
  for (let i = 0; i < index.length; i += 3) { group[root(index[i])] = root(index[i + 1]); group[root(index[i + 1])] = root(index[i + 2]); }
  for (let i = 0; i < n; i++) size[root(i)]++;
  const position: number[] = [], normal: number[] = [];
  for (let i = 0; i < n; i++) {
    if (size[root(i)] < CRUMB) continue;
    to[i] = position.length / 3;
    const p = pos.slice(i * 3, i * 3 + 3), v = normalAt(p);
    position.push(...p);
    normal.push(v.x, v.y, v.z);
  }
  return { position: Float32Array.from(position), normal: Float32Array.from(normal), index: Uint32Array.from(index.filter((i) => to[i] >= 0), (i) => to[i]) };
}
