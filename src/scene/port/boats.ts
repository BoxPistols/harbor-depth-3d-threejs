// 係留中の漁船と、停めてある車（boats.json）。位置・大きさ・甲板の色は 2021年の空中写真から。船の形は、この港に多い船びき網の漁船に似せた模型
import * as THREE from "three";
import { patch } from "../engine/patch";
import type { Tier } from "../engine/types";
import { readJson } from "./files";
import type { ScenePart } from "./types";

type V3 = [number, number, number];
interface Doc {
  boats: { at: [number, number]; size: [number, number]; turn: number; deck: V3 }[];
  /** x・z・地面の高さ・長さ・幅・向き・高さ・色 */
  cars: number[][];
}

const WHITE: V3 = [0.74, 0.75, 0.74], GLASS: V3 = [0.02, 0.028, 0.032], DECK: V3 = [1, 1, 1], STEEL: V3 = [0.42, 0.43, 0.43], RED: V3 = [0.3, 0.05, 0.035], BLUE: V3 = [0.03, 0.12, 0.27], ORANGE: V3 = [0.85, 0.2, 0.03];

/** 面をためる。paint が1の所は、船ごとの甲板の色を掛ける */
class Hull {
  private p: number[] = []; private c: number[] = []; private k: number[] = [];
  tri(a: V3, b: V3, c: V3, color: V3, paint = 0) { this.p.push(...a, ...b, ...c); for (let i = 0; i < 3; i++) { this.c.push(...color); this.k.push(paint); } }
  quad(a: V3, b: V3, c: V3, d: V3, color: V3, paint = 0) { this.tri(a, b, c, color, paint); this.tri(a, c, d, color, paint); }
  /** 上の面が下より狭い箱。lean は前の面の傾き */
  box([x0, y0, z0]: V3, [x1, y1, z1]: V3, color: V3, { inset = 0, front = 0, paint = 0 } = {}) {
    const a: V3[] = [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], b: V3[] = [[x0 + inset, y1, z0 + inset], [x1 - inset - front, y1, z0 + inset], [x1 - inset - front, y1, z1 - inset], [x0 + inset, y1, z1 - inset]];
    for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; this.quad(a[i], b[i], b[j], a[j], color, paint); }
    this.quad(b[0], b[3], b[2], b[1], color, paint);
  }
  pole([x0, y0, z0]: V3, [x1, y1, z1]: V3, r: number, color: V3) {
    const d = new THREE.Vector3(x1 - x0, y1 - y0, z1 - z0).normalize(), u = new THREE.Vector3(d.y, d.z, d.x).cross(d).normalize().multiplyScalar(r), v = u.clone().cross(d);
    const ring = (x: number, y: number, z: number): V3[] => [0, 1, 2, 3, 4].map((i) => { const a = (i / 5) * Math.PI * 2; return [x + u.x * Math.cos(a) + v.x * Math.sin(a), y + u.y * Math.cos(a) + v.y * Math.sin(a), z + u.z * Math.cos(a) + v.z * Math.sin(a)]; });
    const a = ring(x0, y0, z0), b = ring(x1, y1, z1);
    for (let i = 0; i < 5; i++) this.quad(a[i], a[(i + 1) % 5], b[(i + 1) % 5], b[i], color);
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute("aPaint", new THREE.Float32BufferAttribute(this.k, 1));
    g.computeVertexNormals();
    return g;
  }
}

