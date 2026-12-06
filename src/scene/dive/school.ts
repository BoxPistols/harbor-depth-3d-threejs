// 回遊魚の群れの描画。1匹の形を、群れの数だけ並べて描く（インスタンス）。
// 位置と向きはfish.tsの計算から受け取り、体をくねらせる動きは頂点シェーダーで付ける
import * as THREE from "three";
import { dive as COLOR } from "../../design/tokens";
import { makeSchool, moveSchoolNear, stepSchool, type School, type Vec3 } from "./fish";
import { OUTPUT, colorUniform as c, diveMaterial, type DiveUniforms } from "./optics";
import { merge } from "./structures";
import { floorY } from "./world";

/** 魚の全長（m）。形は全長1.16で作ってあるので、この比で縮める */
const BODY_LENGTH = 0.22;
const MODEL_LENGTH = 1.16;

/** 魚の形：頭（+x）から尾（-x）へ伸びる、左右に薄い紡錘形の体に、二またの尾びれと背びれを付ける */
function makeFishGeometry(low: boolean): THREE.BufferGeometry {
  // 体の断面の高さの半分（頭の先→尾の付け根）
  const profile = [[0, 0.004], [0.05, 0.05], [0.16, 0.092], [0.32, 0.115], [0.52, 0.1], [0.72, 0.066], [0.88, 0.036], [1, 0.02]];
  const around = low ? 6 : 8;
  const pos: number[] = [], index: number[] = [];
  for (const [t, half] of profile) {
    for (let k = 0; k < around; k++) {
      const a = (k / around) * Math.PI * 2;
      // 横幅は高さの半分ほど（左右に薄い）
      pos.push(0.5 - t * 0.92, Math.sin(a) * half, Math.cos(a) * half * 0.52);
    }
  }
  for (let r = 0; r < profile.length - 1; r++) {
    for (let k = 0; k < around; k++) {
      const a = r * around + k, b = r * around + ((k + 1) % around), c2 = a + around, d = b + around;
      // 外から見て反時計回りに並べる（面の表が外を向く）
      index.push(a, b, c2, b, d, c2);
    }
  }
  const body = new THREE.BufferGeometry();
  body.setAttribute("position", new THREE.BufferAttribute(new Float32Array(pos), 3));
  body.setIndex(index);
  body.computeVertexNormals();

  // ひれは厚みの無い面（表と裏の両方から見える描き方にする）
  const fin = (points: number[][]) => {
    // 三角形ごとに、+zの側から見て反時計回りになるよう並べ直す（法線の向きとそろえる）
    for (let i = 0; i < points.length; i += 3) {
      const [a, b, c2] = [points[i], points[i + 1], points[i + 2]];
      if ((b[0] - a[0]) * (c2[1] - a[1]) - (b[1] - a[1]) * (c2[0] - a[0]) < 0) { points[i + 1] = c2; points[i + 2] = b; }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(points.flatMap(([x, y]) => [x, y, 0])), 3));
    g.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(points.flatMap(() => [0, 0, 1])), 3));
    return g;
  };
  const tail = fin([[-0.42, 0.02], [-0.54, 0], [-0.66, 0.17], [-0.42, 0.02], [-0.42, -0.02], [-0.54, 0], [-0.42, -0.02], [-0.66, -0.17], [-0.54, 0]]);
  const dorsal = fin([[0.14, 0.108], [-0.14, 0.094], [-0.04, 0.175]]);
  return merge([body, tail, dorsal]);
}

const FISH_VERTEX = /* glsl */ `
attribute float aPhase;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vLocal;
void main() {
  vec3 p = position;
  // 体をくねらせる：頭はほとんど動かず、尾へ向かって大きく振れる。波は頭から尾へ伝わる
  float sway = 0.12 * (0.12 + (1.0 - smoothstep(-0.66, 0.4, p.x)));
  float wave = aPhase + p.x * 5.2;
  p.z += sin(wave) * sway;
  // 曲がった体に合わせて、法線も傾ける
  float lean = cos(wave) * 5.2 * sway;
  vec3 n = normalize(vec3(normal.x - normal.z * lean, normal.y, normal.z + normal.x * lean));
  mat4 m = modelMatrix * instanceMatrix;
  vec4 w = m * vec4(p, 1.0);
  vWorld = w.xyz;
  vNormal = normalize(mat3(m) * n);
  vLocal = position;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const FISH_FRAGMENT = /* glsl */ `
