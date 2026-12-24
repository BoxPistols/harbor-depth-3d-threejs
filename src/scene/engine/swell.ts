// うねり：沖から来る長い波が、浅い所で遅くなって向きを変え、岸へ寄っていく様子。
// 波の山が各地点へ届く時刻を、水深から決まる速さで解いておく（光の屈折と同じ、アイコナール方程式）。
// 海のシェーダーは、その時刻と今の時刻の差から、どこに山があるかを知る。砕ける波の白い帯も、同じ山に沿って岸へ動く
import * as THREE from "three";

/** 場面の座標と、画像の位置の対応。港のまわりほど細かく、沖ほど粗くして、1枚で ±8km を覆う */
export const WARP = { size: 384, core: 500, reach: 8192 } as const;
const SPAN = Math.asinh(WARP.reach / WARP.core);
/** 画像の番号（升の中心が整数 + 0.5）→ 場面の座標（m） */
export const warpToScene = (i: number) => WARP.core * Math.sinh((i / WARP.size * 2 - 1) * SPAN);

export const WARP_GLSL = /* glsl */ `
  vec2 warpUv(vec2 p) { vec2 q = abs(p) / ${WARP.core}.0; return 0.5 + 0.5 * sign(p) * min(log(q + sqrt(q * q + 1.0)) / ${SPAN.toFixed(6)}, 1.0); }
`;

export interface Swell {
  /** 進む向き（x＝東、z＝南。長さ1） */
  dir: readonly [number, number];
  /** 山が来る間隔（秒） */
  period: number;
}
/** 向きと間隔の違う2組。重ねると、山の長さが有限になり、強弱がつく */
export const SWELLS: readonly [Swell, Swell] = [
  { dir: [-0.1736, -0.9848], period: 7.1 },
  { dir: [0.2588, -0.9659], period: 5.6 },
];

/** 水深 h（m）での、間隔 period（秒）の波の速さ（m/s）。分散関係の近似式は Guo（2002） */
export function waveSpeed(h: number, period: number) {
  const w = 2 * Math.PI / period, x = w * Math.sqrt(Math.max(h, 0.05) / 9.81), kh = x * x * (1 - Math.exp(-(x ** 2.4908))) ** (-1 / 2.4908);
  return w * Math.max(h, 0.05) / kh;
}

/** 海の場所ごとの様子を返す関数。depth は水深（m）で、0 以下なら陸、測っていない水面なら NaN。open は外海への開き、surf は波の砕けやすさ（0〜1） */
export type WaterAt = (x: number, z: number) => { depth: number; open: number; surf: number };
/** 測っていない海の水深（m）。遠州灘の浜の沖に多い傾きで、岸からの距離に比例して深くする */
const guessDepth = (shore: number) => Math.min(1 + 0.011 * shore, 60);

const CENTRES = Float64Array.from({ length: WARP.size }, (_, i) => warpToScene(i + 0.5));

/**
 * 波の届く時刻（秒）を解く。speed は升ごとの速さで、0 なら通れない。seed は、時刻の決まっている升（NaN なら未定）。
 * 格子を4つの向きへ順になぞり、隣の升から来る波のうち、いちばん早い物を残す（fast sweeping 法）
 */
export function solveArrival(speed: Float32Array, seed: Float32Array, centres: Float64Array, rounds = 6) {
  const n = centres.length, time = new Float32Array(n * n).fill(1e9);
  for (let i = 0; i < seed.length; i++) if (seed[i] === seed[i]) time[i] = seed[i];
  for (let round = 0; round < rounds; round++) {
    let moved = 0;
    for (let way = 0; way < 4; way++) for (let v = 0; v < n; v++) for (let u = 0; u < n; u++) {
      const i = way & 1 ? n - 1 - u : u, j = way & 2 ? n - 1 - v : v, at = j * n + i, c = speed[at];
      if (!(c > 0) || seed[at] === seed[at]) continue;
      // 横と縦のそれぞれで、早く届く側の隣を選ぶ
      let a = 1e9, da = 1, b = 1e9, db = 1;
      if (i > 0) { a = time[at - 1]; da = centres[i] - centres[i - 1]; }
      if (i < n - 1) { const d = centres[i + 1] - centres[i]; if (time[at + 1] + d / c < a + da / c) { a = time[at + 1]; da = d; } }
      if (j > 0) { b = time[at - n]; db = centres[j] - centres[j - 1]; }
      if (j < n - 1) { const d = centres[j + 1] - centres[j]; if (time[at + n] + d / c < b + db / c) { b = time[at + n]; db = d; } }
      // (t-a)²/da² + (t-b)²/db² = 1/c² を解く。解が片方より早くなるなら、もう片方だけから届いたことにする
      const p = 1 / (da * da), q = 1 / (db * db), s = p + q, m = (a * p + b * q) / s, r = m * m - (a * a * p + b * b * q - 1 / (c * c)) / s;
      let t = Math.min(a + da / c, b + db / c);
      if (r >= 0) { const both = m + Math.sqrt(r); if (both >= a && both >= b) t = Math.min(t, both); }
      if (t < time[at]) { moved = Math.max(moved, time[at] - t); time[at] = t; }
    }
    if (moved < 0.01) break;
  }
  return time;
}

