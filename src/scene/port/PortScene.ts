// 福田漁港の業務の3D。実測の海底・陸・建物に、空と海の描画（engine）と、区画・航跡などの重ね合わせ（overlays）を組み合わせる。
// React からは「作る・値を渡す（update）・捨てる（dispose）」と、区画・断面・航跡・視点の指示だけを呼ぶ
import * as THREE from "three";
import { Pace } from "../engine/pace";
import { CSS2DRenderer } from "three/examples/jsm/renderers/CSS2DRenderer.js";
import { depth as DEPTH, mapStyle, mark, scene as SCENE } from "../../design/tokens";
import { themeColor, threeColor } from "../../design/three";
import { blockDoubleTouch } from "../../lib/touch";
import { heightAt, sampleAt, sampleProfile, type ProfilePoint, type Sample, type SeaField } from "../../site/field";
import { loadDrawing, type SiteData } from "../../site/load";
import { cellsIn, edgeDistance, inside } from "../../site/polygon";
import type { Pt } from "../../site/types";
import type { Lens } from "../../site/views";
import { createEngine, densityOf, detectTier, tierFrom, type Engine } from "../engine";
import { Aim } from "../engine/aim";
import { sunDirection } from "../engine/atmosphere";
import { patch } from "../engine/patch";
import { TONE_GLSL, paintFor } from "../engine/tone";
import type { Tier, Weather } from "../engine/types";
import { AROUND_RECT, CORE_RECT, createBasemap, keepMapColors, loadMap, type Basemap, type MapData, type MapLabel } from "./basemap";
import { createBlocks } from "./blocks";
import { createBoats } from "./boats";
import { createBuildings, type Buildings } from "./buildings";
import { CameraRig, type Insets, type View } from "./camera";
import { createLand, decodeLand, type Land } from "./land";
import { loadPhoto } from "./files";
import { createNumbers, soundingsIn, type DepthNumbers } from "./numbers";
import { ORDER, PortOverlays, type Box, type PlaceView, type TrackView, type ZoneView } from "./overlays";
import { createSeabed, MODE, SPACING, type Seabed, type SeabedColor } from "./seabed";
import { createStructures } from "./structures";
import { createSurroundings, type Surroundings } from "./surroundings";
import { createTrees } from "./trees";
import type { ScenePart } from "./types";

export type { View } from "./camera";
export type { PlaceView, TrackView, ZoneView } from "./overlays";

/**
 * 絵を重ねる段階。技術ガイドが、1つずつ足しながら見せるために使う。業務の画面は渡さない（WHOLE の、すべて入った見え方になる）。
 * 新しい描き方は足さず、場面にある物・光・材質の値の、入れる・切るだけを決める
 */
export interface Stages {
  /** 海底に、描いている網の目の線を重ねる */
  mesh: boolean;
  /** 海底の色。false なら、形だけを見せる粘土 */
  bed: boolean;
  /** 陸の写真と、壁や木の色。false なら、陸も粘土 */
  photo: boolean;
  /** 空と海を描かないときの、無地の背景の色。null なら、計算した空と海を描く */
  studio: string | null;
  shadows: boolean;
  /** 波と泡。false なら、港の中と同じさざ波だけの海 */
  waves: boolean;
  /** 水の濁り。false なら、底まで見える、濁りの少ない水 */
  murk: boolean;
  /** 霞と、仕上げの色の調整 */
  finish: boolean;
}
export const WHOLE: Stages = { mesh: false, bed: true, photo: true, studio: null, shadows: true, waves: true, murk: true, finish: true };

export interface PortOptions {
  dark: boolean;
  /** 海の見せ方。real は実際の水、depth は水深の色、need は必要水深との差 */
  color: SeabedColor;
  /** 何年後の見込みか（0 は現在） */
  years: number;
  /** 海底の縦の強調（倍） */
  exag: number;
  contours: boolean;
  zones: boolean;
  tracks: boolean;
  places: boolean;
  /** 陸の下地。空中写真か、地図か */
  base: "photo" | "map";
  /** 水深の数字を海面に並べる */
  soundings: boolean;
  stages?: Stages;
}

/** 描く重さ。数は、1コマの合計（影・波・仕上げの分も含む） */
export interface PortStats {
  tier: Tier;
  /** 描いている画素の密度（CSS の1画素に対する倍率） */
  ratio: number;
  /** 1秒あたりのコマ数。画面の書き換えの速さ（多くは60）が上限になる */
  fps: number;
  /** 1コマの命令を出すのにかかった CPU の時間（ミリ秒）。GPU が描く時間は入らない */
  frameMs: number;
  calls: number;
  triangles: number;
  geometries: number;
  textures: number;
}

/** 航跡の再生の状態。t は航海の距離の割合（0〜1） */
export interface TrackState { t: number; playing: boolean }
export interface PickResult { x: number; z: number; sample: Sample }

/** 航跡を最初から最後まで再生する秒数 */
const TRACK_SECONDS = 26;
/** 昼は、写真に写っている影と同じ向きの太陽。夕方は、暗いテーマで使う */
export const DAY: Weather = { sun: 50, azimuth: 142, cover: 0.28, haze: 0.2, wind: 5.5 };
export const DUSK: Weather = { sun: 6, azimuth: 248, cover: 0.42, haze: 0.42, wind: 4 };

const texture = (data: Uint8Array, cols: number, rows: number, format: THREE.PixelFormat) => {
  const t = new THREE.DataTexture(new Uint8Array(data), cols, rows, format);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
};

