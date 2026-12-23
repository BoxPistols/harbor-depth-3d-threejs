// 水深の数字：深浅図のように、海面に寝かせて並べる。数字の画像は1枚（atlas）、描画は1回（InstancedMesh）で済ませる。
// 大きさは画面の上でほぼ一定にし、数字どうしが重ならないよう、遠い所や引いた視点ほど格子を粗くして間引く
import * as THREE from "three";
import type { SceneRect } from "../../site/tiles";
import { patch } from "../engine/patch";
import { MAP_FONT } from "./basemap";
import type { ScenePart } from "./types";

/** 水深を測った点。STEPS[0]（20m）ごとの格子の点を渡す */
export interface Sounding {
  x: number;
  z: number;
  /** 水深（m）。海面より高い所は負 */
  depth: number;
  /** 目立つ色で描く（必要水深より浅い点など） */
  alert?: boolean;
}

/** 場面にそのまま塗る色。画面全体の明るさの変換が後にかかるときは、paintFor（engine/tone.ts）を通した色を渡す */
export interface SoundingColors { ink: THREE.Color; halo: THREE.Color; alert: THREE.Color }

export interface DepthNumbers extends ScenePart {
  object: THREE.Group;
  /** 画面の真ん中で見せている格子の間隔（m）。0 は、遠すぎて出していない。縮尺の説明などに使う */
  readonly step: number;
  set(points: readonly Sounding[]): void;
  setColors(colors: SoundingColors): void;
}

/** 間引く段：見せる格子の間隔（m）。細かい順で、粗い格子の点は細かい格子にも含まれる */
export const STEPS = [20, 40, 80, 160] as const;

/** 画面での字の大きさ（CSS の画素）。手前は少し大きく、奥は少し小さくして、遠近が分かるようにする */
const SIZE = { near: 14, base: 13, far: 10.5 };
/** 数字1つに空ける横幅（字の大きさに対する倍率） */
const ROOM = 3.3;
/** 斜めから見ても読めるよう、奥行きの向きに伸ばす上限。これより寝た角度では、寝かせた字らしく縮んで見える */
const STRETCH = 2;
/** 奥行きを手前へ寄せる量（m）。真上から見たとき、防波堤（高さ 3〜5m）の際の数字が半分だけ欠けるのを防ぐ */
const CLEAR = 4.5;
/** 波の高さ（m）の見込み。斜めから見ても、これより低い波には隠れない */
const WAVE = 1.2;

/** その点が、どの粗さの格子まで残るか（STEPS の番号） */
export function levelOf(x: number, z: number): number {
  const i = Math.round(x / STEPS[0]), j = Math.round(z / STEPS[0]);
  let level = STEPS.length - 1;
  while (level > 0 && (i % (STEPS[level] / STEPS[0]) !== 0 || j % (STEPS[level] / STEPS[0]) !== 0)) level--;
  return level;
}

/** 数字どうしが重ならない間隔（m）。perPixel は画面の1画素が何 m か、sine は見下ろす角度の正弦（真上が 1）。シェーダの roomFor と同じ式 */
export function roomFor(perPixel: number, sine: number, size = SIZE.base): number {
  return perPixel * Math.max(size * ROOM, (size * Math.min(1, STRETCH * sine) * 1.5 + 5) / Math.max(sine, 0.02));
}

/** 見せる格子の間隔（m）。いちばん粗い格子でも重なるほど遠いときは 0 */
export const stepFor = (perPixel: number, sine: number) => STEPS.find((s) => s >= roomFor(perPixel, sine)) ?? 0;

/** 範囲の中の格子の点を集める。depthAt は、陸と測っていない所で null を返す */
export function soundingsIn(rect: SceneRect, depthAt: (x: number, z: number) => number | null): Sounding[] {
  const s = STEPS[0], out: Sounding[] = [];
  for (let z = Math.ceil(rect.z0 / s) * s; z <= rect.z1; z += s) for (let x = Math.ceil(rect.x0 / s) * s; x <= rect.x1; x += s) {
    const depth = depthAt(x, z);
    if (depth !== null && Number.isFinite(depth)) out.push({ x, z, depth });
  }
  return out;
}

// ---- 数字の画像 ----
/** 値の範囲（0.1m 単位）。外れた値は端の値にせず、描かない */
const LOW = -30, HIGH = 299, COLS = 11, ROWS = Math.ceil((HIGH - LOW + 1) / COLS);
/** 1つの升の幅・高さと、字の大きさ（画素）。字は画面の約2倍で、画素の密度が 2 の画面ではそのまま、1 の画面では半分の縮小（ミップの1段目）で、くっきり出る */
const CELL = { w: 66, h: 36, em: 27 };

