// 潜る画面の場面。泳ぐ人の目の位置から、水中を実寸で描く。どの海を描くかは Sea（sea.ts）として受け取る。
// 入力（キー・ドラッグ・画面のスティック）を受け、泳ぐ人の動きは毎コマ進め、計器に出す値をReactへ知らせる
import * as THREE from "three";
import { blockDoubleTouch } from "../../lib/touch";
import { createDrawer, type Drawer } from "../engine/passes";
import { createPost, type Post } from "../engine/post";
import { DETAIL, detectTier, tierFrom } from "../engine/quality";
import type { Tier } from "../engine/types";
import { Caustics } from "./caustics";
import { forwardOf, headingOf, lookDiver, stepDiver, type DiverInput, type DiverState } from "./diver";
import { nearestOnDrift, stepDrift } from "./drift";
import { BREATH_OUT, Bubbles, Snow, makeBackdrop } from "./effects";
import { Pace } from "../engine/pace";
import type { Sea } from "./sea";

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
/** 縦に持った携帯でも、横にこれだけの広さ（度）が見えるように、画角を広げる */
const MIN_WIDE = 50;
/** ドラッグ1画素で向きが変わる量（ラジアン） */
const LOOK_PER_PIXEL = 0.0034;
/** キーで見回す速さ（ラジアン/秒） */
const KEY_TURN = 1.3;
/** 計器へ知らせる間隔（ミリ秒） */
const HUD_EVERY = 100;
/** 小窓で見回す速さ（ラジアン/秒）。1周におよそ50秒 */
const PREVIEW_TURN = 0.12;
/** 段ごとの、画素の密度の上限 */
const PIXEL_RATIO: Record<Tier, number> = { high: 1.5, medium: 1.25, low: 1 };
/** 携帯のように画面が小さいときは、描く画素の数がこれに収まる所まで密度を上げる。追いつかない端末では Pace が下げる */
const SMALL = { pixels: 800_000, ratio: 1.75 };
/** lowで描く画素の数の上限。GPUの無い環境でも動かせるよう、大きい画面では粗く描いて引き伸ばす */
const LOW_PIXELS = 600_000;

const MOVE_KEYS: Record<string, [keyof DiverInput, number]> = {
  KeyW: ["forward", 1], KeyS: ["forward", -1], KeyD: ["strafe", 1], KeyA: ["strafe", -1],
  Space: ["rise", 1], ShiftLeft: ["rise", -1], ShiftRight: ["rise", -1],
};
const TURN_KEYS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };

/** 今描いている海と、その海の光で描く共通の物（背景の水・漂う粒・泡） */
interface Dressed { sea: Sea; scene: THREE.Scene; backdrop: ReturnType<typeof makeBackdrop>; snow: Snow; bubbles: Bubbles; post: Post | null }

/** 海と、それに付けた物を捨てる */
function discard({ sea, backdrop, snow, bubbles, post }: Dressed) {
  backdrop.geometry.dispose();
  backdrop.material.dispose();
  [sea, snow, bubbles, post].forEach((item) => item?.dispose());
}

export class DiveScene {
  /** 計器の値が変わったとき（1秒に10回まで） */
  onHud?: (h: DiveHud) => void;
  /** 自分で泳ぎ始めて、「流れに乗る」が終わったとき */
  onDriftEnd?: () => void;
  /** 息を吐き始めたとき（泡が出始めるとき）。secondsは、泡が出ている長さ */
  onBreath?: (seconds: number) => void;
  readonly tier: Tier;

  private gl: THREE.WebGLRenderer;
  private drawer: Drawer;
  private caustics: Caustics;
  private camera = new THREE.PerspectiveCamera(FOV, 1, 0.08, 150);
  private now: Dressed | null = null;
  private resizeObserver: ResizeObserver;
  /** 細かさを決めたときの、モニターの画素の密度 */
  private screen = window.devicePixelRatio;
  private timer = new THREE.Timer();
  private raf = 0;
  /** 描画の間隔の下限（ミリ秒）。0なら毎コマ描く */
  private minInterval = 0;
  private unblock?: () => void;
  private lastRender = -Infinity;
  private lastHud = -Infinity;
  private pace: Pace;

