// 潜るポイント。選ぶと、その場所の底の少し上から潜り始める。位置は港の座標（m。xが東、zが南）
import { ZONES, zoneCenter } from "../../site/zones";
import { CLEARANCE, SURFACE_CAP, canEnter, type DiverState } from "./diver";
import { floorY } from "./world";

export interface DiveSite {
  id: string;
  name: string;
  /** 何が見られるか（1行） */
  note: string;
  x: number;
  z: number;
  /** 潜り始めの向き（度。北が0、時計回り） */
  heading: number;
  /** 底からの高さ（m） */
  above: number;
}

export const SITES: DiveSite[] = [
  { id: "breakwater", name: "沖の防波堤のすそ", note: "外海の波を受ける消波ブロックの山。すき間に魚が集まる", x: 208, z: 408, heading: 285, above: 1.2 },
  { id: "channel", name: "港口", note: "船が必ず通る所。外からの砂がたまりやすい", x: 92, z: 160, heading: 190, above: 1.2 },
  { id: "sand", name: "南の漁場の砂地", note: "遠州灘へ続く砂の底。砂漣が並ぶ", x: 200, z: 770, heading: 320, above: 1.8 },
  { id: "basin", name: "荷さばき所の前", note: "水揚げの船が着く、静かな泥の底", x: 60, z: -90, heading: 350, above: 1.2 },
  { id: "shoal", name: "東防波堤の内側", note: "砂がたまって浅くなっている所。海面がすぐ上に見える", x: 440, z: 118, heading: 110, above: 1 },
];

/** ポイントから潜り始めるときの状態。底からの高さは、海面の下に収まる範囲に丸める */
export function startAt(site: DiveSite): DiverState {
  // 区画の中心が浅すぎて泳げないときは、近くの泳げる所へずらす
  let { x, z } = site;
  for (let r = 0; r < 60 && !canEnter(x, z, floorY); r += 0.5) { x = site.x + Math.cos(r * 2.4) * r; z = site.z + Math.sin(r * 2.4) * r; }
  const y = Math.min(SURFACE_CAP, floorY(x, z) + Math.max(CLEARANCE, site.above));
  return { x, y, z, vx: 0, vy: 0, vz: 0, yaw: (site.heading * Math.PI) / 180, pitch: -0.12 };
}

/** ポイントの底の水深（m） */
export const siteDepth = (site: DiveSite) => -floorY(site.x, site.z);

/** 業務の画面の区画から潜るときのポイント。区画の中心から、沖（南）を向いて潜る */
export function siteOfZone(zoneId: string): DiveSite | undefined {
  const zone = ZONES.find((q) => q.id === zoneId);
  if (!zone) return undefined;
  const [x, z] = zoneCenter(zone);
  return { id: zone.id, name: zone.name, note: "業務の画面で選んだ区画の中心", x, z, heading: 180, above: 1.5 };
}

/** 区画から潜るときのURL（#/dive/区画のid） */
export const diveHrefOfZone = (zoneId: string) => `#/dive/${zoneId}`;

/** URLの#から、区画から潜るポイントを読む。区画の指定が無いときはundefined */
export function siteFromHash(hash: string): DiveSite | undefined {
  const m = /^#\/dive\/([\w-]+)/.exec(hash);
  return m ? siteOfZone(m[1]) : undefined;
}
