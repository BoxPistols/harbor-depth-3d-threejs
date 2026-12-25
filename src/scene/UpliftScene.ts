// 能登の隆起の3D。地震前の地形に、断層モデルの上下変位を割合で足して描く。
// 海面は 0m のまま動かないので、隆起した浅い海底が海面から出る（離水）様子が見える。空・海・光は港の画面と同じ engine を使う
import * as THREE from "three";
import { Line2 } from "three/examples/jsm/lines/Line2.js";
import { LineGeometry } from "three/examples/jsm/lines/LineGeometry.js";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import { CSS2DObject, CSS2DRenderer } from "three/examples/jsm/renderers/CSS2DRenderer.js";
import { uplift as U } from "../design/tokens";
import { threeColor } from "../design/three";
import { sceneAt, spotAt, type Sounding, type Spot, type Terrain } from "../domain/uplift/noto";
import { blockDoubleTouch } from "../lib/touch";
import { createEngine, densityOf, detectTier, paintFor, tierFrom, type Engine, type SeaPlace, type Tier, type Weather } from "./engine";
import { Aim } from "./engine/aim";
import { Pace } from "./engine/pace";
import { createDrawer, type Drawer } from "./engine/passes";
import { CameraRig, type Insets, type View } from "./port/camera";
import { createGround, type Ground } from "./uplift/ground";
import { loadPhotos, SEA, type UpliftData } from "./uplift/load";

export { UP_MAX, UP_MIN } from "./uplift/ground";

export type UpliftColor = "photo" | "uplift";

export interface UpliftOptions {
  /** 地震前（0）から地震後（1）までの割合 */
  t: number;
  /** すべり量の倍率（1 がモデルの値） */
  slip: number;
  /** 地形の高さの強調（倍） */
  exag: number;
  /** 隆起の量だけをさらに強調する倍率（形だけ。数値と海岸線は実際の値） */
  upExag: number;
  color: UpliftColor;
  water: boolean;
  coast: boolean;
  dark: boolean;
}

/** 南西の沖から、鹿磯漁港と砂浜を見る */
const HOME: View = { position: [-252, 258, 71], target: [780, 0, -600] };
/** 縦長の画面（スマホ）では、漁港を真ん中に大きく写す */
const HOME_TALL: View = { position: [-20, 200, -260], target: [430, 0, -555] };
const PORT = { name: "鹿磯漁港", lon: 136.7267, lat: 37.2933 };
/** 2枚の写真に写っている日差しは、どちらも南西から。昼はその向きに合わせる */
const DAY: Weather = { sun: 42, azimuth: 216, cover: 0.08, haze: 0.34, wind: 5 };
const DUSK: Weather = { sun: 12, azimuth: 246, cover: 0.05, haze: 0.2, wind: 4 };
/** 能登の西の沖。北西から波が来て、遠州灘より澄んでいる（色と濁りは、見た目のための値） */
const NOTO_SEA: SeaPlace = {
  downwind: [0.7660, 0.6428], swells: [{ dir: [0.8660, 0.5], period: 7.4 }, { dir: [0.9848, 0.1736], period: 5.8 }],
  murk: 0.42, offshore: [0.012, 0.050, 0.070], deep: [0.006, 0.027, 0.052], coast: [0.018, 0.066, 0.070], sand: [0.060, 0.105, 0.092],
  harbor: { water: [0.014, 0.052, 0.046], shoal: [0.020, 0.060, 0.050], ripple: 0.25 },
};

/** なめらかに目標へ近づける値 */
interface Eased { exag: number; upExag: number; mode: number }

export class UpliftScene {
  onPick: (p: Spot) => void = () => {};
  onHover: (p: Spot | null) => void = () => {};
  /** 地形と写真がそろって、描き始めたとき */
  onReady: () => void = () => {};
  onError: (e: unknown) => void = () => {};
  readonly tier: Tier;

