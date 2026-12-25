// 青の洞窟（架空の海）。形と光は別の働き手（bake.worker.ts）に計算させ、ここではその結果を描ける形にする
import * as THREE from "three";
import { dive as COLOR } from "../../../design/tokens";
import { threeColor } from "../../../design/three";
import type { Tier } from "../../engine/types";
import { REEF_ROCK, TRIPLANAR, WHITE_SAND } from "../details";
import { forwardOf } from "../diver";
import { OUTPUT, colorUniform as c, diveMaterial, makeDiveUniforms, refractDown, type Optics } from "../optics";
import { makeParts } from "../parts";
import { Corals, type CoralRange } from "../reef/corals";
import type { Sea } from "../sea";
import { Fish, hovering, roaming } from "../school";
import { ANTHIAS, FUSILIER, SWEEPER } from "../species";
import { SunMap } from "../sunmap";
import { offRock, type Vec3 } from "../terrain";
import { runWorker } from "../work";
import type { BakeAsk, Baked } from "./bake.worker";
import { CAVE_LIGHT } from "./optics";
import { BOX, CRACK_MAP, DRIFT, MOUTH, OUTSIDE, caveDistance, caveFloorBelow, inCave, swimDistance } from "./shape";

const WATER = { kd: new THREE.Vector3(0.085, 0.043, 0.03), c: new THREE.Vector3(0.115, 0.054, 0.044), tint: threeColor(COLOR.waterCave) };
/** 太陽のある向き。南南西の空から、口の中へ斜めに差し込む */
const SUN = new THREE.Vector3(-0.28, 0.72, 0.64).normalize();