/** 全長 16m・幅 3.6m の漁船。+x が船首、水面が y=0 */
function boatShape(): THREE.BufferGeometry {
  const h = new Hull(), N = 18, L = 16, W = 1.8;
  // 船の横断面を、船尾から船首へ並べる。船首ほど細く、高く反り上がる
  const at = (i: number) => {
    const t = i / N, x = -L / 2 + L * t, bow = Math.max(0, (t - 0.52) / 0.48), half = W * (0.93 + 0.07 * Math.min(1, t * 4)) * (1 - bow ** 2.3 * 0.97), rail = 1.2 + 0.12 * (1 - t) + 1.15 * bow ** 1.9;
    const flare = 0.8 - 0.35 * bow, push = 0.9 * bow ** 3;
    return { x, half, rail, low: half * flare, push };
  };
  const rows = Array.from({ length: N + 1 }, (_, i) => at(i));
  for (const side of [1, -1]) for (let i = 0; i < N; i++) {
    const a = rows[i], b = rows[i + 1], ring = (r: typeof a): V3[] => [
      [r.x - r.push * 1.1, -0.8, side * r.low * 0.55], [r.x - r.push * 0.7, 0.1, side * r.low], [r.x - r.push * 0.62, 0.3, side * (r.low + (r.half - r.low) * 0.25)],
      [r.x - r.push * 0.2, r.rail - 0.42, side * (r.low + (r.half - r.low) * 0.8)], [r.x, r.rail - 0.16, side * r.half], [r.x, r.rail, side * r.half],
    ];
    const A = ring(a), B = ring(b), colors = [RED, WHITE, WHITE, BLUE, WHITE];
    for (let k = 0; k < 5; k++) side > 0 ? h.quad(A[k], B[k], B[k + 1], A[k + 1], colors[k]) : h.quad(A[k], A[k + 1], B[k + 1], B[k], colors[k]);
    // 船べりの上と内側、甲板
    const deck = (r: typeof a) => Math.max(0.72, r.rail - 0.75), w = 0.14, inA: V3 = [a.x, a.rail, side * Math.max(0, a.half - w)], inB: V3 = [b.x, b.rail, side * Math.max(0, b.half - w)];
    const dA: V3 = [a.x, deck(a), inA[2]], dB: V3 = [b.x, deck(b), inB[2]], mA: V3 = [a.x, deck(a), 0], mB: V3 = [b.x, deck(b), 0];
    if (side > 0) { h.quad(A[5], B[5], inB, inA, WHITE); h.quad(inA, inB, dB, dA, WHITE); h.quad(dA, dB, mB, mA, DECK, 1); }
    else { h.quad(A[5], inA, inB, B[5], WHITE); h.quad(inA, dA, dB, inB, WHITE); h.quad(dA, mA, mB, dB, DECK, 1); }
  }
  const s = rows[0];
  h.quad([s.x, -0.8, -s.low], [s.x, -0.8, s.low], [s.x, s.rail, s.half], [s.x, s.rail, -s.half], WHITE);
  // 操舵室（窓を黒い帯に）と、機関室の囲い
  h.box([-2.6, 0.7, -1.02], [1.5, 1.7, 1.02], WHITE, { inset: 0.03 });
  h.box([-2.0, 1.7, -0.98], [1.3, 2.32, 0.98], GLASS, { inset: 0.05, front: 0.28 });
  for (const [x, z] of [[-1.95, 0.95], [-0.6, 0.95], [0.9, 0.95], [-1.95, -0.95], [-0.6, -0.95], [0.9, -0.95]]) h.box([x - 0.07, 1.7, z - 0.05], [x + 0.07, 2.32, z + 0.05], WHITE);
  h.box([-2.35, 2.32, -1.12], [1.42, 2.46, 1.12], WHITE, { inset: 0.03 });
  h.box([-5.0, 0.7, -0.75], [-2.6, 1.35, 0.75], WHITE, { inset: 0.08 });
  h.box([3.2, 0.85, -0.6], [4.7, 1.3, 0.6], DECK, { inset: 0.05, paint: 1 });
  // マスト・レーダー・網を巻く機械・やぐら・浮き
  h.pole([-0.9, 2.4, 0], [-0.9, 5.2, 0], 0.06, STEEL);
  h.pole([-0.9, 4.3, -0.8], [-0.9, 4.3, 0.8], 0.035, STEEL);
  h.box([-0.55, 2.75, -0.55], [-0.35, 2.9, 0.55], WHITE);
  h.pole([-0.45, 2.45, 0], [-0.45, 2.8, 0], 0.06, WHITE);
  for (const z of [1.25, -1.25]) { h.pole([-6.6, 0.8, z], [-6.6, 3.0, z], 0.055, STEEL); h.pole([-4.2, 0.8, z], [-4.2, 2.7, z], 0.045, STEEL); h.pole([-6.6, 3.0, z], [-4.2, 2.7, z], 0.04, STEEL); }
  h.pole([-6.6, 3.0, -1.25], [-6.6, 3.0, 1.25], 0.055, STEEL);
  h.box([-6.0, 0.72, -0.9], [-5.3, 1.35, 0.9], STEEL, { inset: 0.12 });
  for (let i = 0; i < 4; i++) h.box([4.9 + i * 0.32, 1.0, -0.42 + (i % 2) * 0.4], [5.2 + i * 0.32, 1.28, -0.1 + (i % 2) * 0.4], ORANGE, { inset: 0.07 });
  h.pole([6.6, 1.7, 0], [7.4, 2.55, 0], 0.05, STEEL);
  return h.geometry();
}