/** 0.1m ごとの値を1升ずつ描いた画像。赤が字、緑が字と縁取りを合わせた形で、色はシェーダで付ける。海図のように小数を小さく下げる */
function createAtlas(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = CELL.w * COLS;
  canvas.height = CELL.h * ROWS;
  const c = canvas.getContext("2d", { alpha: false });
  if (!c) throw new Error("水深の数字を描く canvas を作れない");
  const big = `600 ${CELL.em}px ${MAP_FONT}`, small = `600 ${CELL.em * 0.8}px ${MAP_FONT}`;
  c.textBaseline = "alphabetic";
  c.lineJoin = "round";
  c.lineWidth = CELL.em * 0.2;
  c.strokeStyle = "rgb(0, 255, 0)";
  c.fillStyle = "rgb(255, 255, 0)";
  for (let v = LOW; v <= HIGH; v++) {
    const n = v - LOW, x = (n % COLS) * CELL.w, y = Math.floor(n / COLS) * CELL.h, abs = Math.abs(v);
    const whole = `${v < 0 ? "−" : ""}${Math.floor(abs / 10)}`, part = `.${abs % 10}`;
    c.font = big;
    const w = c.measureText(whole).width;
    c.font = small;
    const at = x + (CELL.w - w - c.measureText(part).width) / 2, base = y + CELL.h / 2 + CELL.em * 0.34, low = base + CELL.em * 0.07;
    // 縁取りを先に両方描く。あとから描くと、となりの字に縁が重なる
    c.strokeText(part, at + w, low);
    c.font = big;
    c.strokeText(whole, at, base);
    c.fillText(whole, at, base);
    c.font = small;
    c.fillText(part, at + w, low);
  }
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.NoColorSpace;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = 4;
  return t;
}

const f = (v: number) => v.toFixed(4);
const VERTEX = /* glsl */ `
attribute vec3 number;              // 画像の升の番号、残る格子の間隔（m）、目立たせるか
uniform float uPixel, uFocus; uniform vec2 uRight;
varying vec2 vCell; varying float vShow, vAlert;
float numberPull;
float roomFor(float perPixel, float sine, float size) {
  return perPixel * max(size * ${f(ROOM)}, (size * min(1., ${f(STRETCH)} * sine) * 1.5 + 5.) / max(sine, .02));
}
`;
const PLACE = /* glsl */ `
vec3 transformed;
{
  vec3 foot = (modelMatrix * instanceMatrix * vec4(0., 0., 0., 1.)).xyz, eye = cameraPosition - foot;
  float away = length(eye), sine = eye.y / away, perPixel = max(-(viewMatrix * vec4(foot, 1.)).z, .1) * uPixel;
  float size = clamp(${f(SIZE.base)} * pow(uFocus / away, .35), ${f(SIZE.far)}, ${f(SIZE.near)});
  // 格子の段は、すぱっと切り替える。真上から見ると画面全体が同じ縮尺なので、ゆっくり消すと、半分透けた数字が並んだまま止まる
  vShow = step(roomFor(perPixel, sine, size), number.y) * smoothstep(.06, .15, sine);
  vec2 p = position.xy * vec2(${f(CELL.w / CELL.em)}, ${f(CELL.h / CELL.em)} * min(1. / max(sine, .02), ${f(STRETCH)})) * size * perPixel;
  // 見えない数字は大きさを 0 にして、塗らずに済ませる
  transformed = vShow < .01 ? vec3(0.) : vec3(uRight.x, 0., uRight.y) * p.x + vec3(uRight.y, 0., -uRight.x) * p.y;
  float col = mod(number.x, ${f(COLS)}), row = floor(number.x / ${f(COLS)} + .001);
  vCell = vec2((col + uv.x) / ${f(COLS)}, 1. - (row + 1. - uv.y) / ${f(ROWS)});
  vAlert = number.z;
  numberPull = max(${f(CLEAR)}, ${f(WAVE)} / max(sine, .1));
}
`;
// 視線に沿って手前へ寄せると、画面での位置を変えずに、奥行きだけが手前になる。建物や防波堤の陰に入った数字は隠れる
const NEARER = /* glsl */ `#include <project_vertex>
gl_Position = projectionMatrix * vec4(mvPosition.xyz * (1. - min(.5, numberPull / length(mvPosition.xyz))), 1.);
`;
const FRAGMENT = /* glsl */ `
{
  vec2 mask = texture2D(uAtlas, vCell, -.3).rg;
  // 明るい字を暗い縁の上にリニアの明るさで混ぜると太って見え、3・6・8 の穴がつぶれる。画面の明るさ（ガンマ）で混ぜたのに近い細さに直す
  diffuseColor.rgb = mix(uHalo, mix(diffuse, uAlert, vAlert), pow(mask.r / max(mask.g, .004), 1.9));
  diffuseColor.a *= mask.g * vShow;
  if (diffuseColor.a < .01) discard;
}
`;

