// マンタ（オニイトマキエイの仲間）の形と色。胸びれを、付け根から先へ波が伝わるように上下させる（頂点シェーダー）
import * as THREE from "three";
import { TRIPLANAR } from "../details";
import { mix, smooth } from "../noise";
import { OUTPUT } from "../optics";
import type { Vec3 } from "../terrain";
import type { Swimmer } from "./cruiser";

/** 形。片方の胸びれの長さを1とする。aPartは、x：胸びれの先への割合、y：背が1・腹が0 */
function geometry(): THREE.BufferGeometry {
  const pos: number[] = [], part: number[] = [], index: number[] = [];
  const sheet = (rows: number, cols: number, at: (u: number, v: number) => [Vec3, number, number]) => {
    const start = pos.length / 3, w = cols + 1;
    for (let r = 0; r <= rows; r++) for (let c = 0; c <= cols; c++) { const [p, tip, back] = at(r / rows, c / cols); pos.push(p.x, p.y, p.z); part.push(tip, back); }
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { const a = start + r * w + c; index.push(a, a + 1, a + w, a + 1, a + w + 1, a + w); }
  };
  // 前の縁は先へ向かって後ろへ反り、後ろの縁は内へくぼむ
  const front = (s: number) => 0.4 - 0.1 * smooth(0, 0.2, s) - 0.1 * s - 0.42 * s ** 3, rear = (s: number) => -0.42 + 0.3 * smooth(0, 0.55, s) - 0.5 * smooth(0.5, 1, s) * s;
  for (const back of [1, 0]) sheet(48, 14, (u, v) => {
    const z = u * 2 - 1, s = Math.abs(z), x0 = front(s), x = mix(x0, Math.min(rear(s), x0 - 0.004), v);
    const thick = (0.14 * Math.exp(-((s / 0.26) ** 2)) + 0.035 * (1 - s)) * Math.sin(Math.PI * Math.min(1, v * 1.02) ** 0.62);
    return [{ x, y: back ? thick : -thick * 0.62, z }, s, back];
  });
  // 頭の両わきの、前へ伸びるひれ
  for (const side of [1, -1]) sheet(8, 6, (u, v) => {
    const a = v * Math.PI * 2, r = 0.042 * (1 - 0.55 * u);
    return [{ x: 0.3 + 0.27 * u, y: 0.012 - 0.09 * u * u + Math.sin(a) * r * 1.5, z: side * (0.165 - 0.03 * u + Math.cos(a) * r * 0.4) }, 0, Math.sin(a) > 0 ? 1 : 0];
  });
  // 細い尾
  sheet(10, 6, (u, v) => {
    const a = v * Math.PI * 2, r = 0.017 * (1 - 0.8 * u);
    return [{ x: -0.36 - 0.62 * u, y: Math.sin(a) * r, z: Math.cos(a) * r }, 0, 1];
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("aPart", new THREE.Float32BufferAttribute(part, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

const VERTEX = /* glsl */ `
attribute vec2 aPart;
uniform float uBeat;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vLocal;
varying float vBack;
float wing(float s) { return s * s * 0.42 * sin(uBeat - s * 1.5) + s * s * 0.06; }
void main() {
  vec3 p = position;
  float s = aPart.x, slope = (wing(s + 0.02) - wing(s - 0.02)) / 0.04 * sign(p.z);
  p.y += wing(s) + 0.1 * s * s * cos(uBeat - s * 1.5) * (p.x + 0.1);
  p.z *= 1.0 - 0.12 * slope * slope;
  vec4 w = modelMatrix * vec4(p, 1.0);
  vWorld = w.xyz;
  vNormal = normalize(mat3(modelMatrix) * normalize(vec3(normal.x, normal.y, normal.z - slope * normal.y)));
  vLocal = position;
  vBack = aPart.y;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const FRAGMENT = /* glsl */ `
${TRIPLANAR}
uniform sampler2D uSkin;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vLocal;
varying float vBack;
void main() {
  vec3 n = normalize(vNormal);
  // 面の向きがどちら回りでも、背は上、腹は下を向くようにする
  vec2 q = vec2(vLocal.x, abs(vLocal.z));
  float mottle = fbm2(vLocal.xz * 7.0 + 3.0);
  vec3 back = mix(vec3(0.018, 0.022, 0.028), vec3(0.05, 0.055, 0.062), mottle);
  // 肩の白い模様は、頭の後ろに左右へ広がる
  float shoulder = smoothstep(0.05, 0.0, abs(q.x - 0.17 + 0.32 * q.y) - 0.055 + 0.06 * mottle) * smoothstep(0.1, 0.17, q.y) * smoothstep(0.56, 0.36, q.y);
  back = mix(back, vec3(0.42, 0.44, 0.45), shoulder);
  // 腹は白く、縁は灰色。えらの線と、個体ごとに違う黒い斑点がある
  vec3 belly = mix(vec3(0.74, 0.74, 0.7), vec3(0.16, 0.17, 0.18), smoothstep(0.55, 0.95, q.y + 0.25 * mottle));
  float gill = smoothstep(0.45, 0.15, abs(fract((q.x + 0.1) * 17.0) - 0.5) * 2.0) * step(-0.1, q.x) * step(q.x, 0.19) * smoothstep(0.05, 0.07, q.y - 0.1 * (0.19 - q.x)) * smoothstep(0.17, 0.15, q.y);
  float spot = smoothstep(0.7, 0.76, vnoise(vLocal.xz * 15.0)) * smoothstep(0.5, 0.25, length(vLocal.xz + vec2(0.16, 0.0)));
  belly = mix(belly, vec3(0.04), max(gill * 0.8, spot * 0.9));
  vec3 col = mix(belly, back, step(0.5, vBack)) * diveLight(vWorld, n, 1.0);
  gl_FragColor = vec4(diveWater(col, vWorld), 1.0);
  ${OUTPUT}
}`;

export const manta = (path: readonly Vec3[]): Swimmer => ({ geometry: geometry(), vertex: VERTEX, fragment: FRAGMENT, path, length: 1.7, speed: 1.1, beat: 1.15, lean: 0.9 });
