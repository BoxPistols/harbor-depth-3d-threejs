// 港の周り：±4km の陸（点群の高さに空中写真を貼る）・街並み・木立と、その外の平野から富士山までの遠景
import * as THREE from "three";
import type { SceneRect } from "../../site/types";
import { patch } from "../engine/patch";
import type { Tier } from "../engine/types";
import { keepMapColors } from "./basemap";
import { loadPhoto, readBin, readJson } from "./files";
import type { ScenePart } from "./types";

interface AroundMeta {
  ground: { file: string; vertices: number; triangles: number };
  photo: { file: string; small: string; rect: [number, number, number, number] };
  ridge: { file: string; photo: string; turns: number; rings: number; farthest: number; rect: [number, number, number, number] };
  objects: { file: string; buildings: number; trees: number };
}

export interface SurroundingsOptions {
  /** 0 で写真、1 で地図。芯の陸と同じ値を渡すと、境目の色がそろう */
  mapOn?: THREE.IUniform<number>;
  /** 芯の写真（land.ts と同じもの）。渡すと、周りの写真の色を芯の縁に合わせて、境目を目立たなくする */
  core?: THREE.Texture;
}
export interface Surroundings extends ScenePart {
  /** 陸に貼る画像を地図などに差し替える。null で写真に戻す */
  setMap(map: THREE.Texture | null, rect?: SceneRect): void;
  /** 地図のときの、±4km の外の陸の色 */
  setFar(color: THREE.Color): void;
}

/** 写真を反射率として使うための係数。芯の陸の面（land.ts）とそろえる */
const ALBEDO = 0.8;
/** 芯の写真の範囲の半分（m） */
const CORE = 819.2;
/** 段ごとの、街並みと木の数の上限（港に近い順） */
const MOST: Record<Tier, { buildings: number; trees: number }> = {
  high: { buildings: Infinity, trees: Infinity },
  medium: { buildings: 9000, trees: 7000 },
  low: { buildings: 2500, trees: 0 },
};

/** around-ground.bin：頂点の x・y・z（int16。差分）と三角形（int16。1つ目は前の三角形との差、残りは1つ目との差） */
export function decodeAround(buf: ArrayBuffer, n: number, triangles: number) {
  const d = new Int16Array(buf, 0, n * 3), t = new Int16Array(buf, n * 6, triangles * 3);
  const position = new Float32Array(n * 3), index = new Uint32Array(triangles * 3);
  let x = 0, y = 0, z = 0, k = 0;
  for (let i = 0; i < n; i++) {
    x = ((x + d[i]) << 16) >> 16; y = ((y + d[n + i]) << 16) >> 16; z = ((z + d[2 * n + i]) << 16) >> 16;
    position[i * 3] = x / 5; position[i * 3 + 1] = y / 100; position[i * 3 + 2] = z / 5;
  }
  for (let i = 0; i < triangles; i++) {
    k += t[i];
    index[i * 3] = k; index[i * 3 + 1] = k + t[triangles + i]; index[i * 3 + 2] = k + t[2 * triangles + i];
  }
  return { position, index };
}

