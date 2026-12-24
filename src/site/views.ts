// 視点：名前のついた見る位置と、区画や航跡へ寄るときの位置の計算。座標は場面の m（x＝東、y＝上、z＝南）
import { centerOf, longDirection } from "./polygon";
import type { Pt } from "./types";
import type { Zone } from "./zones";

export type Vec3 = [x: number, y: number, z: number];
/** カメラの位置と、見る点。見る点はいつも海面の上（y = 0）に置く */
export interface Eye { position: Vec3; target: Vec3 }
export interface View extends Eye { id: string; name: string }

/** 名前のついた視点。縦の画角 36 度で、横が縦の 1.35 倍より広い画面に合わせてある */
export const VIEWS: View[] = [
  // 低めに構えて、画面の上に空と水平線が入るようにする
  { id: "sea", name: "全体（海から）", position: [790, 350, 1290], target: [125, 0, 50] },
  { id: "over", name: "全体（斜め上から）", position: [530, 900, 1140], target: [40, 0, 130] },
  // 真下を向くと画面の上が決まらないので、わずかに南へずらして北を上にする
  { id: "top", name: "真上（北が上）", position: [0, 1900, 121], target: [0, 0, 120] },
  { id: "mouth", name: "港口", position: [210, 130, 480], target: [80, 0, 150] },
  { id: "east", name: "東の岸壁", position: [330, 120, 260], target: [270, 0, -50] },
  { id: "berth", name: "荷さばき所", position: [70, 75, 100], target: [40, 0, -110] },
  { id: "west", name: "西の泊地", position: [-170, 150, 260], target: [-260, 0, -50] },
  { id: "moorings", name: "北西の船だまり", position: [-560, 130, -160], target: [-430, 0, -400] },
  { id: "deposit", name: "東防波堤の内側", position: [560, 110, 300], target: [380, 0, 90] },
];

export interface Lens {
  /** 縦の画角（度） */
  fov?: number;
  /** 画面のうち、板などに隠れていない所の横÷縦 */
  aspect?: number;
  /** 端に残す余白の割合（0〜1 未満） */
  margin?: number;
  /** 見下ろす角度（度） */
  tilt?: number;
  /** 描いている海底の高さ（m。負）。起伏を強調すると海底が深く描かれ、手前の縁が画面から外れるので渡す */
  floor?: number;
}

const RAD = Math.PI / 180;
/** これより近づかない（m）。小さい区画でも、周りの岸や防波堤が入って場所が分かるようにする */
const NEAREST = 200;

/**
 * 点の集まりがちょうど画面に収まる位置を求める。center は見る点。
 * turn は、海の側（真南）から北を見る位置を 0 として、東へ回り込む角度（度）
 */
function eyeFor(points: readonly Pt[], center: Pt, turn: number, { fov = 36, aspect = 1.35, margin = 0.12, tilt = 38, floor = 0 }: Lens = {}): Eye {
  const a = turn * RAD, e = tilt * RAD, half = Math.tan((fov / 2) * RAD) * (1 - margin);
  // 見る点からカメラへ向かう向きと、画面の右・上の向き
  const back: Vec3 = [Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)];
  const right: Vec3 = [Math.cos(a), 0, -Math.sin(a)];
  const up: Vec3 = [-Math.sin(a) * Math.sin(e), Math.cos(e), -Math.cos(a) * Math.sin(e)];
  const dot = (u: Vec3, v: Vec3) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
  let far = NEAREST;
  for (const [x, z] of points) for (const y of [0, floor]) {
    const p: Vec3 = [x - center[0], y, z - center[1]];
    // 点までの奥行きは、カメラの距離から back の向きの成分を引いたもの。それに画角を掛けた広さに、横と縦のずれが収まる距離を取る
    far = Math.max(far, dot(p, back) + Math.max(Math.abs(dot(p, right)) / (half * aspect), Math.abs(dot(p, up)) / half));
  }
  return { position: [center[0] + back[0] * far, back[1] * far, center[1] + back[2] * far], target: [center[0], 0, center[1]] };
}

/** 区画へ寄る視点。長い方向が画面の横になる側へ回り込む。方角を見失わないよう、北を向いた姿勢から 40 度までにする */
export function viewOfZone(z: Zone, lens?: Lens): Eye {
  const [dx, dz] = longDirection(z.poly);
  // 長い方向と直角の2つの向きのうち、海（南）の側を、真南からの角度にする
  const turn = Math.atan2(dx < 0 ? dz : -dz, Math.abs(dx)) / RAD;
  return eyeFor(z.poly, centerOf(z.poly), Math.min(40, Math.max(-40, turn)), lens);
}

/** 航跡の全体が入る視点 */
export function viewOfTrack(track: readonly Pt[], lens?: Lens): Eye {
  const xs = track.map((p) => p[0]), zs = track.map((p) => p[1]);
  return eyeFor(track, [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...zs) + Math.max(...zs)) / 2], 0, lens);
}
