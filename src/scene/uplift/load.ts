// 地震の隆起（#/noto と展示会モード）のデータの読み込み。中身と作り方は public/data/README.md
import type * as THREE from "three";
import { AROUND, GRID, aroundToScene, decodeGrid, lonLatAt, modelUplift, upliftGrid, type Terrain } from "../../domain/uplift/noto";
import type { Tier } from "../engine";
import { loadPhoto, readBin, readJson } from "../port/files";

const BASE = `${import.meta.env.BASE_URL}data/noto/`;

export interface Wall { at: [number, number][]; top: number }

export interface UpliftData {
  terrain: Terrain;
  /** 芯の格子の点ごとの、断層モデルの上下の変位（m） */
  uplift: Float32Array;
  /** 樹冠の高さ（0.5m 刻み。見た目のための推定） */
  canopy: Uint8Array;
  /** まわりの地形：地震前の高さと、断層モデルの上下の変位（m） */
  around: { height: Float32Array; uplift: Float32Array };
  /** 漁港の防波堤と突堤。at は角の場面の座標（x・z）、top は地震前の天端の高さ（m） */
  walls: Wall[];
  /** 海面の場（engine の SeaSite の field と far） */
  sea: Uint8Array;
  seaFar: Uint8Array;
}

/** まわりの格子の変位。なめらかなので、8点おきに計算して補間する */
function aroundUplift(): Float32Array {
  const { points: n } = AROUND, m = 81, coarse = new Float32Array(m * m), out = new Float32Array(n * n);
  for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) {
    const { lon, lat } = lonLatAt(GRID, aroundToScene(i / (m - 1)), aroundToScene(j / (m - 1)));
    coarse[j * m + i] = modelUplift(lon, lat);
  }
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = i / (n - 1) * (m - 1), y = j / (n - 1) * (m - 1), u = Math.min(Math.floor(x), m - 2), v = Math.min(Math.floor(y), m - 2), a = x - u, b = y - v, k = v * m + u;
    out[j * n + i] = (coarse[k] * (1 - a) + coarse[k + 1] * a) * (1 - b) + (coarse[k + m] * (1 - a) + coarse[k + m + 1] * a) * b;
  }
  return out;
}

async function read(): Promise<UpliftData> {
  const { cols, rows } = GRID, cells = cols * rows, wide = AROUND.points;
  const [bed, kind, canopy, around, sea, seaFar, walls] = await Promise.all([
    readBin(BASE, "bed.bin", cells * 2), readBin(BASE, "kind.bin", cells * 2), readBin(BASE, "canopy.bin", cells * 2),
    readBin(BASE, "around.bin", wide * wide * 2), readBin(BASE, "sea.bin", SEA.near ** 2 * 4), readBin(BASE, "sea-far.bin", SEA.far ** 2 * 2),
    readJson<Wall[]>(BASE, "walls.json"),
  ]);
  const terrain: Terrain = { ...GRID, elevation: decodeGrid(bed, cols, rows, 0.05), kind: Uint8Array.from(decodeGrid(kind, cols, rows, 1)) };
  return {
    terrain, uplift: upliftGrid(terrain), canopy: Uint8Array.from(decodeGrid(canopy, cols, rows, 1)),
    around: { height: decodeGrid(around, wide, wide, 0.1), uplift: aroundUplift() },
    walls, sea: new Uint8Array(sea), seaFar: new Uint8Array(seaFar),
  };
}

/** 海面の場の画像の一辺と、細かいほうが覆う範囲の半分（m） */
export const SEA = { near: 480, far: 512, half: 1920 } as const;

let cache: Promise<UpliftData> | null = null;
/** データを読む。一度読んだら使い回し、読めなかったときは次にもう一度読む */
export function loadUplift(): Promise<UpliftData> {
  cache ??= read().catch((e: unknown) => { cache = null; throw e; });
  return cache;
}

/** 貼る写真。芯とまわりの、地震前と地震後 */
export interface UpliftPhotos { before: THREE.Texture; after: THREE.Texture; aroundBefore: THREE.Texture; aroundAfter: THREE.Texture }

export async function loadPhotos(tier: Tier, anisotropy: number): Promise<UpliftPhotos> {
  const size = tier === "high" ? "" : "-s", names = ["before", "after", "around-before", "around-after"];
  const [before, after, aroundBefore, aroundAfter] = await Promise.all(names.map((name) => loadPhoto(`${BASE}${name}${size}.webp`, anisotropy)));
  return { before, after, aroundBefore, aroundAfter };
}
