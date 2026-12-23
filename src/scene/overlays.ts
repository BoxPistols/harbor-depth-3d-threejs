// 業務の対象物を3Dに重ねる：区画（地形に沿わせた面と枠）と、漁船の航跡（水面の線）。
// 航跡は再生でき、船の位置まで線を伸ばし、船の下に魚群探知機の輪を出す。
// 名札はCSS2DRendererでHTMLとして重ねる。HTMLなので、クリック・フォーカス・読み上げがそのまま使える
import * as THREE from "three";
import { CSS2DObject } from "three/examples/jsm/renderers/CSS2DRenderer.js";
import { SIZE, depthAt, heightOf } from "./depth";
import type { Zone, ZoneStatus } from "../domain/zones";
import type { Boat } from "../domain/boats";
import { mark, type ThemePair } from "../design/tokens";
import { themeColor } from "../design/three";

export interface ZoneView { zone: Zone; status: ZoneStatus }

/** 状態ごとの色。値は src/design/tokens.ts の mark（3D の印の色）で、テーマごとに違う */
export const STATUS_MARK = { danger: mark.danger, caution: mark.caution, ok: mark.ok, fishing: mark.fishing } satisfies Record<ZoneStatus, ThemePair>;
/** 航跡を何区間に分けて描くか。再生はこの区間の単位で伸びる */
const TRACK_SEGMENTS = 120;
const SHORT: Record<ZoneStatus, string> = { danger: "下回る", caution: "注意", ok: "問題なし", fishing: "漁場" };

const world = (nx: number, nz: number) => ({ x: (nx - 0.5) * SIZE, z: (nz - 0.5) * SIZE });

export class Overlays {
  readonly group = new THREE.Group();
  onSelectZone: (id: string) => void = () => {};
  private labels: CSS2DObject[] = [];
  private tracks: { curve: THREE.CatmullRomCurve3; line: THREE.Line; ghost: THREE.Line; head: THREE.Mesh; ping: THREE.Mesh }[] = [];
  private progress = 1;
  /** 今のテーマ。色はこれで選ぶ。変えるときは setDark() を使う */
  private dark = false;
  /** 材質に色の組を覚えさせ、今のテーマの色を塗る。テーマが変わったら setDark() がこの組で塗り直す */
  private tint<M extends THREE.MeshBasicMaterial | THREE.LineBasicMaterial>(m: M, pair: ThemePair): M {
    m.userData.pair = pair;
    themeColor(pair, this.dark, m.color);
    return m;
  }

  constructor(private getDepth: () => { depth: Float32Array; n: number; exag: number }) {}

  private y(x: number, z: number, lift: number) {
    const { depth, n, exag } = this.getDepth();
    const gx = (x / SIZE + 0.5) * (n - 1), gz = (z / SIZE + 0.5) * (n - 1);
    const d = depthAt(depth, n, gx, gz);
    return heightOf(Number.isNaN(d) ? 0 : d, exag) + lift;
  }

