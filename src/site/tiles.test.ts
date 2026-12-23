import { describe, expect, it, vi } from "vitest";
import { toLonLat, toTile } from "./geo";
import { chooseZoom, inLanes, LANES, LAYERS, MAX_TILES, metersPerPixel, TILE, tileMatrix, tilesFor, TileLoadError, type Matrix, type SceneRect } from "./tiles";

// 福田漁港の site.json の値
const geo = {
  lon0: 137.905344463, lonX: 1.09105917132e-05, lonZ: 6.44099101103e-08,
  lat0: 34.665340887, latX: 5.32179308481e-08, latZ: -9.01474497244e-06,
};
const CORE: SceneRect = { x0: -819.2, z0: -819.2, x1: 819.2, z1: 819.2 };
const AROUND: SceneRect = { x0: -4096, z0: -4096, x1: 4096, z1: 4096 };
const apply = ([a, b, c, d, e, f]: Matrix, x: number, y: number) => [a * x + c * y + e, b * x + d * y + f];

describe("タイルの置き場所", () => {
  // 角の位置は pyproj（EPSG:6668 → EPSG:6676）で求めた、この画面の計算とは別の値
  it.each([
    [{ z: 14, x: 14468, y: 6508 }, [-451.37, -448.01], [1562.34, -436.24], [-463.3, 1556.79]],
    [{ z: 16, x: 57872, y: 26032 }, [-451.37, -448.01], [52.06, -445.02], [-454.36, 53.15]],
    [{ z: 17, x: 115745, y: 52065 }, [-201.14, -195.94], [50.58, -194.45], [-202.63, 54.65]],
    [{ z: 18, x: 231491, y: 104131 }, [-76.02, -69.9], [49.84, -69.16], [-76.76, 55.39]],
  ])("%o の北西・北東・南西の角が、測量の座標の計算と 1m 以内で合う", (tile, nw, ne, sw) => {
    const pixels = 4096, k = pixels / (AROUND.x1 - AROUND.x0), m = tileMatrix(geo, tile, AROUND, pixels);
    for (const [corner, [x, z]] of [[[0, 0], nw], [[TILE, 0], ne], [[0, TILE], sw]] as const) {
      const [px, py] = apply(m, corner[0], corner[1]);
      expect(Math.hypot(px / k + AROUND.x0 - x, py / k + AROUND.z0 - z)).toBeLessThan(1);
    }
  });

  it("北が上・東が右で、真北との傾き（約 0.34°）だけ回る", () => {
    const [a, b, c, d] = tileMatrix(geo, { z: 17, x: 115745, y: 52065 }, CORE, 2048);
    expect(a).toBeGreaterThan(0);
    expect(d).toBeGreaterThan(0);
    // タイルは地球を球とみなして作るので、だ円体の上の距離で測ると、この緯度では東西が 0.45% 長い（上の測量の値でも 251.72m と 250.59m）
    expect(a / d).toBeCloseTo(251.72 / 250.59, 3);
    expect(Math.atan2(b, a) * 180 / Math.PI).toBeCloseTo(0.34, 1);
    expect(Math.atan2(-c, d) * 180 / Math.PI).toBeCloseTo(0.34, 1);
  });

  it("となりのタイルと、縁がぴったり合う", () => {
    for (const rect of [CORE, AROUND]) {
      const zoom = chooseZoom(geo, rect, 2048, "std");
      for (const t of tilesFor(geo, rect, zoom)) {
        const here = tileMatrix(geo, t, rect, 2048), east = tileMatrix(geo, { ...t, x: t.x + 1 }, rect, 2048), south = tileMatrix(geo, { ...t, y: t.y + 1 }, rect, 2048);
        for (const [p, q] of [[apply(here, TILE, TILE), apply(east, 0, TILE)], [apply(here, TILE, TILE), apply(south, TILE, 0)]]) expect(Math.hypot(p[0] - q[0], p[1] - q[1])).toBeLessThan(0.02);
      }
    }
  });

  it("四角のどこを取っても、その場所のタイルが入っていて、中の位置も合う", () => {
    for (const rect of [CORE, AROUND]) {
      const zoom = chooseZoom(geo, rect, 2048, "photo"), k = 2048 / (rect.x1 - rect.x0), tiles = tilesFor(geo, rect, zoom);
      for (let i = 0; i <= 8; i++) for (let j = 0; j <= 8; j++) {
        const x = rect.x0 + (rect.x1 - rect.x0) * i / 8, z = rect.z0 + (rect.z1 - rect.z0) * j / 8, at = toTile(toLonLat(geo, x, z), zoom);
        const tile = tiles.find((t) => t.x === Math.floor(at.x) && t.y === Math.floor(at.y));
        expect(tile).toBeDefined();
        const [px, py] = apply(tileMatrix(geo, tile!, rect, 2048), (at.x % 1) * TILE, (at.y % 1) * TILE);
        expect(Math.hypot(px - (x - rect.x0) * k, py - (z - rect.z0) * k)).toBeLessThan(0.05);
      }
    }
  });

  it("同じタイルを2度読まず、真ん中に近い所から読む", () => {
    const tiles = tilesFor(geo, CORE, 17), key = tiles.map((t) => `${t.x}/${t.y}`);
    expect(new Set(key).size).toBe(tiles.length);
    const away = (t: { x: number; y: number }) => Math.hypot(t.x - 115745, t.y - 52065);
    expect(away(tiles[0])).toBeLessThan(2);
    expect(away(tiles[tiles.length - 1])).toBeGreaterThan(away(tiles[0]));
  });
});

