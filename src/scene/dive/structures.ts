// 潜る画面の構造物：防波堤の外と内の斜面に積んだ消波ブロック。
// 数が多いので、同じ形を何個も置く描き方（インスタンス）にし、泳ぐ人のまわりだけを置く
import * as THREE from "three";
import { dive as COLOR } from "../../design/tokens";
import { CONCRETE, OUTPUT, colorUniform as c, diveMaterial, type DiveUniforms } from "./optics";
import { PILE_CORE_BELOW, floorY, pileAt } from "./world";

/** いくつかの形を1つにまとめる（頂点を共有しない形にして、位置と法線をつなぐ） */
export function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const flat = parts.map((g) => (g.index ? g.toNonIndexed() : g));
  const count = flat.reduce((n, g) => n + g.attributes.position.count, 0);
  const pos = new Float32Array(count * 3), nor = new Float32Array(count * 3);
  let at = 0;
  for (const g of flat) {
    pos.set(g.attributes.position.array, at);
    nor.set(g.attributes.normal.array, at);
    at += g.attributes.position.count * 3;
  }
  for (const g of new Set([...parts, ...flat])) g.dispose();
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  out.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  return out;
}

/** 消波ブロックの形：中心から、正四面体の頂点の向きへ4本の脚が出る。脚は先が細い */
function makeBlockGeometry(low: boolean): THREE.BufferGeometry {
  const LEG = 1.25, ROOT = 0.5, TIP = 0.33;
  const dirs = [[0, 1, 0], [0.9428, -0.3333, 0], [-0.4714, -0.3333, 0.8165], [-0.4714, -0.3333, -0.8165]];
  const up = new THREE.Vector3(0, 1, 0);
  return merge(dirs.map((d) => {
    const leg = new THREE.CylinderGeometry(TIP, ROOT, LEG, low ? 6 : 10, 1);
    // 円柱は中心が原点なので、根元を原点に寄せてから向きを合わせる。根元は少し重ねて、すき間を作らない
    leg.translate(0, LEG / 2 - 0.12, 0);
    leg.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, new THREE.Vector3(d[0], d[1], d[2])));
    return leg;
  }));
}

const BLOCK_FRAGMENT = /* glsl */ `
${CONCRETE}
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vOrigin;
varying float vShade;
void main() {
  if (hiddenAboveSurface(vWorld)) discard;
  vec3 n = normalize(vNormal);
  // ブロックごとに色のむらを変える。山の奥のものは、上のブロックに光をさえぎられて暗い
  float tone = 0.82 + 0.3 * hash21(vOrigin.xz * 0.37);
  vec3 albedo = concreteAlbedo(vWorld, n, hash21(vOrigin.zx) * 40.0) * tone;
  float open = mix(1.0, 0.5 + 0.5 * n.y, 0.55) * (1.0 - 0.6 * vShade);
  gl_FragColor = vec4(diveWater(albedo * diveLight(vWorld, n) * open, vWorld), 1.0);
  ${OUTPUT}
}`;

/** 格子の番号から、0〜1の乱数を作る（同じ番号なら、いつも同じ値） */
function rand(ix: number, iz: number, salt: number): number {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263) ^ Math.imul(salt, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** 1個の置き方。置かない所はnullを返す */
type Place = (ix: number, iz: number, x: number, z: number, out: THREE.Object3D) => number | null;

/**
 * 泳ぐ人のまわりにだけ、同じ形を並べる。世界に固定した格子の1マスに1個ずつ、乱数で位置をずらして置くので、
 * 離れて戻っても同じ所に同じ物がある
 */
export class Scatter {
  readonly mesh: THREE.InstancedMesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private shade: THREE.InstancedBufferAttribute;
  private cx = NaN;
  private cz = NaN;
  private dummy = new THREE.Object3D();

  constructor(
    geometry: THREE.BufferGeometry,
    material: THREE.ShaderMaterial,
    private o: { spacing: number; radius: number; layers: number; max: number; place: Place },
  ) {
    this.shade = new THREE.InstancedBufferAttribute(new Float32Array(o.max), 1);
    geometry.setAttribute("aShade", this.shade);
    this.mesh = new THREE.InstancedMesh(geometry, material, o.max);
    this.mesh.count = 0;
    // 置く範囲は泳ぐ人に合わせて変わるので、作った時の範囲で画面外と判定させない
    this.mesh.frustumCulled = false;
  }

  /** 泳ぐ人の位置に合わせる。中心から離れたときだけ並べ直す */
  follow(x: number, z: number) {
    const { spacing, radius, layers, max, place } = this.o;
    const move = radius * 0.3;
    if (!Number.isNaN(this.cx) && Math.abs(x - this.cx) < move && Math.abs(z - this.cz) < move) return;
    this.cx = x;
    this.cz = z;
    const span = radius + move;
    const x0 = Math.floor((x - span) / spacing), x1 = Math.ceil((x + span) / spacing);
    const z0 = Math.floor((z - span) / spacing), z1 = Math.ceil((z + span) / spacing);
    let n = 0;
    for (let layer = 0; layer < layers && n < max; layer++) {
      for (let iz = z0; iz <= z1 && n < max; iz++) {
        for (let ix = x0; ix <= x1 && n < max; ix++) {
          const px = (ix + 0.15 + 0.7 * rand(ix, iz, 11 + layer * 7)) * spacing, pz = (iz + 0.15 + 0.7 * rand(ix, iz, 23 + layer * 7)) * spacing;
          const shade = place(ix * 4 + layer, iz, px, pz, this.dummy);
          if (shade === null) continue;
          this.dummy.updateMatrix();
          this.mesh.setMatrixAt(n, this.dummy.matrix);
          this.shade.array[n] = shade;
          n++;
        }
      }
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.shade.needsUpdate = true;
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.mesh.dispose();
  }
}

/** 消波ブロック。山の表面に沿って、向きをばらばらにして2層に積む。下の層は山の芯（捨石）に半分埋まる */
export function makeBlocks(u: DiveUniforms, low: boolean): Scatter {
  const material = diveMaterial(u, {
    low,
    fragmentShader: BLOCK_FRAGMENT,
    uniforms: { uConcrete: c(COLOR.concrete), uGrowth: c(COLOR.growth), uBarnacle: c(COLOR.barnacle) },
  });
  return new Scatter(makeBlockGeometry(low), material, {
    spacing: 1.75, radius: 34, layers: 2, max: 3200,
    place: (ix, iz, x, z, out) => {
      // すそへ行くほど、まばらにする
      if (pileAt(x, z) < 0.25 + 0.5 * rand(ix, iz, 9)) return null;
      const top = floorY(x, z);
      const lower = (ix & 3) === 1;
      // 泳ぐ人は山の表面より上にしか入れないので、ブロックの先が表面を大きく越えない深さに置く
      out.position.set(x, top - (lower ? PILE_CORE_BELOW - 0.35 : 0.8) + 0.3 * (rand(ix, iz, 3) - 0.5), z);
      out.rotation.set(rand(ix, iz, 5) * Math.PI * 2, rand(ix, iz, 6) * Math.PI * 2, rand(ix, iz, 7) * Math.PI * 2);
      out.scale.setScalar(0.95 + 0.2 * rand(ix, iz, 8));
      return lower ? 1 : 0;
    },
  });
}
