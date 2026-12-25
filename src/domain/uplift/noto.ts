// 2024年1月1日 能登半島地震の地殻変動を、3枚の矩形断層で近似したモデル（暫定）。
// 国土地理院が公開した ALOS-2 の干渉SAR（2.5次元解析の準上下・準東西）に、
// Okada (1985) の式を最小二乗で合わせて求めた。研究・検証用で、防災の判断には使わない
import { okada85, type Fault } from "./okada";

/** km の座標の原点（経度・緯度） */
export const ORIGIN = { lon: 137.0, lat: 37.3 };
const KX = 111.32 * Math.cos((ORIGIN.lat * Math.PI) / 180);
const KY = 110.95;

export const toKm = (lon: number, lat: number) => ({ e: (lon - ORIGIN.lon) * KX, n: (lat - ORIGIN.lat) * KY });

/** 西から順に：門前沖・半島北岸沖・珠洲沖 */
export const NOTO_FAULTS: readonly (Fault & { name: string })[] = [
  { name: "西（門前沖）", e: -24.375, n: -1.659, depth: 5.25, strike: 12.5, dip: 30.5, length: 13.05, width: 12.45, rake: 70.7, slip: 8.0 },
  { name: "中央（輪島沖）", e: -0.983, n: 35.87, depth: 8.13, strike: 28.0, dip: 39.9, length: 90.0, width: 14.81, rake: 150.0, slip: 6.53 },
  { name: "東（珠洲沖）", e: 24.234, n: 28.599, depth: 17.29, strike: 51.8, dip: 32.6, length: 54.78, width: 13.54, rake: 98.9, slip: 8.0 },
];

/** 観測（干渉SAR）との差の二乗平均（m）。制約の項も含む */
export const FIT_RMS = 0.12;
/** 測量で分かる隆起（地震後の標高 − 地震前の標高）から、断層モデルの隆起を引いた差の中央値（m）。範囲の平らな陸 163ha で比べた（tools/noto/terrain.py） */
export const SURVEY_GAP = -0.19;

/** 写真を撮った時期。画面に出す */
export const PHOTO_DATES = { before: "2020年8〜10月", after: "2024年1月11日" } as const;
/** すべり量を観測に合わせた値から変えたときの断り。どの見せ方でも、3Dの上に出す */
export const slipText = (slip: number) => `すべり量${Math.round(slip * 100)}%の計算（実際に起きた姿ではない）`;
/** いま見えている姿の説明。t は地震前（0）から地震後（1）まで、slip はすべり量の倍率（1 が観測に合わせた値） */
export const photoText = (t: number, slip = 1) => t === 0 ? `写真は地震前（${PHOTO_DATES.before}）` : slip !== 1 ? slipText(slip)
  : t === 1 ? `写真は地震後（${PHOTO_DATES.after}）` : "途中は計算でつないだ姿";
/** いまの姿の呼び名。海岸線・高さ・断面の説明に使う */
export const nowText = (t: number, slip = 1) => t === 0 ? "地震前" : slip !== 1 ? "この計算" : t === 1 ? "地震後" : "この時点";

const TILES = "https://maps.gsi.go.jp/development/ichiran.html";
export const SOURCES = [
  { what: "陸の標高（地震前）", by: "国土地理院 標高タイル（基盤地図情報 数値標高モデル 5mメッシュ、テキスト形式）", url: TILES },
  { what: "海から出た所の標高（地震後）", by: "国土地理院 標高タイル（1mメッシュ、地震後の航空レーザ測量。測量した時期は、配布元の記載では確かめられていない）", url: TILES },
  { what: "まわりの地形（遠くの山並みと岸）", by: "国土地理院 標高タイル（基盤地図情報 数値標高モデル 10mメッシュ）。近い所は5mと1mのメッシュ", url: TILES },
  { what: `地震前の写真（${PHOTO_DATES.before}撮影）`, by: "国土地理院 年度別空中写真 2020年度。明るさ・色合い・輪郭の調整と、海の部分の塗り替えをした", url: TILES },
  { what: `地震後の写真（${PHOTO_DATES.after}撮影）`, by: "国土地理院 令和6年能登半島地震 輪島西地区 正射画像。明るさ・色合い・輪郭の調整と、海の部分の塗り替えをした", url: TILES },
  { what: "断層モデルを合わせた観測", by: "国土地理院 だいち2号の干渉SARによる2.5次元解析（準上下・準東西）", url: "https://www.gsi.go.jp/uchusokuchi/20240101noto_insar.html" },
  { what: "変位の計算式", by: "Okada (1985) 半無限弾性体の矩形断層", url: "" },
  { what: "今も海の下の水深", by: "推定（地震後の海岸線からの距離から作った仮の値）", url: "" },
] as const;

