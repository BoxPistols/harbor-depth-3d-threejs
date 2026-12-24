// 南国の海（架空）の海底の形。白い砂の水路が輪になって通り、その両側にサンゴの山が立つ。北の端は、深い青へ落ちる崖。
// 水路は「流れに乗る」で進む道に沿って掘るので、道はいつも砂の上を通る。
// Three.jsに依存しない純粋な計算なので、テストで確かめられる
import { pointOnDrift } from "../drift";
import { mix, noise3, smooth } from "../noise";
import { around, onGround, type Confine, type Ground, type Vec3 } from "../terrain";

/** 海底を作る範囲（原点からの距離、m）。見通せる距離だけ、泳げる範囲より広い */
export const SPAN = 88;
/** 泳げる範囲（m）。北だけは、崖の先の深い海へ少し出られる */
const LIMIT = 52;
const NORTH = 60;

/** 「流れに乗る」の道。南の砂地から水路を北へ抜け、崖の縁を東へ回って、別の水路で戻る */
export const DRIFT: readonly Vec3[] = [
  { x: 0, y: -5.2, z: 30 }, { x: -2, y: -5.4, z: 19 }, { x: 2.5, y: -5.2, z: 8 }, { x: -1, y: -5, z: -4 }, { x: -6, y: -5.6, z: -16 }, { x: -3, y: -6.6, z: -28 },
  { x: 5, y: -7.4, z: -40 }, { x: 17, y: -9, z: -46 }, { x: 28, y: -7.6, z: -39 }, { x: 30, y: -6, z: -28 }, { x: 28, y: -5.6, z: -17 }, { x: 24, y: -5, z: -5 }, { x: 27, y: -5, z: 8 }, { x: 24, y: -5.2, z: 21 }, { x: 13, y: -5, z: 31 },
];

/** ウミガメの道。潜り始めに、水路の先を横切る */
export const TURTLE_PATH: readonly Vec3[] = [
  { x: -2.6, y: -5, z: 24.5 }, { x: 1.2, y: -4.6, z: 21 }, { x: 2, y: -3.9, z: 13 }, { x: 0, y: -3.9, z: 5 }, { x: -1, y: -4, z: -6 }, { x: -7.5, y: -3, z: -11 }, { x: -6, y: -2.6, z: -1 }, { x: -5, y: -2.4, z: 8 }, { x: -8.5, y: -2.3, z: 15.5 }, { x: -9, y: -3.6, z: 24 },
];

/** マンタの道。崖の縁の沖を、大きく回る */
export const MANTA_PATH: readonly Vec3[] = [
  { x: 2, y: -5.4, z: -47 }, { x: 14, y: -6.2, z: -52 }, { x: 27, y: -7, z: -50 }, { x: 33, y: -8, z: -58 }, { x: 22, y: -10, z: -66 }, { x: 4, y: -9, z: -64 }, { x: -6, y: -6.5, z: -55 },
];

const line = Array.from({ length: DRIFT.length * 8 }, (_, i) => pointOnDrift(DRIFT, i / 8));
/** 水路の真ん中までの距離（m） */
export function toChannel(x: number, z: number): number {
  let near = Infinity;
  for (const p of line) near = Math.min(near, (p.x - x) ** 2 + (p.z - z) ** 2);
  return Math.sqrt(near);
}

/** 砂地に離れて立つサンゴの山：位置と半径、頂の高さ（m） */
const KNOLLS = [
  { x: -5.5, z: 22, r: 2.6, top: -5.2 }, { x: 5.4, z: 15.5, r: 3.2, top: -4.2 }, { x: 8, z: 26, r: 2.4, top: -5.8 }, { x: 14.5, z: 20.5, r: 3.2, top: -4.4 }, { x: 37, z: -26, r: 3.2, top: -4.9 },
];

