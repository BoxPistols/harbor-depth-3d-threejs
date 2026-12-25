// 洞窟の中の光。格子の各点で、まわりのあらゆる向きへ光線を伸ばし、どの向きからどれだけ明るい光が来るかを集める。
// 外の明るい水が見える向き、日の当たった砂、岩での照り返しを数えるので、口から奥へ向かって暗くなり、岩の裏は影になる。
// 値は「開けた浅い海での明るさ」を1とする。水で減る分（色の変化）は、描くときに光の来た道の長さから掛ける
import type { Vec3 } from "../terrain";
import { lookup, type DistanceGrid } from "./grid";
import { CRACK, CRACK_MAP, PORTALS, inCave, openSky } from "./shape";

interface LightField {
  nx: number; ny: number; nz: number;
  x0: number; y0: number; z0: number;
  step: number;
  /** 1点に4つ：光の来る向き（x・y・z、明るさの重みつき）と、全方向の平均の明るさ */
  values: Float32Array;
}

/** 水の中から見た、開けた海の明るさ：海面の丸い窓（真上から約48度）、水平に近い水、下の深い水 */
const SKY = 3.6, SIDE = 0.55, DEEP = 0.16;
/** 日差しの強さと、砂・岩が光を返す割合 */
const SUN = 7, SAND = 0.5, ROCK = 0.12;
/** 水から出られる向き（上向きの成分）。これより寝た光は、海面で全部が下へ返る */
const WINDOW_Y = 0.66;

const openWater = (dy: number) => (dy > 0 ? SIDE * (1 + 0.5 * dy) : SIDE + (DEEP - SIDE) * Math.min(1, -dy * 1.4));

/** 岩に当たるか、範囲を出るまで進む。進んだ距離（当たらなければ-1）を返す */
function march(g: DistanceGrid, x: number, y: number, z: number, dx: number, dy: number, dz: number, far: number): number {
  let t = 0.12;
  while (t < far) {
    const d = lookup(g, x + dx * t, y + dy * t, z + dz * t);
    if (d < 0.05) return t;
    t += Math.max(0.12, d * 0.85);
  }
  return -1;
}

/** 球の上にほぼ均等に散らした向き */
function directions(n: number): Vec3[] {
  return Array.from({ length: n }, (_, i) => {
    const y = 1 - ((i + 0.5) * 2) / n, r = Math.sqrt(1 - y * y), a = i * 2.399963;
    return { x: Math.cos(a) * r, y, z: Math.sin(a) * r };
  });
}

/** 光の入る口を、外へ向かう光線の通り道として分けた点。areaは1点が受け持つ広さ（m²） */
const portalPoints = PORTALS.flatMap(({ x, y, z, rx, ry }) => {
  const n = Math.max(6, Math.round((rx * ry) / 1.5)), area = (Math.PI * rx * ry) / n;
  return Array.from({ length: n }, (_, i) => {
    const r = Math.sqrt((i + 0.5) / n), a = i * 2.399963;
    return { x: x + Math.cos(a) * r * rx, y: y + Math.sin(a) * r * ry, z, area };
  });
});
/** 天井の割れ目から光が入る、海面の上の点。割れ目の岩の厚みで隠れる分は、明るさを下げて見込む */
const CRACK_LIGHT = 0.8;
const crackPoints = Array.from({ length: 10 }, (_, i) => {
  const r = Math.sqrt((i + 0.5) / 10), a = i * 2.399963, z = Math.sin(a) * r * CRACK.rz;
  return { x: CRACK.x + Math.cos(a) * r * CRACK.rx + 0.5 * z, z: CRACK.z + z, area: (Math.PI * CRACK.rx * CRACK.rz) / 10 };
});
/** 口からこれだけ奥へ離れた点では、口の点へ向けて光線を伸ばす（m）。口が小さく見えて、均等な向きでは取りこぼすため */
const PORTAL_NEAR = 3;

/**
 * @param sunDown 水の中を日差しが進む向き
 * @param step 点の間隔（m）
 * @param onProgress 進み具合（0〜1）
 */
