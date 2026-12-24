// ウミガメ。決めた道をゆっくり泳ぐ。前あしは、鳥の羽ばたきのように大きく上下させる（頂点シェーダー）
import * as THREE from "three";
import { TRIPLANAR } from "../details";
import { pointOnDrift } from "../drift";
import { mix, smooth } from "../noise";
import { OUTPUT, diveMaterial, type Optics } from "../optics";
import type { Vec3 } from "../terrain";

/** 甲羅の長さ（m）と、泳ぐ速さ（m/秒） */
const LENGTH = 0.95;
const SPEED = 0.42;

/** 形。甲羅の長さを1、頭の向きを+x、背を+yとする。aPartは、x：前あしの付け根からの割合、y：後ろあしの割合、z：0が皮ふ・1が甲羅・2が腹 */
function geometry(): THREE.BufferGeometry {
  const pos: number[] = [], part: number[] = [], index: number[] = [];
  const sheet = (rows: number, cols: number, closed: boolean, at: (u: number, v: number) => [Vec3, number, number, number]) => {
    const start = pos.length / 3, w = cols + 1;
    for (let r = 0; r <= rows; r++) for (let c = 0; c <= cols; c++) { const [p, front, rear, kind] = at(r / rows, closed && c === cols ? 0 : c / cols); pos.push(p.x, p.y, p.z); part.push(front, rear, kind); }
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { const a = start + r * w + c; index.push(a, a + 1, a + w, a + 1, a + w + 1, a + w); }
  };
  // 甲羅の輪郭：前が広く、後ろがすぼまる
  const rim = (t: number) => ({ x: 0.5 * Math.cos(t) - 0.02, z: 0.4 * Math.sin(t) * (1 + 0.16 * Math.cos(t)) });
  sheet(14, 40, true, (u, v) => {
    const o = rim(v * 6.2832), k = Math.sin((u * Math.PI) / 2), x = o.x * k, z = o.z * k, keel = 0.012 * smooth(0.06, 0, Math.abs(z)) * (1 - u);
    return [{ x, y: 0.17 * Math.cos((u * Math.PI) / 2) ** 0.8 + keel, z }, 0, 0, 1];
  });
  sheet(6, 40, true, (u, v) => { const o = rim(v * 6.2832), k = 1 - u; return [{ x: o.x * k * mix(1, 0.94, smooth(0, 0.2, u)), y: -0.085 * smooth(0, 0.45, u), z: o.z * k }, 0, 0, u < 0.1 ? 1 : 2]; });
  // 首と頭：くちばしへ向かって細くなる
  sheet(12, 14, true, (u, v) => {
    const t = v * 6.2832, x = 0.38 + 0.36 * u, r = 0.085 * (1 - 0.25 * smooth(0, 0.35, u)) + 0.022 * Math.exp(-(((u - 0.62) / 0.2) ** 2)), end = Math.sqrt(Math.max(0, 1 - smooth(0.72, 1, u) ** 1.5));
    return [{ x, y: 0.015 + 0.03 * u + Math.sin(t) * r * end * (Math.sin(t) < 0 ? 0.8 : 1), z: Math.cos(t) * r * end * 0.86 }, 0, 0, Math.sin(t) < -0.4 ? 2 : 0];
  });
  for (const side of [1, -1]) {
    // 前あし：後ろへ反った、長い櫂の形。上下2枚の面で厚みを付ける
    for (const face of [1, -1]) sheet(12, 6, false, (u, v) => {
      const chord = 0.2 * (1 - 0.72 * u ** 1.4) * (1 - smooth(0.9, 1, u) * 0.7), back = 0.12 * u + 0.34 * u * u, thick = 0.028 * (1 - u) * Math.sin(v * Math.PI) + 0.004;
      return [{ x: 0.36 - back - v * chord, y: -0.02 + face * thick, z: side * (0.25 + 0.72 * u - 0.12 * u * u) }, Math.max(u, 0.001), 0, face > 0 ? 0 : 2];
    });
    for (const face of [1, -1]) sheet(6, 4, false, (u, v) => {
      const wide = 0.11 + 0.1 * u - 0.12 * u ** 3;
      return [{ x: -0.36 - 0.27 * u, y: -0.03 + face * 0.014 * Math.sin(v * Math.PI) * (1 - u), z: side * (0.15 + 0.13 * u + (v - 0.4) * wide) }, 0, u, face > 0 ? 0 : 2];
    });
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("aPart", new THREE.Float32BufferAttribute(part, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

const VERTEX = /* glsl */ `
attribute vec3 aPart;
uniform float uStroke;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vLocal;
varying vec3 vPart;
void main() {
  vec3 p = position;
  // 前あしは、先ほど遅れてついてくる。打ち下ろすとき、面を前へ傾ける
  float s = aPart.x, beat = uStroke - s * 0.9, lift = sin(beat) * 0.62 * s * (0.65 + 0.35 * s) * 0.72;
  p.y += lift + step(0.0005, s) * (0.36 - p.x - 0.3 * s) * cos(beat) * 0.35;
  p.x += cos(beat) * 0.09 * s;
  p.z -= sign(p.z) * abs(lift) * 0.3;
  p.y += sin(uStroke * 0.5 + sign(position.z)) * 0.05 * aPart.y;
  vec4 w = modelMatrix * vec4(p, 1.0);
  vWorld = w.xyz;
  vec3 n = normal;
  if (s > 0.0) n = normalize(n + vec3(0.0, 0.0, -sign(p.z) * sin(beat) * 0.7 * n.y));
  vNormal = normalize(mat3(modelMatrix) * n);
  vLocal = position;
  vPart = aPart;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const FRAGMENT = /* glsl */ `
${TRIPLANAR}
uniform sampler2D uSkin;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vLocal;
varying vec3 vPart;
// 甲羅の板（鱗板）の真ん中：背骨の上に5枚、その両側に4枚ずつ
vec2 plateAt(int i) {
  if (i < 5) return vec2(0.38 - float(i) * 0.19, 0.0);
  float k = float((i - 5) / 2);
  return vec2(0.27 - k * 0.185, (i % 2 == 0 ? 1.0 : -1.0) * (0.215 - 0.012 * k * k));
}
void main() {
  vec3 n = normalize(gl_FrontFacing ? vNormal : -vNormal), bump;
  vec3 col;
  float shell = step(0.5, vPart.z) * (1.0 - step(1.5, vPart.z));
  vec2 skin = triplanar(uSkin, vLocal * 1.5, normalize(abs(vLocal) + 0.01), bump);
  if (shell > 0.5) {
    vec2 q = vLocal.xz;
    float near = 9.0, second = 9.0;
    vec2 middle = vec2(0.0);
    for (int i = 0; i < 13; i++) {
      vec2 c = plateAt(i);
      float d = length((q - c) * vec2(1.0, 0.86));
      if (d < near) { second = near; near = d; middle = c; } else second = min(second, d);
    }
    // 板ごとに、真ん中から放射状の筋が入り、境目は明るい
    vec2 r = q - middle;
    float ray = vnoise(vec2(atan(r.y, r.x) * 4.5 + middle.x * 31.0, length(r) * 6.0 + middle.y * 17.0));
    float edge = smoothstep(0.0, 0.016, second - near), border = smoothstep(0.88, 0.95, length(q * vec2(2.0, 2.45)));
    col = mix(vec3(0.1, 0.06, 0.028), vec3(0.42, 0.27, 0.1), smoothstep(0.3, 0.75, ray)) * (0.8 + 0.4 * skin.y);
    col = mix(vec3(0.5, 0.4, 0.22), col, mix(edge, 1.0, border));
    // 所々に、うすく藻が付く
    col = mix(col, vec3(0.16, 0.18, 0.09), smoothstep(0.5, 0.75, fbm2(q * 5.0)) * 0.6);
    n = normalize(n + vec3(r.x, 0.0, r.y) * 1.1 * (1.0 - border));
  } else if (vPart.z > 1.5) {
    col = vec3(0.66, 0.6, 0.42) * (0.85 + 0.3 * skin.y);
  } else {
    // 皮ふ：暗いうろこの間に、明るいすじ
    col = mix(vec3(0.62, 0.53, 0.33), vec3(0.17, 0.12, 0.07), smoothstep(0.18, 0.42, skin.x));
    float eye = length(vec3(vLocal.xy - vec2(0.628, 0.066), abs(vLocal.z) - 0.066));
    col = mix(col, vec3(0.004), 1.0 - smoothstep(0.013, 0.017, eye));
  }
  col *= diveLight(vWorld, n, 1.0);
  gl_FragColor = vec4(diveWater(col, vWorld), 1.0);
  ${OUTPUT}
}`;

export class Turtle {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private stroke: THREE.IUniform<number> = { value: 0 };
  private at = 0;

  constructor(o: Optics, private path: readonly Vec3[], skin: THREE.Texture) {
    this.mesh = new THREE.Mesh(geometry(), diveMaterial(o, { vertexShader: VERTEX, fragmentShader: FRAGMENT, side: THREE.DoubleSide, uniforms: { uSkin: { value: skin }, uStroke: this.stroke } }));
    this.mesh.scale.setScalar(LENGTH);
    this.mesh.frustumCulled = false;
    this.reset();
  }

  /** 道の初めへ戻す。潜り始めに、いつも見える所を泳いでいるようにする */
  reset() { this.at = 0; this.update(0); }

  update(dt: number) {
    const p = pointOnDrift(this.path, this.at), q = pointOnDrift(this.path, this.at + 0.05), r = pointOnDrift(this.path, this.at + 0.4);
    const reach = Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z) / 0.05;
    // 前あしを打ち下ろすときに少し速く、戻すときに遅くなる
    this.at = (this.at + (dt * SPEED * (1 + 0.3 * Math.cos(this.stroke.value))) / reach) % this.path.length;
    this.stroke.value += dt * 1.5;
    const yaw = Math.atan2(-(q.z - p.z), q.x - p.x), ahead = Math.atan2(-(r.z - p.z), r.x - p.x) - yaw, turn = Math.atan2(Math.sin(ahead), Math.cos(ahead));
    this.mesh.position.set(p.x, p.y + 0.03 * Math.sin(this.stroke.value - 1.2), p.z);
    // 曲がる方へ体を傾ける
    this.mesh.rotation.set(-turn * 0.55, yaw, Math.atan2(q.y - p.y, Math.hypot(q.x - p.x, q.z - p.z)), "YZX");
  }

  dispose() { this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
}
