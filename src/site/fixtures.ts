// テスト用：小さい作り物の港と、public/ に置いた本物のデータの読み方。画面からは使わない
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { deflateRawSync } from "node:zlib";
import { loadSite, type SiteData } from "./load";
import { SeaKind, type SiteMeta } from "./types";

type At<T> = (x: number, z: number) => T;

export const META: Omit<SiteMeta, "depth" | "kind"> = {
  id: "test", name: "試験の港", place: "", origin: { epsg: 6676, e: 0, n: 0 },
  geo: { lon0: 137.9, lat0: 34.66, lonX: 1.1e-5, lonZ: 6e-8, latX: 5e-8, latZ: -9e-6 },
  survey: { sea: "2025-10-18", land: "2021-09-23", datum: "T.P." },
  sea: { file: "sea.bin", cols: 2, rows: 2, step: 2, x0: 0, z0: 0 },
  seaFar: { file: "sea-far.bin", cols: 2, rows: 2, step: 32, x0: 0, z0: 0 },
  land: { file: "land.bin", vertices: 3, triangles: 1 }, walls: { file: "walls.bin", count: 1 }, sources: [],
};

/** 1m の升を cols × rows 並べた港（左上の角が原点）。高さと種類は、升の中心の座標から決める */
export function fakeSite(cols: number, rows: number, height: At<number>, kind: At<number> = () => SeaKind.measured): SiteData {
  const grid = { cols, rows, step: 1, x0: 0, z0: 0 };
  const fill = <A extends Float32Array | Uint8Array>(out: A, f: At<number>) => {
    for (let i = 0; i < out.length; i++) out[i] = f((i % cols) + 0.5, Math.floor(i / cols) + 0.5);
    return out;
  };
  return {
    base: "/", meta: { ...META, depth: { file: "depth.bin", ...grid }, kind: { file: "kind.bin", ...grid } },
    height: fill(new Float32Array(cols * rows), height), kind: fill(new Uint8Array(cols * rows), kind),
  };
}

/** 名前と中身の組から、fetch の代わりを作る。無い名前には 404 を返す */
export const fakeFetch = (files: Record<string, BodyInit>) => (url: string) => {
  const body = files[url.split("/").pop()!];
  return Promise.resolve(body === undefined ? new Response("", { status: 404 }) : new Response(body));
};
/** .bin と同じ形式で縮める */
export const pack = (data: ArrayBufferView) => new Uint8Array(deflateRawSync(new Uint8Array(data.buffer, data.byteOffset, data.byteLength)));

/** public/ の下のファイルを読む fetch */
export const publicFetch = async (url: string) => {
  try {
    return new Response(new Uint8Array(await readFile(join(process.cwd(), "public", url))));
  } catch {
    return new Response("", { status: 404 });
  }
};
/** 福田漁港の本物のデータ */
export const loadFukude = () => loadSite("/data/sites/fukude/", { fetch: publicFetch });
