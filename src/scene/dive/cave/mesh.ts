// 距離の格子から、岩の表面の網を作る（サーフェスネット法）。
// 表面が通る格子の区画ごとに点を1つ置き、隣り合う区画の点を四角形でつなぐ
import { awayFromRock, type Distance } from "../terrain";
import type { DistanceGrid } from "./grid";

export interface RockMesh {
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
  const position = Float32Array.from(pos), normal = new Float32Array(pos.length);
  for (let i = 0; i < pos.length; i += 3) {
    const n = awayFromRock(dist, pos[i], pos[i + 1], pos[i + 2], step * 0.45);
    normal[i] = n.x; normal[i + 1] = n.y; normal[i + 2] = n.z;
  }
  return { position, normal, index: Uint32Array.from(index) };
}
