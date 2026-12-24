// 「流れに乗る」：海ごとに決めた、輪になった道をゆっくり進む。体は道に沿って流され、目は進む先へゆっくり向く。
// Three.jsに依存しない純粋な計算なので、道が岩に当たらないことをテストで確かめられる
import { SWIM_SPEED, lookDiver, stepDiver, type DiverState } from "./diver";
import type { Confine, Vec3 } from "./terrain";

/** 流れの速さ（m/秒）と、進む先として見る点までの距離（m） */
const DRIFT_SPEED = 0.75;
const LEAD = 2.5;
/** 目を向ける先は、体が向かう先よりさらに前の点（道の点の数） */
const LOOK_AHEAD = 0.8;

/** 道の上の点。atは点の番号（小数）。点の間はなめらかな曲線（キャットマル・ロム）でつなぐ */
export function pointOnDrift(path: readonly Vec3[], at: number): Vec3 {
  const n = path.length, i = Math.floor(at), t = at - i, p = (k: number) => path[(((i + k) % n) + n) % n];
  const [a, b, c, d] = [p(-1), p(0), p(1), p(2)];
  const curve = (k: keyof Vec3) => 0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t * t * t);
  return { x: curve("x"), y: curve("y"), z: curve("z") };
}

const gap = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/** いちばん近い道の位置 */
export function nearestOnDrift(path: readonly Vec3[], from: Vec3): number {
  let best = 0, near = Infinity;
  for (let at = 0; at < path.length; at += 0.1) {
    const d = gap(pointOnDrift(path, at), from);
    if (d < near) { near = d; best = at; }
  }
  return best;
}

/** dt秒だけ流される。lookingは、自分で見回している間（目の向きを変えない） */
export function stepDrift(path: readonly Vec3[], at: number, s: DiverState, dt: number, confine: Confine, looking: boolean): { at: number; diver: DiverState } {
  // 進む先の点は、体から一定の距離だけ前に置き続ける
  while (gap(pointOnDrift(path, at), s) < LEAD) at += 0.01;
  const to = pointOnDrift(path, at), dx = to.x - s.x, dy = to.y - s.y, dz = to.z - s.z;
  const course = { ...s, yaw: Math.atan2(dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) };
  let diver: DiverState = { ...stepDiver(course, { forward: DRIFT_SPEED / SWIM_SPEED, strafe: 0, rise: 0 }, dt, confine), yaw: s.yaw, pitch: s.pitch };
  if (!looking) {
    const see = pointOnDrift(path, at + LOOK_AHEAD), k = 1 - Math.exp(-dt / 2.4);
    const yaw = Math.atan2(see.x - s.x, -(see.z - s.z)) - s.yaw, turn = Math.atan2(Math.sin(yaw), Math.cos(yaw));
    diver = lookDiver(diver, turn * k, (Math.atan2(see.y - s.y, Math.hypot(see.x - s.x, see.z - s.z)) - s.pitch) * k);
  }
  return { at: at % path.length, diver };
}
