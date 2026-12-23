// 海底の格子の計算：点の水深・断面・浅い所と深い所・年数ぶんの堆積。区画の判定や船のことは知らない
import type { SiteData } from "./load";
import { cellsIn, edgeDistance, type GridShape } from "./polygon";
import { SEA_FIELD, SeaKind, type Pt } from "./types";

/**
 * 水深の基準。このデータの水深は T.P.（東京湾平均海面）からの値で、海図や岸壁の設計で使う
 * 最低水面（潮がいちばん引いたころの海面）からの値ではない。最低水面は平均の海面より低いので、
 * 同じ海底でも、ここでの水深は海図の水深より大きく出る。設計の水深（「-5m航路」など）とそのまま比べると、
 * 実際より余裕があるように見える。福田漁港での二つの面の差は確かめていないので、換算はしない
 */
export const DATUM = {
  name: "T.P.（東京湾平均海面）",
  note: "水深は東京湾平均海面（T.P.）からの値です。海図や設計で使う最低水面からの水深とは基準が違います",
  /** 最低水面からの水深にするために引く量（m）。確かめたら入れる */
  chartOffset: null as number | null,
};

/** 格子に並べた値 */
export interface Raster { grid: GridShape; values: Float32Array }

export interface SeaField {
  grid: GridShape;
  /** 海底の高さ（m。海面より下が負）。測っていない所と陸の下は、描くためだけに周りから延ばした値 */
  height: Float32Array;
  /** 升の種類（SeaKind） */
  kind: Uint8Array;
  /** 1年に浅くなる量（m/年）。4m 格子。描く側にもこのまま渡す */
  rate: Raster;
}

/** 堆積の速さが決まっている範囲（区画） */
export interface SiltArea { poly: readonly Pt[]; sedimentPerYear: number }

export function createField(site: Pick<SiteData, "meta" | "height" | "kind">, areas: readonly SiltArea[]): SeaField {
  return { grid: site.meta.depth, height: site.height, kind: site.kind, rate: rateField(areas, site.meta.depth) };
}

// ---- 点の値 ----

/** 点を囲む4つの升のうち左上の番号と、そこからの割合（u は東へ、v は南へ、0〜1）。格子の外の点は、いちばん近い縁に寄せる */
function locate(g: GridShape, x: number, z: number) {
  const gx = Math.min(g.cols - 1, Math.max(0, (x - g.x0) / g.step - 0.5)), gz = Math.min(g.rows - 1, Math.max(0, (z - g.z0) / g.step - 0.5));
  const c = Math.min(g.cols - 2, Math.floor(gx)), r = Math.min(g.rows - 2, Math.floor(gz));
  return { i: r * g.cols + c, u: gx - c, v: gz - r };
}