const DETAILS: Record<Tier, { mesh: number; light: number; rays: number; steps: { surface: number; backdrop: number }; mirror: number; shaft: number; fish: number; growth: number; range: CoralRange }> = {
  high: { mesh: 0.4, light: 1.4, rays: 48, steps: { surface: 12, backdrop: 22 }, mirror: 28, shaft: 14, fish: 1, growth: 1, range: { near: 9, far: 34 } },
  medium: { mesh: 0.5, light: 1.8, rays: 36, steps: { surface: 7, backdrop: 11 }, mirror: 20, shaft: 9, fish: 0.6, growth: 0.6, range: { near: 5, far: 24 } },
  low: { mesh: 0.65, light: 2.1, rays: 28, steps: { surface: 4, backdrop: 6 }, mirror: 10, shaft: 5, fish: 0.25, growth: 0.25, range: { near: 3, far: 18 } },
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
const LIFT = 0.42;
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
attribute vec3 aBroad;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vBroad;
varying vec2 vSurface;
void main() {
  vBroad = aBroad;
  vWorld = position;
  vNormal = normal;
  vSurface = aSurface;
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
}`;

const ROCK_FRAGMENT = /* glsl */ `
${TRIPLANAR}
${REEF_ROCK}
${WHITE_SAND}
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vBroad;
varying vec2 vSurface;
void main() {
  if (vWorld.y > 0.0) discard;
  vec3 n = normalize(vNormal), rn, fine;
  vec2 grain;
  float near = 1.0 - smoothstep(3.0, 14.0, length(vWorld - cameraPosition));
  // 薄く広がるサンゴは、光の届く口のまわりから外だけに付く
  vec3 rock = reefRock(vWorld, n, normalize(vBroad), near, outer(vWorld), rn, fine, grain);
  vec3 sn = normalize(n + fine * 0.2 * near), sand = whiteSand(vWorld.xz, grain.y, sn);
  float s = smoothstep(0.35, 0.65, vSurface.y + (grain.x - 0.5) * 0.35);
  n = normalize(mix(rn, sn, s));
  vec3 col = mix(rock, sand, s) * diveLight(vWorld, n, vSurface.x * mix(0.55 + 0.6 * grain.x, 1.0, s));
  gl_FragColor = vec4(diveWater(col, vWorld), 1.0);
  ${OUTPUT}
}`;

export async function openCave(tier: Tier, onProgress: (v: number) => void, signal: AbortSignal): Promise<Sea> {
  const detail = DETAILS[tier], refr = refractDown(SUN);
  const worker = new Worker(new URL("./bake.worker.ts", import.meta.url), { type: "module" });
  const ask: BakeAsk = { mesh: detail.mesh, light: detail.light, rays: detail.rays, density: detail.growth, sun: { x: refr.x, y: refr.y, z: refr.z } };
  const [baked, { forms, skins }] = await Promise.all([runWorker<BakeAsk, Baked>(worker, ask, onProgress, signal), makeParts(signal)]);

  const field = volume(lifted(baked.light), baked.lightSize, THREE.RGBAFormat), rockField = volume(baked.rock, baked.rockSize, THREE.RedFormat);
  const crack = new THREE.DataTexture(baked.crack.map, CRACK_MAP.size, CRACK_MAP.size, THREE.RedFormat);
  crack.minFilter = THREE.LinearMipmapLinearFilter;
  crack.magFilter = THREE.LinearFilter;
  crack.generateMipmaps = true;
  crack.unpackAlignment = 1;
  crack.needsUpdate = true;
  // 水が光を散らすので、日なたの縁は数十cmかけてぼける。粗い画像（1画素およそ16cm）を補間して使うと、その幅になる
  const sun = new SunMap(512, 42, refr);
  const span = (size: readonly number[], step: number) => new THREE.Vector3(size[0] * step, size[1] * step, size[2] * step);
  // 画像の画素の中心が、計算した点の位置に来るようにずらす
  const corner = (step: number) => new THREE.Vector3(BOX.x0 - step / 2, BOX.y0 - step / 2, BOX.z0 - step / 2);
  const optics: Optics = {
    tier, lighting: CAVE_LIGHT, steps: detail.steps, defines: { ROCK_STEPS: detail.mirror, SHAFT_STEPS: detail.shaft, SUN_TAPS: tier === "low" ? 4 : 8 },
    uniforms: {
      ...makeDiveUniforms(SUN, WATER), ...sun.uniforms, uChop: { value: 0.55 }, uCaustic: { value: 0.7 }, uField: { value: field }, uRockField: { value: rockField }, uCrack: { value: crack }, uShaft: { value: new THREE.Vector3(baked.crack.x, baked.crack.z, baked.crack.r) },
      uFieldMin: { value: corner(baked.lightStep) }, uFieldSpan: { value: span(baked.lightSize, baked.lightStep) },
      uRockMin: { value: corner(baked.rockStep) }, uRockSpan: { value: span(baked.rockSize, baked.rockStep) },
      uMouth: { value: new THREE.Vector3(MOUTH.x, MOUTH.y, MOUTH.z) },
    },
  };

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(baked.position, 3));
  geo.setAttribute("normal", new THREE.BufferAttribute(baked.normal, 3));
  geo.setAttribute("aBroad", new THREE.BufferAttribute(baked.broad, 3));
  geo.setAttribute("aSurface", new THREE.BufferAttribute(baked.surface, 2));
  geo.setIndex(new THREE.BufferAttribute(baked.index, 1));
  const rock = new THREE.Mesh(geo, diveMaterial(optics, {
    vertexShader: ROCK_VERTEX, fragmentShader: ROCK_FRAGMENT,
    uniforms: { uRockMap: { value: skins.rock }, uPolypMap: { value: skins.polyp }, uRock: c(COLOR.rockCave), uSand: c(COLOR.sandWhite), uSandShade: c(COLOR.sand), uAlgaeCoralline: c(COLOR.algaeCoralline), uAlgaeBrown: c(COLOR.algaeBrown) },
  }));
  const growth = new Corals(optics, baked.colonies, detail.range, forms, skins);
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
    // 目は、今いる所と、見ている先の明るさに慣れる。口へ近づけば外の砂が白く飛ばず、奥を向けば岩の形が見えてくる
    exposureAt: (d) => {
      const f = forwardOf(d.yaw, d.pitch), ahead = [4, 9].map((t) => brightness({ x: d.x + f.x * t, y: d.y + f.y * t, z: d.z + f.z * t }));
      return 1 / (0.15 + 0.95 * Math.sqrt(Math.min(1, 0.3 * brightness(d) + 0.35 * ahead[0] + 0.35 * ahead[1])));
    },
    reset(diver) { for (const f of fish) f.reset(diver); },
    update(dt, diver) { for (const f of fish) f.update(dt, diver); },
    prepare(gl, diver) {
      growth.follow(diver);
      if (shaded) return;
      shaded = true;
      sun.render(gl, rock, middle);
    },
    restore() { shaded = false; },
    dispose() {
      geo.dispose();
      rock.material.dispose();
      [field, rockField, crack, sun, growth, ...Object.values(skins), ...fish].forEach((item) => item.dispose());
    },
  };
}
