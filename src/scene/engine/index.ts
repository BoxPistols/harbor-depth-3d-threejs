// 描画エンジンの入り口：空・波・海・光・仕上げをまとめ、港の場面から使う形にする
import * as THREE from "three";
import { addAir } from "./air";
import { createDrawer } from "./passes";
import { createPost } from "./post";
import { DETAIL } from "./quality";
import { createSea } from "./sea";
import { createSky } from "./sky";
import type { Engine, SeaLook, SeaPlace, Tier, Weather } from "./types";
import { createWaves } from "./waves";

export { densityOf, detectTier, tierFrom } from "./quality";
export { paintFor, toneInverse, toneMap, TONE_GLSL } from "./tone";
export { SKY_GLSL } from "./air";
export type { Engine, EngineUniforms, SeaLook, SeaPlace, SeaSite, Tier, Weather } from "./types";

/** 昼（ライトの画面）。空中写真の影と同じ向きの太陽 */
export const DAY: Weather = { sun: 50, azimuth: 142, cover: 0.22, haze: 0.3, wind: 5 };
/** 夕方（ダークの画面） */
export const EVENING: Weather = { sun: 6, azimuth: 248, cover: 0.3, haze: 0.4, wind: 4 };

/** 影が覆う範囲：芯（±820m）の、海の少し下から、いちばん高い建物の上まで */
const CORE = { half: 822, low: -2, high: 40 };
/** 地面と海がはね返す割合の平均（空の環境マップの下半分と同じ値） */
const GROUND = new THREE.Color(0.115, 0.12, 0.09);

/** place は海の土地柄。省けば福田の沖（遠州灘） */
export function createEngine(gl: THREE.WebGLRenderer, tier: Tier, place?: SeaPlace): Engine {
  const detail = DETAIL[tier], drawer = createDrawer(gl);
  const before = { toneMapping: gl.toneMapping, exposure: gl.toneMappingExposure, enabled: gl.shadowMap.enabled, type: gl.shadowMap.type, auto: gl.shadowMap.autoUpdate };
  // low だけは画面へ直接描くので、材質の側で画面の明るさへ変える。ほかの段は、仕上げで1回だけ変える
  gl.toneMapping = detail.samples ? THREE.NoToneMapping : THREE.NeutralToneMapping;
  gl.toneMappingExposure = 1;
  gl.shadowMap.enabled = detail.shadow > 0;
  gl.shadowMap.type = THREE.PCFShadowMap;
  gl.shadowMap.autoUpdate = false;                                       // 影は、日差しの向きか物の形が変わったときだけ描き直す

  const sky = createSky(gl, drawer, detail), waves = createWaves(gl, drawer, detail.waves, place?.downwind);
  const sun = new THREE.DirectionalLight(), ambient = new THREE.HemisphereLight();
  sun.name = "sun";
  sun.castShadow = detail.shadow > 0;
  sun.shadow.mapSize.set(detail.shadow || 1, detail.shadow || 1);
  sun.shadow.normalBias = tier === "high" ? 0.35 : 0.7;
  sun.shadow.camera.up.set(0, 0, -1);                                    // 影の画像の縦を南北にそろえ、四角い芯の範囲を無駄なく覆う
  ambient.visible = detail.sky === 0;
  const sea = createSea(gl, drawer, detail, sky, waves, sun, place), post = detail.samples ? createPost(gl, drawer, detail) : null;

  const size = new THREE.Vector2(), corner = new THREE.Vector3();
  let weather: Weather = { ...DAY }, set = false;

  /** 芯の範囲の箱が、ちょうど収まるように影のカメラを置く */
  function placeSun() {
    const { uSunDir, uSunColor, uSkyColor } = sky.uniforms, { shadow } = sun, eye = shadow.camera;
    const power = Math.max(uSunColor.value.r, uSunColor.value.g, uSunColor.value.b);
    sun.color.copy(uSunColor.value).multiplyScalar(power > 0 ? 1 / power : 0);
    sun.intensity = power;
    sun.position.copy(uSunDir.value).multiplyScalar(3000);
    // 空からの光。下から来る分は、日の当たった地面と海がはね返す光
    ambient.color.copy(uSkyColor.value).multiplyScalar(Math.PI);
    ambient.groundColor.copy(uSunColor.value).multiplyScalar(Math.max(uSunDir.value.y, 0)).add(ambient.color).multiply(GROUND);
    ambient.intensity = 1;
    eye.position.copy(sun.position);
    eye.lookAt(0, 0, 0);
    eye.updateMatrixWorld();
    const min = new THREE.Vector3(Infinity, Infinity, Infinity), max = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
    for (let i = 0; i < 8; i++) {
      corner.set(i & 1 ? CORE.half : -CORE.half, i & 2 ? CORE.high : CORE.low, i & 4 ? CORE.half : -CORE.half).applyMatrix4(eye.matrixWorldInverse);
      min.min(corner);
      max.max(corner);
    }
    Object.assign(eye, { left: min.x, right: max.x, bottom: min.y, top: max.y, near: Math.max(-max.z - 200, 1), far: -min.z + 20 });
    eye.updateProjectionMatrix();
    gl.shadowMap.needsUpdate = true;
  }
  const engine: Engine = {
    tier, sun, ambient, backdrop: sky.backdrop, sea: sea.object, uniforms: sky.uniforms,
    get environment() { return sky.environment; },
    setWeather(next) {
      weather = { ...next };
      if (!sky.setWeather(weather) && set) return;
      set = true;
      placeSun();
    },
    restore() { sky.reset(); sea.restore(); engine.setWeather(weather); },
    setSea(look: Partial<SeaLook>) { sea.setLook(look); },
    setGrade(v) { post?.setGrade(v); },
    setAir(v) { sky.setAir(v); },
    setBloom(v) { post?.setBloom(v); },
    setSite(site) { sea.setSite(site); },
    air: (material) => addAir(material, sky.uniforms),
    refreshShadow() { gl.shadowMap.needsUpdate = true; },
    update(time, dt, camera) {
      if (!set) engine.setWeather(weather);
      camera.updateMatrixWorld();
      sky.uniforms.uTime.value = time;
      sky.update(time, dt > 0);
      sky.aim(camera);
      sea.update(weather, time, dt, camera);
    },
    compile(scene, camera) { (post ?? gl).compile(scene, camera); },
    render(scene, camera) {
      if (post) post.render(scene, camera);
      else gl.render(scene, camera);
    },
    setSize(width, height, pixelRatio) {
      gl.setPixelRatio(pixelRatio);
      gl.setSize(width, height, false);
      gl.getDrawingBufferSize(size);
      post?.setSize(size.x, size.y);
    },
    dispose() {
      [sea, waves, sky, drawer].forEach((item) => item.dispose());
      post?.dispose();
      sun.dispose();
      Object.assign(gl, { toneMapping: before.toneMapping, toneMappingExposure: before.exposure });
      Object.assign(gl.shadowMap, { enabled: before.enabled, type: before.type, autoUpdate: before.auto });
    },
  };
  return engine;
}
