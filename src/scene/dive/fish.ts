// 回遊魚の群れの動き。1匹ずつが、近くの仲間に対する3つの決まり（離れすぎない・向きをそろえる・ぶつからない）で泳ぐと、
// 全体が1つの群れとしてまとまって動く。泳ぐ人が近づくと逃げ、海底・構造物・海面には入らない。
// Three.jsに依存しない純粋な計算なので、テストで確かめられる
import type { Ground, Vec3 } from "./terrain";

export interface School {
  n: number;
  /** 位置と速さ（x, y, zの順に並べる。mとm/秒） */
  pos: Float32Array;
  vel: Float32Array;
  /** 尾を振る動きの進み（ラジアン）。速く泳ぐほど速く進む */
  phase: Float32Array;
  /** 群れが目指す点。ゆっくり向きを変えながら進む */
  target: Vec3;
  /** 目指す点が進む向き（ラジアン。0が北、時計回り）と、底からの高さ（m） */
  heading: number;
  height: number;
  /** 進む先がふさがっているか。数コマに1回だけ調べて覚えておく */
  blocked: Uint8Array;
  frame: number;
  seed: number;
}

/** 仲間として見る距離（m）と、近すぎるとみなす距離（m） */
const NEIGHBOR = 1.3;
const TOO_CLOSE = 0.34;
/** ふだんの速さの範囲（m/秒）と、逃げるときに足せる速さ（m/秒） */
export const CRUISE_MIN = 0.7;
export const CRUISE_MAX = 1.5;
const FLEE_BOOST = 2.6;
/** 泳ぐ人がこの距離より近づくと逃げる（m） */
export const FLEE_RADIUS = 4.5;
/** 底と海面から離す距離（m） */
export const FISH_CLEARANCE = 0.9;
/** 群れが泳げる水の深さの下限（m）。これより浅い所へは向かわない */
const MIN_WATER = 2.6;
/** 泳ぐ人からこれより離れた群れは、見えない所で泳ぐ人のまわりへ移す（m） */
export const LOST_RADIUS = 46;
/** 移すときの、泳ぐ人からの距離（m）。水の中の見通しより遠い */
const RESPAWN_RADIUS = 28;
/** 群れが泳ぐ人からこれより離れたら、ゆっくり向きを変えて戻ってくる（m）と、その速さ（ラジアン/秒） */
const STRAY = 11;
const COME_BACK = 0.35;
/** 進む先がふさがっているかを調べ直す間隔（コマ） */
const AHEAD_EVERY = 6;

function rand(s: School): number {
  s.seed = (Math.imul(s.seed, 1664525) + 1013904223) | 0;
  return (s.seed >>> 0) / 4294967296;
}

/** その地点に、群れが泳げる深さの水があるか */
const hasWater = (x: number, z: number, g: Ground) => g.inside(x, z, 20) && g.floorAt(x, z) < -MIN_WATER;

/** 群れが泳ぐ高さ（m）。底からheightだけ上。浅い所では、底と海面の間に収める */
function levelY(floor: number, height: number): number {
  const low = floor + FISH_CLEARANCE + 0.4, high = -FISH_CLEARANCE - 0.4;
  return low >= high ? (low + high) / 2 : Math.min(high, Math.max(low, floor + height));
}

/** 群れを作る。centerのまわりに散らして置く */
export function makeSchool(n: number, seed: number, center: Vec3, g: Ground): School {
  const s: School = {
    n, pos: new Float32Array(n * 3), vel: new Float32Array(n * 3), phase: new Float32Array(n),
    target: { ...center }, heading: 0, height: 3, blocked: new Uint8Array(n), frame: 0, seed: seed | 0 || 1,
  };
  placeSchool(s, center, rand(s) * Math.PI * 2, g);
  return s;
}

/** 群れをcenterのまわりへ置き直し、headingの向きへ泳がせる */
export function placeSchool(s: School, center: Vec3, heading: number, g: Ground) {
  s.heading = heading;
  // 泳ぐ人は底の近くにいることが多いので、群れも底から数mの高さを泳がせる
  s.height = 1.6 + 4 * rand(s);
  const floor = g.floorAt(center.x, center.z);
  s.target = { x: center.x, y: levelY(floor, s.height), z: center.z };
  const vx = Math.sin(heading), vz = -Math.cos(heading);
  // 群れは、進む向きに長い形にまとまる
  const spread = 0.5 * Math.cbrt(s.n);
  for (let i = 0; i < s.n; i++) {
    const a = rand(s) * Math.PI * 2, r = spread * Math.sqrt(rand(s)), along = (rand(s) - 0.5) * spread * 2.4;
    s.pos[i * 3] = s.target.x + vx * along + Math.cos(a) * r * 0.8;
    s.pos[i * 3 + 1] = s.target.y + (rand(s) - 0.5) * Math.min(spread, 1.6);
    s.pos[i * 3 + 2] = s.target.z + vz * along + Math.sin(a) * r * 0.8;
    const speed = CRUISE_MIN + (CRUISE_MAX - CRUISE_MIN) * rand(s);
    s.vel[i * 3] = vx * speed; s.vel[i * 3 + 1] = 0; s.vel[i * 3 + 2] = vz * speed;
    s.phase[i] = rand(s) * Math.PI * 2;
    s.blocked[i] = 0;
  }
}

