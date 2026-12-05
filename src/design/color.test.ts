import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { toLinearRgb } from "./color";
import { threeColor } from "./three";
import { depth, mark, scene } from "./tokens";

describe("色の変換", () => {
  it("16進は Three.js が文字列から作る色と同じになり、color.ts の変換とも合う", () => {
    for (const hex of [...Object.values(mark).map((m) => m.light), ...depth.ramp, depth.land, scene.fog, "#fff"]) {
      const theirs = new THREE.Color(hex), ours = toLinearRgb(hex);
      expect(threeColor(hex).equals(theirs)).toBe(true);
      expect(ours.r).toBeCloseTo(theirs.r, 6);
      expect(ours.g).toBeCloseTo(theirs.g, 6);
      expect(ours.b).toBeCloseTo(theirs.b, 6);
    }
  });

  it("oklch から作った THREE.Color は、同じ色の16進から作ったものとほぼ同じ", () => {
    const fromOklch = threeColor("oklch(0.627955 0.257683 29.2339)"), fromHex = new THREE.Color("#ff0000");
    expect(fromOklch.r).toBeCloseTo(fromHex.r, 3);
    expect(fromOklch.g).toBeCloseTo(fromHex.g, 3);
  });

  it("oklch の赤・白・黒が sRGB の値になる", () => {
    const red = toLinearRgb("oklch(0.627955 0.257683 29.2339)");
    expect(red.r).toBeCloseTo(1, 3);
    expect(red.g).toBeCloseTo(0, 3);
    expect(red.b).toBeCloseTo(0, 3);
    const white = toLinearRgb("oklch(100% 0 0)");
    expect([white.r, white.g, white.b].map((v) => Math.round(v * 1000) / 1000)).toEqual([1, 1, 1]);
    const black = toLinearRgb("oklch(0 0 0 / 0.5)");
    expect([black.r, black.g, black.b]).toEqual([0, 0, 0]);
  });

  it("読めない書き方は例外にする（黙って黒にしない）", () => {
    expect(() => toLinearRgb("rgb(1 2 3)")).toThrow();
  });
});
