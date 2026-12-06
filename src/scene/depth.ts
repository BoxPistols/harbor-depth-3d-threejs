// 第1章 格子データ：水深をn×nの格子で持ち、点の値と断面を取り出す。
// Three.jsに依存しない純粋な計算なので、テストで確かめられる

/** 地形の一辺の長さ（Three.jsの単位）。1単位＝METERS_PER_UNIT m として読む */
export const SIZE = 10;
export const METERS_PER_UNIT = 120;
/** 色と高さの基準にする最大の水深（m） */
export const MAX_DEPTH = 26;

const hash = (x: number, y: number) => {
  const h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return h - Math.floor(h);
};
const smooth = (x: number, y: number) => {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
};
/** 細かさの違う凹凸を4回重ねる（fbm）。自然な起伏に見える */
export function fbm(x: number, y: number): number {
  let s = 0, amp = 0.5, f = 1;
  for (let i = 0; i < 4; i++) { s += amp * smooth(x * f, y * f); f *= 2; amp *= 0.5; }
  return s;
}
/** aで0、bで1になる、なめらかな変化（aがbより大きくてもよい） */
export const ramp = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * 海岸線の位置（zの割合）。これより大きいzが陸。xは測深の範囲に対する割合（0〜1が範囲の中）。
 * 範囲の外では、東西の岸が沖へ回り込んで湾の形になる（周りの地形を描くときに使う）
 */
export function shoreAt(x: number): number {
  const base = 0.8 + 0.05 * Math.sin(x * 6.5);
  if (x >= 0 && x <= 1) return base;
  const west = 1.25 * ramp(-0.25, -1.05, x), east = 0.95 * ramp(1.35, 2.0, x);
  // 範囲の外では海岸線に不ぞろいを足す。範囲の端では0にして、中の海岸線とつなげる
  const out = ramp(0, 0.4, Math.max(-x, x - 1));
  return base - west - east + 0.12 * (fbm(x * 2.3 + 11.3, 4.7) - 0.47) * out;
}

/**
 * 架空の港の水深（m）。陸はNaN。x・zは測深の範囲に対する割合（0〜1が範囲の中）。
 * 範囲の外でも値を返す（海岸と沖が続く）。範囲の中の値は、格子の細かさによらず同じ式で決まる
 */
export function harborDepthAt(x: number, z: number): number {
  const shore = shoreAt(x);
  if (x > 0.34 && x < 0.52 && z > 0.7 && z < 0.88) return 4.5 + (fbm(x * 9, z * 9) - 0.5); // 掘り込んだ船だまり
  if (z > shore) return NaN; // 陸
  let d = 1 + 26 * Math.min(1, (shore - z) / 0.8) + (fbm(x * 5, z * 5) - 0.5) * 5;
  d -= 8 * Math.exp(-((x - 0.76) ** 2 + (z - 0.33) ** 2) / 0.006); // 浅瀬
  return Math.max(0.5, d);
}

/** 架空の港の水深（m）。陸はNaN。n×nの格子を行（z方向）ごとに並べる */
export function makeHarborDepth(n: number): Float32Array {
  if (!Number.isInteger(n) || n < 2) throw new RangeError(`格子は2以上の整数が必要です（n=${n}）`);
  const out = new Float32Array(n * n);
  for (let iz = 0; iz < n; iz++) {
    for (let ix = 0; ix < n; ix++) out[iz * n + ix] = harborDepthAt(ix / (n - 1), iz / (n - 1));
  }
  return out;
}

/** 格子の座標（小数可）の水深を、周りの4点から求める（双線形補間）。陸を含むとNaN */
export function depthAt(depth: Float32Array, n: number, gx: number, gz: number): number {
  const x = Math.min(n - 1, Math.max(0, gx)), z = Math.min(n - 1, Math.max(0, gz));
  const x0 = Math.min(n - 2, Math.floor(x)), z0 = Math.min(n - 2, Math.floor(z));
  const tx = x - x0, tz = z - z0;
  const a = depth[z0 * n + x0], b = depth[z0 * n + x0 + 1];
  const c = depth[(z0 + 1) * n + x0], d = depth[(z0 + 1) * n + x0 + 1];
  return (a * (1 - tx) + b * tx) * (1 - tz) + (c * (1 - tx) + d * tx) * tz;
}

/** 3Dの座標（x, z）を格子の座標に変える */
export function worldToGrid(x: number, z: number, n: number) {
  return { gx: (x / SIZE + 0.5) * (n - 1), gz: (z / SIZE + 0.5) * (n - 1) };
}

/** 格子の座標を3Dの座標（x, z）に変える */
export function gridToWorld(gx: number, gz: number, n: number) {
  return { x: (gx / (n - 1) - 0.5) * SIZE, z: (gz / (n - 1) - 0.5) * SIZE };
}

export interface ProfilePoint {
  /** 始点からの距離（m） */
  distance: number;
  /** 水深（m）。陸はNaN */
  depth: number;
  x: number;
  z: number;
}

/** 3Dの2点を結ぶ線の上で、水深をsamples個取り出す（断面図の元データ） */
export function sampleProfile(
  depth: Float32Array, n: number,
  a: { x: number; z: number }, b: { x: number; z: number },
  samples = 120,
): ProfilePoint[] {
  const out: ProfilePoint[] = [];
  const length = Math.hypot(b.x - a.x, b.z - a.z) * METERS_PER_UNIT;
  for (let i = 0; i < samples; i++) {
    const t = samples === 1 ? 0 : i / (samples - 1);
    const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
    const { gx, gz } = worldToGrid(x, z, n);
    out.push({ distance: length * t, depth: depthAt(depth, n, gx, gz), x, z });
  }
  return out;
}

/** 水深から3Dの高さ（y）を求める。exagは強調の倍率。陸は少し上に置く */
export function heightOf(d: number, exag: number): number {
  return Number.isNaN(d) ? 0.3 : (-d * exag) / 100;
}
