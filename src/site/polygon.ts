// 多角形の計算：面積・内外・中心・長い方向・格子の升への塗り。区画と航跡の両方で使う。
// 頂点は場面の座標 [x, z]（m）。最後の点は最初の点につながる（同じ点を繰り返さない）
import type { GridMeta, Pt } from "./types";

/** 格子の置き方（ファイル名を除いたもの） */
export type GridShape = Omit<GridMeta, "file">;

/** 面積（m²）。頂点の回る向きによらず正 */
export function areaOf(poly: readonly Pt[]): number {
  let s = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) s += poly[j][0] * poly[i][1] - poly[i][0] * poly[j][1];
  return Math.abs(s) / 2;
}

/** 点が内側にあるか */
export function inside(poly: readonly Pt[], x: number, z: number): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, az] = poly[i], [bx, bz] = poly[j];
    if ((az > z) !== (bz > z) && x < ((bx - ax) * (z - az)) / (bz - az) + ax) hit = !hit;
  }
  return hit;
}

/** 線分 ab までの距離（m） */
export function segmentDistance(x: number, z: number, a: Pt, b: Pt): number {
  const dx = b[0] - a[0], dz = b[1] - a[1], len = dx * dx + dz * dz;
  const t = len === 0 ? 0 : Math.min(1, Math.max(0, ((x - a[0]) * dx + (z - a[1]) * dz) / len));
  const ex = x - a[0] - dx * t, ez = z - a[1] - dz * t;
  return Math.sqrt(ex * ex + ez * ez); // 何十万回も呼ぶので、遅い Math.hypot は使わない
}

/** いちばん近い辺までの距離（m）。内側でも外側でも正 */
export function edgeDistance(poly: readonly Pt[], x: number, z: number): number {
  let d = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) d = Math.min(d, segmentDistance(x, z, poly[j], poly[i]));
  return d;
}

/** 重心と、面積の広がり（分散）。中心と長い方向を求めるのに使う */
function moments(poly: readonly Pt[]) {
  // 原点が遠いと桁落ちするので、最初の頂点からの相対で足す
  const [ox, oz] = poly[0];
  let a = 0, cx = 0, cz = 0, xx = 0, zz = 0, xz = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const x0 = poly[j][0] - ox, z0 = poly[j][1] - oz, x1 = poly[i][0] - ox, z1 = poly[i][1] - oz;
    const k = x0 * z1 - x1 * z0;
    a += k / 2;
    cx += ((x0 + x1) * k) / 6;
    cz += ((z0 + z1) * k) / 6;
    xx += ((x0 * x0 + x0 * x1 + x1 * x1) * k) / 12;
    zz += ((z0 * z0 + z0 * z1 + z1 * z1) * k) / 12;
    xz += ((x0 * z1 + 2 * x0 * z0 + 2 * x1 * z1 + x1 * z0) * k) / 24;
  }
  const x = cx / a, z = cz / a;
  return { x: x + ox, z: z + oz, xx: xx / a - x * x, zz: zz / a - z * z, xz: xz / a - x * z };
}

/** 辺からいちばん遠い内側の点。升を4つに割りながら、見込みのある所だけを細かく探す（polylabel と同じ考え方） */
function deepestInside(poly: readonly Pt[], precision = 0.5): { p: Pt; d: number } {
  const xs = poly.map((p) => p[0]), zs = poly.map((p) => p[1]);
  const x0 = Math.min(...xs), z0 = Math.min(...zs), w = Math.max(...xs) - x0, h = Math.max(...zs) - z0;
  const signed = (x: number, z: number) => (inside(poly, x, z) ? 1 : -1) * edgeDistance(poly, x, z);
  const cell = (x: number, z: number, half: number) => ({ x, z, half, d: signed(x, z) });
  const size = Math.min(w, h) / 2;
  const queue: ReturnType<typeof cell>[] = [];
  for (let x = x0; x < x0 + w; x += size) for (let z = z0; z < z0 + h; z += size) queue.push(cell(x + size / 2, z + size / 2, size / 2));
  let best = queue.reduce((a, b) => (b.d > a.d ? b : a));
  while (queue.length) {
    const c = queue.pop()!;
    if (c.d > best.d) best = c;
    // この升の中で望める最大の距離が、今の最大とほとんど変わらなければ、割らずに捨てる
    if (c.d + c.half * Math.SQRT2 <= best.d + precision) continue;
    const q = c.half / 2;
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) queue.push(cell(c.x + sx * q, c.z + sz * q, q));
  }
  return { p: [best.x, best.z], d: best.d };
}

