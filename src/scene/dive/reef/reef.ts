// 南国の海（架空の海）。サンゴ礁の形と植え付けは別の働き手（grow.worker.ts）に計算させ、ここで描ける形にする
import * as THREE from "three";
import { dive as COLOR } from "../../../design/tokens";
import { threeColor } from "../../../design/three";
import type { Tier } from "../../engine/types";
import { TRIPLANAR, WHITE_SAND, mazeDetail, polypDetail, rockDetail } from "../details";
import type { Haunt } from "../hover";
import { OPEN_SEA, OUTPUT, colorUniform as c, diveMaterial, makeDiveUniforms, refractDown, type Lighting, type Optics } from "../optics";
import { Fish, hovering, roaming } from "../school";
import type { Sea } from "../sea";
import { ANTHIAS, BUTTERFLY, CHROMIS, CLOWN, FUSILIER, IDOL, PARROT } from "../species";
import { SUNMAP_GLSL, SunMap } from "../sunmap";
import { onGround, type Vec3 } from "../terrain";
import { runWorker } from "../work";
import { Corals, type CoralRange } from "./corals";
import { Cruiser } from "./cruiser";
import type { GrowAsk, Grown } from "./grow.worker";
import { manta } from "./manta";
import { HABIT, type Colony, type Kind } from "./plant";
import { DRIFT, heightAt, reefGround, toChannel } from "./shape";
import { turtle } from "./turtle";

const WATER = { kd: new THREE.Vector3(0.062, 0.036, 0.03), c: new THREE.Vector3(0.1, 0.06, 0.05), tint: threeColor(COLOR.waterReef) };
/** 太陽のある向き。高い昼の日差し */
const SUN = new THREE.Vector3(0.42, 0.84, 0.34).normalize();
/** 日陰の画像に写す範囲の半分（m）と、描き直すまでに動ける距離（m） */
const SHADE_HALF = 26;
const SHADE_MOVE = 4;

const DETAILS: Record<Tier, GrowAsk & { range: CoralRange; sun: number; taps: number; fish: number }> = {
  high: { step: 0.5, density: 1, range: { near: 11, far: 42 }, sun: 2048, taps: 8, fish: 1 },
  medium: { step: 0.5, density: 0.7, range: { near: 7, far: 32 }, sun: 1024, taps: 4, fish: 0.6 },
  low: { step: 1, density: 0.35, range: { near: 3, far: 22 }, sun: 1024, taps: 1, fish: 0.3 },
};

/** 開けた海の光に、サンゴや岩の陰を足す */
const REEF_LIGHT: Lighting = {
  point: `${SUNMAP_GLSL}\n${OPEN_SEA.point}`,
  ray: `float sunSoft(vec3 p, vec3 n) { return sunSoft(p, n, 0.0012); }\n${OPEN_SEA.ray}`,
};

