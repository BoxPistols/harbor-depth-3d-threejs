// 技術ガイドの文章の確かめ。抜き出したコードが本物と同じか、書いてある数が設定やデータと合うか、見比べて違いが出るかを見る
import { readFileSync } from "node:fs";
import { inflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { decodeBlocks } from "../scene/port/blocks";
import { DAY, DUSK, WHOLE } from "../scene/port/PortScene";
import { CLEAN_LOSS, MAX_DEPTH, THERE_AND_BACK } from "../scene/port/seabed";
import { decodeTrees } from "../scene/port/trees";
import { createField, sampleAt } from "../site/field";
import { loadFukude, publicFetch } from "../site/fixtures";
import { SeaKind } from "../site/types";
import { NEED, ZONES } from "../site/zones";
import { CHAPTERS, CUT, idleOf, toOptions, type Show } from "./guide";

const source = (file: string) => readFileSync(file, "utf8");
const squeeze = (s: string) => s.replace(/\s+/g, "");
const textOf = (id: string) => { const c = CHAPTERS.find((x) => x.id === id)!; return [c.body, ...c.points].join("\n"); };

describe("章の内容", () => {
  it("抜き出したコードは、挙げたファイルに、その順で書いてある", () => {
    for (const c of CHAPTERS) {
      const file = squeeze(source(c.file));
      let at = 0;
      for (const part of c.code.split("…").map(squeeze).filter(Boolean)) {
        const found = file.indexOf(part, at);
        expect(found, `${c.id}: ${part}`).toBeGreaterThanOrEqual(0);
        at = found + part.length;
      }
    }
  });

  it("説明は2文まで、押さえどころは2〜3点", () => {
    for (const c of CHAPTERS) {
      expect(c.body.split("。").filter(Boolean).length, c.id).toBeLessThanOrEqual(2);
      expect([2, 3], c.id).toContain(c.points.length);
    }
  });

  it("どの章も、見比べるを切り替えると3Dか札のどれかが変わる", () => {
    for (const c of CHAPTERS) {
      const without = { ...c.show, ...c.compare.without };
      expect(without, c.id).not.toEqual(c.show);
    }
  });

  it("自由に触る：切り替えても絵が変わらない項目だけに、断りが付く", () => {
    const shows = (id: string) => CHAPTERS.find((c) => c.id === id)!.show, keys = (s: Show, low = false) => idleOf(s, low).flatMap((i) => i.keys).sort();
    expect(keys(shows("grid"))).toEqual(["contours", "murk", "waves"]);
    expect(keys(shows("color"))).toEqual(["murk", "waves"]);
    expect(keys(shows("finish"))).toEqual(["bed", "contours", "exag", "mesh"]);
    expect(keys({ ...shows("finish"), murk: false })).toEqual(["contours"]);
    expect(keys(shows("zones"))).toEqual(["murk"]);
    expect(keys(shows("zones"), true)).toEqual(["light", "murk", "shadows"]);
    expect(keys({ ...shows("zones"), light: true }, true)).toEqual(["murk", "shadows"]);
  });

  it("最後まで足した状態は、業務の画面の初めの表示と同じ描き方になる", () => {
    const { stages, color, exag } = toOptions(CHAPTERS.find((c) => c.id === "finish")!.show, false);
    expect({ color, exag }).toEqual({ color: "real", exag: 1 });
    expect(stages).toEqual(WHOLE);
  });
});

describe("章に書いた数", () => {
  it("格子・深さの数が、福田漁港のデータと合う", async () => {
    const { meta, height, kind } = await loadFukude();
    const { cols, rows, step } = meta.depth;
    expect(step).toBe(1);
    expect(textOf("grid")).toContain(`${cols.toLocaleString("ja-JP")}×${rows.toLocaleString("ja-JP")}升`);
    expect(textOf("grid")).toContain(`約${Math.round((cols * rows * 2) / 10000)}万枚`);
    let sum = 0, n = 0;
    kind.forEach((k, i) => { if (k === SeaKind.measured) { sum -= height[i]; n++; } });
    expect(textOf("exag")).toContain(`平均${(sum / n).toFixed(1)}m`);
    expect(textOf("exag")).toContain(`東西は${((cols * step) / 1000).toFixed(1)}km`);
  });

  it("建物・木・消波ブロックの数が、データと合う", async () => {
    const bin = async (name: string) => new Uint8Array(await (await publicFetch(`/data/sites/fukude/${name}`)).arrayBuffer());
    const count = (n: number) => n.toLocaleString("ja-JP");
    const open = async (name: string) => { const b = inflateRawSync(await bin(name)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; };
    const { buildings } = JSON.parse(source("public/data/sites/fukude/buildings.json")) as { buildings: unknown[] };
    const text = textOf("photo");
    expect(text).toContain(`建物${buildings.length}棟`);
    expect(text).toContain(`木${count(decodeTrees(await open("trees.bin")).count)}本`);
    expect(text).toContain(`消波ブロック${count(decodeBlocks(await open("blocks.bin")).count)}個`);
  });

  it("空・波・濁り・区画の数が、コードの定数と合う", () => {
    const rayleigh = /RAYLEIGH = \[([\d.e-]+), [\d.e-]+, ([\d.e-]+)\]/.exec(source("src/scene/engine/atmosphere.ts"))!;
    expect(textOf("sky")).toContain(`約${(Number(rayleigh[2]) / Number(rayleigh[1])).toFixed(1)}倍`);
    expect(textOf("sky")).toContain(`高さ${DAY.sun}度、方角は南東の${DAY.azimuth}度`);
    expect(CHAPTERS.find((c) => c.id === "sky")!.tryIt).toContain(`${DUSK.sun}度の夕方`);
    const patch = /PATCH = \[(\d+), (\d+), (\d+)\]/.exec(source("src/scene/engine/waves.ts"))!;
    expect(textOf("waves")).toContain(`${patch[1]}m・${patch[2]}m・${patch[3]}m`);
    const dirty = Number(/murk: ([\d.]+)/.exec(source("src/scene/engine/sea.ts"))![1]), left = (loss: number) => `約${Math.round(Math.exp(-loss) * 100)}%`;
    expect(textOf("murk")).toContain(`深さ1mごとに光が${left(dirty)}まで減り`);
    // 海底の側で色ごとに弱め、海面の側でも、水そのものが散らす分だけ弱める
    const scatter = Number(/mix\(lucid, ([\d.]+), uClean\)/.exec(source("src/scene/engine/sea.ts"))![1]);
    const [red, green] = CLEAN_LOSS.map((k) => left((k * THERE_AND_BACK + scatter) * 5));
    expect(textOf("murk")).toContain(`深さ5mの海底から戻るのは赤が${red}、緑が${green}`);
    expect(textOf("color")).toContain(`0mから${MAX_DEPTH}mまで`);
    expect(textOf("zones")).toContain(`${ZONES.length}つに分け`);
    expect(textOf("zones")).toContain(`航路${NEED.channel}m・泊地${NEED.basin}m・岸壁前${NEED.berth}m`);
  });

  it("視点は海面の高さを見る。操作のたびに注視点が海面へ戻る作りなので、ずれると着いたあとに視点が沈む", () => {
    for (const c of CHAPTERS) expect(c.view.target[1], c.id).toBe(0);
  });

  it("断面の章の2点は、測った海の上にある", async () => {
    const field = createField(await loadFukude(), ZONES);
    for (const [x, z] of CUT) expect(sampleAt(field, x, z).kind).toBe("measured");
  });
});
