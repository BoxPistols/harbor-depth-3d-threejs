// サンゴなどの形。式と乱数から作る。どれも半径を1、根元をy=0とし、置くときに実寸へ伸ばす。
// 近く・中ほど・遠くで見る3段の細かさ（level）の形を、同じ作り方で作る
import * as THREE from "three";
import { mix, noise3, randoms, smooth } from "../noise";
import type { Vec3 } from "../terrain";
import type { Kind } from "./plant";

const vec = (x: number, y: number, z: number): Vec3 => ({ x, y, z });

/** 点と面を足していく入れ物。growは、根元が0・育つ先が1（色と陰に使う） */
class Form {
  pos: number[] = [];
  grow: number[] = [];
  index: number[] = [];

  add(p: Vec3, grow: number): number { this.pos.push(p.x, p.y, p.z); this.grow.push(grow); return this.grow.length - 1; }

  /** 格子の面。atは、縦の割合uと横の割合vから点と育ちを返す。closedなら横の端をつなぐ */
  sheet(rows: number, cols: number, closed: boolean, at: (u: number, v: number) => [Vec3, number]) {
    const start = this.grow.length, across = closed ? cols : cols + 1;
    for (let r = 0; r <= rows; r++) for (let c = 0; c < across; c++) { const [p, g] = at(r / rows, c / cols); this.add(p, g); }
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const a = start + r * across + c, b = start + r * across + ((c + 1) % across);
      this.index.push(a, a + across, b, b, a + across, b + across);
    }
  }

  /** 枝。aからbへ、太さがraからrbへ変わる。先は丸める */
  branch(a: Vec3, b: Vec3, ra: number, rb: number, ga: number, gb: number, sides: number, round: boolean) {
    const d = new THREE.Vector3(b.x - a.x, b.y - a.y, b.z - a.z), len = d.length();
    d.normalize();
    const u = new THREE.Vector3(Math.abs(d.y) > 0.9 ? 1 : 0, Math.abs(d.y) > 0.9 ? 0 : 1, 0).cross(d).normalize(), w = d.clone().cross(u);
    const rings: [number, number, number][] = [[0, ra, ga], [len, rb, gb]];
    if (round && sides > 5) rings.push([len + rb * 0.5, rb * 0.84, gb], [len + rb * 0.85, rb * 0.48, gb]);
    else if (round) rings.push([len + rb * 0.75, rb * 0.55, gb]);
    const start = this.grow.length;
    for (const [t, r, g] of rings) for (let k = 0; k < sides; k++) {
      const c = Math.cos((k / sides) * 6.2832) * r, s = Math.sin((k / sides) * 6.2832) * r;
      this.add(vec(a.x + d.x * t + u.x * c + w.x * s, a.y + d.y * t + u.y * c + w.y * s, a.z + d.z * t + u.z * c + w.z * s), g);
    }
    for (let r = 0; r < rings.length - 1; r++) for (let k = 0; k < sides; k++) {
      const p = start + r * sides + k, q = start + r * sides + ((k + 1) % sides);
      this.index.push(p, q, p + sides, q, q + sides, p + sides);
    }
    const top = rings[rings.length - 1], tip = this.add(vec(a.x + d.x * (top[0] + top[1] * 0.6), a.y + d.y * (top[0] + top[1] * 0.6), a.z + d.z * (top[0] + top[1] * 0.6)), gb), last = tip - sides;
    for (let k = 0; k < sides; k++) this.index.push(last + k, last + ((k + 1) % sides), tip);
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("aGrow", new THREE.Float32BufferAttribute(this.grow, 1));
    g.setIndex(this.index);
    g.computeVertexNormals();
    return g;
  }
}

/** 形の細かさ。0が近く、1が中ほど、2が遠く */
export type Level = 0 | 1 | 2;
type Grow = (f: Form, seed: number, level: Level) => void;

/** 向きdを、角度turnだけ乱数の方へ曲げる。liftは上へ向く強さ */
function bend(d: Vec3, turn: number, lift: number, next: () => number): Vec3 {
  const a = next() * 6.2832, b = Math.sqrt(next());
  const x = d.x + Math.cos(a) * turn * b, y = d.y + (next() - 0.5) * turn + lift, z = d.z + Math.sin(a) * turn * b, l = Math.hypot(x, y, z) || 1;
  return vec(x / l, y / l, z / l);
}
const along = (p: Vec3, d: Vec3, t: number) => vec(p.x + d.x * t, p.y + d.y * t, p.z + d.z * t);

