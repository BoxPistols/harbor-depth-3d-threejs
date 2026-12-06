// 測深の範囲の外に続く海岸と沖（見た目だけ。判定には使わない）。
// 測深の範囲（1.2km四方）だけを描くと台に載せた模型のように見えるので、周りに湾の地形を足し、端は背景へ薄く消す。
// 水深の式は範囲の中と同じもの（depth.ts）を外まで使うので、海底は範囲の端でつながる
import * as THREE from "three";
import { SIZE, fbm, harborDepthAt, heightOf, ramp, shoreAt } from "./depth";
import { depthColor } from "./terrain";
import { depth as DEPTH_TOKENS, scene as SCENE } from "../design/tokens";
import { threeColor } from "../design/three";

/** 周りの地形を描く範囲（測深の範囲に対する割合。0〜1が測深の範囲） */
export const SURROUND = { x0: -1.7, x1: 2.7, z0: -1.5, z1: 2.0 };
/** 格子の間隔（割合）。0.025は30m。測深の範囲の端（0と1）が格子の線に乗る値にする */
const STEP = 0.025;
/** 端を背景へ消していく幅（割合） */
const FADE = 0.7;
/** 測深の範囲の中の陸の高さ（岸壁の上） */
const QUAY_Y = heightOf(NaN, 1);

const GRAY = threeColor(SCENE.unknown);
/** 必要水深との差の表示で、灰色を混ぜる割合。SeabedSceneのneedColorが区画の外に使う値と同じにする */
const NEED_MUTE = 0.6;
/** 水深の表示で、彩度を落とす割合 */
const DEPTH_MUTE = 0.55;
const QUAY = threeColor(DEPTH_TOKENS.land);
// 陸の色：低い（浜）→高い（岩）
const LAND_STOPS = SCENE.surroundLand.map((h) => threeColor(h));
const LAND_HEIGHTS = [0.05, 0.4, 1.2, 2.2];

/** 測深の範囲からの距離（割合）。範囲の中は0 */
const outside = (x: number, z: number) => Math.hypot(Math.max(0, -x, x - 1), Math.max(0, -z, z - 1));

/** 端へ向けて薄くする割合（1＝そのまま、0＝消える）。角を丸めた四角の外側へ、FADEの幅で消す */
export function edgeAlpha(x: number, z: number): number {
  const cx = (SURROUND.x0 + SURROUND.x1) / 2, cz = (SURROUND.z0 + SURROUND.z1) / 2;
  const hx = (SURROUND.x1 - SURROUND.x0) / 2 - FADE, hz = (SURROUND.z1 - SURROUND.z0) / 2 - FADE;
  return 1 - ramp(0, 1, Math.hypot(Math.max(0, Math.abs(x - cx) - hx), Math.max(0, Math.abs(z - cz) - hz)) / FADE);
}

/** 水面を同じ形で消すための値（3Dの単位）。中心、薄くならない範囲の半分の大きさ、消していく幅、全体の大きさ */
export function surroundBox() {
  const c = (a: number, b: number) => ((a + b) / 2 - 0.5) * SIZE;
  return {
    center: new THREE.Vector2(c(SURROUND.x0, SURROUND.x1), c(SURROUND.z0, SURROUND.z1)),
    half: new THREE.Vector2(((SURROUND.x1 - SURROUND.x0) / 2 - FADE) * SIZE, ((SURROUND.z1 - SURROUND.z0) / 2 - FADE) * SIZE),
    fade: FADE * SIZE,
    size: new THREE.Vector2((SURROUND.x1 - SURROUND.x0) * SIZE, (SURROUND.z1 - SURROUND.z0) * SIZE),
  };
}

/**
 * 陸の高さ（3Dの単位）。測深の範囲の縁では岸壁の高さにそろえ、離れるほど浜から丘へ上がる自然の地形にする。
 * 高さの強調（exag）は掛けない（範囲の中の陸も一定の高さで描いているため）
 */
export function landHeightAt(x: number, z: number): number {
  const away = ramp(0, 0.4, outside(x, z));
  const inland = z - shoreAt(x);
  const hill = ramp(0.08, 0.9, inland) * (0.25 + 1.1 * fbm(x * 2.2 + 3.1, z * 2.2 + 1.7));
  const natural = 0.05 + 0.3 * ramp(0, 0.1, inland) + 1.5 * hill;
  return QUAY_Y + (natural - QUAY_Y) * away;
}

