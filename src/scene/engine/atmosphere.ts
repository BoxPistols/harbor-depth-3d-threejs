// 大気の計算：太陽の高さと空気の濁りから、空の色の表・日差しの色・明るさの倍率（露出）を求める。
// GPU を使わずに解くので、どの段でも同じ空になり、数値をテストで確かめられる。天気が変わったときに1回だけ動かす。
// 解き方と係数の出典：Sébastien Hillaire "A Scalable and Production Ready Sky and Atmosphere Rendering Technique"（2020）。
// 長さの単位はこのファイルの中だけ km。太陽の外での強さを 1 として解き、最後に露出を掛ける。
import type { Rgb } from "./tone";
import type { Weather } from "./types";

const GROUND = 6360, TOP = 6460;                          // 地面と、大気の上端の半径
const RAYLEIGH = [5.802e-3, 13.558e-3, 33.1e-3];          // 空気の分子が散らす割合（1km あたり、赤・緑・青）
const OZONE = [0.65e-3, 1.881e-3, 0.085e-3];              // オゾンが吸う割合
const DUST = 3.996e-3, DUST_LOSS = 1.11;                  // ちり・水滴が散らす割合。吸う分を足すと 1.11 倍を失う
const AIR_SCALE = 8, DUST_SCALE = 1.2;                    // 濃さが 1/e になる高さ
const FORWARD = 0.76, EVEN = 0.2;                         // ちりが前へ散らす偏りと、向きによらず散らす分の割合
const GROUND_ALBEDO = 0.1;                                // 地面と海がはね返す割合の平均

/** 空の表の大きさ。横は太陽からの方位の差（0〜180度）、縦は仰角（0〜90度） */
export const SKY_TABLE = { width: 96, height: 64 } as const;

const MU = 33, HEIGHTS = 24;                              // 日差しの表：太陽の高さ × 高度
const MULTI_MU = 7, MULTI_HEIGHTS = 12;                   // 何度も散った光の表

const rad = Math.PI / 180;
const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);
const smooth = (v: number, lo: number, hi: number) => { const t = clamp((v - lo) / (hi - lo), 0, 1); return t * t * (3 - 2 * t); };
const phaseAir = (c: number) => 0.0596831 * (1 + c * c);
const phaseDust = (c: number) => {
  const k = 1 + FORWARD * FORWARD - 2 * FORWARD * c;
  return 0.0795775 * (EVEN + (1 - EVEN) * (1 - FORWARD * FORWARD) / (k * Math.sqrt(k)));
};

/** もやの設定（0〜1）→ ちりの濃さの倍率。遠くの山が見えなくなる距離で、0 がおよそ 130km、0.3 が 60km、1 が 19km */
export const dustFor = (haze: number) => 4 + 40 * clamp(haze, 0, 1) ** 1.5;

/** 太陽の向き（x＝東、y＝上、z＝南）。方角は北が 0、東が 90 */
export function sunDirection({ sun, azimuth }: Pick<Weather, "sun" | "azimuth">): Rgb {
  const e = sun * rad, a = azimuth * rad;
  return [Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)];
}

/** 半径 r の点から、仰角の正弦 mu の向きへ進んで、大気の上端に出るまでの距離。地面に当たるなら負 */
function pathOut(r: number, mu: number) {
  const b = r * mu, inside = b * b - r * r + GROUND * GROUND;
  if (mu < 0 && inside > 0) return -1;
  return -b + Math.sqrt(b * b - r * r + TOP * TOP);
}

/** その高度の空気の濃さ（分子・ちり・オゾン）を、使い回す箱に入れる */
const dense = { air: 0, dust: 0, ozone: 0 };
function density(h: number, dust: number) {
  dense.air = Math.exp(-Math.max(h, 0) / AIR_SCALE);
  dense.dust = Math.exp(-Math.max(h, 0) / DUST_SCALE) * dust;
  dense.ozone = Math.max(0, 1 - Math.abs(h - 25) / 15);
}
const lossAt = (k: number) => RAYLEIGH[k] * dense.air + DUST * DUST_LOSS * dense.dust + OZONE[k] * dense.ozone;

/** 高度 h（km）から、太陽の高さの正弦 mu の向きを見たとき、空気を抜けて残る日差し */
export function sunThrough(h: number, mu: number, dust: number): Rgb {
  const r = GROUND + h, length = pathOut(r, mu), depth = [0, 0, 0], steps = 32;
  if (length < 0) return [0, 0, 0];
  let before = 0;
  for (let i = 1; i <= steps; i++) {
    const t = length * (i / steps) ** 2, dt = t - before, m = before + dt / 2;   // 空気の濃い手前を、細かく刻む
    before = t;
    density(Math.sqrt(r * r + m * m + 2 * r * m * mu) - GROUND, dust);
    for (let k = 0; k < 3; k++) depth[k] += lossAt(k) * dt;
  }
  return depth.map((d) => Math.exp(-d)) as Rgb;
}