/** ridge.bin：向き × 距離の格子の高さ（int16。0.25m。行ごとの差分）と、面のある升の印 */
export function decodeRidge(buf: ArrayBuffer, { turns, rings, farthest, rect: [x0, z0, x1, z1] }: AroundMeta["ridge"]) {
  const h = new Int16Array(buf, 0, turns * rings), bits = new Uint8Array(buf, turns * rings * 2), wide = turns + 1;
  const position = new Float32Array(wide * rings * 3), uv = new Float32Array(wide * rings * 2), index: number[] = [];
  for (let r = 0; r < rings; r++) {
    const row = r * turns;
    for (let c = 1; c < turns; c++) h[row + c] += h[row + c - 1];
    for (let c = 0; c <= turns; c++) {
      const a = (c / turns) * Math.PI * 2, cos = Math.cos(a), sin = Math.sin(a), k = r / (rings - 1), i = r * wide + c;
      const rim = Math.min(Math.abs(cos) < 1e-9 ? Infinity : (cos > 0 ? x1 : x0) / cos, Math.abs(sin) < 1e-9 ? Infinity : (sin > 0 ? z1 : z0) / sin), far = rim * (farthest / rim) ** k;
      position[i * 3] = far * cos; position[i * 3 + 1] = h[row + (c % turns)] / 4; position[i * 3 + 2] = far * sin;
      uv[i * 2] = c / turns; uv[i * 2 + 1] = 1 - k;
    }
  }
  const bytes = Math.ceil(turns / 8);
  for (let r = 0; r < rings - 1; r++) for (let c = 0; c < turns; c++) {
    if (!(bits[r * bytes + (c >> 3)] & (128 >> (c & 7)))) continue;
    const a = r * wide + c, b = a + wide;
    index.push(a, a + 1, b, a + 1, b + 1, b);
  }
  return { position, uv, index: new Uint32Array(index) };
}

export interface Townscape { buildings: number; trees: number; box: Int16Array; tree: Int16Array }
/** around-objects.bin：建物（x・z・足もと・幅・奥行・向き・高さ・形）と木（x・z・足もと・高さ・樹冠）。int16 の列ごと */
export const decodeTown = (buf: ArrayBuffer, buildings: number, trees: number): Townscape =>
  ({ buildings, trees, box: new Int16Array(buf, 0, buildings * 8), tree: new Int16Array(buf, buildings * 16, trees * 5) });

/** 幅・奥行・高さが1の家。ridge が高さのうち屋根の分で、0 なら陸屋根。軒は壁より少し外へ出す */
function house(ridge: number, eave: number): THREE.BufferGeometry {
  const p: number[] = [], roof: number[] = [], e = 1 - ridge, o = 0.5 + eave;
  const tri = (r: number, ...v: number[][]) => { for (const q of v) { p.push(...q); roof.push(r); } };
  const quad = (r: number, a: number[], b: number[], c: number[], d: number[]) => { tri(r, a, b, c); tri(r, a, c, d); };
  const at = (x: number, y: number, z: number) => [x, y, z];
  // 壁
  quad(0, at(-0.5, 0, 0.5), at(0.5, 0, 0.5), at(0.5, e, 0.5), at(-0.5, e, 0.5));
  quad(0, at(0.5, 0, -0.5), at(-0.5, 0, -0.5), at(-0.5, e, -0.5), at(0.5, e, -0.5));
  quad(0, at(0.5, 0, 0.5), at(0.5, 0, -0.5), at(0.5, e, -0.5), at(0.5, e, 0.5));
  quad(0, at(-0.5, 0, -0.5), at(-0.5, 0, 0.5), at(-0.5, e, 0.5), at(-0.5, e, -0.5));
  if (ridge > 0) {
    tri(0, at(0.5, e, 0.5), at(0.5, e, -0.5), at(0.5, 1, 0));
    tri(0, at(-0.5, e, -0.5), at(-0.5, e, 0.5), at(-0.5, 1, 0));
    const low = e - ridge * eave * 2;
    quad(1, at(-o, low, o), at(o, low, o), at(o, 1, 0), at(-o, 1, 0));
    quad(1, at(o, low, -o), at(-o, low, -o), at(-o, 1, 0), at(o, 1, 0));
  } else quad(1, at(-0.5, 1, 0.5), at(0.5, 1, 0.5), at(0.5, 1, -0.5), at(-0.5, 1, -0.5));
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute("aRoof", new THREE.Float32BufferAttribute(roof, 1));
  g.computeVertexNormals();
  return g;
}

