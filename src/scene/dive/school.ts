// 魚の群れの描画。1種類の形を、群れの数だけ並べて描く（インスタンス）。
// 位置と向きは fish.ts（回遊する群れ）と hover.ts（その場に留まる群れ）の計算から受け取り、
// 体をくねらせる動きは頂点シェーダーで付ける
import * as THREE from "three";
import { makeSchool, moveSchoolNear, stepSchool } from "./fish";
import { makeHover, stepHover, type Haunt, type HoverStyle } from "./hover";
import { OUTPUT, diveMaterial, type Optics } from "./optics";
import { fishGeometry, type Species } from "./species";
import type { Ground, Vec3 } from "./terrain";

/** 1つの群れ。dirは向き（長さは揃えていない） */
interface Shoal {
  n: number;
  pos: Float32Array;
  dir: Float32Array;
  phase: Float32Array;
  /** 見える距離にいるか。遠い群れは、動かさず、描かない */
  near(diver: Vec3): boolean;
  step(dt: number, diver: Vec3): void;
  /** 泳ぐ人を置き直したとき */
  reset?(diver: Vec3): void;
}

/** 回遊する群れ。泳ぐ人から離れすぎると、近くを横切るように移る。nearは、潜り始めに置く距離（m） */
export function roaming(ground: Ground, n: number, seed: number, near: number): Shoal {
  const s = makeSchool(n, seed, { x: 0, y: 0, z: 0 }, ground);
  return { n, pos: s.pos, dir: s.vel, phase: s.phase, near: () => true, step: (dt, diver) => stepSchool(s, dt, diver, ground), reset: (diver) => moveSchoolNear(s, diver, ground, near) };
}

/** その場に留まる群れを見せる距離（m）。水の中で、小さい魚が見分けられなくなる遠さ */
const SIGHT = 32;

/** その場に留まる群れ */
export function hovering(n: number, seed: number, haunts: readonly Haunt[], style: HoverStyle): Shoal {
  const h = makeHover(n, seed, haunts, style);
  return { n, pos: h.pos, dir: h.dir, phase: h.phase, near: (diver) => haunts.some((p) => Math.hypot(p.x - diver.x, p.y - diver.y, p.z - diver.z) < SIGHT), step: (dt, diver) => stepHover(h, dt, diver) };
}

