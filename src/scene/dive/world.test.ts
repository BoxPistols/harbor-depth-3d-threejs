import { describe, expect, it } from "vitest";
import { harborDepthAt, makeHarborDepth } from "../depth";
import { CLEARANCE, SURFACE_CAP, SWIM_SPEED, canEnter, forwardOf, headingOf, lookDiver, stepDiver, type DiverState } from "./diver";
import { SITES, siteDepth, siteFromHash, siteOfZone, startAt } from "./sites";
import { ZONES } from "../../domain/zones";
import { LAND_TOP, PILE_CORE_BELOW, PILE_TOP, WALL_HALF, WALL_SEGMENTS, WALL_TOP, floorY, groundY, onPileCore, pileTopY, placeAt, seabedY, structureTopY, toNorm, toWorld } from "./world";

const still = (x: number, y: number, z: number, yaw = 0, pitch = 0): DiverState => ({ x, y, z, vx: 0, vy: 0, vz: 0, yaw, pitch });
const flat = (y: number) => () => y;
/** 入力を保ったまま秒数ぶん進める */
function run(s: DiverState, input: { forward?: number; strafe?: number; rise?: number }, seconds: number, floorAt = floorY) {
  for (let t = 0; t < seconds; t += 1 / 60) s = stepDiver(s, { forward: 0, strafe: 0, rise: 0, ...input }, 1 / 60, floorAt);
  return s;
}

describe("1地点の水深", () => {
  it("格子の点では、格子（makeHarborDepth）と同じ値", () => {
    const n = 33, g = makeHarborDepth(n);
    for (const [ix, iz] of [[0, 0], [16, 10], [25, 11], [14, 26], [32, 32]]) {
      const v = harborDepthAt(ix / (n - 1), iz / (n - 1));
      if (Number.isNaN(g[iz * n + ix])) expect(v).toBeNaN();
      else expect(v).toBeCloseTo(g[iz * n + ix], 5);
    }
  });
});

describe("潜る画面の世界", () => {
  it("座標の変換は行って戻る", () => {
    const w = toWorld(0.3, 0.52), n = toNorm(w.x, w.z);
    expect(n.nx).toBeCloseTo(0.3);
    expect(n.nz).toBeCloseTo(0.52);
  });
  it("海底は水深を負にした高さ、陸は天端の高さ", () => {
    const sea = toWorld(0.5, 0.15), land = toWorld(0.9, 0.95);
    expect(seabedY(sea.x, sea.z)).toBeCloseTo(-harborDepthAt(0.5, 0.15), 5);
    expect(seabedY(land.x, land.z)).toBe(LAND_TOP);
  });
  it("防波堤の幅の中は天端まで立つ", () => {
    const s = WALL_SEGMENTS[1];
    const mx = (s.ax + s.bx) / 2, mz = (s.az + s.bz) / 2;
    expect(structureTopY(mx, mz)).toBe(WALL_TOP);
    expect(structureTopY(mx + s.ox * (WALL_HALF - 0.1), mz + s.oz * (WALL_HALF - 0.1))).toBe(WALL_TOP);
  });
  it("消波ブロックの山は外海の側だけにあり、沖へ行くほど低い", () => {
    const s = WALL_SEGMENTS[1];
    const mx = (s.ax + s.bx) / 2, mz = (s.az + s.bz) / 2;
    const at = (q: number) => structureTopY(mx + s.ox * (WALL_HALF + q), mz + s.oz * (WALL_HALF + q));
    expect(at(0.01)).toBeCloseTo(PILE_TOP, 1);
    expect(at(8)).toBeLessThan(at(2));
    expect(at(-2 * WALL_HALF - 2)).toBe(-Infinity);
  });
});

