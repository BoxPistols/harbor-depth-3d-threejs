// 業務の対象物「区画」。架空の漁港を、管理の単位（航路・船だまり・岸壁前など）に分けたもの。
// 値はすべてモック。Three.jsに依存しない計算なので、テストで確かめられる
import { METERS_PER_UNIT, SIZE } from "../scene/depth";

export type ZoneKind = "channel" | "basin" | "berth" | "ground";
export type ZoneStatus = "danger" | "caution" | "ok" | "fishing";

export interface Zone {
  id: string;
  name: string;
  kind: ZoneKind;
  /** 格子の割合（0〜1）で表した範囲。x は東西、z は南北（大きいほど陸側） */
  x0: number; x1: number; z0: number; z1: number;
  /** 船が安全に通るのに必要な水深（m）。漁場は null */
  need: number | null;
  /** 1年に浅くなる量（m）。モック */
  sedimentPerYear: number;
}

export const ZONES: Zone[] = [
  { id: "z-channel", name: "港口の航路", kind: "channel", x0: 0.37, x1: 0.49, z0: 0.46, z1: 0.7, need: 5.5, sedimentPerYear: 0.22 },
  { id: "z-basin", name: "船だまり", kind: "basin", x0: 0.35, x1: 0.51, z0: 0.71, z1: 0.87, need: 4, sedimentPerYear: 0.2 },
  { id: "z-east", name: "東側の通り道", kind: "channel", x0: 0.68, x1: 0.84, z0: 0.25, z1: 0.41, need: 7.5, sedimentPerYear: 0.3 },
  { id: "z-berth", name: "西岸壁の前", kind: "berth", x0: 0.12, x1: 0.28, z0: 0.6, z1: 0.75, need: 3.5, sedimentPerYear: 0.07 },
  { id: "z-ground", name: "沖の漁場", kind: "ground", x0: 0.36, x1: 0.62, z0: 0.05, z1: 0.24, need: null, sedimentPerYear: 0.02 },
];

export const KIND_LABEL: Record<ZoneKind, string> = { channel: "航路", basin: "船だまり", berth: "岸壁前", ground: "漁場" };
export const STATUS_LABEL: Record<ZoneStatus, string> = { danger: "必要水深を下回る", caution: "1年以内に下回る見込み", ok: "問題なし", fishing: "漁場" };

/** 余掘り（m）。必要水深より少し深く掘る分 */
export const OVERDIG = 0.5;

export function zoneAt(nx: number, nz: number, zones: Zone[] = ZONES): Zone | undefined {
  return zones.find((z) => nx >= z.x0 && nx <= z.x1 && nz >= z.z0 && nz <= z.z1);
}

/** 区画の中心（3Dの座標） */
export function zoneCenter(z: Zone) {
  return { x: ((z.x0 + z.x1) / 2 - 0.5) * SIZE, z: ((z.z0 + z.z1) / 2 - 0.5) * SIZE };
}

/** 区画の長い方向に沿った、中心を通る断面の両端（3Dの座標） */
export function zoneAxis(z: Zone) {
  const c = zoneCenter(z);
  const w = (z.x1 - z.x0) * SIZE, h = (z.z1 - z.z0) * SIZE;
  return w >= h
    ? { a: { x: c.x - w / 2, z: c.z }, b: { x: c.x + w / 2, z: c.z } }
    : { a: { x: c.x, z: c.z - h / 2 }, b: { x: c.x, z: c.z + h / 2 } };
}

/**
 * 年数ぶんの堆積を水深に反映した、新しい格子を返す。
 * 区画の中は区画の速さ、区画の外は0.04m/年。境目で段にならないよう、外へ向けて弱める
 */
export function applySediment(depth: Float32Array, n: number, years: number, zones: Zone[] = ZONES): Float32Array {
  if (years === 0) return depth;
  const out = new Float32Array(depth.length);
  for (let iz = 0; iz < n; iz++) {
    for (let ix = 0; ix < n; ix++) {
      const i = iz * n + ix, d = depth[i];
      if (Number.isNaN(d)) { out[i] = d; continue; }
      const nx = ix / (n - 1), nz = iz / (n - 1);
      let rate = 0.04;
      for (const z of zones) {
        const dx = Math.max(z.x0 - nx, 0, nx - z.x1), dz = Math.max(z.z0 - nz, 0, nz - z.z1);
        const fall = Math.exp(-(dx * dx + dz * dz) / 0.0016);
        rate = Math.max(rate, z.sedimentPerYear * fall);
      }
      out[i] = Math.max(0.3, d - rate * years);
    }
  }
  return out;
}

export interface ZoneStats {
  /** 浅い方から5%の水深（m）。1点だけの外れ値に引きずられない「最も浅い」の目安 */
  shallow: number;
  mean: number;
  /** 必要水深を下回る面積の割合（0〜1） */
  shortRatio: number;
  /** 必要水深＋余掘りまで掘る土量（m³） */
  volume: number;
  /** 必要水深を下回るまでの年数。すでに下回っていれば0、漁場はnull */
  yearsLeft: number | null;
  status: ZoneStatus;
  cells: number;
}

/** 格子1マスの面積（m²） */
export function cellArea(n: number) {
  const side = (SIZE * METERS_PER_UNIT) / (n - 1);
  return side * side;
}

export function zoneStats(z: Zone, depth: Float32Array, n: number): ZoneStats {
  const values: number[] = [];
  for (let iz = Math.ceil(z.z0 * (n - 1)); iz <= Math.floor(z.z1 * (n - 1)); iz++) {
    for (let ix = Math.ceil(z.x0 * (n - 1)); ix <= Math.floor(z.x1 * (n - 1)); ix++) {
      const d = depth[iz * n + ix];
      if (!Number.isNaN(d)) values.push(d);
    }
  }
  if (!values.length) return { shallow: NaN, mean: NaN, shortRatio: 0, volume: 0, yearsLeft: null, status: "ok", cells: 0 };
  const sorted = [...values].sort((a, b) => a - b);
  const shallow = sorted[Math.floor(sorted.length * 0.05)];
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  if (z.need === null) return { shallow, mean, shortRatio: 0, volume: 0, yearsLeft: null, status: "fishing", cells: values.length };
  const need = z.need;
  const shortRatio = values.filter((d) => d < need).length / values.length;
  const area = cellArea(n);
  const volume = values.reduce((s, d) => s + Math.max(0, need + OVERDIG - d) * area, 0);
  const yearsLeft = shallow < need ? 0 : (shallow - need) / z.sedimentPerYear;
  const status: ZoneStatus = shallow < need ? "danger" : yearsLeft < 1 ? "caution" : "ok";
  return { shallow, mean, shortRatio, volume, yearsLeft, status, cells: values.length };
}

const ORDER: Record<ZoneStatus, number> = { danger: 0, caution: 1, ok: 2, fishing: 3 };
/** 対応が急ぐ順に並べる */
export function byUrgency(a: { stats: ZoneStats }, b: { stats: ZoneStats }) {
  return ORDER[a.stats.status] - ORDER[b.stats.status] || (a.stats.yearsLeft ?? 99) - (b.stats.yearsLeft ?? 99);
}
