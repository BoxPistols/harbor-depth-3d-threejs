// 第2章 地形：格子データからBufferGeometryを作る。
// 第3章 色：水深に応じた頂点色を付ける
import * as THREE from "three";
import { MAX_DEPTH, SIZE, heightOf } from "./depth";
import { depth as DEPTH_TOKENS } from "../design/tokens";
import { threeColor } from "../design/three";

// 浅い→深いの順（色は src/design/tokens.ts）。16進から作ったColorは、Three.jsが色空間を自動で直す（sRGB→リニア）
const STOPS = DEPTH_TOKENS.ramp.map((h) => threeColor(h));
// 陸は岸壁のコンクリートの色。明るすぎると、暗い画面で地図より陸が目立ってしまう
const LAND = threeColor(DEPTH_TOKENS.land);

/** 水深を色にする。値を0〜1に直し、隣り合う2色の間を補間する */
export function depthColor(d: number, target = new THREE.Color()): THREE.Color {
  if (Number.isNaN(d)) return target.copy(LAND);
  const t = Math.min(1, Math.max(0, d / MAX_DEPTH)) * (STOPS.length - 1);
  const k = Math.min(STOPS.length - 2, Math.floor(t));
  return target.copy(STOPS[k]).lerp(STOPS[k + 1], t - k);
}

/** 凡例に使う、浅い→深いの色（CSS用のsRGB文字列） */
export const LEGEND = STOPS.map((c) => `#${c.getHexString()}`);

/**
 * 格子の水深から地形の形を作る。
 * - 頂点：格子の点ごとに（x, 高さ, z）
 * - 面：格子の四角1つを三角形2つに分ける。並べる順（巻き方向）で表と裏が決まる
 * - 法線：computeVertexNormals()で、周りの面の向きから求める。光の当たり方はこれで決まる
 */
/** 頂点の色を決める関数。nx・nzは格子の割合（0〜1）。省略すると水深の色 */
export type ColorFn = (d: number, nx: number, nz: number, target: THREE.Color) => THREE.Color;

export function buildTerrainGeometry(depth: Float32Array, n: number, exag: number, colorFn?: ColorFn): THREE.BufferGeometry {
  const pos = new Float32Array(n * n * 3);
  const col = new Float32Array(n * n * 3);
  const c = new THREE.Color();
  for (let iz = 0; iz < n; iz++) {
    for (let ix = 0; ix < n; ix++) {
      const i = iz * n + ix, d = depth[i];
      pos[i * 3] = (ix / (n - 1) - 0.5) * SIZE;
      pos[i * 3 + 1] = heightOf(d, exag);
      pos[i * 3 + 2] = (iz / (n - 1) - 0.5) * SIZE;
      if (colorFn) colorFn(d, ix / (n - 1), iz / (n - 1), c);
      else depthColor(d, c);
      col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    }
  }
  // 頂点数が65535を超えると16bitの番号に収まらないので、32bitの配列にする
  const IndexArray = n * n > 65535 ? Uint32Array : Uint16Array;
  const index = new IndexArray((n - 1) * (n - 1) * 6);
  let k = 0;
  for (let iz = 0; iz < n - 1; iz++) {
    for (let ix = 0; ix < n - 1; ix++) {
      const a = iz * n + ix;
      index[k++] = a; index[k++] = a + n; index[k++] = a + 1;
      index[k++] = a + 1; index[k++] = a + n; index[k++] = a + n + 1;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  geo.setIndex(new THREE.BufferAttribute(index, 1));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}
