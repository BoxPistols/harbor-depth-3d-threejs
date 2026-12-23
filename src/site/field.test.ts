import { describe, expect, it } from "vitest";
import { BASE_RATE, FILL_TOP, createField, extremesOf, findSpots, futureHeight, heightAt, rateField, sampleAt, sampleProfile, shoreDistanceAt, valueAt } from "./field";
import { fakeSite } from "./fixtures";
import { SeaKind, type Pt } from "./types";

const { measured, land, unmeasured, filled } = SeaKind;
const rect = (x0: number, z0: number, x1: number, z1: number): Pt[] => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];

describe("点の水深", () => {
  it("升の中心では升の値、あいだは双線形で、傾いた平面を正確に再現する", () => {
    const plane = (x: number, z: number) => -4 + 0.25 * x - 0.5 * z, f = createField(fakeSite(6, 5, plane), []);
    expect(heightAt(f, 2.5, 1.5)).toBeCloseTo(plane(2.5, 1.5), 6);
    expect(heightAt(f, 3.2, 2.9)).toBeCloseTo(plane(3.2, 2.9), 6);
    expect(sampleAt(f, 3.2, 2.9)).toEqual({ kind: "measured", depth: expect.closeTo(-plane(3.2, 2.9), 6) });
  });

  it("4つの升のあいだは、重みつきの平均になる", () => {
    const f = createField(fakeSite(2, 2, (x, z) => (x > 1 && z > 1 ? -8 : 0)), []);
    expect(heightAt(f, 1, 1)).toBe(-2);
    expect(heightAt(f, 1.25, 1.25)).toBeCloseTo(-8 * 0.75 * 0.75, 6);
  });

  it("格子の外は、描く高さは縁の値、判定は未計測", () => {
    const f = createField(fakeSite(4, 4, (x) => -x), []);
    expect(heightAt(f, 99, 2)).toBe(-3.5);
    expect(sampleAt(f, 99, 2)).toEqual({ kind: "unmeasured", estimate: null });
    expect(sampleAt(f, 2, -0.1)).toEqual({ kind: "unmeasured", estimate: null });
  });

  it("陸・未計測・補った升を区別し、測った水深に、測っていない升の値を混ぜない", () => {
    // 西から：測った -3、補った -5、測っていない -9（描くための値）、陸 +2
    const kinds = [measured, measured, filled, unmeasured, land], heights = [-3, -3, -5, -9, 2];
    const f = createField(fakeSite(5, 3, (x) => heights[Math.floor(x)], (x) => kinds[Math.floor(x)]), []);
    expect(sampleAt(f, 1.9, 1.5)).toEqual({ kind: "measured", depth: 3 }); // となりの補った升に近づいても 3m のまま
    expect(sampleAt(f, 2.1, 1.5)).toEqual({ kind: "unmeasured", estimate: expect.closeTo(3 * 0.4 + 5 * 0.6, 5) }); // 見込みは、測った升と補った升だけから
    expect(sampleAt(f, 2.9, 1.5)).toEqual({ kind: "unmeasured", estimate: 5 });
    expect(sampleAt(f, 3.5, 1.5)).toEqual({ kind: "unmeasured", estimate: null });
    expect(sampleAt(f, 4.1, 1.5)).toEqual({ kind: "land" });
  });

  it("岸までの距離は、海が正、陸が負", () => {
    const sea = new Uint8Array(2 * 2 * 4);
    [128, 148, 128, 108].forEach((v, i) => { sea[i * 4] = v; });
    const grid = { cols: 2, rows: 2, step: 2, x0: 0, z0: 0 };
    expect(shoreDistanceAt(sea, grid, 3, 1)).toBe(10);
    expect(shoreDistanceAt(sea, grid, 3, 3)).toBe(-10);
    expect(shoreDistanceAt(sea, grid, 2, 1)).toBe(5);
  });
});