/**
 * 周りの海の水深（m）。陸はNaN。測深の範囲から離れるほど、まわり9点の平均に寄せて細かい凹凸をならす
 * （粗い格子では細かい凹凸を拾いきれず、色がまだらになるため）
 */
function seaDepthAt(x: number, z: number): number {
  const d = harborDepthAt(x, z);
  const away = ramp(0, 0.1, outside(x, z));
  if (Number.isNaN(d) || away === 0) return d;
  let sum = 0, count = 0;
  for (let j = -1; j <= 1; j++) {
    for (let i = -1; i <= 1; i++) {
      const v = harborDepthAt(x + i * STEP * 0.5, z + j * STEP * 0.5);
      if (!Number.isNaN(v)) { sum += v; count++; }
    }
  }
  return d + (sum / count - d) * away;
}

function landColor(x: number, z: number, y: number, target: THREE.Color): THREE.Color {
  let k = 0;
  while (k < LAND_HEIGHTS.length - 2 && y > LAND_HEIGHTS[k + 1]) k++;
  const t = Math.min(1, Math.max(0, (y - LAND_HEIGHTS[k]) / (LAND_HEIGHTS[k + 1] - LAND_HEIGHTS[k])));
  target.copy(LAND_STOPS[k]).lerp(LAND_STOPS[k + 1], t);
  // 測深の範囲のすぐ近くは岸壁の色にして、中の陸とつなげる
  return target.lerp(QUAY, 1 - ramp(0, 0.12, outside(x, z)));
}

/**
 * 周りの地形の形を作る。terrainは測深の範囲の地形（buildTerrainGeometryで作ったn×nの格子）。
 * - 海は水深の色を薄める。測っていない所なので、測深の範囲の中より目立たせない。
 *   水深の表示（depth）では、明るさを変えずに彩度だけ落とす。必要水深との差の表示（need）では、範囲の中の区画の外と同じ薄め方にして、縁で色が変わらないようにする
 * - 測深の範囲の中は描かない。範囲の縁は、地形の縁の頂点をそのまま写して1マス外の格子とつなぐので、
 *   格子の細かさが違っても隙間や段差ができない
 * - 頂点の色の4つ目（不透明度）で、端を背景へ消す
 */
