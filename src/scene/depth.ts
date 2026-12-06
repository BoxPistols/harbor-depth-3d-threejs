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

/** 尾根の形のノイズ。岩の稜線のように、谷が丸く山が尖った凹凸になる */
const ridged = (x: number, y: number) => {
  let s = 0, amp = 0.5, f = 1;
  for (let i = 0; i < 3; i++) { s += amp * (1 - Math.abs(2 * smooth(x * f, y * f) - 1)); f *= 2; amp *= 0.5; }
  return s;
};
/** 掘り下げた所の縁の勾配（深さ÷水平の距離）。1:5の法面 */
const DREDGE_SLOPE = 1 / 5;
/** 港口の陰にたまった砂の厚さ（m）。航路が1年以内に必要水深を下回る見込みになる量 */
const MOUTH_DEPOSIT = 1.7;
/** 掘り下げた所の水深。底は一定で、縁から外へ法面の勾配で浅くなる。distは底の縁からの距離（格子の割合） */
const dredged = (floor: number, dist: number) => floor - Math.max(0, dist) * SIZE * METERS_PER_UNIT * DREDGE_SLOPE;

/**
 * 架空の港の水深（m）。陸はNaN。x・zは測深の範囲に対する割合（0〜1が範囲の中）。
 * 範囲の外でも値を返す（海岸と沖が続く）。範囲の中の値は、格子の細かさによらず同じ式で決まる
 */
export function harborDepthAt(x: number, z: number): number {
  const shore = shoreAt(x);
  if (x > 0.34 && x < 0.52 && z > 0.7 && z < 0.88) return 4.5 + (fbm(x * 9, z * 9) - 0.5); // 掘り込んだ船だまり
  if (z > shore) return NaN; // 陸
  // 外海：沖へ深くなる斜面に、ゆるい起伏
  const open = 1 + 26 * Math.min(1, (shore - z) / 0.8) + (fbm(x * 5, z * 5) - 0.5) * 5;
  // 防波堤の内側：波が来ないので砂が落ち着き、浅く平らになる
  const inner = 1.5 + 3.5 * Math.min(1, (shore - z) / 0.3) + (fbm(x * 7, z * 7) - 0.5) * 1.2;
  const sheltered = ramp(0.06, 0.1, x) * (1 - ramp(0.59, 0.63, x)) * ramp(0.5, 0.6, z);
  let d = open + (inner - open) * sheltered;

  // 港口の航路と西岸壁の前は、船が通れるよう掘り下げてある。元が深い所はそのまま
  d = Math.max(d, dredged(6.2 + (fbm(x * 14, z * 14) - 0.5) * 0.3, Math.abs(x - 0.43) - 0.065 + Math.max(0, z - 0.71, 0.4 - z)));
  d = Math.max(d, dredged(4.15 + (fbm(x * 14, z * 14) - 0.5) * 0.3, Math.max(0.1 - x, x - 0.3, 0.58 - z, z - 0.78)));

  // 西の防波堤の先端の陰：回り込んだ流れが弱まり、運ばれてきた砂がたまる
  d -= MOUTH_DEPOSIT * Math.exp(-((x - 0.355) ** 2 + (z - 0.56) ** 2) / 0.0025);

  // 東の浅瀬は岩礁。急な斜面で立ち上がり、頂上は尖った凹凸になる
  const r2 = ((x - 0.76) ** 2 + (z - 0.33) ** 2) / 0.006;
  d -= 7.0 * Math.exp(-(r2 ** 1.4)) + 1.0 * ridged(x * 40, z * 40) * Math.exp(-r2 * 0.6);

  // 沖の砂地には、潮の流れでそろった砂漣（波長およそ60m）。岩礁の上と港の中には出ない
  const phase = ((x * 0.87 + z * 0.5) / 0.05 + (fbm(x * 4, z * 4) - 0.5) * 3) * Math.PI * 2;
  const sandy = ramp(0.55, 0.3, z) * (1 - Math.exp(-r2 * 0.3)) * ramp(0.35, 0.65, fbm(x * 3 + 7, z * 3));
  d += 0.35 * Math.sin(phase) * sandy;

  return Math.max(0.5, d);
}

/** 1地点の底質。どれも0〜1の度合い（潜る画面で、海底の描き分けに使う） */
export interface Bottom {
  /** 岩（東の岩礁） */
  rock: number;
  /** 泥（防波堤の内側と船だまり） */
  silt: number;
  /** 砂漣のある砂地（沖） */
  ripple: number;
}

/** 底質。水深の式（harborDepthAt）と同じ区分けから求める */
export function harborBottomAt(x: number, z: number): Bottom {
  const r2 = ((x - 0.76) ** 2 + (z - 0.33) ** 2) / 0.006;
  const basin = x > 0.34 && x < 0.52 && z > 0.7 && z < 0.88;
  return {
    rock: Math.exp(-r2 * 0.55),
    silt: basin ? 1 : ramp(0.06, 0.1, x) * (1 - ramp(0.59, 0.63, x)) * ramp(0.5, 0.6, z),
    ripple: ramp(0.55, 0.3, z) * (1 - Math.exp(-r2 * 0.3)) * ramp(0.35, 0.65, fbm(x * 3 + 7, z * 3)),
  };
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