/** 3Dに浮かべる地名。道や橋の名前は、地図を出したときに地図の側で見せる */
const PLACES: Partial<Record<MapLabel["kind"], PlaceView["kind"]>> = { sea: "sea", river: "sea", facility: "port", place: "land", park: "land" };
const placesOf = (labels: MapLabel[]): PlaceView[] => labels.filter((l) => PLACES[l.kind] && l.rank <= 2 && (l.kind === "sea" || Math.hypot(l.x, l.z) < 2700))
  .sort((a, b) => a.rank - b.rank).map((l) => ({ name: l.name, x: l.x, z: l.z, kind: PLACES[l.kind]!, y: l.kind === "facility" ? 14 : 3 }));

/** なめらかに目標へ近づける値 */
interface Eased { mode: number; exag: number; years: number; clarity: number; clean: number; contours: number; clay: number; bare: number; mesh: number; waves: number; shadows: number; haze: number; grade: number }
const goalOf = ({ color, exag, years, contours, stages: s = WHOLE }: PortOptions): Eased => ({
  mode: s.bed ? MODE[color] : 0, exag, years, clarity: color === "real" ? 0 : 1, clean: color === "real" && !s.murk ? 1 : 0, contours: contours ? 1 : 0,
  clay: s.bed ? 0 : 1, bare: s.photo ? 0 : 1, mesh: s.mesh ? 1 : 0, waves: s.waves ? 1 : 0, shadows: s.shadows ? 1 : 0, haze: s.finish ? 1 : 0, grade: s.finish && color === "real" ? 1 : 0,
});

export class PortScene {
  onReady: () => void = () => {};
  /** 読み込みの進み（0〜1） */
  onProgress: (k: number) => void = () => {};
  onError: (e: unknown) => void = () => {};
  onPick: (p: PickResult | null) => void = () => {};
  /** 指した所の値。moved が false のときは、同じ所の値が時期の切り替えで変わった */
  onHover: (p: PickResult | null, moved: boolean) => void = () => {};
  onTrack: (s: TrackState) => void = () => {};
  /** 航跡の再生中、先頭の船の魚群探知機が底を測るたびに。水深（m）・必要水深より浅いか・画面の中の左右の位置（−1〜1） */
  onPing: (depth: number, short: boolean, pan: number) => void = () => {};
  /** なくても使える部品を読めなかったとき */
  onNotice: (message: string) => void = () => {};
  /** 街・建物・木などがそろったとき（読めなかった部品があっても呼ぶ） */
  onFurnished: () => void = () => {};
  readonly tier: Tier;

  private gl: THREE.WebGLRenderer;
  private engine: Engine;
  private scene = new THREE.Scene();
  private rig: CameraRig;
  private overlays: PortOverlays;
  private labels: CSS2DRenderer | null = null;
  private aim: Aim | null = null;
  private bed: Seabed | null = null;
  private land: Land | null = null;
  private around: Surroundings | null = null;
  private buildings: Buildings | null = null;
  /** 陸に貼る画像。0 で写真、1 で地図 */
  private mapOn = { value: 0 };
  /** 陸の物を、写真などの色の代わりに粘土の色にする割合 */
  private bare = { value: 0 };
  private photo: THREE.Texture | null = null;
  /** 地図のデータ。地名と、地図の下地に使う。1度だけ読む */
  private mapData: Promise<MapData> | null = null;
  private basemap: Basemap | null = null;
  private numbers: DepthNumbers | null = null;
  /** 写真にしか合わない部品（船・車）。地図のときは隠す */
  private photoOnly: THREE.Object3D[] = [];
  private parts: ScenePart[] = [];
  private textures: THREE.Texture[] = [];
  private timer = new THREE.Timer();
  private abort = new AbortController();
  private observer: ResizeObserver;
  private raycaster = new THREE.Raycaster();
  private track: TrackState & { told: number } = { t: 1, playing: false, told: 0 };
  private zoneViews: ZoneView[] = [];
  private selectedZone: string | null = null;
  private digs: number[] = [];
  private digGoals: number[] = [];
  private eased: Eased;
  private goal: Eased;
  private opts: PortOptions;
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
  /** 重さを測っている間（measure）の、始めと終わりの時刻・描いたコマの数・CPU の時間の合計 */
  private trial: { since: number; until: number; frames: number; cpu: number; done: (s: PortStats) => void } | null = null;
  private down = { x: 0, y: 0 };
  private hover: PointerEvent | null = null;
  /** 指で押した所。離したあとも値と印を残し、時期や強調が変わったら合わせ直す */
  private touched: PickResult | null = null;
  /** 指で押した名札。離したら pointer を null にする */
  private pressed: { zone: string; pointer: number | null; at: number } | null = null;
  private disposed = false;
  private ready = false;
  /** 港のデータはそろったが、まだ1度も描いていない。描き終えてから onReady を呼び、海だけの絵を見せない */
  private unseen = false;
  /** 街・建物・木などの部品も読み終えたか */
  private furnished = false;
  private readonly reduce = window.matchMedia("(prefers-reduced-motion: reduce)");

  /** 区画の名札を押したとき。false を返したら、名札の下の地点を押したものとして扱う */
  onSelectZone: (id: string) => boolean | void = () => {};
  set onHeading(fn: (deg: number) => void) { this.rig.onHeading = fn; }
  set onScale(fn: (metersPerPixel: number) => void) { this.rig.onScale = fn; }

