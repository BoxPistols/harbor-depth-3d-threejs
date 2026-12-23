import { describe, expect, it } from "vitest";
import { DOWNWIND, fillSpectrum, rippleSlopes, shrink } from "./waves";

describe("風の波", () => {
  it("風が強いほど波が大きく、値はすべて数になる", () => {
    const n = 64, energy = (wind: number) => {
      const out = new Float32Array(n * 3 * n * 4);
      fillSpectrum(out, n, wind);
      expect(out.every(Number.isFinite)).toBe(true);
      return out.reduce((sum, v) => sum + v * v, 0);
    };
    expect(energy(9)).toBeGreaterThan(energy(5) * 3);
    expect(energy(0.5)).toBeGreaterThan(0);
  });

  it("波は風下へ進む物のほうが多い", () => {
    const n = 64, out = new Float32Array(n * 3 * n * 4);
    fillSpectrum(out, n, 6);
    let down = 0, up = 0;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const kx = i < n / 2 ? i : i - n, kz = j < n / 2 ? j : j - n, at = (j * n * 3 + i) * 4, e = out[at] ** 2 + out[at + 1] ** 2;
      if (kx * DOWNWIND[0] + kz * DOWNWIND[1] > 0) down += e; else up += e;
    }
    expect(down).toBeGreaterThan(up * 3);
  });

  it("式の波の画像は、端がつながり、平均の傾きが 0 で、ばらつきが風速に合う", () => {
    const n = 64, { data, speed } = rippleSlopes(n, 5);
    let mean = 0, square = 0, edge = 0, inside = 0;
    for (let i = 0; i < n * n; i++) { mean += data[i * 4] / (n * n); square += (data[i * 4 + 2] + data[i * 4 + 3]) / (n * n); }
    for (let y = 0; y < n; y++) {
      edge += Math.abs(data[y * n * 4] - data[(y * n + n - 1) * 4]);
      inside += Math.abs(data[(y * n + 20) * 4] - data[(y * n + 21) * 4]);
    }
    expect(Math.abs(mean)).toBeLessThan(1e-3);
    expect(square).toBeGreaterThan(0.01);
    expect(square).toBeLessThan(0.04);
    expect(edge).toBeLessThan(inside * 1.6);
    expect(speed).toBeGreaterThan(1);
  });

  it("縮めた画像は、1画素になるまで続き、平均が変わらない", () => {
    const n = 16, data = Float32Array.from({ length: n * n * 4 }, (_, i) => i % 7), levels = shrink(data, n);
    expect(levels.map((level) => level.n)).toEqual([16, 8, 4, 2, 1]);
    let sum = 0;
    for (let i = 0; i < n * n; i++) sum += data[i * 4];
    expect(levels[4].data[0]).toBeCloseTo(sum / (n * n), 4);
  });
});