/** 水深の数字を作る。y は並べる高さ（m） */
export function createNumbers(points: readonly Sounding[], colors: SoundingColors, y = 0): DepthNumbers {
  const object = new THREE.Group(), plane = new THREE.PlaneGeometry(1, 1), atlas = createAtlas();
  object.name = "soundings";
  const uniforms = {
    uAtlas: { value: atlas }, uPixel: { value: 0.001 }, uFocus: { value: 1000 }, uRight: { value: new THREE.Vector2(1, 0) },
    uHalo: { value: new THREE.Color() }, uAlert: { value: new THREE.Color() },
  };
  const material = patch(new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }), "soundings", (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader.replace("void main() {", `${VERTEX}void main() {`).replace("#include <begin_vertex>", PLACE).replace("#include <project_vertex>", NEARER);
    s.fragmentShader = s.fragmentShader
      .replace("void main() {", "uniform sampler2D uAtlas; uniform vec3 uHalo, uAlert; varying vec2 vCell; varying float vShow, vAlert;\nvoid main() {")
      .replace("#include <map_fragment>", FRAGMENT);
  });
  let mesh: THREE.InstancedMesh | null = null, step = 0;
  const size = new THREE.Vector2(), right = new THREE.Vector3(), ahead = new THREE.Vector3(), eye = new THREE.Vector3();

  // 大きさと間引きは、描く直前のカメラと画面の大きさで決める。画面の大きさが変わっても、呼ぶ側が知らせる必要がない
  const aim = (gl: THREE.WebGLRenderer, _scene: THREE.Scene, camera: THREE.Camera) => {
    const height = Math.max(1, gl.getSize(size).y);
    uniforms.uPixel.value = 2 / (camera.projectionMatrix.elements[5] * height);
    right.setFromMatrixColumn(camera.matrixWorld, 0);
    const flat = Math.hypot(right.x, right.z) || 1;
    uniforms.uRight.value.set(right.x / flat, right.z / flat);
    eye.setFromMatrixPosition(camera.matrixWorld);
    camera.getWorldDirection(ahead);
    const sine = Math.max(0.06, -ahead.y), focus = Math.max(1, eye.y - y) / sine;
    uniforms.uFocus.value = focus;
    step = stepFor(focus * uniforms.uPixel.value, sine);
  };

  const drop = () => { if (mesh) { object.remove(mesh); mesh.geometry.dispose(); mesh.dispose(); mesh = null; } step = 0; };
  const set = (next: readonly Sounding[]) => {
    drop();
    const shown = next.map((p) => ({ ...p, cell: Math.round(p.depth * 10) - LOW })).filter((p) => p.cell >= 0 && p.cell <= HIGH - LOW);
    if (!shown.length) return;
    const geometry = plane.clone(), number = new Float32Array(shown.length * 3), at = new THREE.Matrix4();
    mesh = new THREE.InstancedMesh(geometry, material, shown.length);
    shown.forEach((p, i) => {
      mesh!.setMatrixAt(i, at.makeTranslation(p.x, y, p.z));
      number.set([p.cell, STEPS[levelOf(p.x, p.z)], p.alert ? 1 : 0], i * 3);
    });
    geometry.setAttribute("number", new THREE.InstancedBufferAttribute(number, 3));
    mesh.frustumCulled = false; // 大きさがシェーダで決まるので、見える範囲の判定に使う球を前もって作れない
    mesh.renderOrder = 16;      // 海面と区画の面より後、区画の枠と航跡の線より前（overlays.ts の ORDER）
    mesh.onBeforeRender = aim;
    object.add(mesh);
  };
  const setColors = ({ ink, halo, alert }: SoundingColors) => { material.color.copy(ink); uniforms.uHalo.value.copy(halo); uniforms.uAlert.value.copy(alert); };
  setColors(colors);
  set(points);
  return {
    object,
    get step() { return step; },
    set, setColors,
    dispose() { drop(); plane.dispose(); material.dispose(); atlas.dispose(); },
  };
}