/** 底の形：高さ（m）と、砂の割合（0〜1）。式が重いので、画面では格子（HeightGrid）にしてから使う */
function reefBed(x: number, z: number): { y: number; sand: number } {
  // 砂地は北へ向かってゆるく下り、崖の縁から急に落ちる
  const edge = -40 + 5 * noise3(x * 0.045, 1.3, 0.5) - z;
  let sandY = mix(-6.6, -9.4, smooth(40, -30, z)) + 0.7 * noise3(x * 0.05, 4.2, z * 0.05) + 0.12 * noise3(x * 0.4, 8.1, z * 0.4);
  sandY -= 40 * smooth(0, 24, edge) + 9 * smooth(-1, 5, edge);
  // サンゴの山：水路から離れるほど高く、所々で海面の近くまで立ち上がる
  const away = toChannel(x, z), spread = noise3(x * 0.055, 11.7, z * 0.055) + 0.45 * noise3(x * 0.13, 5.5, z * 0.13) - 0.45 * smooth(12, 46, z) - 0.9 * smooth(-9, -1, edge);
  let rise = smooth(3.6 + 2.2 * noise3(x * 0.15, 2.2, z * 0.15), 10.5, away) * smooth(-0.12, 0.34, spread + 0.4 * smooth(20, 9, away));
  let top = -3.1 + 1.5 * noise3(x * 0.07, 7.9, z * 0.07) - 5 * smooth(-10, 2, edge);
  for (const k of KNOLLS) {
    const near = smooth(1.15, 0.35, Math.hypot(x - k.x, z - k.z) / k.r + 0.22 * noise3(x * 0.5, 3.1, z * 0.5));
    if (near > rise) { rise = near; top = k.top; }
  }
  // 崖の面と、崖の縁は、岩が露出してサンゴが付く
  const wall = smooth(0, 4, edge), crest = smooth(-8, -3, edge) * smooth(-0.45, 0.1, noise3(x * 0.16, 9.4, z * 0.16)), rock = Math.max(rise, wall, 0.45 * crest);
  const lumps = 0.75 * noise3(x * 0.26, 6.6, z * 0.26) + 0.42 * noise3(x * 0.62, 1.9, z * 0.62) + 0.2 * noise3(x * 1.4, 2.7, z * 1.4);
  const y = mix(sandY, Math.max(sandY, top), rise ** 0.8) + lumps * smooth(0.03, 0.4, rock) * (1 + 1.6 * wall);
  return { y: Math.min(y, -1.6), sand: 1 - smooth(0.02, 0.13, rock) };
}

/** 格子で持つ、底の高さと砂の割合。その間は補間して読む */
export interface HeightGrid { n: number; step: number; y: Float32Array; sand: Float32Array }

export function sampleBed(step: number): HeightGrid {
  const n = Math.round((2 * SPAN) / step) + 1, y = new Float32Array(n * n), sand = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) ({ y: y[j * n + i], sand: sand[j * n + i] } = reefBed(i * step - SPAN, j * step - SPAN));
  return { n, step, y, sand };
}

/** 格子の点の位置は -SPAN から step おき */
export function heightAt({ n, step, y }: HeightGrid, x: number, z: number, values = y): number {
  const gx = Math.min(n - 1.001, Math.max(0, (x + SPAN) / step)), gz = Math.min(n - 1.001, Math.max(0, (z + SPAN) / step)), ix = Math.floor(gx), iz = Math.floor(gz);
  const at = (i: number, j: number) => values[j * n + i];
  return mix(mix(at(ix, iz), at(ix + 1, iz), gx - ix), mix(at(ix, iz + 1), at(ix + 1, iz + 1), gx - ix), gz - iz);
}

/** 魚の当たり判定。gridは、サンゴの頂も含めた高さ */
export const reefGround = (grid: HeightGrid): Ground => ({
  floorAt: (x, z) => heightAt(grid, x, z),
  inside: (x, z, margin) => Math.max(Math.abs(x), z, -z - NORTH + LIMIT) <= LIMIT - margin,
});
/** 泳ぐ人の当たり判定。立ったサンゴの横にも、近づきすぎない */
export const reefRoom = (g: Ground): Confine => onGround(around(g, 0.5));