/** 3×3 でならす。mask が 0 の升（陸）は混ぜない */
function blur(values: Float32Array, mask: Float32Array, n: number): Float32Array {
  const out = new Float32Array(values);
  for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) {
    const at = j * n + i;
    if (!(mask[at] > 0)) continue;
    let sum = 0, weight = 0;
    for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) {
      const near = at + y * n + x, w = mask[near] > 0 ? (x ? 1 : 2) * (y ? 1 : 2) : 0;
      sum += values[near] * w;
      weight += w;
    }
    out[at] = sum / weight;
  }
  return out;
}

/** 陸の升を、隣の水の升の平均で埋める。画像を補間して読むとき、岸の近くに陸の値がにじまないようにする */
function reachInland(values: Float32Array, mask: Float32Array, n: number, times = 6): Float32Array {
  let known = Float32Array.from(mask, (v) => v > 0 ? 1 : 0);
  for (let round = 0; round < times; round++) {
    const next = known.slice();
    for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) {
      const at = j * n + i;
      if (known[at]) continue;
      let sum = 0, count = 0;
      for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) if (known[at + y * n + x]) { sum += values[at + y * n + x]; count++; }
      if (count) { values[at] = sum / count; next[at] = 1; }
    }
    known = next;
  }
  return values;
}

export interface SwellMap {
  /** 沖の平らな波からの遅れ（周期を1とした数） */
  late: Float32Array;
  /** その場所での波の細かさと向き（1m あたりの位相。x・z） */
  kx: Float32Array;
  kz: Float32Array;
}

/** 1組のうねりを解く */
export function bakeSwell(water: Float32Array, { dir, period }: Swell): SwellMap {
  const n = WARP.size, speed = new Float32Array(n * n), seed = new Float32Array(n * n).fill(NaN), deep = waveSpeed(400, period);
  for (let i = 0; i < speed.length; i++) speed[i] = water[i] > 0 ? waveSpeed(water[i], period) : 0;
  const plain = (i: number, j: number) => (CENTRES[i] * dir[0] + CENTRES[j] * dir[1]) / deep;
  // 波が入ってくる側の端のうち、十分に深い所の時刻を決めておく
  for (let i = 0; i < n; i++) for (const [x, z] of [[i, 0], [i, n - 1], [0, i], [n - 1, i]]) {
    const inward = (z === 0 ? dir[1] : z === n - 1 ? -dir[1] : 0) > 0.05 || (x === 0 ? dir[0] : x === n - 1 ? -dir[0] : 0) > 0.05;
    if (inward && water[z * n + x] > 25) seed[z * n + x] = plain(x, z);
  }
  const time = solveArrival(speed, seed, CENTRES);
  const late = new Float32Array(n * n), kx = new Float32Array(n * n), kz = new Float32Array(n * n);
  // 波の届かない所（閉じた水面と陸）は、沖の平らな波のままにしておく
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const at = j * n + i; late[at] = time[at] < 1e8 ? time[at] - plain(i, j) : 0; }
  const reached = speed.map((v, i) => v > 0 && time[i] < 1e8 ? 1 : 0);
  const even = blur(blur(late, reached, n), reached, n), turn = 2 * Math.PI / period;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const at = j * n + i, w = Math.max(i - 1, 0), e = Math.min(i + 1, n - 1), s = Math.max(j - 1, 0), t = Math.min(j + 1, n - 1);
    const okX = reached[j * n + w] && reached[j * n + e], okZ = reached[s * n + i] && reached[t * n + i];
    const gx = okX ? (even[j * n + e] - even[j * n + w]) / (CENTRES[e] - CENTRES[w]) : 0, gz = okZ ? (even[t * n + i] - even[s * n + i]) / (CENTRES[t] - CENTRES[s]) : 0;
    kx[at] = (dir[0] / deep + gx) * turn;
    kz[at] = (dir[1] / deep + gz) * turn;
    late[at] = even[at] / period;
  }
  // 向きの違う波がぶつかる線で、傾きが急に変わって折り目に見えないように、もう少しならす
  const soften = (map: Float32Array) => reachInland(blur(blur(blur(map, reached, n), reached, n), reached, n), reached, n);
  return { late: reachInland(late, reached, n), kx: soften(kx), kz: soften(kz) };
}

/**
 * 川から運ばれてくる濁り（0〜1）。閉じた水面が範囲の端につながる所を川の入り口とみなし、水の上だけを通った距離で薄める。
 * 港の奥や、防波堤の内側のように、川から回り込む道が長い所は澄んだままになる
 */
