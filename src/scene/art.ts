// 展示会モードの作品としての表現。水深の格子と漁船の航跡から作り、値は加工しない。
// - 測深のスキャン：測量船の音波（マルチビーム）が届いた幅だけ、海底が点で現れる
// - 航跡の長時間露光：漁船の航跡と、音波が届いた幅の輪を消さずに重ねる
import * as THREE from "three";
import { METERS_PER_UNIT, SIZE, depthAt, gridToWorld, heightOf, worldToGrid } from "./depth";
import { depthColor } from "./terrain";
import type { Boat } from "../domain/boats";
import { mark, scene } from "../design/tokens";
import { themeColor } from "../design/three";

/** マルチビーム測深機の片側の振り角（度）。届く幅は水深×tan(角度)×2になる */
export const SWATH_HALF_ANGLE = 60;
/** 測量の測線の間隔（3Dの単位。0.2＝24m）。水深約7mより深い所は隣の測線と幅が重なり、浅い所では隙間が残る */
export const SURVEY_SPACING = 0.2;
/** 点で描く格子の細かさ。業務の地形（256）より粗くして、点の並びが見えるようにする */
const POINT_N = 160;

/** 水深d（m）の海底に音波が届く幅の半分（3Dの単位） */
export function halfSwath(d: number): number {
  if (Number.isNaN(d) || d <= 0) return 0;
  return (d * Math.tan(THREE.MathUtils.degToRad(SWATH_HALF_ANGLE))) / METERS_PER_UNIT;
}

/** 南北に往復する測線のx座標。偶数番目は南（-z）から北へ、奇数番目は北から南へ進む */
export function surveyLines(spacing = SURVEY_SPACING): number[] {
  const count = Math.round(SIZE / spacing);
  return Array.from({ length: count }, (_, i) => -SIZE / 2 + spacing * (i + 0.5));
}

/** 測量の進み具合p（0〜1）での船の位置 */
export function surveyPosition(p: number, lines: number[]): { x: number; z: number } {
  const L = lines.length;
  const k = Math.min(L - 1, Math.floor(Math.min(1, Math.max(0, p)) * L));
  const a = Math.min(1, p * L - k);
  const z = k % 2 === 0 ? -SIZE / 2 + SIZE * a : SIZE / 2 - SIZE * a;
  return { x: lines[k], z };
}

/**
 * 点（x, z、水深d）に初めて音波が届く測量の進み具合（0〜1）。
 * どの測線からも届かない点（浅くて幅が狭い隙間、陸）は2を返し、最後まで出さない
 */
export function revealAt(x: number, z: number, d: number, lines: number[]): number {
  const w = halfSwath(d);
  if (w === 0) return 2;
  const L = lines.length;
  for (let k = 0; k < L; k++) {
    if (Math.abs(x - lines[k]) > w) continue;
    const a = k % 2 === 0 ? (z + SIZE / 2) / SIZE : (SIZE / 2 - z) / SIZE;
    return (k + a) / L;
  }
  return 2;
}

/** 進み具合uProgressより前に現れた点・線だけを出し、現れた直後だけ明るくする */
const REVEAL_VERT = /* glsl */ `
  uniform float uProgress, uPixel, uFlash, uLift;
  attribute float aReveal;
  varying vec3 vC;
  varying float vA;
  void main() {
    float age = uProgress - aReveal;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    float flash = age < 0.0 ? 0.0 : exp(-age * uFlash);
    #ifdef POINTS
      gl_PointSize = age < 0.0 ? 0.0 : uPixel * (3.2 + 6.0 * flash) * 10.0 / max(0.5, -mv.z);
    #endif
    // uLift：暗い地では深い所の紺が沈んで見えないので、色相を保ったまま明るくする
    vC = mix(mix(color, vec3(0.75, 0.95, 1.0), uLift), vec3(0.9, 1.0, 1.0), flash * 0.8);
    vA = age < 0.0 ? 0.0 : 0.8 + 0.2 * flash;
  }`;

