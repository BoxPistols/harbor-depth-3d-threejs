// 業務の対象物を3Dに重ねる：区画（地形に沿わせた面と枠）と、漁船の航跡（水面の線）。
// 名札はCSS2DRendererでHTMLとして重ねる。HTMLなので、クリック・フォーカス・読み上げがそのまま使える
import * as THREE from "three";
import { CSS2DObject } from "three/examples/jsm/renderers/CSS2DRenderer.js";
import { SIZE, depthAt, heightOf } from "./depth";
import type { Zone, ZoneStatus } from "../domain/zones";
import type { Boat } from "../domain/boats";

export interface ZoneView { zone: Zone; status: ZoneStatus }

/** 状態ごとの色（sRGB）。画面のCSSのトークンと意味をそろえる */
export const STATUS_COLOR: Record<ZoneStatus, string> = {
  danger: "#e0577e", caution: "#e8973a", ok: "#a7b4bc", fishing: "#a7b4bc",
};
const SELECTED = "#37c2e3";
const BOAT = "#7cc35a";
const SHORT: Record<ZoneStatus, string> = { danger: "下回る", caution: "注意", ok: "問題なし", fishing: "漁場" };

const world = (nx: number, nz: number) => ({ x: (nx - 0.5) * SIZE, z: (nz - 0.5) * SIZE });

export class Overlays {
  readonly group = new THREE.Group();
  onSelectZone: (id: string) => void = () => {};
  private labels: CSS2DObject[] = [];

  constructor(private getDepth: () => { depth: Float32Array; n: number; exag: number }) {}

  private y(x: number, z: number, lift: number) {
    const { depth, n, exag } = this.getDepth();
    const gx = (x / SIZE + 0.5) * (n - 1), gz = (z / SIZE + 0.5) * (n - 1);
    const d = depthAt(depth, n, gx, gz);
    return heightOf(Number.isNaN(d) ? 0 : d, exag) + lift;
  }

  /** 区画の面：細かい格子を地形の高さに沿わせる。透明にして、下の地形の色を残す */
  private zoneFill(z: Zone, color: string, opacity: number) {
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
    const m = new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(g, m);
    mesh.renderOrder = 1;
    return mesh;
  }

  private zoneOutline(z: Zone, color: string) {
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
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color }));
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
    // 角を丸めて航跡らしくする
    const curve = new THREE.CatmullRomCurve3(pts);
    const line = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(curve.getPoints(80)),
      new THREE.LineBasicMaterial({ color: BOAT, transparent: true, opacity: selected || !anySelected ? 1 : 0.3 }),
    );
    line.renderOrder = 3;
    const head = new THREE.Mesh(
      new THREE.ConeGeometry(0.06, 0.18, 12),
      new THREE.MeshBasicMaterial({ color: selected ? SELECTED : BOAT }),
    );
    const last = pts[pts.length - 1], prev = pts[pts.length - 2];
    head.position.copy(last).setY(0.1);
    head.rotation.z = -Math.PI / 2;
    head.rotation.y = -Math.atan2(last.z - prev.z, last.x - prev.x);
    const g = new THREE.Group();
    g.add(line, head);
    return g;
  }

  /** 表示し直す。選択が変わったときと、地形の形が変わったときに呼ぶ */
  set(views: ZoneView[], boats: Boat[], selectedZone: string | null, selectedBoat: string | null, visible: boolean) {
    this.clear();
    if (!visible) return;
    for (const v of views) {
      const sel = v.zone.id === selectedZone;
      const color = sel ? SELECTED : STATUS_COLOR[v.status];
      const base = v.status === "ok" || v.status === "fishing" ? 0.1 : 0.22;
      // 選んだ区画は枠と名札で示し、面は薄くして下の色（判定）を隠さない
      this.group.add(this.zoneFill(v.zone, color, sel ? 0.12 : base), this.zoneOutline(v.zone, color), this.label(v, sel));
    }
    for (const b of boats) this.group.add(this.boatTrack(b, b.id === selectedBoat, !!selectedBoat));
  }

  clear() {
    for (const l of this.labels) l.element.remove();
    this.labels = [];
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      (m.material as THREE.Material | undefined)?.dispose?.();
    });
    this.group.clear();
  }
}
