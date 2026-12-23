// 霞：遠い物ほど、間の空気の色へ近づける。標準の材質には patch() で足し、海は同じ GLSL を中で使う
import * as THREE from "three";
import { SKY_TABLE } from "./atmosphere";
import { patch } from "./patch";
import type { EngineUniforms } from "./types";

/** 空と光の値を引く GLSL。EngineUniforms の値を使う */
export const SKY_GLSL = /* glsl */ `
  uniform highp sampler2D tAir; uniform vec3 uSunDir, uSunColor, uSkyColor, uAirLoss;
  // 雲の無い空の色。d は長さ1の向きで、地平線より下は地平線の色になる
  vec3 airSky(vec3 d) {
    float c = dot(d.xz, uSunDir.xz) / max(length(d.xz) * length(uSunDir.xz), 1e-5);
    vec2 uv = sqrt(clamp(vec2(0.5 - 0.5 * c, d.y), 0.0, 1.0));
    return textureLod(tAir, (uv * vec2(${SKY_TABLE.width - 1}.0, ${SKY_TABLE.height - 1}.0) + 0.5) / vec2(${SKY_TABLE.width}.0, ${SKY_TABLE.height}.0), 0.0).rgb;
  }
  // 高さ a から b（m）までの空気の、海面の近くと比べた濃さの平均。1.2km 上がるごとに 1/e になる
  float airThin(float a, float b) {
    float d = (b - a) / 1200.0;
    return abs(d) < 0.001 ? exp(-a / 1200.0) : (exp(-a / 1200.0) - exp(-b / 1200.0)) / d;
  }
  // color が、カメラから ray だけ離れた所にあるときの見え方
  vec3 throughAir(vec3 color, vec3 ray, float eyeY) {
    float far = length(ray);
    vec3 pass = exp(-uAirLoss * far * airThin(eyeY, eyeY + ray.y));
    return color * pass + airSky(vec3(ray.x, 0.0, ray.z) / far) * (1.0 - pass);
  }
`;

/** 霞を材質に足す。カメラとの位置の差を、描く物の種類（インスタンスなど）によらずに求める */
export const addAir = <M extends THREE.Material>(material: M, uniforms: EngineUniforms): M => patch(material, "air", (shader) => {
  if (!shader.vertexShader.includes("#include <project_vertex>")) return;                  // スプライトなど、位置の求め方が違う材質には足せない
  const { tAir, uSunDir, uSunColor, uSkyColor, uAirLoss } = uniforms;
  Object.assign(shader.uniforms, { tAir, uSunDir, uSunColor, uSkyColor, uAirLoss });
  shader.vertexShader = `varying vec3 vAir;\n${shader.vertexShader}`
    .replace("#include <project_vertex>", "#include <project_vertex>\nvAir = transpose(mat3(viewMatrix)) * mvPosition.xyz;");
  shader.fragmentShader = shader.fragmentShader
    .replace("void main() {", `varying vec3 vAir;\n${SKY_GLSL}\nvoid main() {`)
    .replace("#include <tonemapping_fragment>", "gl_FragColor.rgb = throughAir(gl_FragColor.rgb, vAir, cameraPosition.y);\n#include <tonemapping_fragment>");
});
