// 展示会モードの仕上げ（後処理）。業務の画面と技術ガイドでは使わない（DESIGN.md の「展示会モードの作品の場面」）。
// - ブルーム：明るい所（スキャンの光った点、航跡の輪、船）だけをにじませる。明るい地では背景ごと光るので使わない
// - 周辺減光と粒子感：画面の端を落として視線を中央へ集める。粒子感はごく弱く、暗い地だけ
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";

const GradeShader = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uVignette: { value: 0.5 }, uGrain: { value: 0.03 } },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime, uVignette, uGrain;
    varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      vec2 d = vUv - 0.5;
      float v = 1.0 - uVignette * smoothstep(0.25, 0.85, length(d * vec2(1.2, 1.0)));
      float g = (hash(vUv * 1000.0 + fract(uTime) * 61.0) - 0.5) * uGrain;
      gl_FragColor = vec4(c.rgb * v + g, c.a);
    }`,
};

export class Cinematic {
  private composer: EffectComposer;
  private bloom: UnrealBloomPass;
  private grade: ShaderPass;

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
    this.composer = new EffectComposer(renderer);
    this.composer.addPass(new RenderPass(scene, camera));
    // しきい値を高めにして、地形の面は光らせず、光る点と線だけをにじませる
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.5, 0.45, 0.75);
    this.composer.addPass(this.bloom);
    this.grade = new ShaderPass(GradeShader);
    this.composer.addPass(this.grade);
    this.composer.addPass(new OutputPass());
  }

  /** 暗い地かどうかで、ブルームと粒子感の強さを変える */
  setTheme(dark: boolean) {
    this.bloom.enabled = dark;
    this.grade.uniforms.uVignette.value = dark ? 0.55 : 0.22;
    this.grade.uniforms.uGrain.value = dark ? 0.02 : 0;
  }

  setSize(w: number, h: number, pixelRatio: number) {
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(w, h);
  }

  render(time: number) {
    this.grade.uniforms.uTime.value = time;
    this.composer.render();
  }

  dispose() {
    this.bloom.dispose();
    this.grade.dispose();
    this.composer.dispose();
  }
}
