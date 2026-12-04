// 段階7：仕上げ。細かいさざ波（fBmの法線）、頂の泡、深さによる色、遠くの霧、昼と夜
import type { OceanStep } from "../types";
import { ampParam, debugParam, glsl, wavesUniforms } from "./shared";

export const s7: OceanStep = {
  name: "7 仕上げ（さざ波・泡・色・霧）",
  summary: "大きな形は頂点の Gerstner波、細かいさざ波は画素ごとの fBm の傾きで法線だけを揺らす。頂に泡、遠くは霧で空になじませる",
  lookAt: "昼と夜（uNight）を切り替えて2枚で見比べる。さざ波（uDetail）を0にすると、面がのっぺりする",
  size: 120,
  segments: 256,
  camera: [0, 2.4, 10],
  target: [0, 0.3, -6],
  uniforms: wavesUniforms,
  background: (v) => (v.uNight > 0.5 ? 0x0b1626 : 0xa9c7d6),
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
  fragmentShader: glsl.noise + glsl.lighting + glsl.debug + /* glsl */ `
    uniform float uTime, uDetail, uFoam, uNight, uFog, uAmpScale;
    varying vec3 vWorld;
    varying vec3 vNormal;
    varying float vHeight;

    // さざ波の高さ。2つの向きに流れる fBm を足す
    float ripple(vec2 p) {
      return fbm(p * 1.3 + vec2(uTime * 0.25, uTime * 0.1), 3.0) + 0.5 * fbm(p * 2.1 - vec2(uTime * 0.12, -uTime * 0.2), 2.0);
    }

    void main() {
      float dist = length(cameraPosition - vWorld);
      // 細かい波は遠くでちらつくので、遠いほど弱める
      float detail = uDetail * (1.0 - smoothstep(8.0, 30.0, dist));
      // 差分法で fBm の傾きを出し、大きな波の法線に足す（形は変えず、光り方だけを変える）。
      // 画素ごとのノイズは重いので、前進差分（3回）にし、効かない遠くでは計算しない
      vec3 n = normalize(vNormal);
      if (detail > 0.001) {
        float e = 0.03;
        float r0 = ripple(vWorld.xz);
        vec2 s = vec2(ripple(vWorld.xz + vec2(e, 0.0)) - r0, ripple(vWorld.xz + vec2(0.0, e)) - r0) / e;
        n = normalize(n + vec3(-s.x, 0.0, -s.y) * 0.08 * detail);
      }

      vec3 v = normalize(cameraPosition - vWorld);
      // 昼は太陽、夜は低い月。光の色と空の色を入れ替える
      vec3 l = uNight > 0.5 ? sunDirection(18.0, 190.0) : sunDirection(25.0, 200.0);
      vec3 lightCol = uNight > 0.5 ? vec3(0.75, 0.82, 1.0) * 0.6 : vec3(1.0, 0.95, 0.85);
      vec3 horizon = uNight > 0.5 ? vec3(0.04, 0.09, 0.15) : vec3(0.66, 0.78, 0.84);
      vec3 zenith = uNight > 0.5 ? vec3(0.01, 0.02, 0.05) : vec3(0.2, 0.45, 0.75);
      vec3 deep = uNight > 0.5 ? vec3(0.004, 0.02, 0.04) : vec3(0.01, 0.12, 0.2);
      vec3 shallow = uNight > 0.5 ? vec3(0.02, 0.07, 0.09) : vec3(0.05, 0.35, 0.4);

      // 水の色：波の頂は薄くて光が透けるので明るい緑がかった色、谷は深い青
      float crest = clamp(vHeight / (0.33 * max(uAmpScale, 0.01)) * 0.5 + 0.5, 0.0, 1.0);
      vec3 body = mix(deep, shallow, crest * crest) * (0.5 + 0.5 * max(dot(n, l), 0.0));

      vec3 sky = skyColor(reflect(-v, n), horizon, zenith);
      float F = fresnelSchlick(dot(n, v), 0.02);
      vec3 col = mix(body, sky, F) + lightCol * blinnPhong(n, v, l, 400.0) * 1.5;

      // 泡：高い所に、ノイズで途切れ途切れに出す
      float foamNoise = valueNoise(vWorld.xz * 6.0 + uTime * 0.3) * 0.6 + valueNoise(vWorld.xz * 17.0) * 0.4;
      float foam = smoothstep(0.62, 0.95, crest + (foamNoise - 0.5) * 0.35) * uFoam;
      col = mix(col, (uNight > 0.5 ? vec3(0.25, 0.3, 0.36) : vec3(0.92, 0.96, 0.97)), foam);

      // 霧：遠いほど地平線の色に近づけ、板の端を隠す
      float fog = 1.0 - exp(-pow(dist * uFog, 2.0));
      col = mix(col, horizon, fog);
      gl_FragColor = debugView(col, n, vHeight, 0.33 * max(uAmpScale, 0.01));
    }`,
  params: {
    uSteepness: { value: 0.7, min: 0, max: 1, step: 0.01, label: "頂の尖り" },
    uDetail: { value: 1, min: 0, max: 3, step: 0.05, label: "さざ波の強さ" },
    uFoam: { value: 0.8, min: 0, max: 1, step: 0.01, label: "泡の量" },
    uFog: { value: 0.022, min: 0, max: 0.06, step: 0.001, label: "霧の濃さ" },
    uNight: { value: 0, min: 0, max: 1, step: 1, label: "昼と夜", options: { 昼: 0, 夜: 1 } },
    uDebug: debugParam,
    uAmpScale: { ...ampParam, value: 1.2 },
  },
};
