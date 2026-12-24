import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { paintFor, toneInverse, toneMap, TONE_GLSL, type Rgb } from "./tone";

const STEPS = [0, 0.004, 0.02, 0.05, 0.1, 0.25, 0.5, 0.74, 0.77, 0.9, 0.98];
const COLOURS: Rgb[] = STEPS.flatMap((r) => STEPS.flatMap((g) => STEPS.map((b): Rgb => [r, g, b])));

describe("トーンマップ", () => {
  it("画面の色に逆をかけてから通すと、もとの色に戻る（いちばん大きい成分が 0.76 まで）", () => {
    for (const color of COLOURS.filter((c) => Math.max(...c) < 0.76)) {
      const back = toneMap(toneInverse(color));
      back.forEach((v, i) => expect(v).toBeCloseTo(color[i], 9));
    }
  });

  it("HDR の色を通してから逆をかけると、もとの HDR の色に戻る", () => {
    for (const color of COLOURS.map((c): Rgb => [c[0] * 4, c[1] * 4, c[2] * 4])) {
      const back = toneInverse(toneMap(color));
      back.forEach((v, i) => expect(v).toBeCloseTo(color[i], 6));
    }
  });

  it("変換では出せない、明るくて鮮やかな色でも、負の値を返さず、近い色になる", () => {
    for (const color of COLOURS) {
      const paint = toneInverse(color), back = toneMap(paint);
      expect(Math.min(...paint)).toBeGreaterThanOrEqual(0);
      back.forEach((v, i) => expect(Math.abs(v - color[i])).toBeLessThan(0.28));
    }
  });

  it("Three.js の NeutralToneMapping（露出1）と同じ式", () => {
    // Three.js の GLSL を、そのまま JavaScript に置き換えたもの
    const theirs = (c: Rgb): Rgb => {
      const start = 0.8 - 0.04, x = Math.min(...c), offset = x < 0.08 ? x - 6.25 * x * x : 0.04, s = c.map((v) => v - offset);
      const peak = Math.max(...s);
      if (peak < start) return s as Rgb;
      const d = 1 - start, next = 1 - d * d / (peak + d - start), g = 1 - 1 / (0.15 * (peak - next) + 1);
      return s.map((v) => v * next / peak * (1 - g) + next * g) as Rgb;
    };
    for (const c of [[0.2, 0.3, 0.05], [0.9, 1.4, 3], [40, 12, 0.3], [0, 0, 0]] as Rgb[]) {
      toneMap(c).forEach((v, i) => expect(v).toBeCloseTo(theirs(c)[i], 10));
    }
    expect(THREE.ShaderChunk.tonemapping_pars_fragment).toContain("vec3 NeutralToneMapping( vec3 color )");
  });

  it("どんなに明るくても 0〜1 に収まり、明るいほど暗くはならない", () => {
    let before = 0;
    for (const v of [0.01, 0.1, 0.5, 1, 2, 8, 60, 2000]) {
      const [r, g, b] = toneMap([v, v * 0.6, v * 0.2]);
      for (const c of [r, g, b]) expect(c >= 0 && c <= 1).toBe(true);
      expect(r).toBeGreaterThanOrEqual(before);
      before = r;
    }
  });

  it("1 を渡しても無限大にならない", () => {
    expect(toneInverse([1, 1, 1]).every(Number.isFinite)).toBe(true);
  });

  it("paintFor は元の色を変えず、塗る色を返す", () => {
    const color = new THREE.Color(0.1, 0.4, 0.6), paint = paintFor(color);
    expect(color.r).toBe(0.1);
    toneMap([paint.r, paint.g, paint.b]).forEach((v, i) => expect(v).toBeCloseTo([0.1, 0.4, 0.6][i], 6));
  });

  it("GLSL の数字は TS と同じ定数から作り、整数の書き方が混じらない（GLSL では型の違いで落ちる）", () => {
    expect(TONE_GLSL).toContain("0.76");
    expect(TONE_GLSL).not.toMatch(/undefined|NaN|[^.\d\w]\d+[\s;,)](?![\d.])/);
  });
});