/** 太陽の高さ × 高度の表。横は太陽の高さの正弦（lo〜hi）、縦は高度の平方根で等間隔 */
interface Table { data: Float32Array; columns: number; rows: number; lo: number; hi: number }
const got = [0, 0, 0];
function look({ data, columns, rows, lo, hi }: Table, mu: number, h: number) {
  const x = clamp((mu - lo) / (hi - lo), 0, 1) * (columns - 1), y = Math.sqrt(clamp(h / 100, 0, 1)) * (rows - 1);
  const i = Math.min(x | 0, columns - 2), j = Math.min(y | 0, rows - 2), u = x - i, v = y - j, at = (j * columns + i) * 3, up = at + columns * 3;
  for (let k = 0; k < 3; k++) got[k] = (data[at + k] * (1 - u) + data[at + 3 + k] * u) * (1 - v) + (data[up + k] * (1 - u) + data[up + 3 + k] * u) * v;
}
const heightOf = (j: number, rows: number) => 99.99 * (j / (rows - 1)) ** 2 + 0.001;   // 上端ちょうどを超えると、外へ出る距離が求まらない

/** 何度も散ってから届く光。1回の散乱だけでは空が暗く、日の入りのころは青みも足りなくなる */
function multiTable(sunlight: Table, dust: number): Table {
  const { lo, hi } = sunlight, data = new Float32Array(MULTI_MU * MULTI_HEIGHTS * 3), rays = 48, steps = 14;
  for (let j = 0; j < MULTI_HEIGHTS; j++) for (let i = 0; i < MULTI_MU; i++) {
    const r = GROUND + heightOf(j, MULTI_HEIGHTS), mu = Math.min(lo + (hi - lo) * i / (MULTI_MU - 1), 1), side = Math.sqrt(1 - mu * mu);
    const second = [0, 0, 0], again = [0, 0, 0];
    for (let n = 0; n < rays; n++) {
      const y = 1 - (n + 0.5) * 2 / rays, a = n * 2.39996323, x = Math.cos(a) * Math.sqrt(1 - y * y), c = x * side + y * mu;
      const b = r * y, inside = b * b - r * r + GROUND * GROUND, hits = y < 0 && inside > 0;
      const length = hits ? -b - Math.sqrt(inside) : -b + Math.sqrt(b * b - r * r + TOP * TOP), dt = length / steps, keep = [1, 1, 1];
      for (let s = 0; s < steps; s++) {
        const t = (s + 0.5) * dt, q = Math.sqrt(r * r + t * t + 2 * r * t * y), h = q - GROUND;
        look(sunlight, (r * mu + t * c) / q, h);                         // その点から見た太陽の高さ
        density(h, dust);
        for (let k = 0; k < 3; k++) {
          const scatter = RAYLEIGH[k] * dense.air, dusty = DUST * dense.dust, loss = lossAt(k), pass = Math.exp(-loss * dt), w = (1 - pass) / loss * keep[k];
          second[k] += w * (scatter * phaseAir(c) + dusty * phaseDust(c)) * got[k];
          again[k] += w * (scatter + dusty);
          keep[k] *= pass;
        }
      }
      if (hits) {
        const q = GROUND, facing = (r * mu + length * c) / q;
        look(sunlight, facing, 0);
        for (let k = 0; k < 3; k++) second[k] += keep[k] * GROUND_ALBEDO / Math.PI * Math.max(facing, 0) * got[k];
      }
    }
    for (let k = 0; k < 3; k++) data[(j * MULTI_MU + i) * 3 + k] = second[k] / rays / (1 - again[k] / rays);   // 3回目以降は等比数列の和でまとめる
  }
  return { data, columns: MULTI_MU, rows: MULTI_HEIGHTS, lo, hi };
}

/** 水平な灰色（反射率 0.18）の、画面での明るさ。太陽の高さ（度）ごとの目標で、昼は設計の約束、夕方は見た目で決めた値 */
const GREY = [[-8, 0.012], [-2, 0.04], [0, 0.06], [3, 0.095], [6, 0.13], [12, 0.18], [25, 0.25], [90, 0.25]] as const;
export function greyFor(sun: number) {
  const next = clamp(GREY.findIndex(([at]) => at >= sun), 1, GREY.length - 1), [a, from] = GREY[next - 1], [b, to] = GREY[next];
  return from * (to / from) ** clamp((sun - a) / (b - a), 0, 1);
}

