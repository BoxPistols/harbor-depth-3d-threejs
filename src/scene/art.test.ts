import { describe, expect, it } from "vitest";
import { METERS_PER_UNIT, SIZE } from "./depth";
import { halfSwath, revealAt, surveyLines, surveyPosition } from "./art";

describe("測深のスキャン", () => {
  it("音波の幅は水深に比例し、陸と0mでは0", () => {
    // 片側60度なので、幅の半分は水深×tan60°
    expect(halfSwath(10) * METERS_PER_UNIT).toBeCloseTo(10 * Math.sqrt(3), 6);
    expect(halfSwath(20)).toBeCloseTo(halfSwath(10) * 2, 6);
    expect(halfSwath(NaN)).toBe(0);
    expect(halfSwath(0)).toBe(0);
  });

  it("測線は港の端から端まで等間隔に並ぶ", () => {
    const lines = surveyLines(0.5);
    expect(lines).toHaveLength(SIZE / 0.5);
    expect(lines[0]).toBeCloseTo(-SIZE / 2 + 0.25);
    expect(lines.at(-1)).toBeCloseTo(SIZE / 2 - 0.25);
  });

  it("船は測線を往復する（偶数番目は南から北、奇数番目は北から南）", () => {
    const lines = surveyLines(0.5);
    const L = lines.length;
    expect(surveyPosition(0, lines)).toEqual({ x: lines[0], z: -SIZE / 2 });
    expect(surveyPosition(0.5 / L, lines).z).toBeCloseTo(0);
    expect(surveyPosition(1.25 / L, lines)).toEqual({ x: lines[1], z: SIZE / 2 - SIZE * 0.25 });
  });

  it("点は最初に音波が届いた測線で現れ、どの測線からも届かない点は現れない", () => {
    const lines = surveyLines(0.5);
    const L = lines.length;
    // 1本目の測線の真下、南の端：最初に現れる
    expect(revealAt(lines[0], -SIZE / 2, 10, lines)).toBeCloseTo(0);
    // 測線の間でも、深い所（26mで幅の半分は約0.375）は1本目から届き、1本目の時刻で現れる
    expect(revealAt(lines[0] + 0.3, 0, 26, lines)).toBeCloseTo(0.5 / L);
    // 2本目の測線の真下は、北から南へ戻る途中（中ほど）で現れる
    expect(revealAt(lines[1], 0, 26, lines)).toBeCloseTo(1.5 / L);
    // 浅い所は幅が狭く、測線の間の点には届かない
    expect(revealAt((lines[0] + lines[1]) / 2, 0, 3, lines)).toBe(2);
    expect(revealAt(0, 0, NaN, lines)).toBe(2);
  });
});