export function bakeSilt(water: Float32Array, open: Float32Array, shore: Float32Array) {
  const n = WARP.size, half = 1000, speed = new Float32Array(n * n), seed = new Float32Array(n * n).fill(NaN);
  const inside = (i: number) => Math.abs(CENTRES[i]) < half;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const at = j * n + i;
    if (!(water[at] > 0)) continue;
    speed[at] = THREE.MathUtils.clamp(shore[at] / 60, 0.5, 2);             // 狭い水路ほど早く薄まり、広い川ほど遠くまで運ばれる
    if (open[at] < 0.05 && !(inside(i) && inside(j))) seed[at] = 0;       // 範囲の外の川と水路
  }
  const far = solveArrival(speed, seed, CENTRES, 10);
  return reachInland(far.map((d, i) => water[i] > 0 ? THREE.MathUtils.smoothstep(1500 - d, 0, 1000) : 0), water, n);
}

/**
 * 波が砕けて砂を巻き上げる所からの、水の上だけを通った距離（m）。沖へ流れ出す濁りの広がりを決める。
 * 防波堤のまわりのように、岸に近くても砂の無い所は濁らない
 */
export function bakePlume(water: Float32Array, surf: Float32Array) {
  const speed = water.map((d) => d > 0 ? 1 : 0), seed = surf.map((v, i) => v > 0.35 && water[i] > 0 ? 0 : NaN);
  const far = solveArrival(speed, seed, CENTRES, 8), n = WARP.size;
  for (let i = 0; i < far.length; i++) far[i] = Math.min(far[i], 9000);
  return reachInland(blur(blur(far, speed, n), speed, n), speed, n);
}

/** 広い範囲でならした平均。縦と横に分けて、升の数 r の幅で足し合わせる。陸の升は混ぜない */
function spreadOut(values: Float32Array, mask: Float32Array, n: number, r: number) {
  let sum: Float32Array = values.map((v, i) => mask[i] > 0 ? v : 0), weight: Float32Array = Float32Array.from(mask, (v) => v > 0 ? 1 : 0);
  for (let round = 0; round < 2; round++) for (const [step, next] of [[1, n], [n, 1]]) {
    const total = new Float32Array(n * n), heavy = new Float32Array(n * n);
    for (let line = 0; line < n; line++) {
      let a = 0, b = 0;
      for (let i = -r; i < n; i++) {
        const add = line * next + (i + r) * step, drop = line * next + (i - r - 1) * step, at = line * next + i * step;
        if (i + r < n) { a += sum[add]; b += weight[add]; }
        if (i - r - 1 >= 0) { a -= sum[drop]; b -= weight[drop]; }
        if (i >= 0) { total[at] = a; heavy[at] = b; }
      }
    }
    sum = total;
    weight = heavy;
  }
  return sum.map((v, i) => mask[i] > 0 ? v / Math.max(weight[i], 1e-6) : 0);
}

/** 場所の様子を、画像と同じ並びの表にする。shore は、陸からの距離（m） */
export function sampleWater(at: WaterAt) {
  const n = WARP.size, depth = new Float32Array(n * n), open = new Float32Array(n * n), surf = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const w = at(CENTRES[i], CENTRES[j]), k = j * n + i;
    depth[k] = w.depth;
    open[k] = w.open;
    surf[k] = w.surf;
  }
  // 陸からの距離を測り、水深の分からない升を埋める
  const shore = solveArrival(new Float32Array(n * n).fill(1), depth.map((d) => d <= 0 ? 0 : NaN), CENTRES, 4);
  for (let i = 0; i < depth.length; i++) if (depth[i] !== depth[i]) depth[i] = guessDepth(shore[i]);
  return { depth, open, surf, shore };
}

/** 海のシェーダーが読む画像 */
export interface SeaMaps {
  /** r：川の濁り、g：砂の巻き上がる所からの距離（km）、b：なだらかにした砕波の印、a：まわりに広がった砂の濃さ */
  water: THREE.DataTexture;
  /** うねりの遅れ・波の細かさと向き（x・z）。1組目と2組目 */
  swells: THREE.DataTexture[];
}

export function bakeSeaMaps(at: WaterAt, count: number): SeaMaps {
  const { depth, open, surf, shore } = sampleWater(at), n = WARP.size, half = THREE.DataUtils.toHalfFloat;
  let smooth: Float32Array = surf;                                          // 測った範囲の縁などで、砕け方が急に変わる所をならす
  for (let i = 0; i < 6; i++) smooth = blur(smooth, depth, n);
  smooth = reachInland(smooth, depth, n);
  const pack = (...maps: Float32Array[]) => {
    const data = new Uint16Array(n * n * 4);
    maps.forEach((map, k) => { for (let i = 0; i < n * n; i++) data[i * 4 + k] = half(map[i]); });
    const texture = new THREE.DataTexture(data, n, n, THREE.RGBAFormat, THREE.HalfFloatType);
    texture.minFilter = texture.magFilter = THREE.LinearFilter;
    texture.needsUpdate = true;
    return texture;
  };
  return {
    water: pack(bakeSilt(depth, open, shore), bakePlume(depth, surf).map((d) => d / 1000), smooth, reachInland(spreadOut(surf, depth, n, 14), depth, n)),
    swells: SWELLS.slice(0, count).map((swell) => { const map = bakeSwell(depth, swell); return pack(map.late, map.kx, map.kz); }),
  };
}
