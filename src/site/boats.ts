// 業務の対象物「協力漁船」。漁の行き帰りに魚群探知機で水深を測り、データを送ってくる船。
// 船の名前・測った点の数・航跡は架空のもの。港の形と水深は実測なので、航跡は実際に通れる所を選んで引いてある
import { distance } from "./geo";
import { inside } from "./polygon";
import type { Pt } from "./types";
import { ZONES, type Zone } from "./zones";

export interface Boat {
  id: string;
  name: string;
  /** 直近の航海で測った点の数 */
  soundings: number;
  /** 最後に帰港した日（何日前か） */
  lastVoyageDaysAgo: number;
  /** 直近の航跡。場面の座標（m）の、およそ TRACK_STEP ごとの等間隔の点。港から沖へ向かう順 */
  track: Pt[];
}

/** 航跡の点の間隔の目安（m） */
export const TRACK_STEP = 5;

/**
 * 通る所を順に並べた点を、すべて通るなめらかな線にして、等間隔の点で返す。
 * 求心型の Catmull-Rom を使う。点の間隔がばらついていても、曲がり角で輪にならず、外へのふくらみが小さい
 */
export function smoothTrack(nodes: readonly Pt[], step = TRACK_STEP): Pt[] {
  const n = nodes.length, beyond = (a: Pt, b: Pt): Pt => [2 * a[0] - b[0], 2 * a[1] - b[1]];
  const p = [beyond(nodes[0], nodes[1]), ...nodes, beyond(nodes[n - 1], nodes[n - 2])];
  const fine: Pt[] = [nodes[0]];
  for (let i = 1; i < n; i++) {
    const [a, b, c, d] = p.slice(i - 1, i + 3);
    const t1 = Math.sqrt(distance(a, b)), t2 = t1 + Math.sqrt(distance(b, c)), t3 = t2 + Math.sqrt(distance(c, d));
    const parts = Math.max(4, Math.ceil(distance(b, c)));
    for (let k = 1; k <= parts; k++) {
      const t = t1 + ((t2 - t1) * k) / parts;
      const mix = (u: Pt, v: Pt, tu: number, tv: number): Pt => {
        const w = (t - tu) / (tv - tu);
        return [u[0] + (v[0] - u[0]) * w, u[1] + (v[1] - u[1]) * w];
      };
      const ab = mix(a, b, 0, t1), bc = mix(b, c, t1, t2), cd = mix(c, d, t2, t3);
      fine.push(mix(mix(ab, bc, 0, t2), mix(bc, cd, t1, t3), t1, t2));
    }
  }
  // 細かい点の列をたどり、同じ長さごとに点を取り直す
  const far = [0];
  for (let i = 1; i < fine.length; i++) far.push(far[i - 1] + distance(fine[i - 1], fine[i]));
  const total = far[far.length - 1], count = Math.max(1, Math.round(total / step));
  const out: Pt[] = [];
  for (let k = 0, i = 0; k <= count; k++) {
    const s = (total * k) / count;
    while (i < far.length - 2 && far[i + 1] < s) i++;
    const w = (s - far[i]) / (far[i + 1] - far[i]);
    out.push([fine[i][0] + (fine[i + 1][0] - fine[i][0]) * w, fine[i][1] + (fine[i + 1][1] - fine[i][1]) * w]);
  }
  return out;
}

export const BOATS: Boat[] = [
  {
    // 北西の船だまりから、浮き消波堤の西側を抜けて港口へ
    id: "b-1", name: "第一 海幸丸", soundings: 18240, lastVoyageDaysAgo: 1,
    track: smoothTrack([
      [-452, -392], [-480, -340], [-490, -250], [-462, -185], [-400, -138], [-345, -75], [-290, -5], [-225, 75], [-130, 128], [-30, 150], [60, 165], [92, 190],
      [95, 240], [75, 330], [88, 410], [150, 478], [235, 528], [300, 600], [330, 700], [300, 830], [260, 1100],
    ]),
  },
  {
    // 荷さばき所の前から、二つの突堤のあいだを抜けて港口へ
    id: "b-2", name: "第三 浜風丸", soundings: 9620, lastVoyageDaysAgo: 3,
    track: smoothTrack([
      [40, -138], [45, -100], [50, -45], [38, -5], [48, 32], [80, 45], [100, 75], [98, 120], [92, 175], [80, 250], [45, 340], [75, 420], [150, 495], [225, 545],
      [260, 640], [150, 760], [-100, 900], [-500, 1000],
    ]),
  },
  {
    // 東の岸壁から、東の泊地を回って港口へ
    id: "b-3", name: "大漁丸", soundings: 4310, lastVoyageDaysAgo: 46,
    track: smoothTrack([
      [300, -60], [290, -20], [250, 40], [170, 90], [115, 150], [92, 200], [85, 280], [70, 360], [110, 445], [190, 505], [280, 560], [350, 640], [560, 760], [900, 900],
    ]),
  },
];

// 航跡の点は 5m おきで、いちばん狭い区画でも幅が 40m を超えるので、点が入っているかを見れば足りる
const passes = (b: Boat, z: Zone) => b.track.some(([x, zz]) => inside(z.poly, x, zz));

/** その船が通った区画 */
export const zonesOfBoat = (b: Boat, zones: readonly Zone[] = ZONES) => zones.filter((z) => passes(b, z));

/** date（YYYY-MM-DD）から today までの日数。どちらも暦の日で数え、時刻は見ない */
export function daysSince(date: string, today: Date): number {
  const [y, m, d] = date.split("-").map(Number);
  return Math.round((Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()) - Date.UTC(y, m - 1, d)) / 86_400_000);
}

/**
 * 区画のデータの新しさ（何日前か）と、測った船。どの船も通らない区画は、県の測量のデータのまま。
 * surveyDays は測量からの日数（daysSince(meta.survey.sea, 今日)）
 */
export function freshness(z: Zone, surveyDays: number, boats: readonly Boat[] = BOATS) {
  const by = boats.filter((b) => passes(b, z) && b.lastVoyageDaysAgo < surveyDays);
  return by.length
    ? { days: Math.min(...by.map((b) => b.lastVoyageDaysAgo)), boats: by, source: "boat" as const }
    : { days: surveyDays, boats: by, source: "survey" as const };
}

/** 30日より古いデータは、判定の前に測り直してもらう */
export const STALE_DAYS = 30;
