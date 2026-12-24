// 岩までの距離を、箱の中の格子に並べたもの。岩の表面の網（mesh.ts）と光の計算（light.ts）は、式ではなくこの格子を引く（速い）
import type { Distance } from "../terrain";

export interface DistanceGrid {
  nx: number; ny: number; nz: number;
  x0: number; y0: number; z0: number;
  /** 格子の間隔（m） */
  step: number;
  d: Float32Array;
}

/** 式の値を並べる。表面から遠い区画は、区画の角の値を補間して済ませる */
export function sampleDistance(dist: Distance, box: { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number }, step: number): DistanceGrid {
  const B = 4, size = (a: number, b: number) => Math.ceil((b - a) / step / B) * B + 1;
  const nx = size(box.x0, box.x1), ny = size(box.y0, box.y1), nz = size(box.z0, box.z1), d = new Float32Array(nx * ny * nz);
  const g: DistanceGrid = { nx, ny, nz, x0: box.x0, y0: box.y0, z0: box.z0, step, d };
  const at = (i: number, j: number, k: number) => dist(g.x0 + i * step, g.y0 + j * step, g.z0 + k * step);
  const cx = (nx - 1) / B + 1, cy = (ny - 1) / B + 1, cz = (nz - 1) / B + 1, corner = new Float32Array(cx * cy * cz);
  for (let k = 0; k < cz; k++) for (let j = 0; j < cy; j++) for (let i = 0; i < cx; i++) corner[(k * cy + j) * cx + i] = at(i * B, j * B, k * B);
  // 区画の対角の長さより遠ければ、区画の中に表面は無い（凹凸のぶんの余裕を見る）
  const far = B * step * Math.sqrt(3) * 1.25;
  for (let k = 0; k < cz - 1; k++) for (let j = 0; j < cy - 1; j++) for (let i = 0; i < cx - 1; i++) {
    const c = [0, 1, 2, 3, 4, 5, 6, 7].map((n) => corner[((k + (n >> 2)) * cy + j + ((n >> 1) & 1)) * cx + i + (n & 1)]);
    const skip = c.every((v) => v > far) || c.every((v) => v < -far);
    // となりの区画と重なる面は、となりに任せる（端の区画だけは自分で埋める）
    const W = k === cz - 2 ? B : B - 1, V = j === cy - 2 ? B : B - 1, U = i === cx - 2 ? B : B - 1;
    for (let w = 0; w <= W; w++) for (let v = 0; v <= V; v++) for (let u = 0; u <= U; u++) {
      const o = ((k * B + w) * ny + j * B + v) * nx + i * B + u;
      if (!skip) { d[o] = at(i * B + u, j * B + v, k * B + w); continue; }
      const a = u / B, b = v / B, e = w / B;
      d[o] = (1 - e) * ((1 - b) * ((1 - a) * c[0] + a * c[1]) + b * ((1 - a) * c[2] + a * c[3])) + e * ((1 - b) * ((1 - a) * c[4] + a * c[5]) + b * ((1 - a) * c[6] + a * c[7]));
    }
  }
  return g;
}

/** 格子の間を補間した距離。箱の外は、端の値 */
export function lookup(g: DistanceGrid, x: number, y: number, z: number): number {
  const { nx, ny, d } = g;
  const fx = Math.min(nx - 1.001, Math.max(0, (x - g.x0) / g.step)), fy = Math.min(ny - 1.001, Math.max(0, (y - g.y0) / g.step)), fz = Math.min(g.nz - 1.001, Math.max(0, (z - g.z0) / g.step));
  const i = fx | 0, j = fy | 0, k = fz | 0, a = fx - i, b = fy - j, c = fz - k, o = (k * ny + j) * nx + i, p = nx * ny;
  const lo = (d[o] * (1 - a) + d[o + 1] * a) * (1 - b) + (d[o + nx] * (1 - a) + d[o + nx + 1] * a) * b;
  const hi = (d[o + p] * (1 - a) + d[o + p + 1] * a) * (1 - b) + (d[o + p + nx] * (1 - a) + d[o + p + nx + 1] * a) * b;
  return lo * (1 - c) + hi * c;
}
