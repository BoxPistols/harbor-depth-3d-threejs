// 第4章 陰影、第7章 操作、第9章 性能：3Dの側の持ち物をまとめたクラス。
// Reactからは「作る（constructor）・値を渡す（update）・捨てる（dispose）」と、
// 断面の始点・終点を渡す（setSection）だけを呼ぶ
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { CSS2DRenderer } from "three/examples/jsm/renderers/CSS2DRenderer.js";
import { MAX_DEPTH, SIZE as SIZE_UNITS, depthAt, gridToWorld, heightOf, makeHarborDepth, sampleProfile, worldToGrid, type ProfilePoint } from "./depth";
import { buildTerrainGeometry, depthColor, type ColorFn } from "./terrain";
import { mark, scene as SCENE } from "../design/tokens";
import { themeColor, threeColor } from "../design/three";
import { Overlays, type ZoneView } from "./overlays";
import { ZONES, applySediment, zoneAt } from "../domain/zones";
import type { Boat } from "../domain/boats";
import { buildHarbor } from "./harbor";
import { ArtLayer, type ArtMode } from "./art";
import { stopInertia } from "./controls";
import { Cinematic } from "./cinematic";
import { buildSurroundGeometry, buildSurveyBound, surroundBox } from "./surround";
import { BOATS } from "../domain/boats";
import { makeLightRays, makeMarineSnow, makeWaterSurface, makeWaterUniforms, patchUnderwater, type WaterUniforms } from "./water";

export interface SeabedOptions {
  /** 格子の一辺の点の数 */
  resolution: number;
  /** 高さの強調（%）。水深1mを何単位の高さにするかの100倍 */
  exag: number;
  shadows: boolean;
  wireframe: boolean;
  water: boolean;
  caustics: boolean;
  dim: boolean;
  dark: boolean;
  /** 水深で色を付けるか。false なら灰色の地形（形と陰影だけを見る） */
  colored: boolean;
  /** 色の意味。depth は水深、need は区画の必要水深との差 */
  colorMode?: "depth" | "need";
  /** 何年後の見込みを表示するか（堆積を反映）。0 は現在 */
  years?: number;
  /** 水中を漂う粒（マリンスノー） */
  snow?: boolean;
  /** 水面から差し込む光の筋 */
  rays?: boolean;
  /** 測深の範囲の外に、海岸と沖を続けて描く（業務の画面）。見た目だけで、判定には使わない */
  surround?: boolean;
}

/** 航跡の再生の状態。t は航海の距離の割合（0〜1） */
export interface TrackState { t: number; playing: boolean }

/** 必要水深との差で色を付ける。区画の外と漁場は、水深の色を薄くして背景にする */
const needSet = (t: "light" | "dark") => ({ short: threeColor(mark.danger[t]), near: threeColor(mark.caution[t]), safe: threeColor(mark.safe[t]) });
const NEED = { light: needSet("light"), dark: needSet("dark") };
const GRAY = threeColor(SCENE.unknown);
const SECTION_LINE = threeColor(SCENE.sectionLine);
const FLOOR_PLAIN = threeColor(SCENE.floorPlain);
/** 頂点色をそのまま出すときのマテリアルの色（掛け算しても変わらない白） */
const NO_TINT = new THREE.Color(1, 1, 1);
/** テーマごとの色で塗る関数を返す。凡例の色見本（--danger-mark など）と同じ値になる */
export const needColor = (dark: boolean): ColorFn => {
  const need = dark ? NEED.dark : NEED.light;
  return (d, nx, nz, c) => {
    const z = zoneAt(nx, nz);
    if (Number.isNaN(d) || !z || z.need === null) return depthColor(d, c).lerp(GRAY, 0.6);
    const diff = d - z.need;
    return c.copy(diff < 0 ? need.short : diff < 1 ? need.near : need.safe);
  };
};

export interface SeabedStats {
  /** 計測した条件。画面の選択ではなく、この値で記録する */
  resolution: number;
  shadows: boolean;
  water: boolean;
  fps: number;
  frameMs: number;
  calls: number;
  triangles: number;
  geometries: number;
  textures: number;
}

export interface PickResult {
  x: number;
  z: number;
  /** 水深（m）。陸はNaN */
  depth: number;
}

