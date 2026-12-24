// 視点：回す・寄る・動かすの操作と、決めた視点へのなめらかな移動。
// 画面の上に板を重ねるので、板に隠れない範囲の真ん中が注視点になるように、写す範囲をずらす（setInsets）
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

type Vec3 = [number, number, number];
/** 視点。position から target を見る（場面の座標、m） */
export interface View { position: Vec3; target: Vec3 }
/** 視点を、注視点・距離・向き・見下ろす角度で表したもの。移動の途中の計算はこの形で行う */
interface Shot { target: THREE.Vector3; distance: number; /** 見ている方角。北が 0、東が π/2 */ heading: number; /** 見下ろす角度。真上からが π/2 */ pitch: number }

export interface Insets { left: number; right: number; top: number; bottom: number }

/** 注視点を動かせる範囲の既定（原点からの m）。測った範囲の外まで流れていかないようにする */
const REACH = 1000;
const MAX_PITCH = Math.PI / 2;

const shotOf = ({ position: p, target: t }: View): Shot => {
  const dx = t[0] - p[0], dz = t[2] - p[2], flat = Math.hypot(dx, dz), dy = p[1] - t[1];
  return { target: new THREE.Vector3(...t), distance: Math.hypot(flat, dy), heading: flat < 1e-3 ? 0 : Math.atan2(dx, -dz), pitch: Math.atan2(dy, flat) };
};

export class CameraRig {
  readonly camera = new THREE.PerspectiveCamera(36, 1, 1, 150000);
  readonly controls: OrbitControls;
  /** 画面の奥の方角（度。北が 0、時計回り）が1度以上変わったとき */
  onHeading: (deg: number) => void = () => {};
  /** 注視点のあたりの縮尺（画面の1画素が何 m か）が 2% 以上変わったとき */
  onScale: (metersPerPixel: number) => void = () => {};
  private tween: { from: Shot; to: Shot; start: number; ms: number; ease: "out" | "inOut" } | null = null;
  private insets: Insets = { left: 0, right: 0, top: 0, bottom: 0 };
  private w = 1;
  private h = 1;
  private heading = NaN;
  private scale = NaN;
  private before = new THREE.Matrix4();
  private planned = false;
  /** 初めの視点。まだ動かしていない間は、画面や板の大きさが決まるたびに、空いている所に合わせ直す */
  private first: View | null;
  private readonly reduce = window.matchMedia("(prefers-reduced-motion: reduce)");

  /** reach は注視点を動かせる範囲。ground は地面の高さで、渡すとカメラが地面の下へもぐらない */
  constructor(canvas: HTMLCanvasElement, home: View, private reach = REACH, private ground?: (x: number, z: number) => number) {
    const c = this.controls = new OrbitControls(this.camera, canvas);
    c.enableDamping = true;
    c.dampingFactor = 0.08;
    c.zoomToCursor = true;
    c.screenSpacePanning = false;
    c.minDistance = 45;
    c.maxDistance = 4200;
    c.maxPolarAngle = THREE.MathUtils.degToRad(87);
    c.rotateSpeed = 0.55;
    c.zoomSpeed = 1.1;
    c.keyPanSpeed = 28;
    c.listenToKeyEvents(canvas);
    this.first = home;
    this.apply(shotOf(home));
  }

  /** 真上から北を上にして見る表示か。このときは、ドラッグで地図のように動かす */
  get plan() { return this.planned; }
  /** 真上から見ているか、真上へ移っている途中か */
  get headedDown() { return (this.tween?.to ?? this.now()).pitch > MAX_PITCH - 0.15; }
  setPlan(on: boolean) {
    this.planned = on;
    const c = this.controls;
    c.enableRotate = !on;
    c.mouseButtons.LEFT = on ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE;
    c.mouseButtons.RIGHT = on ? THREE.MOUSE.ROTATE : THREE.MOUSE.PAN;
    c.touches.ONE = on ? THREE.TOUCH.PAN : THREE.TOUCH.ROTATE;
    c.touches.TWO = on ? THREE.TOUCH.DOLLY_PAN : THREE.TOUCH.DOLLY_ROTATE;
  }

  setSize(w: number, h: number) { this.w = w; this.h = h; this.project(); this.refit(); }
  setInsets(i: Insets) { this.insets = i; this.project(); this.refit(); }
  private refit() {
    if (!this.first) return;
    const to = shotOf(this.first);
    this.apply({ ...to, distance: this.fit(to.distance) });
  }
  private project() {
    const { left, right, top, bottom } = this.insets, c = this.camera;
    c.aspect = this.w / this.h;
    // 板のある側へ写す範囲をずらすと、注視点が空いている所の真ん中に来る
    c.setViewOffset(this.w, this.h, (right - left) / 2, (bottom - top) / 2, this.w, this.h);
    c.updateProjectionMatrix();
  }

  /** 空いている所が縦長のときは離れて、横の広がりが入るようにする */
  private fit(distance: number) {
    const { left, right, top, bottom } = this.insets, free = Math.max(120, this.w - left - right) / Math.max(120, this.h - top - bottom);
    return distance * Math.min(2.6, Math.max(1, 1.35 / free)) * Math.min(1.35, Math.max(1, this.h / Math.max(200, this.h - top - bottom)));
  }

  private now(): Shot {
    const p = this.camera.position, t = this.controls.target;
    return shotOf({ position: p.toArray() as Vec3, target: t.toArray() as Vec3 });
  }
  private apply({ target, distance, heading, pitch }: Shot) {
    const flat = Math.cos(pitch) * distance;
    this.controls.target.copy(target);
    // 真上ちょうどだと上の向きが決まらないので、ごくわずかに手前へ引く
    this.camera.position.set(target.x - Math.sin(heading) * Math.max(flat, 0.01), target.y + Math.sin(pitch) * distance, target.z + Math.cos(heading) * Math.max(flat, 0.01));
    this.controls.update();
  }