export const CAVEATS = [
  "研究・検証用の暫定値です。防災や航行の判断には使わないでください",
  "写真があるのは地震前と地震後だけです。途中は、2枚の写真と高さを計算でつないだ姿です",
  "写真の季節が違います。山の色の変化は、夏から冬への季節の差です",
  "地震前の海の底には、地震後の写真に写った岩と砂の色を貼っています。地震前の海の底を写したものではありません。港に浮かぶ船は、2枚とも消しています",
  "陸の標高は地震前の測量です（測量した年は、配布元の記載では確かめられていません）",
  "地震で海から出た所の地震前の深さは、地震後の標高から断層モデルの隆起を引いて求めました",
  "今も海の下の所は推定です。測量船やドローンの測深に置き換える前提です",
  `隆起は断層モデルの値です。前後の測量から分かる隆起と比べると、測量のほうが約${Math.abs(SURVEY_GAP).toFixed(1)}m小さい値でした（平らな陸の中央値）`,
  "建物は立体にしていません。写真の屋根が、地面に貼られています",
  "消波ブロックは、ある範囲だけを写真から読みました。1つずつの位置・向き・形と山の高さは、見た目のための推定です",
  "空と波、木立や岩や斜面の細かい濃淡、海の中の岩の暗い色、防波堤の側面の色は、見た目のためのもので、当日の様子ではありません",
  "観測は陸だけで、±2mを超える所は飽和しています。海の上の隆起はモデルからの外挿です",
] as const;

/** 地震前の高さの出どころ */
export const Kind = {
  /** 地震前の測量 */
  before: 0,
  /** 地震後の測量から、断層モデルの隆起を引いた値 */
  after: 1,
  /** 推定 */
  guess: 2,
  /** 読み込んだ測深 */
  sounding: 3,
} as const;

/** 地震前の地形。場面の座標は、範囲の中心が原点で、x が東、z が南（m） */
export interface Terrain {
  bbox: { west: number; east: number; south: number; north: number };
  /** 点の数。行は北から南、列は西から東 */
  cols: number;
  rows: number;
  widthM: number;
  heightM: number;
  /** 標高（m）。海は負 */
  elevation: Float32Array;
  /** 高さの出どころ（Kind） */
  kind: Uint8Array;
}

const BBOX = { west: 136.7, east: 136.745, south: 37.2705, north: 37.3055 };
/** public/data/noto の芯の格子（bed.bin・kind.bin・canopy.bin）。tools/noto/tiles.py と同じ値 */
export const GRID = {
  bbox: BBOX, cols: 1595, rows: 1554,
  widthM: (BBOX.east - BBOX.west) * KX * 1000, heightM: (BBOX.north - BBOX.south) * KY * 1000,
} as const;

/** まわりの地形（around.bin）。画像の位置 u（0〜1）が、中心から core × sinh((2u − 1) × span) m の所にあたり、中心ほど細かい */
export const AROUND = { core: 1400, reach: 45000, points: 640, span: Math.asinh(45000 / 1400) } as const;
export const aroundToScene = (u: number) => AROUND.core * Math.sinh((2 * u - 1) * AROUND.span);
export const sceneToAround = (v: number) => 0.5 + Math.asinh(v / AROUND.core) / AROUND.span / 2;

/** 格子のデータを戻す。縦と横の差分を足し戻し、scale を掛けて m にする（書く側は tools/noto/tiles.py の write_grid） */
export function decodeGrid(buf: ArrayBuffer, cols: number, rows: number, scale: number): Float32Array {
  const n = cols * rows, bytes = new Uint8Array(buf);
  // 格子の点の数と中身の長さが合わないデータは使わない（0で埋めると、誤った地形を正しく見せてしまう）
  if (bytes.length !== n * 2) throw new Error(`地形のデータの長さが合いません（${bytes.length}バイト、期待は${n * 2}バイト）`);
  const out = new Float32Array(n), above = new Int32Array(cols);
  for (let j = 0, k = 0; j < rows; j++) {
    let v = 0;
    for (let i = 0; i < cols; i++, k++) {
      above[i] += ((bytes[k] | (bytes[n + k] << 8)) << 16) >> 16;
      v += above[i];
      out[k] = v * scale;
    }
  }
  return out;
}

