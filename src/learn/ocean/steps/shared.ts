// 各段階で使い回す、GLSL の部品とつまみ
import * as THREE from "three";
import noise from "../glsl/noise.glsl?raw";
import waves from "../glsl/waves.glsl?raw";
import lighting from "../glsl/lighting.glsl?raw";
import debug from "../glsl/debug.glsl?raw";
import { wavesUniform } from "../waves";
import type { OceanParam } from "../types";

export const glsl = { noise, waves, lighting, debug };

/** uniform vec4 uWaves[4] */
export const wavesUniforms = () => ({ uWaves: { value: wavesUniform().map((w) => new THREE.Vector4(...w)) } });

export const debugParam: OceanParam = {
  value: 0, min: 0, max: 2, step: 1, label: "確かめる表示（通常／法線を色で／高さを白黒で）",
  options: { 通常: 0, 法線: 1, 高さ: 2 },
};
export const ampParam: OceanParam = { value: 1, min: 0, max: 2.5, step: 0.05, label: "波の高さの倍率" };
