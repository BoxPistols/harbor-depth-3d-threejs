// サンゴの植え付け。どこに、どの種類が、どの大きさで育つかを、深さ・傾き・水路からの距離で決める。
// 大きい群体から順に置き、すき間を小さい群体で埋めるので、大小が混ざる。同じ種類は、かたまって育つ。
// Three.jsに依存しない純粋な計算なので、テストで確かめられる
import { mix, noise3, randoms, smooth } from "../noise";
import type { Vec3 } from "../terrain";
import { SPAN, heightAt, toChannel, type HeightGrid } from "./shape";

/** 枝・株・テーブル・塊・脳・葉・きのこ・うちわ・木（ウミトサカ）・海綿・イソギンチャク */
export const KINDS = ["stag", "bush", "table", "massive", "brain", "plate", "leather", "fan", "tree", "sponge", "anemone"] as const;
export type Kind = (typeof KINDS)[number];

export interface Colony extends Vec3 {
  kind: Kind;
  /** 半径（m） */
  size: number;
  /** 真上から見た向き（ラジアン） */
  yaw: number;
  /** 生えている面の向き */
  up: Vec3;
  /** 0〜1の乱数。形の違いと色を選ぶのに使う */
  pick: number;
  /** まわりの大きな群体に隠れていない割合（0〜1） */
  open: number;
}

/** 種類ごとの、半径の範囲（m）と、半径に対する高さ */
export const HABIT: Record<Kind, { min: number; max: number; tall: number }> = {
  stag: { min: 0.35, max: 1.1, tall: 0.75 }, bush: { min: 0.12, max: 0.42, tall: 0.8 }, table: { min: 0.4, max: 1.5, tall: 0.5 }, massive: { min: 0.16, max: 1.25, tall: 0.75 },
  brain: { min: 0.16, max: 0.75, tall: 0.75 }, plate: { min: 0.22, max: 0.8, tall: 0.6 }, leather: { min: 0.18, max: 0.6, tall: 0.75 }, fan: { min: 0.3, max: 0.95, tall: 1.5 },
  tree: { min: 0.16, max: 0.45, tall: 1.5 }, sponge: { min: 0.18, max: 0.45, tall: 1.6 }, anemone: { min: 0.26, max: 0.42, tall: 0.5 },
};

/** その場所での、種類ごとの育ちやすさ */
function suits(x: number, y: number, z: number, steep: number): [Kind, number][] {
  // 同じ種類がかたまって育つよう、種類ごとに違うゆるいむらを掛ける
  const patch = (seed: number, scale = 0.12) => smooth(-0.35, 0.55, noise3(x * scale, seed, z * scale)) ** 2;
  const deep = smooth(-6, -13, y), flat = 1 - steep;
  return [
    ["stag", 4.6 * patch(13) * flat * (1 - deep)], ["bush", 2.2 * patch(27, 0.2) + 0.35], ["table", 2.6 * patch(31) * (1 - 0.6 * steep) * (1 - 0.7 * deep)], ["massive", 0.6 * patch(47, 0.2) + 0.1],
    ["brain", 0.7 * patch(53, 0.25)], ["plate", 1.3 * patch(61) * (0.4 + steep)], ["leather", 1.2 * patch(71)], ["fan", 2.6 * patch(83, 0.2) * steep * (0.25 + deep)], ["tree", 2.4 * patch(97, 0.2) * steep * (0.2 + deep)], ["sponge", 0.1 + 0.3 * deep], ["anemone", 0.1 * flat * (1 - deep)],
  ];
}

/** 大きさの組。大きい群体から置く */
const ROUNDS = [{ gap: 1.9, big: [0.72, 1] }, { gap: 0.95, big: [0.32, 0.7] }, { gap: 0.55, big: [0.05, 0.34] }, { gap: 0.36, big: [0, 0.14] }] as const;

