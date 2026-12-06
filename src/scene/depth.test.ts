import { describe, expect, it } from "vitest";
import { depthAt, gridToWorld, harborDepthAt, heightOf, makeHarborDepth, sampleProfile, shoreAt, worldToGrid } from "./depth";

describe("makeHarborDepth", () => {
  it("n×nの値を返し、陸はNaN・水域は0.5m以上", () => {
    const n = 64, d = makeHarborDepth(n);
    expect(d.length).toBe(n * n);
    const water = [...d].filter((v) => !Number.isNaN(v));
    expect(water.length).toBeGreaterThan(n * n * 0.5);
    expect(water.length).toBeLessThan(n * n);
    expect(Math.min(...water)).toBeGreaterThanOrEqual(0.5);
  });
  it("同じnなら同じ値（誰が開いても同じ地形）", () => {
    expect(makeHarborDepth(32)).toEqual(makeHarborDepth(32));
  });
  it("2未満や整数でない格子は例外", () => {
    expect(() => makeHarborDepth(1)).toThrow(RangeError);
    expect(() => makeHarborDepth(2.5)).toThrow(RangeError);
  });
});

describe("depthAt", () => {
  const n = 3, d = new Float32Array([0, 10, 20, 0, 10, 20, 0, 10, 20]);
  it("格子点ではその値、間では補間した値", () => {
    expect(depthAt(d, n, 1, 1)).toBe(10);
    expect(depthAt(d, n, 1.5, 0)).toBe(15);
  });
  it("範囲外は端に寄せる", () => {
    expect(depthAt(d, n, -5, 0)).toBe(0);
    expect(depthAt(d, n, 9, 9)).toBe(20);
  });
});

describe("座標の変換", () => {
  it("3D→格子→3Dで元に戻る", () => {
    const { gx, gz } = worldToGrid(1.25, -3, 101);
    const w = gridToWorld(gx, gz, 101);
    expect(w.x).toBeCloseTo(1.25);
    expect(w.z).toBeCloseTo(-3);
  });
  it("陸の高さは水面より上", () => {
    expect(heightOf(NaN, 6)).toBeGreaterThan(0);
    expect(heightOf(10, 6)).toBeCloseTo(-0.6);
  });
});

describe("sampleProfile", () => {
  it("指定した数を、始点0mから終点の距離まで並べる", () => {
    const n = 64, d = makeHarborDepth(n);
    const p = sampleProfile(d, n, { x: -4, z: -4 }, { x: 4, z: -4 }, 50);
    expect(p).toHaveLength(50);
    expect(p[0].distance).toBe(0);
    expect(p[49].distance).toBeCloseTo(8 * 120);
  });
});

describe("harborDepthAt（測深の範囲の外まで続く水深）", () => {
  it("範囲の中は、格子の水深と同じ値になる", () => {
    const n = 32, d = makeHarborDepth(n);
    for (let iz = 0; iz < n; iz++) {
      // 格子は32bitの小数で持つので、同じ精度に丸めて比べる
      for (let ix = 0; ix < n; ix++) expect(Math.fround(harborDepthAt(ix / (n - 1), iz / (n - 1)))).toBe(d[iz * n + ix]);
    }
  });

  it("範囲の端で、海岸線と水深がつながる", () => {
    const e = 1e-6;
    expect(shoreAt(-e)).toBeCloseTo(shoreAt(0), 4);
    expect(shoreAt(1 + e)).toBeCloseTo(shoreAt(1), 4);
    for (const z of [0.1, 0.4, 0.7]) {
      expect(harborDepthAt(-e, z)).toBeCloseTo(harborDepthAt(0, z), 2);
      expect(harborDepthAt(1 + e, z)).toBeCloseTo(harborDepthAt(1, z), 2);
    }
    for (const x of [0.2, 0.5, 0.8]) expect(harborDepthAt(x, -e)).toBeCloseTo(harborDepthAt(x, 0), 2);
  });

  it("範囲の外は、沖が深い海、奥が陸で、東西の岸が沖へ回り込む（湾になる）", () => {
    expect(harborDepthAt(0.5, -1)).toBeGreaterThan(20);
    expect(harborDepthAt(0.5, 1.5)).toBeNaN();
    // 範囲の中の海岸線（z=0.8前後）より沖の位置でも、東西の端は陸になる
    expect(harborDepthAt(-1.4, 0.2)).toBeNaN();
    expect(harborDepthAt(2.4, 0.2)).toBeNaN();
    expect(harborDepthAt(0.5, 0.2)).toBeGreaterThan(0);
  });
});
