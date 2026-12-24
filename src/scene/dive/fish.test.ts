import { beforeAll, describe, expect, it } from "vitest";
import { CRUISE_MAX, FISH_CLEARANCE, LOST_RADIUS, makeSchool, moveSchoolNear, schoolCenter, stepSchool, type School } from "./fish";
import { SITES, startAt } from "./sites";
import { installFukude } from "./fixtures";
import type { Ground } from "./terrain";
import { HARBOR, floorY } from "./world";

beforeAll(installFukude);

const FAR = { x: 300, y: -5, z: 300 };
/** 底の高さだけを決めた、広い海 */
const sea = (floorAt: Ground["floorAt"]): Ground => ({ floorAt, inside: HARBOR.inside });
const flat = sea(() => -12);
const run = (s: School, seconds: number, diver = FAR, ground: Ground = flat) => {
  for (let t = 0; t < seconds; t += 1 / 60) stepSchool(s, 1 / 60, diver, ground);
};
const speeds = (s: School) => Array.from({ length: s.n }, (_, i) => Math.hypot(s.vel[i * 3], s.vel[i * 3 + 1], s.vel[i * 3 + 2]));

describe("回遊魚の群れ", () => {
  it("同じ種からは、同じ動きになる", () => {
    const a = makeSchool(40, 5, { x: 0, y: -6, z: 0 }, flat), b = makeSchool(40, 5, { x: 0, y: -6, z: 0 }, flat);
    run(a, 3, { x: 0, y: -6, z: 30 });
    run(b, 3, { x: 0, y: -6, z: 30 });
    expect(Array.from(a.pos)).toEqual(Array.from(b.pos));
  });

  it("底と海面の間を泳ぎ続ける", () => {
    const s = makeSchool(60, 1, { x: 0, y: -6, z: 0 }, flat);
    run(s, 20, { x: 0, y: -6, z: 25 });
    for (let i = 0; i < s.n; i++) {
      expect(s.pos[i * 3 + 1]).toBeGreaterThanOrEqual(-12 + FISH_CLEARANCE - 1e-6);
      expect(s.pos[i * 3 + 1]).toBeLessThanOrEqual(-FISH_CLEARANCE + 1e-6);
    }
  });

  it("1つの群れとしてまとまったまま進む", () => {
    const s = makeSchool(60, 2, { x: 0, y: -6, z: 0 }, flat);
    const start = schoolCenter(s);
    run(s, 20, { x: 0, y: -6, z: 25 });
    const c = schoolCenter(s);
    const far = Math.max(...Array.from({ length: s.n }, (_, i) => Math.hypot(s.pos[i * 3] - c.x, s.pos[i * 3 + 1] - c.y, s.pos[i * 3 + 2] - c.z)));
    expect(far).toBeLessThan(9);
    expect(Math.hypot(c.x - start.x, c.z - start.z)).toBeGreaterThan(5);
    // ふだんは、速さの上限を超えない
    expect(Math.max(...speeds(s))).toBeLessThanOrEqual(CRUISE_MAX + 1e-6);
  });

  it("泳ぐ人が群れの中に入ると、速く泳いで離れる", () => {
    const s = makeSchool(60, 3, { x: 0, y: -6, z: 0 }, flat);
    const diver = schoolCenter(s);
    const near = () => Math.min(...Array.from({ length: s.n }, (_, i) => Math.hypot(s.pos[i * 3] - diver.x, s.pos[i * 3 + 1] - diver.y, s.pos[i * 3 + 2] - diver.z)));
    const before = near();
    run(s, 0.5, diver);
    expect(Math.max(...speeds(s))).toBeGreaterThan(CRUISE_MAX + 0.5);
    run(s, 1.5, diver);
    expect(near()).toBeGreaterThan(Math.max(before, 2));
  });

  it("水の無い所（壁や陸）へは入らない", () => {
    // xが20より先は、海面より上まで立つ壁
    const wall = sea((x) => (x > 20 ? 3 : -12));
    const s = makeSchool(50, 4, { x: 8, y: -6, z: 0 }, wall);
    // 壁の方（東）へ向かわせる
    for (let i = 0; i < s.n; i++) { s.vel[i * 3] = 1.4; s.vel[i * 3 + 2] = 0; }
    s.heading = Math.PI / 2;
    for (let t = 0; t < 25; t += 1 / 60) {
      stepSchool(s, 1 / 60, { x: 8, y: -6, z: 30 }, wall);
      for (let i = 0; i < s.n; i++) expect(s.pos[i * 3]).toBeLessThanOrEqual(20);
    }
  });

  it("泳ぐ人から離れすぎた群れは、見えない距離の所へ移る", () => {
    const s = makeSchool(30, 6, { x: 0, y: -6, z: 0 }, flat);
    const diver = { x: 200, y: -6, z: 0 };
    stepSchool(s, 1 / 60, diver, flat);
    const c = schoolCenter(s);
    const d = Math.hypot(c.x - diver.x, c.z - diver.z);
    expect(d).toBeLessThan(LOST_RADIUS);
    expect(d).toBeGreaterThan(20);
  });

  it("港の地形でも、どのポイントのまわりでも水の中にいる", () => {
    for (const site of SITES) {
      const d = startAt(site);
      const s = makeSchool(40, 9, d, HARBOR);
      moveSchoolNear(s, d, HARBOR, 10);
      run(s, 12, d, HARBOR);
      for (let i = 0; i < s.n; i++) {
        const y = s.pos[i * 3 + 1];
        expect(y, site.id).toBeLessThanOrEqual(-FISH_CLEARANCE + 1e-6);
        expect(floorY(s.pos[i * 3], s.pos[i * 3 + 2]), site.id).toBeLessThan(y);
      }
    }
  });
});
