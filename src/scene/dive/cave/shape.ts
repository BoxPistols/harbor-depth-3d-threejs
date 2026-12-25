// 青の洞窟（架空の海）の形。海面がy=0で下が負、xが東、zが南（1単位＝1m）。
// 海に突き出た岬の中に広い空洞があり、南の大きな口と、西寄りの小さな口で外とつながる。
// 空洞の天井は海面より上まであり、海面と天井の間に空気がたまっている。奥の天井には割れ目があり、日が差し込む。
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
const WINDOW: Vec3 = { x: -10.5, y: -5.4, z: 13 };

/** 光の入る口：中心と、横・縦の半分の幅（m） */
export const PORTALS = [{ ...MOUTH, rx: 6.6, ry: 4.1 }, { ...WINDOW, z: MOUTH.z, rx: 2.5, ry: 2.2 }];
/** 奥の天井の割れ目：中心と、東西・南北の半分の幅（m） */
export const CRACK = { x: -3.2, z: -6.2, rx: 4, rz: 2.5 };
/** 割れ目を抜けた日が海面のどこに届くかを表す絵（light.ts の crackMap）：一辺の半分の長さ（m）と、一辺の画素の数 */
export const CRACK_MAP = { half: 8, size: 96 };
/** 割れ目の縁までのおよその距離（m。割れ目の中が負） */
export const crackAt = (x: number, z: number) => (Math.hypot((x - CRACK.x - 0.5 * (z - CRACK.z)) / CRACK.rx, (z - CRACK.z) / CRACK.rz) - 1) * CRACK.rz + 1.4 * Math.max(0, noise3(x * 0.55 + 2, 3.3, z * 0.55));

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

/** 岬の岸までの距離（m）。岬の中が負 */
const headland = (x: number, z: number) => (Math.hypot((x + 2) / 29, (z + 14) / 30) - 1) * 29;

/** 底の高さ（m）。奥は浅い岩の底で、口の前には砂がたまる。口を出ると砂の斜面になり、その先は急に深くなる */
function bed(x: number, z: number): number {
  const inside = -9.1 + 3.4 * smooth(-3, -24, z), out = headland(x, z);
  const shelf = -9.1 - 7.5 * smooth(-1, 14, out + 1.5 * noise3(x * 0.14, 6.1, z * 0.14)) - 22 * smooth(11, 30, out + 3 * noise3(x * 0.1, 3.7, z * 0.1));
  return (z < 4 && out < -4 ? inside : shelf) + 0.35 * noise3(x * 0.16, 9.1, z * 0.16) + 0.05 * Math.sin(x * 0.7 + z * 0.4);
}

/** 崖から落ちた岩：中心の位置（x・底からの高さ・z）と半径。口の外の岩は、砂の斜面の線を切り、奥行きを見せる */
const BOULDERS = [
  [-2.6, -0.1, 11.5, 2.3, 2.1, 1.9], [9.6, -0.3, 9.5, 2.2, 1.5, 2.6], [6.6, 0.1, 20.5, 1.7, 1.3, 1.5], [-7.5, 0.7, 1.5, 2.8, 1.8, 2.2], [8.5, 0.9, -5, 3, 1.7, 2.4], [-1.2, 0.2, -14.2, 2.7, 1.7, 2.3],
  [-14.5, -0.2, 21, 2.4, 2.2, 2.6], [12.5, 0, 23, 3, 2.6, 2.3], [1.2, -0.2, 4.2, 1.1, 0.7, 1.3], [9.5, 0.3, 31, 4.2, 4.4, 3.4], [-3.4, 0.6, 29.5, 3.6, 3.2, 2.8], [2.8, 0, 26, 1.2, 1.1, 1.4],
].map(([x, above, z, rx, ry, rz]) => ({ x, y: bed(x, z) + above, z, rx, ry, rz }));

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
  // 天井は、岩を作る範囲の上の端より下で閉じ、割れ目だけを抜く
  hollow = join(Math.max(hollow, y - 3), Math.max(crackAt(x, z), -y), 1);
  let d = Math.max(cliff, -hollow);
  for (const b of BOULDERS) if (Math.abs(x - b.x) < b.rx + 5 && Math.abs(z - b.z) < b.rz + 5) d = join(d, ellipsoid(x - b.x, y - b.y, z - b.z, b.rx, b.ry, b.rz), 0.7);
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

/** 洞窟の中か */
export const inCave = (x: number, z: number) => headland(x, z) < -0.5;
/** 海面のその点の上に、空が開いているか。岬の外と、天井の割れ目の下 */
export const openSky = (x: number, z: number) => !inCave(x, z) || crackAt(x, z) < 0;

/** 「流れに乗る」の道。奥から大きい口を出て、外の岩壁に沿って西へ回り、小さい口から戻って、割れ目から差す日のまわりを回る */
export const DRIFT: readonly Vec3[] = [
  { x: 1, y: -4.8, z: -4 }, { x: 2.5, y: -5.2, z: 4 }, { x: 3.6, y: -5.7, z: 12 }, { x: 5, y: -6.6, z: 18.5 }, { x: 0.5, y: -7.6, z: 22.8 }, { x: -7, y: -7.2, z: 23.2 },
  { x: -11.8, y: -5.8, z: 19 }, { x: -10.5, y: -5.4, z: 13 }, { x: -9.8, y: -5.1, z: 8.4 }, { x: -6.6, y: -2.9, z: 4.4 }, { x: -5.6, y: -3.6, z: -2.5 }, { x: -5, y: -4, z: -9 }, { x: -4, y: -3.8, z: -14.5 }, { x: 0.6, y: -3.7, z: -17 }, { x: 4.6, y: -4.2, z: -13 }, { x: 3.6, y: -4.6, z: -8 },
];

/** 岬の外の海を、底の高さで表したもの。外を回遊する魚の当たり判定に使う */
export const OUTSIDE: Ground = {
  floorAt: (x, z) => (headland(x, z) < 3.5 ? 2 : bed(x, z)),
  inside: (x, z, margin) => Math.abs(x) < 62 - margin && z > -35 + margin && z < 72 - margin,
};
