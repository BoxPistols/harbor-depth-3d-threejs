import { describe, expect, it } from "vitest";
import { depthAt, gridToWorld, heightOf, makeHarborDepth, sampleProfile, worldToGrid } from "./depth";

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