/** 群れの中心 */
export function schoolCenter(s: School): Vec3 {
  let x = 0, y = 0, z = 0;
  for (let i = 0; i < s.n; i++) { x += s.pos[i * 3]; y += s.pos[i * 3 + 1]; z += s.pos[i * 3 + 2]; }
  return { x: x / s.n, y: y / s.n, z: z / s.n };
}

/** 目指す点を進める。浅い所や陸に向かうときは、水のある向きへ曲がる */
function stepTarget(s: School, dt: number, diver: Vec3, g: Ground) {
  // 向きは、ゆっくりふらつく
  s.heading += (rand(s) - 0.5) * 1.2 * dt;
  const dx = diver.x - s.target.x, dz = diver.z - s.target.z;
  if (Math.hypot(dx, dz) > STRAY) {
    const off = Math.atan2(dx, -dz) - s.heading, short = Math.atan2(Math.sin(off), Math.cos(off));
    s.heading += Math.sign(short) * Math.min(Math.abs(short), COME_BACK * dt);
  }
  const ahead = 9;
  for (let k = 0; k < 8; k++) {
    // 先がふさがっていたら、左右に少しずつ大きく向きを変えて、水のある向きを探す
    const turn = k === 0 ? 0 : (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.7;
    const h = s.heading + turn;
    if (hasWater(s.target.x + Math.sin(h) * ahead, s.target.z - Math.cos(h) * ahead, g)) {
      s.heading += turn * Math.min(1, dt * 2.5);
      break;
    }
  }
  const speed = (CRUISE_MIN + CRUISE_MAX) / 2;
  const nx = s.target.x + Math.sin(s.heading) * speed * dt, nz = s.target.z - Math.cos(s.heading) * speed * dt;
  if (hasWater(nx, nz, g)) { s.target.x = nx; s.target.z = nz; }
  s.target.y += (levelY(g.floorAt(s.target.x, s.target.z), s.height) - s.target.y) * Math.min(1, dt * 0.8);
}

/**
 * dt秒だけ進める。diverは泳ぐ人の位置、gは海の形。
 * 群れが泳ぐ人から離れすぎたら、見えない距離の所へ移して、泳ぐ人の近くを横切らせる
 */
export function stepSchool(s: School, dt: number, diver: Vec3, g: Ground) {
  dt = Math.min(dt, 0.05);
  if (dt <= 0) return;
  const c = schoolCenter(s);
  if (Math.hypot(c.x - diver.x, c.z - diver.z) > LOST_RADIUS) moveSchoolNear(s, diver, g);
  stepTarget(s, dt, diver, g);
  s.frame++;

  const { n, pos, vel } = s;
  for (let i = 0; i < n; i++) {
    const i3 = i * 3;
    const px = pos[i3], py = pos[i3 + 1], pz = pos[i3 + 2];
    let vx = vel[i3], vy = vel[i3 + 1], vz = vel[i3 + 2];

    // 近くの仲間：中心へ寄り、向きをそろえ、近すぎる相手からは離れる
    let count = 0, cx = 0, cy = 0, cz = 0, ax = 0, ay = 0, az = 0, sx = 0, sy = 0, sz = 0;
    for (let j = 0; j < n; j++) {
      if (j === i) continue;
      const j3 = j * 3;
      const dx = pos[j3] - px, dy = pos[j3 + 1] - py, dz = pos[j3 + 2] - pz;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > NEIGHBOR * NEIGHBOR) continue;
      count++;
      cx += dx; cy += dy; cz += dz;
      ax += vel[j3]; ay += vel[j3 + 1]; az += vel[j3 + 2];
      if (d2 < TOO_CLOSE * TOO_CLOSE) {
        const d = Math.sqrt(d2) || 1e-3, push = (1 - d / TOO_CLOSE) / d;
        sx -= dx * push; sy -= dy * push; sz -= dz * push;
      }
    }
    let fx = sx * 9, fy = sy * 9, fz = sz * 9;
    if (count) {
      fx += (cx / count) * 0.9 + (ax / count - vx) * 1.8;
      fy += (cy / count) * 0.9 + (ay / count - vy) * 1.8;
      fz += (cz / count) * 0.9 + (az / count - vz) * 1.8;
    }

    // 群れが目指す点へ向かう。離れているほど強く引かれるが、強さには上限がある
    const tx = s.target.x - px, ty = s.target.y - py, tz = s.target.z - pz;
    const td = Math.hypot(tx, ty, tz) || 1e-3, pull = Math.min(td * 0.4, 2.2) / td;
    fx += tx * pull; fy += ty * pull * 0.6; fz += tz * pull;

    // 泳ぐ人が近づくと、反対の向きへ逃げる。近いほど強い
    const ex = px - diver.x, ey = py - diver.y, ez = pz - diver.z;
    const ed = Math.hypot(ex, ey, ez) || 1e-3;
    const fear = ed < FLEE_RADIUS ? (1 - ed / FLEE_RADIUS) ** 2 : 0;
    if (fear > 0) { fx += (ex / ed) * fear * 32; fy += (ey / ed) * fear * 12; fz += (ez / ed) * fear * 32; }

    // 進む先がふさがっているかは、数コマに1回だけ調べる。ふさがっていたら、止まって引き返す
    if ((i + s.frame) % AHEAD_EVERY === 0) s.blocked[i] = g.floorAt(px + vx * 1.3, pz + vz * 1.3) > Math.min(py - 0.3, -MIN_WATER) ? 1 : 0;
    if (s.blocked[i]) {
      const h = Math.hypot(vx, vz) || 1e-3;
      fx -= (vx / h) * 7; fz -= (vz / h) * 7;
    }

    const before = Math.hypot(vx, vy, vz);
    vx += fx * dt; vy += fy * dt; vz += fz * dt;
    // 魚はほぼ水平に泳ぐので、上下の速さは早く収まる
    vy *= Math.exp(-dt * 2.2);
    // 速さの上限は、ふだんの速さに、逃げるときの分を足したもの。逃げた後は、少しずつふだんの速さへ戻る
    const speed = Math.hypot(vx, vy, vz) || 1e-3;
    const limit = Math.max(CRUISE_MAX + FLEE_BOOST * Math.min(1, fear * 3), before - 2.5 * dt);
    const k = Math.max(CRUISE_MIN, Math.min(limit, speed)) / speed;
    vx *= k; vy *= k; vz *= k;

    // 進んだ先に水が無ければ（陸や構造物の中）、横へは進まず、向きを返す
    let nx = px + vx * dt, nz = pz + vz * dt;
    let low = g.floorAt(nx, nz) + FISH_CLEARANCE;
    const high = -FISH_CLEARANCE;
    if (low > high) {
      nx = px; nz = pz; vx = -vx; vz = -vz;
      low = Math.min(g.floorAt(px, pz) + FISH_CLEARANCE, high);
    }
    // 底と海面の近くでは、離れる向きへ押し戻す（次のコマの速さに効く）
    const ny = py + vy * dt;
    if (ny < low + 0.8) vy += (low + 0.8 - ny) * 7 * dt;
    if (ny > high - 0.5) vy -= (ny - (high - 0.5)) * 7 * dt;
    pos[i3] = nx;
    pos[i3 + 1] = Math.max(low, Math.min(high, ny));
    pos[i3 + 2] = nz;
    vel[i3] = vx; vel[i3 + 1] = vy; vel[i3 + 2] = vz;
    s.phase[i] += dt * (5 + 9 * Math.hypot(vx, vy, vz));
  }
}

/**
 * 群れを、泳ぐ人からradius離れた、水のある所へ移す。泳ぐ人の近くを横切る向きに泳がせる。
 * 既定の距離は水の中の見通しより遠いので、移る所は見えない
 */
export function moveSchoolNear(s: School, diver: Vec3, g: Ground, radius = RESPAWN_RADIUS) {
  for (let k = 0; k < 16; k++) {
    const a = rand(s) * Math.PI * 2;
    const x = diver.x + Math.sin(a) * radius, z = diver.z - Math.cos(a) * radius;
    if (!hasWater(x, z, g)) continue;
    // 泳ぐ人の方へ、少し横へずらして向かう
    placeSchool(s, { x, y: 0, z }, a + Math.PI + (rand(s) - 0.5) * 0.7, g);
    return;
  }
}