/** 場面の座標（m）→ 経度・緯度 */
export const lonLatAt = ({ bbox: { west, east, south, north }, widthM, heightM }: Pick<Terrain, "bbox" | "widthM" | "heightM">, x: number, z: number) => ({
  lon: (west + east) / 2 + (x / widthM) * (east - west), lat: (north + south) / 2 - (z / heightM) * (north - south),
});
/** 経度・緯度 → 場面の座標（m） */
export const sceneAt = ({ bbox: { west, east, south, north }, widthM, heightM }: Pick<Terrain, "bbox" | "widthM" | "heightM">, lon: number, lat: number) => ({
  x: ((lon - (west + east) / 2) / (east - west)) * widthM, z: (((north + south) / 2 - lat) / (north - south)) * heightM,
});

/** 経度・緯度の所の、断層モデルの上下の変位（m） */
export function modelUplift(lon: number, lat: number, faults: readonly Fault[] = NOTO_FAULTS) {
  const { e, n } = toKm(lon, lat);
  let z = 0;
  for (const f of faults) z += okada85(e - f.e, n - f.n, f).z;
  return z;
}

/** 格子の点ごとの上下の変位（m）。すべり量に比例するので、倍率は使う側で掛ける */
export function upliftGrid(t: Pick<Terrain, "bbox" | "cols" | "rows" | "widthM" | "heightM">, faults: readonly Fault[] = NOTO_FAULTS): Float32Array {
  // 変位は数kmの範囲でなめらかなので、粗い格子で計算して補間する
  const m = 33, coarse = new Float32Array(m * m), out = new Float32Array(t.cols * t.rows);
  for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) {
    const { lon, lat } = lonLatAt(t, (i / (m - 1) - 0.5) * t.widthM, (j / (m - 1) - 0.5) * t.heightM);
    coarse[j * m + i] = modelUplift(lon, lat, faults);
  }
  for (let j = 0; j < t.rows; j++) {
    const fy = (j / (t.rows - 1)) * (m - 1), y0 = Math.min(m - 2, Math.floor(fy)), ty = fy - y0;
    for (let i = 0; i < t.cols; i++) {
      const fx = (i / (t.cols - 1)) * (m - 1), x0 = Math.min(m - 2, Math.floor(fx)), tx = fx - x0, at = y0 * m + x0;
      out[j * t.cols + i] = (coarse[at] * (1 - tx) + coarse[at + 1] * tx) * (1 - ty) + (coarse[at + m] * (1 - tx) + coarse[at + m + 1] * tx) * ty;
    }
  }
  return out;
}

/** 海から陸に変わった面積（m²）。rise は、隆起が進んだ割合（変化の進み × すべり量の倍率） */
export function emergedArea(t: Terrain, uplift: Float32Array, rise = 1) {
  const { elevation } = t;
  let emerged = 0;
  for (let k = 0; k < elevation.length; k++) if (elevation[k] <= 0 && elevation[k] + uplift[k] * rise > 0) emerged++;
  return emerged * (t.widthM / (t.cols - 1)) * (t.heightM / (t.rows - 1));
}

/** 場面の座標 → 格子の列と行（小数）。範囲の外なら null */
function cellAt(t: Terrain, x: number, z: number) {
  const i = (x / t.widthM + 0.5) * (t.cols - 1), j = (z / t.heightM + 0.5) * (t.rows - 1);
  const e = 1e-6;                                                          // ちょうど縁の点が、計算の丸めで外れないようにする
  return i >= -e && j >= -e && i <= t.cols - 1 + e && j <= t.rows - 1 + e ? { i: Math.min(Math.max(i, 0), t.cols - 1), j: Math.min(Math.max(j, 0), t.rows - 1) } : null;
}
/** 格子の値を、まわりの4点から補間して読む */
function readAt(t: Terrain, values: Float32Array, i: number, j: number) {
  const x = Math.min(Math.floor(i), t.cols - 2), y = Math.min(Math.floor(j), t.rows - 2), a = i - x, b = j - y, k = y * t.cols + x;
  return (values[k] * (1 - a) + values[k + 1] * a) * (1 - b) + (values[k + t.cols] * (1 - a) + values[k + t.cols + 1] * a) * b;
}

