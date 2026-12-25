import { describe, expect, it } from "vitest";
import { MIN_RATIO, Pace } from "./pace";

/** 密度から1コマの時間を決める端末で、framesコマ描く */
function run(start: number, frames: number, frameMs: (ratio: number) => number, base = start): number {
  const pace = new Pace(start, base);
  for (let i = 0; i < frames; i++) pace.push(frameMs(pace.ratio));
  return pace.ratio;
}

describe("画素の密度の調整", () => {
  it("追いついている端末では変えない", () => { expect(run(1.25, 2000, () => 16.7)).toBe(1.25); });
  it("画素が多くて遅い端末では、追いつく所まで下げる", () => {
    const heavy = run(1.5, 2000, (r) => Math.max(16.7, 30 * r * r));
    expect(heavy).toBeLessThan(1.5);
    expect(30 * heavy * heavy).toBeLessThan(40);
    expect(run(1.5, 2000, (r) => 200 * r * r)).toBe(MIN_RATIO);
  });
  it("端末が描く回数を30回に抑えているだけなら、元の密度のままにする", () => { expect(run(1.25, 2000, () => 33.3)).toBe(1.25); });
  it("細かく描き始めた端末が少し遅いときは、ふだんの密度で止まり、それより粗くしない", () => {
    expect(run(1.58, 2000, (r) => Math.max(16.7, (20 * r * r) / 1.25 ** 2), 1.25)).toBe(1.25);
    expect(run(1.58, 2000, () => 33.3, 1.25)).toBe(1.58); // 描く回数を抑えているだけの端末
  });
  it("ふだんの密度との差が小さくても、遅い端末では追いつく所まで下げる", () => {
    expect(run(1.29, 2000, (r) => (40 * r * r) / 1.25 ** 2, 1.25)).toBeLessThan(1);
  });
});
