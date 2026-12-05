// 段階4：法線の計算。差分法・解析的微分・dFdx の3方式を切り替えて見比べる
import type { OceanStep } from "../types";
import { ampParam, debugParam, glsl, wavesUniforms } from "./shared";

export const s4: OceanStep = {
  name: "4 法線を3つの方法で出す",
  summary: "高さ h(x, z) の傾きから n = normalize(-∂h/∂x, 1, -∂h/∂z)。傾きを差分法・解析的微分・dFdx のどれで出すかを切り替える",
  lookAt: "法線を色で表示して見比べる。dFdx は三角形ごとに色が平らになり、網の目が見える。差分法はずらし幅（uEps）を大きくすると細かい波が消える",
  size: 10,
  segments: 160,
  camera: [0, 4, 8],
  uniforms: wavesUniforms,
  vertexShader: glsl.waves + /* glsl */ `
    uniform float uTime, uNormalMode, uEps;
    varying vec3 vWorld;
    varying vec3 vNormal;
    varying float vHeight;
    void main() {
      vec3 p = position;
      vec2 xz = p.xz;
      p.y = sineHeight(xz, uTime);
      vec2 slope;
      if (uNormalMode < 0.5) {
        // 差分法：少しずらした高さの差を、ずらし幅で割る（h を4回余計に呼ぶ）
        float e = uEps;
        slope = vec2(
          sineHeight(xz + vec2(e, 0.0), uTime) - sineHeight(xz - vec2(e, 0.0), uTime),
          sineHeight(xz + vec2(0.0, e), uTime) - sineHeight(xz - vec2(0.0, e), uTime)) / (2.0 * e);
      } else {
        // 解析的微分：式を微分した傾きをそのまま使う
        slope = sineSlope(xz, uTime);
      }
      vNormal = normalize(vec3(-slope.x, 1.0, -slope.y));
      vHeight = p.y;
      vec4 w = modelMatrix * vec4(p, 1.0);
      vWorld = w.xyz;
      gl_Position = projectionMatrix * viewMatrix * w;
    }`,
  fragmentShader: glsl.debug + /* glsl */ `
    uniform float uNormalMode, uAmpScale;
    varying vec3 vWorld;
    varying vec3 vNormal;
    varying float vHeight;
    void main() {
      vec3 n = normalize(vNormal); // 補間で長さが1でなくなるので、画素ごとに直す
      if (uNormalMode > 1.5) {
        // dFdx・dFdy：隣の画素との位置の差は面に沿う2本の向き。その外積が面の向き
        n = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
        if (n.y < 0.0) n = -n;
      }
      vec3 l = normalize(vec3(-0.4, 0.8, 0.3));
      vec3 col = vec3(0.1, 0.45, 0.6) * (0.25 + 0.75 * max(dot(n, l), 0.0));
      gl_FragColor = debugView(col, n, vHeight, 0.33 * max(uAmpScale, 0.01));
    }`,
  params: {
    uNormalMode: { value: 1, min: 0, max: 2, step: 1, label: "法線の出し方", options: { 差分法: 0, 解析的微分: 1, dFdx: 2 } },
    uEps: { value: 0.05, min: 0.001, max: 1, step: 0.001, label: "差分法のずらし幅" },
    uDebug: { ...debugParam, value: 1 },
    uAmpScale: ampParam,
  },
};