/** 航跡を最初から最後まで再生する秒数 */
const TRACK_SECONDS = 14;
const HOME = new THREE.Vector3(6, 7, -9);
const TARGET = new THREE.Vector3(0, -0.8, 0);

export class SeabedScene {
  onStats: (s: SeabedStats) => void = () => {};
  onPick: (p: PickResult | null) => void = () => {};
  onHover: (p: PickResult | null) => void = () => {};
  /** 航跡の再生位置が変わったとき（再生中は約0.1秒ごと） */
  onTrack: (s: TrackState) => void = () => {};
  /** カメラの向き（度。北＝-z を0、時計回り）が1度以上変わったとき */
  onHeading: (deg: number) => void = () => {};
  /** 測深のスキャンと航跡の重なりで、音波を出すたびに呼ぶ。船の真下の水深（m）、区画の必要水深より浅いか、左右の位置（-1〜1） */
  onSonar: (depth: number, short: boolean, pan: number) => void = () => {};
  private heading = NaN;

  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(45, 1, 0.05, 200);
  private controls: OrbitControls;
  private sun = new THREE.DirectionalLight(threeColor(SCENE.sunLight), 2.4);
  private uniforms: WaterUniforms = makeWaterUniforms();
  private floorMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 });
  private terrain: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial> | null = null;
  private water: ReturnType<typeof makeWaterSurface>;
  /** 測深の範囲の外の地形と、範囲を示す線。surroundを使うときだけ作る */
  private surround: THREE.Group | null = null;
  private surroundMat: THREE.MeshStandardMaterial | null = null;
  private boundMat: THREE.LineBasicMaterial | null = null;
  private snow = makeMarineSnow(this.uniforms);
  private rays: ReturnType<typeof makeLightRays>;
  private track: TrackState & { notified: number } = { t: 1, playing: false, notified: 0 };
  private fog = new THREE.FogExp2(threeColor(SCENE.fog), 0.3);
  private section = new THREE.Group();
  /** 海底の下の方眼（座標系があることを示す。DESIGN.md の6） */
  private floorGrid = new THREE.GridHelper(30, 60, threeColor(SCENE.floorGrid), threeColor(SCENE.floorGrid));
  /** 防波堤・灯台・漁船・建物（見た目だけ。判定には使わない） */
  private harbor = buildHarbor();
  private depth: Float32Array = new Float32Array(0);
  private opts: SeabedOptions;
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private resizeObserver: ResizeObserver;
  /** 水面と光の模様を動かす時刻。Timer は毎フレーム update() を呼んで進める（THREE.Clock の後継） */
  private timer = new THREE.Timer();
  private frames = 0;
  /** 描画の間隔の下限（ミリ秒）。0 なら毎コマ描く。setMaxFps で決める */
  private minFrameMs = 0;
  private lastDraw = -Infinity;
  private acc = 0;
  private last = performance.now();
  private down = { x: 0, y: 0 };
  private disposed = false;
  private labelRenderer: CSS2DRenderer | null = null;
  private overlays = new Overlays(() => ({ depth: this.depth, n: this.opts.resolution, exag: this.opts.exag }));
  private overlayArgs: Parameters<Overlays["set"]> | null = null;
  /** カメラを目標へ動かしている途中の状態 */
  /** 作品の表現（展示会モード）。進み具合は0〜1、secondsは始めから終わりまでの秒数 */
  private art: ArtLayer;
  /** 展示会モードの仕上げ（後処理）。使うときに初めて作る */
  private cinematic: Cinematic | null = null;
  private cinematicOn = false;
  private artState = { mode: "none" as ArtMode, p: 0, seconds: 1, lastPing: 0, turn: 0 };
  /** カメラの移動。easeは終わりに向けてゆっくり（out）か、始めと終わりをゆっくり（inOut） */
  private tween: { p0: THREE.Vector3; t0: THREE.Vector3; p1: THREE.Vector3; t1: THREE.Vector3; start: number; ms: number; ease?: "out" | "inOut" } | null = null;

  set onSelectZone(fn: (id: string) => void) { this.overlays.onSelectZone = fn; }

  /** labelHost を渡すと、区画の名札をHTMLで重ねる（業務画面で使う） */
  constructor(private canvas: HTMLCanvasElement, opts: SeabedOptions, labelHost?: HTMLElement) {
    this.opts = opts;
    // WebGLが使えない環境では、ここで例外になる。呼ぶ側（hook）で受けて代わりの表示にする
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    // r187 で PCFSoftShadowMap は廃止。PCFShadowMap が縁をやわらかく描く方式になったので、見た目はほぼ同じ
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.camera.position.copy(HOME);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.target.copy(TARGET);
    this.controls.enableDamping = true;
    this.controls.maxPolarAngle = Math.PI * 0.49 + 0.4; // 水中へ少し潜れる
    this.controls.minDistance = 1.5;
    this.controls.maxDistance = 30;

    this.scene.add(new THREE.HemisphereLight(threeColor(SCENE.skyLight), threeColor(SCENE.groundLight), 1.3));
    this.sun.position.set(-6, 7, 3);
    // 影を描く範囲を地形に合わせて絞る。広すぎると影がぼやけ、狭すぎると欠ける
    Object.assign(this.sun.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 1, far: 24 });
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.02;
    this.scene.add(this.sun);

    patchUnderwater(this.floorMat, this.uniforms);
    this.snow.material.uniforms.uPixel.value = this.renderer.getPixelRatio() * 2;
    // 光の筋は、水深5mより深い開けた水の上にだけ置く（陸の形は格子の細かさによらないので、粗い格子で見る）
    const mask = makeHarborDepth(64);
    this.rays = makeLightRays(this.uniforms, 16, (x, z) => {
      const { gx, gz } = worldToGrid(x, z, 64);
      return depthAt(mask, 64, gx, gz) > 5;
    });
    const gm = this.floorGrid.material as THREE.LineBasicMaterial;
    gm.transparent = true;
    gm.opacity = 0.16;
    gm.depthWrite = false;
    this.art = new ArtLayer(this.renderer.getPixelRatio());
    this.scene.add(this.art.group);
    this.water = makeWaterSurface(this.uniforms, opts.surround ? surroundBox() : undefined);
    this.scene.add(this.water, this.snow, this.rays, this.section, this.overlays.group, this.floorGrid, this.harbor);
    if (labelHost) {
      this.labelRenderer = new CSS2DRenderer();
      Object.assign(this.labelRenderer.domElement.style, { position: "absolute", inset: "0", pointerEvents: "none" });
      this.labelRenderer.domElement.className = "labels";
      labelHost.append(this.labelRenderer.domElement);
    }

    this.buildTerrain();
    this.applyAll();

    canvas.addEventListener("pointerdown", this.handleDown);
    canvas.addEventListener("pointerup", this.handleUp);
    canvas.addEventListener("pointermove", this.handleMove);
    canvas.addEventListener("pointerleave", this.handleLeave);
    canvas.addEventListener("webglcontextlost", this.handleLost);
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas);
    this.resize();
    // 別のタブに切り替えている間は時刻を進めず、戻ったときに水面が飛ばないようにする
    this.timer.connect(document);
    this.renderer.setAnimationLoop((time) => this.frame(time));
  }

  /** Reactの状態が変わったときに呼ぶ。形が変わる値だけ作り直し、それ以外は値を差し替える */
  update(next: SeabedOptions) {
    const prev = this.opts;
    this.opts = next;
    if (!!next.surround !== !!prev.surround) {
      // 水面は広さが変わるので作り直す
      this.scene.remove(this.water);
      this.water.geometry.dispose();
      this.water.material.dispose();
      this.water = makeWaterSurface(this.uniforms, next.surround ? surroundBox() : undefined);
      this.scene.add(this.water);
    }
    if (next.resolution !== prev.resolution || next.exag !== prev.exag || next.years !== prev.years || next.colorMode !== prev.colorMode || !!next.surround !== !!prev.surround) {
      this.buildTerrain();
      this.section.clear(); // 古い高さの断面線は捨てる（形は呼ぶ側が渡し直す）
      if (this.overlayArgs) this.overlays.set(...this.overlayArgs); // 区画の面も新しい高さに沿わせ直す
    } else if (next.colorMode === "need" && next.dark !== prev.dark) {
      // 必要水深との差の色はテーマで変わる。形は同じなので、地形だけ塗り直す（断面線は残す）
      this.buildTerrain();
    }
    this.applyAll(prev);
    if (next.dark !== prev.dark && this.art.active) {
      // 展示会モードの作品の色（海岸線・音波の扇・航跡）もテーマで変わる
      this.art.setMode(this.artState.mode, this.depth, next.resolution, next.exag, BOATS, next.dark);
      this.art.setProgress(this.artState.p); // setMode は進み具合を0に戻すので、今の位置に戻す
    }
    this.resetCounters(); // 前の条件の数値を混ぜない
  }

  /**
   * 1秒に描く回数の上限を決める。0 なら上限なし（毎コマ描く）。
   * ソフトウェア描画のe2eで、3Dの見た目を確かめないテストがCPUを描画に取られないようにするために使う
   */
  setMaxFps(fps: number) {
    this.minFrameMs = fps > 0 ? 1000 / fps : 0;
  }

  /** カメラを最初の位置へ戻す */
  resetCamera() {
    this.setView(HOME.toArray(), TARGET.toArray());
  }

  /** カメラを指定の位置と注視点に置く（ガイドの各段階で見せたい角度に合わせる） */
  setView(position: [number, number, number], target: [number, number, number]) {
    this.tween = null;
    stopInertia(this.controls);
    this.camera.position.set(...position);
    this.controls.target.set(...target);
    this.controls.update();
  }

  /** 区画を選んだときなどに、カメラを滑らかに寄せる。動きを減らす設定なら一度に移す */
  flyTo(x: number, z: number, distance = 4.5) {
    const t1 = new THREE.Vector3(x, -0.5, z);
    const p1 = new THREE.Vector3(x + distance * 0.45, distance * 0.75, z - distance * 0.8);
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      this.setView(p1.toArray() as [number, number, number], t1.toArray() as [number, number, number]);
      return;
    }
    this.tween = { p0: this.camera.position.clone(), t0: this.controls.target.clone(), p1, t1, start: performance.now(), ms: 600 };
  }

  /** 航跡を再生する／止める。終わりまで再生していたら、最初から */
  playTracks(playing: boolean) {
    if (playing && this.track.t >= 1) this.track.t = 0;
    this.track.playing = playing;
    this.overlays.setProgress(this.track.t);
    this.emitTrack();
  }

  /** 航跡の再生位置を決める（つまみを動かしたとき）。再生は止める */
  setTrackProgress(t: number) {
    this.track.t = Math.min(1, Math.max(0, t));
    this.track.playing = false;
    this.overlays.setProgress(this.track.t);
    this.emitTrack();
  }

  /** 注視点のまわりをゆっくり回す（展示会モード）。動きを減らす設定なら回さない */
  setAutoRotate(on: boolean) {
    this.controls.autoRotate = on && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.controls.autoRotateSpeed = 0.7;
  }

  /**
   * 作品の表現に切り替える（展示会モード）。scanは測深のスキャン、exposureは航跡の長時間露光、noneで業務の表示に戻す。
   * 表現の間は、面の地形・水面・港の構造物を隠し、点と線だけにする。動きを減らす設定なら、終わりの姿を一度に出す
   */
  setArt(mode: ArtMode, seconds = 16) {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.artState = { mode, p: reduce ? 1 : 0, seconds, lastPing: 0, turn: 0 };
    this.art.setMode(mode, this.depth, this.opts.resolution, this.opts.exag, BOATS, this.opts.dark);
    if (mode !== "none") this.art.setProgress(this.artState.p);
    this.applyAll(this.opts);
  }

  /** 展示会モードの仕上げ（ブルーム・周辺減光）を使うか。業務の画面と技術ガイドでは使わない */
  setCinematic(on: boolean) {
    this.cinematicOn = on;
    if (on && !this.cinematic) {
      this.cinematic = new Cinematic(this.renderer, this.scene, this.camera);
      this.resize();
    }
    this.cinematic?.setTheme(this.opts.dark);
  }

  /**
   * 今のカメラから、注視点へ向けてゆっくり寄る（展示会モード）。scaleは注視点までの距離の倍率（0.8なら2割寄る）。
   * 動きを減らす設定なら動かさない
   */
  glide(scale: number, ms: number) {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = this.controls.target.clone();
    const p1 = t.clone().add(this.camera.position.clone().sub(t).multiplyScalar(scale));
    this.tween = { p0: this.camera.position.clone(), t0: t.clone(), p1, t1: t, start: performance.now(), ms, ease: "inOut" };
  }

  /** 区画と航跡を重ねる。visible=false で消す */
  setOverlays(views: ZoneView[], boats: Boat[], selectedZone: string | null, selectedBoat: string | null, visible = true) {
    this.overlayArgs = [views, boats, selectedZone, selectedBoat, visible];
    this.overlays.set(views, boats, selectedZone, selectedBoat, visible);
  }

  /** 断面の2点を描き、断面の値を返す。nullを渡すと消す */
  setSection(a: { x: number; z: number } | null, b: { x: number; z: number } | null): ProfilePoint[] {
    this.disposeGroup(this.section);
    if (!a) return [];
    const marker = (p: { x: number; z: number }, color: THREE.Color) => {
      const { gx, gz } = worldToGrid(p.x, p.z, this.opts.resolution);
      const y = heightOf(depthAt(this.depth, this.opts.resolution, gx, gz), this.opts.exag);
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.05, 16, 12), new THREE.MeshBasicMaterial({ color }));
      m.position.set(p.x, y + 0.08, p.z);
      this.section.add(m);
    };
    marker(a, SECTION_LINE);
    if (!b) return [];
    marker(b, SECTION_LINE);
    const profile = sampleProfile(this.depth, this.opts.resolution, a, b, 160);
    const pts = profile.map((p) => new THREE.Vector3(p.x, heightOf(p.depth, this.opts.exag) + 0.03, p.z));
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: SECTION_LINE }));
    line.renderOrder = 2;
    this.section.add(line);
    return profile;
  }

  /** 使い終わったら必ず呼ぶ。描画ループ・イベント・GPUのメモリを片付ける */
  dispose() {
    this.disposed = true;
    this.renderer.setAnimationLoop(null);
    this.timer.dispose();
    this.resizeObserver.disconnect();
    this.controls.dispose();
    const c = this.canvas;
    c.removeEventListener("pointerdown", this.handleDown);
    c.removeEventListener("pointerup", this.handleUp);
    c.removeEventListener("pointermove", this.handleMove);
    c.removeEventListener("pointerleave", this.handleLeave);
    c.removeEventListener("webglcontextlost", this.handleLost);
    this.overlays.clear();
    this.art.dispose();
    this.labelRenderer?.domElement.remove();
    this.disposeGroup(this.scene);
    this.cinematic?.dispose();
    this.renderer.dispose();
  }

  // ---- ここから内部の処理 ----

  private buildTerrain() {
    if (this.terrain) {
      this.scene.remove(this.terrain);
      this.terrain.geometry.dispose(); // 古い形はGPUから消す。忘れると解像度を変えるたびにメモリが増える
    }
    const n = this.opts.resolution;
    this.depth = applySediment(makeHarborDepth(n), n, this.opts.years ?? 0, ZONES);
    const colorFn = this.opts.colorMode === "need" ? needColor(this.opts.dark) : undefined;
    this.terrain = new THREE.Mesh(buildTerrainGeometry(this.depth, n, this.opts.exag, colorFn), this.floorMat);
    this.terrain.castShadow = this.terrain.receiveShadow = true;
    this.terrain.visible = !this.art?.active;
    this.scene.add(this.terrain);
    this.uniforms.uMaxY.value = heightOf(MAX_DEPTH, this.opts.exag);
    this.floorGrid.position.y = heightOf(MAX_DEPTH, this.opts.exag) - 0.15;
    this.buildSurround();
  }

  /** 測深の範囲の外の地形を作り直す。高さの強調と色の意味が変わるたびに、地形と一緒に呼ぶ */
  private buildSurround() {
    if (this.surround) {
      this.scene.remove(this.surround);
      this.surround.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
      this.surround = null;
    }
    if (!this.opts.surround || !this.terrain) return;
    if (!this.surroundMat) {
      // 端を背景へ消すので、頂点の色の不透明度を使う
      this.surroundMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, transparent: true });
      // 測っていない所なので、等深線は引かない
      patchUnderwater(this.surroundMat, this.uniforms, false);
      this.boundMat = new THREE.LineBasicMaterial({ transparent: true, opacity: 0.55 });
    }
    const g = new THREE.Group();
    g.name = "surround";
    const mode = this.opts.colorMode === "need" ? "need" : "depth";
    const land = new THREE.Mesh(buildSurroundGeometry(this.opts.exag, mode, this.terrain.geometry, this.opts.resolution), this.surroundMat);
    land.receiveShadow = true;
    land.renderOrder = -1; // 透明な物の中で最初に描く（水面や区画の面より先）
    const bound = new THREE.LineLoop(buildSurveyBound(), this.boundMat!);
    bound.renderOrder = 2;
    g.add(land, bound);
    g.visible = !this.art?.active && !this.opts.wireframe;
    this.surround = g;
    this.scene.add(g);
  }

  private applyAll(prev?: SeabedOptions) {
    const o = this.opts;
    this.floorMat.wireframe = o.wireframe;
    const art = this.art.active;
    this.harbor.visible = !o.wireframe && !art; // 網目を見る章では、地形の形だけにする
    if (this.terrain) this.terrain.visible = !art;
    if (this.surround) this.surround.visible = !art && !o.wireframe;
    if (this.boundMat) themeColor(SCENE.surveyBound, o.dark, this.boundMat.color);
    if (this.overlays.dark !== o.dark) {
      // 区画と航跡の色はテーマで変わるので、描き直す
      this.overlays.dark = o.dark;
      if (this.overlayArgs) this.overlays.set(...this.overlayArgs);
    }
    if (!prev || prev.colored !== o.colored) {
      // 頂点色はマテリアルの色に掛け算されるので、色を付けるときは白、付けないときは灰色にする
      this.floorMat.vertexColors = o.colored;
      this.floorMat.color.copy(o.colored ? NO_TINT : FLOOR_PLAIN);
      this.floorMat.needsUpdate = true;
    }
    this.water.visible = o.water && !art;
    this.snow.visible = !!o.snow;
    this.rays.visible = !!o.rays;
    this.uniforms.uCaustics.value = o.caustics ? 1 : 0; // uniformの書き換えだけ。シェーダーは作り直さない
    this.uniforms.uDim.value = o.dim ? 1 : 0;
    this.scene.background = themeColor(SCENE.bg, o.dark);
    this.cinematic?.setTheme(o.dark);
    if (!prev || prev.shadows !== o.shadows) {
      this.renderer.shadowMap.enabled = o.shadows;
      this.sun.castShadow = o.shadows;
      // 影の有無はシェーダーの中身が変わるので、作り直す印を付ける（ここだけは重い）
      this.floorMat.needsUpdate = true;
    }
  }

  private resize() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.labelRenderer?.setSize(w, h);
    this.cinematic?.setSize(w, h, this.renderer.getPixelRatio());
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private resetCounters() {
    this.frames = 0;
    this.acc = 0;
    this.last = performance.now();
  }

  private pick(e: PointerEvent): PickResult | null {
    if (!this.terrain) return null;
    const r = this.canvas.getBoundingClientRect();
    this.pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hit = this.raycaster.intersectObject(this.terrain, false)[0];
    if (!hit) return null;
    const n = this.opts.resolution;
    const { gx, gz } = worldToGrid(hit.point.x, hit.point.z, n);
    const snapped = gridToWorld(gx, gz, n);
    return { x: snapped.x, z: snapped.z, depth: depthAt(this.depth, n, gx, gz) };
  }

  private handleDown = (e: PointerEvent) => { this.down = { x: e.clientX, y: e.clientY }; this.tween = null; };
  // ドラッグ（カメラ操作）とクリックを分ける。動きが小さいときだけ地点の指定にする
  private handleUp = (e: PointerEvent) => {
    if (Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) > 4) return;
    this.onPick(this.pick(e));
  };
  private handleMove = (e: PointerEvent) => { if (e.buttons === 0) this.onHover(this.pick(e)); };
  private handleLeave = () => this.onHover(null);
  private handleLost = (e: Event) => { e.preventDefault(); }; // 復帰を許す。復帰後はThree.jsが資源を作り直す

  /** rootの下にある形とマテリアルをGPUから消す */
  private disposeGroup(root: THREE.Object3D) {
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
      else mat?.dispose();
    });
    if (root !== this.scene) root.clear();
  }

  /** 作品の表現を進め、船の真下の水深を一定の間隔で知らせる（音にする） */
  private tickArt(dt: number) {
    const a = this.artState;
    if (a.mode === "none" || a.p >= 1) return;
    a.p = Math.min(1, a.p + dt / a.seconds);
    this.art.setProgress(a.p);
    a.lastPing += dt;
    // スキャンは0.12秒ごと。航跡の重なりは、漁船を順に0.25秒ごと（3隻が同時に鳴ると濁るため）
    if (a.lastPing < (a.mode === "scan" ? 0.12 : 0.25)) return;
    a.lastPing = 0;
    a.turn++;
    const at = a.mode === "scan" ? this.art.surveyAt(a.p) : this.art.boatAt(a.turn % Math.max(1, this.art.boatCount), a.p);
    if (!at) return;
    const { x, z } = at;
    const d = this.art.depthUnder(x, z);
    if (Number.isNaN(d)) return;
    const zone = zoneAt(x / SIZE_UNITS + 0.5, z / SIZE_UNITS + 0.5);
    this.onSonar(d, !!zone && zone.need !== null && d < zone.need, Math.max(-1, Math.min(1, x / (SIZE_UNITS / 2))));
  }

  private emitTrack() {
    this.track.notified = performance.now();
    this.onTrack({ t: this.track.t, playing: this.track.playing });
  }

  /** 方位計のため、カメラの向きが1度以上変わったら知らせる（北＝-z を0、時計回り） */
  private emitHeading() {
    const deg = ((-THREE.MathUtils.radToDeg(this.controls.getAzimuthalAngle()) % 360) + 360) % 360;
    if (Number.isNaN(this.heading) || Math.abs(deg - this.heading) >= 1) { this.heading = deg; this.onHeading(deg); }
  }

  private frame(time?: number) {
    if (this.disposed) return;
    this.emitHeading();
    const t0 = performance.now();
    if (this.minFrameMs && t0 - this.lastDraw < this.minFrameMs) return;
    this.lastDraw = t0;
    this.timer.update(time);
    const dt = Math.min(0.1, this.timer.getDelta()); // タブを離れた直後などに大きく飛ばない
    this.uniforms.uTime.value = this.timer.getElapsed();
    if (this.track.playing) {
      this.track.t = Math.min(1, this.track.t + dt / TRACK_SECONDS);
      if (this.track.t >= 1) this.track.playing = false;
      this.overlays.setProgress(this.track.t);
      // Reactへ毎フレーム渡すと描き直しが多いので、0.1秒ごとと終わったときだけ知らせる
      if (!this.track.playing || t0 - this.track.notified > 100) this.emitTrack();
    }
    this.overlays.tick(this.uniforms.uTime.value, this.track.playing);
    this.tickArt(dt);
    if (this.tween) {
      const tw = this.tween, k = Math.min(1, (performance.now() - tw.start) / tw.ms);
      // out：終わりに向けてゆっくり。inOut：始めと終わりをゆっくり（展示会モードの長い寄り）
      const e = tw.ease === "inOut" ? k * k * (3 - 2 * k) : 1 - (1 - k) ** 3;
      this.camera.position.lerpVectors(tw.p0, tw.p1, e);
      this.controls.target.lerpVectors(tw.t0, tw.t1, e);
      if (k >= 1) this.tween = null;
    }
    this.controls.update(dt);
    // カメラが水中に入ったら霧で霞ませ、粒と光の筋を濃くする
    const under = this.camera.position.y < 0 && this.opts.water;
    this.scene.fog = under ? this.fog : null;
    this.snow.userData.uAlpha.value = under ? 0.85 : 0.35;
    this.rays.userData.uAlpha.value = under ? 0.42 : 0.16;
    if (this.cinematicOn && this.cinematic) this.cinematic.render();
    else this.renderer.render(this.scene, this.camera);
    this.labelRenderer?.render(this.scene, this.camera);
    this.acc += performance.now() - t0;
    this.frames++;
    const now = performance.now();
    if (now - this.last > 500) {
      const info = this.renderer.info;
      this.onStats({
        resolution: this.opts.resolution,
        shadows: this.opts.shadows,
        water: this.opts.water,
        fps: Math.round((this.frames * 1000) / (now - this.last)),
        frameMs: this.acc / this.frames,
        calls: info.render.calls,
        triangles: info.render.triangles,
        geometries: info.memory.geometries,
        textures: info.memory.textures,
      });
      this.resetCounters();
    }
  }
}
