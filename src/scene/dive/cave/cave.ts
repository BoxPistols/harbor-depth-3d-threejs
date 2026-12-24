// 青の洞窟（架空の海）。形と光は別の働き手（bake.worker.ts）に計算させ、ここではその結果を描ける形にする
import * as THREE from "three";
import { dive as COLOR } from "../../../design/tokens";
import { threeColor } from "../../../design/three";
import type { Tier } from "../../engine/types";
import { TRIPLANAR, WHITE_SAND, mazeDetail, polypDetail, rockDetail } from "../details";
import { OUTPUT, colorUniform as c, diveMaterial, makeDiveUniforms, refractDown, type Optics } from "../optics";
import { Corals, type CoralRange } from "../reef/corals";
import type { Sea } from "../sea";
import { Fish, hovering, roaming } from "../school";
import { ANTHIAS, FUSILIER, SWEEPER } from "../species";
import { SunMap } from "../sunmap";
import { offRock, type Vec3 } from "../terrain";
import { runWorker } from "../work";
import type { BakeAsk, Baked } from "./bake.worker";
import { CAVE_LIGHT } from "./optics";
import { BOX, DRIFT, MOUTH, OUTSIDE, caveDistance, caveFloorBelow, inCave, swimDistance } from "./shape";

const WATER = { kd: new THREE.Vector3(0.085, 0.043, 0.03), c: new THREE.Vector3(0.115, 0.054, 0.044), tint: threeColor(COLOR.waterCave) };
/** 太陽のある向き。南南西の空から、口の中へ斜めに差し込む */
const SUN = new THREE.Vector3(-0.28, 0.72, 0.64).normalize();

const DETAILS: Record<Tier, { mesh: number; light: number; rays: number; sun: number; steps: { surface: number; backdrop: number }; mirror: number; fish: number; growth: number; range: CoralRange }> = {
  high: { mesh: 0.4, light: 1.4, rays: 48, sun: 2048, steps: { surface: 12, backdrop: 22 }, mirror: 28, fish: 1, growth: 1, range: { near: 9, far: 34 } },
  medium: { mesh: 0.5, light: 1.8, rays: 36, sun: 1024, steps: { surface: 7, backdrop: 11 }, mirror: 16, fish: 0.6, growth: 0.6, range: { near: 5, far: 24 } },
  low: { mesh: 0.65, light: 2.1, rays: 28, sun: 512, steps: { surface: 4, backdrop: 6 }, mirror: 8, fish: 0.25, growth: 0.25, range: { near: 0, far: 18 } },
};

/** 3次元の画像にする。どの端末でも補間できるよう、半精度の小数で持つ */
function volume(values: Float32Array, [w, h, d]: readonly number[], format: THREE.PixelFormat): THREE.Data3DTexture {
  const t = new THREE.Data3DTexture(Uint16Array.from(values, (v) => THREE.DataUtils.toHalfFloat(v)), w, h, d);
  t.format = format;
  t.type = THREE.HalfFloatType;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = THREE.ClampToEdgeWrapping;
  t.needsUpdate = true;
  return t;
}

/** 暗い所を持ち上げる割合。口の外の何百分の1の明るさしかない奥でも、暗さに慣れた目には岩の形が見える */
const LIFT = 0.62;
function lifted(light: Float32Array): Float32Array {
  const out = light.slice();
  for (let i = 0; i < out.length; i += 4) {
    const gain = out[i + 3] > 0 ? out[i + 3] ** (LIFT - 1) : 0;
    for (let n = 0; n < 4; n++) out[i + n] *= gain;
  }
  return out;
}

const ROCK_VERTEX = /* glsl */ `
attribute vec2 aSurface;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec2 vSurface;
void main() {
  vWorld = position;
  vNormal = normal;
  vSurface = aSurface;
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
}`;