const VERTEX = /* glsl */ `
attribute float aPhase, aFin;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vLocal;
varying float vFin;
void main() {
  vec3 p = position;
  // 体をくねらせる：頭はほとんど動かず、尾へ向かって大きく振れる。波は頭から尾へ伝わる
  float sway = 0.1 * (0.1 + (1.0 - smoothstep(-0.5, 0.35, p.x)));
  float wave = aPhase + p.x * 5.6;
  p.z += sin(wave) * sway;
  // 曲がった体に合わせて、法線も傾ける
  float lean = cos(wave) * 5.6 * sway;
  vec3 n = normalize(vec3(normal.x - normal.z * lean, normal.y, normal.z + normal.x * lean));
  mat4 m = modelMatrix * instanceMatrix;
  vec4 w = m * vec4(p, 1.0);
  vWorld = w.xyz;
  vNormal = normalize(mat3(m) * n);
  vLocal = position;
  vFin = aFin;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const fragment = (s: Species) => /* glsl */ `
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vLocal;
varying float vFin;
vec3 paint(vec3 p, float fin) {${s.paint}
}
void main() {
  vec3 n = normalize(gl_FrontFacing ? vNormal : -vNormal);
  vec3 albedo = paint(vLocal, vFin);
  // 目：黒い瞳と、明るい縁
  float eye = length(vLocal.xy - vec2(${(0.5 - s.eye[0] * 0.8).toFixed(3)}, ${s.eye[1].toFixed(3)})) / ${s.eye[2].toFixed(3)};
  albedo = mix(albedo, vec3(0.6, 0.55, 0.4), step(vFin, 0.0) * (1.0 - smoothstep(0.92, 1.0, eye)));
  albedo = mix(albedo, vec3(0.005), step(vFin, 0.0) * (1.0 - smoothstep(0.62, 0.7, eye)));
  vec3 col = albedo * (diveLight(vWorld, n, 1.0) * 0.85 + ambientLight(vWorld, -n) * 0.25);
  // ひれは薄く、裏からの光が透ける
  col += albedo * vFin * diveLight(vWorld, -n, 1.0) * 0.35;
  // 銀色のうろこは鏡のように、まわりの明るさを映す。向きを変えた時に、海面の光を返してきらめく
  vec3 r = reflect(normalize(vWorld - cameraPosition), n);
  col += ambientLight(vWorld, r) * ${s.shine.toFixed(2)} * (0.5 + 0.9 * smoothstep(0.4, 0.9, r.y)) * (1.0 - vFin) * mix(vec3(1.0), albedo * 1.6, 0.5);
  gl_FragColor = vec4(diveWater(col, vWorld), 1.0);
  ${OUTPUT}
}`;

/** 1種類の魚。いくつかの群れを、1つの描画にまとめる */
export class Fish {
  readonly mesh: THREE.InstancedMesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private sizes: Float32Array;
  private phase: THREE.InstancedBufferAttribute;

  constructor(o: Optics, species: Species, private shoals: readonly Shoal[]) {
    const total = shoals.reduce((sum, s) => sum + s.n, 0);
    // 体の大きさは、群れごとに少し違い、1匹ずつでもばらつく
    this.sizes = Float32Array.from(shoals.flatMap((s, i) => Array.from({ length: s.n }, (_, k) => species.length * (0.86 + 0.16 * (i % 3)) * (0.86 + 0.28 * ((k * 0.618034) % 1)))));
    // 小さい魚は、mediumでも粗い形で足りる
    const geo = fishGeometry(species, o.tier === "low" || (o.tier === "medium" && species.length < 0.15));
    this.phase = new THREE.InstancedBufferAttribute(new Float32Array(total), 1);
    this.phase.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute("aPhase", this.phase);
    this.mesh = new THREE.InstancedMesh(geo, diveMaterial(o, { vertexShader: VERTEX, fragmentShader: fragment(species), side: THREE.DoubleSide }), total);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
  }

  /** 泳ぐ人を置き直したときに、回遊する群れを見える距離へ移す */
  reset(diver: Vec3) {
    for (const s of this.shoals) s.reset?.(diver);
    this.write(diver);
  }

  update(dt: number, diver: Vec3) {
    for (const s of this.shoals) if (s.near(diver)) s.step(dt, diver);
    this.write(diver);
  }

  /** 位置と向きから、1匹ずつの置き方（行列）を書く。体の前（+x）を進む向きに合わせ、背（+y）は上に保つ */
  private write(diver: Vec3) {
    const m = this.mesh.instanceMatrix.array, ph = this.phase.array;
    let at = 0, first = 0;
    for (const s of this.shoals) {
      const seen = s.near(diver);
      for (let i = 0; seen && i < s.n; i++, at++) {
        const i3 = i * 3, o = at * 16, size = this.sizes[first + i];
        let fx = s.dir[i3], fy = s.dir[i3 + 1], fz = s.dir[i3 + 2];
        const fl = Math.hypot(fx, fy, fz) || 1;
        fx /= fl; fy /= fl; fz /= fl;
        // 横の向き＝進む向き×真上。背の向き＝横×進む向き
        let rx = -fz, rz = fx;
        const rl = Math.hypot(rx, rz) || 1;
        rx /= rl; rz /= rl;
        const ux = -rz * fy, uy = rz * fx - rx * fz, uz = rx * fy;
        m[o] = fx * size; m[o + 1] = fy * size; m[o + 2] = fz * size; m[o + 3] = 0;
        m[o + 4] = ux * size; m[o + 5] = uy * size; m[o + 6] = uz * size; m[o + 7] = 0;
        m[o + 8] = rx * size; m[o + 9] = 0; m[o + 10] = rz * size; m[o + 11] = 0;
        m[o + 12] = s.pos[i3]; m[o + 13] = s.pos[i3 + 1]; m[o + 14] = s.pos[i3 + 2]; m[o + 15] = 1;
        ph[at] = s.phase[i];
      }
      first += s.n;
    }
    this.mesh.count = at;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.phase.needsUpdate = true;
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.mesh.dispose();
  }
}
