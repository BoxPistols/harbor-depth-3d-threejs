import { describe, expect, it } from "vitest";
import { BOX, CRACK, CRACK_MAP, caveDistance, caveFloorBelow, inCave, openSky, sandAt, swimDistance, DRIFT as CAVE_DRIFT, OUTSIDE } from "./cave/shape";
import { sampleDistance } from "./cave/grid";
import { bakeLight, crackMap } from "./cave/light";
import { surfaceNets } from "./cave/mesh";
import { plantWall } from "./cave/plant";
import { SWIM_SPEED, stepDiver, type DiverState } from "./diver";
import { nearestOnDrift, pointOnDrift, stepDrift } from "./drift";
import { makeHover, stepHover } from "./hover";
import { randoms } from "./noise";
import { alongDrift, reefHaunts } from "./reef/haunts";
import { HABIT, plantReef, withCanopy } from "./reef/plant";
import { DRIFT as REEF_DRIFT, MANTA_PATH, SPAN, TURTLE_PATH, heightAt, reefGround, reefRoom, sampleBed } from "./reef/shape";
import { BONUS, startAt } from "./sites";
import { CLEARANCE, SURFACE_CAP, canEnter, offRock, type Confine } from "./terrain";

const caveSea = offRock(swimDistance);
const bed = sampleBed(1), colonies = plantReef(bed, 1), canopy = withCanopy(bed, colonies), reef = reefGround(canopy), reefSea = reefRoom(reef);
const startOf = (id: string) => startAt(BONUS.find((s) => s.id === id)!);

/** でたらめな入力で泳ぎ回り、1コマごとに確かめる */
function wander(s: DiverState, confine: Confine, seed: number, seconds: number, check: (s: DiverState) => void) {
  const next = randoms(seed);
  let input = { forward: 1, strafe: 0, rise: 0 };
  for (let i = 0; i < seconds * 30; i++) {
    if (i % 45 === 0) { input = { forward: next() * 2 - 0.6, strafe: next() * 2 - 1, rise: next() * 2 - 1 }; s = { ...s, yaw: next() * 6.28, pitch: next() * 2 - 1 }; }
    s = stepDiver(s, input, 1 / 30, confine);
    check(s);
  }
}

/** 三角形でつながった面のかたまりごとの、頂点の数 */
function pieces(index: ArrayLike<number>, vertices: number): number[] {
  const near: number[][] = Array.from({ length: vertices }, () => []), seen = new Uint8Array(vertices), sizes: number[] = [];
  for (let i = 0; i < index.length; i += 3) for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) { near[index[i + a]].push(index[i + b]); near[index[i + b]].push(index[i + a]); }
  for (let from = 0; from < vertices; from++) {
    if (seen[from]) continue;
    const queue = [from];
    seen[from] = 1;
    for (let i = 0; i < queue.length; i++) for (const v of near[queue[i]]) if (!seen[v]) { seen[v] = 1; queue.push(v); }
    sizes.push(queue.length);
  }
  return sizes;
}

