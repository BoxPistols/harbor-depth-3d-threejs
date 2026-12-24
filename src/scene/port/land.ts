// 陸の面：実測の高さの三角形に、空中写真（または地図）を貼る。岸壁・防波堤の縦の面もここで立てる
import * as THREE from "three";
import type { SiteMeta } from "../../site/types";
import { patch } from "../engine/patch";

/** 写真を貼る範囲の半分（m）。photo.webp は東西南北 ±819.2m */
export const PHOTO_HALF = 819.2;

/** land.bin：頂点の x・y・z（int16。差分）と、三角形の番号（int32。差分） */
export function decodeLand(buf: ArrayBuffer, meta: SiteMeta["land"]) {
  const n = meta.vertices, d = new Int16Array(buf, 0, n * 3);
  const position = new Float32Array(n * 3), uv = new Float32Array(n * 2);
  let x = 0, y = 0, z = 0;
  for (let i = 0; i < n; i++) {
    x = ((x + d[i]) << 16) >> 16; y = ((y + d[n + i]) << 16) >> 16; z = ((z + d[2 * n + i]) << 16) >> 16;
    position.set([x / 20, y / 100, z / 20], i * 3);
    uv[i * 2] = x / 20 / (2 * PHOTO_HALF) + 0.5;
    uv[i * 2 + 1] = 0.5 - z / 20 / (2 * PHOTO_HALF);
  }
  const t = new Int32Array(buf.slice(n * 6)), index = new Uint32Array(meta.triangles * 3);
  let k = 0;
  for (let i = 0; i < index.length; i++) { k += t[i]; index[i] = k; }
  return { position, uv, index };
}

export interface Land {
  object: THREE.Group;
  materials: THREE.Material[];
  /** 貼る画像を差し替える（写真 ↔ 地図）。strength は写真らしい色の調整をどれだけかけるか */
  setMap(map: THREE.Texture, photo: boolean): void;
  /**
   * 岸壁と防波堤の縦の面の見せ方。stretch は海面より下を伸ばす倍率で、海底を強調して描くときに、面の下に隙間が空かないようにする。
   * soft は陰影をならす割合（0〜1）。1m ほどの辺が続く防波堤は、粘土の色では面ごとの明暗が目立つので、並びの平均の向きに寄せる
   */
  setWalls(stretch: number, soft: number): void;
  dispose(): void;
}

/** 写真を反射率として使うための係数。写真は明るめに現像されているので、実際の反射率に近づける */
const ALBEDO = 0.8;

/**
 * 写真には、撮ったときの建物や木の影が写っている。昼の太陽はその影と同じ向きに置いてあるので、
 * そのまま3Dの影を重ねると、同じ影が2重に暗くなる。写真がすでに暗い所ほど、3Dの影を弱める
 */
export const SHADOW_CALL = /\? (getShadow\( directionalShadowMap\[ i \][^;]*\)) : 1\.0;/;
const lightsWithPhotoShadow = () => THREE.ShaderChunk.lights_fragment_begin.replace(SHADOW_CALL, "? mix( 1.0, $1, landBare ) : 1.0;");

/** 縦の面の法線を、つながった前後12枚までの、長さで重みを付けた平均に置き換える。5m より長い辺（岸壁）は、角が丸く見えないようにそのまま残す */
function softenWalls(p: Float32Array, normals: Float32Array, out: Float32Array) {
  const n = p.length / 12, length = (i: number) => Math.hypot(p[i * 12 + 3] - p[i * 12], p[i * 12 + 5] - p[i * 12 + 2]);
  const joined = (i: number) => i > 0 && i < n && Math.hypot(p[i * 12] - p[i * 12 - 9], p[i * 12 + 2] - p[i * 12 - 7]) < 0.1;   // 前の面の終わりから始まるか
  out.set(normals);
  for (let i = 0; i < n; i++) {
    if (length(i) > 5) continue;
    let from = i, to = i;
    while (i - from < 12 && joined(from) && length(from - 1) <= 5) from--;
    while (to - i < 12 && joined(to + 1) && length(to + 1) <= 5) to++;
    let x = 0, z = 0;
    for (let k = from; k <= to; k++) { x += normals[k * 12] * length(k); z += normals[k * 12 + 2] * length(k); }
    const l = Math.hypot(x, z);
    if (l > 0.1) for (let k = 0; k < 4; k++) out.set([x / l, 0, z / l], i * 12 + k * 3);
  }
}

