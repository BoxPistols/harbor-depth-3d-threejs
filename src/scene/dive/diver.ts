// 泳ぐ人の動き。入力（前後・左右・上下）から速さを決め、水の抵抗でゆっくり追従させる。
// 海底・岩・海面・範囲の端に入らないようにするのは terrain.ts。Three.jsに依存しない純粋な計算
import type { Confine, Motion } from "./terrain";

export interface DiverState extends Motion {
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
export const MAX_PITCH = (80 * Math.PI) / 180;

/** 向き（yaw・pitch）から、前を向く単位ベクトルを求める */
export function forwardOf(yaw: number, pitch: number) {
  const c = Math.cos(pitch);
  return { x: Math.sin(yaw) * c, y: Math.sin(pitch), z: -Math.cos(yaw) * c };
}

/** dt秒だけ進める。confineは、岩や底に入らないように直す（海ごとに違う） */
export function stepDiver(s: DiverState, input: DiverInput, dt: number, confine: Confine): DiverState {
  const f = forwardOf(s.yaw, s.pitch);
  const rx = Math.cos(s.yaw), rz = Math.sin(s.yaw);
  const clamp = (v: number) => Math.max(-1, Math.min(1, v));
  const fw = clamp(input.forward), st = clamp(input.strafe), up = clamp(input.rise);
  const tx = (f.x * fw + rx * st * 0.8) * SWIM_SPEED;
  const ty = f.y * fw * SWIM_SPEED + up * RISE_SPEED;
  const tz = (f.z * fw + rz * st * 0.8) * SWIM_SPEED;
  const k = 1 - Math.exp(-dt / DRAG_SECONDS);
  const vx = s.vx + (tx - s.vx) * k, vy = s.vy + (ty - s.vy) * k, vz = s.vz + (tz - s.vz) * k;
  return confine(s, { ...s, x: s.x + vx * dt, y: s.y + vy * dt, z: s.z + vz * dt, vx, vy, vz });
}

/** 見回す。dyaw・dpitchはラジアン。真上と真下の手前で止める */
export function lookDiver(s: DiverState, dyaw: number, dpitch: number): DiverState {
  const yaw = ((s.yaw + dyaw) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
  return { ...s, yaw, pitch: Math.max(-MAX_PITCH, Math.min(MAX_PITCH, s.pitch + dpitch)) };
}

/** 向きを方位（度。北が0、時計回り）にする */
export const headingOf = (yaw: number) => (((yaw * 180) / Math.PI) % 360 + 360) % 360;