describe("青の洞窟", () => {
  it("潜り始めは洞窟の中の水の中で、岩から離れている", () => {
    const s = startOf("blue-cave");
    expect(swimDistance(s.x, s.y, s.z)).toBeGreaterThan(CLEARANCE);
    expect(s.y).toBeLessThan(SURFACE_CAP);
    expect(inCave(s.x, s.z)).toBe(true);
    expect(caveFloorBelow(s.x, s.y, s.z)).toBeLessThan(s.y - CLEARANCE);
  });
  it("どう泳いでも、岩・天井・底に入らず、海面からも出ない", () => {
    for (let seed = 1; seed <= 6; seed++) wander(startOf("blue-cave"), caveSea, seed, 60, (s) => {
      expect(caveDistance(s.x, s.y, s.z)).toBeGreaterThan(CLEARANCE - 0.15);
      expect(s.y).toBeLessThanOrEqual(SURFACE_CAP);
    });
  });
  it("底に当たっても引っかからず、面に沿って進む", () => {
    // 斜め下へ泳いで底に着き、そのまま前へ泳ぎ続ける
    let s = { ...startOf("blue-cave"), yaw: Math.PI, pitch: -0.7 };
    for (let i = 0; i < 30 * 5; i++) s = stepDiver(s, { forward: 1, strafe: 0, rise: 0 }, 1 / 30, caveSea);
    const landed = s;
    for (let i = 0; i < 30 * 8; i++) s = stepDiver(s, { forward: 1, strafe: 0, rise: 0 }, 1 / 30, caveSea);
    expect(caveDistance(landed.x, landed.y, landed.z)).toBeLessThan(CLEARANCE + 0.3);
    expect(Math.hypot(s.x - landed.x, s.z - landed.z)).toBeGreaterThan(3);
  });
  it("天井の割れ目は空へ抜けていて、その下の水にだけ真上の空が見える", () => {
    for (let y = -1; y < 12; y += 0.5) expect(caveDistance(CRACK.x, y, CRACK.z), `高さ${y}m`).toBeGreaterThan(0);
    expect(openSky(CRACK.x, CRACK.z)).toBe(true);
    expect(openSky(4, -14)).toBe(false);
  });
  it("大きい口から、外の海へ泳いで出られる", () => {
    let s = { ...startOf("blue-cave"), yaw: Math.PI * 0.965, pitch: -0.06 };
    for (let i = 0; i < 30 * 14; i++) s = stepDiver(s, { forward: 1, strafe: 0, rise: 0 }, 1 / 30, caveSea);
    expect(inCave(s.x, s.z)).toBe(false);
    expect(s.z).toBeGreaterThan(20);
  });
  it("岩の網の頂点は岩の表面にあり、光は口の近くほど明るい", () => {
    const box = { x0: -30, y0: -27, z0: -27, x1: 30, y1: 6, z1: 47 }, grid = sampleDistance(caveDistance, box, 1.6), mesh = surfaceNets(grid, caveDistance);
    expect(mesh.index.length).toBeGreaterThan(3000);
    let off = 0;
    for (let i = 0; i < mesh.position.length; i += 3) if (Math.abs(caveDistance(mesh.position[i], mesh.position[i + 1], mesh.position[i + 2])) > 0.8) off++;
    expect(off / (mesh.position.length / 3)).toBeLessThan(0.05);
    expect(pieces(mesh.index, mesh.position.length / 3).filter((n) => n < 200)).toEqual([]);
    const light = bakeLight(grid, { x: 0.2, y: -0.86, z: -0.47 }, 3, 24, () => {});
    const at = (x: number, y: number, z: number) => light.values[((Math.round((z - box.z0) / 3) * light.ny + Math.round((y - box.y0) / 3)) * light.nx + Math.round((x - box.x0) / 3)) * 4 + 3];
    expect(at(2, -5, 24)).toBeGreaterThan(at(3, -5, 11));
    expect(at(3, -5, 11)).toBeGreaterThan(at(0, -4, -12));
  });
  it("岩壁の生き物は、水の中の岩に付き、洞窟の奥と砂の上には付かない", () => {
    const { position, normal } = surfaceNets(sampleDistance(caveDistance, { x0: -30, y0: -27, z0: -27, x1: 30, y1: 6, z1: 47 }, 0.8), caveDistance), surface = new Float32Array((position.length / 3) * 2);
    for (let i = 0; i < position.length / 3; i++) { surface[i * 2] = 1; surface[i * 2 + 1] = sandAt(position[i * 3], position[i * 3 + 1], position[i * 3 + 2]); }
    const grown = plantWall(position, normal, surface, 1);
    expect(new Set(grown.map((c) => c.kind)).size).toBeGreaterThan(5);
    expect(grown.filter((c) => c.y > -1 || Math.abs(caveDistance(c.x, c.y, c.z)) > 0.8 || sandAt(c.x, c.y, c.z) > 0.5)).toEqual([]);
    expect(grown.filter((c) => Math.abs(c.x) < 15 && c.z < 5)).toEqual([]);
  });
});

describe("南国の海", () => {
  it("潜り始めは砂地の上の水の中", () => {
    const s = startOf("tropical");
    expect(canEnter(s.x, s.z, reef)).toBe(true);
    expect(s.y).toBeGreaterThan(reef.floorAt(s.x, s.z) + CLEARANCE);
    expect(heightAt(bed, s.x, s.z, bed.sand)).toBeGreaterThan(0.9);
  });
  it("どう泳いでも、底とサンゴに入らず、範囲から出ない", () => {
    for (let seed = 1; seed <= 6; seed++) wander(startOf("tropical"), reefSea, seed, 90, (s) => {
      expect(s.y).toBeGreaterThanOrEqual(reef.floorAt(s.x, s.z) + CLEARANCE - 1e-3);
      expect(s.y).toBeLessThanOrEqual(SURFACE_CAP);
      expect(Math.max(Math.abs(s.x), Math.abs(s.z))).toBeLessThan(SPAN - 28);
    });
  });
  it("流れに乗る道のどこを泳いでいても、近くに小魚の群れがいる", () => {
    const { chromis, anthias } = reefHaunts(colonies), small = [...chromis, ...anthias];
    for (const p of alongDrift(3)) expect(Math.min(...small.map((s) => Math.hypot(s.x - p.x, s.y - p.y, s.z - p.z))), `${p.x.toFixed(0)}, ${p.z.toFixed(0)}`).toBeLessThan(11);
    // 群れの真ん中は、サンゴの上の水の中
    expect(small.filter((s) => s.y > -1.2 || s.y < reef.floorAt(s.x, s.z) + 0.3)).toEqual([]);
  });
  it("サンゴは岩の所に育ち、いろいろな種類と大きさが混ざる", () => {
    const buried = colonies.filter((c) => heightAt(bed, c.x, c.z, bed.sand) > 0.7);
    expect(buried.length).toBe(0);
    expect(new Set(colonies.map((c) => c.kind)).size).toBe(Object.keys(HABIT).length);
    const sizes = colonies.map((c) => c.size).sort((a, b) => a - b);
    expect(sizes[Math.floor(sizes.length * 0.95)] / sizes[Math.floor(sizes.length * 0.05)]).toBeGreaterThan(4);
  });
  it("ウミガメとマンタの道は、底とサンゴから離れ、海面の下にある", () => {
    for (const [path, room] of [[TURTLE_PATH, 0.5], [MANTA_PATH, 1.2]] as const) for (let at = 0; at < path.length; at += 0.05) {
      const p = pointOnDrift(path, at);
      expect(p.y - reef.floorAt(p.x, p.z), `${at.toFixed(2)}番（${p.x.toFixed(1)}, ${p.z.toFixed(1)}）`).toBeGreaterThan(room);
      expect(p.y).toBeLessThan(-0.8);
    }
  });
  it("北の端は、深い所へ落ち込む", () => {
    expect(heightAt(bed, 0, 20)).toBeGreaterThan(-12);
    expect(heightAt(bed, 0, -70)).toBeLessThan(-30);
  });
});

