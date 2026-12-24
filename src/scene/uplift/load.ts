// 地震の隆起（#/noto と展示会モード）のデータの読み込み。中身と作り方は public/data/README.md
import type * as THREE from "three";
import { AROUND, GRID, aroundToScene, decodeGrid, lonLatAt, modelUplift, upliftGrid, type Terrain } from "../../domain/uplift/noto";
import type { Tier } from "../engine";
import { decodeBlocks, type Blocks } from "../port/blocks";
import { loadPhoto, readBin, readJson } from "../port/files";

const BASE = `${import.meta.env.BASE_URL}data/noto/`;

/** 漁港の防波堤・突堤（両側が海）と、岸壁の縁（quay。片側が陸） */
export interface Wall { at: [number, number][]; top: number; quay: boolean }

export interface UpliftData {
  terrain: Terrain;
  /** 芯の格子の点ごとの、断層モデルの上下の変位（m） */
  uplift: Float32Array;
  /** 樹冠の高さ（0.5m 刻み。見た目のための推定） */
  canopy: Uint8Array;
  /** 岩場の細かい起伏。RELIEF の範囲の 1m 格子で、128 が 0、1 が 5cm。1m の標高タイルから作った */
  relief: Uint8Array;
  /** 消波ブロックの位置（地震前の高さ。写真から範囲を読んだ推定） */
  blocks: Blocks;
  /** まわりの地形：地震前の高さと、断層モデルの上下の変位（m） */
  around: { height: Float32Array; uplift: Float32Array };
  /** 漁港の防波堤と岸壁。at は角の場面の座標（x・z）、top は地震前の天端の高さ（m） */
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
  const [bed, kind, canopy, around, sea, seaFar, walls, relief, blocks] = await Promise.all([
    readBin(BASE, "bed.bin", cells * 2), readBin(BASE, "kind.bin", cells * 2), readBin(BASE, "canopy.bin", cells * 2),
    readBin(BASE, "around.bin", wide * wide * 2), readBin(BASE, "sea.bin", SEA.near ** 2 * 4), readBin(BASE, "sea-far.bin", SEA.far ** 2 * 2),
    readJson<Wall[]>(BASE, "walls.json"), readBin(BASE, "relief.bin", RELIEF.cols * RELIEF.rows * 2), readBin(BASE, "blocks.bin"),
  ]);
  const terrain: Terrain = { ...GRID, elevation: decodeGrid(bed, cols, rows, 0.05), kind: Uint8Array.from(decodeGrid(kind, cols, rows, 1)) };
  return {
    terrain, uplift: upliftGrid(terrain), canopy: Uint8Array.from(decodeGrid(canopy, cols, rows, 1)),
    around: { height: decodeGrid(around, wide, wide, 0.1), uplift: aroundUplift() },
    relief: Uint8Array.from(decodeGrid(relief, RELIEF.cols, RELIEF.rows, 1), (v) => v + 128), blocks: decodeBlocks(blocks), walls, sea: new Uint8Array(sea), seaFar: new Uint8Array(seaFar),
  };
}

/** 岩場の細かい起伏の範囲（西・北の端。m）と点の数。tools/noto/terrain.py の RELIEF と同じ */
export const RELIEF = { west: -160, north: -1941, cols: 800, rows: 1661 } as const;

/** 海面の場の画像の一辺と、細かいほうが覆う範囲の半分（m） */
export const SEA = { near: 480, far: 512, half: 1920 } as const;

let cache: Promise<UpliftData> | null = null;
/** データを読む。一度読んだら使い回し、読めなかったときは次にもう一度読む */
export function loadUplift(): Promise<UpliftData> {
  cache ??= read().catch((e: unknown) => { cache = null; throw e; });
  return cache;
}

/** 貼る写真：地震前と地震後の、漁港と岩礁（細かい）・芯・まわり */
export type UpliftPhotos = Record<"closeBefore" | "closeAfter" | "before" | "after" | "aroundBefore" | "aroundAfter", THREE.Texture>;

export async function loadPhotos(tier: Tier, anisotropy: number): Promise<UpliftPhotos> {
  // 漁港と岩礁の細かい写真は小さいので、low のほかは縮めずに使う
  const near = tier === "low" ? "-s" : "", wide = tier === "high" ? "" : "-s";
  const files = [`close-before${near}`, `close-after${near}`, `before${wide}`, `after${wide}`, `around-before${wide}`, `around-after${wide}`];
  const [closeBefore, closeAfter, before, after, aroundBefore, aroundAfter] = await Promise.all(files.map((file) => loadPhoto(`${BASE}${file}.webp`, anisotropy)));
  return { closeBefore, closeAfter, before, after, aroundBefore, aroundAfter };
}
