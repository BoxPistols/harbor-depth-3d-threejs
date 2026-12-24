// 魚の種類ごとの形と色。体は、頭から尾へ向かう断面を並べた、左右に薄い形。ひれは厚みの無い面にする。
// 大きさは全長を1とし、頭の先をx=0.5、尾びれの先をx=-0.5に置く
import * as THREE from "three";
import { mix } from "./noise";

/** 折れ線：[頭からの割合（0〜1）, 高さ]。体の長さは全長の0.8 */
type Line = readonly (readonly [number, number])[];

export interface Species {
  /** 全長（m） */
  length: number;
  /** 背と腹の輪郭 */
  back: Line;
  belly: Line;
  /** 体の幅の、高さに対する割合 */
  width: number;
  /** 尾びれ：上下の端の高さと、真ん中の切れ込み（0〜1） */
  tail: { high: number; fork: number };
  /** 背びれ・尻びれの外側の輪郭 */
  dorsal: Line;
  anal: Line;
  /** 目の位置（頭からの割合と高さ）と、大きさ */
  eye: readonly [number, number, number];
  /** 銀色のうろこのように、まわりの明るさを映す強さ */
  shine: number;
  /** 色。pは体の中の位置（x：頭が0.5・尾が-0.5、y：上が正）、finはひれなら1 */
  paint: string;
}

const BODY = 0.8;
/** 折れ線を、点を通るなめらかな曲線にして、割合tでの高さを読む（エルミート補間） */
function at(line: Line, t: number): number {
  let i = 1;
  while (i < line.length - 1 && line[i][0] < t) i++;
  const [x0, y0] = line[i - 1], [x1, y1] = line[i], w = x1 - x0, k = Math.min(1, Math.max(0, (t - x0) / w));
  const slope = (n: number) => { const [a, b] = [line[Math.max(0, n - 1)], line[Math.min(line.length - 1, n + 1)]]; return ((b[1] - a[1]) / (b[0] - a[0])) * w; };
  const k2 = k * k, k3 = k2 * k;
  return (2 * k3 - 3 * k2 + 1) * y0 + (k3 - 2 * k2 + k) * slope(i - 1) + (3 * k2 - 2 * k3) * y1 + (k3 - k2) * slope(i);
}

