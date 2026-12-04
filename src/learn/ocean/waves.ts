// 波の式を TypeScript でも書いたもの。GLSL（glsl/waves.glsl）と同じ式で、
// 法線の計算が正しいことを Vitest で数値として確かめるために使う
export type Wave = { dir: [number, number]; wavelength: number; amp: number };

/** 段階4〜7で使う4本の波。向き・波長・振幅を少しずつずらすと、繰り返しが目立たない */
export const WAVES: Wave[] = [
  { dir: [1, 0.2], wavelength: 6.0, amp: 0.16 },
  { dir: [0.7, 0.9], wavelength: 3.1, amp: 0.09 },
  { dir: [-0.4, 1], wavelength: 1.9, amp: 0.05 },
  { dir: [0.9, -0.6], wavelength: 1.2, amp: 0.03 },
];

const TAU = Math.PI * 2;
const GRAVITY = 9.8;
const omega = (k: number) => Math.sqrt(GRAVITY * k);
const unit = ([x, z]: [number, number]): [number, number] => {
  const l = Math.hypot(x, z);
  // 向きが (0, 0) だと NaN が広がって何も描けなくなるので、ここで止める
  if (l === 0) throw new Error("波の向き dir に (0, 0) は使えません");
  return [x / l, z / l];
};

export function sineHeight(waves: Wave[], x: number, z: number, t: number) {
  let h = 0;
  for (const w of waves) {
    const [dx, dz] = unit(w.dir);
    const k = TAU / w.wavelength;
    h += w.amp * Math.sin(k * (dx * x + dz * z) - omega(k) * t);
  }
  return h;
}

/** 解析的微分で出した傾き (∂h/∂x, ∂h/∂z) */
export function sineSlope(waves: Wave[], x: number, z: number, t: number): [number, number] {
  let sx = 0, sz = 0;
  for (const w of waves) {
    const [dx, dz] = unit(w.dir);
    const k = TAU / w.wavelength;
    const c = w.amp * k * Math.cos(k * (dx * x + dz * z) - omega(k) * t);
    sx += c * dx; sz += c * dz;
  }
  return [sx, sz];
}

/** 差分法で出した傾き。e を大きくすると、細かい波の傾きを取りこぼす */
export function finiteSlope(h: (x: number, z: number) => number, x: number, z: number, e: number): [number, number] {
  return [(h(x + e, z) - h(x - e, z)) / (2 * e), (h(x, z + e) - h(x, z - e)) / (2 * e)];
}

export type Vec3 = [number, number, number];
export const normalize = ([x, y, z]: Vec3): Vec3 => { const l = Math.hypot(x, y, z); return [x / l, y / l, z / l]; };
/** 傾きから法線を作る：n = normalize(-∂h/∂x, 1, -∂h/∂z) */
export const normalFromSlope = ([sx, sz]: [number, number]): Vec3 => normalize([-sx, 1, -sz]);

/** Gerstner波で動かした位置と、式から出した法線（GLSL の gerstnerWaves と同じ） */
export function gerstner(waves: Wave[], x: number, z: number, t: number, steep: number): { pos: Vec3; normal: Vec3 } {
  const pos: Vec3 = [x, 0, z];
  const n: Vec3 = [0, 1, 0];
  for (const w of waves) {
    const [dx, dz] = unit(w.dir);
    const k = TAU / w.wavelength;
    const q = steep / (k * w.amp * waves.length);
    const f = k * (dx * x + dz * z) - omega(k) * t;
    const c = Math.cos(f), s = Math.sin(f);
    pos[0] += q * w.amp * dx * c;
    pos[1] += w.amp * s;
    pos[2] += q * w.amp * dz * c;
    n[0] -= dx * k * w.amp * c;
    n[1] -= q * k * w.amp * s;
    n[2] -= dz * k * w.amp * c;
  }
  return { pos, normal: normalize(n) };
}

/** 位置の偏微分の外積で出した法線（正解として使う）。n = ∂P/∂z × ∂P/∂x */
export function gerstnerNormalByCross(waves: Wave[], x: number, z: number, t: number, steep: number, e = 1e-4): Vec3 {
  const p = (a: number, b: number) => gerstner(waves, a, b, t, steep).pos;
  const px0 = p(x - e, z), px1 = p(x + e, z), pz0 = p(x, z - e), pz1 = p(x, z + e);
  const dx: Vec3 = [px1[0] - px0[0], px1[1] - px0[1], px1[2] - px0[2]];
  const dz: Vec3 = [pz1[0] - pz0[0], pz1[1] - pz0[1], pz1[2] - pz0[2]];
  return normalize([dz[1] * dx[2] - dz[2] * dx[1], dz[2] * dx[0] - dz[0] * dx[2], dz[0] * dx[1] - dz[1] * dx[0]]);
}

/** GLSL の uniform vec4 uWaves[4] に渡す形 (向きx, 向きz, 波長, 振幅) */
export const wavesUniform = (waves: Wave[] = WAVES) => waves.map((w) => [w.dir[0], w.dir[1], w.wavelength, w.amp] as const);
