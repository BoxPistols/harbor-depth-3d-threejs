// 段階6：Gerstner波。点を波の進む向きにも動かして、頂を尖らせ谷を平らにする
import type { OceanStep } from "../types";
import { ampParam, debugParam, glsl, wavesUniforms } from "./shared";

export const s6: OceanStep = {
  name: "6 Gerstner波",
  summary: "点を上下だけでなく横にも動かす。頂に点が集まり、谷では点が離れるので、頂が尖り谷が平らになる。法線も式から出す",
  lookAt: "尖り（uSteepness）を0から上げていく。0 は段階5と同じsin波。網目を出すと、頂に頂点が寄っているのが分かる",
  size: 30,
  segments: 256,
  camera: [0, 2.2, 9],
  target: [0, 0, -2],
  uniforms: wavesUniforms,
  background: () => 0xa9c7d6,
  vertexShader: glsl.waves + /* glsl */ `
    uniform float uTime, uSteepness;
    varying vec3 vWorld;
    varying vec3 vNormal;
    varying float vHeight;
    void main() {
      vec3 p, n;
      gerstnerWaves(position.xz, uTime, uSteepness, p, n);
      vNormal = n;
      vHeight = p.y;
      vec4 w = modelMatrix * vec4(p, 1.0);
      vWorld = w.xyz;
      gl_Position = projectionMatrix * viewMatrix * w;
    }`,
  fragmentShader: glsl.lighting + glsl.debug + /* glsl */ `
    uniform float uAmpScale;
    varying vec3 vWorld;
    varying vec3 vNormal;
    varying float vHeight;
    void main() {
      vec3 n = normalize(vNormal);
      vec3 v = normalize(cameraPosition - vWorld);
      vec3 l = sunDirection(25.0, 200.0);
      vec3 water = vec3(0.02, 0.2, 0.28);
      vec3 sky = skyColor(reflect(-v, n), vec3(0.66, 0.78, 0.84), vec3(0.2, 0.45, 0.75));
      float F = fresnelSchlick(dot(n, v), 0.02);
      vec3 col = mix(water * (0.4 + 0.6 * max(dot(n, l), 0.0)), sky, F) + vec3(1.0, 0.95, 0.85) * blinnPhong(n, v, l, 200.0);
      gl_FragColor = debugView(col, n, vHeight, 0.33 * max(uAmpScale, 0.01));
    }`,
  params: {
    uSteepness: { value: 0.6, min: 0, max: 1, step: 0.01, label: "頂の尖り（0でsin波、1で限界）" },
    uDebug: debugParam,
    uAmpScale: ampParam,
  },
};
