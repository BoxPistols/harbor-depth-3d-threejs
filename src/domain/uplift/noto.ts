// 2024年1月1日 能登半島地震の地殻変動を、3枚の矩形断層で近似したモデル（暫定）。
// 国土地理院が公開した ALOS-2 の干渉SAR（2.5次元解析の準上下・準東西）に、
// Okada (1985) の式を最小二乗で合わせて求めた。研究・検証用で、防災の判断には使わない
import { okada85, type Fault } from "./okada";

/** km の座標の原点（経度・緯度） */
export const ORIGIN = { lon: 137.0, lat: 37.3 };
const KX = 111.32 * Math.cos((ORIGIN.lat * Math.PI) / 180);
const KY = 110.95;

export const toKm = (lon: number, lat: number) => ({ e: (lon - ORIGIN.lon) * KX, n: (lat - ORIGIN.lat) * KY });
export const toLonLat = (e: number, n: number) => ({ lon: ORIGIN.lon + e / KX, lat: ORIGIN.lat + n / KY });

/** 西から順に：門前沖・半島北岸沖・珠洲沖 */
export const NOTO_FAULTS: readonly (Fault & { name: string })[] = [
  { name: "西（門前沖）", e: -24.375, n: -1.659, depth: 5.25, strike: 12.5, dip: 30.5, length: 13.05, width: 12.45, rake: 70.7, slip: 8.0 },
  { name: "中央（輪島沖）", e: -0.983, n: 35.87, depth: 8.13, strike: 28.0, dip: 39.9, length: 90.0, width: 14.81, rake: 150.0, slip: 6.53 },
  { name: "東（珠洲沖）", e: 24.234, n: 28.599, depth: 17.29, strike: 51.8, dip: 32.6, length: 54.78, width: 13.54, rake: 98.9, slip: 8.0 },
];

/** 観測（干渉SAR）との差の二乗平均（m）。制約の項も含む */
export const FIT_RMS = 0.12;

export const SOURCES = [
  { what: "陸の標高（地震前）", by: "国土地理院 基盤地図情報 数値標高モデル 5mメッシュ（標高タイル）", url: "https://maps.gsi.go.jp/development/ichiran.html" },
  { what: "断層モデルを合わせた観測", by: "国土地理院 だいち2号の干渉SARによる2.5次元解析（準上下・準東西）", url: "https://www.gsi.go.jp/uchusokuchi/20240101noto_insar.html" },
  { what: "変位の計算式", by: "Okada (1985) 半無限弾性体の矩形断層", url: "" },
  { what: "海底の水深", by: "推定（岸からの距離から作った仮の値）", url: "" },
] as const;

export const CAVEATS = [
  "研究・検証用の暫定値です。防災や航行の判断には使わないでください",
  "陸の標高は地震前の測量として扱っています（測量の時期は要確認）",
  "海底は推定です。測量船やドローンの測深に置き換える前提です",
  "観測は陸だけで、±2mを超える所は飽和しています。海の上の隆起はモデルからの外挿です",
] as const;

export interface Terrain {
  name: string;
  bbox: { west: number; east: number; south: number; north: number };
  /** 一辺の点の数。行は北から南、列は西から東 */
  n: number;
  widthM: number;
  heightM: number;
  /** 標高（m）。海は負 */
  elevation: Float32Array;
  /** 測深で置き換えた点（1）か推定のまま（0）か */
  measured: Uint8Array;
}

/** public/data/noto/kaiso.json の形 */
export interface TerrainJson {
  name: string;
  bbox: Terrain["bbox"];
  n: number;
  widthM: number;
  heightM: number;
  scale: number;
  /** Int16（リトルエンディアン）の base64 */
  elevation: string;
}

export function decodeTerrain(j: TerrainJson): Terrain {
  const bin = atob(j.elevation);
  // 格子の点の数と中身の長さが合わないデータは使わない（0で埋めると、誤った地形を正しく見せてしまう）
  if (bin.length !== j.n * j.n * 2) throw new Error(`地形のデータの長さが合いません（${bin.length}バイト、期待は${j.n * j.n * 2}バイト）`);
  const view = new DataView(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) view.setUint8(i, bin.charCodeAt(i));
  const elevation = new Float32Array(j.n * j.n);
  for (let i = 0; i < elevation.length; i++) elevation[i] = view.getInt16(i * 2, true) * j.scale;
  return { name: j.name, bbox: j.bbox, n: j.n, widthM: j.widthM, heightM: j.heightM, elevation, measured: new Uint8Array(j.n * j.n) };
}