const ROCK_FRAGMENT = /* glsl */ `
${TRIPLANAR}
${WHITE_SAND}
uniform sampler2D uRockMap;
uniform vec3 uRock, uAlgaeCoralline, uAlgaeBrown;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec2 vSurface;
void main() {
  if (vWorld.y > 0.0) discard;
  vec3 n = normalize(vNormal), coarse, fine;
  vec2 a = triplanar(uRockMap, vWorld / 3.7, n, coarse), b = triplanar(uRockMap, vWorld / 0.83, n, fine);
  float near = 1.0 - smoothstep(3.0, 14.0, length(vWorld - cameraPosition));
  vec3 rn = bumped(n, coarse * 1.5 + fine * 0.9 * near, 1.6);
  // 岩：明るい石灰岩に、石灰藻・海綿・褐色の藻がまだらに付く。くぼみは暗い
  vec3 rock = uRock * (0.55 + 0.9 * a.x) * (0.75 + 0.5 * b.x);
  rock = mix(rock, uAlgaeCoralline, smoothstep(0.5, 0.68, a.y) * 0.65);
  rock = mix(rock, uAlgaeBrown, smoothstep(0.52, 0.7, b.y * 0.5 + (1.0 - a.y) * 0.5) * 0.6);
  vec3 sn = normalize(n + fine * 0.2 * near), sand = whiteSand(vWorld.xz, b.x, sn);
  float s = smoothstep(0.35, 0.65, vSurface.y + (a.x - 0.5) * 0.35);
  n = normalize(mix(rn, sn, s));
  vec3 col = mix(rock, sand, s) * diveLight(vWorld, n, vSurface.x * mix(0.55 + 0.6 * a.x, 1.0, s));
  gl_FragColor = vec4(diveWater(col, vWorld), 1.0);
  ${OUTPUT}
}`;