  /** 区画の面：細かい格子を地形の高さに沿わせる。透明にして、下の地形の色を残す */
  private zoneFill(z: Zone, color: ThemePair, opacity: number) {
    const k = 24, pos: number[] = [], idx: number[] = [];
    for (let j = 0; j <= k; j++) {
      for (let i = 0; i <= k; i++) {
        const p = world(z.x0 + ((z.x1 - z.x0) * i) / k, z.z0 + ((z.z1 - z.z0) * j) / k);
        pos.push(p.x, this.y(p.x, p.z, 0.025), p.z);
      }
    }
    for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) {
      const a = j * (k + 1) + i;
      idx.push(a, a + k + 1, a + 1, a + 1, a + k + 1, a + k + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    // depthWriteを切ると、重なった透明な面どうしで描く順の問題が出にくい
    const m = this.tint(new THREE.MeshBasicMaterial({ transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide }), color);
    const mesh = new THREE.Mesh(g, m);
    mesh.renderOrder = 1;
    return mesh;
  }

  private zoneOutline(z: Zone, color: ThemePair) {
    const pts: THREE.Vector3[] = [];
    const corners: [number, number][] = [[z.x0, z.z0], [z.x1, z.z0], [z.x1, z.z1], [z.x0, z.z1], [z.x0, z.z0]];
    for (let c = 0; c < 4; c++) {
      const [ax, az] = corners[c], [bx, bz] = corners[c + 1];
      for (let t = 0; t < 1; t += 1 / 40) {
        const p = world(ax + (bx - ax) * t, az + (bz - az) * t);
        pts.push(new THREE.Vector3(p.x, this.y(p.x, p.z, 0.04), p.z));
      }
    }
    pts.push(pts[0].clone());
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), this.tint(new THREE.LineBasicMaterial(), color));
    line.renderOrder = 2;
    return line;
  }

  private label(v: ZoneView, selected: boolean) {
    const el = document.createElement("button");
    el.type = "button";
    el.className = `zlabel s-${v.status}${selected ? " is-selected" : ""}`;
    el.textContent = v.zone.name;
    const st = document.createElement("span");
    st.textContent = SHORT[v.status];
    el.append(st);
    el.setAttribute("aria-pressed", String(selected));
    el.addEventListener("click", (e) => { e.stopPropagation(); this.onSelectZone(v.zone.id); });
    el.addEventListener("pointerdown", (e) => e.stopPropagation());
    const obj = new CSS2DObject(el);
    const c = world((v.zone.x0 + v.zone.x1) / 2, v.zone.z0);
    obj.position.set(c.x, Math.max(0.15, this.y(c.x, c.z, 0.2)), c.z);
    this.labels.push(obj);
    return obj;
  }

  private boatTrack(b: Boat, selected: boolean, anySelected: boolean) {
    const pts = b.track.map(([nx, nz]) => { const p = world(nx, nz); return new THREE.Vector3(p.x, 0.03, p.z); });
    // 角を丸めて航跡らしくする。等間隔の点にして、再生の位置（距離の割合）と線の長さをそろえる
    const curve = new THREE.CatmullRomCurve3(pts);
    const opacity = selected || !anySelected ? 1 : 0.3;
    const geo = new THREE.BufferGeometry().setFromPoints(curve.getSpacedPoints(TRACK_SEGMENTS));
    const line = new THREE.Line(geo, this.tint(new THREE.LineBasicMaterial({ transparent: true, opacity }), mark.boat));
    line.renderOrder = 3;
    // 再生中だけ出す、これから通る道筋（薄い線）
    const ghost = new THREE.Line(geo.clone(), this.tint(new THREE.LineBasicMaterial({ transparent: true, opacity: opacity * 0.25 }), mark.boat));
    ghost.renderOrder = 3;
    const head = new THREE.Mesh(
      new THREE.ConeGeometry(0.06, 0.18, 12),
      this.tint(new THREE.MeshBasicMaterial(), selected ? mark.selected : mark.boat),
    );
    head.rotation.order = "YXZ";
    // 魚群探知機の音の輪。再生中に船の下で広がる
    const ping = new THREE.Mesh(
      new THREE.RingGeometry(0.85, 1, 40).rotateX(-Math.PI / 2),
      this.tint(new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }), mark.boat),
    );
    ping.renderOrder = 3;
    const g = new THREE.Group();
    g.add(ghost, line, head, ping);
    this.tracks.push({ curve, line, ghost, head, ping });
    return g;
  }

  /** 航跡の再生位置（0〜1、距離の割合）。1は航海の終わりで、いつもの表示 */
  setProgress(t: number) {
    this.progress = Math.min(1, Math.max(0, t));
    for (const tr of this.tracks) {
      const k = Math.max(2, Math.round(this.progress * TRACK_SEGMENTS) + 1);
      tr.line.geometry.setDrawRange(0, k);
      tr.ghost.visible = this.progress < 1;
      const at = Math.min(this.progress, 0.999);
      const p = tr.curve.getPointAt(at), d = tr.curve.getTangentAt(at);
      tr.head.position.copy(p).setY(0.1);
      // 円錐の先を進む向きへ向ける
      tr.head.rotation.set(0, -Math.atan2(d.z, d.x), -Math.PI / 2);
      tr.ping.position.copy(p).setY(0.02);
    }
  }

  /** 毎フレーム呼ぶ。再生中だけ、船の下の輪を広げる */
  tick(seconds: number, playing: boolean) {
    for (const tr of this.tracks) {
      const m = tr.ping.material as THREE.MeshBasicMaterial;
      // 再生中は船を大きくして、遠くからでも動きが追えるようにする
      tr.head.scale.setScalar(playing ? 2.2 : 1);
      if (!playing) { m.opacity = 0; continue; }
      const k = (seconds * 0.9) % 1;
      tr.ping.scale.setScalar(0.05 + k * 0.6);
      m.opacity = (1 - k) * 0.9;
    }
  }

  /** 表示し直す。選択が変わったときと、地形の形が変わったときに呼ぶ */
  set(views: ZoneView[], boats: Boat[], selectedZone: string | null, selectedBoat: string | null, visible: boolean) {
    this.clear();
    if (!visible) return;
    for (const v of views) {
      const sel = v.zone.id === selectedZone;
      const color = sel ? mark.selected : STATUS_MARK[v.status];
      const base = v.status === "ok" || v.status === "fishing" ? 0.1 : 0.22;
      // 選んだ区画は枠と名札で示し、面は薄くして下の色（判定）を隠さない
      this.group.add(this.zoneFill(v.zone, color, sel ? 0.12 : base), this.zoneOutline(v.zone, color), this.label(v, sel));
    }
    for (const b of boats) this.group.add(this.boatTrack(b, b.id === selectedBoat, !!selectedBoat));
    this.setProgress(this.progress); // 描き直しても、再生の位置は保つ
  }

  /**
   * テーマを変える。形も名札も作り直さず、材質の色だけを塗り直す
   * （名札を作り直すと、キーボードで名札に置いたフォーカスが外れるため）
   */
  setDark(dark: boolean) {
    if (dark === this.dark) return;
    this.dark = dark;
    this.group.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.MeshBasicMaterial | undefined;
      if (m?.userData?.pair) themeColor(m.userData.pair as ThemePair, dark, m.color);
    });
  }

  clear() {
    for (const l of this.labels) l.element.remove();
    this.labels = [];
    this.tracks = [];
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      (m.material as THREE.Material | undefined)?.dispose?.();
    });
    this.group.clear();
  }
}