uniform vec3 uFishBack, uFishBelly;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vLocal;
void main() {
  vec3 n = normalize(gl_FrontFacing ? vNormal : -vNormal);
  // 背は暗い青緑、腹は銀白。上から見ると暗い海に、下から見ると明るい海面に溶け込む色分け
  float back = smoothstep(-0.015, 0.06, vLocal.y);
  vec3 albedo = mix(uFishBelly, uFishBack, back);
  vec3 col = albedo * diveLight(vWorld, n);
  // 銀色のうろこは鏡のように、まわりの水の明るさを映す。向きを変えた時に、海面の光を返してきらめく
  vec3 v = normalize(vWorld - cameraPosition);
  vec3 r = reflect(v, n);
  float depth = max(-vWorld.y, 0.0);
  vec3 mirror = inscatter(depth, r, 40.0) * 2.2 + smoothstep(0.5, 0.8, r.y) * (uSkyZenith * 0.9 + uSunColor * 0.5) * exp(-uKd * depth);
  col += mirror * (0.75 - 0.5 * back);
  gl_FragColor = vec4(diveWater(col, vWorld), 1.0);
  ${OUTPUT}
}`;

/** 回遊魚の群れ。いくつかの群れを、1つの描画にまとめる */
export class Fish {
  readonly mesh: THREE.InstancedMesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private schools: School[];
  private sizes: Float32Array;
  private phase: THREE.InstancedBufferAttribute;

  constructor(u: DiveUniforms, low: boolean, diver: Vec3) {
    // 群れごとに数を変える。描画の軽い設定では減らす
    const counts = low ? [70, 50] : [170, 120, 90];
    this.schools = counts.map((n, i) => makeSchool(n, 101 + i * 37, diver, floorY));
    const total = counts.reduce((a, b) => a + b, 0);
    // 体の大きさは、群れごとに少し違い、1匹ずつでもばらつく
    this.sizes = new Float32Array(total);
    let at = 0;
    this.schools.forEach((s, i) => {
      for (let k = 0; k < s.n; k++) this.sizes[at++] = (BODY_LENGTH / MODEL_LENGTH) * (0.85 + 0.2 * i) * (0.88 + 0.24 * ((k * 0.618034) % 1));
    });
    const geo = makeFishGeometry(low);
    this.phase = new THREE.InstancedBufferAttribute(new Float32Array(total), 1);
    this.phase.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute("aPhase", this.phase);
    const material = diveMaterial(u, {
      low,
      shafts: 0,
      vertexShader: FISH_VERTEX,
      fragmentShader: FISH_FRAGMENT,
      uniforms: { uFishBack: c(COLOR.fishBack), uFishBelly: c(COLOR.fishBelly) },
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.InstancedMesh(geo, material, total);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.reset(diver);
  }

  /** 群れを、泳ぐ人のまわり（見える距離）へ置き直す（潜るポイントを変えたとき） */
  reset(diver: Vec3) {
    this.schools.forEach((s, i) => moveSchoolNear(s, diver, floorY, 9 + i * 6));
    this.write();
  }

  update(dt: number, diver: Vec3) {
    for (const s of this.schools) stepSchool(s, dt, diver, floorY);
    this.write();
  }

  /** 位置と泳ぐ向きから、1匹ずつの置き方（行列）を書く。体の前（+x）を進む向きに合わせ、背（+y）は上に保つ */
  private write() {
    const m = this.mesh.instanceMatrix.array, ph = this.phase.array;
    let at = 0;
    for (const s of this.schools) {
      for (let i = 0; i < s.n; i++, at++) {
        const i3 = i * 3, o = at * 16, size = this.sizes[at];
        let fx = s.vel[i3], fy = s.vel[i3 + 1], fz = s.vel[i3 + 2];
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
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.phase.needsUpdate = true;
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.mesh.dispose();
  }
}