describe("泳ぐ人の動き", () => {
  it("前へ進む入力で、向いている方へ進み、泳ぐ速さに近づく", () => {
    const s = run(still(0, -10, 0, Math.PI / 2), { forward: 1 }, 3, flat(-20));
    expect(s.x).toBeGreaterThan(4);
    expect(Math.abs(s.z)).toBeLessThan(1e-6);
    expect(s.vx).toBeCloseTo(SWIM_SPEED, 1);
  });
  it("入力をやめると、水の抵抗で止まる", () => {
    const moving = run(still(0, -10, 0), { forward: 1 }, 2, flat(-20));
    const stopped = run(moving, {}, 4, flat(-20));
    expect(Math.hypot(stopped.vx, stopped.vz)).toBeLessThan(0.01);
  });
  it("海面より上には出ない", () => {
    const s = run(still(0, -2, 0), { rise: 1 }, 5, flat(-20));
    expect(s.y).toBe(SURFACE_CAP);
  });
  it("底にめり込まない", () => {
    const s = run(still(0, -5, 0), { rise: -1 }, 10, flat(-8));
    expect(s.y).toBeCloseTo(-8 + CLEARANCE, 5);
  });
  it("陸や防波堤には入れず、壁に沿って滑る", () => {
    // x>10が壁。斜めに当たると、xは止まりzだけ進む
    const wall = (x: number) => (x > 10 ? 3 : -10);
    const s = run(still(8, -5, 0, Math.PI * 0.75), { forward: 1 }, 6, wall);
    expect(s.x).toBeLessThanOrEqual(10);
    expect(s.z).toBeGreaterThan(5);
  });
  it("見回すと向きが回り、真上と真下の手前で止まる", () => {
    expect(headingOf(lookDiver(still(0, 0, 0), -Math.PI / 2, 0).yaw)).toBeCloseTo(270);
    expect(lookDiver(still(0, 0, 0), 0, 9).pitch).toBeLessThan(Math.PI / 2);
    expect(forwardOf(0, 0)).toEqual({ x: 0, y: 0, z: -1 });
  });
});

describe("潜るポイント", () => {
  it("どのポイントも水の中にあり、底から離れて海面の下に収まる", () => {
    for (const site of SITES) {
      const s = startAt(site);
      expect(canEnter(s.x, s.z, floorY), site.name).toBe(true);
      expect(s.y, site.name).toBeGreaterThanOrEqual(floorY(s.x, s.z) + CLEARANCE);
      expect(s.y, site.name).toBeLessThanOrEqual(SURFACE_CAP);
      expect(siteDepth(site), site.name).toBeGreaterThan(2);
    }
  });
  it("idは重ならない", () => {
    expect(new Set(SITES.map((s) => s.id)).size).toBe(SITES.length);
  });
  it("業務の画面のどの区画からも、区画の中心の水の中から潜れる", () => {
    for (const z of ZONES) {
      const site = siteOfZone(z.id)!;
      const s = startAt(site);
      expect(canEnter(s.x, s.z, floorY), z.name).toBe(true);
      expect(s.y, z.name).toBeGreaterThanOrEqual(floorY(s.x, s.z) + CLEARANCE);
      expect(s.y, z.name).toBeLessThanOrEqual(SURFACE_CAP);
    }
  });
  it("URLの#から区画を読む。区画の指定が無いか、知らない区画ならundefined", () => {
    expect(siteFromHash("#/dive/z-east")?.name).toBe("東側の通り道");
    expect(siteFromHash("#/dive")).toBeUndefined();
    expect(siteFromHash("#/dive/z-unknown")).toBeUndefined();
  });
});

describe("ブロックの山の芯と、場所の呼び名", () => {
  // 西防波堤の最初の区間の中ほどから、外海の側へ離れていく
  const s = WALL_SEGMENTS[0];
  const out = (d: number) => ({ x: (s.ax + s.bx) / 2 + s.ox * (WALL_HALF + d), z: (s.az + s.bz) / 2 + s.oz * (WALL_HALF + d) });

  it("山の芯は、山の表面より下で、すそより外は元の海底のまま", () => {
    const near = out(2), far = out(60);
    expect(onPileCore(near.x, near.z)).toBe(true);
    expect(groundY(near.x, near.z)).toBeCloseTo(pileTopY(near.x, near.z) - PILE_CORE_BELOW, 6);
    expect(groundY(near.x, near.z)).toBeLessThan(floorY(near.x, near.z));
    expect(onPileCore(far.x, far.z)).toBe(false);
    expect(groundY(far.x, far.z)).toBe(seabedY(far.x, far.z));
  });

  it("防波堤の近く・岩礁・港の中・外海を呼び分ける", () => {
    const near = out(5);
    expect(placeAt(near.x, near.z)).toBe("防波堤のそば");
    const at = (id: string) => { const d = startAt(SITES.find((x) => x.id === id)!); return placeAt(d.x, d.z); };
    expect(at("reef")).toBe("岩礁");
    expect(at("basin")).toBe("港の中");
    expect(at("sand")).toBe("外海");
  });
});