  private gl: THREE.WebGLRenderer;
  private engine: Engine;
  private drawer: Drawer;
  private ground: Ground;
  private scene = new THREE.Scene();
  private rig: CameraRig;
  private labels = new CSS2DRenderer();
  private aim: Aim | null = null;
  private section: Line2 | null = null;
  private ends: CSS2DObject[] = [];
  /** 断面の両端 */
  private cut: (Spot | null)[] = [];
  private marks: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial> | null = null;
  private field: THREE.DataTexture[];
  private terrain: Terrain;
  private uplift: Float32Array;
  private raycaster = new THREE.Raycaster();
  private timer = new THREE.Timer();
  private observer: ResizeObserver;
  private eased: Eased;
  private clock = 0;
  private w = 0;
  private h = 0;
  private ratio: number;
  private minFrameMs = 0;
  private unblock: () => void;
  private lastDraw = -Infinity;
  private lastInput = -Infinity;
  private dirty = true;
  /** low の段で、止まった画面を細かく描き終えたか */
  private sharp = false;
  private adjust: Pace;
  /** 細かさを決めたときの、モニターの画素の密度 */
  private screen = window.devicePixelRatio;
  private down = { x: 0, y: 0 };
  private hover: PointerEvent | null = null;
  private shadedFor = "";
  private ready = false;
  private disposed = false;
  private readonly reduce = window.matchMedia("(prefers-reduced-motion: reduce)");

  set onHeading(fn: (deg: number) => void) { this.rig.onHeading = fn; }

  /** WebGL が使えない環境では、ここで例外になる */
  constructor(private canvas: HTMLCanvasElement, data: UpliftData, private opts: UpliftOptions, labelHost?: HTMLElement) {
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
    this.tier = tierFrom(new URLSearchParams(window.location.search).get("q"), detectTier(this.gl));
    this.ratio = densityOf(this.tier, this.screen);
    this.adjust = new Pace(this.ratio);
    this.terrain = data.terrain;
    this.uplift = data.uplift;
    this.eased = this.goal();
    this.drawer = createDrawer(this.gl);
    const e = this.engine = createEngine(this.gl, this.tier, NOTO_SEA);
    // 地面の日陰は、高さの画像から別に求める（ground.ts）。影の画像は使わないので、どこも影の外になる置き方にしておく
    e.sun.castShadow = false;
    e.sun.shadow.matrix.makeScale(0, 0, 0).setPosition(-1, -1, -1);
    this.ground = createGround(data, this.tier, this.drawer, e.air, this.tier !== "low" || this.gl.extensions.has("EXT_color_buffer_float"));
    this.ground.setPixel(this.ratio);
    const image = (bytes: Uint8Array, size: number, format: THREE.PixelFormat) => new THREE.DataTexture(bytes as Uint8Array<ArrayBuffer>, size, size, format);
    this.field = [image(data.sea, SEA.near, THREE.RGBAFormat), image(data.seaFar, SEA.far, THREE.RGFormat)];
    this.rig = new CameraRig(canvas, this.home, 1900, (x, z) => this.heightAt(x, z));
    this.rig.controls.maxDistance = 9000;
    this.scene.add(e.backdrop, e.sea, e.sun, e.sun.target, e.ambient);

    if (labelHost) {
      Object.assign(this.labels.domElement.style, { position: "absolute", inset: "0", pointerEvents: "none" });
      this.labels.domElement.className = "labels";
      labelHost.append(this.labels.domElement);
      this.aim = new Aim(labelHost);
      const { x, z } = sceneAt(this.terrain, PORT.lon, PORT.lat);
      this.addLabel("zlabel", PORT.name, x, 24, z);
    }
    this.applyWeather();
    this.unblock = blockDoubleTouch(canvas);
    canvas.addEventListener("pointerdown", this.handleDown);
    canvas.addEventListener("pointerup", this.handleUp);
    canvas.addEventListener("pointermove", this.handleMove);
    canvas.addEventListener("pointerleave", this.handleLeave);
    canvas.addEventListener("wheel", this.handleWheel, { passive: true });
    canvas.addEventListener("keydown", this.handleKey);
    canvas.addEventListener("webglcontextlost", this.handleLost);
    canvas.addEventListener("webglcontextrestored", this.handleRestored);
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(canvas);
    this.resize();
    this.timer.connect(document);
    this.gl.setAnimationLoop((time) => this.frame(time));
    void this.load();
  }

  private async load() {
    try {
      const loading = loadPhotos(this.tier, Math.min(this.tier === "high" ? 16 : 4, this.gl.capabilities.getMaxAnisotropy()));
      loading.catch(() => {});                                              // 下で待つ前に失敗しても、未処理の例外にしない
      // 波の寄せ方の計算は重いので、ほかの準備と続けて行わず、画面が固まる時間を分ける
      await new Promise((done) => setTimeout(done));
      if (!this.disposed) this.engine.setSite({ field: this.field[0], far: this.field[1], depth: this.ground.texture, depthRect: this.ground.rect, half: SEA.half, moving: true });
      const photos = await loading;
      if (this.disposed) { Object.values(photos).forEach((t: THREE.Texture) => t.dispose()); return; }
      this.ground.setPhotos(photos);
      this.scene.add(this.ground.object);
      this.ready = this.dirty = true;
      this.onReady();
    } catch (e) {
      if (!this.disposed) this.onError(e);
    }
  }