const mix4 = (a: number, b: number, c: number, d: number, u: number, v: number) => (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v;

/** 格子の値を、周りの4つの升からなめらかに求める（双線形） */
export function valueAt({ grid, values }: Raster, x: number, z: number): number {
  const { i, u, v } = locate(grid, x, z), n = i + grid.cols;
  return mix4(values[i], values[i + 1], values[n], values[n + 1], u, v);
}

/** これより浅くは埋まらない高さ（m）。海面の近くは波が砂を動かすので、海面までは埋まらないと見なす（仮の値） */
export const FILL_TOP = -0.3;

/** 年数ぶんの堆積を足した海底の高さ。描く側（src/scene/port/seabed.ts の bedHeight）と同じ式にそろえる */
export function futureHeight(h: number, rate: number, years: number): number {
  return h < FILL_TOP ? Math.min(h + rate * years, FILL_TOP) : h;
}

/** 描いている海底の高さ（m）。測っていない所や陸の下でも値を返すので、位置決めに使い、判定には sampleAt を使う */
export function heightAt(f: SeaField, x: number, z: number, years = 0): number {
  const h = valueAt({ grid: f.grid, values: f.height }, x, z);
  return years ? futureHeight(h, valueAt(f.rate, x, z), years) : h;
}

export type Sample =
  /** 測った水深（m） */
  | { kind: "measured"; depth: number }
  | { kind: "land" }
  /** 測っていない。estimate は、3m 以内に測った所があるときの見込みの水深（m）。判定には使わない */
  | { kind: "unmeasured"; estimate: number | null };

/** その点が、測った海・陸・測っていない海のどれかと、水深 */
export function sampleAt(f: SeaField, x: number, z: number, years = 0): Sample {
  const g = f.grid, c = Math.floor((x - g.x0) / g.step), r = Math.floor((z - g.z0) / g.step);
  const kind = c < 0 || r < 0 || c >= g.cols || r >= g.rows ? SeaKind.unmeasured : f.kind[r * g.cols + c];
  if (kind === SeaKind.land) return { kind: "land" };
  if (kind === SeaKind.unmeasured) return { kind: "unmeasured", estimate: null };
  // となりが陸や測っていない升のとき、描くために延ばした値を混ぜない。点のある升そのものは必ず入る
  const { i, u, v } = locate(g, x, z);
  let sum = 0, weight = 0;
  for (const [cell, w] of [[i, (1 - u) * (1 - v)], [i + 1, u * (1 - v)], [i + g.cols, (1 - u) * v], [i + g.cols + 1, u * v]]) {
    if (f.kind[cell] !== SeaKind.measured && f.kind[cell] !== kind) continue;
    sum += f.height[cell] * w;
    weight += w;
  }
  const depth = -futureHeight(sum / weight, years ? valueAt(f.rate, x, z) : 0, years);
  return kind === SeaKind.measured ? { kind: "measured", depth } : { kind: "unmeasured", estimate: depth };
}

/**
 * 岸までの距離（m。海が正、陸が負。±64m で頭打ち）。水深の格子は南の海しか覆っていないので、
 * 北の船だまりまで含めて水の上かどうかを見るときに使う。sea は海面の場（SiteDrawing.sea）
 */
export function shoreDistanceAt(sea: Uint8Array, grid: GridShape, x: number, z: number): number {
  const { i, u, v } = locate(grid, x, z), n = i + grid.cols;
  return SEA_FIELD.distance(mix4(sea[i * 4], sea[(i + 1) * 4], sea[n * 4], sea[(n + 1) * 4], u, v));
}

// ---- 断面 ----

export interface ProfilePoint {
  /** 始点からの距離（m） */
  distance: number;
  x: number;
  z: number;
  kind: Sample["kind"];
  /** 測った水深（m）。陸と、測っていない所は NaN（断面図は NaN の所で線を切る） */
  depth: number;
}

/** a から b への断面。spacing（m）より細かい間隔で、両端を含めて取り出す */
export function sampleProfile(f: SeaField, a: Pt, b: Pt, years = 0, spacing = 2): ProfilePoint[] {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(length / spacing));
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n, x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t, s = sampleAt(f, x, z, years);
    return { distance: length * t, x, z, kind: s.kind, depth: s.kind === "measured" ? s.depth : NaN };
  });
}

/** 断面のうち、いちばん浅い点と深い点。測った所が無ければ null */
export function extremesOf(profile: readonly ProfilePoint[]): { shallowest: ProfilePoint; deepest: ProfilePoint } | null {
  const seen = profile.filter((p) => p.kind === "measured");
  if (!seen.length) return null;
  return {
    shallowest: seen.reduce((a, b) => (b.depth < a.depth ? b : a)),
    deepest: seen.reduce((a, b) => (b.depth > a.depth ? b : a)),
  };
}

// ---- 浅い所・深い所 ----

export interface Spot { x: number; z: number; depth: number }

/**
 * 多角形の中の浅い所（または深い所）を、際立つ順に count か所まで返す。
 * 1つの升の外れた値を拾わないよう、block（m）四方ごとの中央値で比べ、spacing（m）より近いものは同じ所と見なす
 */