export interface Air {
  /** 空の表（赤・緑・青）。SKY_TABLE の大きさで、下の行が地平線。露出込み */
  sky: Float32Array;
  /** 太陽の向き */
  toSun: Rgb;
  /** 太陽に正対した面が受ける光。地面・雲の底のあたり（2km）・巻雲（8.5km）。露出込み */
  sun: Rgb;
  sunAt2km: Rgb;
  sunAt8km: Rgb;
  /** 空全体の平均の明るさ（水平な面が空から受ける光を π で割った値）。露出込み */
  ambient: Rgb;
  /** 海面の近くの空気が、1m あたりに失わせる光の割合 */
  loss: Rgb;
  /** 太陽の外での強さに掛けた倍率 */
  exposure: number;
}

/** 天気から、空と光の値をまとめて求める */
export function computeAir(weather: Weather): Air {
  const { sun, cover } = weather, dust = dustFor(weather.haze), e = sun * rad, mu = Math.sin(e), side = Math.cos(e);
  const lo = Math.sin((sun - 11) * rad), hi = Math.sin(Math.min(sun + 11, 90) * rad);
  const light: Table = { data: new Float32Array(MU * HEIGHTS * 3), columns: MU, rows: HEIGHTS, lo, hi };
  for (let j = 0; j < HEIGHTS; j++) for (let i = 0; i < MU; i++) {
    light.data.set(sunThrough(heightOf(j, HEIGHTS), lo + (hi - lo) * i / (MU - 1), dust), (j * MU + i) * 3);
  }
  const multi = multiTable(light, dust);

  // 視線に沿って、こちらへ散ってきた光を足し合わせる
  const { width, height } = SKY_TABLE, sky = new Float32Array(width * height * 3), r = GROUND + 0.02, steps = 28;
  for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) {
    const y = (j / (height - 1)) ** 2, around = 1 - 2 * (i / (width - 1)) ** 2, c = around * Math.sqrt(1 - y * y) * side + y * mu;
    const length = pathOut(r, y), keep = [1, 1, 1], at = (j * width + i) * 3, air = phaseAir(c), dusty = phaseDust(c);
    let before = 0;
    for (let s = 1; s <= steps; s++) {
      const t = length * (s / steps) ** 2, dt = t - before, m = before + dt / 2, q = Math.sqrt(r * r + m * m + 2 * r * m * y), h = q - GROUND;
      const facing = (r * mu + m * c) / q;
      before = t;
      look(light, facing, h);
      const once0 = got[0], once1 = got[1], once2 = got[2];
      look(multi, facing, h);
      density(h, dust);
      for (let k = 0; k < 3; k++) {
        const scatter = RAYLEIGH[k] * dense.air, mist = DUST * dense.dust, loss = lossAt(k), pass = Math.exp(-loss * dt);
        const once = k === 0 ? once0 : k === 1 ? once1 : once2;
        sky[at + k] += (1 - pass) / loss * keep[k] * ((scatter * air + mist * dusty) * once + (scatter + mist) * got[k]);
        keep[k] *= pass;
      }
    }
  }

  // 水平な面が空から受ける光。仰角の正弦と方位を等間隔に取って足す
  const ambient: Rgb = [0, 0, 0], ups = 32, turns = 32;
  for (let j = 0; j < ups; j++) for (let i = 0; i < turns; i++) {
    const y = (j + 0.5) / ups, x = Math.sin((i + 0.5) / turns * Math.PI / 2) * (width - 1), v = Math.sqrt(y) * (height - 1);
    const at = (Math.round(v) * width + Math.round(x)) * 3;
    for (let k = 0; k < 3; k++) ambient[k] += sky[at + k] * y * 2 / (ups * turns);
  }

  const seen = smooth(sun, -0.9, 0.5) * (1 - 0.88 * smooth(cover, 0.6, 1));       // 沈むときと、空一面の雲で弱まる分
  const direct = sunThrough(0.002, Math.max(mu, Math.sin(-0.3 * rad)), dust).map((v) => v * seen) as Rgb;
  const mean = (c: Rgb) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  const exposure = greyFor(sun) / (0.18 * (mean(direct) * Math.max(mu, 0) / Math.PI + mean(ambient)));
  const exposed = (c: Rgb) => c.map((v) => v * exposure) as Rgb;
  for (let i = 0; i < sky.length; i++) sky[i] *= exposure;
  density(0, dust);                                                              // ここから下で、ほかの高さの濃さに変えない
  const loss = [0, 1, 2].map((k) => lossAt(k) / 1000) as Rgb;
  return {
    sky, toSun: sunDirection(weather), exposure, loss, ambient: exposed(ambient),
    sun: exposed(direct), sunAt2km: exposed(sunThrough(2, mu, dust)), sunAt8km: exposed(sunThrough(8.5, mu, dust)),
  };
}