/** 木1本のかたまり。下をすぼめた、でこぼこの丸い形。高さと樹冠の半径が1 */
function crown(): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, 1), p = g.getAttribute("position");
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 0.86 + 0.24 * Math.abs(Math.sin(x * 5.1 + z * 3.7 + y * 4.3));
    p.setXYZ(i, x * k * (y < 0 ? 0.8 : 1), 0.56 + y * 0.44 * k, z * k * (y < 0 ? 0.8 : 1));
  }
  g.computeVertexNormals();
  return g;
}

export async function createSurroundings(base: string, tier: Tier, { mapOn = { value: 0 }, core }: SurroundingsOptions = {}): Promise<Surroundings> {
  const meta = await readJson<AroundMeta>(base, "around.json"), { ground: g, photo: p, ridge: r, objects: o } = meta;
  const [groundBin, ridgeBin, townBin, photo, mask, ridgePhoto] = await Promise.all([
    readBin(base, g.file, g.vertices * 6 + g.triangles * 6),
    readBin(base, r.file, r.turns * r.rings * 2 + Math.ceil(r.turns / 8) * (r.rings - 1)),
    readBin(base, o.file, o.buildings * 16 + o.trees * 10),
    loadPhoto(base + (tier === "high" ? p.file : p.small), tier === "high" ? 12 : 4),
    loadPhoto(base + "around-mask.webp", 1),
    loadPhoto(base + r.photo, 4),
  ]);
  mask.colorSpace = THREE.NoColorSpace;
  ridgePhoto.wrapS = THREE.RepeatWrapping;

  const object = new THREE.Group();
  object.name = "surroundings";
  const photoRect = new THREE.Vector4(p.rect[0], p.rect[1], p.rect[2] - p.rect[0], p.rect[3] - p.rect[1]);
  const uRect = { value: photoRect.clone() }, uMaskRect = { value: photoRect }, tAround = { value: photo as THREE.Texture }, tMask = { value: mask };

  // 画像は、頂点ごとの uv ではなく場面の座標から引く。写真と地図とで覆う範囲が違っても、差し替えるだけで済む
  const AROUND_GLSL = /* glsl */ `
    uniform sampler2D tAround, tMask; uniform vec4 uRect, uMaskRect; uniform float uMapOn;
    vec2 aroundUv(vec2 p, vec4 rect) { vec2 q = (p - rect.xy) / rect.zw; return vec2(q.x, 1.0 - q.y); }`;
  const withAround = (s: { uniforms: Record<string, THREE.IUniform> }) => Object.assign(s.uniforms, { tAround, tMask, uRect, uMaskRect, uMapOn: mapOn });

  // ---- ±4km の陸 ----
  const land = decodeAround(groundBin, g.vertices, g.triangles), groundShape = new THREE.BufferGeometry();
  groundShape.setAttribute("position", new THREE.BufferAttribute(land.position, 3));
  groundShape.setIndex(new THREE.BufferAttribute(land.index, 1));
  groundShape.computeVertexNormals();
  const groundMaterial = keepMapColors(patch(new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0 }), "around-ground", (s) => {
    withAround(s);
    s.uniforms.tCore = { value: core ?? null };
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec2 vPlace;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvPlace = position.xz;");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>\nvarying vec2 vPlace; uniform sampler2D tCore;
float dryHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float dryNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(dryHash(i), dryHash(i + vec2(1, 0)), f.x), mix(dryHash(i + vec2(0, 1)), dryHash(i + vec2(1, 1)), f.x), f.y); }${AROUND_GLSL.replace("uniform float uMapOn;", "")}`)
      .replace("#include <map_fragment>", `