/** 格子の点（列 i、行 j）の経度・緯度 */
export function cellLonLat(t: Terrain, i: number, j: number) {
  const { west, east, south, north } = t.bbox;
  return { lon: west + ((east - west) * i) / (t.n - 1), lat: north - ((north - south) * j) / (t.n - 1) };
}

/** 格子の点ごとの上下の変位（m）。scale はすべり量の倍率 */
export function upliftGrid(t: Terrain, faults: readonly Fault[] = NOTO_FAULTS, scale = 1): Float32Array {
  // 変位は数kmの範囲でなめらかなので、粗い格子で計算して補間する
  const m = 33;
  const coarse = new Float32Array(m * m);
  for (let j = 0; j < m; j++) {
    for (let i = 0; i < m; i++) {
      const { lon, lat } = cellLonLat(t, (i / (m - 1)) * (t.n - 1), (j / (m - 1)) * (t.n - 1));
      const { e, n } = toKm(lon, lat);
      let z = 0;
      for (const f of faults) z += upliftAt(e - f.e, n - f.n, f);
      coarse[j * m + i] = z * scale;
    }
  }
  const out = new Float32Array(t.n * t.n);
  for (let j = 0; j < t.n; j++) {
    const fy = (j / (t.n - 1)) * (m - 1), y0 = Math.min(m - 2, Math.floor(fy)), ty = fy - y0;
    for (let i = 0; i < t.n; i++) {
      const fx = (i / (t.n - 1)) * (m - 1), x0 = Math.min(m - 2, Math.floor(fx)), tx = fx - x0;
      const a = coarse[y0 * m + x0], b = coarse[y0 * m + x0 + 1], c = coarse[(y0 + 1) * m + x0], d = coarse[(y0 + 1) * m + x0 + 1];
      out[j * t.n + i] = (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
    }
  }
  return out;
}

const upliftAt = (e: number, n: number, f: Fault) => okada85(e, n, f).z;

/** 地震前の陸・海の面積（m²）と、海から陸に変わった面積 */
export function emergedArea(t: Terrain, uplift: Float32Array, t01 = 1) {
  const cell = (t.widthM / (t.n - 1)) * (t.heightM / (t.n - 1));
  let emerged = 0;
  for (let k = 0; k < t.elevation.length; k++) {
    if (t.elevation[k] <= 0 && t.elevation[k] + uplift[k] * t01 > 0) emerged++;
  }
  return emerged * cell;
}

/**
 * 測深の点（経度・緯度・標高。水深なら負）で海底を置き換える。
 * 点の近く（半径 radiusM）の格子を、距離の重みで平均した値にする。陸の格子は変えない
 */
export function applySoundings(t: Terrain, points: { lon: number; lat: number; z: number }[], radiusM = 60): number {
  const { west, east, south, north } = t.bbox;
  const cw = t.widthM / (t.n - 1), chh = t.heightM / (t.n - 1);
  const sum = new Float32Array(t.n * t.n), wsum = new Float32Array(t.n * t.n);
  const ri = Math.ceil(radiusM / cw), rj = Math.ceil(radiusM / chh);
  let used = 0;
  for (const p of points) {
    const fi = ((p.lon - west) / (east - west)) * (t.n - 1), fj = ((north - p.lat) / (north - south)) * (t.n - 1);
    if (fi < 0 || fj < 0 || fi > t.n - 1 || fj > t.n - 1) continue;
    used++;
    for (let j = Math.max(0, Math.floor(fj) - rj); j <= Math.min(t.n - 1, Math.ceil(fj) + rj); j++) {
      for (let i = Math.max(0, Math.floor(fi) - ri); i <= Math.min(t.n - 1, Math.ceil(fi) + ri); i++) {
        const dm = Math.hypot((i - fi) * cw, (j - fj) * chh);
        if (dm > radiusM) continue;
        const w = 1 / (dm + 1);
        sum[j * t.n + i] += p.z * w; wsum[j * t.n + i] += w;
      }
    }
  }
  for (let k = 0; k < sum.length; k++) {
    if (wsum[k] > 0 && t.elevation[k] <= 0) { t.elevation[k] = Math.min(-0.1, sum[k] / wsum[k]); t.measured[k] = 1; }
  }
  return used;
}

/** 「経度,緯度,値」のCSV。値が正なら水深（m）として負にする。見出しの行や読めない行は飛ばす */
export function parseSoundingsCsv(text: string): { lon: number; lat: number; z: number }[] {
  const out: { lon: number; lat: number; z: number }[] = [];
  for (const line of text.split(/\r?\n/)) {
    const [a, b, c] = line.split(/[,\t]/).map((s) => Number(s.trim()));
    if (![a, b, c].every(Number.isFinite)) continue;
    out.push({ lon: a, lat: b, z: c > 0 ? -c : c });
  }
  return out;
}
