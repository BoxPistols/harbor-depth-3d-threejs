// 仕上げ：場面を HDR の画像に描き、強い光をごく弱くにじませ、最後に1回だけ画面の明るさへ変える
import * as THREE from "three";
import { hdrTarget, makePass, type Drawer } from "./passes";
import type { Detail } from "./quality";
import { TONE_GLSL } from "./tone";

const BLOOM = 0.035;                     // にじみを混ぜる割合

// 半分へ縮める。まわりの13点を重み付きで足し、細かい点がちらつかないようにする。始めの1回は、明るすぎる点の重みを下げる
const DOWN = /* glsl */ `
  uniform sampler2D tFrom; uniform bool uFirst; in vec2 vUv; out vec4 o;
  void main() {
    vec2 px = 1.0 / vec2(textureSize(tFrom, 0)); vec3 sum = vec3(0.0); float all = 0.0;
    for (int i = 0; i < 13; i++) {
      vec2 at = i < 9 ? vec2(i % 3 - 1, i / 3 - 1) * 2.0 : vec2((i - 9) % 2, (i - 9) / 2) * 2.0 - 1.0;
      float w = i < 9 ? (i == 4 ? 0.125 : i % 2 == 0 ? 0.03125 : 0.0625) : 0.125;
      vec3 c = min(textureLod(tFrom, vUv + at * px, 0.0).rgb, 80.0);
      if (uFirst) w /= 1.0 + max(c.r, max(c.g, c.b));
      sum += c * w; all += w;
    }
    o = vec4(sum / all, 1.0);
  }`;

// 倍へ広げながら、ひとつ細かい画像に足す
const UP = /* glsl */ `
  uniform sampler2D tFrom; in vec2 vUv; out vec4 o;
  void main() {
    vec2 px = 1.0 / vec2(textureSize(tFrom, 0)); vec3 sum = vec3(0.0);
    for (int i = 0; i < 9; i++) sum += textureLod(tFrom, vUv + vec2(i % 3 - 1, i / 3 - 1) * px, 0.0).rgb * (i == 4 ? 4.0 : i % 2 == 0 ? 1.0 : 2.0);
    o = vec4(sum / 16.0, 1.0);
  }`;

const FINISH = /* glsl */ `
  uniform sampler2D tScene, tBloom; uniform float uBloom; in vec2 vUv; out vec4 o;
  ${TONE_GLSL}
  void main() {
    vec3 c = mix(texelFetch(tScene, ivec2(gl_FragCoord.xy), 0).rgb, textureLod(tBloom, vUv, 0.0).rgb, uBloom);
    c = clamp(toneMapNeutral(max(c, 0.0)), 0.0, 1.0);
    c = mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));   // リニア → sRGB
    // 8ビットに丸めるときの段を、1段より細かい決まった模様で散らす（空のなめらかな濃淡に、縞を出さない）
    float dither = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
    o = vec4(c + dither / 255.0, 1.0);
  }`;

export interface Post {
  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera): void;
  setSize(width: number, height: number): void;
  dispose(): void;
}

/** width と height は、描く画素の数 */
export function createPost(gl: THREE.WebGLRenderer, { draw }: Drawer, detail: Detail): Post {
  const view = hdrTarget(1, 1, { depthBuffer: true, samples: Math.min(detail.samples, gl.capabilities.maxSamples) });
  const steps = Array.from({ length: detail.bloom }, () => hdrTarget(1, 1));
  const down = makePass(DOWN, { tFrom: { value: null }, uFirst: { value: false } });
  const up = makePass(UP, { tFrom: { value: null } }, { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor });
  const finish = makePass(FINISH, { tScene: { value: view.texture }, tBloom: { value: steps[0].texture }, uBloom: { value: BLOOM } });
  return {
    render(scene, camera) {
      const before = gl.getRenderTarget();
      gl.setRenderTarget(view);
      gl.render(scene, camera);
      gl.setRenderTarget(before);
      steps.forEach((target, i) => {
        down.uniforms.tFrom.value = (i ? steps[i - 1] : view).texture;
        down.uniforms.uFirst.value = i === 0;
        draw(down, target);
      });
      for (let i = steps.length - 1; i > 0; i--) {
        up.uniforms.tFrom.value = steps[i].texture;
        draw(up, steps[i - 1]);
      }
      finish.uniforms.uBloom.value = BLOOM / 1;
      draw(finish, before);
    },
    setSize(width, height) {
      view.setSize(width, height);
      steps.forEach((target, i) => target.setSize(Math.max(1, width >> i + 1), Math.max(1, height >> i + 1)));
    },
    dispose() {
      [view, ...steps, down, up, finish].forEach((item) => item.dispose());
    },
  };
}