  /** WebGL が使えない環境では、ここで例外になる。呼ぶ側（hook）で受けて代わりの表示にする。tier は、描き込みの段を端末によらず決めるときに渡す */
  constructor(private canvas: HTMLCanvasElement, private data: SiteData, private field: SeaField, opts: PortOptions, home: View, labelHost?: HTMLElement, tier?: Tier) {
    this.opts = opts;
    // 輪郭は仕上げの HDR のバッファでならす（quality.ts の samples）。画面の側でもならすと二重になり、GPU の無い環境では描く時間が約2倍になる
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
    this.gl.shadowMap.type = THREE.PCFShadowMap;
    this.tier = tier ?? tierFrom(new URLSearchParams(window.location.search).get("q"), detectTier(this.gl));
    this.ratio = densityOf(this.tier, this.screen);
    this.adjust = new Pace(this.ratio);
    this.engine = createEngine(this.gl, this.tier);
    this.rig = new CameraRig(canvas, home);
    this.overlays = new PortOverlays((x, z) => heightAt(field, x, z, this.goal.years));
    this.overlays.onPressZone = (id, ev) => this.pressLabel(id, ev);
    this.overlays.onSelectZone = (id, ev) => this.clickLabel(id, ev);
    this.overlays.setDark(opts.dark);
    this.overlays.setVisible({ zones: opts.zones, tracks: opts.tracks, places: opts.places });
    this.goal = goalOf(opts);
    this.eased = { ...this.goal };

    const e = this.engine;
    e.sea.renderOrder = ORDER.sea;
    this.scene.add(e.backdrop, e.sea, e.sun, e.sun.target, e.ambient, this.overlays.group, this.overlays.under);
    this.applyWeather();
    if (labelHost) {
      this.labels = new CSS2DRenderer();
      Object.assign(this.labels.domElement.style, { position: "absolute", inset: "0", pointerEvents: "none" });
      this.labels.domElement.className = "labels";
      labelHost.append(this.labels.domElement);
      this.aim = new Aim(labelHost);
    }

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
    // 別のタブに切り替えている間は時刻を進めず、戻ったときに波が飛ばないようにする
    this.timer.connect(document);
    this.gl.setAnimationLoop((time) => this.frame(time));
    void this.load();
  }

  // ---- 読み込み ----

  private async load() {
    const { signal } = this.abort, { data, tier } = this, base = data.base;
    let done = 0;
    const step = <T>(p: Promise<T>, weight: number) => p.then((v) => { done += weight; if (!this.disposed) this.onProgress(Math.min(1, done)); return v; });
    try {
      const [drawing, photo] = await Promise.all([
        step(loadDrawing(data, { signal }), 0.35),
        step(loadPhoto(base + (tier === "high" ? "photo.webp" : "photo-s.webp"), Math.min(tier === "high" ? 16 : 4, this.gl.capabilities.getMaxAnisotropy())), 0.35),
      ]);
      if (this.disposed) { photo.dispose(); return; }
      this.textures.push(photo);
      this.photo = photo;
      this.land = createLand(decodeLand(drawing.land, data.meta.land), drawing.walls, data.meta.walls.count, photo);
      keepMapColors(this.land.materials[0] as THREE.MeshStandardMaterial, this.mapOn);
      this.plain(this.land);
      this.adopt(this.land.object);
      const bed = this.bed = createSeabed({ meta: data.meta.depth, height: data.height, kind: data.kind }, SPACING[tier], tier !== "low", TONE_GLSL);
      this.engine.air(bed.material);
      bed.object.renderOrder = ORDER.bed;
      this.scene.add(bed.object);
      const { sea, seaFar } = data.meta, field = texture(drawing.sea, sea.cols, sea.rows, THREE.RGBAFormat), far = texture(drawing.seaFar, seaFar.cols, seaFar.rows, THREE.RGFormat);
      this.textures.push(field, far);
      this.engine.setSite({ field, far, depth: bed.texture, depthRect: bed.rect });
      this.addPart(this.plain(createStructures()));
      this.applyStyle();
      this.applyZones();
      this.applyEased();
      this.applySoundings();
      this.applyLand();
      this.ready = true;
      this.onProgress(1);
      this.unseen = true;
      void this.furnish(photo);
    } catch (e) {
      if (!this.disposed) this.onError(e);
    }
  }