/** 長さ・幅・高さが1の車 */
function carShape(): THREE.BufferGeometry {
  const h = new Hull(), black: V3 = [0.03, 0.03, 0.03];
  h.box([-0.48, 0.14, -0.49], [0.49, 0.56, 0.49], DECK, { inset: 0.015, paint: 1 });
  h.box([-0.44, 0.56, -0.45], [0.24, 0.94, 0.45], GLASS, { inset: 0.05, front: 0.1 });
  h.box([-0.38, 0.93, -0.39], [0.09, 1, 0.39], DECK, { inset: 0.01, paint: 1 });
  for (const x of [-0.3, 0.32]) for (const z of [-0.45, 0.36]) h.box([x - 0.07, 0, z], [x + 0.07, 0.3, z + 0.09], black);
  return h.geometry();
}

const painted = () => patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0, side: THREE.DoubleSide }), "painted", (s) => {
  s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute float aPaint;")
    // 甲板の色は、塗った所にだけ掛ける
    .replace("#include <color_vertex>", `#include <color_vertex>
#ifdef USE_INSTANCING_COLOR
  vColor.rgb = mix(color, color * instanceColor, aPaint);
#endif`);
});

export interface BoatFleet extends ScenePart {
  /** 航跡の上を走らせる1隻。形と材質はこの部品と分け合うので、捨てるのはこちらに任せる */
  single: THREE.Object3D;
}

export async function createBoats(base: string, tier: Tier): Promise<BoatFleet> {
  const doc = await readJson<Doc>(base, "boats.json"), object = new THREE.Group(), shape = boatShape(), carForm = carShape(), material = painted();
  object.name = "boats";
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(0, 0, 0, "YXZ"), at = new THREE.Vector3(), size = new THREE.Vector3(), c = new THREE.Color();
  const paint = (r: number, g: number, b: number, k: number) => c.setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace).multiplyScalar(k);

  const fleet = new THREE.InstancedMesh(shape, material, doc.boats.length);
  fleet.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const sway = (time: number) => {
    doc.boats.forEach((b, i) => {
      const p = i * 2.4, [l, w] = b.size;
      e.set(Math.sin(time * 1.15 + p) * 0.022, -b.turn, Math.sin(time * 0.8 + p * 1.7) * 0.008);
      fleet.setMatrixAt(i, m.compose(at.set(b.at[0], Math.sin(time * 0.9 + p) * 0.05, b.at[1]), q.setFromEuler(e), size.set(l / 16, (l / 16 + 1) / 2, Math.min(w, l / 3.4) / 3.6)));
    });
    fleet.instanceMatrix.needsUpdate = true;
  };
  sway(0);
  doc.boats.forEach((b, i) => fleet.setColorAt(i, paint(...b.deck, 0.85)));

  const cars = new THREE.InstancedMesh(carForm, material, doc.cars.length);
  doc.cars.forEach(([x, z, y, l, w, turn, h, r, g, b], i) => {
    cars.setMatrixAt(i, m.compose(at.set(x, y, z), q.setFromEuler(e.set(0, -turn + (i % 2) * Math.PI, 0)), size.set(l, Math.min(2, Math.max(1.4, h)), w)));
    cars.setColorAt(i, paint(r, g, b, 1));
  });
  for (const mesh of [fleet, cars]) { mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false; object.add(mesh); }

  const single = new THREE.InstancedMesh(shape, material, 1);
  single.setMatrixAt(0, m.identity());
  single.setColorAt(0, c.setRGB(0.12, 0.36, 0.28));
  single.castShadow = single.frustumCulled = false;
  return {
    object, single,
    update(time) { if (tier !== "low") sway(time); },
    dispose() { for (const x of [shape, carForm, material, fleet, cars, single]) x.dispose(); },
  };
}
