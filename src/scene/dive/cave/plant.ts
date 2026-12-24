// 岩壁に付く生き物の植え付け。光と流れの届く、口のまわりと外の岩壁に、うちわ・やわらかいサンゴ・海綿・小さいサンゴを付ける。
// 岩の網の頂点から選んで置くので、天井や張り出しの下にも付く。描き方は、南国の海のサンゴと同じ
import { noise3, randoms, smooth } from "../noise";
import { HABIT, type Colony, type Kind } from "../reef/plant";
import { inCave } from "./shape";

/** 場所の向きと深さごとの、付きやすさ */
function suits(x: number, y: number, z: number, upward: number): [Kind, number][] {
  const patch = (seed: number) => smooth(-0.3, 0.5, noise3(x * 0.3 + seed, y * 0.3, z * 0.3)) ** 2;
  const wall = smooth(0.75, 0.35, upward), top = 1 - wall;
  return [["fan", 1.5 * wall * patch(3)], ["tree", 2.4 * wall * patch(11)], ["sponge", 0.5 * wall + 0.2], ["bush", 1.6 * patch(23) + 0.4], ["plate", 0.6 * top * patch(31)], ["leather", 1.2 * top * patch(43)], ["massive", 0.4 * top], ["brain", 0.25 * top]];
}

export function plantWall(position: Float32Array, normal: Float32Array, surface: Float32Array, density: number): Colony[] {
  const next = randoms(77), out: Colony[] = [], cells = new Map<string, Colony[]>(), cell = (v: number) => Math.floor(v / 1.2);
  for (let i = 0; i < position.length; i += 3) {
    const [x, y, z] = [position[i], position[i + 1], position[i + 2]], roll = next(), kindRoll = next(), pick = next(), yaw = next() * Math.PI * 2, big = next() ** 2;
    // 洞窟の中は、口の近くだけ。砂の上と、海面のすぐ下と、深すぎる所には付かない
    const lit = inCave(x, z) ? 0.5 * smooth(6, 14, z) : 1;
    if (y > -1.2 || y < -22 || roll > density * lit * (0.3 + 0.7 * smooth(-0.4, 0.2, noise3(x * 0.22, y * 0.22 + 5, z * 0.22))) || surface[(i / 3) * 2 + 1] > 0.2) continue;
    const list = suits(x, y, z, normal[i + 1]);
    let weight = kindRoll * list.reduce((s, [, w]) => s + w, 0), kind = list[0][0];
    for (const [k, w] of list) { kind = k; if ((weight -= w) < 0) break; }
    const size = HABIT[kind].min + (HABIT[kind].max * 0.75 - HABIT[kind].min) * big;
    const near = [-1, 0, 1].flatMap((a) => [-1, 0, 1].flatMap((b) => [-1, 0, 1].flatMap((c) => cells.get(`${cell(x) + a},${cell(y) + b},${cell(z) + c}`) ?? [])));
    if (near.some((c) => Math.hypot(c.x - x, c.y - y, c.z - z) < (c.size + size) * 0.52)) continue;
    const up = { x: normal[i], y: normal[i + 1], z: normal[i + 2] }, colony: Colony = { kind, x: x - up.x * 0.05, y: y - up.y * 0.05, z: z - up.z * 0.05, size, yaw, up, pick, open: surface[(i / 3) * 2] };
    out.push(colony);
    const key = `${cell(x)},${cell(y)},${cell(z)}`, there = cells.get(key);
    if (there) there.push(colony); else cells.set(key, [colony]);
  }
  return out;
}