export function bakeLight(g: DistanceGrid, sunDown: Vec3, step: number, rays: number, onProgress: (v: number) => void): LightField {
  const nx = Math.floor(((g.nx - 1) * g.step) / step) + 1, nz = Math.floor(((g.nz - 1) * g.step) / step) + 1, ny = Math.floor((-g.y0 + 1) / step) + 1;
  const f: LightField = { nx, ny, nz, x0: g.x0, y0: g.y0, z0: g.z0, step, values: new Float32Array(nx * ny * nz * 4) };
  const water = new Uint8Array(nx * ny * nz);
  for (let k = 0, o = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++, o++) water[o] = lookup(g, f.x0 + i * step, f.y0 + j * step, f.z0 + k * step) > 0.1 ? 1 : 0;

  const PASSES = 2;
  for (let pass = 0; pass < PASSES; pass++) {
    const before = pass ? { ...f, values: f.values.slice() } : null, dirs = directions(rays);
    for (let k = 0, o = 0; k < nz; k++) {
      onProgress((pass + k / nz) / PASSES);
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++, o++) {
        if (!water[o]) continue;
        const px = f.x0 + i * step, py = Math.min(-0.05, f.y0 + j * step), pz = f.z0 + k * step;
        let bx = 0, by = 0, bz = 0, a = 0;
        const add = (L: number, dx: number, dy: number, dz: number) => { bx += L * dx; by += L * dy; bz += L * dz; a += L; };
        const deep = pz < PORTALS[0].z - PORTAL_NEAR;
        for (const d of dirs) {
          // 奥の点では、口を通り抜ける光線は下で数えるので、ここでは除く
          const through = deep && d.z > 0 ? (PORTALS[0].z - pz) / d.z : Infinity;
          if (through < 60 && march(g, px, py, pz, d.x, d.y, d.z, Math.min(through, d.y > 0 ? -py / d.y : Infinity)) < 0 && py + d.y * through < 0) continue;
          add(radiance(g, before, sunDown, px, py, pz, d.x, d.y, d.z) / rays, d.x, d.y, d.z);
        }
        if (deep) for (const q of portalPoints) {
          const dx = q.x - px, dy = q.y - py, dz = q.z - pz, r = Math.hypot(dx, dy, dz);
          if (march(g, px, py, pz, dx / r, dy / r, dz / r, r) >= 0) continue;
          const L = radiance(g, before, sunDown, q.x, q.y, q.z, dx / r, dy / r, dz / r);
          add((L * q.area * dz) / r / (4 * Math.PI * r * r), dx / r, dy / r, dz / r);
        }
        for (const q of crackPoints) {
          const dx = q.x - px, dy = -0.05 - py, dz = q.z - pz, r = Math.max(1, Math.hypot(dx, dy, dz));
          if (dy / r < WINDOW_Y || march(g, px, py, pz, dx / r, dy / r, dz / r, r) >= 0) continue;
          add((SKY * CRACK_LIGHT * q.area * dy) / r / (4 * Math.PI * r * r), dx / r, dy / r, dz / r);
        }
        f.values[o * 4] = bx; f.values[o * 4 + 1] = by; f.values[o * 4 + 2] = bz; f.values[o * 4 + 3] = a;
      }
    }
    spread(f, water);
  }
  return f;
}

/** 天井の割れ目を抜けた日が、海面のどこに届くか */
export interface CrackLight {
  /** 割れ目の中心のまわりの正方形を上から見た絵（0〜255） */
  map: Uint8Array;
  /** 日の届く所を囲む円の、中心と半径（m） */
  x: number; z: number; r: number;
}

/**
 * 割れ目を抜けた日が、海面のどこに届くかを調べる。
 * 日の柱の中の点は、日差しをさかのぼって海面へ写せばこの絵で調べられるので、柱の明るさを、少ない点でもなめらかに足し合わせられる
 */
export function crackMap(g: DistanceGrid, sunDown: Vec3): CrackLight {
  const { half, size } = CRACK_MAP, px = (half * 2) / size, FINE = 3, map = new Uint8Array(size * size), at = (i: number) => (i + 0.5) * px - half;
  for (let k = 0; k < size; k++) for (let i = 0; i < size; i++) {
    let lit = 0;
    for (let n = 0; n < FINE * FINE; n++) {
      const x = CRACK.x + at(i - 0.5 + ((n % FINE) + 0.5) / FINE), z = CRACK.z + at(k - 0.5 + (Math.floor(n / FINE) + 0.5) / FINE);
      if (march(g, x, 0, z, -sunDown.x, -sunDown.y, -sunDown.z, 6 / -sunDown.y) < 0) lit++;
    }
    map[k * size + i] = Math.round((lit / (FINE * FINE)) * 255);
  }
  let sum = 0, x = 0, z = 0, r = 0;
  map.forEach((v, o) => { sum += v; x += v * at(o % size); z += v * at(Math.floor(o / size)); });
  if (sum) { x /= sum; z /= sum; }
  // ぼかして引いても縁が切れないよう、少し広げる
  map.forEach((v, o) => { if (v) r = Math.max(r, Math.hypot(at(o % size) - x, at(Math.floor(o / size)) - z) + 0.5); });
  return { map, x: CRACK.x + x, z: CRACK.z + z, r };
}