/** 地図の上の1点 */
export interface Spot {
  x: number;
  z: number;
  lon: number;
  lat: number;
  /** 地震前の標高（m）。海は負 */
  before: number;
  /** 断層モデルの上下の変位（m） */
  uplift: number;
  /** 地震前の高さの出どころ（Kind） */
  kind: number;
}

/** 場面の座標の所の値。範囲の外なら null */
export function spotAt(t: Terrain, uplift: Float32Array, x: number, z: number): Spot | null {
  const at = cellAt(t, x, z);
  if (!at) return null;
  return { x, z, ...lonLatAt(t, x, z), before: readAt(t, t.elevation, at.i, at.j), uplift: readAt(t, uplift, at.i, at.j), kind: t.kind[Math.round(at.j) * t.cols + Math.round(at.i)] };
}

export interface SectionPoint { distance: number; before: number; after: number; kind: number }

/** 2点の間の断面。点の間隔はおよそ 5m で、多くても 400 に分ける */
export function sectionOf(t: Terrain, uplift: Float32Array, a: Spot, b: Spot, rise: number): SectionPoint[] {
  const length = Math.hypot(b.x - a.x, b.z - a.z), steps = Math.min(400, Math.max(2, Math.ceil(length / 5)));
  return Array.from({ length: steps + 1 }, (_, s) => {
    const k = s / steps, at = spotAt(t, uplift, a.x + (b.x - a.x) * k, a.z + (b.z - a.z) * k)!;
    return { distance: length * k, before: at.before, after: at.before + at.uplift * rise, kind: at.kind };
  });
}

export interface Sounding { lon: number; lat: number; z: number }

/**
 * 測深の点（経度・緯度・標高。水深なら負）で海底を置き換えた地形を返す。もとの地形は変えない。
 * 点の近く（半径 radiusM）の格子を、距離の重みで平均した値にする。陸の格子は変えない。used は、海底を置き換えた点
 */
export function applySoundings(t: Terrain, points: readonly Sounding[], radiusM = 60): { terrain: Terrain; used: Sounding[] } {
  const cw = t.widthM / (t.cols - 1), ch = t.heightM / (t.rows - 1), ri = Math.ceil(radiusM / cw), rj = Math.ceil(radiusM / ch);
  const sum = new Map<number, { z: number; w: number }>(), used: Sounding[] = [];
  for (const p of points) {
    const { x, z } = sceneAt(t, p.lon, p.lat), at = cellAt(t, x, z);
    if (!at) continue;
    let hit = false;
    for (let j = Math.max(0, Math.floor(at.j) - rj); j <= Math.min(t.rows - 1, Math.ceil(at.j) + rj); j++) {
      for (let i = Math.max(0, Math.floor(at.i) - ri); i <= Math.min(t.cols - 1, Math.ceil(at.i) + ri); i++) {
        const dm = Math.hypot((i - at.i) * cw, (j - at.j) * ch), k = j * t.cols + i;
        if (dm > radiusM || t.elevation[k] > 0) continue;
        const w = 1 / (dm + 1), s = sum.get(k) ?? { z: 0, w: 0 };
        s.z += p.z * w; s.w += w;
        sum.set(k, s);
        hit = true;
      }
    }
    if (hit) used.push(p); // 周りがすべて陸の点は、海底を変えないので数えない
  }
  const elevation = t.elevation.slice(), kind = t.kind.slice();
  for (const [k, { z, w }] of sum) { elevation[k] = Math.min(-0.1, z / w); kind[k] = Kind.sounding; }
  return { terrain: { ...t, elevation, kind }, used };
}

/** 「経度,緯度,値」のCSV。値が正なら水深（m）として負にする。見出しの行や読めない行は飛ばす */
export function parseSoundingsCsv(text: string): Sounding[] {
  const out: Sounding[] = [];
  for (const line of text.split(/\r?\n/)) {
    const cells = line.split(/[,\t]/, 3).map((s) => s.trim()), [a, b, c] = cells.map(Number);
    if (cells.length < 3 || cells.includes("") || ![a, b, c].every(Number.isFinite)) continue;
    out.push({ lon: a, lat: b, z: c > 0 ? -c : c });
  }
  return out;
}