export function fishGeometry(s: Species, low: boolean): THREE.BufferGeometry {
  const rings = low ? 9 : 18, around = low ? 8 : 14, pos: number[] = [], fin: number[] = [], index: number[] = [];
  const add = (x: number, y: number, z: number, f: number) => { pos.push(x, y, z); fin.push(f); return fin.length - 1; };
  for (let r = 0; r <= rings; r++) {
    // 頭と尾の近くを細かく分ける
    const t = (1 - Math.cos((r / rings) * Math.PI)) / 2, up = at(s.back, t), down = at(s.belly, t);
    const middle = (up + down) / 2, half = (up - down) / 2;
    for (let k = 0; k < around; k++) {
      const a = (k / around) * Math.PI * 2;
      add(0.5 - t * BODY, middle + Math.sin(a) * half, Math.cos(a) * half * s.width * (1 - 0.35 * t), 0);
    }
  }
  for (let r = 0; r < rings; r++) for (let k = 0; k < around; k++) {
    const a = r * around + k, b = r * around + ((k + 1) % around);
    index.push(a, b, a + around, b, b + around, a + around);
  }
  // ひれは、付け根と外側の輪郭の間を帯でつなぐ
  const strip = (inner: number[][], outer: number[][]) => {
    const rows = inner.map((p, i) => [add(p[0], p[1], 0, 0.6), add(outer[i][0], outer[i][1], 0, 1)]);
    for (let i = 0; i < rows.length - 1; i++) index.push(rows[i][0], rows[i][1], rows[i + 1][0], rows[i + 1][0], rows[i][1], rows[i + 1][1]);
  };
  for (const [line, edge] of [[s.dorsal, s.back], [s.anal, s.belly]] as const) {
    const [from, to] = [line[0][0], line[line.length - 1][0]], ts = Array.from({ length: low ? 6 : 13 }, (_, i, n = low ? 5 : 12) => mix(from, to, i / n));
    strip(ts.map((t) => [0.5 - t * BODY, at(edge, t) * 0.9]), ts.map((t) => [0.5 - (t + 0.05) * BODY, at(edge, t) + at(line, t)]));
  }
  // 胸びれ：体の横に寝かせる
  for (const side of [1, -1]) {
    const t = 0.3, y = mix(at(s.back, t), at(s.belly, t), 0.6), z = ((at(s.back, t) - at(s.belly, t)) / 2) * s.width * side;
    const [a, b, c] = [add(0.5 - t * BODY, y + 0.015, z * 0.9, 0.6), add(0.5 - (t + 0.18) * BODY, y - 0.005, z * 1.15 + 0.05 * side, 1), add(0.5 - (t + 0.12) * BODY, y - 0.06, z * 1.05 + 0.035 * side, 1)];
    index.push(a, b, c);
  }
  const root = at(s.back, 1), { high, fork } = s.tail, steps = low ? 5 : 9;
  strip(
    Array.from({ length: steps }, () => [0.5 - BODY * 0.985, 0]).map((p, i) => [p[0], mix(-root, root, i / (steps - 1))]),
    Array.from({ length: steps }, (_, i) => { const k = (i / (steps - 1)) * 2 - 1; return [-0.5 + (1 - Math.abs(k) ** 1.2) * 0.17 * fork, k * high * (1 - 0.06 * k * k)]; }),
  );
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("aFin", new THREE.Float32BufferAttribute(fin, 1));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** 回遊魚（福田漁港）：背は暗い青緑、腹は銀白。上から見ると暗い海に、下から見ると明るい海面に溶け込む */
export const RUNNER: Species = {
  length: 0.22, width: 0.52, shine: 0.75, eye: [0.09, 0.02, 0.014],
  back: [[0, 0.012], [0.05, 0.045], [0.2, 0.09], [0.38, 0.105], [0.6, 0.085], [0.85, 0.035], [1, 0.018]],
  belly: [[0, -0.01], [0.05, -0.036], [0.2, -0.08], [0.38, -0.1], [0.6, -0.08], [0.85, -0.032], [1, -0.018]],
  tail: { high: 0.14, fork: 0.9 },
  dorsal: [[0.34, 0], [0.42, 0.05], [0.6, 0.02], [0.8, 0]], anal: [[0.5, 0], [0.56, -0.04], [0.7, -0.012], [0.82, 0]],
  paint: `return mix(vec3(0.75, 0.8, 0.8), vec3(0.05, 0.13, 0.17), smoothstep(-0.02, 0.05, p.y));`,
};

/** 洞窟の暗がりに群れる小さな魚（ハタンポの仲間のような形）：頭の近くが深く、尾へ細くなる。銅色 */
export const SWEEPER: Species = {
  length: 0.13, width: 0.34, shine: 0.55, eye: [0.11, 0.035, 0.036],
  back: [[0, 0.03], [0.05, 0.085], [0.25, 0.155], [0.45, 0.13], [0.7, 0.07], [1, 0.025]],
  belly: [[0, -0.025], [0.05, -0.06], [0.3, -0.21], [0.45, -0.17], [0.7, -0.06], [1, -0.025]],
  tail: { high: 0.13, fork: 0.45 },
  dorsal: [[0.3, 0], [0.36, 0.11], [0.5, 0.02], [0.55, 0]], anal: [[0.36, 0], [0.42, -0.07], [0.7, -0.04], [0.92, 0]],
  paint: `return mix(vec3(0.42, 0.22, 0.11), vec3(0.2, 0.09, 0.05), smoothstep(-0.1, 0.12, p.y)) * (1.0 - 0.5 * step(0.5, fin) * smoothstep(-0.36, -0.5, p.x));`,
};

/** 中層を列になって泳ぐ魚（タカサゴの仲間のような形）：青い体に、背から尾へ黄色 */
export const FUSILIER: Species = {
  length: 0.27, width: 0.5, shine: 0.45, eye: [0.08, 0.018, 0.017],
  back: [[0, 0.014], [0.05, 0.048], [0.25, 0.1], [0.45, 0.105], [0.7, 0.065], [0.9, 0.03], [1, 0.022]],
  belly: [[0, -0.012], [0.05, -0.042], [0.25, -0.1], [0.45, -0.105], [0.7, -0.065], [0.9, -0.03], [1, -0.022]],
  tail: { high: 0.17, fork: 1 },
  dorsal: [[0.26, 0], [0.32, 0.045], [0.7, 0.02], [0.84, 0]], anal: [[0.55, 0], [0.6, -0.04], [0.76, -0.015], [0.84, 0]],
  paint: `
  float gold = smoothstep(-0.02, 0.03, p.y - 0.045 + (0.12 - p.x) * 0.32);
  vec3 side = mix(vec3(0.7, 0.82, 0.92), vec3(0.03, 0.25, 0.72), smoothstep(-0.08, -0.01, p.y));
  return mix(side, vec3(0.95, 0.62, 0.02), max(gold, step(0.5, fin) * smoothstep(-0.27, -0.31, p.x)));`,
};

/** サンゴの上に群れる小さな橙色の魚（ハナダイの仲間のような形） */
export const ANTHIAS: Species = {
  length: 0.11, width: 0.42, shine: 0.12, eye: [0.1, 0.03, 0.024],
  back: [[0, 0.022], [0.06, 0.07], [0.28, 0.14], [0.5, 0.13], [0.8, 0.06], [1, 0.035]],
  belly: [[0, -0.02], [0.06, -0.05], [0.28, -0.12], [0.5, -0.115], [0.8, -0.055], [1, -0.035]],
  tail: { high: 0.2, fork: 1 },
  dorsal: [[0.2, 0], [0.26, 0.08], [0.6, 0.07], [0.85, 0.02]], anal: [[0.52, 0], [0.6, -0.08], [0.8, -0.03], [0.85, 0]],
  paint: `
  vec3 c = mix(vec3(1.0, 0.5, 0.22), vec3(0.98, 0.26, 0.05), smoothstep(-0.06, 0.08, p.y));
  return mix(c, vec3(0.75, 0.2, 0.55), 0.55 * smoothstep(0.02, 0.0, abs(p.y - 0.03 + (0.5 - p.x) * 0.12)) * step(0.3, p.x));`,
};

/** 枝のサンゴに群れる、淡い青緑の小魚（スズメダイの仲間のような形） */
export const CHROMIS: Species = {
  length: 0.095, width: 0.4, shine: 0.4, eye: [0.1, 0.025, 0.026],
  back: [[0, 0.022], [0.06, 0.075], [0.3, 0.17], [0.5, 0.16], [0.8, 0.065], [1, 0.04]],
  belly: [[0, -0.02], [0.06, -0.065], [0.3, -0.16], [0.5, -0.155], [0.8, -0.06], [1, -0.04]],
  tail: { high: 0.17, fork: 0.8 },
  dorsal: [[0.22, 0], [0.3, 0.06], [0.65, 0.07], [0.85, 0.01]], anal: [[0.5, 0], [0.62, -0.08], [0.78, -0.03], [0.85, 0]],
  paint: `return mix(vec3(0.62, 0.95, 0.88), vec3(0.18, 0.68, 0.78), smoothstep(-0.12, 0.12, p.y));`,
};

/** 円い体に黄と白、目を通る黒い帯（チョウチョウウオの仲間のような形） */
export const BUTTERFLY: Species = {
  length: 0.17, width: 0.2, shine: 0.1, eye: [0.13, 0.03, 0.02],
  back: [[0, 0.012], [0.06, 0.03], [0.14, 0.1], [0.3, 0.24], [0.52, 0.3], [0.78, 0.2], [0.93, 0.07], [1, 0.05]],
  belly: [[0, -0.012], [0.06, -0.022], [0.14, -0.08], [0.3, -0.21], [0.52, -0.27], [0.78, -0.18], [0.93, -0.065], [1, -0.05]],
  tail: { high: 0.12, fork: 0.1 },
  dorsal: [[0.3, 0], [0.4, 0.05], [0.7, 0.09], [0.95, 0.01]], anal: [[0.55, 0], [0.68, -0.06], [0.82, -0.07], [0.95, -0.01]],
  paint: `
  vec3 c = mix(vec3(0.97, 0.95, 0.88), vec3(1.0, 0.74, 0.04), smoothstep(0.12, -0.2, p.x + p.y * 0.5));
  // 体の横に、細い斜めの線
  c *= 1.0 - 0.45 * smoothstep(0.35, 0.1, abs(fract((p.x * 0.8 + p.y) * 17.0) - 0.5)) * smoothstep(0.28, 0.1, p.x) * smoothstep(-0.24, -0.1, p.x);
  c = mix(c, vec3(0.015), smoothstep(0.036, 0.026, abs(p.x - 0.385 + p.y * 0.12)) * step(-0.12, p.y));
  c = mix(c, vec3(0.02), smoothstep(0.03, 0.02, abs(p.x + 0.29)));
  return c;`,
};

/** 白・黒・黄の太い帯と、長く伸びた背びれ（ツノダシのような形） */
export const IDOL: Species = {
  length: 0.18, width: 0.18, shine: 0.1, eye: [0.17, 0.045, 0.02],
  back: [[0, 0.012], [0.1, 0.03], [0.17, 0.12], [0.32, 0.3], [0.5, 0.35], [0.8, 0.2], [0.94, 0.06], [1, 0.045]],
  belly: [[0, -0.012], [0.1, -0.03], [0.17, -0.09], [0.32, -0.24], [0.5, -0.32], [0.8, -0.2], [0.94, -0.06], [1, -0.045]],
  tail: { high: 0.13, fork: 0.25 },
  dorsal: [[0.3, 0.02], [0.4, 0.3], [0.52, 0.62], [0.58, 0.16], [0.8, 0.06], [0.95, 0]], anal: [[0.45, 0], [0.62, -0.18], [0.8, -0.07], [0.95, 0]],
  paint: `
  float x = p.x + p.y * 0.05;
  vec3 c = mix(vec3(0.97, 0.96, 0.9), vec3(1.0, 0.78, 0.12), smoothstep(0.1, -0.12, x));
  c = mix(c, vec3(0.012), smoothstep(0.075, 0.062, abs(x - 0.25)));
  c = mix(c, vec3(0.012), smoothstep(0.075, 0.062, abs(x + 0.16)));
  c = mix(c, vec3(0.012), step(0.5, fin) * smoothstep(-0.31, -0.33, p.x));
  return mix(c, vec3(0.95, 0.5, 0.05), smoothstep(0.03, 0.02, abs(p.x - 0.43)) * step(0.0, p.y));`,
};

/** 大きめの、青緑に桃色の混じる魚（ブダイの仲間のような形） */
export const PARROT: Species = {
  length: 0.42, width: 0.5, shine: 0.12, eye: [0.13, 0.035, 0.013],
  back: [[0, 0.02], [0.04, 0.055], [0.15, 0.1], [0.38, 0.135], [0.65, 0.11], [0.88, 0.055], [1, 0.05]],
  belly: [[0, -0.02], [0.04, -0.05], [0.15, -0.095], [0.38, -0.13], [0.65, -0.105], [0.88, -0.055], [1, -0.05]],
  tail: { high: 0.12, fork: 0.35 },
  dorsal: [[0.2, 0.01], [0.27, 0.05], [0.8, 0.05], [0.88, 0]], anal: [[0.55, 0], [0.62, -0.045], [0.82, -0.04], [0.88, 0]],
  paint: `
  // うろこの網目
  vec2 q = vec2(p.x * 34.0, p.y * 40.0);
  q.x += 0.5 * mod(floor(q.y), 2.0);
  float edge = smoothstep(0.32, 0.5, length(fract(q) - 0.5));
  vec3 c = mix(vec3(0.06, 0.55, 0.52), vec3(0.75, 0.32, 0.42), edge * (1.0 - fin) * smoothstep(0.36, 0.28, p.x));
  c = mix(c, vec3(0.1, 0.42, 0.68), fin);
  return mix(c, vec3(0.9, 0.55, 0.4), smoothstep(0.02, 0.008, abs(p.y - 0.01 - (p.x - 0.4) * 0.2)) * step(0.33, p.x));`,
};

/** 橙色に白い帯が3本（クマノミの仲間のような形） */
export const CLOWN: Species = {
  length: 0.1, width: 0.5, shine: 0.05, eye: [0.11, 0.03, 0.022],
  back: [[0, 0.03], [0.05, 0.085], [0.25, 0.155], [0.5, 0.15], [0.8, 0.09], [1, 0.06]],
  belly: [[0, -0.03], [0.05, -0.075], [0.25, -0.145], [0.5, -0.14], [0.8, -0.085], [1, -0.06]],
  tail: { high: 0.1, fork: -0.4 },
  dorsal: [[0.22, 0.01], [0.3, 0.06], [0.52, 0.03], [0.68, 0.075], [0.85, 0]], anal: [[0.55, 0], [0.65, -0.07], [0.82, -0.05], [0.88, 0]],
  paint: `
  float bulge = p.y * p.y * 1.4;
  float a = abs(p.x - 0.27 + bulge), b = abs(p.x - 0.04 - 0.03 * exp(-p.y * p.y * 90.0)), d = abs(p.x + 0.21);
  float white = max(max(smoothstep(0.036, 0.03, a), smoothstep(0.036, 0.03, b)), smoothstep(0.024, 0.018, d));
  float black = max(max(smoothstep(0.052, 0.045, a), smoothstep(0.052, 0.045, b)), smoothstep(0.038, 0.03, d));
  vec3 c = mix(vec3(1.0, 0.33, 0.02), vec3(0.015), black);
  c = mix(c, vec3(0.95), white);
  return mix(c, vec3(0.02), step(0.8, fin) * 0.8);`,
};
