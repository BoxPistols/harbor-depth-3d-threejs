// 潜る画面の場面。泳ぐ人の目の位置から、水中の港を実寸で描く。
// 入力（キー・ドラッグ・画面のスティック）を受け、泳ぐ人の動きは毎コマ進め、計器に出す値をReactへ知らせる
import * as THREE from "three";
import { forwardOf, headingOf, lookDiver, stepDiver, type DiverInput, type DiverState } from "./diver";
import { Bubbles, Snow, makeBackdrop } from "./effects";
import { WATER, makeDiveUniforms, type DiveUniforms } from "./optics";
import { Fish } from "./school";
import { SeabedPatch } from "./seabed";
import { SITES, startAt, type DiveSite } from "./sites";
import { Scatter, makeBlocks, makeRocks, makeWalls } from "./structures";
import { bottomAt, floorY, placeAt } from "./world";

/** 計器に出す値。すべて、泳ぐ人の実際の位置から求める */
export interface DiveHud {
  /** 目の位置の水深（m） */
  depth: number;
  /** 真下の底までの距離（m） */
  toBottom: number;
  /** 潜り始めてからの最大の水深（m） */
  maxDepth: number;
  /** 潜り始めてからの時間（秒） */
  seconds: number;
  /** 向いている方位（度。北が0、時計回り） */
  heading: number;
  place: string;
}

/** 画角（度）。水中マスクの視野に近い、広めの値 */
const FOV = 70;
/** ドラッグ1画素で向きが変わる量（ラジアン） */
const LOOK_PER_PIXEL = 0.0034;
/** キーで見回す速さ（ラジアン/秒） */
const KEY_TURN = 1.3;
/** 計器へ知らせる間隔（ミリ秒） */
const HUD_EVERY = 100;
/** 小窓で見回す速さ（ラジアン/秒）。1周におよそ50秒 */
const PREVIEW_TURN = 0.12;

const MOVE_KEYS: Record<string, [keyof DiverInput, number]> = {
  KeyW: ["forward", 1], KeyS: ["forward", -1], KeyD: ["strafe", 1], KeyA: ["strafe", -1],
  Space: ["rise", 1], ShiftLeft: ["rise", -1], ShiftRight: ["rise", -1],
};
const TURN_KEYS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };

export class DiveScene {
  /** 計器の値が変わったとき（1秒に10回まで） */
  onHud?: (h: DiveHud) => void;

  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(FOV, 1, 0.08, 150);
  private uniforms: DiveUniforms;
  private seabed: SeabedPatch;
  private walls: THREE.Group;
  private blocks: Scatter;
  private rocks: Scatter;
  private backdrop: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private snow: Snow;
  private bubbles: Bubbles;
  private fish: Fish;
  private resizeObserver: ResizeObserver;
  private timer = new THREE.Timer();
  private raf = 0;
  /** 描画の間隔の下限（ミリ秒）。0なら毎コマ描く */
  private minInterval = 0;
  private lastRender = -Infinity;
  private lastHud = -Infinity;

  private diver: DiverState = startAt(SITES[0]);
  private keys = new Set<string>();
  private stick = { x: 0, y: 0 };
  private riseButton = 0;
  private paused = false;
  private drag: { id: number; x: number; y: number } | null = null;
  private seconds = 0;
  private maxDepth = 0;
  /** 水の濁り（0＝外海、1＝港の中）。場所が変わっても、ゆっくり移り変わる */
  private murk = 0;
  private exposure = 1;
  private reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  private mouth = new THREE.Vector3();

