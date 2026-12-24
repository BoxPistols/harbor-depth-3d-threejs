import { beforeAll, describe, expect, it } from "vitest";
import { loadFukude } from "../../site/fixtures";
import { ZONES } from "../../site/zones";
import { installFukude } from "./fixtures";
import { SWIM_SPEED, forwardOf, headingOf, lookDiver, stepDiver, type DiverState } from "./diver";
import { BONUS, SITES, diveHrefOf, siteFromHash, siteOfZone, startAt } from "./sites";
import { CLEARANCE, SURFACE_CAP, canEnter, onGround, type Ground } from "./terrain";
import { HARBOR, LAND_TOP, PILE_CORE_BELOW, bottomAt, floorY, groundY, murkAt, pileAt, placeAt } from "./world";

const still = (x: number, y: number, z: number, yaw = 0, pitch = 0): DiverState => ({ x, y, z, vx: 0, vy: 0, vz: 0, yaw, pitch });
/** 底の高さだけを決めた、広い海 */
const sea = (floorAt: Ground["floorAt"]): Ground => ({ floorAt, inside: HARBOR.inside });
const flat = (y: number) => sea(() => y);
/** 入力を保ったまま秒数ぶん進める */
function run(s: DiverState, input: { forward?: number; strafe?: number; rise?: number }, seconds: number, ground: Ground) {
  for (let t = 0; t < seconds; t += 1 / 60) s = stepDiver(s, { forward: 0, strafe: 0, rise: 0, ...input }, 1 / 60, onGround(ground));
  return s;
}

beforeAll(installFukude);

describe("潜る画面の世界", () => {
  it("沖の底は、業務の画面と同じ実測の水深", async () => {
    const { height, meta: { depth: g } } = await loadFukude();
    for (const [x, z] of [[92.5, 160.5], [200.5, 760.5]]) expect(floorY(x, z)).toBeCloseTo(height[(z - 0.5 - g.z0) * g.cols + (x - 0.5 - g.x0)], 1);
  });
  it("岸壁は泳いで上がれない高さに立つ", () => {
    expect(floorY(300, -160)).toBeGreaterThanOrEqual(LAND_TOP); // 東の岸壁の上
    expect(canEnter(300, -160, HARBOR)).toBe(false);
  });
  it("防波堤のすそにはブロックがあり、描く底はブロックの頭より下がる。離れた砂地では同じ", () => {
    expect(pileAt(194, 405)).toBeGreaterThan(0.5);
    expect(groundY(194, 405)).toBeLessThan(floorY(194, 405) - PILE_CORE_BELOW / 2);
    expect(pileAt(200, 770)).toBe(0);
    expect(groundY(200, 770)).toBe(floorY(200, 770));
  });
  it("港の中は泥で濁り、外海は砂で澄む", () => {
    expect(bottomAt(60, -90).silt).toBeGreaterThan(0.9);
    expect(murkAt(60, -90)).toBeGreaterThan(0.9);
    expect(bottomAt(200, 770)).toEqual({ pile: 0, silt: 0, ripple: 1 });
  });
  it("場所を呼び分ける", () => {
    expect(placeAt(194, 405)).toBe("消波ブロックのそば");
    expect(placeAt(60, -90)).toBe("港の中");
    expect(placeAt(200, 770)).toBe("外海");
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
    const wall = sea((x) => (x > 10 ? 3 : -10));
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
      expect(canEnter(s.x, s.z, HARBOR), site.name).toBe(true);
      expect(s.y, site.name).toBeGreaterThanOrEqual(floorY(s.x, s.z) + CLEARANCE);
      expect(s.y, site.name).toBeLessThanOrEqual(SURFACE_CAP);
      expect(site.depth, site.name).toBeGreaterThan(1.8);
      // 一覧に出す水深は、実測から求めた底の深さと同じ
      expect(site.depth.toFixed(1), site.name).toBe((-floorY(site.x, site.z)).toFixed(1));
    }
  });
  it("idは重ならない", () => {
    expect(new Set(SITES.map((s) => s.id)).size).toBe(SITES.length);
  });
  it("業務の画面のどの区画からも、区画の中心の水の中から潜れる", () => {
    for (const z of ZONES) {
      const site = siteOfZone(z.id)!;
      const s = startAt(site);
      expect(canEnter(s.x, s.z, HARBOR), z.name).toBe(true);
      expect(s.y, z.name).toBeGreaterThanOrEqual(floorY(s.x, s.z) + CLEARANCE);
      expect(s.y, z.name).toBeLessThanOrEqual(SURFACE_CAP);
    }
  });
  it("URLの#から区画を読む。区画の指定が無いか、知らない区画ならundefined", () => {
    expect(siteFromHash("#/dive/z-mouth")?.name).toBe("港口");
    expect(siteFromHash("#/dive")).toBeUndefined();
    expect(siteFromHash("#/dive/z-unknown")).toBeUndefined();
  });
  it("架空の海は、名前の付いたURLで開ける。福田漁港の海とは別の海として扱う", () => {
    for (const site of BONUS) {
      expect(siteFromHash(diveHrefOf(site))).toBe(site);
      expect(site.sea).not.toBe("harbor");
    }
    expect(siteFromHash("#/dive?sea=unknown")).toBeUndefined();
    expect(diveHrefOf(SITES[0])).toBe("#/dive");
  });
});