  /** 港が見えてから、街・山並み・建物・木などを順に足す。1つ読めなくても、水深の仕事はそのまま続けられる */
  private async furnish(photo: THREE.Texture) {
    const { tier } = this, { base } = this.data;
    const parts: [name: string, load: () => Promise<ScenePart>][] = [
      ["周りの街と山", async () => this.plain(this.around = await createSurroundings(base, tier, { mapOn: this.mapOn, core: photo }))],
      ["建物", async () => this.plain(this.buildings = await createBuildings(base, tier, { photo }), "0.62")],
      ["木", async () => this.plain(await createTrees(base, tier), "0.36, 0.46, 0.33")],
      ["消波ブロック", async () => this.plain(await createBlocks(base, tier), "0.55")],
      ["船と車", async () => {
        const fleet = await createBoats(base, tier);
        if (this.disposed) return fleet;
        this.overlays.setBoatModel(fleet.single);
        this.photoOnly.push(fleet.object);
        return fleet;
      }],
    ];
    // 地名は、読めなくても仕事に差し支えないので、知らせは出さない
    void this.loadMapData().then((m) => { if (!this.disposed) this.setPlaces(placesOf(m.labels)); }, (e) => { if (!this.disposed) console.warn("地名を読み込めませんでした", e); });
    const lost: string[] = [];
    await Promise.all(parts.map(async ([name, load]) => {
      try {
        const part = await load();
        if (this.disposed) { part.dispose(); return; }
        this.addPart(part);
        this.applyLamps();
        this.applyLand();
      } catch (e) {
        if (this.disposed) return;
        console.warn(`${name}を読み込めませんでした`, e);
        lost.push(name);
      }
    }));
    if (this.disposed) return;
    void this.applyBase();
    if (lost.length) this.onNotice(`${lost.join("・")}を読み込めませんでした。水深と区画はそのまま使えます。`);
    this.furnished = true;
    this.dirty = true;
    // 無地の背景から始めたときは、空と海の光で描くシェーダーを先に組み立てておき、章を進めたときに止まらないようにする
    if (this.stages.studio) { this.applyBackdrop(null); this.engine.compile(this.scene, this.rig.camera); this.applyBackdrop(); }
    this.onFurnished();
  }
  /** 写真などの色の代わりに、形だけを見せる粘土の色にできるようにする。color を渡すと、地図の下地のときは、その単色で見せる */
  private plain<P extends { object: THREE.Object3D }>(part: P, color?: string): P {
    const seen = new Set<THREE.Material>(), uClayColor = { value: threeColor(SCENE.clay) };
    part.object.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | undefined;
      if (!m || seen.has(m)) return;
      seen.add(m);
      patch(m, `plain ${color}`, (s) => {
        Object.assign(s.uniforms, { uPlain: this.mapOn, uBare: this.bare, uClayColor });
        s.fragmentShader = s.fragmentShader.replace("void main() {", "uniform float uPlain, uBare; uniform vec3 uClayColor;\nvoid main() {")
          .replace("#include <metalnessmap_fragment>", "diffuseColor.rgb = mix(diffuseColor.rgb, uClayColor, uBare); roughnessFactor = mix(roughnessFactor, .95, uBare);\n#include <metalnessmap_fragment>");
        if (color) s.fragmentShader = s.fragmentShader.replace("#include <roughnessmap_fragment>", `diffuseColor.rgb = mix(diffuseColor.rgb, vec3(${color}), uPlain);\n#include <roughnessmap_fragment>`);
      });
    });
    return part;
  }
  private loadMapData() {
    if (!this.mapData) {
      this.mapData = loadMap(this.data.base, this.abort.signal);
      this.mapData.catch(() => { this.mapData = null; }); // 次に選んだときに、もう一度読む
    }
    return this.mapData;
  }
  /** 陸の下地を、写真か地図にする */
  private async applyBase() {
    if (this.opts.base === "map" && !this.basemap) {
      let map: MapData;
      try {
        map = await this.loadMapData();
      } catch (e) {
        if (!this.disposed) this.onNotice(e instanceof Error ? e.message : "地図を読み込めませんでした。");
        return;
      }
      if (this.disposed) return;
      this.basemap ??= createBasemap(map, this.tier, this.opts.dark ? "dark" : "light", { labels: false });
    }
    this.applyLand();
  }
  /** 陸に貼る画像と、陸の上に出す物を、いまの選択に合わせる */
  private applyLand() {
    const { photo, land, basemap } = this, theme = this.opts.dark ? "dark" : "light", on = this.opts.base === "map" && !!basemap, pictured = !on && this.stages.photo;
    if (!land || !photo) return;
    if (on) basemap!.setTheme(theme);
    land.setMap(on ? basemap!.core : photo, pictured);
    this.around?.setMap(on ? basemap!.around : null, AROUND_RECT);
    this.around?.setFar(threeColor(mapStyle.ground[theme]));
    if (this.around) this.around.object.visible = !this.stages.studio;
    for (const o of this.photoOnly) o.visible = pictured;
    this.mapOn.value = on ? 1 : 0;
    this.labels?.domElement.classList.toggle("on-map", on && theme === "light");
    this.engine.refreshShadow();
    this.dirty = true;
  }

  /** 水深の数字。必要水深より浅い点は、目立つ色にする */
  private applySoundings() {
    const { soundings, dark, years } = this.opts;
    if (!this.bed) return;
    if (this.numbers) this.numbers.object.visible = soundings;
    if (!soundings) return;
    const theme = dark ? "dark" : "light", paint = (c: string) => paintFor(threeColor(c));
    const colors = { ink: paint(mapStyle.sounding[theme]), halo: paint(mapStyle.soundingHalo[theme]), alert: paint(mapStyle.soundingShallow[theme]) };
    const points = soundingsIn(CORE_RECT, (x, z) => { const s = sampleAt(this.field, x, z, years); return s.kind === "measured" ? s.depth : null; })
      .map((p) => ({ ...p, alert: p.depth < (this.zoneAt(p.x, p.z)?.need ?? 0) }));
    if (this.numbers) { this.numbers.set(points); this.numbers.setColors(colors); }
    else { this.numbers = createNumbers(points, colors); this.scene.add(this.numbers.object); }
    this.dirty = true;
  }
  private applyLamps() { this.buildings?.setLamps(this.opts.dark ? 1 : 0); this.dirty = true; }

  /** 部品を場面に足す。霞は、すべての材質にここで足す */
  private addPart(p: ScenePart) { this.parts.push(p); this.adopt(p.object); }
  private adopt(object: THREE.Object3D) {
    const seen = new Set<THREE.Material>();
    object.traverse((o) => {
      const m = (o as THREE.Mesh).material;
      for (const x of Array.isArray(m) ? m : m ? [m] : []) if (!seen.has(x)) { seen.add(x); this.engine.air(x); }
    });
    this.scene.add(object);
    this.dirty = true;
  }

  // ---- React から呼ぶ ----

  update(next: PortOptions) {
    const prev = this.opts;
    this.opts = next;
    this.goal = goalOf(next);
    if (next.dark !== prev.dark) { this.applyWeather(); this.applyStyle(); this.applyLamps(); this.overlays.setDark(next.dark); }
    if (next.color !== prev.color || next.years !== prev.years) this.applyZoneViews();
    this.overlays.setVisible({ zones: next.zones, tracks: next.tracks, places: next.places });
    if (next.base !== prev.base || (next.base === "map" && next.dark !== prev.dark)) void this.applyBase();
    if (JSON.stringify(next.stages) !== JSON.stringify(prev.stages)) { this.applyBackdrop(); this.applyLand(); }
    if (this.touched && next.years !== prev.years) { this.touched.sample = sampleAt(this.field, this.touched.x, this.touched.z, next.years); this.onHover({ ...this.touched }, false); }
    if (next.soundings !== prev.soundings || (next.soundings && (next.dark !== prev.dark || next.years !== prev.years))) this.applySoundings();
    this.dirty = true;
  }

  /** 1秒に描く回数の上限。0 なら上限なし。e2e で、3D を見ないテストが CPU を描画に取られないようにするために使う */
  setMaxFps(fps: number) { this.minFrameMs = fps > 0 ? 1000 / fps : 0; }

  /** 板に隠れる幅（CSS の画素）。空いている所の真ん中に、見ている所が来るようにする */
  setInsets(i: Insets) { this.rig.setInsets(i); this.aim?.place(this.rig.centre); this.dirty = true; }
  /** 3Dの上に重ねた板の場所。名札が板の下で切れないようにする */
  setCovers(boxes: Box[]) { this.overlays.setCovers(boxes); this.dirty = true; }
  /** いまの視点（移っている途中なら、行き先） */
  get view(): View { return this.rig.view; }
  go(view: View, ms?: number) { this.rig.go(view, ms); this.dirty = true; }
  /** 板に隠れていない所に収まる視点を make に作らせて、そこへ移る */
  frameTo(make: (lens: Lens) => View, ms?: number) {
    // 縦に強調した海底が画面の下へはみ出さないよう、いちばん深い所の見かけの高さも渡す
    this.rig.frame((lens) => make({ ...lens, floor: this.opts.color === "real" ? 0 : -5 * this.goal.exag }), ms);
    this.dirty = true;
  }
  /** 北を上にする */
  faceNorth() { this.rig.turn({ heading: 0 }); this.dirty = true; }
  zoomBy(scale: number, ms?: number) { this.rig.zoom(scale, ms, ms && ms > 2000 ? "inOut" : "out"); this.dirty = true; }
  /** 真上から北を上にして見る／斜めから見る */
  setPlan(on: boolean) {
    if (on === this.rig.plan) return;
    this.rig.setPlan(on);
    if (on) this.rig.turn({ heading: 0, pitch: 90 }, 900);
    // 同時に別の視点（全体・展示会の場面）へ移り始めているときは、その視点を崩さない
    else if (this.rig.headedDown) this.rig.turn({ pitch: 34 }, 900);
    this.dirty = true;
  }
  setAutoRotate(on: boolean) { this.rig.setAutoRotate(on); this.dirty = true; }

  /** 区画を重ねる。並びは急ぐ順で渡す（名札が重なるとき、前の区画を残す） */
  setZones(views: ZoneView[], selected: string | null) {
    // 中身が同じなら何もしない。名札を作り直すと、次に描くまで消えてしまう
    if (selected === this.selectedZone && views.length === this.zoneViews.length && views.every((v, i) => {
      const o = this.zoneViews[i];
      return o.id === v.id && o.name === v.name && o.polygon === v.polygon && o.need === v.need && o.status === v.status;
    })) return;
    const same = views.length === this.zoneViews.length && views.every((v) => this.zoneViews.some((o) => o.id === v.id && o.polygon === v.polygon));
    this.zoneViews = views;
    this.selectedZone = selected;
    if (this.bed) { if (same) this.applyNeeds(); else this.applyZones(); }
    this.applyZoneViews();
    this.applySoundings();
    this.dirty = true;
  }
  private applyZoneViews() { this.overlays.setZones(this.zoneViews, this.selectedZone, this.opts.color === "real"); }

  setTracks(tracks: TrackView[], selected: string | null) { this.overlays.setTracks(tracks, selected); this.dirty = true; }
  setPlaces(places: PlaceView[]) { this.overlays.setPlaces(places); this.dirty = true; }

  /** しゅんせつのあとの形を見せる区画 */
  setDig(ids: readonly string[]) {
    this.digGoals = [0, ...this.order.map((id) => (ids.includes(id) ? 1 : 0))];
    this.dirty = true;
  }

  /** 断面の線を引き、断面の値を返す。null で消す */
  setSection(a: Pt | null, b: Pt | null): ProfilePoint[] {
    this.overlays.setSection(a, b);
    this.dirty = true;
    return a && b ? sampleProfile(this.field, a, b, this.goal.years) : [];
  }

  /** 断面図で指している点に、印を出す。null で消す */
  setProbe(p: Pt | null) {
    const y = p ? (this.bedSeen ? heightAt(this.field, p[0], p[1], this.goal.years) * this.eased.exag + 0.4 : 1) : 0;
    if (p) this.overlays.setPointer({ x: p[0], y, z: p[1] });
    else this.point(this.touched);
    this.dirty = true;
  }

  /** 航跡を再生する／止める。終わりまで再生していたら、最初から */
  playTracks(playing: boolean) {
    if (playing && this.track.t >= 1) this.track.t = 0;
    this.track.playing = playing;
    this.overlays.setPlaying(playing);
    this.overlays.setProgress(this.track.t);
    this.tellTrack();
  }
  /** 航跡の再生位置を決める（つまみを動かしたとき）。再生は止める */
  setTrackProgress(t: number) {
    this.track.t = Math.min(1, Math.max(0, t));
    this.track.playing = false;
    this.overlays.setPlaying(false);
    this.overlays.setProgress(this.track.t);
    this.tellTrack();
    this.dirty = true;
  }
  private pinged = 0;
  private ping() {
    const at = this.overlays.boatAt(0, this.track.t);
    if (!at) return;
    const s = sampleAt(this.field, at.x, at.z, this.goal.years);
    if (s.kind !== "measured") return;
    this.onPing(s.depth, s.depth < (this.zoneAt(at.x, at.z)?.need ?? 0), new THREE.Vector3(at.x, 0, at.z).project(this.rig.camera).x);
  }
  private tellTrack() { this.track.told = performance.now(); this.onTrack({ t: this.track.t, playing: this.track.playing }); }

  // ---- 色・天気・区画の番号 ----

  private get stages() { return this.opts.stages ?? WHOLE; }
  private applyWeather() {
    this.engine.setWeather(this.opts.dark ? DUSK : DAY);
    this.applyBackdrop();
  }
  /** 計算した空と海を描くか、無地の背景の前に置くか。無地のときの空からの光は、上と下の2色で代える（low の段と同じ） */
  private applyBackdrop(studio = this.stages.studio) {
    const { engine: e, scene } = this;
    e.backdrop.visible = !studio;
    e.setSea({ visible: !studio });
    scene.environment = studio ? null : e.environment;
    e.ambient.visible = !scene.environment;
    // 周りの街と山が読み込まれるまでと、読めなかったとき、陸の無い所が真っ黒にならないように、かすんだ地面の色で埋める
    scene.background = !studio ? e.uniforms.uSkyColor.value.clone().multiply(new THREE.Color(0.5, 0.52, 0.42)) : this.tier === "low" ? threeColor(studio) : paintFor(threeColor(studio));
  }
  private applyStyle() {
    const { dark } = this.opts;
    this.bed?.setStyle({
      ramp: DEPTH.ramp.map((c) => threeColor(c)), danger: themeColor(mark.danger, dark), caution: themeColor(mark.caution, dark), safe: themeColor(mark.safe, dark),
      unknown: threeColor(SCENE.unknown), line: threeColor(SCENE.sectionLine), clay: threeColor(SCENE.clayBed), mesh: threeColor(SCENE.meshLine),
      // 夕方の低い日差しで陰影を付けると、測量の細かいばらつきがまだらになり、凡例の色が読めない。昼の高さの光にそろえる
      relief: sunDirection(DAY),
    });
  }
  /** 海底の升に書いた区画の並び。区画の並び（急ぐ順）が変わっても、番号は変えない */
  private order: string[] = [];
  private applyZones() {
    const g = this.data.meta.depth, index = new Uint8Array(g.cols * g.rows), { grid, values } = this.field.rate, edge = new Float32Array(values.length);
    this.order = this.zoneViews.map((v) => v.id);
    this.zoneViews.forEach((v, i) => {
      for (const c of cellsIn(v.polygon, g)) index[c] = i + 1;
      for (const c of cellsIn(v.polygon, grid)) {
        const x = grid.x0 + ((c % grid.cols) + 0.5) * grid.step, z = grid.z0 + (Math.floor(c / grid.cols) + 0.5) * grid.step;
        edge[c] = edgeDistance(v.polygon, x, z);
      }
    });
    this.bed?.setZones({ index, cols: grid.cols, rows: grid.rows, rate: values, edge });
    this.digs = this.digs.length === this.order.length + 1 ? this.digs : new Array<number>(this.order.length + 1).fill(0);
    if (this.digGoals.length !== this.digs.length) this.digGoals = [...this.digs];
    this.applyNeeds();
  }
  private applyNeeds() {
    this.bed?.set({ needs: [0, ...this.order.map((id) => this.zoneViews.find((v) => v.id === id)?.need ?? 0)], digs: this.digs });
  }

  /** 値を目標へ近づける。まだ動いていれば true */
  private ease(dt: number): boolean {
    const k = this.reduce.matches ? 1 : 1 - Math.exp(-dt * 7);
    let moving = false;
    const near = (from: number, to: number) => { if (Math.abs(to - from) < 0.002) return to; moving = true; return from + (to - from) * k; };
    const { eased, goal } = this;
    for (const key of Object.keys(goal) as (keyof Eased)[]) eased[key] = near(eased[key], goal[key]);
    this.digs = this.digs.map((v, i) => near(v, this.digGoals[i] ?? 0));
    if (moving || this.dirty) this.applyEased();
    return moving;
  }
  private applyEased() {
    const { mode, exag, years, clarity, clean, contours, clay, bare, mesh, waves, shadows, haze, grade } = this.eased;
    this.bed?.set({ mode, exag, years, contours, clay, mesh, clean, digs: this.digs });
    this.land?.setWalls(exag, bare);
    this.bare.value = bare;
    this.engine.setSea({ clarity, clean, exag, waves });
    this.engine.setAir(haze);
    this.engine.sun.shadow.intensity = shadows;
    this.overlays.setExag(exag);
    if (this.touched) this.point(this.touched);
    // にじみと現像は、色で水深を読ませる表示と地図では切る。凡例の色とずれるため
    const finish = grade * (1 - this.mapOn.value);
    this.engine.setBloom(finish);
    this.engine.setGrade(finish * (this.opts.dark ? 0.65 : 1));
  }

  // ---- 指した地点 ----

  /** 海底が見えているか。水を澄ませているときと、海を描いていないとき */
  private get bedSeen() { return this.eased.clarity > 0.5 || this.eased.clean > 0.5 || !!this.stages.studio; }
  /** 画面の点の下にある海面、または見えている海底の地点 */
  private pick(e: { clientX: number; clientY: number }): PickResult | null {
    const r = this.canvas.getBoundingClientRect(), p = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2);
    this.raycaster.setFromCamera(p, this.rig.camera);
    const { origin, direction } = this.raycaster.ray;
    if (direction.y > -0.01) return null;
    let t = -origin.y / direction.y;
    const at = (d: number) => origin.clone().addScaledVector(direction, d), surface = at(t);
    if (Math.abs(surface.x) > 2500 || Math.abs(surface.z) > 2500) return null;
    let hit = surface;
    // 海底が見えている表示では、見えている海底の点を返す。光の線を海底に当たるまで進める
    if (this.bedSeen && sampleAt(this.field, surface.x, surface.z).kind === "measured") {
      const stride = 2 / Math.max(0.25, Math.hypot(direction.x, direction.z));
      for (let i = 0; i < 160; i++) {
        t += Math.min(stride, 6);
        const q = at(t), floor = heightAt(this.field, q.x, q.z, this.goal.years) * this.eased.exag;
        if (q.y <= floor) { hit = q; break; }
      }
    }
    return { x: hit.x, z: hit.z, sample: sampleAt(this.field, hit.x, hit.z, this.goal.years) };
  }
  /** 地点のある区画 */
  zoneAt(x: number, z: number) { return this.zoneViews.find((v) => inside(v.polygon, x, z)) ?? null; }

  /** 指が名札の上から始まっても、下の3Dを回す・寄せるができるように、押した知らせを3Dへ渡す。動かさずに離したら、名札を押したことにする（handleUp） */
  private pressLabel(zone: string, e: PointerEvent) {
    if (e.pointerType !== "touch") return;
    this.pressed = { zone, pointer: e.pointerId, at: performance.now() };
    this.canvas.dispatchEvent(new PointerEvent("pointerdown", e));
  }
  /** 名札のクリック。指で押したときは handleUp で選び終えているので、続けて届くクリックは使わない */
  private clickLabel(zone: string, e: MouseEvent) {
    if (e.detail && this.pressed?.pointer === null && performance.now() - this.pressed.at < 600) return;
    this.onSelectZone(zone);
  }

  private touchInput() { this.lastInput = performance.now(); this.dirty = true; }
  // 2本目の指が触れたら、寄せる・引くの操作なので、離しても地点の指定にしない
  private handleDown = (e: PointerEvent) => { this.down = e.isPrimary ? { x: e.clientX, y: e.clientY } : { x: NaN, y: NaN }; this.rig.cancel(); this.touchInput(); };
  // ドラッグ（視点の操作）とクリックを分ける。動きが小さいときだけ地点の指定にする
  private handleUp = (e: PointerEvent) => {
    const touch = e.pointerType === "touch", label = this.pressed?.pointer === e.pointerId ? this.pressed.zone : null;
    if (label) this.pressed = { zone: label, pointer: null, at: performance.now() };
    if (!(Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) <= (touch ? 10 : 4)) || e.button !== 0) return;
    if (label && this.onSelectZone(label) !== false) return;
    if (touch) this.hover = e; // 指では重ねるだけの操作ができないので、押した所の水深と位置を出す
    this.onPick(this.pick(e));
  };
  private handleMove = (e: PointerEvent) => { this.touchInput(); if (e.buttons === 0 && e.pointerType === "mouse") this.hover = e; };
  private handleLeave = (e: PointerEvent) => {
    if (e.pointerType === "touch") return; // 指は離すたびに外れるので、押した所の値を残す
    this.hover = this.touched = null; this.overlays.setPointer(null); this.bed?.set({ focus: -1 }); this.onHover(null, true); this.dirty = true;
  };
  private handleWheel = () => { this.rig.cancel(); this.touchInput(); };
  private handleKey = (e: KeyboardEvent) => {
    this.touchInput();
    if (e.key.startsWith("Arrow")) this.rig.cancel(); // Ctrlと矢印では、向きが変わる
    if (e.ctrlKey || e.metaKey || e.altKey) return; // ブラウザの拡大・縮小などのキー
    if (e.key === "+" || e.key === "=" || e.key === ";") this.zoomBy(0.8);
    else if (e.key === "-") this.zoomBy(1.25);
    else if (e.key === "Enter" && !e.repeat) {
      const r = this.canvas.getBoundingClientRect(), c = this.rig.centre, p = this.pick({ clientX: r.left + c.x, clientY: r.top + c.y });
      this.touched = p; // 指で触れた所と同じように覚え、時期を変えたら水深を出し直す
      this.point(p);
      this.onHover(p, true);
      this.onPick(p);
      this.dirty = true;
    }
  };
  private handleLost = (e: Event) => { e.preventDefault(); }; // 復帰を許す
  private handleRestored = () => { this.engine.restore(); this.engine.refreshShadow(); this.dirty = true; };

  /** 指している所の印と値を更新する。変えたら true */
  private applyHover(): boolean {
    const e = this.hover;
    if (!e) return false;
    this.hover = null;
    const p = this.pick(e), zone = p && this.opts.zones ? this.zoneAt(p.x, p.z) : null;
    this.touched = e.pointerType === "touch" ? p : null;
    this.point(p);
    this.bed?.set({ focus: zone ? this.order.indexOf(zone.id) + 1 : -1 });
    this.canvas.style.cursor = zone ? "pointer" : "";
    this.onHover(p, true);
    return true;
  }
  /** 指した所の印。海底が見えているときは海底に、そうでなければ海面に置く */
  private point(p: PickResult | null) {
    const under = p?.sample.kind === "measured" && this.bedSeen;
    this.overlays.setPointer(p && p.sample.kind !== "land" ? { x: p.x, y: under ? heightAt(this.field, p.x, p.z, this.goal.years) * this.eased.exag + 0.4 : 1, z: p.z } : null);
  }

  // ---- 描く ----

  private resize() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!w || !h) return;
    this.w = w;
    this.h = h;
    this.gl.setPixelRatio(this.ratio);
    this.gl.setSize(w, h, false);
    this.engine.setSize(w, h, this.ratio);
    this.labels?.setSize(w, h);
    this.rig.setSize(w, h);
    this.aim?.place(this.rig.centre);
    this.dirty = true;
  }

  /** 密度の違うモニターへ窓を移すか、ページを拡大・縮小したときに、細かさを決め直す。前のモニターで測った重さは当てはまらないので、測り直す */
  private follow() {
    // 重さを測っている間（measure）は条件を変えず、測り終えてから合わせる
    if (this.trial || window.devicePixelRatio === this.screen) return;
    this.screen = window.devicePixelRatio;
    if (this.tier === "low") return; // 画面によらず、決まった細かさで描く
    this.ratio = densityOf(this.tier, this.screen);
    this.adjust = new Pace(this.ratio);
    this.resize();
  }

  private frame(time?: number) {
    if (this.disposed || !this.w) return;
    this.follow();
    const now = performance.now();
    // GPU の無い環境では1枚を描くのに時間がかかり、波を動かし続けると画面の操作まで遅れるので、変わったときだけ描く
    const low = this.tier === "low", still = low || this.reduce.matches;
    // 触っていない間は描く回数を減らす。波の動きには十分で、電池と発熱を抑えられる
    const busy = this.dirty || this.track.playing || !!this.trial || (!low && now - this.lastInput < 1200);
    // 部品を読み足している間は描く回数を絞り、GPU の無い環境で読み込みと操作が遅れないようにする
    const filling = low && this.ready && !this.unseen && !this.furnished && now - this.lastInput > 1200;
    const gap = Math.max(this.minFrameMs, filling ? 1500 : busy ? 0 : 30);
    if (now - this.lastDraw < gap - 3) return;
    const since = now - this.lastDraw;
    this.lastDraw = now;
    this.timer.update(time);
    const dt = Math.min(0.1, this.timer.getDelta()); // タブを離れた直後などに大きく飛ばない
    const pointed = this.applyHover(), easing = this.ease(dt), moved = this.rig.update(dt, now);
    const changing = busy || pointed || easing || moved;
    if (low) {
      // 動いている間は粗く描いて操作に追いつき、止まったら1回だけ細かく描き直す
      if (!changing && this.sharp) return;
      this.sharp = !changing;
      this.setRatio(changing ? 0.5 : 1);
    } else if (still && !changing) return;
    if (!still) this.clock += dt;
    if (this.track.playing) {
      this.track.t = Math.min(1, this.track.t + dt / TRACK_SECONDS);
      if (this.track.t >= 1) { this.track.playing = false; this.overlays.setPlaying(false); }
      this.overlays.setProgress(this.track.t);
      // React へ毎コマ渡すと描き直しが多いので、0.1秒ごとと終わったときだけ知らせる
      if (!this.track.playing || now - this.track.told > 100) this.tellTrack();
      if (now - this.pinged > 220) { this.pinged = now; this.ping(); }
    }
    this.dirty = easing || moved;
    const { camera } = this.rig;
    if (this.trial) this.gl.info.reset();
    this.engine.update(this.clock, dt, camera);
    for (const p of this.parts) p.update?.(this.clock, camera);
    if (this.overlays.update(camera, this.clock, now, this.w, this.h)) this.dirty = true;
    this.engine.render(this.scene, camera);
    this.labels?.render(this.scene, camera);
    if (this.unseen) { this.unseen = false; this.onReady(); }
    if (this.trial) this.count(this.trial, performance.now() - now);
    else if (busy) this.pace(since);
  }

  /** 描く重さを測る。seconds 秒のあいだ休まず描き続け、その平均を返す */
  measure(seconds = 2): Promise<PortStats> {
    // 1コマは、影・波・場面・仕上げの何回もの描画でできている。コマの始めに自分で 0 へ戻し、合計を数える
    this.gl.info.autoReset = false;
    const since = performance.now();
    return new Promise((done) => { this.trial = { since, until: since + seconds * 1000, frames: 0, cpu: 0, done }; });
  }
  private count(trial: NonNullable<PortScene["trial"]>, cpu: number) {
    const now = performance.now(), { render, memory } = this.gl.info;
    trial.frames++;
    trial.cpu += cpu;
    if (now < trial.until) return;
    this.trial = null;
    this.gl.info.autoReset = true;
    trial.done({
      tier: this.tier, ratio: this.ratio, fps: (trial.frames * 1000) / (now - trial.since), frameMs: trial.cpu / trial.frames,
      calls: render.calls, triangles: render.triangles, geometries: memory.geometries, textures: memory.textures,
    });
  }

  /** 描くのが追いつかない端末では、画素の細かさを下げる。下げても速くならなければ元に戻す（端末が描く回数を抑えているとき） */
  private setRatio(ratio: number) {
    if (ratio === this.ratio) return;
    this.ratio = ratio;
    this.engine.setSize(this.w, this.h, ratio);
  }
  private pace(ms: number) {
    // 部品を読み足している間は、描く重さと関係なく遅いコマが出るので、そろうまで測らない
    if (this.tier === "low" || !this.furnished || this.minFrameMs || ms > 400) return;
    if (this.adjust.push(ms)) this.setRatio(this.adjust.ratio);
  }

  /** いま見えている絵（画像の URL）。まだ1度も描いていなければ空 */
  picture(): string {
    if (!this.ready || this.unseen) return "";
    this.engine.render(this.scene, this.rig.camera); // 描いた絵は画面に出ると消えるので、描き直してすぐに写す
    return this.canvas.toDataURL("image/jpeg", 0.85);
  }

  /** 使い終わったら必ず呼ぶ。描画の繰り返し・イベント・GPU のメモリを片付ける */
  dispose() {
    this.disposed = true;
    this.abort.abort();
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
    this.rig.dispose();
    this.overlays.dispose();
    this.labels?.domElement.remove();
    this.aim?.dispose();
    this.land?.dispose();
    this.bed?.dispose();
    this.numbers?.dispose();
    this.basemap?.dispose();
    for (const p of this.parts) p.dispose();
    for (const t of this.textures) t.dispose();
    this.engine.dispose();
    this.gl.dispose();
  }
}
