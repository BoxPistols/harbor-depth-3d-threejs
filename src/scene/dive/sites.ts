// 潜るポイント。選ぶと、その場所の底の少し上から潜り始める。位置は港の範囲の割合（0〜1）
import { CLEARANCE, SURFACE_CAP, type DiverState } from "./diver";
import { floorY, toWorld } from "./world";
import { ZONES } from "../../domain/zones";

export interface DiveSite {
  id: string;
  name: string;
  /** 何が見られるか（1行） */
  note: string;
  nx: number;
  nz: number;
  /** 潜り始めの向き（度。北が0、時計回り） */
  heading: number;
  /** 底からの高さ（m） */
  above: number;
}

export const SITES: DiveSite[] = [
  { id: "reef", name: "東の岩礁", note: "砂地から立ち上がる岩の斜面。浅い頂上は必要水深を下回る", nx: 0.7, nz: 0.33, heading: 100, above: 2.4 },
  { id: "breakwater", name: "西防波堤の先端", note: "外海の側に積まれた消波ブロックと、立ち上がる防波堤の壁", nx: 0.335, nz: 0.497, heading: 255, above: 3 },
  { id: "channel", name: "港口の航路", note: "掘り下げた航路の底と、斜めの縁（法面）", nx: 0.497, nz: 0.6, heading: 350, above: 1.6 },
  { id: "sand", name: "沖の砂地", note: "深い砂地に続く砂漣。光が届きにくく、青緑に沈む", nx: 0.5, nz: 0.15, heading: 300, above: 2 },
  { id: "basin", name: "船だまり", note: "岸壁に囲まれた浅い泥の底。港の中は水が濁る", nx: 0.43, nz: 0.8, heading: 180, above: 1.5 },
];

/** ポイントから潜り始めるときの状態。底からの高さは、海面の下に収まる範囲に丸める */
export function startAt(site: DiveSite): DiverState {
  const { x, z } = toWorld(site.nx, site.nz);
  const floor = floorY(x, z);
  const y = Math.min(SURFACE_CAP, floor + Math.max(CLEARANCE, site.above));
  return { x, y, z, vx: 0, vy: 0, vz: 0, yaw: (site.heading * Math.PI) / 180, pitch: -0.12 };
}

/** ポイントの底の水深（m） */
export function siteDepth(site: DiveSite): number {
  const { x, z } = toWorld(site.nx, site.nz);
  return -floorY(x, z);
}

/** 業務の画面の区画から潜るときのポイント。区画の中心から、沖（北）を向いて潜る */
export function siteOfZone(zoneId: string): DiveSite | undefined {
  const z = ZONES.find((x) => x.id === zoneId);
  if (!z) return undefined;
  return { id: z.id, name: z.name, note: "業務の画面で選んだ区画の中心", nx: (z.x0 + z.x1) / 2, nz: (z.z0 + z.z1) / 2, heading: 0, above: 2 };
}

/** 区画から潜るときのURL（#/dive/区画のid） */
export const diveHrefOfZone = (zoneId: string) => `#/dive/${zoneId}`;

/** URLの#から、区画から潜るポイントを読む。区画の指定が無いときはundefined */
export function siteFromHash(hash: string): DiveSite | undefined {
  const m = /^#\/dive\/([\w-]+)/.exec(hash);
  return m ? siteOfZone(m[1]) : undefined;
}
