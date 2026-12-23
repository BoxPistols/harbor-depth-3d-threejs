import { describe, expect, it } from "vitest";
import { areaOf, cellsIn, centerOf, chord, edgeDistance, inside, longDirection } from "./polygon";
import type { Pt } from "./types";

const rect = (x0: number, z0: number, x1: number, z1: number): Pt[] => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
/** 横棒 60×10 と縦棒 10×60 をつないだ L 字。重心は形の外に出る */
const L: Pt[] = [[0, 0], [60, 0], [60, 10], [10, 10], [10, 60], [0, 60]];
const turn = (poly: Pt[], deg: number): Pt[] => {
  const c = Math.cos((deg * Math.PI) / 180), s = Math.sin((deg * Math.PI) / 180);
  return poly.map(([x, z]) => [x * c - z * s, x * s + z * c]);
};

describe("多角形", () => {
  it("面積は、頂点の回る向きによらない", () => {
    expect(areaOf(rect(-3, 2, 7, 6))).toBe(40);
    expect(areaOf([...L].reverse())).toBe(60 * 10 + 10 * 50);
  });

  it("点の内外を、へこんだ形でも見分ける", () => {
    expect(inside(L, 5, 55)).toBe(true);
    expect(inside(L, 30, 30)).toBe(false);
    expect(inside(L, -1, 5)).toBe(false);
  });

  it("辺までの距離は、内側でも外側でも正", () => {
    expect(edgeDistance(rect(0, 0, 10, 10), 5, 3)).toBe(3);
    expect(edgeDistance(rect(0, 0, 10, 10), 13, 14)).toBe(5); // 角まで
  });

  it("中心は、四角では重心、重心が外に出る形では中のいちばん広い所", () => {
    expect(centerOf(rect(10, 20, 30, 50))).toEqual([20, 35]);
    const [x, z] = centerOf(L);
    expect(inside(L, x, z)).toBe(true);
    expect(edgeDistance(L, x, z)).toBeGreaterThan(4.9); // 幅 10 の棒の真ん中（角の付け根では 5 を超える）
  });

  it("長い方向は、傾けた形でも当たり、東（または南）向きにそろう", () => {
    const at = (deg: number) => { const [x, z] = longDirection(turn(rect(-50, -10, 50, 10), deg)); return (Math.atan2(z, x) * 180) / Math.PI; };
    expect(at(0)).toBeCloseTo(0);
    expect(at(30)).toBeCloseTo(30);
    expect(at(-40)).toBeCloseTo(-40);
    expect(at(150)).toBeCloseTo(-30);
    expect(at(80)).toBeCloseTo(80);
    expect(at(-80)).toBeCloseTo(100); // 真南に近い形は、上（北）から下（南）へ
  });

  it("中を通る線は、点のある側の区間だけを返す", () => {
    expect(chord(rect(0, 0, 10, 4), [2, 1], [1, 0])).toEqual([[0, 1], [10, 1]]);
    // L 字の横棒から南へ引くと、縦棒には届かない
    expect(chord(L, [30, 5], [0, 1])).toEqual([[30, 0], [30, 10]]);
    expect(() => chord(L, [30, 30], [1, 0])).toThrow(RangeError);
  });

  it("升への塗りは、升の中心の内外と一致し、格子の外は切り捨てる", () => {
    const g = { cols: 40, rows: 30, step: 2, x0: -10, z0: -5 };
    for (const poly of [turn(L, 25), turn(rect(-20, -20, 30, 18), 12)]) {
      const expected: number[] = [];
      for (let r = 0; r < g.rows; r++) for (let c = 0; c < g.cols; c++) if (inside(poly, g.x0 + (c + 0.5) * 2, g.z0 + (r + 0.5) * 2)) expected.push(r * g.cols + c);
      expect(expected.length).toBeGreaterThan(50);
      expect([...cellsIn(poly, g)]).toEqual(expected);
    }
  });
});
