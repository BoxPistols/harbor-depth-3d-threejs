// 業務の対象物を港の海に重ねる：区画（枠と名札、選んだ区画の必要水深の面）、協力漁船の航跡と船、断面、指している地点の印。
// 名札は CSS2DRenderer で HTML として重ねる。HTML なので、クリック・フォーカス・読み上げがそのまま使える
import * as THREE from "three";
import { Line2 } from "three/examples/jsm/lines/Line2.js";
import { LineGeometry } from "three/examples/jsm/lines/LineGeometry.js";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import { CSS2DObject } from "three/examples/jsm/renderers/CSS2DRenderer.js";
import { mark, scene as SCENE, type ThemePair } from "../../design/tokens";
import { themeColor, threeColor } from "../../design/three";
import { centerOf } from "../../site/polygon";
import type { Pt } from "../../site/types";
import { paintFor } from "../engine/tone";

/** 画面の上の四角（CSS の画素。左・上・右・下） */
export type Box = [number, number, number, number];

export type ZoneMark = "danger" | "caution" | "ok" | "fishing";

export interface ZoneView {
  id: string;
  name: string;
  polygon: readonly Pt[];
  /** 必要水深（m）。漁場は null */
  need: number | null;
  status: ZoneMark;
}
export interface TrackView {
  id: string;
  name: string;
  track: readonly Pt[];
}
export interface PlaceView {
  name: string;
  x: number;
  z: number;
  y?: number;
  kind: "sea" | "port" | "land";
}

const SHORT: Record<ZoneMark, string> = { danger: "下回る", caution: "注意", ok: "問題なし", fishing: "漁場" };

/** 描く順。海の下に置く物は海より先、海の上に重ねる物は後 */
export const ORDER = { bed: 0, under: 2, sea: 10, wake: 12, fill: 14, line: 20, track: 24, section: 30, pointer: 40 } as const;

/** 折れ線の上の位置を、長さの割合で求める */
class Path {
  readonly total: number;
  private at: Float64Array;
  constructor(readonly points: readonly Pt[]) {
    this.at = new Float64Array(points.length);
    for (let i = 1; i < points.length; i++) this.at[i] = this.at[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
    this.total = this.at[points.length - 1];
  }
  /** t は 0〜1。向きは東が 0、南が π/2 */
  sample(t: number) {
    const d = Math.min(1, Math.max(0, t)) * this.total;
    let lo = 0, hi = this.points.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (this.at[m] <= d) lo = m; else hi = m; }
    const k = (d - this.at[lo]) / Math.max(1e-6, this.at[hi] - this.at[lo]), [ax, az] = this.points[lo], [bx, bz] = this.points[hi];
    // 向きは前後 6m でならす。折れ目で船が急に回らないようにする
    const near = (q: number) => { const e = Math.min(this.total, Math.max(0, q)); let i = lo; while (i > 0 && this.at[i] > e) i--; while (i < this.points.length - 2 && this.at[i + 1] < e) i++;
      const f = (e - this.at[i]) / Math.max(1e-6, this.at[i + 1] - this.at[i]); return [this.points[i][0] + (this.points[i + 1][0] - this.points[i][0]) * f, this.points[i][1] + (this.points[i + 1][1] - this.points[i][1]) * f]; };
    const a = near(d - 6), b = near(d + 6);
    return { x: ax + (bx - ax) * k, z: az + (bz - az) * k, angle: Math.atan2(b[1] - a[1], b[0] - a[0]), index: lo + k };
  }
}

