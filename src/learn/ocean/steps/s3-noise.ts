// 段階3：GLSL のノイズ。value noise → simplex noise → fBm を白黒で見比べ、最後に高さにも使う
import type { OceanStep } from "../types";
import { glsl } from "./shared";

const pick = /* glsl */ `
  uniform float uNoiseType, uOctaves;
  float pickNoise(vec2 p) {
    if (uNoiseType < 0.5) return valueNoise(p) * 2.0 - 1.0; // 0〜1 を -1〜1 にそろえる
    if (uNoiseType < 1.5) return snoise(p);
    return fbm(p, uOctaves);
  }`;

export const s3: OceanStep = {
  name: "3 ノイズとfBm",
  summary: "乱数（hash）→ 格子の補間（value noise）→ 勾配のノイズ（simplex）→ 重ね合わせ（fBm）の順に作る",
  lookAt: "value noise は格子の筋が見える。simplex は筋が目立たない。fBm はオクターブを増やすほど細かい模様が足される。uDisplace を上げると模様が高さになる",
  size: 10,
  segments: 192,
  camera: [0, 7, 6],
  vertexShader: glsl.noise + pick + /* glsl */ `
    uniform float uTime, uFreq, uFlow, uDisplace;
    varying vec2 vP;
    varying float vN;
    void main() {
      vec3 p = position;
      vP = p.xz * uFreq / 10.0 + vec2(uTime * uFlow, 0.0);
      vN = pickNoise(vP);
      p.y += vN * uDisplace;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
    }`,
  fragmentShader: glsl.noise + pick + /* glsl */ `
    varying vec2 vP;
    void main() {
      // 色は画素ごとに計算し直す（頂点の値の補間より細かい模様が出る）
      float n = pickNoise(vP) * 0.5 + 0.5;
      gl_FragColor = vec4(vec3(n), 1.0);
    }`,
  params: {
    uNoiseType: { value: 2, min: 0, max: 2, step: 1, label: "ノイズの種類", options: { "value noise": 0, simplex: 1, fBm: 2 } },
    uFreq: { value: 6, min: 1, max: 40, step: 0.5, label: "細かさ（板の幅に入る格子の数）" },
    uOctaves: { value: 5, min: 1, max: 8, step: 1, label: "fBmで重ねる数（オクターブ）" },
    uFlow: { value: 0.1, min: 0, max: 1, step: 0.01, label: "模様が流れる速さ" },
    uDisplace: { value: 0, min: 0, max: 1, step: 0.01, label: "模様を高さにする強さ" },
  },
};
