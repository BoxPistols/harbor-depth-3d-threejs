// 青の洞窟（架空の海）の形。海面がy=0で下が負、xが東、zが南（1単位＝1m）。
// 海に突き出た岬の中に広い空洞があり、南の大きな口と、西寄りの小さな口で外とつながる。
// 空洞の天井は海面より上まであり、海面と天井の間に空気がたまっている。
// 形は「岩までの距離」で表す。描く岩（mesh.ts）も、光の計算（light.ts）も、泳ぐ人の当たり判定も、この1つの式から作る
import type { Ground, Vec3 } from "../terrain";
import { noise3, smooth } from "../noise";

/** 岩を作る範囲（m） */
export const BOX = { x0: -30, y0: -27, z0: -27, x1: 30, y1: 6, z1: 47 };
/** 泳げる範囲（m）。岩を作る範囲より内側 */
const SWIM = { x0: -23, z0: -26, x1: 23, z1: 38 };

/** 南の大きな口の中心。外の光は、ほとんどここから入る */
export const MOUTH: Vec3 = { x: 3.5, y: -5.9, z: 13.5 };
/** 西寄りの小さな口の中心 */
export const WINDOW: Vec3 = { x: -10.5, y: -5.4, z: 13 };

/** 光の入る口：中心と、横・縦の半分の幅（m） */
export const PORTALS = [{ ...MOUTH, rx: 6.6, ry: 4.1 }, { ...WINDOW, z: MOUTH.z, rx: 2.5, ry: 2.2 }];
/** 楕円体の表面までの距離（中が負） */
function ellipsoid(x: number, y: number, z: number, rx: number, ry: number, rz: number): number {
  const k0 = Math.hypot(x / rx, y / ry, z / rz), k1 = Math.hypot(x / (rx * rx), y / (ry * ry), z / (rz * rz));
  return k1 < 1e-6 ? -Math.min(rx, ry, rz) : (k0 * (k0 - 1)) / k1;
}
/** 小さい方の値。境目は幅kでなめらかにつなぐ */
function join(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

/** 崖から落ちた岩：中心と半径 */
const BOULDERS: readonly (readonly number[])[] = [
  [-2.6, -9.2, 11.5, 2.3, 2.1, 1.9], [9.6, -9.4, 9.5, 2.2, 1.5, 2.6], [6.4, -9.6, 20.5, 1.7, 1.2, 1.5],
  [-7.5, -8.4, 1.5, 2.8, 1.8, 2.2], [8.5, -8.2, -5, 3, 1.7, 2.4], [-1.5, -7.6, -13, 2.6, 1.4, 2.2],
  [-14.5, -10.4, 21, 2.4, 2.2, 2.6], [12.5, -10.8, 23, 3, 2.4, 2.3], [1.2, -9.3, 4.2, 1.1, 0.7, 1.3],
];

/** 岬の岸までの距離（m）。岬の中が負 */
const headland = (x: number, z: number) => (Math.hypot((x + 2) / 29, (z + 14) / 30) - 1) * 29;

/** 底の高さ（m）。奥は浅い岩の底で、口の前には砂がたまる。岬のまわりは浅い棚で、棚の先は急に深くなる */
function bed(x: number, z: number): number {
  const inside = -9.1 + 3.4 * smooth(-3, -24, z), out = headland(x, z);
  const shelf = -9.1 - 1.3 * smooth(-4, 10, out) - 24 * smooth(11, 31, out + 3 * noise3(x * 0.1, 3.7, z * 0.1));
  return (z < 4 && out < -4 ? inside : shelf) + 0.35 * noise3(x * 0.16, 9.1, z * 0.16) + 0.05 * Math.sin(x * 0.7 + z * 0.4);
}

/** 岩の表面の凹凸（m）。大きなうねり、段になった侵食の跡、細かい欠けを重ねる */
function rough(x: number, y: number, z: number): number {
  const big = noise3(x * 0.17 + 5, y * 0.21, z * 0.17), mid = noise3(x * 0.42, y * 0.55 + 7, z * 0.42);
  const small = noise3(x * 1.05 + 3, y * 1.3, z * 1.05 + 11), fine = noise3(x * 2.3, y * 2.7 + 5, z * 2.3);
  const ledge = Math.sin(y * 2.3 + 2.4 * mid + 1.6 * big);
  return 1.5 * big + 0.85 * (0.5 - Math.abs(mid)) + 0.34 * (0.5 - Math.abs(small)) + 0.14 * fine + 0.16 * ledge;
}

/** 岩（崖・天井・落ちた岩）までの距離 */
function rock(x: number, y: number, z: number): number {
  // 崖は、深い所ほど少し張り出す
  const cliff = headland(x, z) + 0.28 * (y + 3) - 1.8 * noise3(x * 0.13, y * 0.1 + 2, z * 0.13);
  let hollow = ellipsoid(x, y + 2.4, z + 5.5, 13.5, 7.6, 17);
  hollow = join(hollow, ellipsoid(x + 11, y + 4.6, z + 9, 8.5, 5, 8), 2.5);
  // 口は外へ向かって少し広がる
  const flare = 1 + 0.03 * Math.max(0, z - MOUTH.z);
  const mouth = (Math.hypot((x - MOUTH.x - 0.07 * (z - MOUTH.z)) / (6.6 * flare), (y - MOUTH.y) / (4.1 * flare)) - 1) * 4.1;
  hollow = join(hollow, Math.max(mouth, -z - 2), 1.6);
  const small = (Math.hypot((x - WINDOW.x + 0.12 * (z - WINDOW.z)) / 2.5, (y - WINDOW.y) / 2.2) - 1) * 2.2;
  hollow = join(hollow, Math.max(small, -z - 2), 1.2);
  // 小さい口と空洞の間の、泳いで通れる広さの通り道
  hollow = join(hollow, ellipsoid(x + 8.4, y + 4.2, z - 6.6, 3.7, 3.1, 5), 1.2);
  // 天井は、岩を作る範囲の上の端より下で閉じる（閉じないと、日差しが真上から漏れる）
  let d = Math.max(cliff, -Math.max(hollow, y - 3));
  for (const [bx, by, bz, rx, ry, rz] of BOULDERS) if (Math.abs(x - bx) < 7 && Math.abs(z - bz) < 7) d = join(d, ellipsoid(x - bx, y - by, z - bz, rx, ry, rz), 0.7);
  // 天井から下がる岩。口の光を背にして、影の形に奥行きが出る
  d = join(d, ellipsoid(x - 9.5, y + 0.5, z - 6, 2, 3.4, 1.7), 1.2);
  d = join(d, ellipsoid(x + 4.2, y + 0.3, z - 8.5, 1.5, 2.7, 1.6), 1.2);
  // 岬の上は平らに切って閉じる。海面より上なので、泳ぐ人からは見えない
  return Math.max(d - rough(x, y, z), y - 5.4);
}

/** 岩と底までの距離（m）。岩の中は負 */
export function caveDistance(x: number, y: number, z: number): number {
  return join(rock(x, y, z), (y - bed(x, z)) * 0.92, 0.9);
}

/** 泳ぐ人の当たり判定に使う距離。岩と、泳げる範囲の端の、近い方 */
export const swimDistance = (x: number, y: number, z: number) =>
  Math.min(caveDistance(x, y, z), x - SWIM.x0, SWIM.x1 - x, z - SWIM.z0, SWIM.z1 - z);

/** 底が砂である割合（0〜1）。口の前と外の棚に砂がたまり、奥は岩の底 */
export const sandAt = (x: number, y: number, z: number) =>
  smooth(0.5, 0.12, y - bed(x, z)) * smooth(-6, 2, z + 2 * noise3(x * 0.3, 1.3, z * 0.3));

/** 真下の底の高さ（m） */
export function caveFloorBelow(x: number, y: number, z: number): number {
  let at = y;
  for (let i = 0; i < 60 && at > BOX.y0; i++) {
    const d = caveDistance(x, at, z);
    if (d < 0.02) break;
    at -= d * 0.7;
  }
  return at;
}

/** 洞窟の中か。岬の外なら、上に空がある */
export const inCave = (x: number, z: number) => headland(x, z) < -0.5;

/** 「流れに乗る」の道。奥から大きい口を出て、外の岩壁に沿って西へ回り、小さい口から戻る */
export const DRIFT: readonly Vec3[] = [
  { x: 1, y: -4.8, z: -4 }, { x: 2.5, y: -5.2, z: 4 }, { x: 3.6, y: -5.6, z: 12 }, { x: 5, y: -6, z: 19 }, { x: 1, y: -6.4, z: 24.5 }, { x: -7, y: -6.2, z: 25 },
  { x: -11.6, y: -5.6, z: 19.5 }, { x: -10.5, y: -5.4, z: 13 }, { x: -9.8, y: -5.1, z: 8.4 }, { x: -6.6, y: -2.9, z: 4.4 }, { x: -5.4, y: -3.2, z: -2 }, { x: -6, y: -4, z: -9 }, { x: -1, y: -4, z: -13.5 }, { x: 4, y: -4.4, z: -11 },
];

/** 岬の外の海を、底の高さで表したもの。外を回遊する魚の当たり判定に使う */
export const OUTSIDE: Ground = {
  floorAt: (x, z) => (headland(x, z) < 3.5 ? 2 : bed(x, z)),
  inside: (x, z, margin) => Math.abs(x) < 62 - margin && z > -35 + margin && z < 72 - margin,
};