/** 船の後ろに引く波。中央の泡の帯と、斜めに広がる2本の波。船が +x を向いているときの形で、原点が船尾 */
function createWake() {
  const geometry = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(-0.5, 0, 0).scale(150, 1, 90);
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uTime: { value: 0 }, uAlpha: { value: 0 }, uFoam: { value: new THREE.Color(0.62, 0.68, 0.68) } },
    vertexShader: "varying vec2 vP; void main() { vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
    fragmentShader: `
      uniform float uTime, uAlpha; uniform vec3 uFoam; varying vec2 vP;
      float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
      void main() {
        float back = -vP.x, side = abs(vP.y), fade = exp(-back / 55.) * smoothstep(150., 90., back);
        // 泡は水に残り、船だけが進む。模様は時間で後ろへ流す
        vec2 q = vec2(vP.x - uTime * 5., vP.y);
        float n = noise(q * vec2(.35, .9)) * .55 + noise(q * vec2(1.1, 2.3)) * .45;
        float strip = smoothstep(1.4 + back * .035, .3, side) * (.45 + .75 * n);
        float arm = back * .34 + 1.2, w = 1. + back * .035;
        float arms = exp(-pow((side - arm) / w, 2.)) * (.35 + .8 * noise(q * vec2(.12, .5))) * .75;
        float a = clamp(strip * exp(-back / 30.) + arms * fade, 0., 1.) * uAlpha;
        if (a < .004) discard;
        gl_FragColor = vec4(uFoam, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.renderOrder = ORDER.wake;
  return mesh;
}

type Tinted = THREE.Material & { color: THREE.Color };
const tmp = new THREE.Vector3();

interface Track {
  id: string;
  path: Path;
  line: Line2;
  ghost: Line2;
  casing: Line2;
  boat: THREE.Group;
  ping: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  wake: ReturnType<typeof createWake>;
}

export class PortOverlays {
  /** 海面の上に置く物 */
  readonly group = new THREE.Group();
  /** 海面の下に置く物。y は実寸の高さ（m）で、縦の強調は群ごと伸ばす */
  readonly under = new THREE.Group();
  /** 区画の名札を押し始めたときと、押したとき */
  onPressZone: (id: string, e: PointerEvent) => void = () => {};
  onSelectZone: (id: string, e: MouseEvent) => void = () => {};

  private zones = new THREE.Group();
  private zonesUnder = new THREE.Group();
  private trackGroup = new THREE.Group();
  private section = new THREE.Group();
  private sectionUnder = new THREE.Group();
  private pointer = new THREE.Group();
  private placeGroup = new THREE.Group();
  private tracks: Track[] = [];
  /** 区画の名札。面や枠と違い、作り直さずに使い続ける（作り直すと、キーボードのフォーカスが失われる） */
  private zoneLabels = new THREE.Group();
  private labels: { object: CSS2DObject; el: HTMLElement; priority: number; w: number; h: number; zone?: string }[] = [];
  private boatModel: THREE.Object3D | null = null;
  private dark = false;
  private progress = 1;
  private playing = false;
  private lastLayout = -Infinity;
  private covers: Box[] = [];
  /** 名札を最後に並べたときのカメラ */
  private laid = new THREE.Matrix4();

  /** heightAt は海底の高さ（m。海面より下が負） */
  constructor(private heightAt: (x: number, z: number) => number) {
    this.group.add(this.zones, this.zoneLabels, this.trackGroup, this.section, this.pointer, this.placeGroup);
    this.under.add(this.zonesUnder, this.sectionUnder);
    this.pointer.visible = false;
    this.buildPointer();
  }

  // ---- 色 ----

  /** 材質に色の組を覚えさせ、今のテーマの色を塗る。画面全体の明るさの変換を通っても、凡例と同じ色に見えるように逆をかける */
  private tint<M extends Tinted>(m: M, pair: ThemePair): M {
    m.userData.pair = pair;
    m.color.copy(paintFor(themeColor(pair, this.dark)));
    return m;
  }
  private plain<M extends Tinted>(m: M, value: string): M {
    m.color.copy(paintFor(threeColor(value)));
    return m;
  }
  private line(points: number[], width: number, order: number, options: { opacity?: number; dashed?: boolean } = {}) {
    const g = new LineGeometry();
    g.setPositions(points);
    const m = new LineMaterial({ linewidth: width, transparent: true, opacity: options.opacity ?? 1, depthWrite: false, dashed: !!options.dashed, dashSize: 6, gapSize: 5 });
    const l = new Line2(g, m);
    if (options.dashed) l.computeLineDistances();
    l.renderOrder = order;
    l.frustumCulled = false;
    return l;
  }

  setDark(dark: boolean) {
    if (dark === this.dark) return;
    this.dark = dark;
    for (const root of [this.group, this.under]) root.traverse((o) => {
      const m = (o as THREE.Mesh).material as Tinted | undefined;
      if (m?.userData?.pair) m.color.copy(paintFor(themeColor(m.userData.pair as ThemePair, dark)));
    });
  }

  setExag(e: number) { this.under.scale.y = e; }

  // ---- 区画 ----

  /**
   * 区画を描き直す。filled は面も塗るか（水が濁って海底の色が見えない表示のとき）。
   * 選んだ区画には、必要水深の高さの面と、海面からその面までの囲いを足す。面より上に出ている海底が、足りない所
   */
  setZones(views: ZoneView[], selected: string | null, filled: boolean) {
    this.clearLabels((l) => l.zone !== undefined && !views.some((v) => v.id === l.zone));
    this.empty(this.zones);
    this.empty(this.zonesUnder);
    views.forEach((v, i) => {
      const isSelected = v.id === selected, pair = isSelected ? mark.selected : mark[v.status];
      const ring = [...v.polygon, v.polygon[0]], flat = ring.flatMap(([x, z]) => [x, 0.9, z]);
      // 写真の明るい所でも暗い所でも読めるように、暗い縁を敷いてから色の線を引く
      const casing = this.line(flat, isSelected ? 5.5 : 3.5, ORDER.line, { opacity: 0.32 });
      this.plain(casing.material, SCENE.lineCasing);
      const outline = this.line(flat, isSelected ? 3 : 2, ORDER.line + 1);
      this.tint(outline.material, pair);
      this.zones.add(casing, outline);
      // 面はごく薄くする。実際の見た目では、水面の表情を残すことを優先する
      if (filled) this.zones.add(this.face(v.polygon, 0.7, pair, isSelected ? 0.2 : v.status === "danger" ? 0.1 : 0.05, ORDER.fill));
      if (isSelected) this.zonesUnder.add(...this.basin(v));
      this.zoneLabel(v, isSelected, i);
    });
    this.lastLayout = -Infinity;
  }

  /** 平らな面 */
  private face(polygon: readonly Pt[], y: number, pair: ThemePair, opacity: number, order: number) {
    const g = new THREE.ShapeGeometry(new THREE.Shape(polygon.map(([x, z]) => new THREE.Vector2(x, -z)))).rotateX(-Math.PI / 2).translate(0, y, 0);
    const mesh = new THREE.Mesh(g, this.tint(new THREE.MeshBasicMaterial({ transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide }), pair));
    mesh.renderOrder = order;
    return mesh;
  }

  private basin(v: ZoneView): THREE.Object3D[] {
    // 囲い：海面から海底まで。上ほど濃くして、どこまでが区画かを横からも読めるようにする
    const pos: number[] = [], col: number[] = [], idx: number[] = [];
    for (let e = 0; e < v.polygon.length; e++) {
      const [ax, az] = v.polygon[e], [bx, bz] = v.polygon[(e + 1) % v.polygon.length];
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 6)), base = pos.length / 3;
      for (let i = 0; i <= n; i++) {
        const x = ax + ((bx - ax) * i) / n, z = az + ((bz - az) * i) / n;
        pos.push(x, 0, z, x, Math.min(this.heightAt(x, z), -(v.need ?? 0)), z);
        col.push(1, 1, 1, 0.42, 1, 1, 1, 0.03);
        if (i < n) { const k = base + i * 2; idx.push(k, k + 1, k + 2, k + 2, k + 1, k + 3); }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(col, 4));
    g.setIndex(idx);
    const curtain = new THREE.Mesh(g, this.tint(new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide }), mark.selected));
    curtain.renderOrder = ORDER.under + 1;
    if (v.need === null) return [curtain];
    const rim = this.line([...v.polygon, v.polygon[0]].flatMap(([x, z]) => [x, -v.need!, z]), 1.5, ORDER.under + 2, { opacity: 0.9 });
    this.tint(rim.material, mark.selected);
    return [this.face(v.polygon, -v.need, mark.selected, 0.2, ORDER.under), curtain, rim];
  }

  private zoneLabel(v: ZoneView, selected: boolean, priority: number) {
    const [x, z] = centerOf(v.polygon), rank = selected ? -1 : priority;
    let label = this.labels.find((l) => l.zone === v.id);
    if (!label) {
      const button = document.createElement("button");
      button.type = "button";
      button.addEventListener("click", (e) => { e.stopPropagation(); this.onSelectZone(v.id, e); });
      button.addEventListener("pointerdown", (e) => { e.stopPropagation(); this.onPressZone(v.id, e); });
      this.zoneLabels.add(this.addLabel(button, x, 1, z, rank));
      label = this.labels[this.labels.length - 1];
      label.zone = v.id;
    }
    const { el } = label;
    label.priority = rank;
    label.w = label.h = 0; // 文字が変わるので、幅を測り直す
    label.object.position.set(x, 1, z);
    el.className = `zlabel s-${v.status}${selected ? " is-selected" : ""}`;
    const st = document.createElement("span");
    st.textContent = SHORT[v.status];
    el.replaceChildren(v.name, st);
    el.setAttribute("aria-pressed", String(selected));
  }

  // ---- 地名 ----

  setPlaces(places: PlaceView[]) {
    this.clearLabels((l) => l.el.classList.contains("plabel"));
    this.empty(this.placeGroup);
    places.forEach((p, i) => {
      const el = document.createElement("span");
      el.className = `plabel p-${p.kind}`;
      el.textContent = p.name;
      this.placeGroup.add(this.addLabel(el, p.x, p.y ?? 2, p.z, 100 + i));
    });
    this.lastLayout = -Infinity;
  }

  // ---- 名札の置き方 ----

  private addLabel(el: HTMLElement, x: number, y: number, z: number, priority: number) {
    const object = new CSS2DObject(el);
    object.position.set(x, y, z);
    object.center.set(0.5, 1);
    this.labels.push({ object, el, priority, w: 0, h: 0 });
    return object;
  }
  private clearLabels(which: (l: { el: HTMLElement; zone?: string }) => boolean) {
    for (const l of this.labels) if (which(l)) { l.object.removeFromParent(); l.el.remove(); }
    this.labels = this.labels.filter((l) => !which(l));
  }
  /** 板に隠れている所（CSS の画素。左・上・右・下）。ここに掛かる名札は、文字が板の下で切れるので点に縮める */
  setCovers(boxes: Box[]) { this.covers = boxes; this.lastLayout = -Infinity; }

  /** 重なる名札は、急ぐ区画を優先して残し、ほかは色の点だけに縮める（点も押せる）。3Dの左右の端で文字が切れるときも同じ。選んでいる区画は、いつも名前を出す */
  private layout(camera: THREE.Camera, width: number, height: number): boolean {
    let fresh = false;
    const placed: Box[] = [];
    for (const l of [...this.labels].sort((a, b) => a.priority - b.priority)) {
      if (!l.object.parent?.visible) continue;
      tmp.copy(l.object.position).project(camera);
      if (Math.abs(tmp.z) > 1) continue;
      // 作ったばかりの名札と、隠していた名札は、1回描かれるまで幅を測れない
      if (!l.el.isConnected || l.el.style.display === "none") fresh = true;
      if (!l.w) {
        // 点に縮めたままでは文字の幅が分からないので、元に戻してから、次に測る
        if (l.el.classList.contains("is-dot")) { l.el.classList.remove("is-dot"); fresh = true; continue; }
        if (!l.el.offsetWidth) continue;
        l.w = l.el.offsetWidth;
        l.h = l.el.offsetHeight;
      }
      const x = (tmp.x * 0.5 + 0.5) * width, y = (0.5 - tmp.y * 0.5) * height, box: Box = [x - l.w / 2 - 3, y - l.h - 3, x + l.w / 2 + 3, y + 3];
      const over = (p: Box) => p[0] < box[2] && p[2] > box[0] && p[1] < box[3] && p[3] > box[1];
      const hit = placed.some(over) || (l.priority >= 0 && (box[0] < 0 || box[2] > width || this.covers.some(over)));
      l.el.classList.toggle("is-dot", hit);
      if (!hit) placed.push(box);
    }
    return !fresh;
  }

  // ---- 航跡 ----

  /** 航跡の上を走る船の形（+x が船首、水面が y=0）。読み込めたときに渡す */
  setBoatModel(model: THREE.Object3D) {
    this.boatModel = model;
    for (const t of this.tracks) this.dress(t.boat);
  }
  private dress(boat: THREE.Group) {
    this.empty(boat, false);
    if (this.boatModel) boat.add(this.boatModel.clone());
    else boat.add(new THREE.Mesh(new THREE.ConeGeometry(2, 11, 4).rotateZ(-Math.PI / 2).scale(1, 0.4, 1), new THREE.MeshStandardMaterial({ color: new THREE.Color(0.75, 0.76, 0.76), roughness: 0.5 })));
  }

  setTracks(tracks: TrackView[], selected: string | null) {
    for (const t of this.tracks) this.empty(t.boat, false);
    this.empty(this.trackGroup);
    this.tracks = tracks.map((b) => {
      const strong = !selected || b.id === selected, pair = b.id === selected ? mark.selected : mark.boat;
      const flat = b.track.flatMap(([x, z]) => [x, 1.1, z]), path = new Path(b.track);
      const casing = this.line(flat, 5, ORDER.track, { opacity: strong ? 0.34 : 0.1 });
      this.plain(casing.material, SCENE.lineCasing);
      const ghost = this.line(flat, 1.5, ORDER.track + 1, { opacity: strong ? 0.4 : 0.15 });
      const line = this.line(flat, b.id === selected ? 3.5 : 2.5, ORDER.track + 2, { opacity: strong ? 1 : 0.35 });
      this.tint(ghost.material, pair);
      this.tint(line.material, pair);
      const ping = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 64).rotateX(-Math.PI / 2), this.tint(new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }), pair));
      ping.renderOrder = ORDER.track + 1;
      const boat = new THREE.Group(), wake = createWake();
      this.dress(boat);
      this.trackGroup.add(casing, ghost, line, wake, ping, boat);
      return { id: b.id, path, line, ghost, casing, boat, ping, wake };
    });
    this.setProgress(this.progress);
  }

  /** 航跡の再生位置（0〜1、距離の割合）。1は航海の終わりで、いつもの表示 */
  setProgress(t: number) {
    this.progress = Math.min(1, Math.max(0, t));
    for (const tr of this.tracks) {
      const p = tr.path.sample(this.progress), n = tr.path.points.length - 1;
      tr.line.geometry.instanceCount = tr.casing.geometry.instanceCount = Math.max(1, Math.min(n, Math.ceil(p.index)));
      tr.ghost.visible = this.progress < 1;
      tr.boat.position.set(p.x, 0, p.z);
      tr.boat.rotation.y = -p.angle;
      tr.wake.position.set(p.x, 0.35, p.z);
      tr.wake.rotation.y = -p.angle;
      tr.ping.position.set(p.x, 0.6, p.z);
    }
  }
  setPlaying(playing: boolean) { this.playing = playing; }
  /** i番目の船の今の位置 */
  boatAt(i: number, t = this.progress) { return this.tracks[i]?.path.sample(t) ?? null; }
  get boatCount() { return this.tracks.length; }

  // ---- 断面 ----

  /** 断面の線を引く。profile は端から端までの高さ（m）を並べたもの。null で消す */
  setSection(a: Pt | null, b: Pt | null) {
    this.clearLabels((l) => l.el.classList.contains("slabel"));
    this.empty(this.section);
    this.empty(this.sectionUnder);
    if (!a) return;
    const pin = (p: Pt, name: string) => {
      const el = document.createElement("span");
      el.className = "slabel";
      el.textContent = name;
      this.section.add(this.addLabel(el, p[0], 1, p[1], -10));
    };
    pin(a, "A");
    if (!b) return;
    pin(b, "B");
    const n = Math.max(2, Math.min(400, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2))), bed: number[] = [], pos: number[] = [], col: number[] = [], idx: number[] = [];
    for (let i = 0; i <= n; i++) {
      const x = a[0] + ((b[0] - a[0]) * i) / n, z = a[1] + ((b[1] - a[1]) * i) / n, h = Math.min(0, this.heightAt(x, z));
      bed.push(x, h + 0.08, z);
      pos.push(x, 0, z, x, h, z);
      col.push(1, 1, 1, 0.34, 1, 1, 1, 0.12);
      if (i < n) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(col, 4));
    g.setIndex(idx);
    const sheet = new THREE.Mesh(g, this.plain(new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide }), SCENE.sectionLine));
    sheet.renderOrder = ORDER.under + 1;
    const draped = this.line(bed, 2.5, ORDER.section), top = this.line([a[0], 1, a[1], b[0], 1, b[1]], 2, ORDER.section, { dashed: true });
    this.plain(draped.material, SCENE.sectionLine);
    this.plain(top.material, SCENE.sectionLine);
    this.sectionUnder.add(sheet, draped);
    this.section.add(top);
  }

  // ---- 指している地点 ----

  private buildPointer() {
    const white = () => this.plain(new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.95, depthWrite: false, depthTest: false, side: THREE.DoubleSide }), SCENE.sectionLine);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.8, 1, 48).rotateX(-Math.PI / 2), white()), dot = new THREE.Mesh(new THREE.CircleGeometry(0.22, 24).rotateX(-Math.PI / 2), white());
    ring.renderOrder = dot.renderOrder = ORDER.pointer;
    this.pointer.add(ring, dot);
  }
  setPointer(p: { x: number; y: number; z: number } | null) {
    this.pointer.visible = !!p;
    if (p) this.pointer.position.set(p.x, p.y, p.z);
  }

  // ---- 毎コマ ----

  setVisible(o: { zones?: boolean; tracks?: boolean; places?: boolean }) {
    if (o.zones !== undefined) this.zones.visible = this.zoneLabels.visible = this.zonesUnder.visible = o.zones;
    if (o.tracks !== undefined) this.trackGroup.visible = o.tracks;
    if (o.places !== undefined) this.placeGroup.visible = o.places;
    this.lastLayout = -Infinity;
  }

  /** time は秒、now はミリ秒。width と height は画面の大きさ（CSS の画素）。名札を並べ直すために、もう1回描いてほしいときは true */
  update(camera: THREE.PerspectiveCamera, time: number, now: number, width: number, height: number): boolean {
    const px = (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) / height;
    if (this.pointer.visible) this.pointer.scale.setScalar(camera.position.distanceTo(this.pointer.position) * px * 9);
    if (this.trackGroup.visible) for (const t of this.tracks) {
      // 遠くから見ても船だと分かるよう、画面で 20 画素より小さくなるときは大きくする（近づけば実寸）
      const s = Math.min(9, Math.max(1, (camera.position.distanceTo(t.boat.position) * px * 24) / 12));
      t.boat.scale.setScalar(s);
      t.boat.position.y = Math.sin(time * 1.3 + t.path.total) * 0.08 * s;
      t.boat.rotation.z = Math.sin(time * 1.1 + t.path.total) * 0.02;
      t.wake.scale.set(s, 1, s);
      const w = t.wake.material.uniforms;
      w.uTime.value = time / s;
      w.uAlpha.value += ((this.playing ? 0.85 : 0) - w.uAlpha.value) * 0.12;
      t.wake.visible = w.uAlpha.value > 0.01;
      const k = (time * 0.8) % 1;
      t.ping.visible = this.playing;
      t.ping.scale.setScalar((3 + k * 26) * Math.sqrt(s));
      t.ping.material.opacity = (1 - k) * 0.8;
    }
    if (now - this.lastLayout <= 180) return !this.laid.equals(camera.matrixWorld);
    this.laid.copy(camera.matrixWorld);
    const done = this.layout(camera, width, height);
    this.lastLayout = done ? now : -Infinity;
    return !done;
  }

  // ---- 片付け ----

  private empty(root: THREE.Object3D, deep = true) {
    if (deep) root.traverse((o) => {
      if (this.boatModel && this.isBoat(o)) return;
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      (m.material as THREE.Material | undefined)?.dispose?.();
    });
    root.clear();
  }
  /** 船の形は全部の航跡で使い回しているので、ここでは捨てない */
  private isBoat(o: THREE.Object3D) {
    for (let p: THREE.Object3D | null = o; p; p = p.parent) if (this.tracks.some((t) => t.boat === p)) return true;
    return false;
  }
  dispose() {
    for (const l of this.labels) l.el.remove();
    this.labels = [];
    this.empty(this.group);
    this.empty(this.under);
  }
}
