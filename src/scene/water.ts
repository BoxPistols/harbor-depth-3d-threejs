// 第5章 GLSL：水面をShaderMaterialで描く。
// 第6章 水中：標準のマテリアルにonBeforeCompileで処理を差し込み、光の揺らぎと深さによる減光を足す
import * as THREE from "three";
import { SIZE } from "./depth";

/** 海底と水面で共有するuniform。値を書き換えると、シェーダーを作り直さずに表示が変わる */
export interface WaterUniforms {
  uTime: THREE.IUniform<number>;
  uCaustics: THREE.IUniform<number>;
  uDim: THREE.IUniform<number>;
  uMaxY: THREE.IUniform<number>;
}

export function makeWaterUniforms(): WaterUniforms {
  return { uTime: { value: 0 }, uCaustics: { value: 1 }, uDim: { value: 1 }, uMaxY: { value: -1.56 } };
}

/**
 * MeshStandardMaterialの計算が終わった後に、水中の表現を足す。
 * 光や影の計算は標準のものをそのまま使えるのが、ShaderMaterialで全部書くより良い点
 */
export function patchUnderwater(material: THREE.MeshStandardMaterial, u: WaterUniforms) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWorld;")
      .replace("#include <project_vertex>", "#include <project_vertex>\nvWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWorld;\nuniform float uTime, uCaustics, uDim, uMaxY;")
      .replace(
        "#include <dithering_fragment>",
        `#include <dithering_fragment>
        if (vWorld.y < 0.0) {
          float d = clamp(vWorld.y / uMaxY, 0.0, 1.0);
          vec2 p = vWorld.xz * 4.5; float c = 0.0;
          for (int i = 0; i < 3; i++) {
            p += vec2(sin(p.y * 1.7 + uTime * 0.7), cos(p.x * 1.3 - uTime * 0.6)) * 0.55;
            c += abs(sin(p.x) * cos(p.y));
          }
          c = pow(1.0 - clamp(c / 3.0, 0.0, 1.0), 5.0) * 0.45 * (1.0 - d * 0.8);
          gl_FragColor.rgb += vec3(0.8, 0.95, 1.0) * c * uCaustics;
          gl_FragColor.rgb = mix(gl_FragColor.rgb, gl_FragColor.rgb * 0.45, d * uDim);
          gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.03, 0.2, 0.27), d * 0.45 * uDim);
        }`,
      );
  };
  // 同じ差し込みをしたマテリアルどうしで、作ったシェーダーを使い回す目印
  material.customProgramCacheKey = () => "underwater-v1";
}

/** 波打つ水面。法線は画素ごとに座標の傾き（dFdx・dFdy）から作る */
export function makeWaterSurface(u: WaterUniforms): THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial> {
  const geo = new THREE.PlaneGeometry(SIZE, SIZE, 120, 120).rotateX(-Math.PI / 2);
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: { uTime: u.uTime, uSun: { value: new THREE.Vector3(-0.5, 0.8, 0.3).normalize() } },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vW;
      void main() {
        vec3 p = position;
        p.y += sin(p.x * 3.1 + uTime * 1.1) * 0.012 + sin(p.z * 4.3 - uTime * 0.8) * 0.01;
        vec4 w = modelMatrix * vec4(p, 1.0);
        vW = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uSun;
      varying vec3 vW;
      void main() {
        vec3 n = normalize(cross(dFdx(vW), dFdy(vW)));
        if (n.y < 0.0) n = -n;
        vec3 v = normalize(cameraPosition - vW);
        float fresnel = pow(1.0 - abs(dot(n, v)), 3.0);
        float spec = pow(max(dot(n, normalize(uSun + v)), 0.0), 160.0);
        vec3 col = mix(vec3(0.07, 0.4, 0.5), vec3(0.85, 0.93, 0.95), fresnel) + spec;
        float alpha = cameraPosition.y < 0.0 ? 0.5 : mix(0.08, 0.6, fresnel);
        gl_FragColor = vec4(col, alpha);
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 1; // 透明な物は、不透明な海底の後に描く
  return mesh;
}