const BED_VERTEX = /* glsl */ `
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

const BED_FRAGMENT = /* glsl */ `
${TRIPLANAR}
${WHITE_SAND}
uniform sampler2D uRockMap, uPolypMap;
uniform vec3 uRock, uAlgaeCoralline, uAlgaeBrown, uTurtle;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec2 vSurface;
void main() {
  vec3 n = normalize(vNormal), coarse, fine, dots;
  vec2 a = triplanar(uRockMap, vWorld / 2.9, n, coarse), b = triplanar(uRockMap, vWorld / 0.7, n, fine), d = triplanar(uPolypMap, vWorld / 0.35, n, dots);
  float near = 1.0 - smoothstep(3.0, 14.0, length(vWorld - cameraPosition));
  // 岩：死んだサンゴの土台に、短い藻と石灰藻、薄く広がるサンゴが、まだらに付く
  vec3 unused;
  vec2 wide = triplanar(uRockMap, vWorld / 5.3 + 0.4, n, unused);
  vec3 crust = mix(mix(vec3(0.38, 0.25, 0.29), vec3(0.42, 0.37, 0.16), smoothstep(0.42, 0.47, wide.y)), vec3(0.48, 0.32, 0.18), smoothstep(0.55, 0.6, wide.y));
  vec3 rock = uRock * (0.45 + 0.9 * a.x) * (0.7 + 0.6 * b.x);
  rock = mix(rock, uAlgaeBrown, smoothstep(0.4, 0.62, b.y) * 0.55);
  rock = mix(rock, uAlgaeCoralline, smoothstep(0.5, 0.66, a.y) * 0.75);
  float grown = smoothstep(0.5, 0.56, wide.x * 0.55 + a.y * 0.55);
  rock = mix(rock, crust * (0.55 + 0.7 * d.x), grown * 0.85);
  vec3 rn = bumped(n, mix(coarse * 1.6 + fine * 1.1 * near, coarse + dots * near, grown), 1.6);
  // 砂。岩のきわには、サンゴのかけらが混じる
  vec3 sn = normalize(n + fine * 0.2 * near), sand = whiteSand(vWorld.xz, b.x, sn);
  float rubble = smoothstep(0.98, 0.7, vSurface.y) * smoothstep(0.42, 0.62, b.x + 0.25 * b.y);
  sand = mix(sand, vec3(0.44, 0.38, 0.3) * (0.5 + 0.8 * b.x), rubble * 0.8);
  float s = smoothstep(0.35, 0.65, vSurface.y + (a.x - 0.5) * 0.5);
  n = normalize(mix(rn, normalize(sn + fine * rubble), s));
  vec3 col = mix(rock, sand, s) * diveLight(vWorld, n, vSurface.x);
  // ウミガメの影。離れるほどぼける
  vec3 away = uTurtle - vWorld;
  col *= 1.0 - 0.6 * smoothstep(0.62, 0.12, length(cross(away, uSunRefr))) * smoothstep(9.0, 1.0, length(away));
  gl_FragColor = vec4(diveWater(col, vWorld), 1.0);
  ${OUTPUT}
}`;

/** ウミガメの道。潜り始めに、水路の先を横切る */
const TURTLE_PATH: readonly Vec3[] = [
  { x: -2.6, y: -5, z: 24.5 }, { x: 1.2, y: -4.6, z: 21 }, { x: 2, y: -3.9, z: 13 }, { x: 0, y: -3.9, z: 5 }, { x: -1, y: -4, z: -6 }, { x: -9, y: -3, z: -11 }, { x: -13, y: -1.9, z: 0 }, { x: -11, y: -2.8, z: 15 }, { x: -8, y: -4, z: 26 },
];

/** マンタの道。崖の縁の沖を、大きく回る */
const MANTA_PATH: readonly Vec3[] = [
  { x: 2, y: -5.4, z: -47 }, { x: 14, y: -6.2, z: -52 }, { x: 27, y: -7, z: -50 }, { x: 33, y: -8, z: -58 }, { x: 22, y: -10, z: -66 }, { x: 4, y: -9, z: -64 }, { x: -6, y: -6.5, z: -55 },
];

export async function openReef(tier: Tier, onProgress: (v: number) => void, signal: AbortSignal): Promise<Sea> {
  const detail = DETAILS[tier], worker = new Worker(new URL("./grow.worker.ts", import.meta.url), { type: "module" });
  const grown = await runWorker<GrowAsk, Grown>(worker, { step: detail.step, density: detail.density }, onProgress, signal);
  const { colonies, canopy } = grown, ground = reefGround(canopy);

  const sun = new SunMap(detail.sun, SHADE_HALF, refractDown(SUN)), skins = { polyp: polypDetail(), maze: mazeDetail() }, rockMap = rockDetail();
  const optics: Optics = {
    tier, lighting: REEF_LIGHT, defines: { SUN_MAP: 1, SUN_TAPS: detail.taps, FLOOR_DEPTH: "7.0" },
    uniforms: { ...makeDiveUniforms(SUN, WATER), ...sun.uniforms, uBounce: { value: new THREE.Color(0.5, 0.5, 0.42) }, uChop: { value: 0.8 }, uCaustic: { value: tier === "low" ? 0.7 : 1 } },
  };

  const slow = [new Cruiser(optics, turtle(TURTLE_PATH), skins.polyp), new Cruiser(optics, manta(MANTA_PATH), skins.polyp)], geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(grown.position, 3));
  geo.setAttribute("normal", new THREE.BufferAttribute(grown.normal, 3));
  geo.setAttribute("aSurface", new THREE.BufferAttribute(grown.surface, 2));
  geo.setIndex(new THREE.BufferAttribute(grown.index, 1));
  const bed = new THREE.Mesh(geo, diveMaterial(optics, {
    vertexShader: BED_VERTEX, fragmentShader: BED_FRAGMENT,
    uniforms: { uTurtle: { value: slow[0].mesh.position }, uRockMap: { value: rockMap }, uPolypMap: { value: skins.polyp }, uRock: c(COLOR.rockCave), uSand: c(COLOR.sandWhite), uSandShade: c(COLOR.sand), uAlgaeCoralline: c(COLOR.algaeCoralline), uAlgaeBrown: c(COLOR.algaeBrown) },
  }));
  const corals = new Corals(optics, colonies, detail.range, skins), solid = new THREE.Group().add(bed, corals.group);

  // 魚の居場所は、水路から見える、大きいサンゴの上に決める
  const seen = colonies.filter((k) => toChannel(k.x, k.z) < 13 && Math.max(Math.abs(k.x), Math.abs(k.z)) < 48);
  const above = (kinds: readonly Kind[], count: number, up: number, r: number, h: number, where: (k: Colony) => boolean = () => true): Haunt[] => {
    const out: Haunt[] = [];
    for (const k of seen.filter((s) => kinds.includes(s.kind) && where(s)).sort((a, b) => b.size - a.size + (Math.hypot(b.x, b.z - 20) - Math.hypot(a.x, a.z - 20)) * -0.045)) {
      if (out.length >= count) break;
      if (out.every((o) => Math.hypot(o.x - k.x, o.z - k.z) > 5)) out.push({ x: k.x, y: k.y + k.size * HABIT[k.kind].tall + up, z: k.z, r, h });
    }
    return out;
  };
  const style = { facing: -1.1, wander: 0.3, shy: 2.2, free: (p: Vec3) => p.y < -0.8 && p.y > ground.floorAt(p.x, p.z) + 0.15, floorAt: ground.floorAt };
  const many = (n: number) => Math.round(n * detail.fish), loose = { ...style, wander: 2.6 };
  const fish = [
    new Fish(optics, CHROMIS, [hovering(many(560), 3, above(["stag", "table"], 8, 0.65, 1.3, 0.55), style)]),
    new Fish(optics, ANTHIAS, [hovering(many(520), 4, above(["fan", "tree", "plate", "massive"], 8, 0.8, 1.6, 0.8, (k) => k.y > -14), { ...style, facing: 0.6 })]),
    new Fish(optics, FUSILIER, [roaming(ground, many(150), 21, 8), roaming(ground, many(80), 33, 22)]),
    new Fish(optics, BUTTERFLY, [hovering(tier === "low" ? 8 : 18, 6, above(["massive", "brain"], 8, 0.8, 0.5, 0.2), loose)]),
    new Fish(optics, IDOL, [hovering(tier === "low" ? 5 : 15, 8, above(["plate", "leather"], 5, 0.9, 0.8, 0.3), loose)]),
    new Fish(optics, PARROT, [hovering(tier === "low" ? 4 : 9, 10, above(["massive", "bush"], 8, 0.7, 0.8, 0.3), { ...loose, wander: 3.6 })]),
    new Fish(optics, CLOWN, [hovering(tier === "low" ? 9 : 24, 12, above(["anemone"], 8, 0.06, 0.24, 0.1), { ...style, wander: 0.12, shy: 0.7 })]),
  ];
  const objects = new THREE.Group().add(solid, ...[...slow, ...fish].map((f) => f.mesh));
  const shade = new THREE.Vector3(Infinity, -7, Infinity);
  return {
    optics, objects, glow: 0.12, drift: DRIFT,
    confine: onGround(ground),
    floorBelow: ({ x, z }) => heightAt(canopy, x, z),
    placeAt: ({ x, z }) => `南国の海（架空の海）・${z < -30 ? "崖の縁" : heightAt(canopy, x, z, canopy.sand) > 0.5 ? "砂地" : "サンゴ礁"}`,
    // lowは、仕上げのにじみが無い分だけ明るくする
    exposureAt: ({ y }) => (tier === "low" ? 0.72 : 0.6) / (0.45 + 0.55 * Math.exp(0.045 * y)),
    reset(diver) { for (const s of slow) s.reset(); for (const f of fish) f.reset(diver); },
    update(dt, diver) { for (const s of slow) s.update(dt); for (const f of fish) f.update(dt, diver); },
    prepare(gl, { x, y, z }) {
      corals.follow({ x, y, z });
      if (Math.hypot(x - shade.x, z - shade.z) < SHADE_MOVE) return;
      sun.render(gl, solid, shade.set(x, -7, z));
    },
    dispose() {
      geo.dispose();
      bed.material.dispose();
      [sun, corals, ...slow, rockMap, skins.polyp, skins.maze, ...fish].forEach((item) => item.dispose());
    },
  };
}
