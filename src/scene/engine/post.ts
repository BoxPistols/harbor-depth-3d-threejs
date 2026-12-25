// 仕上げ：場面を HDR の画像に描き、強い光をごく弱くにじませ、最後に1回だけ画面の明るさへ変える
import * as THREE from "three";
import { hdrTarget, makePass, type Drawer } from "./passes";
import type { Detail } from "./quality";
import { TONE_GLSL } from "./tone";

const BLOOM = 0.035;                     // にじみを混ぜる割合の既定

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
  uniform sampler2D tScene, tBloom; uniform float uBloom, uGrade; in vec2 vUv; out vec4 o;
  ${TONE_GLSL}
  // 写真の現像にあたる調整：黒を締め、中ほどの明暗の差と鮮やかさを少し足す。明るい側は白飛びしないよう、なだらかに寄せる
  vec3 develop(vec3 c) {
    c = max((c - 0.09) / 0.91 * 1.13, 0.0);
    c = mix(c, 1.0 - 0.2 * exp(-(c - 0.8) / 0.2), step(0.8, c));
    c = mix(c, c * c * (3.0 - 2.0 * c), 0.28);
    return clamp(mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, 1.16), 0.0, 1.0);
  }
  // 描いた物の色。aが1より小さい画素（水の中の光など、取る位置を画素ごとにずらして描いた所）は、まわり9画素の同じ種類の画素と平均する。
  // ずらし方は3×3の中でほぼ均等に散るので、平均するとずらした跡が消える。物の輪郭の外へは混ぜない
  vec3 seen(ivec2 at) {
    vec4 here = texelFetch(tScene, at, 0);
    if (here.a > 0.99) return here.rgb;
    ivec2 last = textureSize(tScene, 0) - 1; vec4 sum = vec4(0.0);
    for (int i = 0; i < 9; i++) {
      vec4 c = texelFetch(tScene, clamp(at + ivec2(i % 3 - 1, i / 3 - 1), ivec2(0), last), 0);
      sum += vec4(c.rgb, 1.0) * max(1.0 - c.a, 0.0);
    }
    return mix(sum.rgb / max(sum.a, 1e-4), here.rgb, here.a);
  }
  void main() {
    vec3 c = mix(seen(ivec2(gl_FragCoord.xy)), textureLod(tBloom, vUv, 0.0).rgb, uBloom);
    c = clamp(toneMapNeutral(max(c, 0.0)), 0.0, 1.0);
    c = mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));   // リニア → sRGB
    if (uGrade > 0.0) c = mix(c, develop(c), uGrade);
    // 8ビットに丸めるときの段を、1段より細かい決まった模様で散らす（空のなめらかな濃淡に、縞を出さない）
    float dither = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
    o = vec4(c + dither / 255.0, 1.0);
  }`;

export interface Post {
  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera): void;
  /** 描かずに、render で使うシェーダーだけを組み立てる */
  compile(scene: THREE.Scene, camera: THREE.PerspectiveCamera): void;
  /** 写真らしい締まりを足す強さ（0〜1） */
  setGrade(v: number): void;
  /** 強い光のにじみ（0〜1）。0 にすると、まわりの明るさが色に混ざらない */
  setBloom(v: number): void;
  /** width と height は、描く画素の数 */
  setSize(width: number, height: number): void;
  dispose(): void;
}

export function createPost(gl: THREE.WebGLRenderer, { draw }: Drawer, detail: Detail, bloom = BLOOM): Post {
  const view = hdrTarget(1, 1, { depthBuffer: true, samples: Math.min(detail.samples, gl.capabilities.maxSamples) });
  const steps = Array.from({ length: detail.bloom }, () => hdrTarget(1, 1));
  const down = makePass(DOWN, { tFrom: { value: null }, uFirst: { value: false } });
  const up = makePass(UP, { tFrom: { value: null } }, { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor });
  const finish = makePass(FINISH, { tScene: { value: view.texture }, tBloom: { value: steps[0].texture }, uBloom: { value: bloom }, uGrade: { value: 0 } });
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
      draw(finish, before);
    },
    compile(scene, camera) {
      const before = gl.getRenderTarget();
      gl.setRenderTarget(view);                                            // シェーダーは描く先の色の形式ごとに違うので、同じ先に向けておく
      gl.compile(scene, camera);
      gl.setRenderTarget(before);
    },
    setGrade(v) { finish.uniforms.uGrade.value = v; },
    setBloom(v) { finish.uniforms.uBloom.value = BLOOM * v; },
    setSize(width, height) {
      view.setSize(width, height);
      steps.forEach((target, i) => target.setSize(Math.max(1, width >> i + 1), Math.max(1, height >> i + 1)));
    },
    dispose() {
      [view, ...steps, down, up, finish].forEach((item) => item.dispose());
    },
  };
}
