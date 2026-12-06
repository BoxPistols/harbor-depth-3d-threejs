// 潜る画面の海底。泳ぐ人のまわりだけを細かい格子（0.5m）で作り、動いたら作り直す。
// 見通しは25mほどなので、その外側の海底は描かない。高さは業務の画面と同じ水深の式から引く
import * as THREE from "three";
import { dive as COLOR } from "../../design/tokens";
import { CONCRETE, OUTPUT, STONE, colorUniform as c, diveMaterial, type DiveUniforms } from "./optics";
import { bottomAt, groundY, onPileCore } from "./world";

/** 格子の間隔（m） */
export const CELL = 0.5;
/** 格子の一辺の点の数。192マス×0.5m＝96m四方 */
const N = 193;
/** 中心をそろえる刻み（m）。この倍数の位置にだけ中心を置くので、格子の点は世界の同じ位置に留まる */
const SNAP = 8;
/** 中心からこれだけ離れたら作り直す（m） */
const RECENTER = 14;

const FRAGMENT = /* glsl */ `
${CONCRETE}
${STONE}
uniform vec3 uSand, uSandShade, uSilt;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vMat;

void main() {
  if (hiddenAboveSurface(vWorld)) discard;
  vec3 n = normalize(vNormal);
  vec2 p = vWorld.xz;
  float depth = -vWorld.y;
  float dist = length(vWorld - cameraPosition);
  // 細かい模様は、遠くでは画素より小さくなってちらつくので、距離でならす
  float near = 1.0 - smoothstep(5.0, 16.0, dist);

  // 急な面は、外海では岩、港の中では岸壁（コンクリート）
  float steep = 1.0 - smoothstep(0.5, 0.78, n.y);
  float rock = smoothstep(0.32, 0.62, vMat.x + (fbm2(p * 0.35) - 0.5) * 0.5);
  rock = max(rock, steep * (1.0 - vMat.y));
  float wall = steep * vMat.y;
  float silt = vMat.y * (1.0 - steep);

  // 砂：粒の明暗と、流れがそろえた細かい砂漣（波長およそ20cm）。近くでは、粒と貝殻のかけらが見える
  float fine = 1.0 - smoothstep(1.5, 6.0, dist);
  float grain = vnoise(p * 41.0) * 0.4 + vnoise(p * 7.0) * 0.3 + fbm2(p * 0.5) * 0.3;
  vec3 sand = mix(uSandShade, uSand, 0.25 + 0.75 * grain);
  sand *= 1.0 + (vnoise(p * 160.0) - 0.5) * 0.5 * fine;
  sand *= 1.0 + smoothstep(0.9, 0.95, vnoise(p * 83.0 + 13.0)) * fine * 0.45;
  vec2 dir = normalize(vec2(0.87, 0.5));
  float phase = dot(p, dir) * 31.0 + (vnoise(p * 1.1) - 0.5) * 9.0 + (vnoise(p * 0.21) - 0.5) * 26.0;
  // 砂漣が画素より細かく見える遠くでは、縞がちらつくので消す（1画素で位相がどれだけ進むかで決める）
  float resolved = 1.0 - smoothstep(0.5, 1.4, fwidth(phase));
  float rippled = (0.45 + 0.55 * vMat.z) * resolved * (1.0 - rock) * (1.0 - wall) * (1.0 - silt * 0.75);
  // 砂漣は、山がとがり谷が広い
  float crest = pow(0.5 + 0.5 * sin(phase), 1.6);
  sand *= 1.0 + 0.2 * (crest - 0.4) * rippled;
  vec3 bump = vec3(dir.x, 0.0, dir.y) * cos(phase) * 0.5 * rippled;

  // 泥：なめらかで暗い。生き物の巣穴のような小さな点が散る
  vec3 mud = uSilt * (0.8 + 0.3 * vnoise(p * 2.7) + 0.16 * vnoise(p * 23.0) * near);
  mud *= 1.0 - 0.35 * near * smoothstep(0.9, 0.95, vnoise(p * 47.0));

  vec3 stone = stoneAlbedo(vWorld);
  // 岩の凹凸：乱数の傾きで法線を傾ける
  float e = 0.12;
  float h0 = fbm2(p * 3.1), hx = fbm2((p + vec2(e, 0.0)) * 3.1), hz = fbm2((p + vec2(0.0, e)) * 3.1);
  bump += vec3(h0 - hx, 0.0, h0 - hz) * 6.5 * rock * near;

  vec3 conc = concreteAlbedo(vWorld, n, 0.0);

  vec3 albedo = mix(sand, mud, silt);
  albedo = mix(albedo, stone, rock);
  albedo = mix(albedo, conc, wall);
  n = normalize(n + bump);

  vec3 col = albedo * diveLight(vWorld, n);
  gl_FragColor = vec4(diveWater(col, vWorld), 1.0);
  ${OUTPUT}
}`;

