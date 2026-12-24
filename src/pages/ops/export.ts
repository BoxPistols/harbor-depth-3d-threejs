// 区画の集計と断面を、表計算や地図のソフトで開けるファイルにする
import { DATUM, type ProfilePoint } from "../../site/field";
import { toLonLat } from "../../site/geo";
import type { SiteMeta } from "../../site/types";
import { KIND_LABEL, STATUS_LABEL } from "../../site/zones";
import type { ZoneRow } from "./model";

type Cell = string | number | null;
/** 表計算ソフトが文字の種類を取り違えないよう、先頭に印（BOM）を付ける。カンマや改行の入った値は引用符で囲む */
export const toCsv = (rows: Cell[][]) => "\uFEFF" + rows.map((r) => r.map((v) => {
  const s = v === null ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}).join(",")).join("\r\n") + "\r\n";

const round = (v: number, digits: number) => (Number.isFinite(v) ? Number(v.toFixed(digits)) : null);

export function zonesCsv(rows: readonly ZoneRow[], years: number): string {
  return toCsv([
    ["区画", "種類", "時点", "判定", "必要水深（仮・m）", `浅い所（${DATUM.name}・m）`, `平均（${DATUM.name}・m）`, "下回る面積（%）", "土量（m3）", "堆積の速さ（仮・m/年）", "水面の面積（m2）", "測れていない割合（%）", "データの日数"],
    ...rows.map(({ zone: z, stats: s, fresh }) => [
      z.name, KIND_LABEL[z.kind], timeText(years), STATUS_LABEL[s.status], z.need, round(s.shallow, 2), round(s.mean, 2),
      z.need === null ? null : round(s.shortRatio * 100, 1), z.need === null ? null : Math.round(s.volume), z.sedimentPerYear, Math.round(s.area), round(s.unmeasured * 100, 1), fresh.days,
    ]),
  ]);
}

const KIND_TEXT = { measured: "実測", land: "陸", unmeasured: "測っていない" } as const;
const timeText = (years: number) => (years ? `${years}年後の見込み` : "現在");
/** years は何年後の海底か。先の時期の水深は、実測と書かない */
export function sectionCsv(profile: readonly ProfilePoint[], geo: SiteMeta["geo"], years: number): string {
  return toCsv([
    ["始点からの距離（m）", "緯度", "経度", `水深（${DATUM.name}・m）`, "種類", "時点"],
    ...profile.map((p) => { const { lat, lon } = toLonLat(geo, p.x, p.z); return [round(p.distance, 1), round(lat, 7), round(lon, 7), round(p.depth, 2), years && p.kind === "measured" ? "見込み" : KIND_TEXT[p.kind], timeText(years)]; }),
  ]);
}

/** 区画の形と集計。地図のソフト（QGIS など）で重ねられる */
export function zonesGeoJson(rows: readonly ZoneRow[], geo: SiteMeta["geo"], years: number): string {
  return JSON.stringify({
    type: "FeatureCollection",
    features: rows.map(({ zone: z, stats: s }) => ({
      type: "Feature",
      properties: { id: z.id, 区画: z.name, 種類: KIND_LABEL[z.kind], 時点: timeText(years), 判定: STATUS_LABEL[s.status], 必要水深_仮: z.need, 浅い所: round(s.shallow, 2), 平均: round(s.mean, 2), 土量_m3: Math.round(s.volume) },
      geometry: { type: "Polygon", coordinates: [[...z.poly, z.poly[0]].map(([x, y]) => { const { lon, lat } = toLonLat(geo, x, y); return [round(lon, 7), round(lat, 7)]; })] },
    })),
  }, null, 1);
}

export function download(name: string, text: string, type = "text/csv") {
  const url = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  a.click();
  // すぐに捨てると、保存が始まる前に中身が消えるブラウザがある
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
