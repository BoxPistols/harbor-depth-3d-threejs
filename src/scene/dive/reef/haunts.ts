// 南国の海の、その場に留まる魚の居場所。「流れに乗る」の道に沿って、近くのサンゴから選ぶので、道のどこを泳いでいても群れが見える。
// Three.jsに依存しない純粋な計算なので、テストで確かめられる
import { pointOnDrift } from "../drift";
import type { Haunt } from "../hover";
import { mix } from "../noise";
import type { Vec3 } from "../terrain";
import { HABIT, type Colony, type Kind } from "./plant";
import { DRIFT } from "./shape";

/** 道からこの距離までのサンゴを居場所にする（m）と、居場所どうしの間隔（m） */
const REACH = 9;
const APART = 3.5;

/** 道に沿った、every mおきの点。skipは始めの点をずらす距離（m） */
export function alongDrift(every: number, skip = 0): Vec3[] {
  const out: Vec3[] = [];
  let before = pointOnDrift(DRIFT, 0), left = skip;
  for (let at = 0.02; at < DRIFT.length; at += 0.02) {
    const p = pointOnDrift(DRIFT, at);
    left -= Math.hypot(p.x - before.x, p.y - before.y, p.z - before.z);
    before = p;
    if (left <= 0) { out.push(p); left += every; }
  }
  return out;
}

/** 居場所の選び方。upはサンゴの頂からの高さ、rとhは群れの横と縦の広がり（m）。outは、サンゴから道の方へ寄せる割合 */
interface Taste { kinds: readonly Kind[]; every: number; skip: number; up: number; r: number; h: number; out?: number }

const TASTES = {
  /** 小魚の2種は、互い違いに置く。水路の縁の上に群れて、青い水を背にして見える */
  chromis: { kinds: ["stag", "table", "bush"], every: 17, skip: 3, up: 1.2, r: 2.2, h: 1, out: 0.4 },
  anthias: { kinds: ["fan", "tree", "plate", "massive", "stag"], every: 17, skip: 11, up: 1.2, r: 2.3, h: 1.2, out: 0.4 },
  butterfly: { kinds: ["massive", "brain", "table"], every: 24, skip: 6, up: 0.7, r: 0.5, h: 0.2 },
  idol: { kinds: ["plate", "leather", "table"], every: 45, skip: 14, up: 0.9, r: 0.8, h: 0.3 },
  parrot: { kinds: ["massive", "bush", "brain"], every: 32, skip: 18, up: 0.7, r: 0.8, h: 0.3 },
  clown: { kinds: ["anemone"], every: 12, skip: 2, up: 0.06, r: 0.24, h: 0.1 },
} satisfies Record<string, Taste>;

/** 種類ごとの居場所 */
export function reefHaunts(colonies: readonly Colony[]): Record<keyof typeof TASTES, Haunt[]> {
  const pick = ({ kinds, every, skip, up, r, h, out = 0 }: Taste): Haunt[] => {
    const mine = colonies.filter((c) => kinds.includes(c.kind)), found: Haunt[] = [];
    for (const p of alongDrift(every, skip)) {
      let best: Colony | null = null, most = -Infinity;
      for (const c of mine) {
        const d = Math.hypot(c.x - p.x, c.y - p.y, c.z - p.z);
        if (d > REACH || found.some((o) => Math.hypot(o.x - c.x, o.z - c.z) < APART)) continue;
        // 道に近く、大きいサンゴほどよい
        const worth = c.size - 0.25 * d;
        if (worth > most) { most = worth; best = c; }
      }
      if (!best) continue;
      const top = best.y + best.size * HABIT[best.kind].tall + up;
      found.push({ x: mix(best.x, p.x, out), y: Math.min(out ? Math.max(top, p.y + 0.9) : top, -1.2 - h), z: mix(best.z, p.z, out), r, h });
    }
    return found;
  };
  return Object.fromEntries(Object.entries(TASTES).map(([name, taste]) => [name, pick(taste)])) as Record<keyof typeof TASTES, Haunt[]>;
}