describe("ズームの選び方", () => {
  it("この緯度の1画素は、ズーム18で約0.49m", () => {
    expect(metersPerPixel(geo, 18)).toBeCloseTo(0.491, 2);
    expect(metersPerPixel(geo, 17) / metersPerPixel(geo, 18)).toBeCloseTo(2, 6);
  });
  it("地図は画素の細かさにいちばん近いズーム、写真は粗くならないズーム", () => {
    expect(chooseZoom(geo, CORE, 2048, "std")).toBe(17);          // 0.8m/画素。ズーム17は 0.98m
    expect(chooseZoom(geo, CORE, 2048, "photo")).toBe(18);
    expect(chooseZoom(geo, AROUND, 4096, "pale")).toBe(16);       // 2m/画素。ズーム16は 1.97m
    expect(chooseZoom(geo, AROUND, 4096, "photo")).toBe(16);
    expect(chooseZoom(geo, AROUND, 2048, "std")).toBe(15);
  });
  it("配っている範囲のズームに収める", () => {
    expect(chooseZoom(geo, CORE, 8192, "photo")).toBe(LAYERS.photo.max);
    expect(chooseZoom(geo, CORE, 8192, "tsunami")).toBe(17);
    expect(chooseZoom(geo, { x0: -4e6, z0: -4e6, x1: 4e6, z1: 4e6 }, 16, "std")).toBe(LAYERS.std.min);
  });
  it("枚数が上限を超えるときは、超えなくなるまで下げる", () => {
    const free = chooseZoom(geo, AROUND, 4096, "std", Infinity), tight = chooseZoom(geo, AROUND, 4096, "std", 100);
    expect(tilesFor(geo, AROUND, free).length).toBeGreaterThan(100);
    expect(tight).toBe(free - 1);
    expect(tilesFor(geo, AROUND, tight).length).toBeLessThanOrEqual(100);
    for (const rect of [CORE, AROUND]) for (const layer of ["std", "pale", "photo", "tsunami"] as const) expect(tilesFor(geo, rect, chooseZoom(geo, rect, 4096, layer)).length).toBeLessThanOrEqual(MAX_TILES);
  });
});

describe("読み込み", () => {
  const wait = () => new Promise((done) => setTimeout(done, 1));

  it("同時に6本までで、全部を1回ずつ読む", async () => {
    let now = 0, most = 0;
    const seen: number[] = [], list = Array.from({ length: 40 }, (_, i) => i);
    const { failed } = await inLanes(list, LANES, async (i) => { most = Math.max(most, ++now); await wait(); seen.push(i); now--; });
    expect(LANES).toBe(6);
    expect(most).toBe(6);
    expect(seen.sort((a, b) => a - b)).toEqual(list);
    expect(failed).toEqual([]);
  });

  it("失敗した物を数え、残りは続ける", async () => {
    const read: number[] = [];
    const { failed, cause } = await inLanes([0, 1, 2, 3, 4, 5, 6, 7, 8, 9], 3, async (i) => { await wait(); if (i % 3 === 0) throw new Error(`読めない ${i}`); read.push(i); });
    expect(failed.sort()).toEqual([0, 3, 6, 9]);
    expect(read.sort()).toEqual([1, 2, 4, 5, 7, 8]);
    expect(cause).toBeInstanceOf(Error);
  });

  it("途中で止めると、新しく読み始めず、失敗ではなく中止になる", async () => {
    const stop = new AbortController(), job = vi.fn(async (i: number) => { await wait(); if (i === 4) stop.abort(); });
    await expect(inLanes(Array.from({ length: 50 }, (_, i) => i), 2, job, stop.signal)).rejects.toMatchObject({ name: "AbortError" });
    await wait();
    expect(job.mock.calls.length).toBeLessThan(10);
  });

  it("空の一覧では何も読まない", async () => {
    expect(await inLanes([], 6, async () => { throw new Error("呼ばれない"); })).toEqual({ failed: [], cause: undefined });
  });
});

describe("配信元と出典", () => {
  const t = { z: 17, x: 115745, y: 52065 };
  it("タイルの場所", () => {
    expect(LAYERS.std.url(t)).toBe("https://cyberjapandata.gsi.go.jp/xyz/std/17/115745/52065.png");
    expect(LAYERS.pale.url(t)).toBe("https://cyberjapandata.gsi.go.jp/xyz/pale/17/115745/52065.png");
    expect(LAYERS.photo.url(t)).toBe("https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/17/115745/52065.jpg");
    expect(LAYERS.tsunami.url(t)).toBe("https://disaportaldata.gsi.go.jp/raster/04_tsunami_newlegend_data/17/115745/52065.png");
  });
  it("国土地理院の図には、名前と一覧のページへのリンクが付く", () => {
    for (const k of ["std", "pale", "photo"] as const) expect(LAYERS[k].credit).toEqual({ text: "国土地理院", url: "https://maps.gsi.go.jp/development/ichiran.html" });
  });
  it("失敗の型は、ふつうのエラーとして受け取れる", () => {
    const e = new TileLoadError("標準地図を表示できませんでした。", 64);
    expect(e).toBeInstanceOf(Error);
    expect(e).toMatchObject({ name: "TileLoadError", failed: 64 });
  });
});
