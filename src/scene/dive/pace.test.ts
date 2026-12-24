import { describe, expect, it } from "vitest";
import { MIN_RATIO, Pace } from "./pace";

/** 密度から1コマの時間を決める端末で、framesコマ描く */
function run(start: number, frames: number, frameMs: (ratio: number) => number): number {
  const pace = new Pace(start);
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
});
