// 潜る所。福田漁港のポイントは、その場所の底の少し上から潜り始める。位置は港の座標（m。xが東、zが南）。
// 架空の海は、実在の場所ではなく、計算で作った海。海ごとの座標で、潜り始めの位置と向きを決めてある
import { ZONES, zoneCenter } from "../../site/zones";
import type { DiverState } from "./diver";
import { CLEARANCE, SURFACE_CAP, canEnter } from "./terrain";
import { HARBOR, floorY } from "./world";

interface Place {
  id: string;
  name: string;
  /** 何が見られるか（1行） */
  note: string;
  x: number;
  z: number;
  /** 潜り始めの向き（度。北が0、時計回り） */
  heading: number;
}

/** 福田漁港のポイント。aboveは底からの高さ（m） */
export interface HarborSite extends Place { sea: "harbor"; above: number }
/** 架空の海。yは潜り始めの高さ（m）、pitchは見上げる角度（度） */
export interface BonusSite extends Place { sea: "blue-cave" | "tropical"; y: number; pitch: number }
export type DiveSite = HarborSite | BonusSite;
export type SeaId = DiveSite["sea"];

/** 福田漁港のポイント。depthは底の水深（m）。港のデータを読む前の一覧にも出すので、実測の水深から求めた値を書いておく（テストで照合する） */
export const SITES: (HarborSite & { depth: number })[] = [
  { sea: "harbor", id: "breakwater", name: "沖の防波堤のすそ", note: "外海の波を受ける消波ブロックの山。すき間に魚が集まる", x: 208, z: 408, heading: 285, above: 1.2, depth: 4.1 },
  { sea: "harbor", id: "channel", name: "港口", note: "船が必ず通る所。外からの砂がたまりやすい", x: 92, z: 160, heading: 190, above: 1.2, depth: 3.2 },
  { sea: "harbor", id: "sand", name: "南の漁場の砂地", note: "遠州灘へ続く砂の底。砂漣が並ぶ", x: 200, z: 770, heading: 320, above: 1.8, depth: 9.1 },
  { sea: "harbor", id: "basin", name: "荷さばき所の前", note: "水揚げの船が着く、静かな泥の底", x: 60, z: -90, heading: 350, above: 1.2, depth: 3.2 },
  { sea: "harbor", id: "shoal", name: "東防波堤の内側", note: "砂がたまって浅くなっている所。海面がすぐ上に見える", x: 440, z: 118, heading: 110, above: 1, depth: 1.9 },
];

/** 架空の海 */
export const BONUS: BonusSite[] = [
  { sea: "blue-cave", id: "blue-cave", name: "青の洞窟", note: "岩の口から日が差し込み、水が青く光る洞窟。口の外は岩壁と砂の棚", x: 1, y: -4.6, z: -3, heading: 176, pitch: 2 },
  { sea: "tropical", id: "tropical", name: "南国の海", note: "白い砂の水路とサンゴ礁。小魚の群れとウミガメが泳ぐ", x: 0, y: -5.2, z: 31, heading: 0, pitch: 1 },
];

/** ポイントから潜り始めるときの状態。底からの高さは、海面の下に収まる範囲に丸める */
export function startAt(site: DiveSite): DiverState {
  const start = { vx: 0, vy: 0, vz: 0, yaw: (site.heading * Math.PI) / 180 };
  if (site.sea !== "harbor") return { ...start, x: site.x, y: site.y, z: site.z, pitch: (site.pitch * Math.PI) / 180 };
  // 区画の中心が浅すぎて泳げないときは、近くの泳げる所へずらす
  let { x, z } = site;
  for (let r = 0; r < 60 && !canEnter(x, z, HARBOR); r += 0.5) { x = site.x + Math.cos(r * 2.4) * r; z = site.z + Math.sin(r * 2.4) * r; }
  return { ...start, x, y: Math.min(SURFACE_CAP, floorY(x, z) + Math.max(CLEARANCE, site.above)), z, pitch: -0.12 };
}

/** 業務の画面の区画から潜るときのポイント。区画の中心から、沖（南）を向いて潜る */
export function siteOfZone(zoneId: string): HarborSite | undefined {
  const zone = ZONES.find((q) => q.id === zoneId);
  if (!zone) return undefined;
  const [x, z] = zoneCenter(zone);
  return { sea: "harbor", id: zone.id, name: zone.name, note: "業務の画面で選んだ区画の中心", x, z, heading: 180, above: 1.5 };
}

/** 区画から潜るときのURL（#/dive/区画のid） */
export const diveHrefOfZone = (zoneId: string) => `#/dive/${zoneId}`;
/** 選んだ所を開くURL。架空の海は #/dive?sea=海のid。福田漁港は、開いたときにポイントを選ぶ */
export const diveHrefOf = (site: DiveSite) => (site.sea === "harbor" ? "#/dive" : `#/dive?sea=${site.id}`);

/** URLの#から、潜る所を読む。区画も架空の海も指定が無いときはundefined */
export function siteFromHash(hash: string): DiveSite | undefined {
  const m = /^#\/dive(?:\/([\w-]+)|\?(.*))/.exec(hash);
  if (!m) return undefined;
  if (m[1]) return siteOfZone(m[1]);
  const id = new URLSearchParams(m[2]).get("sea");
  return BONUS.find((s) => s.id === id);
}
