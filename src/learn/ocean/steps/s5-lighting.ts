// 段階5：光の当て方。ランバート → 照り返し（ブリン・フォン）→ フレネルと空の映り込み、の順に足す
import type { OceanStep } from "../types";
import { ampParam, debugParam, glsl, wavesUniforms } from "./shared";

export const s5: OceanStep = {
  name: "5 光を当てる",
  summary: "法線と光の向きから明るさを決める。水は光をほとんど映すので、フレネルと空の映り込みで一気に水らしくなる",
  lookAt: "光の段階を 0→1→2 と上げて見比べる。カメラを下げて水平に近い角度から見ると、フレネルで空の色が強くなる",
  size: 30,
  segments: 256,
  camera: [0, 2.2, 9],
  target: [0, 0, -2],
  uniforms: wavesUniforms,
  background: () => 0xa9c7d6,
  vertexShader: glsl.waves + /* glsl */ `
    uniform float uTime;
    varying vec3 vWorld;
    varying vec3 vNormal;
    varying float vHeight;
    void main() {
      vec3 p = position;
      p.y = sineHeight(p.xz, uTime);
      vec2 s = sineSlope(position.xz, uTime);
      vNormal = normalize(vec3(-s.x, 1.0, -s.y));
      vHeight = p.y;
      vec4 w = modelMatrix * vec4(p, 1.0);
      vWorld = w.xyz;
      gl_Position = projectionMatrix * viewMatrix * w;
    }`,
  fragmentShader: glsl.lighting + glsl.debug + /* glsl */ `
    uniform float uLightMode, uSunElevation, uShininess, uAmpScale;
    varying vec3 vWorld;
    varying vec3 vNormal;
    varying float vHeight;
    void main() {
      vec3 n = normalize(vNormal);
      vec3 v = normalize(cameraPosition - vWorld);
      vec3 l = sunDirection(uSunElevation, 200.0);
      vec3 water = vec3(0.02, 0.2, 0.28);
      // 0：ランバート（光に向いた面ほど明るい）
      vec3 col = water * (0.3 + 0.7 * max(dot(n, l), 0.0));
      if (uLightMode > 0.5) {
        // 1：照り返し。shininess が大きいほど、小さく鋭い光になる
        col += vec3(1.0, 0.95, 0.85) * blinnPhong(n, v, l, uShininess);
      }
      if (uLightMode > 1.5) {
        // 2：フレネルで、水の色と空の映り込みを混ぜる
        vec3 r = reflect(-v, n);
        vec3 sky = skyColor(r, vec3(0.66, 0.78, 0.84), vec3(0.2, 0.45, 0.75));
        float F = fresnelSchlick(dot(n, v), 0.02);
        col = mix(water * (0.4 + 0.6 * max(dot(n, l), 0.0)), sky, F) + vec3(1.0, 0.95, 0.85) * blinnPhong(n, v, l, uShininess);
      }
      gl_FragColor = debugView(col, n, vHeight, 0.33 * max(uAmpScale, 0.01));
    }`,
  params: {
    uLightMode: { value: 2, min: 0, max: 2, step: 1, label: "光の段階", options: { ランバート: 0, "+照り返し": 1, "+フレネルと空": 2 } },
    uSunElevation: { value: 25, min: 2, max: 89, step: 1, label: "太陽の高さ（度）" },
    uShininess: { value: 200, min: 8, max: 1000, step: 1, label: "照り返しの鋭さ" },
    uDebug: debugParam,
    uAmpScale: ampParam,
  },
};