  // ---- React から呼ぶ ----

  update(next: UpliftOptions) {
    const { dark } = this.opts;
    this.opts = next;
    if (next.dark !== dark) this.applyWeather();
    this.dirty = true;
  }

  /** 測深で海底を置き換えた地形にする。使った点は、海面の印で示す */
  setTerrain(terrain: Terrain, soundings: readonly Sounding[]) {
    this.terrain = terrain;
    this.ground.setTerrain(terrain);
    this.setMarks(soundings);
  }
  private setMarks(soundings: readonly Sounding[]) {
    if (this.marks) { this.scene.remove(this.marks); this.marks.geometry.dispose(); this.marks.material.dispose(); this.marks = null; }
    if (soundings.length) {
      const points = soundings.flatMap(({ lon, lat }) => { const { x, z } = sceneAt(this.terrain, lon, lat); return [x, 1, z]; });
      this.marks = new THREE.Points(new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(points, 3)),
        new THREE.PointsMaterial({ color: paintFor(threeColor(U.measured)), size: 7, sizeAttenuation: false, depthTest: false, transparent: true }));
      this.marks.renderOrder = 3;
      this.scene.add(this.marks);
    }
    this.dirty = true;
  }

  setMaxFps(fps: number) { this.minFrameMs = fps > 0 ? 1000 / fps : 0; }

  /** 画面の上に重ねた板の幅と高さ（px）。隠れていない所の真ん中に、見ている所が来るようにする */
  setInsets(insets: Insets) { this.rig.setInsets(insets); this.aim?.place(this.rig.centre); this.dirty = true; }
  resetCamera() { this.rig.go(this.home); this.dirty = true; }
  zoomBy(scale: number, ms: number) { this.rig.zoom(scale, ms, "inOut"); this.dirty = true; }

  /** 断面の線を引く。b がまだ無ければ、始点の印だけを出す */
  setSection(a: Spot | null, b: Spot | null) {
    if (this.section) { this.scene.remove(this.section); this.section.geometry.dispose(); this.section.material.dispose(); this.section = null; }
    for (const end of this.ends) { end.element.remove(); this.scene.remove(end); }
    this.cut = [a, b];
    this.ends = this.cut.flatMap((p, i) => p ? [this.addLabel("slabel", "AB"[i], p.x, 0, p.z)] : []);
    if (a && b) {
      this.section = new Line2(new LineGeometry(), new LineMaterial({ color: paintFor(threeColor(U.section)), linewidth: 3, depthTest: false, transparent: true }));
      this.section.renderOrder = 4;
      this.section.frustumCulled = false;
      this.scene.add(this.section);
    }
    this.liftSection();
    this.dirty = true;
  }

  // ---- 内部 ----

  /** 断面の線と両端の札を、いま描いている地面の高さに合わせる。強調を変えて地面がなめらかに動く間も、付いていく */
  private liftSection() {
    const [a, b] = this.cut, over = (x: number, z: number) => Math.max(this.heightAt(x, z), 0) + 2;
    for (const { position: p } of this.ends) p.y = over(p.x, p.z);
    if (!this.section || !a || !b) return;
    const steps = Math.min(400, Math.max(2, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 5))), points: number[] = [];
    for (let s = 0; s <= steps; s++) {
      const x = a.x + (b.x - a.x) * s / steps, z = a.z + (b.z - a.z) * s / steps;
      points.push(x, over(x, z), z);
    }
    this.section.geometry.dispose();
    this.section.geometry = new LineGeometry().setPositions(points);
  }

  private get home() { return this.canvas.clientWidth < this.canvas.clientHeight ? HOME_TALL : HOME; }
  private get rise() { return this.opts.t * this.opts.slip; }
  private goal(): Eased { const { exag, upExag, color } = this.opts; return { exag, upExag, mode: color === "uplift" ? 1 : 0 }; }

  private addLabel(className: string, text: string, x: number, y: number, z: number) {
    const element = document.createElement("div");
    element.className = className;
    element.textContent = text;
    const label = new CSS2DObject(element);
    label.position.set(x, y, z);
    this.scene.add(label);
    return label;
  }

  /** 描いてある地面の高さ（強調込み）。格子の範囲の外は 0 */
  private heightAt(x: number, z: number) {
    const at = spotAt(this.terrain, this.uplift, x, z);
    if (!at) return 0;
    const up = at.uplift * this.rise, after = at.before + up;
    return this.eased.exag * (after + (this.eased.upExag - 1) * up * THREE.MathUtils.clamp(after / Math.max(up, 0.001), 0, 1));
  }

  private applyWeather() {
    this.engine.setWeather(this.opts.dark ? DUSK : DAY);
    this.scene.environment = this.engine.environment;
    this.dirty = true;
  }

  /** 値を目標へ近づけて、地面と海に渡す。まだ動いていれば true */
  private ease(dt: number) {
    const k = this.reduce.matches ? 1 : 1 - Math.exp(-dt * 7), goal = this.goal(), { eased } = this, was = { ...eased };
    let moving = false;
    for (const key of Object.keys(goal) as (keyof Eased)[]) {
      if (Math.abs(goal[key] - eased[key]) < 0.002) eased[key] = goal[key];
      else { eased[key] += (goal[key] - eased[key]) * k; moving = true; }
    }
    if (eased.exag !== was.exag || eased.upExag !== was.upExag) this.liftSection();
    if (!moving && !this.dirty) return false;
    const { t, water, coast, dark } = this.opts, { rise } = this, { exag, upExag, mode } = eased;
    this.ground.set({ rise, exag, upExag, photo: t, mode, coast, water });
    this.engine.setSea({ visible: water, clarity: mode, exag, rise });
    this.engine.setGrade((1 - mode) * (dark ? 0.6 : 0.85));
    this.engine.setBloom(1 - mode);
    return moving;
  }

  /** 日陰は、日差しと地面の形が変わったときだけ描き直す */
  private shade() {
    const { exag, upExag } = this.eased, key = [this.opts.dark, exag.toFixed(1), ((upExag - 1) * this.rise).toFixed(1)].join();
    if (key === this.shadedFor) return;
    this.shadedFor = key;
    this.ground.shade(this.engine.uniforms.uSunDir.value);
  }

  /** 画面の点の下の地点。海面が出ているときは海面の上の位置、隠しているときは海底の位置 */
  private pick(e: { clientX: number; clientY: number }): Spot | null {
    const r = this.canvas.getBoundingClientRect(), p = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2);
    this.raycaster.setFromCamera(p, this.rig.camera);
    const { origin, direction } = this.raycaster.ray, at = new THREE.Vector3(), level = this.opts.water ? 0 : -Infinity;
    // 光の線を、地面に当たるまで進める。遠いほど歩幅を大きくし、当たったら1つ前との間を二分して詰める
    const under = (d: number) => { at.copy(origin).addScaledVector(direction, d); return at.y <= Math.max(this.heightAt(at.x, at.z), level); };
    let near = 0;
    for (let d = 2; d < 20000; near = d, d += Math.max(3, d * 0.006)) {
      if (!under(d)) continue;
      let far = d;
      for (let i = 0; i < 8; i++) { const mid = (near + far) / 2; if (under(mid)) far = mid; else near = mid; }
      under(far);
      return spotAt(this.terrain, this.uplift, at.x, at.z);
    }
    return null;
  }

  private touch() { this.lastInput = performance.now(); this.dirty = true; }
  private handleDown = (e: PointerEvent) => { this.down = e.isPrimary ? { x: e.clientX, y: e.clientY } : { x: NaN, y: NaN }; this.rig.cancel(); this.touch(); };
  private handleUp = (e: PointerEvent) => {
    // ドラッグ（回転）と、2本指の拡大は、選択にしない。指は押すだけでも少しずれるので、広めに見る
    if (!(Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) <= (e.pointerType === "touch" ? 10 : 4)) || e.button !== 0) return;
    const p = this.pick(e);
    if (p) this.onPick(p);
  };
  private handleMove = (e: PointerEvent) => { this.touch(); if (!e.buttons) this.hover = e; };
  private handleLeave = () => { this.hover = null; this.onHover(null); };
  private handleWheel = () => { this.rig.cancel(); this.touch(); };
  private handleKey = (e: KeyboardEvent) => {
    this.touch();
    if (e.key.startsWith("Arrow")) this.rig.cancel(); // Ctrlと矢印では、向きが変わる
    if (e.ctrlKey || e.metaKey || e.altKey) return; // ブラウザの拡大・縮小などのキー
    if (e.key === "+" || e.key === "=" || e.key === ";") this.zoomBy(0.8, 250);
    else if (e.key === "-") this.zoomBy(1.25, 250);
    else if (e.key === "Enter" && !e.repeat) {
      const r = this.canvas.getBoundingClientRect(), c = this.rig.centre, p = this.pick({ clientX: r.left + c.x, clientY: r.top + c.y });
      this.onHover(p);
      if (p) this.onPick(p);
    }
  };
  private handleLost = (e: Event) => { e.preventDefault(); }; // 復帰を許す
  private handleRestored = () => { this.engine.restore(); this.shadedFor = ""; this.dirty = true; };

  private resize() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!w || !h) return;
    this.w = w;
    this.h = h;
    this.engine.setSize(w, h, this.ratio);
    this.labels.setSize(w, h);
    this.rig.setSize(w, h);
    this.aim?.place(this.rig.centre);
    this.dirty = true;
  }
  private setRatio(ratio: number) {
    if (ratio === this.ratio) return;
    this.ratio = ratio;
    this.engine.setSize(this.w, this.h, ratio);
    this.ground.setPixel(ratio);
  }
  /** 描くのが追いつかない端末では、画素の細かさを下げる。下げても速くならなければ元に戻す（端末が描く回数を抑えているとき） */
  private pace(ms: number) {
    if (this.tier === "low" || this.minFrameMs || ms > 400) return;
    if (this.adjust.push(ms)) this.setRatio(this.adjust.ratio);
  }

  /** 密度の違うモニターへ窓を移すか、ページを拡大・縮小したときに、細かさを決め直す。前のモニターで測った重さは当てはまらないので、測り直す */
  private follow() {
    if (window.devicePixelRatio === this.screen) return;
    this.screen = window.devicePixelRatio;
    if (this.tier === "low") return; // 画面によらず、決まった細かさで描く
    this.ratio = densityOf(this.tier, this.screen);
    this.adjust = new Pace(this.ratio);
    this.ground.setPixel(this.ratio);
    this.resize();
  }

  private frame(time: number) {
    if (this.disposed || !this.ready || !this.w) return;                  // 写真がそろうまでは、何も描かない
    this.follow();
    const now = performance.now(), low = this.tier === "low", still = low || this.reduce.matches;
    // 触っていない間は描く回数を減らす。GPU の無い環境では、変わったときだけ描く（PortScene と同じ）
    const busy = this.dirty || (!low && now - this.lastInput < 1200), since = now - this.lastDraw;
    if (since < Math.max(this.minFrameMs, busy ? 0 : 30) - 3) return;
    this.lastDraw = now;
    this.timer.update(time);
    const dt = Math.min(0.1, this.timer.getDelta()), pointed = this.hover;
    if (pointed) { this.hover = null; this.onHover(this.pick(pointed)); }
    const easing = this.ease(dt), moved = this.rig.update(dt, now), changing = busy || easing || moved;
    if (low) {
      // 動いている間は粗く描いて操作に追いつき、止まったら1回だけ細かく描き直す
      if (!changing && this.sharp) return;
      this.sharp = !changing;
      this.setRatio(changing ? 0.5 : 1);
    } else if (still && !changing) return;
    if (!still) this.clock += dt;
    this.dirty = easing || moved;
    this.engine.update(this.clock, dt, this.rig.camera);
    this.shade();
    this.engine.render(this.scene, this.rig.camera);
    this.labels.render(this.scene, this.rig.camera);
    if (busy) this.pace(since);
  }

  dispose() {
    this.disposed = true;
    this.gl.setAnimationLoop(null);
    this.timer.dispose();
    this.observer.disconnect();
    const c = this.canvas;
    c.removeEventListener("pointerdown", this.handleDown);
    c.removeEventListener("pointerup", this.handleUp);
    c.removeEventListener("pointermove", this.handleMove);
    c.removeEventListener("pointerleave", this.handleLeave);
    c.removeEventListener("wheel", this.handleWheel);
    c.removeEventListener("keydown", this.handleKey);
    c.removeEventListener("webglcontextlost", this.handleLost);
    c.removeEventListener("webglcontextrestored", this.handleRestored);
    this.unblock();
    this.setSection(null, null);
    this.setMarks([]);
    this.rig.dispose();
    this.labels.domElement.remove();
    this.aim?.dispose();
    this.ground.dispose();
    this.field.forEach((t) => t.dispose());
    this.drawer.dispose();
    this.engine.dispose();
    this.gl.dispose();
  }
}