// 海と川は、海面の描画に任せて穴を空ける
if (texture2D(tMask, aroundUv(vPlace, uMaskRect)).r < .5) discard;
diffuseColor.rgb = texture2D(tAround, aroundUv(vPlace, uRect)).rgb * mix(${ALBEDO.toFixed(2)}, 1., uMapOn);
if (uMapOn < .5) {
  // 粗い写真が近くでのっぺりしないように、砂や草の細かい濃淡を足す
  float close = 1. - smoothstep(150., 700., length(vViewPosition));
  diffuseColor.rgb *= 1. + close * ((dryNoise(vPlace * .55) - .5) * .16 + (dryNoise(vPlace * 2.7) - .5) * .2);${core ? `
  // 芯の写真とは撮った日や明るさが違うので、いちばん近い縁の色の比で合わせ、離れるにつれて元の色へ戻す
  vec2 rim = clamp(vPlace, -${CORE}, ${CORE}), off = vPlace - rim; float gap = length(off);
  if (gap < 420.) {
    vec2 out1 = gap > .01 ? off / gap : vec2(0.);
    vec3 inside = textureLod(tCore, aroundUv(rim - out1 * 16., vec4(-${CORE}, -${CORE}, ${2 * CORE}, ${2 * CORE})), 5.).rgb;
    vec3 beyond = textureLod(tAround, aroundUv(rim + out1 * 22., uRect), 3.).rgb;
    diffuseColor.rgb *= mix(vec3(1.), clamp(inside / max(beyond, .01), .55, 1.8), exp(-gap / 130.) * (1. - smoothstep(300., 420., gap)));
  }` : ""}
}`);
  }), mapOn);
  const ground = new THREE.Mesh(groundShape, groundMaterial);
  ground.receiveShadow = true;
  object.add(ground);

  // ---- 外の平野と山 ----
  const far = decodeRidge(ridgeBin, r), farShape = new THREE.BufferGeometry(), uFar = { value: new THREE.Color(0.8, 0.8, 0.78) };
  farShape.setAttribute("position", new THREE.BufferAttribute(far.position, 3));
  farShape.setAttribute("uv", new THREE.BufferAttribute(far.uv, 2));
  farShape.setIndex(new THREE.BufferAttribute(far.index, 1));
  farShape.computeVertexNormals();
  // 海抜 0m に近い遠くの平野が海面と重ならないように、少し手前にあるものとして描く
  const farMaterial = keepMapColors(patch(new THREE.MeshStandardMaterial({ map: ridgePhoto, roughness: 1, metalness: 0, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -6 }), "around-ridge", (s) => {
    s.uniforms.uFar = uFar;
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nuniform vec3 uFar;")
      .replace("#include <map_fragment>", `#include <map_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb * ${ALBEDO.toFixed(2)}, uFar, uMapOn);`);
  }), mapOn);
  const ridge = new THREE.Mesh(farShape, farMaterial);
  ridge.frustumCulled = false;
  object.add(ridge);

  // ---- 街並み ----
  const town = decodeTown(townBin, o.buildings, o.trees), most = MOST[tier], n = town.buildings, count = Math.min(n, most.buildings);
  const shapes = [house(0.3, 0.06), house(0, 0), house(0.45, 0)], groups: number[][] = [[], [], []];
  for (let i = 0; i < count; i++) groups[town.box[n * 7 + i]].push(i);
  const wallMaterial = patch(new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0 }), "around-town", (s) => {
    withAround(s);
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute float aRoof; varying vec3 vTown; varying vec4 vKind;")
      .replace("#include <begin_vertex>", `#include <begin_vertex>
vec4 place = instanceMatrix * vec4(position, 1.);
float tall = length(instanceMatrix[1].xyz);
vTown = vec3(place.x, position.y * tall, place.z);
vKind = vec4(aRoof, fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5453), (abs(normal.x) > .5 ? position.z * length(instanceMatrix[2].xyz) : position.x * length(instanceMatrix[0].xyz)), tall);`);
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>\nvarying vec3 vTown; varying vec4 vKind;${AROUND_GLSL}`)
      .replace("#include <map_fragment>", `
if (vKind.x > .5) diffuseColor.rgb = texture2D(tAround, aroundUv(vTown.xz, uRect)).rgb * ${ALBEDO.toFixed(2)};
else {
  // 壁の色は写真に写らないので、日本の家によくある白・灰・茶から、家ごとに選んだ推定
  float h = vKind.y;
  vec3 wall = h < .5 ? vec3(.52, .50, .46) : h < .78 ? vec3(.40, .37, .32) : h < .92 ? vec3(.27, .24, .21) : vec3(.42, .45, .47);
  vec2 cell = vec2(vKind.z / 2.4, vTown.y / 2.8), q = abs(fract(cell) - vec2(.5, .55));
  float fine = 1. - smoothstep(.25, .7, max(fwidth(cell.x), fwidth(cell.y)));
  float window = step(q.x, .3) * step(q.y, .2) * step(.35, fract(sin(dot(floor(cell), vec2(41.3, 17.7)) + h * 91.) * 4375.5));
  wall *= mix(.84, mix(1., .28, window), fine);
  diffuseColor.rgb = mix(wall, vec3(.62), uMapOn) * mix(.62, 1., smoothstep(0., 1.6, vTown.y));
}`);
  });
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), at = new THREE.Vector3(), size = new THREE.Vector3(), b = town.box;
  const crowd: THREE.InstancedMesh[] = [];
  groups.forEach((ids, k) => {
    if (!ids.length) return;
    const mesh = new THREE.InstancedMesh(shapes[k], wallMaterial, ids.length);
    ids.forEach((i, j) => {
      at.set(b[i] / 4, b[n * 2 + i] / 100 - 0.3, b[n + i] / 4);
      size.set(b[n * 3 + i] / 10, b[n * 6 + i] / 10 + 0.3, b[n * 4 + i] / 10);
      mesh.setMatrixAt(j, m.compose(at, q.setFromAxisAngle(up, -b[n * 5 + i] / 1000), size));
    });
    crowd.push(mesh);
  });

  // ---- 木立 ----
  const trees = Math.min(town.trees, most.trees), w = town.trees, t = town.tree, treeShape = crown();
  const treeMaterial = patch(new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0 }), "around-trees", (s) => {
    withAround(s);
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec2 vRoot; varying float vRise;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvRoot = instanceMatrix[3].xz; vRise = position.y;");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>\nvarying vec2 vRoot; varying float vRise;${AROUND_GLSL}`)
      .replace("#include <map_fragment>", `
vec3 leaf = textureLod(tAround, aroundUv(vRoot, uMaskRect), 1.).rgb;
diffuseColor.rgb = mix(mix(leaf, vec3(.055, .085, .035), .5), vec3(.36, .46, .33), uMapOn) * mix(.55, 1.25, smoothstep(.15, 1., vRise));`);
  });
  if (trees > 0) {
    const mesh = new THREE.InstancedMesh(treeShape, treeMaterial, trees);
    for (let i = 0; i < trees; i++) {
      const wide = t[w * 4 + i] / 10, turn = (i * 2.39996) % (Math.PI * 2);
      at.set(t[i] / 4, t[w * 2 + i] / 100 - 0.2, t[w + i] / 4);
      mesh.setMatrixAt(i, m.compose(at, q.setFromAxisAngle(up, turn), size.set(wide, t[w * 3 + i] / 10, wide)));
    }
    crowd.push(mesh);
  }
  for (const mesh of crowd) { mesh.frustumCulled = false; mesh.receiveShadow = true; object.add(mesh); }

  return {
    object,
    setMap(map, rect) {
      tAround.value = map ?? photo;
      if (map && rect) uRect.value.set(rect.x0, rect.z0, rect.x1 - rect.x0, rect.z1 - rect.z0);
      else uRect.value.copy(photoRect);
    },
    setFar(color) { uFar.value.copy(color); },
    dispose() {
      for (const x of [groundShape, farShape, treeShape, ...shapes, groundMaterial, farMaterial, wallMaterial, treeMaterial, photo, mask, ridgePhoto, ...crowd]) x.dispose();
    },
  };
}
