import { afterEach, describe, expect, it, vi } from "vitest";
import { META, fakeFetch, pack } from "./fixtures";
import { SiteLoadError, loadDrawing, loadSite, type LoadFailure } from "./load";

// 高さ（cm）。となりとの差が 16 ビットに収まらない所（−32768 → 32767）も入れて、回り込みで戻ることを確かめる
const CM = [[-512, -500, -350, 30], [-32768, 32767, 0, -1], [7, 7, 7, 7]];
const DELTA = new Int16Array(CM.flatMap((row) => row.map((v, i) => v - (i ? row[i - 1] : 0))));
const KIND = new Uint8Array([1, 1, 3, 2, 0, 0, 1, 1, 1, 2, 2, 2]);
const grid = { cols: 4, rows: 3, step: 1, x0: -2, z0: 0 };
const meta = { ...META, depth: { file: "depth.bin", ...grid }, kind: { file: "kind.bin", ...grid } };
const FILES = {
  "site.json": JSON.stringify(meta), "depth.bin": pack(DELTA), "kind.bin": pack(KIND),
  "sea.bin": pack(new Uint8Array(16).fill(9)), "sea-far.bin": pack(new Uint8Array(8).fill(5)),
  "land.bin": pack(new Uint8Array(3 * 6 + 12)), "walls.bin": pack(new Int16Array([1, 2, 3, -4, 5, 6])),
};

/** 読み込みの失敗を受け取る。成功したらテストを落とす */
const failure = (files: Record<string, BodyInit>) => loadSite("/data", { fetch: fakeFetch(files) }).then(() => { throw new Error("読めてしまった"); }, (e: SiteLoadError) => e);

afterEach(() => vi.unstubAllGlobals());

describe("データの読み込み", () => {
  it("差分と圧縮を戻し、cm を m の高さにする", async () => {
    const site = await loadSite("/data", { fetch: fakeFetch(FILES) });
    expect(site.base).toBe("/data/");
    expect(site.meta.name).toBe("試験の港");
    expect([...site.height].map((h) => Math.round(h * 100))).toEqual(CM.flat());
    expect([...site.kind]).toEqual([...KIND]);
  });

  it("描くためのデータは、別に読む", async () => {
    const d = await loadDrawing({ base: "/data/", meta }, { fetch: fakeFetch(FILES) });
    expect([d.sea.length, d.seaFar.length, d.land.byteLength]).toEqual([16, 8, 30]);
    expect([...d.walls]).toEqual([1, 2, 3, -4, 5, 6]);
  });

  it("中身の誤りは、どのファイルの何が悪いかを日本語で伝える", async () => {
    const { "kind.bin": _, ...noKind } = FILES;
    const cases: [Record<string, BodyInit>, LoadFailure, string, RegExp][] = [
      [noKind, "missing", "kind.bin", /kind\.bin.*見つかりません/],
      [{ ...FILES, "site.json": "{" }, "broken", "site.json", /目次を読めない/],
      [{ ...FILES, "site.json": JSON.stringify({ ...meta, geo: null, depth: { ...meta.depth, step: "1" } }) }, "broken", "site.json", /depth・geo が無い/],
      [{ ...FILES, "site.json": JSON.stringify({ ...meta, kind: { ...meta.kind, cols: 5 } }) }, "broken", "site.json", /大きさが違う/],
      [{ ...FILES, "depth.bin": pack(DELTA.subarray(0, 11)) }, "broken", "depth.bin", /22 バイト、期待は 24 バイト/],
      [{ ...FILES, "depth.bin": new Uint8Array([7, 7, 7, 7]) }, "broken", "depth.bin", /戻せない/],
    ];
    for (const [files, reason, file, message] of cases) {
      const e = await failure(files);
      expect(e).toBeInstanceOf(SiteLoadError);
      expect([e.reason, e.file]).toEqual([reason, file]);
      expect(e.message).toMatch(message);
    }
  });

  it("途中で切れた圧縮データも、壊れていると分かる", async () => {
    const whole = pack(new Int16Array(4000).map((_, i) => (i * 7919) % 5000)), big = { ...grid, cols: 40, rows: 100 };
    const e = await failure({ ...FILES, "site.json": JSON.stringify({ ...meta, depth: { file: "depth.bin", ...big }, kind: { file: "kind.bin", ...big } }), "kind.bin": pack(new Uint8Array(4000)), "depth.bin": whole.subarray(0, whole.length >> 1) });
    expect([e.reason, e.file]).toEqual(["broken", "depth.bin"]);
  });

  it("無いファイルの代わりに HTML が返る配信でも、見つからないと伝える", async () => {
    const html = () => Promise.resolve(new Response("<!doctype html>", { headers: { "content-type": "text/html; charset=utf-8" } }));
    await expect(loadSite("/data", { fetch: html })).rejects.toMatchObject({ reason: "missing", file: "site.json" });
  });

  it("通信できないとき・サーバーの不調・古いブラウザを、別の言葉で伝える", async () => {
    await expect(loadSite("/data", { fetch: () => Promise.reject(new TypeError("fetch failed")) })).rejects.toMatchObject({ reason: "network", message: expect.stringContaining("通信") });
    await expect(loadSite("/data", { fetch: () => Promise.resolve(new Response("", { status: 503 })) })).rejects.toMatchObject({ message: expect.stringContaining("503") });
    vi.stubGlobal("DecompressionStream", undefined);
    expect(await failure(FILES)).toMatchObject({ reason: "unsupported", message: expect.stringContaining("ブラウザ") });
  });

  it("呼ぶ側が止めたときは、読み込みの失敗ではなく中断として返す", async () => {
    const abort = new AbortController(), wait = (_: string, init?: RequestInit) => new Promise<Response>((_, no) => init!.signal!.addEventListener("abort", () => no(init!.signal!.reason)));
    const loading = loadSite("/data", { signal: abort.signal, fetch: wait });
    abort.abort();
    await expect(loading).rejects.toMatchObject({ name: "AbortError" });
  });
});
