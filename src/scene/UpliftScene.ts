// 能登の隆起シミュレーションの3D。地震前の地形に、断層モデルの上下変位を t（0〜1）の割合で足して描く。
// 海面は 0m のまま動かないので、隆起した浅い海底が海面から出る（離水）様子が見える
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { CSS2DObject, CSS2DRenderer } from "three/examples/jsm/renderers/CSS2DRenderer.js";
import { scene as SCENE, uplift as U } from "../design/tokens";
import { threeColor } from "../design/three";
import { cellLonLat, type Terrain } from "../domain/uplift/noto";
import { stopInertia } from "./controls";

export type UpliftColor = "terrain" | "uplift";

export interface UpliftOptions {
  /** 地震前（0）から地震後（1）までの割合 */
  t: number;
  /** 地形の高さの強調（倍） */
  exag: number;
  /** 隆起の量だけをさらに強調する倍率（形だけ。数値と海岸線は実際の値） */
  upExag: number;
  color: UpliftColor;
  water: boolean;
  coast: boolean;
  dark: boolean;
}

export interface UpliftPick {
  i: number;
  j: number;
  lon: number;
  lat: number;
  /** 地震前の標高（m）。海は負 */
  before: number;
  /** 上下の変位（m） */
  uplift: number;
  /** 測深で置き換えた点か */
  measured: boolean;
}

export interface SectionPoint { distance: number; before: number; after: number }

/** 1単位を何mにするか */
const M_PER_UNIT = 400;
const HOME = new THREE.Vector3(-7.5, 6.5, 6.5);
/** 背景：計測端末の地（DESIGN.md の6）。ダークは黒に近い紺、ライトは明るい灰青 */
const BG = { light: threeColor(SCENE.bg.light), dark: threeColor(SCENE.bg.dark) };

// 地形の色：海は水深、陸は標高。離水した所は目立つ色
const SEA = U.sea.map((h) => threeColor(h));
const LAND = U.land.map((h) => threeColor(h));
const EMERGED = threeColor(U.emerged);
const UP = U.up.map((h) => threeColor(h));
const MEASURED = threeColor(U.measured);

function ramp(stops: THREE.Color[], v: number, out: THREE.Color) {
  const x = Math.min(1, Math.max(0, v)) * (stops.length - 1);
  const k = Math.min(stops.length - 2, Math.floor(x));
  return out.copy(stops[k]).lerp(stops[k + 1], x - k);
}

/** 隆起量の色の幅（m）。この範囲はおよそ2〜4.5m隆起したので、差が見えるよう2mから色を付ける */
export const UP_MIN = 2;
export const UP_MAX = 4.5;
export const UPLIFT_LEGEND = UP.map((c) => `#${c.getHexString()}`);
export const TERRAIN_LEGEND = { sea: SEA.map((c) => `#${c.getHexString()}`).reverse(), land: LAND.map((c) => `#${c.getHexString()}`), emerged: `#${EMERGED.getHexString()}` };

