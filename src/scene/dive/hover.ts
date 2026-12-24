// その場に留まる魚の群れ。1匹ずつが自分の居場所のまわりをゆっくり漂い、同じ向き（流れの来る方）を向く。
// 泳ぐ人が近づくと離れ、遠ざかると戻る。回遊する群れ（fish.ts）と違い、岩やサンゴのそばから動かない。
// Three.jsに依存しない純粋な計算なので、テストで確かめられる
import { randoms } from "./noise";
import type { Vec3 } from "./terrain";

/** 群れの居場所：中心と、横・縦の広がり（m） */
export interface Haunt extends Vec3 { r: number; h: number }

export interface HoverStyle {
  /** 流れの来る方（ラジアン。0が北） */
  facing: number;
  /** 漂う広さ（m）。1m以上なら、同じ居場所の魚が連れ立って、岩のまわりを泳ぎ回る */
  wander: number;
  /** 泳ぐ人がこの距離より近づくと離れる（m） */
  shy: number;
  /** その点が水の中（岩から離れている）か */
  free: (p: Vec3) => boolean;
  /** 底の高さ（m）。渡すと、その上を泳ぐ */
  floorAt?: (x: number, z: number) => number;
}

export interface Hover {
  n: number;
  pos: Float32Array;
  vel: Float32Array;
  /** 向き。長さは揃えていない */
  dir: Float32Array;
  /** 尾を振る動きの進み（ラジアン） */
  phase: Float32Array;
  home: Float32Array;
  /** 漂い方の違い（1匹に3つ、ラジアン） */
  mood: Float32Array;
  style: HoverStyle;
  time: number;
}

/** 居場所に散らして群れを作る */
export function makeHover(n: number, seed: number, haunts: readonly Haunt[], style: HoverStyle): Hover {
  const next = randoms(seed), home = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const at = haunts[i % haunts.length];
    let p: Vec3 = at;
    for (let k = 0; k < 20; k++) {
      const a = next() * Math.PI * 2, r = at.r * Math.sqrt(next());
      const q = { x: at.x + Math.cos(a) * r, y: at.y + (next() - 0.5) * 2 * at.h * Math.sqrt(1 - (r / at.r) ** 2 * 0.8), z: at.z + Math.sin(a) * r };
      if (style.free(q)) { p = q; break; }
    }
    home.set([p.x, p.y, p.z], i * 3);
  }
  // 連れ立って泳ぐ魚は、同じ居場所の仲間とほとんど同じ動きにする
  const shared = Float32Array.from({ length: haunts.length * 3 }, () => next() * 6.28), mood = (i: number) => style.wander < 1 ? next() * 6.28 : shared[(Math.floor(i / 3) % haunts.length) * 3 + (i % 3)] + next() * 0.35;
  return {
    n, home, pos: home.slice(), vel: new Float32Array(n * 3), dir: new Float32Array(n * 3).fill(1), style, time: next() * 100,
    phase: Float32Array.from({ length: n }, () => next() * 6.28), mood: Float32Array.from({ length: n * 3 }, (_, i) => mood(i)),
  };
}

export function stepHover(h: Hover, dt: number, diver: Vec3) {
  dt = Math.min(dt, 0.05);
  h.time += dt;
  const t = h.time, { pos, vel, dir, home, mood } = h, { facing, wander, shy, floorAt } = h.style, pace = 1 / (1 + wander * 0.9);
  // 群れ全体が、うねりに合わせてゆっくり行き来する
  const surge = 0.22 * Math.sin(t * 0.7), fx = Math.sin(facing), fz = -Math.cos(facing);
  for (let i = 0; i < h.n; i++) {
    const o = i * 3, w = (0.35 + 0.3 * Math.sin(mood[o] * (wander < 1 ? 7 : 1))) * pace;
    const tx = home[o] + wander * Math.sin(t * w + mood[o]) + fx * surge, tz = home[o + 2] + wander * Math.sin(t * w * 0.9 + mood[o + 2]) + fz * surge;
    let ty = home[o + 1] + 0.16 * Math.sin(t * w * 1.3 + mood[o + 1]);
    if (floorAt) ty = Math.max(ty, floorAt(pos[o] + dir[o], pos[o + 2] + dir[o + 2]) + 0.45);
    let ax = (tx - pos[o]) * 1.5, ay = (ty - pos[o + 1]) * 1.5, az = (tz - pos[o + 2]) * 1.5;
    const ex = pos[o] - diver.x, ey = pos[o + 1] - diver.y, ez = pos[o + 2] - diver.z, ed = Math.hypot(ex, ey, ez) || 1e-3;
    if (ed < shy) { const push = ((1 - ed / shy) * 7) / ed; ax += ex * push; ay += ey * push * 0.5; az += ez * push; }
    const drag = 2.1;
    vel[o] += (ax - vel[o] * drag) * dt; vel[o + 1] += (ay - vel[o + 1] * drag) * dt; vel[o + 2] += (az - vel[o + 2] * drag) * dt;
    pos[o] += vel[o] * dt; pos[o + 1] += vel[o + 1] * dt; pos[o + 2] += vel[o + 2] * dt;
    // 止まっている間は流れの方を、動いている間は進む方を向く。向きは1匹ずつ少し違い、ゆっくり変わる
    const turn = facing + 0.75 * Math.sin(t * 0.23 + mood[o + 1] * 3) * Math.sin(mood[o + 2]);
    dir[o] = Math.sin(turn) * 0.22 + vel[o]; dir[o + 1] = vel[o + 1] * 0.3; dir[o + 2] = -Math.cos(turn) * 0.22 + vel[o + 2];
    h.phase[i] += dt * (4 + 16 * Math.hypot(vel[o], vel[o + 1], vel[o + 2]));
  }
}
