import { describe, expect, it } from "vitest";
import { displacement, momentMagnitude, okada85 } from "./okada";
import { NOTO_FAULTS, applySoundings, decodeTerrain, emergedArea, parseSoundingsCsv, toKm, upliftGrid, type Terrain } from "./noto";
import fixture from "./okada.fixture.json";

describe("okada85", () => {
  // Python版（cutde の三角形の転位と 1e-15 まで一致を確認済み）が出した値と照合する
  it.each(fixture.map((c, i) => [i, c] as const))("Python版と一致する（場合%i）", (_, c) => {
    c.pts.forEach(([e, n], k) => {
      const u = okada85(e, n, c.p);
      expect(u.e).toBeCloseTo(c.u[k][0], 8);
      expect(u.n).toBeCloseTo(c.u[k][1], 8);
      expect(u.z).toBeCloseTo(c.u[k][2], 8);
    });
  });

  it("逆断層の真上は隆起し、遠くでは変位がほぼ0", () => {
    const f = { depth: 5, strike: 0, dip: 45, length: 10, width: 6, rake: 90, slip: 1 };
    expect(okada85(-2, 0, f).z).toBeGreaterThan(0.1);
    expect(Math.abs(okada85(300, 300, f).z)).toBeLessThan(1e-3);
  });
});

describe("能登のモデル", () => {
  it("鹿磯漁港の付近で約4m隆起する（国土地理院の暫定値：輪島市西部で最大約4m）", () => {
    const { e, n } = toKm(136.727, 37.29);
    expect(displacement(e, n, NOTO_FAULTS).z).toBeCloseTo(4.01, 1);
  });

  it("規模はM7台後半", () => {
    expect(momentMagnitude(NOTO_FAULTS)).toBeGreaterThan(7.4);
    expect(momentMagnitude(NOTO_FAULTS)).toBeLessThan(7.9);
  });

  const tiny = (): Terrain => {
    const j = { name: "t", bbox: { west: 136.72, east: 136.73, south: 37.28, north: 37.29 }, n: 3, widthM: 880, heightM: 1110, scale: 0.1,
      elevation: btoa(String.fromCharCode(...new Uint8Array(new Int16Array([10, 20, 30, -5, -10, -20, -30, -40, -50]).buffer))) };
    return decodeTerrain(j);
  };

  it("地形を読み、隆起で海から陸になった面積を数える", () => {
    const t = tiny();
    expect(Array.from(t.elevation).map((v) => +v.toFixed(1))).toEqual([1, 2, 3, -0.5, -1, -2, -3, -4, -5]);
    const up = upliftGrid(t);
    expect(up[4]).toBeGreaterThan(3);
    const cell = (880 / 2) * (1110 / 2);
    // 浅い所（-0.5〜-3m）は約4mの隆起で陸になる。-4m・-5m はならない
    expect(emergedArea(t, up) / cell).toBe(4);
    expect(emergedArea(t, up, 0)).toBe(0);
  });

  it("格子の点の数と中身の長さが合わない地形は読まない", () => {
    const j = { name: "t", bbox: { west: 0, east: 1, south: 0, north: 1 }, n: 3, widthM: 1, heightM: 1, scale: 0.1,
      elevation: btoa(String.fromCharCode(...new Uint8Array(new Int16Array([1, 2, 3, 4]).buffer))) };
    expect(() => decodeTerrain(j)).toThrow(/長さが合いません/);
  });

  it("CSVの測深で海底を置き換え、陸は変えない", () => {
    const pts = parseSoundingsCsv("lon,lat,depth\n136.73,37.28,12\nbad\n136.72,37.29,-3");
    expect(pts).toEqual([{ lon: 136.73, lat: 37.28, z: -12 }, { lon: 136.72, lat: 37.29, z: -3 }]);
    const t = tiny();
    expect(applySoundings(t, pts, 100)).toBe(2);
    expect(t.elevation[8]).toBeCloseTo(-12);
    expect(t.measured[8]).toBe(1);
    expect(t.elevation[0]).toBeCloseTo(1); // 陸の点は測深で上書きしない
  });
});
