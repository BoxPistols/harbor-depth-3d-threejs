import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { BOATS } from "./boats";
import type { Pt } from "./types";
import { VIEWS, viewOfTrack, viewOfZone, type Eye, type Lens } from "./views";
import { ZONES, zoneCenter, type Zone } from "./zones";

/** 実際のカメラで写したときの、画面の中の位置（端が ±1）のいちばん外側 */
function reach({ position, target }: Eye, points: readonly Pt[], { fov = 36, aspect = 1.35, floor = 0 }: Lens = {}) {
  const camera = new THREE.PerspectiveCamera(fov, aspect, 1, 1e5);
  camera.position.set(...position);
  camera.lookAt(...target);
  camera.updateMatrixWorld();
  const seen = points.flatMap(([x, z]) => [0, floor].map((y) => new THREE.Vector3(x, y, z).project(camera)));
  expect(seen.every((p) => p.z < 1)).toBe(true); // カメラの後ろに回っていない
  return Math.max(...seen.map((p) => Math.max(Math.abs(p.x), Math.abs(p.y))));
}

describe("視点", () => {
  it("区画へ寄る視点は、海の側から見下ろし、区画の全体が余白の内側に収まる", () => {
    for (const z of ZONES) for (const lens of [{}, { floor: -30 }, { aspect: 0.6, fov: 45, margin: 0.2, tilt: 55 }]) {
      const eye = viewOfZone(z, lens), [cx, cz] = zoneCenter(z), far = Math.hypot(...eye.position.map((v, i) => v - eye.target[i]));
      expect(eye.target).toEqual([cx, 0, cz]);
      expect(eye.position[2]).toBeGreaterThan(cz);
      const r = reach(eye, z.poly, lens), edge = 1 - ((lens as Lens).margin ?? 0.12);
      expect(r).toBeLessThan(edge + 1e-6);
      if (far > 200.01) expect(r).toBeCloseTo(edge, 5); // 近づける限界でなければ、余白いっぱいまで寄る
    }
  });

  it("斜めに長い区画では、長い方向が画面の横になる側へ回り込む。回り込みは 40 度まで", () => {
    const tilted = (deg: number): Zone => {
      const c = Math.cos((deg * Math.PI) / 180), s = Math.sin((deg * Math.PI) / 180), at = (x: number, z: number): Pt => [x * c - z * s, x * s + z * c];
      return { ...ZONES[0], poly: [at(-200, -30), at(200, -30), at(200, 30), at(-200, 30)] };
    };
    const east = (z: Zone) => { const { position: p, target: t } = viewOfZone(z); return (Math.atan2(p[0] - t[0], p[2] - t[2]) * 180) / Math.PI; };
    // 東の端が南へ下がる区画（+25度）は、南西の側から見ると水平になる
    expect(east(tilted(25))).toBeCloseTo(-25, 6);
    expect(east(tilted(-25))).toBeCloseTo(25, 6);
    expect(Math.abs(east(tilted(80)))).toBeCloseTo(40, 6);
  });

  it("航跡の全体が入る", () => {
    for (const b of BOATS) expect(reach(viewOfTrack(b.track), b.track)).toBeCloseTo(0.88, 5);
  });

  it("全体の視点には、港の両端と、西の防波堤の先・東の防波堤の角が入る", () => {
    const harbour: Pt[] = [[-478, -104], [190, 600], [525, 165], [475, -184], [-20, -145]];
    for (const id of ["sea", "over", "top"]) expect(reach(VIEWS.find((v) => v.id === id)!, harbour)).toBeLessThan(0.95);
  });

  it("海から見る視点では、画面の上に水平線が入る", () => {
    const { position: p, target: t } = VIEWS[0], down = Math.atan2(p[1], Math.hypot(p[0] - t[0], p[2] - t[2]));
    expect(down).toBeLessThan((18 * Math.PI) / 180 - 0.05);
  });

  it("真上の視点は、画面の上が北になる", () => {
    const { position, target } = VIEWS.find((v) => v.id === "top")!, camera = new THREE.PerspectiveCamera(36, 1, 1, 1e5);
    camera.position.set(...position);
    camera.lookAt(...target);
    camera.updateMatrixWorld();
    const n = new THREE.Vector3(target[0], 0, target[2] - 100).project(camera), e = new THREE.Vector3(target[0] + 100, 0, target[2]).project(camera);
    expect(n.y).toBeGreaterThan(0.1);
    expect(Math.abs(n.x)).toBeLessThan(1e-6);
    expect(e.x).toBeGreaterThan(0.1);
  });

  it("名前と id が重ならない", () => {
    expect(new Set(VIEWS.map((v) => v.id)).size).toBe(VIEWS.length);
    expect(new Set(VIEWS.map((v) => v.name)).size).toBe(VIEWS.length);
  });
});