const VERTEX = /* glsl */ `
attribute vec3 aMat;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vMat;
void main() {
  vWorld = position;
  vNormal = normal;
  vMat = aMat;
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
}`;

export class SeabedPatch {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private height = new Float32Array(N * N);
  private mat = new Float32Array(N * N * 3);
  private cx = NaN;
  private cz = NaN;

  constructor(u: DiveUniforms, low: boolean) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(N * N * 3), 3));
    geo.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(N * N * 3), 3));
    geo.setAttribute("aMat", new THREE.BufferAttribute(this.mat, 3));
    const index = new Uint32Array((N - 1) * (N - 1) * 6);
    let k = 0;
    for (let iz = 0; iz < N - 1; iz++) {
      for (let ix = 0; ix < N - 1; ix++) {
        const a = iz * N + ix;
        index[k++] = a; index[k++] = a + N; index[k++] = a + 1;
        index[k++] = a + 1; index[k++] = a + N; index[k++] = a + N + 1;
      }
    }
    geo.setIndex(new THREE.BufferAttribute(index, 1));
    const material = diveMaterial(u, {
      low,
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: {
        uSand: c(COLOR.sand), uSandShade: c(COLOR.sandShade), uSilt: c(COLOR.silt), uRock: c(COLOR.rock),
        uAlgaeGreen: c(COLOR.algaeGreen), uAlgaeCoralline: c(COLOR.algaeCoralline), uAlgaeBrown: c(COLOR.algaeBrown),
        uConcrete: c(COLOR.concrete), uGrowth: c(COLOR.growth), uBarnacle: c(COLOR.barnacle),
      },
    });
    this.mesh = new THREE.Mesh(geo, material);
    // 形は泳ぐ人に合わせて書き換えるので、作った時の範囲で画面外と判定させない
    this.mesh.frustumCulled = false;
  }

  /** 泳ぐ人の位置に合わせる。中心から離れたときだけ作り直し、重なる範囲の高さは使い回す */
  follow(x: number, z: number) {
    if (!Number.isNaN(this.cx) && Math.abs(x - this.cx) < RECENTER && Math.abs(z - this.cz) < RECENTER) return;
    const cx = Math.round(x / SNAP) * SNAP, cz = Math.round(z / SNAP) * SNAP;
    const half = ((N - 1) / 2) * CELL;
    const sx = Number.isNaN(this.cx) ? NaN : Math.round((cx - this.cx) / CELL), sz = Number.isNaN(this.cz) ? NaN : Math.round((cz - this.cz) / CELL);
    const oldH = this.height, oldM = this.mat;
    const h = new Float32Array(N * N), m = new Float32Array(N * N * 3);
    for (let iz = 0; iz < N; iz++) {
      for (let ix = 0; ix < N; ix++) {
        const i = iz * N + ix, ox = ix + sx, oz = iz + sz;
        if (ox >= 0 && ox < N && oz >= 0 && oz < N) {
          const o = oz * N + ox;
          h[i] = oldH[o];
          m[i * 3] = oldM[o * 3]; m[i * 3 + 1] = oldM[o * 3 + 1]; m[i * 3 + 2] = oldM[o * 3 + 2];
          continue;
        }
        const wx = cx - half + ix * CELL, wz = cz - half + iz * CELL;
        h[i] = groundY(wx, wz);
        const b = bottomAt(wx, wz);
        // ブロックの山の芯は捨石なので、岩として描く
        const core = onPileCore(wx, wz);
        m[i * 3] = core ? 1 : b.rock; m[i * 3 + 1] = core ? 0 : b.silt; m[i * 3 + 2] = core ? 0 : b.ripple;
      }
    }
    this.height = h;
    this.mat = m;
    this.cx = cx;
    this.cz = cz;

    const geo = this.mesh.geometry;
    const pos = geo.attributes.position.array as Float32Array, nor = geo.attributes.normal.array as Float32Array;
    const at = (ix: number, iz: number) => h[Math.min(N - 1, Math.max(0, iz)) * N + Math.min(N - 1, Math.max(0, ix))];
    for (let iz = 0; iz < N; iz++) {
      for (let ix = 0; ix < N; ix++) {
        const i = (iz * N + ix) * 3;
        pos[i] = cx - half + ix * CELL; pos[i + 1] = h[iz * N + ix]; pos[i + 2] = cz - half + iz * CELL;
        // 法線は、隣の点との高さの差から求める
        const dx = (at(ix + 1, iz) - at(ix - 1, iz)) / (2 * CELL), dz = (at(ix, iz + 1) - at(ix, iz - 1)) / (2 * CELL);
        const len = Math.hypot(dx, 1, dz);
        nor[i] = -dx / len; nor[i + 1] = 1 / len; nor[i + 2] = -dz / len;
      }
    }
    (geo.attributes.aMat as THREE.BufferAttribute).array = m;
    geo.attributes.position.needsUpdate = true;
    geo.attributes.normal.needsUpdate = true;
    geo.attributes.aMat.needsUpdate = true;
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
