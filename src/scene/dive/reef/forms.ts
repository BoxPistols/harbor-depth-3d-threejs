// サンゴなどの形。式と乱数から作る。どれも半径を1、根元をy=0とし、置くときに実寸へ伸ばす。
// 近く・中ほど・遠くで見る3段の細かさ（level）の形を、同じ作り方で作る。
// Three.jsに依存しない純粋な計算なので、別の働き手（parts.worker.ts）で作れる
import { mix, noise3, randoms, smooth } from "../noise";
import type { Vec3 } from "../terrain";
import type { Kind } from "./plant";

const vec = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
const cross = (a: Vec3, b: Vec3) => vec(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
const unit = ({ x, y, z }: Vec3) => { const l = Math.hypot(x, y, z) || 1; return vec(x / l, y / l, z / l); };
const along = (p: Vec3, d: Vec3, t: number) => vec(p.x + d.x * t, p.y + d.y * t, p.z + d.z * t);

/** できた形。growは、根元が0・育つ先が1（色と陰に使う） */
export interface Shape { position: Float32Array; normal: Float32Array; grow: Float32Array; index: Uint32Array }

/** 点と面を足していく入れ物 */
class Form {
  private pos: number[] = [];
  private grow: number[] = [];
  private index: number[] = [];

  private add(p: Vec3, grow: number): number { this.pos.push(p.x, p.y, p.z); this.grow.push(grow); return this.grow.length - 1; }

  /** 格子の面。atは、縦の割合uと横の割合vから点と育ちを返す。closedなら横の端をつなぐ */
  sheet(rows: number, cols: number, closed: boolean, at: (u: number, v: number) => [Vec3, number]) {
    const start = this.grow.length, across = closed ? cols : cols + 1;
    for (let r = 0; r <= rows; r++) for (let c = 0; c < across; c++) { const [p, g] = at(r / rows, c / cols); this.add(p, g); }
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const a = start + r * across + c, b = start + r * across + ((c + 1) % across);
      this.index.push(a, a + across, b, b, a + across, b + across);
    }
  }

  /** 枝。aからbへ、太さがraからrbへ変わる。roundなら先を丸めて閉じ、でなければ開けておく（次の枝がつながる所） */
  branch(a: Vec3, b: Vec3, ra: number, rb: number, ga: number, gb: number, sides: number, round: boolean) {
    const reach = vec(b.x - a.x, b.y - a.y, b.z - a.z), len = Math.hypot(reach.x, reach.y, reach.z), d = unit(reach);
    const u = unit(cross(Math.abs(d.y) > 0.9 ? vec(1, 0, 0) : vec(0, 1, 0), d)), w = cross(d, u), start = this.grow.length;
    const rings: [number, number, number][] = [[0, ra, ga], [len, rb, gb]];
    if (round && sides > 5) rings.push([len + rb * 0.5, rb * 0.84, gb], [len + rb * 0.85, rb * 0.48, gb]);
    else if (round) rings.push([len + rb * 0.75, rb * 0.55, gb]);
    for (const [t, r, g] of rings) for (let k = 0; k < sides; k++) {
      const c = Math.cos((k / sides) * 6.2832) * r, s = Math.sin((k / sides) * 6.2832) * r;
      this.add(vec(a.x + d.x * t + u.x * c + w.x * s, a.y + d.y * t + u.y * c + w.y * s, a.z + d.z * t + u.z * c + w.z * s), g);
    }
    for (let r = 0; r < rings.length - 1; r++) for (let k = 0; k < sides; k++) {
      const p = start + r * sides + k, q = start + r * sides + ((k + 1) % sides);
      this.index.push(p, q, p + sides, q, q + sides, p + sides);
    }
    if (!round) return;
    const [t, r] = rings[rings.length - 1], tip = this.add(along(a, d, t + r * 0.6), gb), last = tip - sides;
    for (let k = 0; k < sides; k++) this.index.push(last + k, last + ((k + 1) % sides), tip);
  }

  /** 小さいとげ。3枚の面だけの、とがった枝 */
  spike(a: Vec3, b: Vec3, r: number, ga: number, gb: number) {
    const at = [0, 2.0944, 4.1888].map((t) => this.add(vec(a.x + Math.cos(t) * r, a.y, a.z + Math.sin(t) * r), ga)), tip = this.add(b, gb);
    for (let k = 0; k < 3; k++) this.index.push(at[(k + 1) % 3], at[k], tip);
  }

  /** 面の向きは、まわりの三角形の向きを、広さに応じて平均する */
  shape(): Shape {
    const { pos, index } = this, normal = new Float32Array(pos.length), at = (i: number) => vec(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
    for (let i = 0; i < index.length; i += 3) {
      const a = at(index[i]), b = at(index[i + 1]), c = at(index[i + 2]), n = cross(vec(b.x - a.x, b.y - a.y, b.z - a.z), vec(c.x - a.x, c.y - a.y, c.z - a.z));
      for (let k = 0; k < 3; k++) { const o = index[i + k] * 3; normal[o] += n.x; normal[o + 1] += n.y; normal[o + 2] += n.z; }
    }
    for (let i = 0; i < normal.length; i += 3) { const n = unit(vec(normal[i], normal[i + 1], normal[i + 2])); normal[i] = n.x; normal[i + 1] = n.y; normal[i + 2] = n.z; }
    return { position: Float32Array.from(pos), normal, grow: Float32Array.from(this.grow), index: Uint32Array.from(index) };
  }
}

/** 形の細かさ。0が近く、1が中ほど、2が遠く */
export const LEVELS = [0, 1, 2] as const;
export type Level = (typeof LEVELS)[number];
type Grow = (f: Form, seed: number, level: Level) => void;

/** 向きdを、角度turnだけ乱数の方へ曲げる。liftは上へ向く強さ */
function bend(d: Vec3, turn: number, lift: number, next: () => number): Vec3 {
  const a = next() * 6.2832, b = Math.sqrt(next());
  const x = d.x + Math.cos(a) * turn * b, y = d.y + (next() - 0.5) * turn + lift, z = d.z + Math.sin(a) * turn * b, l = Math.hypot(x, y, z) || 1;
  return vec(x / l, y / l, z / l);
}

/** 枝サンゴ：細い枝が分かれながら、上と外へ伸びる */
const stag: Grow = (f, seed, level) => {
  const next = randoms(seed), sides = [5, 3, 3][level], thick = [1, 1.5, 2][level], tips = [3, 2, 1][level];
  const grow = (p: Vec3, d: Vec3, len: number, r: number, order: number) => {
    const last = order === tips, q = along(p, d, len), g = Math.min(1, Math.hypot(q.x, q.y * 1.3, q.z));
    f.branch(p, q, r, last ? r * 0.62 : r * 0.86, Math.min(1, Math.hypot(p.x, p.y * 1.3, p.z)) ** 1.5 * 0.75, last ? 1 : g ** 1.5 * 0.75, sides, last || level === 0);
    if (last) return;
    const forks = order === 0 && level < 2 ? 3 : 2 + (next() < 0.4 ? 1 : 0);
    for (let i = 0; i < forks; i++) grow(q, bend(d, 0.85, 0.22, next), len * (level < 2 ? 0.62 + 0.4 * next() : 1.3), r * 0.84, order + 1);
    // 枝の途中からも、短い枝が出る
    if (level === 0) grow(along(p, d, len * (0.35 + 0.4 * next())), bend(d, 1.3, 0.3, next), len * 0.5, r * 0.7, 3);
  };
  const trunks = [9, 7, 5][level];
  for (let i = 0; i < trunks; i++) {
    const a = ((i + next() * 0.7) / trunks) * 6.2832, out = i % 3 === 0 ? 0.35 : 1.15;
    const l = Math.hypot(out, 0.75);
    grow(vec(Math.cos(a) * 0.12, 0, Math.sin(a) * 0.12), vec((Math.cos(a) * out) / l, 0.75 / l, (Math.sin(a) * out) / l), 0.3 + 0.1 * next(), 0.052 * thick, 0);
  }
};

/** 半球の上に、指のような短い枝が並ぶ株 */
const bush: Grow = (f, seed, level) => {
  const next = randoms(seed), n = [84, 26, 11][level], sides = [6, 3, 3][level], long = level < 2;
  // 指の間から見える奥は、かげになって暗い
  dome(f, seed, [5, 3, 2][level], [12, 8, 6][level], long ? 0.62 : 0.72, 0.5, 0.15, 0.1, 0.05, [0.2, 0.5, 0.9][level]);
  for (let i = 0; i < n; i++) {
    const up = 1 - ((i + 0.5) / n) * 0.98, a = i * 2.39996 + next() * 0.3, h = Math.sqrt(1 - up * up);
    const d = bend(vec(Math.cos(a) * h, up * 0.9 + 0.12, Math.sin(a) * h), 0.22, 0.05, next), from = along(vec(0, 0, 0), vec(d.x, d.y * 0.85, d.z), 0.5), len = 0.34 + 0.16 * next(), r = [0.075, 0.13, 0.2][level] * (0.8 + 0.4 * next());
    const mid = along(from, d, len * (long ? 0.55 : 1));
    f.branch(from, mid, r, r * 1.05, 0.05, 0.6, sides, false);
    if (long) f.branch(mid, along(mid, bend(d, 0.5, 0.05, next), len * 0.45), r * 1.05, r * 0.8, 0.6, 1, sides, true);
  }
};

/** こぶのある半球 */
function dome(f: Form, seed: number, rows: number, cols: number, radius: number, tall: number, lump: number, fineLump: number, low = 0.2, high = 1) {
  f.sheet(rows, cols, true, (u, v) => {
    const a = u * 1.72, t = v * 6.2832, x = Math.sin(a) * Math.cos(t), y = Math.cos(a), z = Math.sin(a) * Math.sin(t);
    const r = radius * (1 + lump * noise3(x * 1.7 + seed, y * 1.7, z * 1.7) + fineLump * (Math.abs(noise3(x * 3.4, y * 3.4 + seed, z * 3.4)) * 2 - 0.4));
    return [vec(x * r, Math.max(-0.08, y * r * (tall / 0.75)), z * r), mix(low, high, smooth(-0.1, 0.75, y))];
  });
}

/** 塊サンゴ：大小のこぶが重なった、なだらかな山 */
const massive: Grow = (f, seed, level) => dome(f, seed, [36, 10, 5][level], [64, 18, 9][level], 1, 0.78, 0.2, 0.2);
/** 脳サンゴ：まるい半球。溝の模様は画像で付ける */
const brain: Grow = (f, seed, level) => dome(f, seed, [18, 7, 4][level], [36, 12, 8][level], 1, 0.75, 0.1, 0.03);

/** テーブルサンゴ：短い柄の上に、平らに広がる。上には短い枝がびっしり立ち、育つ縁ほど細かく、外へ寝る */
const table: Grow = (f, seed, level) => {
  const next = randoms(seed), cols = [72, 36, 14][level], height = 0.36, tilt = 0.12 * (next() - 0.5);
  // 縁は、枝の列ごとに伸び方が違うので、ぎざぎざになる
  const rim = (v: number) => {
    const c = Math.cos(v * 6.2832), s = Math.sin(v * 6.2832);
    return 0.86 + 0.2 * noise3(c * 1.4 + seed, 1, s * 1.4) + 0.12 * noise3(c * 4, seed, s * 4) + (level < 2 ? 0.07 * noise3(c * 13, seed, s * 13) : 0);
  };
  const top = (x: number, z: number) => height + tilt * x + 0.09 * (x * x + z * z) + 0.05 * noise3(x * 2.4, seed, z * 2.4) + 0.025 * noise3(x * 7, seed, z * 7);
  const on = (u: number, v: number, drop: number): Vec3 => { const r = rim(v) * u, x = r * Math.cos(v * 6.2832), z = r * Math.sin(v * 6.2832); return vec(x, top(x, z) - drop, z); };
  f.sheet([7, 4, 2][level], cols, true, (u, v) => [on(Math.max(0.02, u), v, 0), mix(0.3, 0.92, u ** 3)]);
  // 裏側は、柄へ向かって細くなる
  f.sheet([4, 4, 2][level], cols, true, (u, v) => { const k = 1 - u, p = on(Math.max(0.12, k), v, 0.02 + 0.06 * u); p.y = mix(p.y, -0.05, smooth(0.7, 1, u)); return [p, 0.75 * k ** 6]; });
  const n = [1150, 260, 0][level], big = [1, 1.9, 0][level];
  for (let i = 0; i < n; i++) {
    const u = Math.min(1.01, ((i + 0.5) / n) ** 0.43 + 0.03 * next()), v = (i * 0.381966 + next() * 0.02) % 1, p = on(u, v, 0.012), lean = u ** 4 * 1.5, a = v * 6.2832, h = (0.045 + 0.04 * next()) * (level ? 1.3 : 1) * (1 - 0.35 * u ** 6);
    f.spike(p, vec(p.x + Math.cos(a) * h * lean + (next() - 0.5) * 0.035, p.y + h * (1 - 0.5 * u ** 6), p.z + Math.sin(a) * h * lean + (next() - 0.5) * 0.035), 0.017 * big, 0.25 + 0.4 * u, 0.7 + 0.3 * u);
  }
};

/** 葉のように薄い板が、巻きながら重なる。面には放射状の筋が走り、縁は細かく波打つ */
const plate: Grow = (f, seed, level) => {
  const next = randoms(seed), n = [17, 9, 6][level];
  for (let i = 0; i < n; i++) {
    const a = i * 2.39996 + next() * 0.9, inner = i / n, reach = mix(1, 0.42, inner) * (0.85 + 0.25 * next()), base = 0.02 + 0.3 * inner, rise = mix(0.22, 0.62, inner), wide = 0.95 + 0.5 * next(), wave = next() * 6;
    f.sheet([6, 4, 2][level], [30, 14, 6][level], false, (u, v) => {
      const s = (v - 0.5) * 2, t = a + s * wide * (0.45 + 0.55 * u), edge = 0.16 * noise3(s * 2.6, seed + i, 5) + (level < 2 ? 0.1 * noise3(s * 8, seed + i, 9) : 0), r = 0.08 + (reach - 0.08) * u * (1 - 0.24 * s ** 4 + edge * u);
      const ruffle = 0.09 * u * u * Math.sin(s * 5.5 + wave) + (level < 2 ? 0.05 * u ** 3 * Math.sin(s * 14 + wave * 2) : 0) + 0.08 * u * noise3(s * 4, seed + i, u * 3) + (level === 0 ? 0.012 * u * Math.sin(s * 47) : 0);
      return [vec(Math.cos(t) * r, base + rise * u ** 1.7 + ruffle, Math.sin(t) * r), mix(0.12, 1, u ** 2.2)];
    });
  }
};

/** やわらかいサンゴ：太い柄の上に、縁が波打つかさが載る */
const leather: Grow = (f, seed, level) => {
  const next = randoms(seed), folds = 4 + Math.floor(next() * 4), turn = next() * 6;
  f.sheet([4, 2, 1][level], [12, 7, 5][level], true, (u, v) => { const r = mix(0.36, 0.3, u) * (1 + 0.1 * Math.sin(v * 12.6 + seed)); return [vec(Math.cos(v * 6.2832) * r, u * 0.5, Math.sin(v * 6.2832) * r), 0.25 * u]; });
  const cap = (u: number, v: number): Vec3 => {
    const a = v * 6.2832, wave = Math.sin(a * folds + turn) + 0.5 * Math.sin(a * (folds * 2 + 1) - turn), r = u * (0.92 + 0.08 * wave);
    return vec(Math.cos(a) * r, 0.52 + 0.14 * Math.sin(u * 2.4) + 0.16 * u ** 3 * wave - 0.12 * u ** 4, Math.sin(a) * r);
  };
  f.sheet([8, 4, 2][level], [44, 18, 10][level], true, (u, v) => [cap(Math.max(0.03, u), v), 0.55 + 0.45 * u]);
  if (level < 2) f.sheet([3, 1][level], [44, 18][level], true, (u, v) => { const p = cap(mix(1, 0.3, u), v); p.y -= 0.02 + 0.06 * u; return [p, 0.4 * (1 - u) + 0.1]; });
  if (level > 0) return;
  // かさの上に、短いポリプが立つ
  for (let i = 0; i < 700; i++) {
    const p = cap(Math.sqrt((i + 0.5) / 700), (i * 0.381966) % 1);
    f.spike(p, vec(p.x + (next() - 0.5) * 0.03, p.y + 0.05, p.z + (next() - 0.5) * 0.03), 0.012, 0.55, 1);
  }
};

/** うちわのような、平たい網の形のサンゴ（ヤギの仲間）。根元から外へ点を並べ、内側のいちばん近い点とつないで枝にする */
const fan: Grow = (f, seed, level) => {
  const rows = [17, 10, 6][level], next = randoms(seed), step = 1.35 / rows, thick = [0.0085, 0.0125, 0.02][level], nodes: { p: Vec3; from: number; load: number; grow: number }[] = [{ p: vec(0, -0.08, 0), from: 0, load: 0, grow: 0 }];
  let inner = [0];
  for (let r = 1; r <= rows; r++) {
    const t = r / rows, radius = 0.1 + 1.3 * t, half = 1.3 * smooth(-0.05, 0.4, t), count = Math.max(1, Math.round((2 * half * radius) / (step * 0.85))), row: number[] = [];
    for (let k = 0; k < count; k++) {
      const a = half * (((k + 0.5 + 0.7 * (next() - 0.5)) / count) * 2 - 1), out = radius + step * 0.5 * (next() - 0.5);
      // 縁の形は、群体ごとにいびつになる
      if (out > 1.35 * (0.86 + 0.32 * noise3(a * 2.2, seed, 1)) * (1 - 0.12 * a * a)) continue;
      const x = Math.sin(a) * out, y = Math.cos(a) * out, p = vec(x, y, 0.16 * noise3(x * 1.3, y * 1.3, seed)), far = (i: number) => Math.hypot(nodes[i].p.x - x, nodes[i].p.y - y);
      row.push(nodes.length);
      nodes.push({ p, from: inner.reduce((m, i) => (far(i) < far(m) ? i : m)), load: 1, grow: 0.15 + 0.85 * t });
    }
    if (row.length) inner = row;
  }
  // 先にたくさんの枝が付く所ほど太い
  for (let i = nodes.length - 1; i > 0; i--) nodes[nodes[i].from].load += nodes[i].load;
  nodes.forEach(({ p, from, load, grow }, i) => {
    if (!i) return;
    const r = thick * load ** 0.34, parent = nodes[from];
    f.branch(parent.p, p, r * 1.1, r, parent.grow, grow, 3, false);
    // となりの枝とも、所々でつながる
    const side = nodes[i + 1];
    if (side && Math.hypot(side.p.x - p.x, side.p.y - p.y) < step * 1.5 && next() < 0.6) f.branch(p, side.p, thick, thick, grow, side.grow, 3, false);
  });
};

/** 木の形のやわらかいサンゴ（ウミトサカの仲間）：透ける幹の先に、色の付いたポリプのかたまりが付く */
const tree: Grow = (f, seed, level) => {
  const next = randoms(seed), arms = [15, 9, 6][level], sides = [5, 4, 3][level];
  f.branch(vec(0, 0, 0), vec(0, 1.1, 0), 0.2, 0.09, 0, 0.3, [9, 5, 3][level], true);
  for (let i = 0; i < arms; i++) {
    const h = 0.3 + 0.85 * (i / arms), a = i * 2.39996 + next(), reach = mix(0.8, 0.3, i / arms) * (0.8 + 0.4 * next()), root = vec(0, h, 0), end = vec(Math.cos(a) * reach, h + 0.15 + 0.2 * next(), Math.sin(a) * reach);
    f.branch(root, end, 0.075, 0.045, 0.2, 0.35, [5, 3, 3][level], false);
    const puffs = [13, 4, 2][level];
    for (let k = 0; k < puffs; k++) {
      const t = 0.4 + 0.75 * next(), c = vec(mix(root.x, end.x, t), mix(root.y, end.y, t), mix(root.z, end.z, t)), d = bend(vec(0, 0.2, 0), 1.6, 0, next), r = [0.05, 0.1, 0.16][level] * (0.8 + 0.5 * next());
      f.branch(along(c, d, 0.02), along(c, d, 0.1 + 0.05 * next()), r * 0.6, r, 0.6, 1, sides, true);
    }
  }
};

/** 海綿：口の開いた筒が、寄り集まって立つ */
const sponge: Grow = (f, seed, level) => {
  const next = randoms(seed), tubes = 3 + Math.floor(next() * 3);
  for (let i = 0; i < tubes; i++) {
    const a = (i / tubes) * 6.2832 + next(), out = i === 0 ? 0 : 0.45, h = mix(1.6, 0.7, i / tubes) * (0.85 + 0.3 * next()), r = 0.26 * (0.8 + 0.4 * next()), lean = 0.2;
    // 外側を上へ、口で折り返して、内側を下へ
    f.sheet([12, 6, 3][level], [14, 7, 5][level], true, (u, v) => {
      const outside = u < 0.72, k = outside ? u / 0.72 : 1 - (u - 0.72) / 0.28 * 0.55, t = v * 6.2832, ridge = 1 + 0.07 * Math.sin(t * 7 + i);
      const w = (outside ? r * (0.7 + 0.45 * Math.sin(k * 2.3)) : r * 0.62) * ridge, y = h * k;
      return [vec(Math.cos(a) * (out + lean * k) + Math.cos(t) * w, y, Math.sin(a) * (out + lean * k) + Math.sin(t) * w), outside ? 0.25 + 0.75 * k : 0.02 + 0.5 * Math.max(0, k - 0.55)];
    });
  }
};

/** イソギンチャク：低い台から、触手がびっしり伸びる */
const anemone: Grow = (f, seed, level) => {
  const next = randoms(seed), n = [190, 60, 16][level];
  dome(f, seed, level < 2 ? 4 : 2, level < 2 ? 12 : 6, 0.72, 0.28, 0.1, 0.05, 0.05, 0.15);
  for (let i = 0; i < n; i++) {
    const s = Math.sqrt((i + 0.5) / n), a = i * 2.39996, base = vec(Math.cos(a) * s * 0.68, 0.24 * (1 - s * s) + 0.02, Math.sin(a) * s * 0.68);
    let p = base, d = bend(vec(Math.cos(a) * s * 0.9, 0.9, Math.sin(a) * s * 0.9), 0.35, 0, next);
    const len = 0.13 + 0.05 * next(), steps = [3, 1, 1][level], wide = [1, 1, 1.8][level];
    for (let k = 0; k < steps; k++) {
      const q = along(p, d, level === 0 ? len : len * 2.6);
      f.branch(p, q, (0.03 - 0.003 * k) * wide, (0.027 - 0.003 * k) * wide, 0.15 + 0.6 * (k / steps), 0.15 + 0.85 * ((k + 1) / steps), level === 0 ? 5 : 3, k === steps - 1);
      p = q;
      d = bend(d, 0.4, -0.06, next);
    }
  }
};

const FORMS: Record<Kind, Grow> = { stag, bush, table, massive, brain, plate, leather, fan, tree, sponge, anemone };

/** 同じ種類でも、形の違う株をこの数だけ作る */
export const VARIETIES = 3;
export const formKey = (kind: Kind, variety: number, level: Level) => `${kind}${variety}${level}`;

/** 1つの種類の形。seedを変えると、同じ種類でも違う形になる */
export function coralForm(kind: Kind, seed: number, level: Level): Shape {
  const f = new Form();
  FORMS[kind](f, 11 + seed * 7, level);
  return f.shape();
}