/**
 * 名札や視点に使う中心。必ず内側に入る。
 * ふつうは重心。曲がった形では重心が縁の近くや外へ出るので、そのときは辺からいちばん遠い点にする
 */
export function centerOf(poly: readonly Pt[]): Pt {
  const m = moments(poly), wide = deepestInside(poly);
  return inside(poly, m.x, m.z) && edgeDistance(poly, m.x, m.z) >= wide.d * 0.6 ? [m.x, m.z] : wide.p;
}

/** いちばん長く伸びている向き（単位の長さ）。東向き、真南北に近い形では南向きにそろえる */
export function longDirection(poly: readonly Pt[]): Pt {
  const m = moments(poly);
  const t = Math.atan2(2 * m.xz, m.xx - m.zz) / 2;
  const x = Math.cos(t), z = Math.sin(t);
  const turn = Math.abs(x) >= Math.abs(z) ? x < 0 : z < 0;
  return turn ? [-x, -z] : [x, z];
}

/** 内側の点 p を通り dir の向きに引いた直線のうち、多角形の中に収まる区間の両端 */
export function chord(poly: readonly Pt[], p: Pt, dir: Pt): [Pt, Pt] {
  let lo = -Infinity, hi = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const ax = poly[j][0] - p[0], az = poly[j][1] - p[1], bx = poly[i][0] - p[0], bz = poly[i][1] - p[1];
    // 直線の右にあるか左にあるか。両端で符号が違う辺だけが交わる
    const sa = dir[0] * az - dir[1] * ax, sb = dir[0] * bz - dir[1] * bx;
    if ((sa > 0) === (sb > 0)) continue;
    const k = sa / (sa - sb), t = (ax + (bx - ax) * k) * dir[0] + (az + (bz - az) * k) * dir[1];
    if (t <= 0) lo = Math.max(lo, t);
    else hi = Math.min(hi, t);
  }
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) throw new RangeError("点が多角形の外にある");
  return [[p[0] + dir[0] * lo, p[1] + dir[1] * lo], [p[0] + dir[0] * hi, p[1] + dir[1] * hi]];
}

/** 中心が多角形の内側に入る升の番号（行 × cols + 列）。格子の並びの順 */
export function cellsIn(poly: readonly Pt[], g: GridShape): Uint32Array {
  const zs = poly.map((p) => p[1]);
  const r0 = Math.max(0, Math.floor((Math.min(...zs) - g.z0) / g.step)), r1 = Math.min(g.rows - 1, Math.ceil((Math.max(...zs) - g.z0) / g.step));
  const out: number[] = [];
  for (let r = r0; r <= r1; r++) {
    const z = g.z0 + (r + 0.5) * g.step, cross: number[] = [];
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [ax, az] = poly[i], [bx, bz] = poly[j];
      if ((az > z) !== (bz > z)) cross.push(((bx - ax) * (z - az)) / (bz - az) + ax);
    }
    cross.sort((a, b) => a - b);
    // 行と辺の交わりを左から2つずつ組にすると、その間が内側
    for (let k = 0; k + 1 < cross.length; k += 2) {
      const c0 = Math.max(0, Math.ceil((cross[k] - g.x0) / g.step - 0.5)), c1 = Math.min(g.cols, Math.ceil((cross[k + 1] - g.x0) / g.step - 0.5));
      for (let c = c0; c < c1; c++) out.push(r * g.cols + c);
    }
  }
  return Uint32Array.from(out);
}