export function createLand(land: ReturnType<typeof decodeLand>, walls: Int16Array, wallCount: number, photo: THREE.Texture): Land {
  const object = new THREE.Group();
  object.name = "land";
  const uPhoto = { value: 1 };

  const ground = new THREE.BufferGeometry();
  ground.setAttribute("position", new THREE.BufferAttribute(land.position, 3));
  ground.setAttribute("uv", new THREE.BufferAttribute(land.uv, 2));
  ground.setIndex(new THREE.BufferAttribute(land.index, 1));
  ground.computeVertexNormals();
  const groundMaterial = patch(new THREE.MeshStandardMaterial({ map: photo, roughness: 0.93, metalness: 0 }), "land", (s) => {
    s.uniforms.uPhoto = uPhoto;
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vLand;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvLand = position;");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>
uniform float uPhoto; varying vec3 vLand; float landBare = 1.;
float landHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float landNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(landHash(i), landHash(i + vec2(1, 0)), f.x), mix(landHash(i + vec2(0, 1)), landHash(i + vec2(1, 1)), f.x), f.y); }`)
      .replace("#include <map_fragment>", `#include <map_fragment>
{
  vec3 c = diffuseColor.rgb;
  landBare = mix(1., smoothstep(.025, .11, dot(c, vec3(.2126, .7152, .0722))), uPhoto);
  float near = 1. - smoothstep(120., 420., length(vViewPosition));
  // 写真の1画素（40cm）より近づいたときに、のっぺりしないよう砂粒ほどの濃淡を足す
  float grain = landNoise(vLand.xz * 3.1) * .55 + landNoise(vLand.xz * 11.) * .45;
  c *= 1. + uPhoto * near * (grain - .5) * .34;
  // 水ぎわは濡れて暗い
  float wet = 1. - smoothstep(.15, .75, vLand.y);
  c *= mix(1., .82, wet * uPhoto);
  diffuseColor.rgb = c * mix(1., ${ALBEDO.toFixed(2)}, uPhoto);
}`)
      .replace("#include <lights_fragment_begin>", lightsWithPhotoShadow())
      .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, .45, (1. - smoothstep(.1, .5, vLand.y)) * uPhoto);`);
  });
  const top = new THREE.Mesh(ground, groundMaterial);
  top.receiveShadow = true;
  top.castShadow = true;
  object.add(top);

  // 縦の面。1辺につき四角1枚。法線は海の側を向く
  const p = new Float32Array(wallCount * 12), nrm = new Float32Array(wallCount * 12), soft = new Float32Array(wallCount * 12), uv = new Float32Array(wallCount * 8);
  const idx = new Uint32Array(wallCount * 6);
  for (let i = 0; i < wallCount; i++) {
    const [ax, az, ay, bx, bz, by] = [walls[i * 6] / 20, walls[i * 6 + 1] / 20, walls[i * 6 + 2] / 100, walls[i * 6 + 3] / 20, walls[i * 6 + 4] / 20, walls[i * 6 + 5] / 100];
    p.set([ax, ay, az, bx, by, bz, ax, WALL_BOTTOM, az, bx, WALL_BOTTOM, bz], i * 12);
    const l = Math.hypot(bx - ax, bz - az) || 1;
    for (let k = 0; k < 4; k++) nrm.set([(bz - az) / l, 0, -(bx - ax) / l], i * 12 + k * 3);
    uv.set([0, ay, l, by, 0, WALL_BOTTOM, l, WALL_BOTTOM], i * 8);
    idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 1, i * 4 + 3, i * 4 + 2], i * 6);
  }
  softenWalls(p, nrm, soft);
  const wall = new THREE.BufferGeometry();
  wall.setAttribute("position", new THREE.BufferAttribute(p, 3));
  wall.setAttribute("normal", new THREE.BufferAttribute(nrm, 3));
  wall.setAttribute("soft", new THREE.BufferAttribute(soft, 3));
  wall.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  wall.setIndex(new THREE.BufferAttribute(idx, 1));
  const uStretch = { value: 1 }, uSoft = { value: 0 };
  const wallMaterial = patch(new THREE.MeshStandardMaterial({ color: new THREE.Color(0.3, 0.285, 0.26), roughness: 0.88, side: THREE.DoubleSide }), "wall", (s) => {
    Object.assign(s.uniforms, { uStretch, uSoft });
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nuniform float uStretch, uSoft; attribute vec3 soft;")
      .replace("#include <beginnormal_vertex>", "vec3 objectNormal = normalize(mix(normal, soft, uSoft));")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nif (transformed.y < 0.) transformed.y *= uStretch;");
  });
  const side = new THREE.Mesh(wall, wallMaterial);
  side.receiveShadow = true;
  side.castShadow = true;
  object.add(side);

  return {
    object,
    materials: [groundMaterial, wallMaterial],
    setMap(map, isPhoto) { groundMaterial.map = map; uPhoto.value = isPhoto ? 1 : 0; },
    setWalls(stretch, soft) { uStretch.value = stretch; uSoft.value = soft; },
    dispose() { ground.dispose(); wall.dispose(); groundMaterial.dispose(); wallMaterial.dispose(); },
  };
}

/** 縦の面の下の端（m）。測った海底より深い所まで下ろす */
export const WALL_BOTTOM = -12;
