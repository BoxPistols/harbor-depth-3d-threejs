// 海面の波が底に作る光の網模様（コースティクス）。
// 海面を細かい格子に分け、波の傾きで曲がった光がどこへ落ちるかを頂点ごとに求めて、模様の画像に描き足す。
// 格子の1マスが縮んで落ちた所は明るく、広がった所は暗くなり、折り重なった所は足し合わさって、細く明るい線になる。
// 模様は上下左右につながるので、海底のどこにでも繰り返して貼れる
import * as THREE from "three";
import type { Tier } from "../engine/types";
import { randoms } from "./noise";

/** 模様1枚の一辺（m） */
export const CAUSTIC_TILE = 7;
/** 画像に入れる明るさの上限（平均を1として）。8ビットの画像に収める */
export const CAUSTIC_MAX = 6;

/** 波の数。1枚の中で波がちょうど整数回くり返すようにして、端をつなげる */
const WAVES = 30;
/** 波：向きと細かさ（1枚の中の回数）、光をずらす量、揺れの速さ、始まりの位相 */
function waveTable(): string {
  const next = randoms(77), rows: string[][] = [[], [], []];
  for (let i = 0; i < WAVES; i++) {
    const angle = 0.6 + (next() - 0.5) * 5.2, fine = 2.2 + 12 * next() ** 1.3;
    const kx = Math.round(Math.cos(angle) * fine), ky = Math.round(Math.sin(angle) * fine) || 1, k = Math.hypot(kx, ky);
    // 曲がり方（光を集める強さ）は、中くらいの細かさの波がいちばん大きい
    const curve = 0.33 * Math.exp(-(((k - 5) / 3.4) ** 2)) + 0.06;
    const speed = Math.sqrt((9.8 * 2 * Math.PI * k) / CAUSTIC_TILE) * 0.55;
    rows[0].push(`vec2(${kx.toFixed(1)}, ${ky.toFixed(1)})`);
    rows[1].push((curve / (2 * Math.PI * k * k)).toFixed(6));
    rows[2].push(`vec2(${speed.toFixed(3)}, ${(next() * 6.283).toFixed(3)})`);
  }
  return `const vec2 K[${WAVES}] = vec2[](${rows[0]});\nconst float A[${WAVES}] = float[](${rows[1]});\nconst vec2 W[${WAVES}] = vec2[](${rows[2]});`;
}

const VERTEX = /* glsl */ `
${waveTable()}
uniform float uTime;
varying vec2 vFrom;
varying vec3 vTint;
void main() {
  // 外から折れ込む光も数えるよう、1枚より少し広く描く
  vec2 at = (position.xy + 0.5) * 1.3 - 0.15, move = vec2(0.0);
  for (int i = 0; i < ${WAVES}; i++) move += K[i] * A[i] * cos(6.2831853 * dot(K[i], at) + uTime * W[i].x + W[i].y);
  vFrom = at;
  // 赤・緑・青で曲がり方がわずかに違うので、線の縁に細い色が出る
  float n = float(gl_InstanceID);
#ifdef SPLIT
  vTint = vec3(equal(ivec3(gl_InstanceID), ivec3(0, 1, 2)));
  move *= 0.982 + 0.018 * n;
#else
  vTint = vec3(1.0);
#endif
  gl_Position = vec4((at + move) * 2.0 - 1.0, 0.0, 1.0);
}`;

const FRAGMENT = /* glsl */ `
uniform float uSize;
varying vec2 vFrom;
varying vec3 vTint;
void main() {
  // 光が落ちる先の1画素に、海面のどれだけの広さから光が来たか。明るすぎて切り落とされる分を見込んで、平均が1になるように掛ける
  vec2 dx = dFdx(vFrom), dy = dFdy(vFrom);
  gl_FragColor = vec4(vTint * abs(dx.x * dy.y - dx.y * dy.x) * uSize * uSize * 1.14 / ${CAUSTIC_MAX.toFixed(1)}, 1.0);
}`;

export const CAUSTIC_SIZES: Record<Tier, { size: number; grid: number; split: boolean }> = {
  high: { size: 768, grid: 300, split: true },
  medium: { size: 512, grid: 190, split: false },
  low: { size: 256, grid: 100, split: false },
};

export class Caustics {
  private target: THREE.WebGLRenderTarget;
  private mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private scene = new THREE.Scene();
  private eye = new THREE.Camera();

  constructor(tier: Tier) {
    const { size, grid, split } = CAUSTIC_SIZES[tier];
    this.target = new THREE.WebGLRenderTarget(size, size, {
      depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter,
      wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, anisotropy: 8,
    });
    const plane = new THREE.PlaneGeometry(1, 1, grid, grid), geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute("position", plane.attributes.position);
    geo.setIndex(plane.index);
    geo.instanceCount = split ? 3 : 1;
    this.mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: { uTime: { value: 0 }, uSize: { value: size } }, defines: split ? { SPLIT: 1 } : {},
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, transparent: true,
      depthTest: false, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
    }));
    this.mesh.frustumCulled = false;
    this.scene.add(this.mesh);
  }

  get texture() { return this.target.texture; }

  update(gl: THREE.WebGLRenderer, time: number) {
    this.mesh.material.uniforms.uTime.value = time;
    const before = gl.getRenderTarget();
    gl.setRenderTarget(this.target);
    gl.clear();
    gl.render(this.scene, this.eye);
    gl.setRenderTarget(before);
  }

  dispose() {
    this.target.dispose();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