describe("流れに乗る", () => {
  it.each([["青の洞窟", CAVE_DRIFT, caveSea], ["南国の海", REEF_DRIFT, reefSea]] as const)("%s：道は岩や底に当たらず、流されて1周できる", (_, path, confine) => {
    // 道の上の点は、当たり判定で動かされない（岩から離れている）
    for (let at = 0; at < path.length; at += 0.1) {
      const p = { ...pointOnDrift(path, at), vx: 0, vy: 0, vz: 0 }, q = confine(p, p);
      expect(Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z), `道の${at.toFixed(1)}番`).toBeLessThan(0.05);
    }
    let diver: DiverState = { ...pointOnDrift(path, 0), vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0 }, at = nearestOnDrift(path, diver), passed = 0;
    for (let i = 0; i < 30 * 400 && passed < path.length; i++) {
      const before = at;
      ({ at, diver } = stepDrift(path, at, diver, 1 / 30, confine, false));
      passed += (at - before + path.length) % path.length;
      expect(Math.hypot(diver.vx, diver.vy, diver.vz)).toBeLessThan(SWIM_SPEED / 2);
    }
    expect(passed).toBeGreaterThanOrEqual(path.length);
  });
});

describe("その場に留まる魚", () => {
  const style = { facing: 0, wander: 0.3, shy: 2.6, free: (p: { y: number }) => p.y < -1 };
  it("居場所のまわりから離れず、泳ぐ人が近づくと離れて、去ると戻る", () => {
    const h = makeHover(40, 3, [{ x: 0, y: -5, z: 0, r: 1.5, h: 0.6 }], style), middle = { x: 0, y: -5, z: 0 }, away = { x: 50, y: -5, z: 0 };
    const near = () => Math.min(...Array.from({ length: h.n }, (_, i) => Math.hypot(h.pos[i * 3], h.pos[i * 3 + 1] + 5, h.pos[i * 3 + 2]))), far = () => Math.max(...Array.from({ length: h.n }, (_, i) => Math.hypot(h.pos[i * 3], h.pos[i * 3 + 2])));
    const run = (seconds: number, diver: typeof away) => { for (let i = 0; i < seconds * 30; i++) stepHover(h, 1 / 30, diver); };
    run(8, away);
    expect(far()).toBeLessThan(2.6);
    run(4, middle);
    expect(near()).toBeGreaterThan(0.9);
    run(10, away);
    expect(far()).toBeLessThan(2.6);
  });
  it("外を回遊する魚は、岬の岩を避ける", () => {
    expect(OUTSIDE.floorAt(0, 0)).toBeGreaterThan(0);
    expect(OUTSIDE.floorAt(4, 30)).toBeLessThan(-8);
  });
});

describe("青の洞窟の、天井の割れ目から差す日", () => {
  const sun = { x: 0.21, y: -0.853, z: -0.479 }; // 水の中を進む日差しの向き
  const { map, x, z, r } = crackMap(sampleDistance(caveDistance, BOX, 0.5), sun);
  const { half, size } = CRACK_MAP, px = (half * 2) / size, at = (i: number) => (i + 0.5) * px - half;

  it("割れ目の下の海面だけに日が届き、岩の下には届かない", () => {
    const lit = map.reduce((a, v) => a + v / 255, 0) * px * px;
    expect(lit).toBeGreaterThan(1);
    expect(lit).toBeLessThan(Math.PI * CRACK.rx * CRACK.rz);
  });

  it("日の届く所は、描くときに調べる円の中に収まり、絵の端で切れない", () => {
    map.forEach((v, o) => {
      if (v) expect(Math.hypot(CRACK.x + at(o % size) - x, CRACK.z + at(Math.floor(o / size)) - z)).toBeLessThan(r);
    });
    for (let i = 0; i < size; i++) for (const o of [i, (size - 1) * size + i, i * size, i * size + size - 1]) expect(map[o]).toBe(0);
  });

  it("横へ寝た日差しは岩に当たり、どこにも届かない", () => {
    expect(crackMap(sampleDistance(caveDistance, BOX, 0.5), { x: 0.999, y: -0.02, z: 0 }).map.every((v) => v === 0)).toBe(true);
  });
});
