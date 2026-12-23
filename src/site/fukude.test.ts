// 本物のデータ（public/data/sites/fukude/）と、区画・航跡の組み合わせの確かめ。
// データを作り直したり、区画や航跡を動かしたりしたときに、陸に乗る・測っていない所へはみ出すのを見つける
import { beforeAll, describe, expect, it } from "vitest";
import { BOATS, daysSince } from "./boats";
import { createField, extremesOf, sampleAt, sampleProfile, shoreDistanceAt, type SeaField } from "./field";
import { loadFukude, publicFetch } from "./fixtures";
import { loadDrawing, type SiteData, type SiteDrawing } from "./load";
import { cellsIn, segmentDistance } from "./polygon";
import { SeaKind, type Pt } from "./types";
import { ZONES, zoneAxis, zoneStats } from "./zones";

let site: SiteData, drawing: SiteDrawing, field: SeaField;
beforeAll(async () => {
  site = await loadFukude();
  drawing = await loadDrawing(site, { fetch: publicFetch });
  field = createField(site, ZONES);
});

/** 西の泊地を斜めに横切る、浮き消波堤の両端（空中写真で読み取った位置） */
const FLOATING: [Pt, Pt] = [[-335, -145], [-195, 12]];

describe("福田漁港のデータ", () => {
  it("水深は、港の深さとしてありえる範囲に収まり、測った升が 100万 m² ある", () => {
    let n = 0, low = 0, high = -Infinity;
    site.kind.forEach((k, i) => { if (k === SeaKind.measured) { n++; low = Math.min(low, site.height[i]); high = Math.max(high, site.height[i]); } });
    expect(n * site.meta.depth.step ** 2).toBeGreaterThan(1_000_000);
    expect(low).toBeGreaterThan(-15);
    expect(high).toBeLessThan(1);
  });

  it("水深の格子と海面の場で、陸と海の区別が合う（向きや原点の取り違えを見つける）", () => {
    const g = site.meta.depth;
    let same = 0, all = 0;
    for (let r = 5; r < g.rows; r += 20) for (let c = 5; c < g.cols; c += 20) {
      const x = g.x0 + (c + 0.5) * g.step, z = g.z0 + (r + 0.5) * g.step, d = shoreDistanceAt(drawing.sea, site.meta.sea, x, z), k = site.kind[r * g.cols + c];
      if (Math.abs(d) < 4 || k === SeaKind.unmeasured) continue; // 岸のきわは、升の大きさの違いでずれる
      all++;
      if (d > 0 === (k !== SeaKind.land)) same++;
    }
    expect(all).toBeGreaterThan(2000);
    expect(same / all).toBeGreaterThan(0.99);
  });

  it("測量日から数えた日数が出る", () => {
    expect(daysSince(site.meta.survey.sea, new Date(2026, 11, 23))).toBe(431);
  });
});

describe("区画と実測の水深", () => {
  it("陸の上に出ず、測っていない所は区画の 2% まで", () => {
    for (const z of ZONES) {
      const cells = cellsIn(z.poly, field.grid), land = cells.filter((i) => field.kind[i] === SeaKind.land);
      expect([z.id, land.length]).toEqual([z.id, 0]);
      expect(zoneStats(field, z).unmeasured, z.id).toBeLessThan(0.02);
    }
  });

  it("互いに重ならない", () => {
    const owner = new Map<number, string>();
    for (const z of ZONES) for (const i of cellsIn(z.poly, field.grid)) {
      expect(owner.get(i), `${z.id} の升`).toBeUndefined();
      owner.set(i, z.id);
    }
  });

  it("断面の初めの位置は、途切れずに測った所を通る", () => {
    for (const z of ZONES) {
      const p = sampleProfile(field, ...zoneAxis(z));
      expect([z.id, p.filter((q) => q.kind !== "measured").length]).toEqual([z.id, 0]);
      expect(extremesOf(p)!.shallowest.depth).toBeGreaterThan(0);
    }
  });

  it("実測の特徴が、区画の集計に出る（東の岸壁の前と東防波堤の内側は浅く、東の泊地は深い）", () => {
    const of = (id: string) => zoneStats(field, ZONES.find((z) => z.id === id)!);
    expect(of("z-east").shallow).toBeLessThan(2);
    expect(of("z-deposit").shallow).toBeLessThan(1.5);
    expect(of("z-eastbasin").mean).toBeGreaterThan(4.5);
    expect(of("z-ground").mean).toBeGreaterThan(7);
  });
});

describe("航跡と実測の水深", () => {
  it("陸を横切らず、測った範囲では水深 1.5m 以上の所を通る", () => {
    for (const b of BOATS) for (const [x, z] of b.track) {
      const s = sampleAt(field, x, z), where = `${b.name} (${x.toFixed(0)}, ${z.toFixed(0)})`;
      expect(s.kind, where).not.toBe("land");
      if (s.kind === "measured") expect(s.depth, where).toBeGreaterThanOrEqual(1.5);
      // 水深の格子は北の船だまりを覆っていないので、海面の場でも岸から離れていることを見る
      if (Math.abs(x) < 820 && Math.abs(z) < 820) expect(shoreDistanceAt(drawing.sea, site.meta.sea, x, z), where).toBeGreaterThan(8);
    }
  });

  it("浮き消波堤を横切らない（海面に浮いているので、水深だけでは分からない）", () => {
    for (const b of BOATS) for (const [x, z] of b.track) expect(segmentDistance(x, z, ...FLOATING), b.name).toBeGreaterThan(20);
  });

  it("港の中から出て、測った範囲の外の沖まで続く", () => {
    for (const b of BOATS) {
      expect(b.track[0][1], b.name).toBeLessThan(0);
      expect(b.track.at(-1)![1], b.name).toBeGreaterThan(850);
    }
  });
});