  private diver: DiverState = { x: 0, y: -3, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0 };
  private keys = new Set<string>();
  private stick = { x: 0, y: 0 };
  private riseButton = 0;
  /** 1回押しただけの浮上・潜降。left は残りの秒数 */
  private nudge = { rise: 0, left: 0 };
  private paused = false;
  /** 「流れに乗る」で進んでいる道の位置。乗っていないときはnull */
  private drift: number | null = null;
  private drag: { id: number; x: number; y: number } | null = null;
  private seconds = 0;
  private maxDepth = 0;
  private exposure = 1;
  private reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  private mouth = new THREE.Vector3();

  /**
   * previewは、見出しの「潜る」に重ねる小窓に使う。キーとドラッグを受けず（業務の画面の操作を奪わない）、
   * いちばん軽い段で描き、その場でゆっくり見回す
   */
  constructor(private canvas: HTMLCanvasElement, private preview = false) {
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
    this.tier = preview ? "low" : tierFrom(new URLSearchParams(window.location.search).get("q"), detectTier(this.gl));
    // 明るい海面と暗い海底が同じ画面に入るので、明るさを丸めて白飛びを抑える。lowのほかは、仕上げ（post）で1回だけ丸める
    this.gl.toneMapping = DETAIL[this.tier].samples ? THREE.NoToneMapping : THREE.NeutralToneMapping;
    this.pace = new Pace(this.density(), this.base);
    this.drawer = createDrawer(this.gl);
    this.caustics = new Caustics(this.tier);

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
      this.unblock = blockDoubleTouch(canvas);
    }
    canvas.addEventListener("webglcontextrestored", this.onRestored);
    this.raf = requestAnimationFrame(this.frame);
  }

  /** 1秒に描く回数を抑える（e2eで3Dを見ないテスト用）。泳ぐ人の動きは抑えない */
  setMaxFps(fps: number) { this.minInterval = fps > 0 ? 1000 / fps : 0; }

  /**
   * 海を入れ替えて、startから潜り始める。前の海は捨てる。シェーダーの用意を、画面を止めずに待ってから入れ替え、
   * 始めの1コマを描き終えてから返す。signalで途中でやめると、渡された海を捨てる
   */
  async setSea(sea: Sea, start: DiverState, signal: AbortSignal) {
    const { optics } = sea, detail = DETAIL[this.tier], scene = new THREE.Scene();
    optics.uniforms.uCausticMap.value = this.caustics.texture;
    const backdrop = makeBackdrop(optics), snow = new Snow(optics), bubbles = new Bubbles(optics);
    scene.add(backdrop, sea.objects, snow.points, bubbles.points);
    const post = detail.samples ? createPost(this.gl, this.drawer, detail, sea.glow) : null;
    post?.setGrade(0.4);
    const next: Dressed = { sea, scene, backdrop, snow, bubbles, post };
    await this.compile(next);
    if (signal.aborted) { discard(next); return; }
    if (this.now) discard(this.now);
    this.now = next;
    this.pace = new Pace(this.pace.ratio, this.base); // 描く重さは海ごとに違うので、前の海で決めた「以後は変えない」を引き継がない
    this.resize();
    this.goTo(start);
    this.render(next);
  }

  /** シェーダーを先に用意する。仕上げのある段では、画面ではなく画像へ描くときの形で用意する */
  private async compile({ scene, post }: Dressed) {
    const { gl } = this, target = post && new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
    gl.setRenderTarget(target);
    // 並行して用意する機能が無い環境では、終わるのを待てないので、始めるだけにする
    const ready = gl.extensions.has("KHR_parallel_shader_compile") ? gl.compileAsync(scene, this.camera) : gl.compile(scene, this.camera);
    gl.setRenderTarget(null);
    await ready;
    target?.dispose();
  }

  /** startから潜り直す。時間と最大水深も数え直す */
  goTo(start: DiverState) {
    if (!this.now) return;
    const { sea, bubbles } = this.now;
    this.diver = start;
    this.seconds = 0;
    this.maxDepth = -start.y;
    bubbles.reset();
    sea.reset(this.diver);
    this.exposure = sea.exposureAt(this.diver);
    this.drift = null;
    // 計器に前の場所の値が残らないよう、次のコマを待たずに知らせる
    this.onHud?.(this.hud(sea));
  }

  /** 画面のスティック。xは右が正、yは前が正（どちらも-1〜1） */
  setStick(x: number, y: number) { this.stick.x = x; this.stick.y = y; }
  /** 画面の浮上・潜降ボタン。1で浮上、-1で潜降、0で止める */
  setRise(v: number) { this.riseButton = v; this.nudge.left = 0; }
  /** 決まった量だけ浮上・潜降する。描画の遅い端末でも量が変わらないように、泳ぎの時間で数える */
  nudgeRise(v: number, seconds: number) { this.nudge = { rise: v, left: seconds }; }
  /** 流れに乗る：海ごとに決めた道を、ゆっくり進む。自分で泳ぎ始めると終わる */
  setDrift(on: boolean) {
    const path = this.now?.sea.drift;
    this.drift = on && path ? nearestOnDrift(path, this.diver) : null;
  }
  /** ポイントを選んでいる間は、泳ぐ人を止めて、潜水時間も数えない。水と魚は動かし続ける */
  setPaused(on: boolean) {
    this.paused = on;
    if (!on) return;
    this.release();
    this.stick.x = 0; this.stick.y = 0; this.setRise(0);
  }

  private input(): DiverInput {
    const out: DiverInput = { forward: this.stick.y, strafe: this.stick.x, rise: this.nudge.left > 0 ? this.nudge.rise : this.riseButton };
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
  private onRestored = () => { this.now?.sea.restore?.(); };

  private onPointerDown = (e: PointerEvent) => {
    if (this.drag || e.button !== 0) return;
    this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
    this.canvas.setPointerCapture(e.pointerId);
    this.canvas.classList.add("dragging");
  };
  private onPointerMove = (e: PointerEvent) => {
    if (!this.drag || this.drag.id !== e.pointerId) return;
    // メニューなどが間に入ると、ボタンを離した知らせが届かないことがある。押していなければ、見回すのをやめる
    if (e.pointerType === "mouse" && !(e.buttons & 1)) { this.onPointerUp(e); return; }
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

  /** 段ごとの、ふだんの画素の密度 */
  private get base() { return Math.min(PIXEL_RATIO[this.tier], window.devicePixelRatio); }

  /** 描き始めの画素の密度 */
  private density() {
    const { clientWidth: w, clientHeight: h } = this.canvas, { base } = this;
    const fine = this.tier === "medium" && w * h > 0 ? Math.min(SMALL.ratio, Math.sqrt(SMALL.pixels / (w * h))) : base;
    return Math.min(Math.max(base, fine), window.devicePixelRatio);
  }

  private resize() {
    const w = this.canvas.clientWidth || 1, h = this.canvas.clientHeight || 1;
    const ratio = this.tier === "low" ? Math.min(this.pace.ratio, Math.sqrt(LOW_PIXELS / (w * h))) : this.pace.ratio;
    this.gl.setPixelRatio(ratio);
    this.gl.setSize(w, h, false);
    this.camera.aspect = w / h;
    const half = Math.max(Math.tan((FOV * Math.PI) / 360), (Math.tan((MIN_WIDE * Math.PI) / 360) * h) / w);
    this.camera.fov = (Math.atan(half) * 360) / Math.PI;
    this.camera.updateProjectionMatrix();
    this.lastRender = -Infinity;
    if (!this.now) return;
    this.now.post?.setSize(this.canvas.width, this.canvas.height);
    // 点で描く物（粒・泡）の大きさを、画面の高さと画角に合わせる
    const pixels = (h * ratio) / (2 * half);
    this.now.snow.setPixels(pixels);
    this.now.bubbles.setPixels(pixels);
  }

  /** 密度の違うモニターへ窓を移すか、ページを拡大・縮小したときに、細かさを決め直す。前のモニターで測った重さは当てはまらないので、測り直す */
  private follow() {
    if (window.devicePixelRatio === this.screen) return;
    this.screen = window.devicePixelRatio;
    this.pace = new Pace(this.density(), this.base);
    this.resize();
  }

  private frame = (now: number) => {
    this.raf = requestAnimationFrame(this.frame);
    this.timer.update(now);
    this.follow();
    if (!this.now) return;
    const { sea } = this.now, elapsed = this.timer.getDelta();
    // 画面を離れて戻ったときに、一度に大きく進まないようにする
    const dt = Math.min(elapsed, 0.1);
    // 潜水時間は、描画が遅いときも実際の時間で数える（動きの刻みだけを短く抑える）
    this.step(this.now, dt, Math.min(elapsed, 1));
    if (now - this.lastHud >= HUD_EVERY) {
      this.lastHud = now;
      this.onHud?.(this.hud(sea));
    }
    if (now - this.lastRender < this.minInterval) return;
    this.lastRender = now;
    this.render(this.now);
    // 海を入れ替えた直後などの、特に長いコマは数えない
    if (this.tier !== "low" && !this.minInterval && elapsed < 0.4 && this.pace.push(elapsed * 1000)) this.resize();
  };

  private step({ sea, bubbles }: Dressed, dt: number, clock: number) {
    if (!this.paused) {
      let turn = 0, tilt = 0;
      for (const code of this.keys) {
        const k = TURN_KEYS[code];
        if (k) { turn += k[0]; tilt += k[1]; }
      }
      if (this.preview && !this.reduceMotion) turn += PREVIEW_TURN / KEY_TURN;
      if (turn || tilt) this.diver = lookDiver(this.diver, turn * KEY_TURN * dt, tilt * KEY_TURN * dt);
      const input = this.input();
      this.nudge.left = Math.max(0, this.nudge.left - dt);
      if (this.drift !== null && (input.forward || input.strafe || input.rise)) {
        this.drift = null;
        this.onDriftEnd?.();
      }
      if (this.drift !== null && sea.drift) {
        const looking = turn !== 0 || tilt !== 0 || this.drag !== null;
        ({ at: this.drift, diver: this.diver } = stepDrift(sea.drift, this.drift, this.diver, dt, sea.confine, looking));
      } else this.diver = stepDiver(this.diver, input, dt, sea.confine);
      this.seconds += clock;
      this.maxDepth = Math.max(this.maxDepth, -this.diver.y);
    }
    const d = this.diver, u = sea.optics.uniforms;
    // 明るさの違う所へ移ると、目が慣れるように、ゆっくり明るさを変える
    this.exposure += (sea.exposureAt(d) - this.exposure) * (1 - Math.exp(-dt / 1.5));
    u.uExposure.value = this.exposure;
    const t = (u.uTime.value = this.timer.getElapsed());
    sea.update(dt, d);
    const f = forwardOf(d.yaw, 0);
    const began = bubbles.update(dt, t, this.mouth.set(d.x + f.x * 0.2, d.y - 0.2, d.z + f.z * 0.2), { x: Math.cos(d.yaw), z: Math.sin(d.yaw) });
    if (began) this.onBreath?.(BREATH_OUT);
  }

  private render({ sea, scene, post }: Dressed) {
    const d = this.diver, t = sea.optics.uniforms.uTime.value;
    // 浮いている体は、呼吸に合わせてわずかに上下し、左右に揺れる
    const sway = this.reduceMotion ? 0 : 1;
    this.camera.position.set(d.x, d.y + 0.03 * Math.sin(t * 1.37) * sway, d.z);
    this.camera.rotation.set(d.pitch + 0.006 * Math.sin(t * 0.9) * sway, -d.yaw, 0.01 * Math.sin(t * 0.63) * sway, "YXZ");
    this.caustics.update(this.gl, t);
    sea.prepare?.(this.gl, d);
    if (post) post.render(scene, this.camera);
    else this.gl.render(scene, this.camera);
  }

  private hud(sea: Sea): DiveHud {
    const d = this.diver;
    return {
      depth: -d.y,
      toBottom: d.y - sea.floorBelow(d),
      maxDepth: this.maxDepth,
      seconds: this.seconds,
      heading: headingOf(d.yaw),
      place: sea.placeAt(d),
    };
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.resizeObserver.disconnect();
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("blur", this.release);
    this.canvas.removeEventListener("webglcontextrestored", this.onRestored);
    this.canvas.removeEventListener("pointerdown", this.onPointerDown);
    this.canvas.removeEventListener("pointermove", this.onPointerMove);
    this.canvas.removeEventListener("pointerup", this.onPointerUp);
    this.canvas.removeEventListener("pointercancel", this.onPointerUp);
    this.unblock?.();
    if (this.now) discard(this.now);
    this.timer.dispose();
    this.caustics.dispose();
    this.drawer.dispose();
    this.gl.dispose();
    // 小窓は何度も開け閉めするので、WebGLの文脈をすぐ手放す（ブラウザが持てる数には上限がある）
    if (this.preview) this.gl.forceContextLoss();
  }
}
