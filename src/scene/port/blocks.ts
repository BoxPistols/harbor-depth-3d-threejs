// 防波堤の消波ブロック：点群から拾った頭の位置（blocks.bin）に、4本足のコンクリートの形を置く。形と向きは写真に合わせた推定
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { patch } from "../engine/patch";
import type { Tier } from "../engine/types";
import { readBin } from "./files";
import type { ScenePart } from "./types";

export interface Blocks { count: number; x: Float32Array; z: Float32Array; y: Float32Array; big: Uint8Array; tone: Float32Array }

/** blocks.bin：数（uint32）、x・z（int16。5cm）、頭の高さ（int16。1cm）、大きい方か、写真の明るさ */
export function decodeBlocks(buf: ArrayBuffer): Blocks {
  const count = new Uint32Array(buf, 0, 1)[0], at = new Int16Array(buf, 4, count * 3), rest = new Uint8Array(buf, 4 + count * 6);
  return {
    count, x: Float32Array.from(at.subarray(0, count), (v) => v / 20), z: Float32Array.from(at.subarray(count, count * 2), (v) => v / 20),
    y: Float32Array.from(at.subarray(count * 2), (v) => v / 100), big: rest.subarray(0, count), tone: Float32Array.from(rest.subarray(count, count * 2), (v) => v / 255),
  };
}

/** 根もとのふたは、ほかの足に隠れて見えないので省く */
function tip(leg: THREE.CylinderGeometry, sides: number): THREE.BufferGeometry {
  leg.setIndex([...leg.index!.array].slice(0, sides * 9));
  const g = leg.toNonIndexed();
  leg.dispose();
  return g;
}

/** 足の長さが1の消波ブロック */
function block(sides: number): THREE.BufferGeometry {
  const legs = [[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]].map((v) => {
    const d = new THREE.Vector3(...(v as [number, number, number])).normalize();
    return tip(new THREE.CylinderGeometry(0.29, 0.45, 1.06, sides, 1), sides).translate(0, 0.47, 0).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d));
  });
  const g = mergeGeometries(legs);
  legs.forEach((l) => l.dispose());
  return g;
}

/** 弱い端末では、陸の面のでこぼこと写真だけで見せる */
export async function createBlocks(base: string, tier: Tier): Promise<ScenePart> {
  if (tier === "low") return { object: new THREE.Group(), dispose() {} };
  return blockMesh(decodeBlocks(await readBin(base, "blocks.bin")), tier);
}

/** 位置の並びに、ブロックを置く */
export function blockMesh(b: Blocks, tier: Tier) {
  const shape = block(tier === "high" ? 8 : 5);
  const material = patch(new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0 }), "blocks", (s) => {
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vBlock; varying float vHigh;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvBlock = position * 2.4 + instanceMatrix[3].xyz; vHigh = (instanceMatrix * vec4(position, 1.)).y;");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>
varying vec3 vBlock; varying float vHigh;
float bHash(vec3 p) { p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
float bNoise(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); vec2 e = vec2(0, 1);
  return mix(mix(mix(bHash(i), bHash(i + e.yxx), f.x), mix(bHash(i + e.xyx), bHash(i + e.yyx), f.x), f.y), mix(mix(bHash(i + e.xxy), bHash(i + e.yxy), f.x), mix(bHash(i + e.xyy), bHash(i + e.yyy), f.x), f.y), f.z); }`)
      .replace("#include <map_fragment>", `
float stain = bNoise(vBlock * .9), pit = bNoise(vBlock * 6.);
diffuseColor.rgb *= mix(.66, 1.16, stain) * mix(.88, 1.1, pit);
// 潮のかかる高さは、海藻と濡れで黒ずむ
diffuseColor.rgb *= mix(vec3(.30, .31, .25), vec3(1.), smoothstep(.1, 1.7 + stain * .8, vHigh));`);
  });
  const mesh = new THREE.InstancedMesh(shape, material, b.count);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), at = new THREE.Vector3(), size = new THREE.Vector3(), c = new THREE.Color();
  for (let i = 0; i < b.count; i++) {
    const h = (k: number) => { const v = Math.sin(b.x[i] * 12.9898 + b.z[i] * 78.233 + k * 37.719) * 43758.5453; return v - Math.floor(v); };
    const s = b.big[i] ? 1.5 + h(4) * 0.2 : 0.8 + h(4) * 0.12;
    q.setFromEuler(e.set(h(1) * 6.283, h(2) * 6.283, h(3) * 6.283));
    mesh.setMatrixAt(i, m.compose(at.set(b.x[i], b.y[i] - s * 0.62, b.z[i]), q, size.set(s, s, s)));
    const k = 0.24 + 0.12 * b.tone[i] + 0.05 * h(5);
    mesh.setColorAt(i, c.setRGB(k * 1.04, k * 0.98, k * 0.88));
  }
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  mesh.name = "blocks";
  return { object: mesh, dispose() { shape.dispose(); material.dispose(); mesh.dispose(); } };
}