describe("断面", () => {
  const kinds = [measured, measured, measured, land, unmeasured, measured], f = createField(fakeSite(6, 2, (x) => -Math.ceil(x), (x) => kinds[Math.floor(x)]), []);

  it("両端を含み、陸と未計測は種類で分けて、水深は NaN にする", () => {
    const p = sampleProfile(f, [0.5, 1], [5.5, 1], 0, 1);
    expect(p.map((q) => q.kind)).toEqual(["measured", "measured", "measured", "land", "unmeasured", "measured"]);
    expect(p.map((q) => q.distance)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(p.map((q) => q.depth)).toEqual([1, 2, 3, NaN, NaN, 6]);
    expect(p[2]).toMatchObject({ x: 2.5, z: 1 });
  });

  it("間隔は、指定より粗くならない", () => {
    const p = sampleProfile(f, [0, 0], [3, 0], 0, 2);
    expect(p.map((q) => q.distance)).toEqual([0, 1.5, 3]);
    expect(sampleProfile(f, [1, 1], [1, 1])).toHaveLength(2); // 長さ 0 でも落ちない
  });

  it("いちばん浅い点と深い点は、測った所だけから選ぶ", () => {
    const e = extremesOf(sampleProfile(f, [0.5, 1], [5.5, 1], 0, 1))!;
    expect([e.shallowest.distance, e.shallowest.depth, e.deepest.distance, e.deepest.depth]).toEqual([0, 1, 5, 6]);
    expect(extremesOf(sampleProfile(f, [3.2, 1], [4.8, 1], 0, 0.4))).toBeNull();
  });
});

describe("堆積", () => {
  it("年数ぶん浅くなり、海面の近くで止まる。もともと浅い所は変えない", () => {
    expect(futureHeight(-5, 0.2, 3)).toBeCloseTo(-4.4);
    expect(futureHeight(-1, 0.2, 10)).toBe(FILL_TOP);
    expect(futureHeight(-0.1, 0.2, 10)).toBe(-0.1);
    expect(futureHeight(1.2, 0.2, 10)).toBe(1.2);
  });

  it("速さの場は 4m 格子で、区画の中は区画の速さ、離れるほど弱まって外の速さに落ち着く", () => {
    const { grid, values } = rateField([{ poly: rect(100, 100, 180, 160), sedimentPerYear: 0.3 }], { cols: 401, rows: 300, step: 1, x0: 0, z0: 0 });
    expect(grid).toEqual({ cols: 101, rows: 75, step: 4, x0: 0, z0: 0 });
    const at = (x: number) => valueAt({ grid, values }, x, 130);
    expect(at(140)).toBeCloseTo(0.3, 6);
    expect(at(200)).toBeCloseTo(BASE_RATE + (0.3 - BASE_RATE) * Math.exp(-(20 ** 2) / 40 ** 2), 2);
    expect(at(390)).toBeCloseTo(BASE_RATE, 6);
    for (let x = 180; x < 390; x += 4) expect(at(x + 4)).toBeLessThanOrEqual(at(x) + 1e-7);
  });

  it("となり合う区画の境目は段にならず、水深と断面にも同じ速さが効く", () => {
    const areas = [{ poly: rect(0, 0, 40, 40), sedimentPerYear: 0.4 }, { poly: rect(40, 0, 80, 40), sedimentPerYear: 0.1 }];
    const f = createField(fakeSite(80, 40, () => -6), areas);
    expect(heightAt(f, 10, 20, 5)).toBeCloseTo(-4, 5);
    expect(heightAt(f, 70, 20, 5)).toBeCloseTo(-5.5, 5);
    expect(heightAt(f, 40, 20, 5)).toBeCloseTo(-4.75, 5); // 境目は中間
    expect(valueAt(f.rate, 38, 20)).toBeCloseTo((0.4 * 2 + 0.1) / 3, 6); // 境目のとなりの升は、向こう側の速さも混ざる
    expect(sampleAt(f, 10, 20, 5)).toEqual({ kind: "measured", depth: expect.closeTo(4, 5) });
    expect(sampleProfile(f, [10, 20], [70, 20], 5).at(-1)!.depth).toBeCloseTo(5.5, 5);
  });
});

describe("浅い所・深い所", () => {
  // 5m の海底に、広さのある浅瀬2つ（2.0m と 2.5m）、1升だけの外れ値、深みが1つ
  const near = (x: number, z: number, cx: number, cz: number, r: number) => Math.hypot(x - cx, z - cz) < r;
  const site = fakeSite(120, 60, (x, z) => (near(x, z, 20, 20, 8) ? -2 : near(x, z, 90, 40, 8) ? -2.5 : near(x, z, 55, 15, 8) ? -7 : x === 70.5 && z === 10.5 ? -0.2 : -5));
  const f = createField(site, []), all = rect(0, 0, 120, 60);

  it("外れ値を拾わず、離れた所を浅い順に返す", () => {
    const [a, b] = findSpots(f, all, "shallow", { count: 2 });
    expect([a.depth, b.depth]).toEqual([2, 2.5]);
    expect(near(a.x, a.z, 20, 20, 8) && near(b.x, b.z, 90, 40, 8)).toBe(true);
    expect(findSpots(f, all, "shallow", { count: 1, block: 1 })[0]).toMatchObject({ x: 70.5, z: 10.5 }); // 1m 四方で見れば外れ値が出る
  });

  it("区画の縁で数升しか入らない所は、選ばない", () => {
    const strip = createField(fakeSite(60, 20, (x) => (x === 34.5 ? -1 : x > 50 ? -4 : -5)), []);
    expect(findSpots(strip, rect(34, 0, 60, 20), "shallow", { count: 1 })[0].depth).toBe(4);
  });

  it("深い所と、年数を進めた浅い所も探せる", () => {
    const [d] = findSpots(f, all, "deep", { count: 1 });
    expect(d.depth).toBe(7);
    expect(near(d.x, d.z, 55, 15, 8)).toBe(true);
    expect(findSpots(f, all, "shallow", { count: 1, years: 10 })[0].depth).toBeCloseTo(2 - BASE_RATE * 10, 5);
  });
});