/** 点pから向きdを見たときの明るさ */
function radiance(g: DistanceGrid, field: LightField | null, sun: Vec3, x: number, y: number, z: number, dx: number, dy: number, dz: number): number {
  let gain = 1;
  for (let bounce = 0; bounce < 2; bounce++) {
    const toSurface = dy > 1e-3 ? -y / dy : Infinity, t = march(g, x, y, z, dx, dy, dz, Math.min(toSurface, 60));
    if (t >= 0) {
      const hx = x + dx * t, hy = y + dy * t, hz = z + dz * t;
      // 上を向いた面だけに、海面から届く日差しが当たる
      const e = 0.4, ny = lookup(g, hx, hy + e, hz) - lookup(g, hx, hy - e, hz) > e ? 1 : 0;
      const albedo = ny && hz > 0 ? SAND : ROCK, up = hy / sun.y;
      let light = field ? sampleField(field, hx - dx * 0.8, hy - dy * 0.8, hz - dz * 0.8) : 0;
      // 割れ目を抜けた日差しは、岩の厚みで一部がさえぎられる
      if (ny && openSky(hx - sun.x * up, hz - sun.z * up) && march(g, hx, hy + 0.3, hz, -sun.x, -sun.y, -sun.z, up) < 0) light += (SUN * -sun.y * (inCave(hx, hz) && hz < 0 ? CRACK_LIGHT : 1)) / Math.PI;
      return gain * albedo * light;
    }
    if (toSurface > 60) return gain * openWater(dy);
    // 海面に着いた。開けた海なら空が見える。洞窟の中と、寝た向きでは、鏡のように下へ返る
    x += dx * toSurface; z += dz * toSurface; y = -0.02;
    if (dy > WINDOW_Y) {
      if (!inCave(x, z)) return gain * SKY;
      gain *= 0.12;
    } else gain *= 0.95;
    dy = -dy;
  }
  return gain * openWater(dy);
}

/** 全方向の平均の明るさを、いちばん近い点から引く */
function sampleField(f: LightField, x: number, y: number, z: number): number {
  const i = Math.min(f.nx - 1, Math.max(0, Math.round((x - f.x0) / f.step))), j = Math.min(f.ny - 1, Math.max(0, Math.round((y - f.y0) / f.step))), k = Math.min(f.nz - 1, Math.max(0, Math.round((z - f.z0) / f.step)));
  return f.values[((k * f.ny + j) * f.nx + i) * 4 + 3];
}

/** 岩の中の点には、となりの水の点の値を写す。岩の表面で、補間した明るさが不自然に落ちないようにする */
function spread(f: LightField, water: Uint8Array) {
  const { nx, ny, nz, values } = f, known = water.slice(), shift = [1, -1, nx, -nx, nx * ny, -nx * ny];
  for (let round = 0; round < 2; round++) {
    const found: number[] = [];
    for (let k = 1; k < nz - 1; k++) for (let j = 0; j < ny; j++) for (let i = 1; i < nx - 1; i++) {
      const o = (k * ny + j) * nx + i;
      if (known[o]) continue;
      let n = 0;
      const sum = [0, 0, 0, 0];
      for (let s = 0; s < 6; s++) {
        if ((s === 2 && j === ny - 1) || (s === 3 && j === 0) || !known[o + shift[s]]) continue;
        for (let c = 0; c < 4; c++) sum[c] += values[(o + shift[s]) * 4 + c];
        n++;
      }
      if (!n) continue;
      for (let c = 0; c < 4; c++) values[o * 4 + c] = sum[c] / n;
      found.push(o);
    }
    for (const o of found) known[o] = 1;
  }
}
