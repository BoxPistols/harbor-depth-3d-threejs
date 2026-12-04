// 段階2：頂点を動かす。sin波で板を上下させる（色は高さで付けるだけで、光はまだ当てない）
import type { OceanStep } from "../types";

export const s2: OceanStep = {
  name: "2 sin波で頂点を動かす",
  summary: "頂点シェーダーで position.y を sin波で書き換える。分割数が足りないと波の形が角張る",
  lookAt: "横から見ると波の形が見える。網目を出すと、頂点が上下しているのが分かる。光を当てていないので立体感は弱い",
  size: 10,
  segments: 128,
  camera: [0, 3.5, 9],
  vertexShader: /* glsl */ `
    uniform float uTime, uAmp, uWavelength, uSpeed;
    varying float vHeight;
    void main() {
      vec3 p = position; // 板は寝かせてあるので、xz が水平、y が高さ
      float k = 6.2831 / uWavelength;
      p.y += uAmp * sin(k * p.x - uTime * uSpeed);
      vHeight = p.y;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    uniform float uAmp;
    varying float vHeight;
    void main() {
      float t = clamp(vHeight / max(uAmp, 1e-3) * 0.5 + 0.5, 0.0, 1.0);
      gl_FragColor = vec4(mix(vec3(0.02, 0.18, 0.32), vec3(0.35, 0.8, 0.85), t), 1.0);
    }`,
  params: {
    uAmp: { value: 0.3, min: 0, max: 1, step: 0.01, label: "振幅（波の高さ）" },
    uWavelength: { value: 3, min: 0.3, max: 8, step: 0.1, label: "波長" },
    uSpeed: { value: 2, min: 0, max: 6, step: 0.1, label: "速さ" },
  },
};