export class UpliftScene {
  onPick: (p: UpliftPick | null) => void = () => {};
  onHover: (p: UpliftPick | null) => void = () => {};
  onHeading: (deg: number) => void = () => {};
  private heading = NaN;

  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(45, 1, 0.05, 200);
  private controls: OrbitControls;
  private labels = new CSS2DRenderer();
  private mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, flatShading: false });
  private mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private sea: THREE.Mesh;
  private coastBefore = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: threeColor(U.coastBefore) }));
  private coastAfter = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: threeColor(U.coastAfter) }));
  private section = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: threeColor(U.section), depthTest: false }));
  /** 地形の下の方眼（座標系があることを示す。DESIGN.md の6） */
  private floor = new THREE.GridHelper(24, 48, threeColor(SCENE.floorGrid), threeColor(SCENE.floorGrid));
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private resizeObserver: ResizeObserver;
  private down = { x: 0, y: 0 };
  private disposed = false;
  private dirty = true;
  private minFrameMs = 0;
  private lastDraw = -Infinity;
  private sx: number;
  private sz: number;

  constructor(private canvas: HTMLCanvasElement, private terrain: Terrain, private uplift: Float32Array, private opts: UpliftOptions, labelHost?: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    this.sx = terrain.widthM / M_PER_UNIT;
    this.sz = terrain.heightM / M_PER_UNIT;

    this.camera.position.copy(HOME);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.target.set(0, 0, 0);
    this.controls.enableDamping = true;
    this.controls.maxPolarAngle = Math.PI * 0.48;
    this.controls.minDistance = 1.5;
    this.controls.maxDistance = 30;
    this.controls.addEventListener("change", () => { this.dirty = true; });

    this.scene.add(new THREE.HemisphereLight(threeColor(SCENE.skyLight), threeColor(U.groundLight), 1.4));
    const sun = new THREE.DirectionalLight(threeColor(SCENE.sunLight), 2.2);
    sun.position.set(-5, 8, 4);
    this.scene.add(sun);

    // 地形：格子の点をそのまま頂点にする（行は北→南＝手前、列は西→東）
    const n = terrain.n;
    const geo = new THREE.PlaneGeometry(this.sx, this.sz, n - 1, n - 1);
    geo.rotateX(-Math.PI / 2);
    geo.setAttribute("color", new THREE.Float32BufferAttribute(new Float32Array(n * n * 3), 3));
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.scene.add(this.mesh);

    // 海面（0m）。動かない
    this.sea = new THREE.Mesh(
      new THREE.PlaneGeometry(this.sx, this.sz).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: threeColor(U.seaSurface), transparent: true, opacity: 0.35, roughness: 0.2, depthWrite: false }),
    );
    this.sea.renderOrder = 1;
    this.scene.add(this.sea, this.coastBefore, this.coastAfter, this.section, this.floor);
    this.section.renderOrder = 3;

    if (labelHost) {
      Object.assign(this.labels.domElement.style, { position: "absolute", inset: "0", pointerEvents: "none" });
      this.labels.domElement.className = "labels";
      labelHost.append(this.labels.domElement);
      this.addLabel("鹿磯漁港", 136.7272, 37.2905);
    }

    const fm = this.floor.material as THREE.LineBasicMaterial;
    fm.transparent = true;
    fm.opacity = 0.18;
    fm.depthWrite = false;
    this.rebuild();
    canvas.addEventListener("pointerdown", this.handleDown);
    canvas.addEventListener("pointerup", this.handleUp);
    canvas.addEventListener("pointermove", this.handleMove);
    canvas.addEventListener("pointerleave", this.handleLeave);
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas);
    this.resize();
    this.renderer.setAnimationLoop((time) => this.frame(time));
  }

  update(next: UpliftOptions) {
    const prev = this.opts;
    this.opts = next;
    if (next.t !== prev.t || next.exag !== prev.exag || next.upExag !== prev.upExag || next.color !== prev.color || next.coast !== prev.coast) this.rebuild();
    this.dirty = true;
  }

  /** 変位を入れ替える（すべり量の倍率を変えたとき） */
  setUplift(uplift: Float32Array) {
    this.uplift = uplift;
    this.rebuild();
  }

  /** 地形の値が変わったとき（測深で置き換えたとき） */
  refreshTerrain() { this.rebuild(); }

  setMaxFps(fps: number) { this.minFrameMs = fps > 0 ? 1000 / fps : 0; }

  resetCamera() {
    stopInertia(this.controls);
    this.camera.position.copy(HOME);
    this.controls.target.set(0, 0, 0);
    this.controls.update();
    this.dirty = true;
  }

  /** 2点の間の断面（地震前・後）。どちらかが null なら線を消す */
  setSection(a: UpliftPick | null, b: UpliftPick | null): SectionPoint[] {
    if (!a || !b) { this.setSectionLine([]); return []; }
    const t = this.terrain, n = t.n;
    const cw = t.widthM / (n - 1), ch = t.heightM / (n - 1);
    const len = Math.hypot((b.i - a.i) * cw, (b.j - a.j) * ch);
    const steps = Math.max(2, Math.ceil(Math.max(Math.abs(b.i - a.i), Math.abs(b.j - a.j))));
    const out: SectionPoint[] = [];
    const pts: THREE.Vector3[] = [];
    for (let s = 0; s <= steps; s++) {
      const fi = a.i + ((b.i - a.i) * s) / steps, fj = a.j + ((b.j - a.j) * s) / steps;
      const k = Math.round(fj) * n + Math.round(fi);
      const before = t.elevation[k], up = this.uplift[k];
      out.push({ distance: (len * s) / steps, before, after: before + up * this.opts.t });
      pts.push(new THREE.Vector3(this.xOf(fi), this.heightAt(k) + 0.02, this.zOf(fj)));
    }
    this.setSectionLine(pts);
    return out;
  }

  dispose() {
    this.disposed = true;
    this.renderer.setAnimationLoop(null);
    this.resizeObserver.disconnect();
    this.controls.dispose();
    const c = this.canvas;
    c.removeEventListener("pointerdown", this.handleDown);
    c.removeEventListener("pointerup", this.handleUp);
    c.removeEventListener("pointermove", this.handleMove);
    c.removeEventListener("pointerleave", this.handleLeave);
    this.labels.domElement.remove();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      const mm = m.material as THREE.Material | THREE.Material[] | undefined;
      (Array.isArray(mm) ? mm : mm ? [mm] : []).forEach((x) => x.dispose());
    });
    this.renderer.dispose();
  }

  // ---- 内部 ----

  /** 点の数が変わるので、形は毎回作り直す */
  private setSectionLine(pts: THREE.Vector3[]) {
    this.section.geometry.dispose();
    this.section.geometry = new THREE.BufferGeometry().setFromPoints(pts);
    this.dirty = true;
  }

  private xOf(i: number) { return (i / (this.terrain.n - 1) - 0.5) * this.sx; }
  private zOf(j: number) { return (j / (this.terrain.n - 1) - 0.5) * this.sz; }
  /** 表示上の高さ（強調込み） */
  private heightAt(k: number) {
    const o = this.opts;
    return ((this.terrain.elevation[k] + this.uplift[k] * o.t * o.upExag) * o.exag) / M_PER_UNIT;
  }

  private addLabel(text: string, lon: number, lat: number) {
    const t = this.terrain, { west, east, south, north } = t.bbox;
    const i = ((lon - west) / (east - west)) * (t.n - 1), j = ((north - lat) / (north - south)) * (t.n - 1);
    const el = document.createElement("div");
    el.className = "zlabel";
    el.textContent = text;
    const obj = new CSS2DObject(el);
    obj.position.set(this.xOf(i), 0.35, this.zOf(j));
    this.scene.add(obj);
  }

  private rebuild() {
    const t = this.terrain, o = this.opts, n = t.n;
    const pos = this.mesh.geometry.getAttribute("position") as THREE.BufferAttribute;
    const col = this.mesh.geometry.getAttribute("color") as THREE.BufferAttribute;
    const c = new THREE.Color();
    for (let k = 0; k < n * n; k++) {
      pos.setY(k, this.heightAt(k));
      const before = t.elevation[k], after = before + this.uplift[k] * o.t;
      if (o.color === "uplift") ramp(UP, (this.uplift[k] * o.t - UP_MIN) / (UP_MAX - UP_MIN), c);
      else if (before <= 0 && after > 0) c.copy(EMERGED);
      else if (after <= 0) ramp(SEA, -after / 40, c);
      else ramp(LAND, after / 230, c);
      if (t.measured[k] && after <= 0 && o.color === "terrain") c.lerp(MEASURED, 0.35);
      col.setXYZ(k, c.r, c.g, c.b);
    }
    pos.needsUpdate = col.needsUpdate = true;
    this.floor.position.y = (-50 * o.exag) / M_PER_UNIT;
    this.mesh.geometry.computeVertexNormals();
    this.mesh.geometry.computeBoundingSphere();
    this.mesh.geometry.computeBoundingBox();

    this.coastBefore.visible = this.coastAfter.visible = o.coast;
    if (o.coast) {
      this.coastBefore.geometry.dispose();
      this.coastBefore.geometry = this.contour((k) => t.elevation[k]);
      this.coastAfter.geometry.dispose();
      this.coastAfter.geometry = this.contour((k) => t.elevation[k] + this.uplift[k] * o.t);
    }
    this.dirty = true;
  }

  /** 値が0になる線（海岸線）を、格子の四角ごとに求める（マーチングスクエア） */
  private contour(value: (k: number) => number) {
    const n = this.terrain.n, pts: number[] = [];
    const lift = 0.012;
    const edge = (k1: number, i1: number, j1: number, k2: number, i2: number, j2: number): [number, number, number] => {
      const v1 = value(k1), v2 = value(k2), f = v1 / (v1 - v2);
      const y = this.heightAt(k1) + (this.heightAt(k2) - this.heightAt(k1)) * f;
      return [this.xOf(i1 + (i2 - i1) * f), y + lift, this.zOf(j1 + (j2 - j1) * f)];
    };
    for (let j = 0; j < n - 1; j++) {
      for (let i = 0; i < n - 1; i++) {
        const a = j * n + i, b = a + 1, c = a + n + 1, d = a + n;
        const cross: [number, number, number][] = [];
        if (value(a) > 0 !== value(b) > 0) cross.push(edge(a, i, j, b, i + 1, j));
        if (value(b) > 0 !== value(c) > 0) cross.push(edge(b, i + 1, j, c, i + 1, j + 1));
        if (value(c) > 0 !== value(d) > 0) cross.push(edge(c, i + 1, j + 1, d, i, j + 1));
        if (value(d) > 0 !== value(a) > 0) cross.push(edge(d, i, j + 1, a, i, j));
        for (let s = 0; s + 1 < cross.length; s += 2) pts.push(...cross[s], ...cross[s + 1]);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
    return g;
  }

  private resize() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.labels.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.dirty = true;
  }

  private pick(e: PointerEvent): UpliftPick | null {
    const r = this.canvas.getBoundingClientRect();
    this.pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hit = this.raycaster.intersectObject(this.mesh, false)[0];
    if (!hit) return null;
    const n = this.terrain.n;
    const i = Math.round((hit.point.x / this.sx + 0.5) * (n - 1));
    const j = Math.round((hit.point.z / this.sz + 0.5) * (n - 1));
    if (i < 0 || j < 0 || i >= n || j >= n) return null;
    const k = j * n + i;
    const { lon, lat } = cellLonLat(this.terrain, i, j);
    return { i, j, lon, lat, before: this.terrain.elevation[k], uplift: this.uplift[k], measured: !!this.terrain.measured[k] };
  }

  private handleDown = (e: PointerEvent) => { this.down = { x: e.clientX, y: e.clientY }; };
  private handleUp = (e: PointerEvent) => {
    if (Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) > 4) return; // ドラッグ（回転）は選択にしない
    this.onPick(this.pick(e));
  };
  private handleMove = (e: PointerEvent) => { if (!e.buttons) this.onHover(this.pick(e)); };
  private handleLeave = () => this.onHover(null);

  /** 方位計のため、カメラの向きが1度以上変わったら知らせる（北＝-z を0、時計回り） */
  private emitHeading() {
    const deg = ((-THREE.MathUtils.radToDeg(this.controls.getAzimuthalAngle()) % 360) + 360) % 360;
    if (Number.isNaN(this.heading) || Math.abs(deg - this.heading) >= 1) { this.heading = deg; this.onHeading(deg); }
  }

  private frame(time: number) {
    if (this.disposed) return;
    this.controls.update();
    this.emitHeading();
    if (!this.dirty || time - this.lastDraw < this.minFrameMs) return;
    this.lastDraw = time;
    this.dirty = false;
    this.renderer.setClearColor(this.opts.dark ? BG.dark : BG.light);
    this.sea.visible = this.opts.water;
    this.renderer.render(this.scene, this.camera);
    this.labels.render(this.scene, this.camera);
  }
}
