// 泳ぐ人の動き。入力（前後・左右・上下）から速さを決め、水の抵抗でゆっくり追従させる。
// 海底・構造物・海面・範囲の端には入らない。Three.jsに依存しない純粋な計算
import { HALF } from "./world";

export interface DiverState {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  /** 向き（ラジアン）。0が北（-z）、時計回りが正 */
  yaw: number;
  /** 上下の向き（ラジアン）。上が正 */
  pitch: number;
}

/** 入力。それぞれ-1〜1 */
export interface DiverInput { forward: number; strafe: number; rise: number }

/** 泳ぐ速さ（m/秒） */
export const SWIM_SPEED = 2.5;
/** 浮上・潜降の速さ（m/秒） */
export const RISE_SPEED = 1.4;
/** 速さが入力に追いつくまでの時間の目安（秒）。水の重さを表す */
export const DRAG_SECONDS = 0.45;
/** 目の高さの上限（m）。海面より上には出ない */
export const SURFACE_CAP = -0.6;
/** 底から離す距離（m）。体が底や構造物にめり込まない */
export const CLEARANCE = 0.7;
/** 範囲の端から離す距離（m） */
export const EDGE_MARGIN = 12;
export const MAX_PITCH = (80 * Math.PI) / 180;

/** 向き（yaw・pitch）から、前を向く単位ベクトルを求める */
export function forwardOf(yaw: number, pitch: number) {
  const c = Math.cos(pitch);
  return { x: Math.sin(yaw) * c, y: Math.sin(pitch), z: -Math.cos(yaw) * c };
}

/** その地点に入れるか。底から離す距離を取っても海面の下に収まり、範囲の中にある所だけ入れる */
export function canEnter(x: number, z: number, floorAt: (x: number, z: number) => number): boolean {
  const limit = HALF - EDGE_MARGIN;
  return Math.abs(x) <= limit && Math.abs(z) <= limit && floorAt(x, z) + CLEARANCE <= SURFACE_CAP;
}

/** dt秒だけ進める。floorAtは、その地点の底の高さ（m） */
export function stepDiver(s: DiverState, input: DiverInput, dt: number, floorAt: (x: number, z: number) => number): DiverState {
  const f = forwardOf(s.yaw, s.pitch);
  const rx = Math.cos(s.yaw), rz = Math.sin(s.yaw);
  const clamp = (v: number) => Math.max(-1, Math.min(1, v));
  const fw = clamp(input.forward), st = clamp(input.strafe), up = clamp(input.rise);
  const tx = (f.x * fw + rx * st * 0.8) * SWIM_SPEED;
  const ty = f.y * fw * SWIM_SPEED + up * RISE_SPEED;
  const tz = (f.z * fw + rz * st * 0.8) * SWIM_SPEED;
  const k = 1 - Math.exp(-dt / DRAG_SECONDS);
  let vx = s.vx + (tx - s.vx) * k, vy = s.vy + (ty - s.vy) * k, vz = s.vz + (tz - s.vz) * k;

  // 壁や陸に当たったら、当たらない向きにだけ進む（壁に沿って滑る）
  let x = s.x, z = s.z;
  const nx = s.x + vx * dt, nz = s.z + vz * dt;
  if (canEnter(nx, nz, floorAt)) { x = nx; z = nz; }
  else if (canEnter(nx, s.z, floorAt)) { x = nx; vz = 0; }
  else if (canEnter(s.x, nz, floorAt)) { z = nz; vx = 0; }
  else { vx = 0; vz = 0; }

  let y = s.y + vy * dt;
  const low = floorAt(x, z) + CLEARANCE;
  if (y < low) { y = low; vy = Math.max(0, vy); }
  if (y > SURFACE_CAP) { y = SURFACE_CAP; vy = Math.min(0, vy); }
  return { ...s, x, y, z, vx, vy, vz };
}

/** 見回す。dyaw・dpitchはラジアン。真上と真下の手前で止める */
export function lookDiver(s: DiverState, dyaw: number, dpitch: number): DiverState {
  const yaw = ((s.yaw + dyaw) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
  return { ...s, yaw, pitch: Math.max(-MAX_PITCH, Math.min(MAX_PITCH, s.pitch + dpitch)) };
}

/** 向きを方位（度。北が0、時計回り）にする */
export const headingOf = (yaw: number) => (((yaw * 180) / Math.PI) % 360 + 360) % 360;