export function findSpots(f: SeaField, poly: readonly Pt[], side: "shallow" | "deep", { count = 3, spacing = 30, block = 5, years = 0 } = {}): Spot[] {
  const g = f.grid, across = Math.ceil((g.cols * g.step) / block), blocks = new Map<number, { x: number; z: number; d: number[] }>();
  for (const i of cellsIn(poly, g)) {
    if (f.kind[i] !== SeaKind.measured) continue;
    const x = g.x0 + ((i % g.cols) + 0.5) * g.step, z = g.z0 + (Math.floor(i / g.cols) + 0.5) * g.step;
    const key = Math.floor((z - g.z0) / block) * across + Math.floor((x - g.x0) / block);
    const b = blocks.get(key) ?? { x: 0, z: 0, d: [] };
    b.x += x; b.z += z;
    b.d.push(-futureHeight(f.height[i], years ? valueAt(f.rate, x, z) : 0, years));
    blocks.set(key, b);
  }
  const enough = (block / g.step) ** 2 * 0.4; // 縁で数升しか残らない所は、中央値の意味が薄いので使わない
  const spots = [...blocks.values()].filter((b) => b.d.length >= enough).map(({ x, z, d }) => {
    d.sort((a, b) => a - b);
    return { x: x / d.length, z: z / d.length, depth: d[d.length >> 1] };
  }).sort((a, b) => (side === "shallow" ? a.depth - b.depth : b.depth - a.depth));
  const out: Spot[] = [];
  for (const s of spots) {
    if (out.length === count) break;
    if (out.every((o) => Math.hypot(o.x - s.x, o.z - s.z) >= spacing)) out.push(s);
  }
  return out;
}

// ---- 堆積の速さ ----

/** 区画の外の堆積の速さ（m/年。仮の値） */
export const BASE_RATE = 0.04;
/** 区画の縁から外へ、速さが弱まっていく距離の目安（m） */
const FADE = 40;

/**
 * 1年に浅くなる量の場。区画の中はその区画の速さ、外は縁から離れるほど弱まって BASE_RATE に近づく。
 * cover と同じ範囲を step（m）の升で覆う
 */
export function rateField(areas: readonly SiltArea[], cover: GridShape, step = 4): Raster {
  const cols = Math.ceil((cover.cols * cover.step) / step), rows = Math.ceil((cover.rows * cover.step) / step);
  const grid: GridShape = { cols, rows, step, x0: cover.x0, z0: cover.z0 }, raw = new Float32Array(cols * rows).fill(BASE_RATE);
  const clampC = (c: number) => Math.min(cols - 1, Math.max(0, c)), clampR = (r: number) => Math.min(rows - 1, Math.max(0, r));
  for (const { poly, sedimentPerYear } of areas) {
    // 3倍も離れると 1/8000 まで弱まるので、その外は計算しない
    const xs = poly.map((p) => p[0]), zs = poly.map((p) => p[1]), reach = FADE * 3;
    const col = (x: number) => clampC(Math.floor((x - grid.x0) / step)), row = (z: number) => clampR(Math.floor((z - grid.z0) / step));
    for (let r = row(Math.min(...zs) - reach); r <= row(Math.max(...zs) + reach); r++) {
      for (let c = col(Math.min(...xs) - reach); c <= col(Math.max(...xs) + reach); c++) {
        const d = edgeDistance(poly, grid.x0 + (c + 0.5) * step, grid.z0 + (r + 0.5) * step), i = r * cols + c;
        raw[i] = Math.max(raw[i], BASE_RATE + (sedimentPerYear - BASE_RATE) * Math.exp(-((d / FADE) ** 2)));
      }
    }
  }
  for (const { poly, sedimentPerYear } of areas) for (const i of cellsIn(poly, grid)) raw[i] = sedimentPerYear;
  // 速さの違う区画の境目が、年数を進めたときに崖にならないよう、となりの升までならす
  const values = new Float32Array(raw.length);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    let s = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) s += raw[clampR(r + j) * cols + clampC(c + i)];
    values[r * cols + c] = s / 9;
  }
  return { grid, values };
}
