import { describe, expect, it } from "vitest";
import { SIZE, makeHarborDepth } from "./depth";
import { buildTerrainGeometry } from "./terrain";
import { SURROUND, buildSurroundGeometry, edgeAlpha, landHeightAt } from "./surround";

const N = 24, EXAG = 6;
const terrain = buildTerrainGeometry(makeHarborDepth(N), N, EXAG);
const geo = buildSurroundGeometry(EXAG, "depth", terrain, N);
const pos = geo.getAttribute("position"), col = geo.getAttribute("color"), index = geo.getIndex()!;
const key = (x: number, y: number, z: number) => `${x.toFixed(5)},${y.toFixed(5)},${z.toFixed(5)}`;

describe("周りの地形（測深の範囲の外）", () => {
  it("位置に異常な値が無く、三角形はすべて上を向く", () => {
    for (let i = 0; i < pos.count; i++) expect(Number.isFinite(pos.getY(i))).toBe(true);
    for (let t = 0; t < index.count; t += 3) {
      const [a, b, c] = [index.getX(t), index.getX(t + 1), index.getX(t + 2)];
      const up = (pos.getZ(b) - pos.getZ(a)) * (pos.getX(c) - pos.getX(a)) - (pos.getX(b) - pos.getX(a)) * (pos.getZ(c) - pos.getZ(a));
      expect(up).toBeGreaterThan(0);
    }
  });

  it("測深の範囲の中には描かない（細かい格子の地形と重ならない）", () => {
    const h = SIZE / 2 - 1e-4;
    for (let t = 0; t < index.count; t += 3) {
      const [a, b, c] = [index.getX(t), index.getX(t + 1), index.getX(t + 2)];
      const cx = (pos.getX(a) + pos.getX(b) + pos.getX(c)) / 3, cz = (pos.getZ(a) + pos.getZ(b) + pos.getZ(c)) / 3;
      expect(Math.abs(cx) < h && Math.abs(cz) < h).toBe(false);
    }
  });

  it("測深の範囲の縁は、地形の縁の辺をすべて共有する（隙間ができない）", () => {
    const tp = terrain.getAttribute("position");
    // 周りの地形の三角形が持つ辺（位置で比べる）
    const edges = new Set<string>();
    const k = (i: number) => key(pos.getX(i), pos.getY(i), pos.getZ(i));
    for (let t = 0; t < index.count; t += 3) {
      const v = [k(index.getX(t)), k(index.getX(t + 1)), k(index.getX(t + 2))];
      for (let e = 0; e < 3; e++) edges.add([v[e], v[(e + 1) % 3]].sort().join("|"));
    }
    const tk = (i: number) => key(tp.getX(i), tp.getY(i), tp.getZ(i));
    const ring: number[] = [];
    for (let i = 0; i < N - 1; i++) ring.push(i);
    for (let i = 0; i < N - 1; i++) ring.push(i * N + N - 1);
    for (let i = N - 1; i > 0; i--) ring.push((N - 1) * N + i);
    for (let i = N - 1; i > 0; i--) ring.push(i * N);
    ring.forEach((v, i) => {
      const w = ring[(i + 1) % ring.length];
      expect(edges.has([tk(v), tk(w)].sort().join("|"))).toBe(true);
    });
  });

  it("端へ向けて薄くなり、外周では消える", () => {
    expect(edgeAlpha(0.5, 0.5)).toBe(1);
    expect(edgeAlpha(SURROUND.x0, 0.5)).toBe(0);
    expect(edgeAlpha(0.5, SURROUND.z1)).toBe(0);
    for (let i = 0; i < col.count; i++) {
      const a = col.getW(i);
      expect(a).toBeGreaterThanOrEqual(0);
      expect(a).toBeLessThanOrEqual(1);
    }
  });

  it("陸の高さは、測深の範囲の縁では岸壁と同じで、離れると丘になる", () => {
    expect(landHeightAt(0.5, 1)).toBeCloseTo(0.3, 5);
    expect(landHeightAt(0, 0.95)).toBeCloseTo(0.3, 5);
    expect(landHeightAt(0.5, 1.9)).toBeGreaterThan(0.6);
  });
});
