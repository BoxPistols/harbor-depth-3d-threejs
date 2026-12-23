// 場面の座標（m）と、経緯度・地図のタイル・方位・距離のあいだの変換
import type { Pt, SiteMeta } from "./types";

export interface LonLat { lon: number; lat: number }
type Geo = SiteMeta["geo"];

const RAD = Math.PI / 180;

/** 場面の座標 → 経緯度。一次式なので、港の範囲（±820m）で最大 0.35m、±8km の端で最大 8m ずれる（pyproj の変換と比べた値） */
export function toLonLat(g: Geo, x: number, z: number): LonLat {
  return { lon: g.lon0 + g.lonX * x + g.lonZ * z, lat: g.lat0 + g.latX * x + g.latZ * z };
}

/** 経緯度 → 場面の座標 */
export function toScene(g: Geo, { lon, lat }: LonLat): Pt {
  const det = g.lonX * g.latZ - g.lonZ * g.latX, u = lon - g.lon0, v = lat - g.lat0;
  return [(u * g.latZ - v * g.lonZ) / det, (v * g.lonX - u * g.latX) / det];
}

/** 経緯度 → 地図のタイルの番号（ウェブメルカトル）。整数の部分がタイル、小数の部分がその中の位置（左上が 0） */
export function toTile({ lon, lat }: LonLat, zoom: number): { x: number; y: number } {
  const n = 2 ** zoom;
  return { x: ((lon + 180) / 360) * n, y: (0.5 - Math.asinh(Math.tan(lat * RAD)) / (2 * Math.PI)) * n };
}

/** 地図のタイルの番号 → 経緯度。整数を渡すと、そのタイルの左上（北西）の角 */
export function fromTile(x: number, y: number, zoom: number): LonLat {
  const n = 2 ** zoom;
  return { lon: (x / n) * 360 - 180, lat: Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) / RAD };
}

/** 場面の四角（西・北・東・南の m）を覆うタイル。北西から南東の順 */
export function tilesOver(g: Geo, [x0, z0, x1, z1]: [number, number, number, number], zoom: number): { x: number; y: number }[] {
  // 場面の軸は真北から少し傾いているので、四つの角すべてで範囲を取る
  const at = [[x0, z0], [x1, z0], [x0, z1], [x1, z1]].map(([x, z]) => toTile(toLonLat(g, x, z), zoom));
  const xs = at.map((t) => Math.floor(t.x)), ys = at.map((t) => Math.floor(t.y)), out: { x: number; y: number }[] = [];
  for (let y = Math.min(...ys); y <= Math.max(...ys); y++) for (let x = Math.min(...xs); x <= Math.max(...xs); x++) out.push({ x, y });
  return out;
}

/** 度と分の表記（例 34°39.9′N 137°54.2′E）。海図や無線の言い方に合わせる。0.1′ は南北で約 185m */
export function degMin({ lon, lat }: LonLat, digits = 1): string {
  const one = (v: number, plus: string, minus: string) => {
    // 先に丸めてから度と分に分ける。分けたあとで丸めると 59.96′ が 60.0′ になる
    const unit = 10 ** digits, total = Math.round(Math.abs(v) * 60 * unit);
    const deg = Math.floor(total / (60 * unit)), min = (total - deg * 60 * unit) / unit;
    return `${deg}°${min.toFixed(digits).padStart(digits ? digits + 3 : 2, "0")}′${v < 0 ? minus : plus}`;
  };
  return `${one(lat, "N", "S")} ${one(lon, "E", "W")}`;
}

/** a から b への方位（度。真北が 0、時計回り）。場面の北（−z）は、平面直角座標の北なので、真北との傾きを直す */
export function bearing(g: Geo, a: Pt, b: Pt): number {
  const grid = Math.atan2(b[0] - a[0], a[1] - b[1]), lean = Math.atan2(g.lonZ, g.lonX);
  return (((grid - lean) / RAD) % 360 + 360) % 360;
}

const POINTS = ["北", "北北東", "北東", "東北東", "東", "東南東", "南東", "南南東", "南", "南南西", "南西", "西南西", "西", "西北西", "北西", "北北西"];
/** 方位（度）を16方位の名前にする */
export const compassName = (deg: number) => POINTS[((Math.round(deg / 22.5) % 16) + 16) % 16];

/** 1海里（m） */
export const NAUTICAL_MILE = 1852;
export const distance = (a: Pt, b: Pt) => Math.hypot(b[0] - a[0], b[1] - a[1]);

/** 距離の表記。陸の人は m、船の人は海里で読むので並べる（例 312m（0.17海里）） */
export function distanceText(m: number): string {
  const metric = Math.round(m) < 1000 ? `${Math.round(m)}m` : `${(m / 1000).toFixed(2)}km`;
  return `${metric}（${(m / NAUTICAL_MILE).toFixed(2)}海里）`;
}