  /**
   * previewは、見出しの「潜る」に重ねる小窓に使う。キーとドラッグを受けず（業務の画面の操作を奪わない）、
   * その場でゆっくり見回す
   */
  constructor(private canvas: HTMLCanvasElement, low: boolean, private preview = false) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !low, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(low ? 1 : 1.5, window.devicePixelRatio));
    // 明るい海面と暗い海底が同じ画面に入るので、明るさを丸めて白飛びを抑える
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;

    const u = (this.uniforms = makeDiveUniforms());
    this.backdrop = makeBackdrop(u, low);
    this.seabed = new SeabedPatch(u, low);
    this.walls = makeWalls(u, low);
    this.blocks = makeBlocks(u, low);
    this.rocks = makeRocks(u, low);
    this.snow = new Snow(u, low);
    this.bubbles = new Bubbles(u, low);
    this.fish = new Fish(u, low, this.diver);
    this.scene.add(this.backdrop, this.seabed.mesh, this.walls, this.blocks.mesh, this.rocks.mesh, this.fish.mesh, this.snow.points, this.bubbles.points);

    this.murk = bottomAt(this.diver.x, this.diver.z).silt;
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas);
    this.resize();

    if (!preview) {
      window.addEventListener("keydown", this.onKeyDown);
      window.addEventListener("keyup", this.onKeyUp);
      window.addEventListener("blur", this.release);
      canvas.addEventListener("pointerdown", this.onPointerDown);
      canvas.addEventListener("pointermove", this.onPointerMove);
      canvas.addEventListener("pointerup", this.onPointerUp);
      canvas.addEventListener("pointercancel", this.onPointerUp);
    }
    this.raf = requestAnimationFrame(this.frame);
  }

  /** 1秒に描く回数を抑える（e2eで3Dを見ないテスト用）。泳ぐ人の動きは抑えない */
  setMaxFps(fps: number) { this.minInterval = fps > 0 ? 1000 / fps : 0; }

  /** ポイントから潜り直す。時間と最大水深も数え直す */
  goTo(site: DiveSite) {
    this.diver = startAt(site);
    this.seconds = 0;
    this.maxDepth = 0;
    this.murk = bottomAt(this.diver.x, this.diver.z).silt;
    this.bubbles.reset();
    this.fish.reset(this.diver);
    // 計器に前の場所の値が残らないよう、次のコマを待たずに知らせる
    this.onHud?.(this.hud());
  }

  /** 画面のスティック。xは右が正、yは前が正（どちらも-1〜1） */
  setStick(x: number, y: number) { this.stick.x = x; this.stick.y = y; }
  /** 画面の浮上・潜降ボタン。1で浮上、-1で潜降、0で止める */
  setRise(v: number) { this.riseButton = v; }
  /** ポイントを選んでいる間は、泳ぐ人を止めて、潜水時間も数えない。水と魚は動かし続ける */
  setPaused(on: boolean) {
    this.paused = on;
    if (!on) return;
    this.release();
    this.stick.x = 0; this.stick.y = 0; this.riseButton = 0;
  }

  private input(): DiverInput {
    const out: DiverInput = { forward: this.stick.y, strafe: this.stick.x, rise: this.riseButton };
    for (const code of this.keys) {
      const m = MOVE_KEYS[code];
      if (m) out[m[0]] += m[1];
    }
    return out;
  }

  private onKeyDown = (e: KeyboardEvent) => {
    if (!(e.code in MOVE_KEYS) && !(e.code in TURN_KEYS)) return;
    // 入力欄やボタンを操作している間と、ダイアログが開いている間は、泳ぎのキーとして扱わない
    const t = e.target as HTMLElement | null;
    if (e.metaKey || e.ctrlKey || e.altKey || document.querySelector("dialog[open]")) return;
    if (t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || (e.code === "Space" && /^(BUTTON|A)$/.test(t.tagName)))) return;
    this.keys.add(e.code);
    // Spaceと矢印は、ページのスクロールに使わせない
    e.preventDefault();
  };
  private onKeyUp = (e: KeyboardEvent) => { this.keys.delete(e.code); };
  private release = () => { this.keys.clear(); this.drag = null; };

  private onPointerDown = (e: PointerEvent) => {
    if (this.drag) return;
    this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
    this.canvas.setPointerCapture(e.pointerId);
    this.canvas.classList.add("dragging");
  };
  private onPointerMove = (e: PointerEvent) => {
    if (!this.drag || this.drag.id !== e.pointerId) return;
    // 右へドラッグすると右を向き、上へドラッグすると上を向く
    this.diver = lookDiver(this.diver, (e.clientX - this.drag.x) * LOOK_PER_PIXEL, -(e.clientY - this.drag.y) * LOOK_PER_PIXEL);
    this.drag.x = e.clientX;
    this.drag.y = e.clientY;
  };
  private onPointerUp = (e: PointerEvent) => {
    if (this.drag?.id !== e.pointerId) return;
    this.drag = null;
    this.canvas.classList.remove("dragging");
  };

  private resize() {
    const w = this.canvas.clientWidth || 1, h = this.canvas.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    // 点で描く物（粒・泡）の大きさを、画面の高さと画角に合わせる
    const pixels = (h * this.renderer.getPixelRatio()) / (2 * Math.tan((FOV * Math.PI) / 360));
    this.snow.setPixels(pixels);
    this.bubbles.setPixels(pixels);
    this.lastRender = -Infinity;
  }

  private frame = (now: number) => {
    this.raf = requestAnimationFrame(this.frame);
    this.timer.update(now);
    const elapsed = this.timer.getDelta();
    // 画面を離れて戻ったときに、一度に大きく進まないようにする
    const dt = Math.min(elapsed, 0.1);
    // 潜水時間は、描画が遅いときも実際の時間で数える（動きの刻みだけを短く抑える）
    this.step(dt, Math.min(elapsed, 1));
    if (now - this.lastHud >= HUD_EVERY) {
      this.lastHud = now;
      this.onHud?.(this.hud());
    }
    if (now - this.lastRender < this.minInterval) return;
    this.lastRender = now;
    this.render();
  };

  private step(dt: number, clock: number) {
    if (!this.paused) {
      let turn = 0, tilt = 0;
      for (const code of this.keys) {
        const k = TURN_KEYS[code];
        if (k) { turn += k[0]; tilt += k[1]; }
      }
      if (this.preview && !this.reduceMotion) turn += PREVIEW_TURN / KEY_TURN;
      if (turn || tilt) this.diver = lookDiver(this.diver, turn * KEY_TURN * dt, tilt * KEY_TURN * dt);
      this.diver = stepDiver(this.diver, this.input(), dt, floorY);
      this.seconds += clock;
      this.maxDepth = Math.max(this.maxDepth, -this.diver.y);
    }

    // 港の中へ入ると、水が濁って緑に寄る。外海へ出ると澄む
    const d = this.diver, u = this.uniforms;
    this.murk += (bottomAt(d.x, d.z).silt - this.murk) * (1 - Math.exp(-dt / 2.5));
    u.uKd.value.lerpVectors(WATER.open.kd, WATER.harbor.kd, this.murk);
    u.uC.value.lerpVectors(WATER.open.c, WATER.harbor.c, this.murk);
    u.uWater.value.lerpColors(WATER.open.tint, WATER.harbor.tint, this.murk);
    // 深い所は暗いので、目が慣れるように、ゆっくり明るさを上げる
    const adapted = 1 / (0.34 + 0.66 * Math.exp(-0.07 * -d.y));
    this.exposure += (adapted - this.exposure) * (1 - Math.exp(-dt / 1.5));

    this.fish.update(dt, d);
    const t = (u.uTime.value = this.timer.getElapsed());
    const f = forwardOf(d.yaw, 0);
    this.bubbles.update(dt, t, this.mouth.set(d.x + f.x * 0.2, d.y - 0.2, d.z + f.z * 0.2), { x: Math.cos(d.yaw), z: Math.sin(d.yaw) });
  }

  private render() {
    const d = this.diver, t = this.uniforms.uTime.value;
    // 浮いている体は、呼吸に合わせてわずかに上下し、左右に揺れる
    const sway = this.reduceMotion ? 0 : 1;
    this.camera.position.set(d.x, d.y + 0.03 * Math.sin(t * 1.37) * sway, d.z);
    this.camera.rotation.set(d.pitch + 0.006 * Math.sin(t * 0.9) * sway, -d.yaw, 0.01 * Math.sin(t * 0.63) * sway, "YXZ");
    this.seabed.follow(d.x, d.z);
    this.blocks.follow(d.x, d.z);
    this.rocks.follow(d.x, d.z);
    this.renderer.toneMappingExposure = this.exposure;
    this.renderer.render(this.scene, this.camera);
  }

  private hud(): DiveHud {
    const d = this.diver;
    return {
      depth: -d.y,
      toBottom: d.y - floorY(d.x, d.z),
      maxDepth: this.maxDepth,
      seconds: this.seconds,
      heading: headingOf(d.yaw),
      place: placeAt(d.x, d.z),
    };
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.resizeObserver.disconnect();
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("blur", this.release);
    this.canvas.removeEventListener("pointerdown", this.onPointerDown);
    this.canvas.removeEventListener("pointermove", this.onPointerMove);
    this.canvas.removeEventListener("pointerup", this.onPointerUp);
    this.canvas.removeEventListener("pointercancel", this.onPointerUp);
    this.seabed.dispose();
    this.blocks.dispose();
    this.rocks.dispose();
    this.snow.dispose();
    this.bubbles.dispose();
    this.fish.dispose();
    for (const m of this.walls.children as THREE.Mesh[]) m.geometry.dispose();
    ((this.walls.children[0] as THREE.Mesh | undefined)?.material as THREE.Material | undefined)?.dispose();
    this.backdrop.geometry.dispose();
    this.backdrop.material.dispose();
    this.renderer.dispose();
    // 小窓は何度も開け閉めするので、WebGLの文脈をすぐ手放す（ブラウザが持てる数には上限がある）
    if (this.preview) this.renderer.forceContextLoss();
  }
}
