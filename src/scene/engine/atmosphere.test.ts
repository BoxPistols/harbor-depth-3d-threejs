import { describe, expect, it } from "vitest";
import { computeAir, dustFor, greyFor, SKY_TABLE, sunDirection, sunThrough } from "./atmosphere";
import type { Rgb } from "./tone";
import type { Weather } from "./types";

const DAY: Weather = { sun: 50, azimuth: 142, cover: 0.2, haze: 0.3, wind: 5 }, EVENING: Weather = { ...DAY, sun: 6, azimuth: 248 };
const mean = ([r, g, b]: Rgb) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const { width, height } = SKY_TABLE;
/** 空の表から1か所を読む。u は太陽からの方位の差、v は仰角（どちらも 0〜1） */
const at = (sky: Float32Array, u: number, v: number): Rgb => {
  const i = (Math.round(v * (height - 1)) * width + Math.round(u * (width - 1))) * 3;
  return [sky[i], sky[i + 1], sky[i + 2]];
};

describe("空と日差し", () => {
  const day = computeAir(DAY), evening = computeAir(EVENING);

  it("昼は、反射率 0.18 の水平な面が 0.22〜0.28 の明るさになる", () => {
    const grey = 0.18 * (mean(day.sun) * Math.sin(50 * Math.PI / 180) / Math.PI + mean(day.ambient));
    expect(grey).toBeGreaterThan(0.22);
    expect(grey).toBeLessThan(0.28);
  });

  it("晴れた昼は、地面を照らす光の7〜9割が太陽から来る", () => {
    const direct = mean(day.sun) * Math.sin(50 * Math.PI / 180), share = direct / (direct + mean(day.ambient) * Math.PI);
    expect(share).toBeGreaterThan(0.7);
    expect(share).toBeLessThan(0.9);
  });

  it("昼の真上の空は青く、地平線の近くは真上より明るく白い", () => {
    const zenith = at(day.sky, 0.7, 1), horizon = at(day.sky, 0.7, 0.05);
    expect(zenith[2] / zenith[0]).toBeGreaterThan(2);
    expect(mean(horizon)).toBeGreaterThan(mean(zenith) * 1.5);
    expect(horizon[2] / horizon[0]).toBeLessThan(zenith[2] / zenith[0]);
  });

  it("夕方の日差しは赤く、太陽の側の空は反対側より明るい", () => {
    expect(evening.sun[0]).toBeGreaterThan(evening.sun[1]);
    expect(evening.sun[1]).toBeGreaterThan(evening.sun[2] * 1.5);
    expect(evening.sun[0] / evening.sun[2]).toBeGreaterThan(day.sun[0] / day.sun[2] * 2);
    expect(mean(at(evening.sky, 0, 0.3))).toBeGreaterThan(mean(at(evening.sky, 1, 0.3)) * 2);
  });

  it("もやが濃いほど、遠くが早くかすみ、日差しは弱い", () => {
    const clear = computeAir({ ...DAY, haze: 0 }), hazy = computeAir({ ...DAY, haze: 1 });
    expect(hazy.loss[1]).toBeGreaterThan(clear.loss[1] * 2);
    expect(mean(sunThrough(0, 0.7, dustFor(1)))).toBeLessThan(mean(sunThrough(0, 0.7, dustFor(0))));
  });

  it("沈んだ後は日差しが無く、値に数でない物が混じらない", () => {
    for (const sun of [-8, -2, 0, 0.5, 3, 30, 89, 90]) {
      const air = computeAir({ ...DAY, sun });
      expect(air.sky.every((v) => Number.isFinite(v) && v >= 0)).toBe(true);
      expect([...air.sun, ...air.ambient, air.exposure].every((v) => Number.isFinite(v) && v >= 0)).toBe(true);
      if (sun < -1) expect(air.sun).toEqual([0, 0, 0]);
    }
  });

  it("太陽が高いほど、目標の明るさは暗くならない", () => {
    for (let sun = -10; sun < 90; sun += 2) expect(greyFor(sun + 2)).toBeGreaterThanOrEqual(greyFor(sun));
  });

  it("方角 142 度・高さ 50 度の太陽は、南東（x が正、z が正）の上にある", () => {
    const [x, y, z] = sunDirection(DAY);
    expect(x).toBeCloseTo(0.396, 2);
    expect(y).toBeCloseTo(0.766, 2);
    expect(z).toBeCloseTo(0.507, 2);
  });
});