export function buildSurroundGeometry(exag: number, mode: "depth" | "need", terrain: THREE.BufferGeometry, n: number): THREE.BufferGeometry {
  const nx = Math.round((SURROUND.x1 - SURROUND.x0) / STEP) + 1, nz = Math.round((SURROUND.z1 - SURROUND.z0) / STEP) + 1;
  // 測深の範囲の端（0と1）に当たる、格子の番号
  const gx0 = Math.round(-SURROUND.x0 / STEP), gx1 = gx0 + Math.round(1 / STEP);
  const gz0 = Math.round(-SURROUND.z0 / STEP), gz1 = gz0 + Math.round(1 / STEP);
  const edge = 4 * (n - 1);
  const total = nx * nz + edge;
  const pos = new Float32Array(total * 3), col = new Float32Array(total * 4);
  const c = new THREE.Color(), gray = new THREE.Color();

  for (let iz = 0; iz < nz; iz++) {
    for (let ix = 0; ix < nx; ix++) {
      const i = iz * nx + ix;
      // 計算の誤差で縁の点がずれないよう、割合は格子の番号から求める
      const x = (ix - gx0) * STEP, z = (iz - gz0) * STEP;
      const d = seaDepthAt(x, z), land = Number.isNaN(d);
      const y = land ? landHeightAt(x, z) : heightOf(d, exag);
      pos[i * 3] = (x - 0.5) * SIZE;
      pos[i * 3 + 1] = y;
      pos[i * 3 + 2] = (z - 0.5) * SIZE;
      if (land) landColor(x, z, y, c);
      else if (mode === "need") depthColor(d, c).lerp(GRAY, NEED_MUTE);
      else {
        depthColor(d, c);
        const l = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
        c.lerp(gray.setRGB(l, l, l), DEPTH_MUTE);
      }
      col[i * 4] = c.r; col[i * 4 + 1] = c.g; col[i * 4 + 2] = c.b;
      col[i * 4 + 3] = edgeAlpha(x, z);
    }
  }

  const index: number[] = [];
  // 上を向く順に三角形を足す（並べる順で表と裏が決まる）
  const tri = (a: number, b: number, d: number) => {
    const up = (pos[b * 3 + 2] - pos[a * 3 + 2]) * (pos[d * 3] - pos[a * 3]) - (pos[b * 3] - pos[a * 3]) * (pos[d * 3 + 2] - pos[a * 3 + 2]);
    if (up >= 0) index.push(a, b, d);
    else index.push(a, d, b);
  };
  // 格子のマス。測深の範囲と、その縁に触れるマスは除く（縁は下でつなぐ）
  const inSurvey = (ix: number, iz: number) => ix >= gx0 && ix <= gx1 && iz >= gz0 && iz <= gz1;
  for (let iz = 0; iz < nz - 1; iz++) {
    for (let ix = 0; ix < nx - 1; ix++) {
      if (inSurvey(ix, iz) || inSurvey(ix + 1, iz) || inSurvey(ix, iz + 1) || inSurvey(ix + 1, iz + 1)) continue;
      const a = iz * nx + ix;
      index.push(a, a + nx, a + 1, a + 1, a + nx, a + nx + 1);
    }
  }

  // 地形の縁の頂点を写す。位置・色・（あとで）法線を地形と同じにして、縁で見え方が変わらないようにする
  const tp = terrain.getAttribute("position"), tc = terrain.getAttribute("color"), tn = terrain.getAttribute("normal");
  const copied = new Map<number, number>();
  const copy = (v: number) => {
    let k = copied.get(v);
    if (k === undefined) {
      k = nx * nz + copied.size;
      copied.set(v, k);
      pos[k * 3] = tp.getX(v); pos[k * 3 + 1] = tp.getY(v); pos[k * 3 + 2] = tp.getZ(v);
      col[k * 4] = tc.getX(v); col[k * 4 + 1] = tc.getY(v); col[k * 4 + 2] = tc.getZ(v); col[k * 4 + 3] = 1;
    }
    return k;
  };
  // 縁の1辺を、1マス外の格子の列とつなぐ。innerは細かい縁の頂点、outerは粗い格子の頂点で、どちらも辺に沿った位置（0〜1）を持つ
  type P = { v: number; t: number };
  const stitch = (inner: P[], outer: P[]) => {
    let i = 0, o = 0;
    while (i < inner.length - 1 || o < outer.length - 1) {
      // 粗い側の次の点までの中間を過ぎたら、粗い側を進める
      const stepOuter = o < outer.length - 1 && (i >= inner.length - 1 || (outer[o].t + outer[o + 1].t) / 2 <= inner[i + 1].t);
      if (stepOuter) { tri(outer[o].v, outer[o + 1].v, inner[i].v); o++; }
      else { tri(inner[i].v, inner[i + 1].v, outer[o].v); i++; }
    }
  };
  const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
  const along = Array.from({ length: n }, (_, k) => k / (n - 1));
  const cols = Array.from({ length: gx1 - gx0 + 3 }, (_, k) => gx0 - 1 + k), rows = Array.from({ length: gz1 - gz0 + 3 }, (_, k) => gz0 - 1 + k);
  // 沖の側（z=0）と陸の側（z=1）
  stitch(along.map((t, k) => ({ v: copy(k), t })), cols.map((ix) => ({ v: (gz0 - 1) * nx + ix, t: clamp01((ix - gx0) * STEP) })));
  stitch(along.map((t, k) => ({ v: copy((n - 1) * n + k), t })), cols.map((ix) => ({ v: (gz1 + 1) * nx + ix, t: clamp01((ix - gx0) * STEP) })));
  // 西（x=0）と東（x=1）
  stitch(along.map((t, k) => ({ v: copy(k * n), t })), rows.map((iz) => ({ v: iz * nx + gx0 - 1, t: clamp01((iz - gz0) * STEP) })));
  stitch(along.map((t, k) => ({ v: copy(k * n + n - 1), t })), rows.map((iz) => ({ v: iz * nx + gx1 + 1, t: clamp01((iz - gz0) * STEP) })));

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(col, 4));
  geo.setIndex(index);
  geo.computeVertexNormals();
  // 写した縁の頂点は、地形の法線に合わせる（光の当たり方を縁でそろえる）
  const normal = geo.getAttribute("normal");
  copied.forEach((k, v) => normal.setXYZ(k, tn.getX(v), tn.getY(v), tn.getZ(v)));
  geo.computeBoundingSphere();
  return geo;
}

/** 測深の範囲を示す四角い線（水面の少し上） */
export function buildSurveyBound(): THREE.BufferGeometry {
  const h = SIZE / 2, y = 0.03;
  return new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(-h, y, -h), new THREE.Vector3(h, y, -h), new THREE.Vector3(h, y, h), new THREE.Vector3(-h, y, h),
  ]);
}