/** densityは、すき間を埋める小さい群体の割合（0〜1） */
export function plantReef(ground: HeightGrid, density: number): Colony[] {
  const next = randoms(4242), out: Colony[] = [], cell = 2, cells = new Map<number, Colony[]>();
  const key = (x: number, z: number) => Math.floor((x + SPAN) / cell) * 1000 + Math.floor((z + SPAN) / cell);
  const around = (x: number, z: number) => [-1, 0, 1].flatMap((i) => [-1, 0, 1].flatMap((j) => cells.get(key(x + i * cell, z + j * cell)) ?? []));
  const add = (c: Colony) => { out.push(c); const k = key(c.x, c.z), list = cells.get(k); if (list) list.push(c); else cells.set(k, [c]); };
  const edge = SPAN - 8;
  // 急な崖は、真上から見た広さより面が広いので、その分だけ多く植える
  const tries = (x: number, z: number) => Math.min(4, Math.round(Math.hypot(1, (heightAt(ground, x, z + 1) - heightAt(ground, x, z - 1)) / 2)));
  ROUNDS.forEach(({ gap, big }, round) => {
    for (let gz = -edge; gz < edge; gz += gap) for (let gx = -edge; gx < edge; gx += gap) for (let left = tries(gx, gz); left > 0; left--) {
      const x = gx + next() * gap, z = gz + next() * gap, roll = next(), kindRoll = next(), sizeRoll = next(), pick = next(), yaw = next() * Math.PI * 2;
      if (heightAt(ground, x, z, ground.sand) > 0.35 + 0.3 * roll) continue;
      // 小さい群体は、水路から離れるほど減らす。遠くからしか見えない外側には置かない。込み合う所と、岩の見える所ができるよう、むらを付ける
      if (round > 1 && roll > density * smooth(34, 10, toChannel(x, z)) * mix(0.25, 1.25, smooth(-0.35, 0.25, noise3(x * 0.45, 17.3, z * 0.45)))) continue;
      const y = heightAt(ground, x, z), e = 0.6, dx = (heightAt(ground, x + e, z) - heightAt(ground, x - e, z)) / (2 * e), dz = (heightAt(ground, x, z + e) - heightAt(ground, x, z - e)) / (2 * e);
      if (y < -34) continue;
      const len = Math.hypot(dx, 1, dz), steep = smooth(0.93, 0.6, 1 / len), list = suits(x, y, z, steep);
      let weight = kindRoll * list.reduce((s, [, w]) => s + w, 0), kind = list[0][0];
      for (const [k, w] of list) { kind = k; if ((weight -= w) < 0) break; }
      const { min, max } = HABIT[kind], size = mix(min, max, mix(big[0], big[1], sizeRoll));
      // 重なりすぎる所には置かない。小さい群体は、大きいテーブルの下にも入り込む
      let open = 1, free = true;
      for (const c of around(x, z)) {
        const d = Math.hypot(c.x - x, c.y - y, c.z - z);
        if (d < (c.size + size) * (c.kind === kind ? 0.5 : 0.58)) { free = false; break; }
        open = Math.min(open, mix(0.55, 1, smooth(c.size * 0.8, c.size * 2.2, d)));
      }
      if (!free) continue;
      add({ kind, x, y: y - size * 0.06, z, size, yaw, up: { x: -dx / len, y: 1 / len, z: -dz / len }, pick, open });
    }
  });
  return out;
}

/** サンゴの頂も含めた高さ。泳ぐ人と魚は、この上を進む */
export function withCanopy(ground: HeightGrid, colonies: readonly Colony[]): HeightGrid {
  const { n, step } = ground, y = ground.y.slice();
  for (const c of colonies) {
    const top = c.y + c.size * HABIT[c.kind].tall, r = c.size * 0.85, at = (v: number) => Math.round((v + SPAN) / step), k = Math.ceil(r / step);
    for (let j = at(c.z) - k; j <= at(c.z) + k; j++) for (let i = at(c.x) - k; i <= at(c.x) + k; i++) {
      if (i < 0 || j < 0 || i >= n || j >= n || Math.hypot(i * step - SPAN - c.x, j * step - SPAN - c.z) > Math.max(r, step * 0.8)) continue;
      y[j * n + i] = Math.max(y[j * n + i], top);
    }
  }
  return { ...ground, y };
}