function revealMaterial(points: boolean, additive: boolean, flash: number) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    vertexColors: true,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    defines: points ? { POINTS: "" } : {},
    uniforms: { uProgress: { value: 0 }, uPixel: { value: 1 }, uFlash: { value: flash }, uLift: { value: 0 }, uAlpha: { value: 1 }, uBase: { value: 1 } },
    vertexShader: REVEAL_VERT,
    fragmentShader: /* glsl */ `
      uniform float uAlpha, uBase;
      varying vec3 vC;
      varying float vA;
      void main() {
        float a = vA;
        #ifdef POINTS
          float r = length(gl_PointCoord - 0.5);
          if (r > 0.5) discard;
          a *= 1.0 - r * 1.6;
        #endif
        if (a <= 0.0) discard;
        // uBase：現れてからの明るさ。点はしっかり残し、輪は薄く残して重なりで明るくする
        gl_FragColor = vec4(vC, min(1.0, a * uBase) * uAlpha);
      }`,
  });
}

export type ArtMode = "none" | "scan" | "exposure";

/** 作品の表現をまとめた3Dの物。SeabedSceneが持ち、進み具合を毎フレーム渡す */
export class ArtLayer {
  readonly group = new THREE.Group();
  private points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private fan: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  /** 扇の縁（船から海底の両端へ伸びる2本の線） */
  private fanEdge: THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial>;
  /** 陸と水の境（海岸線）。点だけでは港の形が読めないので、細い線で示す */
  private coast = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ transparent: true, opacity: 0.55, depthWrite: false }));
  /** 航跡の曲線（長時間露光で、船がいまどこにいるかを求める） */
  private curves: THREE.CatmullRomCurve3[] = [];
  private boat: THREE.Mesh<THREE.ConeGeometry, THREE.MeshBasicMaterial>;
  private exposure = new THREE.Group();
  private exposureMats: THREE.ShaderMaterial[] = [];
  private lines = surveyLines();
  private mode: ArtMode = "none";
  /** 点の作り直しの判断に使う（強調の倍率・水深が変わったら作り直す） */
  private builtFor: { depth: Float32Array; exag: number; dark: boolean } | null = null;

  constructor(private pixelRatio: number) {
    this.points = new THREE.Points(new THREE.BufferGeometry(), revealMaterial(true, false, 40));
    this.points.frustumCulled = false;
    const fanGeo = new THREE.BufferGeometry();
    fanGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(9), 3));
    this.fan = new THREE.Mesh(fanGeo, new THREE.MeshBasicMaterial({
      color: themeColor(mark.selected, false), transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    }));
    this.fan.frustumCulled = false;
    const edgeGeo = new THREE.BufferGeometry();
    edgeGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(12), 3));
    this.fanEdge = new THREE.LineSegments(edgeGeo, new THREE.LineBasicMaterial({ color: themeColor(mark.selected, false), transparent: true, opacity: 0.9, depthWrite: false }));
    this.fanEdge.frustumCulled = false;
    this.boat = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.32, 16), new THREE.MeshBasicMaterial({ color: themeColor(mark.selected, false) }));
    this.coast.frustumCulled = false;
    this.group.add(this.points, this.coast, this.exposure, this.fan, this.fanEdge, this.boat);
    this.group.visible = false;
  }

  get active() { return this.mode !== "none"; }

  /**
   * 表現を切り替える。depthは業務の地形と同じ水深（n×n）、boatsは航跡を重ねる漁船。
   * 暗い地では光を足し合わせ（加算）、明るい地では重ねる（足すと白く飛ぶため）
   */
  setMode(mode: ArtMode, depth: Float32Array, n: number, exag: number, boats: Boat[], dark: boolean) {
    this.mode = mode;
    themeColor(scene.artCoast, dark, this.coast.material.color);
    for (const m of [this.fan.material, this.fanEdge.material, this.boat.material]) themeColor(mark.selected, dark, m.color);
    this.group.visible = mode !== "none";
    if (mode === "none") return;
    if (!this.builtFor || this.builtFor.depth !== depth || this.builtFor.exag !== exag) {
      this.buildPoints(depth, n, exag);
      this.buildExposure(depth, n, boats, dark);
      this.buildCoast(depth, n);
      this.builtFor = { depth, exag, dark };
    } else if (this.builtFor.dark !== dark) {
      // 航跡の色は頂点に焼き込むので、テーマが変わったら作り直す
      this.buildExposure(depth, n, boats, dark);
      this.builtFor.dark = dark;
    }
    const blending = dark ? THREE.AdditiveBlending : THREE.NormalBlending;
    for (const m of [this.points.material, ...this.exposureMats]) { m.blending = blending; m.uniforms.uLift.value = dark ? 0.15 : 0; m.needsUpdate = true; }
    const scan = mode === "scan";
    this.fan.visible = this.fanEdge.visible = this.boat.visible = scan;
    this.exposure.visible = !scan;
    // 長時間露光の場面では、海底の点を全部出しておき、暗く沈めて背景にする
    this.points.material.uniforms.uAlpha.value = scan ? 1 : 0.4;
    this.setProgress(0);
  }

  /** 進み具合（0〜1）。scanでは測量の位置、exposureでは航海の距離の割合 */
  setProgress(p: number) {
    const scan = this.mode === "scan";
    this.points.material.uniforms.uProgress.value = scan ? p : 10;
    for (const m of this.exposureMats) m.uniforms.uProgress.value = p;
    if (!scan) return;
    const { x, z } = surveyPosition(p, this.lines);
    const d = this.depthUnder(x, z);
    this.boat.visible = !Number.isNaN(d) && p < 1;
    this.boat.position.set(x, 0.12, z);
    this.boat.rotation.set(Math.floor(p * this.lines.length) % 2 === 0 ? Math.PI / 2 : -Math.PI / 2, 0, 0);
    // 船から海底へ広がる扇（音波の通り道）。陸の上では出さない
    const w = halfSwath(d), y = heightOf(d, this.builtFor?.exag ?? 6);
    const pos = this.fan.geometry.attributes.position as THREE.BufferAttribute;
    pos.setXYZ(0, x, 0.02, z);
    pos.setXYZ(1, x - w, y, z);
    pos.setXYZ(2, x + w, y, z);
    pos.needsUpdate = true;
    const edge = this.fanEdge.geometry.attributes.position as THREE.BufferAttribute;
    edge.setXYZ(0, x, 0.02, z); edge.setXYZ(1, x - w, y, z);
    edge.setXYZ(2, x, 0.02, z); edge.setXYZ(3, x + w, y, z);
    edge.needsUpdate = true;
    this.fan.visible = this.fanEdge.visible = this.boat.visible && w > 0;
  }

  /** 船の真下の水深（m）。陸はNaN */
  depthUnder(x: number, z: number): number {
    if (!this.builtFor) return NaN;
    const n = Math.round(Math.sqrt(this.builtFor.depth.length));
    const { gx, gz } = worldToGrid(x, z, n);
    return depthAt(this.builtFor.depth, n, gx, gz);
  }

  /** 測量の船の位置 */
  surveyAt(p: number) { return surveyPosition(p, this.lines); }

  /** 長時間露光で、i番目の漁船が航海の割合pのときにいる位置 */
  boatAt(i: number, p: number): { x: number; z: number } | null {
    const c = this.curves[i];
    if (!c) return null;
    const v = c.getPointAt(Math.min(1, Math.max(0, p)));
    return { x: v.x, z: v.z };
  }

  get boatCount() { return this.curves.length; }

  dispose() {
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      (m.material as THREE.Material | undefined)?.dispose();
    });
  }

  private buildPoints(depth: Float32Array, n: number, exag: number) {
    const pos: number[] = [], col: number[] = [], rev: number[] = [];
    const c = new THREE.Color();
    for (let j = 0; j < POINT_N; j++) {
      for (let i = 0; i < POINT_N; i++) {
        const gx = (i / (POINT_N - 1)) * (n - 1), gz = (j / (POINT_N - 1)) * (n - 1);
        const d = depthAt(depth, n, gx, gz);
        if (Number.isNaN(d)) continue; // 陸は音波で測らないので、点にしない
        const { x, z } = gridToWorld(gx, gz, n);
        pos.push(x, heightOf(d, exag), z);
        depthColor(d, c);
        col.push(c.r, c.g, c.b);
        rev.push(revealAt(x, z, d, this.lines));
      }
    }
    // 形を丸ごと作り直す。setAttribute で属性を差し替えるだけだと、古い属性の GPU のバッファが解放されない
    const g = new THREE.BufferGeometry();
    this.points.geometry.dispose();
    this.points.geometry = g;
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute("aReveal", new THREE.Float32BufferAttribute(rev, 1));
    this.points.material.uniforms.uPixel.value = this.pixelRatio;
  }

  /** 格子の隣り合う2点の片方だけが陸なら、その間に境の線を引く（点の格子と同じ細かさ） */
  private buildCoast(depth: Float32Array, n: number) {
    const land = (i: number, j: number) => Number.isNaN(depthAt(depth, n, (i / (POINT_N - 1)) * (n - 1), (j / (POINT_N - 1)) * (n - 1)));
    const step = SIZE / (POINT_N - 1), y = 0.01;
    const wx = (i: number) => (i / (POINT_N - 1) - 0.5) * SIZE;
    const pos: number[] = [];
    for (let j = 0; j < POINT_N; j++) {
      for (let i = 0; i < POINT_N; i++) {
        const here = land(i, j);
        if (i + 1 < POINT_N && here !== land(i + 1, j)) {
          const x = wx(i) + step / 2, z = wx(j);
          pos.push(x, y, z - step / 2, x, y, z + step / 2);
        }
        if (j + 1 < POINT_N && here !== land(i, j + 1)) {
          const x = wx(i), z = wx(j) + step / 2;
          pos.push(x - step / 2, y, z, x + step / 2, y, z);
        }
      }
    }
    const g = new THREE.BufferGeometry(); // buildPoints と同じく、古い形は解放して作り直す
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    this.coast.geometry.dispose();
    this.coast.geometry = g;
  }

  private buildExposure(depth: Float32Array, n: number, boats: Boat[], dark: boolean) {
    this.exposure.traverse((o) => { if (o !== this.exposure) (o as THREE.Mesh).geometry?.dispose(); });
    this.exposure.clear();
    this.exposureMats.forEach((m) => m.dispose());
    const boat = themeColor(mark.boat, dark);
    const track = revealMaterial(false, true, 30);
    const rings = revealMaterial(false, true, 12);
    rings.uniforms.uBase.value = 0.8;
    this.exposureMats = [track, rings];
    const tPos: number[] = [], tCol: number[] = [], tRev: number[] = [];
    const rPos: number[] = [], rCol: number[] = [], rRev: number[] = [];
    const SEG = 240, RING_EVERY = 4, RING_SIDES = 48;
    this.curves = [];
    for (const b of boats) {
      const pts = b.track.map(([nx, nz]) => new THREE.Vector3((nx - 0.5) * SIZE, 0.03, (nz - 0.5) * SIZE));
      const curve = new THREE.CatmullRomCurve3(pts);
      this.curves.push(curve);
      const sp = curve.getSpacedPoints(SEG);
      for (let s = 0; s < SEG; s++) {
        const a = sp[s], b2 = sp[s + 1];
        tPos.push(a.x, a.y, a.z, b2.x, b2.y, b2.z);
        tCol.push(boat.r, boat.g, boat.b, boat.r, boat.g, boat.b);
        tRev.push(s / SEG, (s + 1) / SEG);
      }
      // 音波の輪。半径はその地点の水深で音波が届く幅の半分（浅い所ほど小さい）
      for (let s = 0; s <= SEG; s += RING_EVERY) {
        const p = sp[s];
        const { gx, gz } = worldToGrid(p.x, p.z, n);
        const r = halfSwath(depthAt(depth, n, gx, gz));
        if (r === 0) continue;
        for (let k = 0; k < RING_SIDES; k++) {
          const a0 = (k / RING_SIDES) * Math.PI * 2, a1 = ((k + 1) / RING_SIDES) * Math.PI * 2;
          rPos.push(p.x + Math.cos(a0) * r, 0.025, p.z + Math.sin(a0) * r, p.x + Math.cos(a1) * r, 0.025, p.z + Math.sin(a1) * r);
          rCol.push(boat.r, boat.g, boat.b, boat.r, boat.g, boat.b);
          rRev.push(s / SEG, s / SEG);
        }
      }
    }
    const seg = (p: number[], c: number[], r: number[], m: THREE.ShaderMaterial) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
      g.setAttribute("color", new THREE.Float32BufferAttribute(c, 3));
      g.setAttribute("aReveal", new THREE.Float32BufferAttribute(r, 1));
      const l = new THREE.LineSegments(g, m);
      l.frustumCulled = false;
      l.renderOrder = 3;
      return l;
    };
    this.exposure.add(seg(rPos, rCol, rRev, rings), seg(tPos, tCol, tRev, track));
  }
}
