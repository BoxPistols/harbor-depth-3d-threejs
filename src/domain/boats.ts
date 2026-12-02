// 業務の対象物「協力漁船」。漁の行き帰りに魚群探知機で水深を測り、データを送ってくる船（モック）
import { ZONES, type Zone } from "./zones";

export interface Boat {
  id: string;
  name: string;
  /** 直近の航海で測った点の数 */
  soundings: number;
  /** 最後に帰港した日（何日前か） */
  lastVoyageDaysAgo: number;
  /** 直近の航跡。格子の割合（0〜1）の点の列 */
  track: [number, number][];
}

export const BOATS: Boat[] = [
  {
    id: "b-1", name: "第一 海幸丸", soundings: 18240, lastVoyageDaysAgo: 1,
    track: [[0.44, 0.84], [0.43, 0.72], [0.42, 0.58], [0.44, 0.44], [0.48, 0.3], [0.5, 0.18], [0.55, 0.1]],
  },
  {
    id: "b-2", name: "第三 浜風丸", soundings: 9620, lastVoyageDaysAgo: 3,
    track: [[0.4, 0.82], [0.41, 0.66], [0.38, 0.52], [0.3, 0.42], [0.2, 0.3], [0.12, 0.2]],
  },
  {
    id: "b-3", name: "大漁丸", soundings: 4310, lastVoyageDaysAgo: 46,
    track: [[0.46, 0.8], [0.45, 0.62], [0.55, 0.5], [0.66, 0.42], [0.76, 0.33], [0.88, 0.22]],
  },
];

/** 測量船の調査は年1回。漁船が通らない区画は、この日数前のデータのまま */
export const SURVEY_DAYS_AGO = 240;

function passes(track: [number, number][], z: Zone) {
  // 線分を細かく分けて、区画に入る点があるかを見る
  for (let i = 0; i < track.length - 1; i++) {
    const [ax, az] = track[i], [bx, bz] = track[i + 1];
    for (let t = 0; t <= 1; t += 0.05) {
      const x = ax + (bx - ax) * t, zz = az + (bz - az) * t;
      if (x >= z.x0 && x <= z.x1 && zz >= z.z0 && zz <= z.z1) return true;
    }
  }
  return false;
}

/** その船が通った区画 */
export function zonesOfBoat(b: Boat, zones: Zone[] = ZONES) {
  return zones.filter((z) => passes(b.track, z));
}

/** 区画のデータの新しさ（何日前か）と、測った船 */
export function freshness(z: Zone, boats: Boat[] = BOATS) {
  const by = boats.filter((b) => passes(b.track, z));
  const days = by.length ? Math.min(...by.map((b) => b.lastVoyageDaysAgo)) : SURVEY_DAYS_AGO;
  return { days, boats: by, source: by.length ? ("boat" as const) : ("survey" as const) };
}

/** 30日より古いデータは、判定の前に測り直してもらう */
export const STALE_DAYS = 30;
