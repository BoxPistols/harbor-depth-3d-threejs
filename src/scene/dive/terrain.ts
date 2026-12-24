// 海の形と、泳ぐ人・魚の当たり判定。形の表し方は2通りある。
// - 底の高さ（Ground）：岸壁や海底のように、真上から見て1か所に1つの高さがある形。福田漁港と南国の海
// - 岩までの距離（Distance）：天井のある洞窟。青の洞窟
// Three.jsに依存しない純粋な計算なので、テストで確かめられる

export interface Vec3 { x: number; y: number; z: number }

/** 動く物の位置と速さ（mとm/秒） */
export interface Motion extends Vec3 { vx: number; vy: number; vz: number }

/** 底の高さで表した海 */
export interface Ground {
  /** その地点の底の高さ（m。海面が0、下が負） */
  floorAt(x: number, z: number): number;
  /** 泳げる範囲の端からmargin以上、内側にいるか */
  inside(x: number, z: number, margin: number): boolean;
}

/** その点から、最も近い岩や底までの距離（m）。岩の中は負 */
export type Distance = (x: number, y: number, z: number) => number;

/** 動いた後の位置と速さを、岩や底に入らないように直す。fromは動く前 */
export type Confine = <T extends Motion>(from: T, to: T) => T;

/** 目の高さの上限（m）。海面より上には出ない */
export const SURFACE_CAP = -0.6;
/** 底や岩から離す距離（m）。体がめり込まない */
export const CLEARANCE = 0.7;
/** 岩から押し戻すとき、これより小さい残りは離れたとみなす（m）。距離の式は近似なので、ちょうど0にはならない */
const SLACK = 0.01;
/** 範囲の端から離す距離（m） */
const EDGE_MARGIN = 12;

/** その地点に入れるか。底から離す距離を取っても海面の下に収まり、範囲の中にある所だけ入れる */
export const canEnter = (x: number, z: number, g: Ground) => g.inside(x, z, EDGE_MARGIN) && g.floorAt(x, z) + CLEARANCE <= SURFACE_CAP;

/** 底の高さで表した海の中に収める。壁や陸に当たったら、当たらない向きにだけ進む（壁に沿って滑る） */
export const onGround = (g: Ground): Confine => (from, to) => {
  let { x, y, z, vx, vy, vz } = to;
  if (!canEnter(x, z, g)) {
    if (canEnter(x, from.z, g)) { z = from.z; vz = 0; }
    else if (canEnter(from.x, z, g)) { x = from.x; vx = 0; }
    else { x = from.x; z = from.z; vx = 0; vz = 0; }
  }
  const low = g.floorAt(x, z) + CLEARANCE;
  if (y < low) { y = low; vy = Math.max(0, vy); }
  if (y > SURFACE_CAP) { y = SURFACE_CAP; vy = Math.min(0, vy); }
  return { ...to, x, y, z, vx, vy, vz };
};

/** 真下だけでなく、まわりrの高さも見る。立った岩やサンゴの横に、近づきすぎない */
export const around = (g: Ground, r: number): Ground => ({
  ...g,
  floorAt: (x, z) => Math.max(g.floorAt(x, z), g.floorAt(x - r, z), g.floorAt(x + r, z), g.floorAt(x, z - r), g.floorAt(x, z + r)),
});

/** 岩の表面から離れる向き（長さ1）。距離がいちばん早く増える向き */
export function awayFromRock(d: Distance, x: number, y: number, z: number, e = 0.15): Vec3 {
  const gx = d(x + e, y, z) - d(x - e, y, z), gy = d(x, y + e, z) - d(x, y - e, z), gz = d(x, y, z + e) - d(x, y, z - e);
  const len = Math.hypot(gx, gy, gz) || 1;
  return { x: gx / len, y: gy / len, z: gz / len };
}

/** 岩までの距離で表した海の中に収める。近づきすぎたら岩から離れる向きへ押し戻し、岩へ向かう速さだけを消す（岩に沿って滑る） */
export const offRock = (d: Distance): Confine => (from, to) => {
  let { x, y, z, vx, vy, vz } = to;
  for (let i = 0; i < 4; i++) {
    if (y > SURFACE_CAP) { y = SURFACE_CAP; vy = Math.min(0, vy); }
    const gap = CLEARANCE - d(x, y, z);
    if (gap <= SLACK) return { ...to, x, y, z, vx, vy, vz };
    const n = awayFromRock(d, x, y, z), into = Math.min(0, vx * n.x + vy * n.y + vz * n.z);
    x += n.x * gap; y += n.y * gap; z += n.z * gap;
    vx -= n.x * into; vy -= n.y * into; vz -= n.z * into;
  }
  // 押し戻しても離れきらない狭い所には、入らない
  return { ...from, vx: 0, vy: 0, vz: 0 };
};
