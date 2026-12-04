// 段階4・6：法線の式が正しいことを、数値で確かめる
import { describe, expect, it } from "vitest";
import { WAVES, finiteSlope, gerstner, gerstnerNormalByCross, normalFromSlope, sineHeight, sineSlope } from "./waves";

const angle = (a: number[], b: number[]) => Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]))) * 180 / Math.PI;
const points = [[0, 0], [1.3, -2.1], [-3.7, 0.4], [2.2, 4.8]] as const;

describe("sin波の法線（段階4）", () => {
  it("解析的微分の傾きは、細かい差分法の傾きとほぼ一致する", () => {
    for (const [x, z] of points) {
      const t = 1.7;
      const exact = sineSlope(WAVES, x, z, t);
      const approx = finiteSlope((a, b) => sineHeight(WAVES, a, b, t), x, z, 1e-4);
      expect(approx[0]).toBeCloseTo(exact[0], 5);
      expect(approx[1]).toBeCloseTo(exact[1], 5);
    }
  });

  it("差分法のずらし幅を大きくすると、細かい波の傾きを取りこぼして法線がずれる", () => {
    const t = 0.4;
    const worst = (e: number) => Math.max(...points.map(([x, z]) =>
      angle(normalFromSlope(sineSlope(WAVES, x, z, t)), normalFromSlope(finiteSlope((a, b) => sineHeight(WAVES, a, b, t), x, z, e))),
    ));
    expect(worst(0.01)).toBeLessThan(0.1); // 0.1度未満
    expect(worst(0.5)).toBeGreaterThan(1); // 1度を超えてずれる
  });
});

it("波の向きに (0, 0) を渡すと、NaN を広げずに止まる", () => {
  expect(() => sineHeight([{ dir: [0, 0], wavelength: 2, amp: 0.1 }], 0, 0, 0)).toThrow();
});

describe("Gerstner波の法線（段階6）", () => {
  it("波が1本なら、式の法線は位置の偏微分の外積と一致する", () => {
    const one = [WAVES[0]];
    for (const [x, z] of points) {
      const a = gerstner(one, x, z, 2.3, 0.8).normal;
      const b = gerstnerNormalByCross(one, x, z, 2.3, 0.8);
      expect(angle(a, b)).toBeLessThan(0.01);
    }
  });

  it("波を重ねると式の法線は近似になる。尖りを強くするほど差が開く", () => {
    const worst = (steep: number) => Math.max(...points.map(([x, z]) =>
      angle(gerstner(WAVES, x, z, 2.3, steep).normal, gerstnerNormalByCross(WAVES, x, z, 2.3, steep)),
    ));
    expect(worst(0)).toBeLessThan(0.01); // 尖りなし＝sin波と同じなので一致
    expect(worst(0.5)).toBeLessThan(5);
    expect(worst(0.9)).toBeGreaterThan(worst(0.5));
  });

  it("尖りを1以下にすると、波が裏返らない（法線がいつも上を向く）", () => {
    for (let x = -5; x <= 5; x += 0.25) {
      for (let z = -5; z <= 5; z += 0.25) {
        expect(gerstner(WAVES, x, z, 0.9, 1).normal[1]).toBeGreaterThan(0);
      }
    }
  });
});