/** 枝サンゴ：細い枝が分かれながら、上と外へ伸びる */
const stag: Grow = (f, seed, level) => {
  const next = randoms(seed), sides = [5, 3, 3][level], thick = [1, 1.5, 2][level], tips = [3, 2, 1][level];
  const grow = (p: Vec3, d: Vec3, len: number, r: number, order: number) => {
    const last = order === tips, q = along(p, d, len), g = Math.min(1, Math.hypot(q.x, q.y * 1.3, q.z));
    f.branch(p, q, r, last ? r * 0.62 : r * 0.86, Math.min(1, Math.hypot(p.x, p.y * 1.3, p.z)) ** 1.5 * 0.75, last ? 1 : g ** 1.5 * 0.75, sides, last);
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
  const next = randoms(seed), n = [92, 26, 11][level], sides = [7, 3, 3][level], long = level < 2;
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

/** テーブルサンゴ：短い柄の上に、平らに広がる。上には短い枝がびっしり立つ */
const table: Grow = (f, seed, level) => {
  const next = randoms(seed), cols = [40, 18, 10][level], height = 0.36, tilt = 0.12 * (next() - 0.5), rim = (v: number) => 0.86 + 0.2 * noise3(Math.cos(v * 6.2832) * 1.4 + seed, 1, Math.sin(v * 6.2832) * 1.4) + 0.07 * noise3(Math.cos(v * 6.2832) * 6, seed, Math.sin(v * 6.2832) * 6);
  const top = (x: number, z: number) => height + tilt * x + 0.07 * (x * x + z * z) + 0.03 * noise3(x * 3, seed, z * 3);
  const on = (u: number, v: number, drop: number): Vec3 => { const r = rim(v) * u, x = r * Math.cos(v * 6.2832), z = r * Math.sin(v * 6.2832); return vec(x, top(x, z) - drop, z); };
  f.sheet([6, 3, 1][level], cols, true, (u, v) => [on(Math.max(0.02, u), v, 0), mix(0.35, 0.95, u ** 3)]);
  // 裏側は、柄へ向かって細くなる
  f.sheet([4, 4, 2][level], cols, true, (u, v) => { const k = 1 - u, p = on(Math.max(0.12, k), v, 0.02 + 0.05 * u); p.y = mix(p.y, -0.05, smooth(0.7, 1, u)); return [p, 0.8 * k ** 6]; });
  if (level > 0) return;
  const n = 330;
  for (let i = 0; i < n; i++) {
    const u = Math.sqrt((i + 0.5) / n) * 0.985, v = ((i * 0.381966) + next() * 0.02) % 1, p = on(u, v, 0.01), lean = u ** 3 * 0.9, a = v * 6.2832, h = 0.05 + 0.035 * next();
    f.branch(p, vec(p.x + Math.cos(a) * h * lean + (next() - 0.5) * 0.03, p.y + h, p.z + Math.sin(a) * h * lean + (next() - 0.5) * 0.03), 0.02, 0.013, 0.3 + 0.3 * u, 0.75 + 0.25 * u, 3, false);
  }
};

/** 葉のように薄い板が、巻きながら重なる */
const plate: Grow = (f, seed, level) => {
  const next = randoms(seed), n = [17, 7, 5][level];
  for (let i = 0; i < n; i++) {
    const a = i * 2.39996 + next() * 0.9, inner = i / n, reach = mix(1, 0.42, inner) * (0.85 + 0.25 * next()), base = 0.02 + 0.3 * inner, rise = mix(0.22, 0.62, inner), wide = 0.95 + 0.5 * next(), wave = next() * 6;
    f.sheet([6, 3, 2][level], [16, 5, 3][level], false, (u, v) => {
      const s = (v - 0.5) * 2, t = a + s * wide * (0.45 + 0.55 * u), r = 0.08 + (reach - 0.08) * u * (1 - 0.22 * s ** 4 + 0.14 * noise3(s * 2.6, seed + i, 5)), ruffle = 0.07 * u * u * Math.sin(s * 5.5 + wave) + 0.045 * u ** 3 * Math.sin(s * 15 + wave * 2) + 0.06 * u * noise3(s * 4, seed + i, u * 3);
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
  for (let i = 0; i < 240; i++) {
    const p = cap(Math.sqrt((i + 0.5) / 240), (i * 0.381966) % 1);
    f.branch(p, vec(p.x + (next() - 0.5) * 0.03, p.y + 0.05, p.z + (next() - 0.5) * 0.03), 0.011, 0.014, 0.6, 1, 3, false);
  }
};

/** うちわのような、平たく枝分かれするサンゴ（ヤギの仲間） */
const fan: Grow = (f, seed, level) => {
  const next = randoms(seed), depth = [8, 5, 4][level];
  // 扇の角度の範囲を、枝分かれのたびに2つに分ける。枝は少しずつ曲がるので、網のように見える
  const grow = (p: Vec3, a: number, from: number, to: number, order: number, r: number) => {
    const len = (1.25 / depth) * (0.8 + 0.45 * next()), lean = mix(a, (from + to) / 2, 0.55) + (next() - 0.5) * 0.5, q = vec(p.x + Math.sin(lean) * len, p.y + Math.cos(lean) * len, p.z + (next() - 0.5) * 0.05);
    f.branch(p, q, r, r * 0.82, order / depth, (order + 1) / depth, 3, false);
    if (order + 1 >= depth) return;
    const mid = mix(from, to, 0.35 + 0.3 * next());
    grow(q, lean, from, mid, order + 1, r * 0.8);
    grow(q, lean, mid, to, order + 1, r * 0.8);
  };
  grow(vec(0, -0.05, 0), 0, -1.35, 1.35, 0, [0.05, 0.055, 0.075][level]);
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

/** 1つの種類の形。seedを変えると、同じ種類でも違う形になる */
export function coralForm(kind: Kind, seed: number, level: Level): THREE.BufferGeometry {
  const f = new Form();
  FORMS[kind](f, 11 + seed * 7, level);
  return f.geometry();
}
