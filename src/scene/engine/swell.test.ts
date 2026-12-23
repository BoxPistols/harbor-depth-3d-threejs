import { describe, expect, it } from "vitest";
import { bakePlume, bakeSilt, bakeSwell, sampleWater, SWELLS, WARP, warpToScene, waveSpeed } from "./swell";

const n = WARP.size;
/** 場面の座標 → いちばん近い升の番号 */
const cell = (x: number, z: number) => {
  let i = 0, j = 0;
  while (i < n - 1 && warpToScene(i + 1) < x) i++;
  while (j < n - 1 && warpToScene(j + 1) < z) j++;
  return j * n + i;
};

describe("うねり", () => {
  it("深い水では周期で、浅い水では水深で速さが決まる", () => {
    expect(waveSpeed(400, 7)).toBeCloseTo(9.81 * 7 / (2 * Math.PI), 1);
    expect(waveSpeed(0.5, 7)).toBeCloseTo(Math.sqrt(9.81 * 0.5), 1);
    expect(waveSpeed(5, 7)).toBeLessThan(waveSpeed(20, 7));
  });

  it("どこまでも深い海では、向きも間隔も変わらない", () => {
    const [swell] = SWELLS, map = bakeSwell(new Float32Array(n * n).fill(400), swell), k = 2 * Math.PI / swell.period / waveSpeed(400, swell.period);
    for (const [x, z] of [[0, 0], [700, -600], [-3000, 2000]]) {
      const at = cell(x, z);
      expect(Math.abs(map.late[at])).toBeLessThan(0.05);
      expect(map.kx[at]).toBeCloseTo(swell.dir[0] * k, 2);
      expect(map.kz[at]).toBeCloseTo(swell.dir[1] * k, 2);
    }
  });

  it("遠浅の浜へ斜めに来た波は、間隔が詰まり、岸へ向きを変える", () => {
    const [, swell] = SWELLS, { depth } = sampleWater((_, z) => ({ depth: 0.5 + 0.02 * (z + 100), open: 1, surf: 0 }));   // 浜は北（z＝-100）
    const map = bakeSwell(depth, swell), near = cell(0, 0), far = cell(0, 3000);
    const turn = (at: number) => Math.abs(map.kx[at] / map.kz[at]), size = (at: number) => Math.hypot(map.kx[at], map.kz[at]);
    expect(size(near)).toBeGreaterThan(size(far) * 1.3);
    expect(turn(near)).toBeLessThan(turn(far) * 0.85);
    expect(map.kz[near]).toBeLessThan(0);
  });

  it("水深の分からない所は、岸から離れるほど深いとみなす", () => {
    const { depth } = sampleWater((_, z) => ({ depth: z < 0 ? -1 : NaN, open: 1, surf: 0 }));
    expect(depth[cell(0, -50)]).toBeLessThan(0);
    expect(depth[cell(0, 100)]).toBeCloseTo(2.1, 0);
    expect(depth[cell(0, 1000)]).toBeCloseTo(12, 0);
    expect(depth[cell(4000, 8000)]).toBeCloseTo(60, 0);
  });

  it("壁の裏や、陸に囲まれた所でも、数でない値を出さない", () => {
    const { depth } = sampleWater((x, z) => {
      const wall = Math.abs(z - 200) < 40 && x < 100, ring = Math.abs(Math.hypot(x + 400, z + 400) - 45) < 15;
      return { depth: wall || ring || z < -700 ? -1 : z > 4000 ? 40 : 8, open: 1, surf: 0 };
    });
    const map = bakeSwell(depth, SWELLS[0]);
    for (const list of [map.late, map.kx, map.kz]) expect(list.every(Number.isFinite)).toBe(true);
    expect(map.late[cell(-300, 0)]).toBeGreaterThan(map.late[cell(500, 0)]);      // 壁の裏へは、回り込む分だけ遅れて届く
  });

  it("川の濁りは、入り口に近いほど濃く、遠回りになる所と外海では薄い", () => {
    // 西の川は北の端につながり、東の港は南だけに開く。間は壁
    const { depth, open, shore } = sampleWater((x, z) => {
      const river = x > -700 && x < -500 && z < 200, port = x > 0 && x < 300 && z > -300 && z < 200, sea = z >= 200;
      return { depth: river || port || sea ? 5 : -1, open: sea ? 1 : 0, surf: 0 };
    });
    const silt = bakeSilt(depth, open, shore);
    expect(silt[cell(-600, -800)]).toBeGreaterThan(0.9);
    expect(silt[cell(-600, 100)]).toBeGreaterThan(silt[cell(150, 0)] + 0.2);
    expect(silt[cell(150, -250)]).toBeLessThan(0.1);
    expect(silt[cell(3000, 3000)]).toBeLessThan(0.05);
    expect(silt[cell(-200, -1500)]).toBe(0);                                 // 水から離れた陸の奥
  });

  it("砂の濁りは、砕波帯から離れるほど薄く、壁の裏へは回り込む", () => {
    const { depth, surf } = sampleWater((x, z) => {
      const wall = Math.abs(x) < 20 && z < 600;                             // 浜（z＜0）から沖へ伸びる壁
      return { depth: z < 0 || wall ? -1 : 5, open: 1, surf: x < -20 && z < 80 ? 1 : 0 };
    });
    const far = bakePlume(depth, surf);
    expect(far[cell(-300, 40)]).toBeLessThan(10);
    expect(far[cell(-300, 500)]).toBeGreaterThan(300);
    expect(far[cell(150, 100)]).toBeGreaterThan(900);                        // 壁のすぐ裏でも、先端を回るので遠い
    expect(far.every(Number.isFinite)).toBe(true);
  });
});
