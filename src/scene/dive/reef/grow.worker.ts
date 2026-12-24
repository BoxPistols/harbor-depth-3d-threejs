// 南国の海の形とサンゴの植え付けを計算する働き手。画面を描く流れとは別の所で動かす
import type { WorkReply } from "../work";
import { plantReef, withCanopy, type Colony } from "./plant";
import { SPAN, sampleBed, type HeightGrid } from "./shape";

export interface GrowAsk {
  /** 格子の間隔（m） */
  step: number;
  /** すき間を埋める小さいサンゴの割合（0〜1） */
  density: number;
}
export interface Grown {
  position: Float32Array; normal: Float32Array; index: Uint32Array;
  /** 頂点ごとに、まわりに隠れていない割合と、砂の割合 */
  surface: Float32Array;
  colonies: Colony[];
  /** サンゴの頂も含めた高さ */
  canopy: HeightGrid;
}

const post = (message: WorkReply<Grown>, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(message, transfer);

/** まわりk点の平均。横と縦に分けて足す */
function blurred(v: Float32Array, n: number, k: number): Float32Array {
  const pass = (from: Float32Array, stride: number, across: number) => {
    const out = new Float32Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      let sum = 0;
      for (let d = -k; d <= k; d++) sum += from[j * across + Math.min(n - 1, Math.max(0, i + d)) * stride];
      out[j * across + i * stride] = sum / (2 * k + 1);
    }
    return out;
  };
  return pass(pass(v, 1, n), n, 1);
}

self.onmessage = ({ data: { step, density } }: MessageEvent<GrowAsk>) => {
  const bed = sampleBed(step), { n, y, sand } = bed;
  post({ progress: 0.35 });
  const colonies = plantReef(bed, density), canopy = withCanopy(bed, colonies);
  post({ progress: 0.85 });
  const position = new Float32Array(n * n * 3), normal = new Float32Array(n * n * 3), surface = new Float32Array(n * n * 2), index = new Uint32Array((n - 1) * (n - 1) * 6);
  // まわりより低い所と、サンゴのすぐそばは、光が届きにくい
  const wide = blurred(canopy.y, n, Math.max(1, Math.round(2 / step))), close = blurred(canopy.y, n, 1), at = (i: number, j: number) => y[Math.min(n - 1, Math.max(0, j)) * n + Math.min(n - 1, Math.max(0, i))];
  for (let j = 0, k = 0; j < n; j++) for (let i = 0; i < n; i++, k++) {
    position.set([i * step - SPAN, y[k], j * step - SPAN], k * 3);
    const dx = (at(i + 1, j) - at(i - 1, j)) / (2 * step), dz = (at(i, j + 1) - at(i, j - 1)) / (2 * step), len = Math.hypot(dx, 1, dz);
    normal.set([-dx / len, 1 / len, -dz / len], k * 3);
    surface[k * 2] = Math.max(0.2, 1 - 0.32 * Math.max(0, wide[k] - y[k]) - 0.7 * Math.max(0, close[k] - y[k] - 0.05));
    surface[k * 2 + 1] = sand[k];
    if (i < n - 1 && j < n - 1) index.set([k, k + n, k + 1, k + 1, k + n, k + n + 1], (j * (n - 1) + i) * 6);
  }
  post({ done: { position, normal, index, surface, colonies, canopy } }, [position.buffer, normal.buffer, index.buffer, surface.buffer]);
};
