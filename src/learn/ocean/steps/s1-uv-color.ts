// 段階1：ShaderMaterial の基本。UV（板の上の0〜1の座標）で色を付け、uTime で動かす
import type { OceanStep } from "../types";

export const s1: OceanStep = {
  name: "1 UVで色を付けて動かす",
  summary: "頂点シェーダーは位置を画面に写すだけ。フラグメントシェーダーで、UVと時刻から色を決める",
  lookAt: "縞が流れる。uBands で縞の数、uSpeed で速さが変わる。板は平らなまま",
  size: 10,
  segments: 1,
  camera: [0, 9, 5],
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv; // attribute（頂点ごとの値）を varying で フラグメントシェーダーへ渡す
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    uniform float uTime, uSpeed, uBands;
    varying vec2 vUv; // 3つの頂点の値が、画素の位置に応じて補間されて届く
    void main() {
      float band = 0.5 + 0.5 * sin(vUv.x * uBands * 6.2831 + uTime * uSpeed);
      vec3 deep = vec3(0.02, 0.18, 0.32), shallow = vec3(0.25, 0.72, 0.8);
      gl_FragColor = vec4(mix(deep, shallow, band * vUv.y), 1.0);
    }`,
  params: {
    uSpeed: { value: 1.5, min: 0, max: 6, step: 0.1, label: "縞の流れる速さ" },
    uBands: { value: 4, min: 1, max: 12, step: 1, label: "縞の数" },
  },
};
