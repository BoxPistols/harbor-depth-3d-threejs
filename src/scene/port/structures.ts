// 陸の面に入っていない構造物：浮き消波堤、サンドバイパスの桟橋、西の防波堤の先の灯。
// 位置と高さは 2021年の写真と点群から読んだ値（m）。杭の本数と太さは写真に写らないので、標準的な間隔で置いている
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Pt } from "../../site/types";
import type { ScenePart } from "./types";

type Rgb = [number, number, number];
/** 物の反射率（リニア） */
const CONCRETE: Rgb = [0.36, 0.355, 0.33], DECK: Rgb = [0.25, 0.262, 0.255], PALE: Rgb = [0.58, 0.55, 0.51];
const STEEL: Rgb = [0.13, 0.115, 0.1], WHITE: Rgb = [0.78, 0.79, 0.78], YELLOW: Rgb = [0.72, 0.42, 0.05], GLASS: Rgb = [0.2, 0.24, 0.26];

const painted = (g: THREE.BufferGeometry, color: Rgb) => {
  const n = g.attributes.position.count, c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.set(color, i * 3);
  g.setAttribute("color", new THREE.BufferAttribute(c, 3));
  return g;
};

/** a から b へ伸びる箱。y0・y1 は a と b での上の面の高さ、side は右へずらす幅 */
function beam(a: Pt, b: Pt, width: number, y0: number, y1: number, thick: number, color: Rgb, side = 0) {
  const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz), g = new THREE.BoxGeometry(l, thick, width);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const t = p.getX(i) / l + 0.5, s = p.getZ(i) + side;
    p.setXYZ(i, a[0] + dx * t - (dz / l) * s, y0 + (y1 - y0) * t + p.getY(i) - thick / 2, a[1] + dz * t + (dx / l) * s);
  }
  g.computeVertexNormals();
  return painted(g, color);
}

const post = (x: number, z: number, y0: number, y1: number, r: number, color: Rgb, r1 = r) =>
  painted(new THREE.CylinderGeometry(r1, r, y1 - y0, 10).translate(x, (y0 + y1) / 2, z), color);

/** 灯（夜に光る所）の位置。場面が夕方の光を置くのに使う */
export const BEACON: [number, number, number] = [183.8, 11.6, 580.2];

export function createStructures(): ScenePart {
  const parts: THREE.BufferGeometry[] = [];

  // 浮き消波堤：西の泊地を斜めに横切る。水面から 1.0m 出ている。途中の (−281, −84) で2つに分かれる
  const float: Pt[] = [[-335.6, -144.4], [-281.4, -84], [-195.4, 12.8]];
  parts.push(beam(float[0], float[1], 2.6, 1.02, 1.02, 2.6, CONCRETE), beam(float[1], float[2], 2.6, 0.98, 0.98, 2.6, PALE));
  for (const [x, z] of [float[0], float[2]]) parts.push(post(x, z, 0, 3.4, 0.16, YELLOW), post(x, z, 3.1, 3.7, 0.3, YELLOW));

  // サンドバイパスの桟橋：防波堤の上から沖へ伸びる。床の高さは T.P. +9.2m、縁の立ち上がりは +0.85m
  const deck: [Pt, Pt, number, number][] = [[[-184.2, 226], [-184.2, 259], 6.6, 9.22], [[-184.8, 257.5], [-258.2, 407], 9.22, 9.22]];
  for (const [a, b, y0, y1] of deck) {
    parts.push(beam(a, b, 9.4, y0, y1, 1.3, DECK));
    for (const s of [-4.7, 4.7]) parts.push(beam(a, b, 0.45, y0 + 0.85, y1 + 0.85, 2.3, PALE, s));
  }
  const [from, to] = [deck[1][0], deck[1][1]], span = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const ux = (to[0] - from[0]) / span, uz = (to[1] - from[1]) / span;
  for (let d = 8; d < span; d += 13.4) {
    for (const s of [-3.3, 3.3]) parts.push(post(from[0] + ux * d - uz * s, from[1] + uz * d + ux * s, -14, 8.2, 0.55, STEEL));
    parts.push(beam([from[0] + ux * d + uz * 4.4, from[1] + uz * d - ux * 4.4], [from[0] + ux * d - uz * 4.4, from[1] + uz * d + ux * 4.4], 1.5, 8.1, 8.1, 1.2, CONCRETE));
  }
  // 海砂を吸い上げる管：東の縁に沿って通り、継ぎ手の所で膨らむ
  parts.push(beam(from, to, 0.55, 8.7, 8.7, 0.55, PALE, -5.3));

  // 西の防波堤の先の灯：高さ 5.2m の白い柱
  const [bx, , bz] = BEACON;
  parts.push(post(bx, bz, 6.6, 7, 1.1, CONCRETE), post(bx, bz, 7, 10.7, 0.42, WHITE, 0.32), post(bx, bz, 10.7, 10.85, 0.62, WHITE), post(bx, bz, 10.85, 11.7, 0.3, GLASS), post(bx, bz, 11.7, 11.9, 0.4, WHITE, 0.1));

  const geometry = mergeGeometries(parts)!;
  parts.forEach((g) => g.dispose());
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82 });
  const object = new THREE.Mesh(geometry, material);
  object.name = "structures";
  object.castShadow = object.receiveShadow = true;
  return { object, dispose() { geometry.dispose(); material.dispose(); } };
}
