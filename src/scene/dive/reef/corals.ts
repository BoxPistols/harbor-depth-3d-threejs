// サンゴの群れの描画。同じ形を何度も並べて描く（インスタンス）。大きく見える物ほど細かい形にし、
// 見通せない距離の物は描かない。動いたら、どれをどの細かさで描くかを選び直す
import * as THREE from "three";
import { TRIPLANAR } from "../details";
import { smooth } from "../noise";
import { OUTPUT, diveMaterial, type Optics } from "../optics";
import type { Vec3 } from "../terrain";
import { coralForm, type Level } from "./forms";
import { KINDS, type Colony, type Kind } from "./plant";

type Rgb = readonly [number, number, number];
/** 種類ごとの見た目。colorsは根元と先の色の組（光を返す割合。赤・緑・青）。群体ごとに1組を選ぶ */
interface Look {
  colors: readonly (readonly [Rgb, Rgb])[];
  /** 肌の模様の細かさ（1mにくり返す数）と、凹凸の強さ */
  grain: number;
  bump: number;
  /** 流れで揺れる大きさ（mに対する割合） */
  sway: number;
  /** 裏からの光が透ける割合 */
  thin: number;
}

const LOOKS: Record<Kind, Look> = {
  stag: { grain: 5, bump: 0.7, sway: 0, thin: 0.12, colors: [[[0.2, 0.13, 0.06], [0.72, 0.58, 0.36]], [[0.12, 0.13, 0.3], [0.42, 0.5, 0.85]], [[0.26, 0.19, 0.07], [0.76, 0.62, 0.3]], [[0.24, 0.13, 0.08], [0.85, 0.72, 0.58]]] },
  bush: { grain: 6, bump: 0.8, sway: 0, thin: 0.1, colors: [[[0.3, 0.1, 0.13], [0.85, 0.42, 0.5]], [[0.28, 0.18, 0.08], [0.82, 0.68, 0.42]], [[0.24, 0.13, 0.22], [0.64, 0.42, 0.62]], [[0.16, 0.2, 0.08], [0.55, 0.66, 0.3]], [[0.25, 0.16, 0.1], [0.68, 0.5, 0.34]], [[0.32, 0.14, 0.05], [0.9, 0.5, 0.22]]] },
  table: { grain: 4, bump: 0.8, sway: 0, thin: 0.08, colors: [[[0.18, 0.13, 0.07], [0.58, 0.5, 0.32]], [[0.17, 0.14, 0.08], [0.56, 0.52, 0.34]], [[0.22, 0.13, 0.12], [0.66, 0.48, 0.46]]] },
  massive: { grain: 2.3, bump: 1.5, sway: 0, thin: 0, colors: [[[0.28, 0.17, 0.07], [0.68, 0.46, 0.2]], [[0.22, 0.16, 0.08], [0.52, 0.42, 0.22]], [[0.27, 0.17, 0.2], [0.6, 0.42, 0.5]], [[0.28, 0.19, 0.12], [0.7, 0.52, 0.36]]] },
  brain: { grain: 1.3, bump: 1.3, sway: 0, thin: 0, colors: [[[0.18, 0.16, 0.06], [0.58, 0.56, 0.24]], [[0.22, 0.13, 0.06], [0.68, 0.45, 0.22]], [[0.13, 0.17, 0.09], [0.4, 0.52, 0.3]]] },
  plate: { grain: 4, bump: 0.7, sway: 0, thin: 0.2, colors: [[[0.15, 0.09, 0.05], [0.52, 0.38, 0.24]], [[0.2, 0.15, 0.04], [0.62, 0.5, 0.18]], [[0.17, 0.08, 0.11], [0.54, 0.32, 0.42]]] },
  leather: { grain: 7, bump: 0.5, sway: 0.05, thin: 0.25, colors: [[[0.3, 0.24, 0.14], [0.76, 0.66, 0.42]], [[0.24, 0.26, 0.14], [0.6, 0.66, 0.4]], [[0.3, 0.24, 0.2], [0.76, 0.66, 0.6]]] },
  fan: { grain: 8, bump: 0.4, sway: 0.06, thin: 0.35, colors: [[[0.4, 0.05, 0.04], [0.85, 0.16, 0.1]], [[0.5, 0.2, 0.03], [0.95, 0.52, 0.1]], [[0.28, 0.08, 0.3], [0.62, 0.26, 0.66]], [[0.5, 0.4, 0.08], [0.92, 0.82, 0.3]]] },
  tree: { grain: 6, bump: 0.4, sway: 0.09, thin: 0.45, colors: [[[0.75, 0.6, 0.62], [0.9, 0.16, 0.34]], [[0.7, 0.62, 0.7], [0.62, 0.2, 0.72]], [[0.78, 0.68, 0.55], [0.95, 0.4, 0.1]]] },
  sponge: { grain: 3, bump: 1.1, sway: 0, thin: 0.1, colors: [[[0.2, 0.08, 0.1], [0.5, 0.24, 0.28]], [[0.4, 0.3, 0.04], [0.82, 0.68, 0.14]], [[0.14, 0.1, 0.22], [0.4, 0.3, 0.56]]] },
  anemone: { grain: 6, bump: 0.2, sway: 0.13, thin: 0.45, colors: [[[0.2, 0.2, 0.1], [0.72, 0.76, 0.5]], [[0.3, 0.16, 0.22], [0.8, 0.52, 0.74]]] },
};

