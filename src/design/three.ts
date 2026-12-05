// トークンの色を Three.js の色にする。3D の色はすべてここを通す
import * as THREE from "three";
import { toLinearRgb } from "./color";
import type { ThemePair } from "./tokens";

/**
 * 色の文字列から THREE.Color を作る。16進は Three.js にそのまま読ませ（sRGB → リニアの変換も Three.js が行う）、
 * Three.js が読めない oklch は color.ts でリニアの値に直して渡す
 */
export function threeColor(value: string, target = new THREE.Color()): THREE.Color {
  if (value.trim().startsWith("#")) return target.set(value);
  const { r, g, b } = toLinearRgb(value);
  return target.setRGB(r, g, b, THREE.LinearSRGBColorSpace);
}

/** ライト／ダークの組から、今のテーマの色を作る */
export const themeColor = (pair: ThemePair, dark: boolean, target?: THREE.Color) => threeColor(dark ? pair.dark : pair.light, target);