  /** 板に隠れていない所の、縦の画角（度）と横÷縦。その中に収まる視点を計算するのに使う */
  get lens(): { fov: number; aspect: number } {
    const { left, right, top, bottom } = this.insets, w = Math.max(120, this.w - left - right), h = Math.max(120, this.h - top - bottom);
    return { fov: 2 * THREE.MathUtils.radToDeg(Math.atan(Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * (h / Math.max(1, this.h)))), aspect: w / h };
  }

  /** 決めた視点へ移る。ms が 0 か、動きを減らす設定なら、一度に移す。fitted は、lens に合わせて計算済みの視点のとき */
  go(view: View, ms = 1100, fitted = false, ease: "out" | "inOut" = "inOut") {
    const to = shotOf(view);
    if (!fitted) to.distance = this.fit(to.distance);
    if (Math.abs(to.pitch - MAX_PITCH) < 1e-3) to.heading = 0;
    this.start(to, ms, ease);
  }
  private start(to: Shot, ms: number, ease: "out" | "inOut") {
    this.first = null;
    this.settle();
    if (!ms || this.reduce.matches) { this.tween = null; this.apply(to); return; }
    const from = this.now();
    // 向きは近い方へ回る
    to.heading = from.heading + THREE.MathUtils.euclideanModulo(to.heading - from.heading + Math.PI, Math.PI * 2) - Math.PI;
    this.tween = { from, to, start: performance.now(), ms, ease };
  }
  /** 注視点までの距離を scale 倍にする。長い時間をかければ、ゆっくり寄る動きになる */
  zoom(scale: number, ms = 260, ease: "out" | "inOut" = "out") {
    const to = this.tween?.to ?? this.now();
    this.start({ ...to, target: to.target.clone(), distance: THREE.MathUtils.clamp(to.distance * scale, this.controls.minDistance, this.controls.maxDistance) }, ms, ease);
  }
  /** 見ている所と距離は変えずに、向き（度）と見下ろす角度（度）だけを変える */
  turn({ heading, pitch }: { heading?: number; pitch?: number }, ms = 600) {
    const to = this.tween?.to ?? this.now(), rad = THREE.MathUtils.degToRad;
    this.start({ ...to, target: to.target.clone(), heading: heading === undefined ? to.heading : rad(heading), pitch: pitch === undefined ? to.pitch : rad(pitch) }, ms, "inOut");
  }
  setAutoRotate(on: boolean, speed = 0.35) {
    if (on) this.first = null;
    this.controls.autoRotate = on && !this.reduce.matches;
    this.controls.autoRotateSpeed = speed;
  }
  /** 操作が始まったら、途中の移動をやめる */
  cancel() { this.tween = null; this.first = null; }
  /** 手を離したあとの惰性を止める。残っていると、決めた視点からずれていく */
  private settle() {
    const c = this.controls, damping = c.enableDamping;
    c.enableDamping = false;
    c.update();
    c.enableDamping = damping;
  }

  /** 毎コマ呼ぶ。視点が動いたら true */
  update(dt: number, now: number): boolean {
    const c = this.controls, cam = this.camera;
    if (this.tween) {
      const { from, to, start, ms, ease } = this.tween, k = Math.min(1, (now - start) / ms), e = ease === "out" ? 1 - (1 - k) ** 3 : k * k * k * (k * (k * 6 - 15) + 10);
      const mix = THREE.MathUtils.lerp;
      this.apply({
        target: from.target.clone().lerp(to.target, e), heading: mix(from.heading, to.heading, e), pitch: mix(from.pitch, to.pitch, e),
        distance: Math.exp(mix(Math.log(from.distance), Math.log(to.distance), e)),
      });
      if (k >= 1) this.tween = null;
    } else {
      c.update(dt);
      const t = c.target, r = this.reach, x = THREE.MathUtils.clamp(t.x, -r, r), z = THREE.MathUtils.clamp(t.z, -r, r);
      if (x !== t.x || z !== t.z || t.y) { cam.position.x += x - t.x; cam.position.z += z - t.z; cam.position.y -= t.y; t.set(x, 0, z); }
    }
    const floor = Math.max(this.ground?.(cam.position.x, cam.position.z) ?? 0, 0);
    if (this.ground) cam.position.y = Math.max(cam.position.y, floor + 8);
    cam.near = THREE.MathUtils.clamp((cam.position.y - floor) * 0.12, 0.5, 40);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
    const moved = !this.before.equals(cam.matrixWorld);
    this.before.copy(cam.matrixWorld);
    if (moved || Number.isNaN(this.heading)) this.tell();
    return moved || !!this.tween || c.autoRotate;
  }
  private tell() {
    const t = this.controls.target, p = this.camera.position;
    // OrbitControls の回転の角度から求める（真上からでも向きが決まる）
    const deg = THREE.MathUtils.euclideanModulo(-THREE.MathUtils.radToDeg(this.controls.getAzimuthalAngle()), 360);
    if (Number.isNaN(this.heading) || Math.abs(deg - this.heading) >= 1) { this.heading = deg; this.onHeading(deg); }
    const scale = (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * p.distanceTo(t)) / this.h;
    if (Number.isNaN(this.scale) || Math.abs(scale / this.scale - 1) > 0.02) { this.scale = scale; this.onScale(scale); }
  }
  dispose() { this.controls.dispose(); }
}