const VERTEX = /* glsl */ `
attribute float aGrow;
attribute vec4 aBase, aTip;
uniform float uSway;
varying vec3 vWorld;
varying vec3 vFixed;
varying vec3 vNormal;
varying vec4 vColor;
varying float vGrow;
void main() {
  vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vFixed = w.xyz;
  // うねりに合わせて、先へ行くほど大きく揺れる
  float size = length(instanceMatrix[0].xyz), t = uTime * 0.9 + aTip.w * 6.28 + position.x * 1.7 + position.z * 2.3;
  w.xyz += uSway * size * aGrow * aGrow * vec3(sin(t) + 0.5 * sin(t * 2.3), 0.25 * sin(t * 1.7), 0.7 * cos(t * 0.8));
  vWorld = w.xyz;
  vNormal = normalize(mat3(instanceMatrix) * normal);
  vGrow = aGrow;
  vColor = vec4(mix(aBase.rgb, aTip.rgb, aGrow), aBase.a);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const FRAGMENT = /* glsl */ `
${TRIPLANAR}
uniform sampler2D uSkin;
uniform float uGrain, uBump, uThin;
varying vec3 vWorld;
varying vec3 vFixed;
varying vec3 vNormal;
varying vec4 vColor;
varying float vGrow;
void main() {
  vec3 n = normalize(gl_FrontFacing ? vNormal : -vNormal), bump;
  vec2 skin = triplanar(uSkin, vFixed * uGrain, n, bump);
  n = bumped(n, bump, uBump);
  // 肌の粒の谷は暗く、色むらは群体の中でもゆるく変わる
  vec3 albedo = vColor.rgb * (0.5 + 0.75 * skin.x) * (0.72 + 0.56 * skin.y);
  // 根元は、枝や葉のかげになって暗い
  float open = vColor.a * mix(0.22, 1.0, smoothstep(0.0, 0.75, vGrow));
  vec3 col = albedo * diveLight(vWorld, n, open);
  if (uThin > 0.0) col += albedo * uThin * diveLight(vWorld, -n, open);
  gl_FragColor = vec4(diveWater(col, vWorld), 1.0);
  ${OUTPUT}
}`;

/** 同じ種類・同じ形・同じ細かさの、描画ひとつ分 */
class Batch {
  readonly mesh: THREE.InstancedMesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private base: THREE.InstancedBufferAttribute;
  private tip: THREE.InstancedBufferAttribute;

  constructor(geo: THREE.BufferGeometry, material: THREE.ShaderMaterial, private room: number) {
    this.base = new THREE.InstancedBufferAttribute(new Float32Array(room * 4), 4);
    this.tip = new THREE.InstancedBufferAttribute(new Float32Array(room * 4), 4);
    geo.setAttribute("aBase", this.base);
    geo.setAttribute("aTip", this.tip);
    this.mesh = new THREE.InstancedMesh(geo, material, room);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
  }

  put(matrix: THREE.Matrix4, base: Rgb, tip: Rgb, tone: number, open: number, phase: number) {
    const i = this.mesh.count;
    if (i >= this.room) return;
    this.mesh.setMatrixAt(i, matrix);
    this.base.setXYZW(i, base[0] * tone, base[1] * tone, base[2] * tone, open);
    this.tip.setXYZW(i, tip[0] * tone, tip[1] * tone, tip[2] * tone, phase);
    this.mesh.count = i + 1;
  }

  done() { for (const a of [this.mesh.instanceMatrix, this.base, this.tip]) a.needsUpdate = true; }
}

/** 同じ種類でも、形の違う株をこの数だけ作る */
const VARIETIES = 3;

/** 細かさごとの、1つの描画に並べる株の上限 */
const ROOM = [200, 800, 1400] as const;

export interface CoralRange {
  /** 半径80cmの株を、いちばん細かい形で描く距離（m）。大きい株ほど遠くまで、小さい株ほど近くだけになる */
  near: number;
  /** 描く距離の上限（m） */
  far: number;
}

export class Corals {
  readonly group = new THREE.Group();
  private batches = new Map<string, Batch>();
  private materials: THREE.ShaderMaterial[] = [];
  private at: Vec3 = { x: Infinity, y: 0, z: 0 };

  constructor(o: Optics, private colonies: readonly Colony[], private range: CoralRange, skins: { polyp: THREE.Texture; maze: THREE.Texture }) {
    for (const kind of KINDS) {
      const look = LOOKS[kind], mine = colonies.filter((c) => c.kind === kind);
      if (!mine.length) continue;
      const material = diveMaterial(o, {
        vertexShader: VERTEX, fragmentShader: FRAGMENT, side: THREE.DoubleSide,
        uniforms: { uSkin: { value: kind === "brain" ? skins.maze : skins.polyp }, uGrain: { value: look.grain }, uBump: { value: look.bump }, uSway: { value: look.sway }, uThin: { value: look.thin } },
      });
      this.materials.push(material);
      for (let v = 0; v < VARIETIES; v++) for (const level of [0, 1, 2] as Level[]) {
        const batch = new Batch(coralForm(kind, v, level), material, Math.min(mine.length, ROOM[level]));
        this.batches.set(`${kind}${v}${level}`, batch);
        this.group.add(batch.mesh);
      }
    }
  }

  /** 泳ぐ人のまわりの株を選び直す */
  follow({ x, y, z }: Vec3) {
    if (Math.hypot(x - this.at.x, y - this.at.y, z - this.at.z) < 1) return;
    this.at = { x, y, z };
    const { near, far } = this.range, matrix = new THREE.Matrix4(), turn = new THREE.Quaternion(), spin = new THREE.Quaternion(), up = new THREE.Vector3(), top = new THREE.Vector3(0, 1, 0), place = new THREE.Vector3(), scale = new THREE.Vector3();
    for (const b of this.batches.values()) b.mesh.count = 0;
    for (const c of this.colonies) {
      const d = Math.hypot(c.x - x, c.y - y, c.z - z);
      // 小さい株ほど、近くでだけ描く
      const reach = far * Math.min(1, 0.35 + 1.2 * c.size);
      if (d > reach) continue;
      const seen = d / (0.2 + c.size), level = seen < near ? 0 : seen < near * 2.4 + 6 ? 1 : 2, { colors } = LOOKS[c.kind], k = c.pick * colors.length, color = colors[Math.floor(k)], tone = 0.8 + 0.4 * ((c.pick * 17.3) % 1);
      // 見えなくなる距離の手前で縮めて、急に現れないようにする
      const s = c.size * smooth(reach, reach * 0.88, d);
      // テーブル・きのこ・海綿・うちわは、傾いた面でも上へ育つ。張り出しの下では、面に垂直に垂れる
      const rise = c.kind === "table" || c.kind === "leather" || c.kind === "sponge" || c.kind === "fan" ? 0.25 : 0.75;
      up.set(c.up.x * rise, c.up.y, c.up.z * rise).normalize();
      turn.setFromUnitVectors(top, up).multiply(spin.setFromAxisAngle(top, -c.yaw));
      matrix.compose(place.set(c.x, c.y, c.z), turn, scale.set(s, s * (0.85 + 0.3 * ((c.pick * 7.7) % 1)), s));
      this.batches.get(`${c.kind}${Math.floor(c.pick * 97) % VARIETIES}${level}`)!.put(matrix, color[0], color[1], tone, c.open, c.pick);
    }
    for (const b of this.batches.values()) b.done();
  }

  dispose() {
    for (const { mesh } of this.batches.values()) { mesh.geometry.dispose(); mesh.dispose(); }
    for (const m of this.materials) m.dispose();
  }
}