export async function openCave(tier: Tier, onProgress: (v: number) => void, signal: AbortSignal): Promise<Sea> {
  const detail = DETAILS[tier], refr = refractDown(SUN);
  const worker = new Worker(new URL("./bake.worker.ts", import.meta.url), { type: "module" });
  const baked = await runWorker<BakeAsk, Baked>(worker, { mesh: detail.mesh, light: detail.light, rays: detail.rays, density: detail.growth, sun: { x: refr.x, y: refr.y, z: refr.z } }, onProgress, signal);

  const field = volume(lifted(baked.light), baked.lightSize, THREE.RGBAFormat), rockField = volume(baked.rock, baked.rockSize, THREE.RedFormat);
  const sun = new SunMap(detail.sun, 42, refr), rockMap = rockDetail();
  const span = (size: readonly number[], step: number) => new THREE.Vector3(size[0] * step, size[1] * step, size[2] * step);
  // 画像の画素の中心が、計算した点の位置に来るようにずらす
  const corner = (step: number) => new THREE.Vector3(BOX.x0 - step / 2, BOX.y0 - step / 2, BOX.z0 - step / 2);
  const optics: Optics = {
    tier, lighting: CAVE_LIGHT, steps: detail.steps, defines: { ROCK_STEPS: detail.mirror, SUN_TAPS: tier === "low" ? 2 : 8 },
    uniforms: {
      ...makeDiveUniforms(SUN, WATER), ...sun.uniforms, uChop: { value: 0.55 }, uCaustic: { value: 0.7 }, uField: { value: field }, uRockField: { value: rockField },
      uFieldMin: { value: corner(baked.lightStep) }, uFieldSpan: { value: span(baked.lightSize, baked.lightStep) },
      uRockMin: { value: corner(baked.rockStep) }, uRockSpan: { value: span(baked.rockSize, baked.rockStep) },
      uMouth: { value: new THREE.Vector3(MOUTH.x, MOUTH.y, MOUTH.z) },
    },
  };

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(baked.position, 3));
  geo.setAttribute("normal", new THREE.BufferAttribute(baked.normal, 3));
  geo.setAttribute("aSurface", new THREE.BufferAttribute(baked.surface, 2));
  geo.setIndex(new THREE.BufferAttribute(baked.index, 1));
  const rock = new THREE.Mesh(geo, diveMaterial(optics, {
    vertexShader: ROCK_VERTEX, fragmentShader: ROCK_FRAGMENT,
    uniforms: { uRockMap: { value: rockMap }, uRock: c(COLOR.rockCave), uSand: c(COLOR.sandWhite), uSandShade: c(COLOR.sand), uAlgaeCoralline: c(COLOR.algaeCoralline), uAlgaeBrown: c(COLOR.algaeBrown) },
  }));
  const skins = { polyp: polypDetail(), maze: mazeDetail() }, growth = new Corals(optics, baked.colonies, detail.range, skins);
  const inward = { facing: Math.PI, wander: 0.3, shy: 2.6, free: (p: Vec3) => p.y < -0.6 && caveDistance(p.x, p.y, p.z) > 0.4 }, many = (n: number) => Math.round(n * detail.fish);
  const fish = [
    // 口の内側の暗がりに留まる群れ。外の光を背にして、影の形で見える
    new Fish(optics, SWEEPER, [
      hovering(many(420), 5, [{ x: -3.4, y: -3.4, z: 8.5, r: 2.6, h: 1.1 }, { x: 8.6, y: -5.2, z: 7.5, r: 2, h: 1.6 }, { x: -1, y: -2.6, z: 5, r: 3, h: 0.9 }], inward),
      hovering(many(160), 9, [{ x: -11, y: -5.6, z: 7, r: 2, h: 1.2 }, { x: 10, y: -6, z: -4, r: 2.4, h: 1.2 }], inward),
    ]),
    new Fish(optics, ANTHIAS, [hovering(many(320), 11, [{ x: -2.8, y: -5.6, z: 17.5, r: 2.4, h: 1.6 }, { x: 12, y: -7.2, z: 19, r: 3, h: 1.8 }, { x: -14, y: -6.5, z: 18, r: 3, h: 2 }, { x: 5, y: -8.6, z: 21, r: 1.6, h: 0.9 }], { ...inward, facing: 1.9 })]),
    new Fish(optics, FUSILIER, [roaming(OUTSIDE, many(130), 21, 20), roaming(OUTSIDE, many(90), 33, 26)]),
  ];
  const objects = new THREE.Group().add(rock, growth.group, ...fish.map((f) => f.mesh)), middle = new THREE.Vector3(0, -9, 10);
  let shaded = false;
  /** 泳ぐ人のまわりの明るさ（光の格子から） */
  const brightness = ({ x, y, z }: { x: number; y: number; z: number }) => {
    const [w, h, d] = baked.lightSize, at = (v: number, o: number, n: number) => Math.min(n - 1, Math.max(0, Math.round((v - o) / baked.lightStep)));
    return baked.light[((at(z, BOX.z0, d) * h + at(y, BOX.y0, h)) * w + at(x, BOX.x0, w)) * 4 + 3];
  };
  return {
    optics, objects, glow: 0.12, drift: DRIFT,
    confine: offRock(swimDistance),
    floorBelow: ({ x, y, z }) => caveFloorBelow(x, y, z),
    placeAt: ({ x, z }) => `青の洞窟（架空の海）・${inCave(x, z) ? "洞窟の中" : "外の岩壁"}`,
    exposureAt: (p) => 1 / (0.24 + 0.9 * Math.min(1, brightness(p)) ** 0.5),
    reset(diver) { for (const f of fish) f.reset(diver); },
    update(dt, diver) { for (const f of fish) f.update(dt, diver); },
    prepare(gl, { x, z }) {
      growth.follow(x, z);
      if (shaded) return;
      shaded = true;
      sun.render(gl, rock, middle);
    },
    dispose() {
      geo.dispose();
      rock.material.dispose();
      [field, rockField, rockMap, sun, growth, skins.polyp, skins.maze, ...fish].forEach((item) => item.dispose());
    },
  };
}
