// 港の構造物：防波堤（消波ブロック付き）・港口の灯台・船だまりに着いた漁船・岸の建物。
// 水深の判定には使わない見た目だけの部品。座標は格子の割合（0〜1）で書き、3Dの座標に直して置く
import * as THREE from "three";
import { harbor as H } from "../design/tokens";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { SIZE, heightOf } from "./depth";

const LAND_Y = heightOf(NaN, 1);
const BODY_DEPTH = 1.7;
const wx = (x: number) => (x - 0.5) * SIZE;
const wz = (z: number) => (z - 0.5) * SIZE;

/** 防波堤の通り道（格子の割合）と、外海の側（進む向きの右=1・左=-1） */
const BREAKWATERS: { path: [number, number][]; outside: 1 | -1; light: "red" | "white" }[] = [
  // 西：岸から南へ延び、東へ折れる。港へ入る船から見て右手なので、灯台は赤
  { path: [[0.07, 0.86], [0.07, 0.52], [0.3, 0.52]], outside: -1, light: "red" },
  // 東：岸から南へ延び、西へ折れる。左手なので白
  { path: [[0.62, 0.88], [0.62, 0.56], [0.55, 0.56]], outside: 1, light: "white" },
];

/** 船だまりに着いている漁船（向きはラジアン。0＝船首が沖＝南、船尾を岸壁に着ける） */
const MOORED: { x: number; z: number; rot: number; hull: string }[] = [
  ...[0.36, 0.38, 0.4, 0.42, 0.45, 0.47, 0.49].map((x, i) => ({ x, z: 0.871, rot: 0, hull: i % 3 === 1 ? H.hullBlue : H.hullWhite })),
  { x: 0.505, z: 0.78, rot: Math.PI / 2, hull: H.hullWhite },
  { x: 0.505, z: 0.74, rot: Math.PI / 2, hull: H.hullRed },
];

/** 岸の建物（格子の割合の範囲と、高さ） */
const BUILDINGS: { x0: number; x1: number; z0: number; z1: number; h: number; roof: string }[] = [
  { x0: 0.53, x1: 0.6, z0: 0.89, z1: 0.95, h: 0.1, roof: H.roof }, // 荷さばき所
  { x0: 0.25, x1: 0.32, z0: 0.89, z1: 0.96, h: 0.14, roof: H.roof }, // 倉庫
  { x0: 0.68, x1: 0.74, z0: 0.92, z1: 0.97, h: 0.18, roof: H.roofBrick }, // 製氷施設
  { x0: 0.14, x1: 0.18, z0: 0.9, z1: 0.94, h: 0.08, roof: H.roof }, // 事務所
];

export function buildHarbor(): THREE.Group {
  const g = new THREE.Group();
  g.name = "harbor";
  const concrete = new THREE.MeshStandardMaterial({ color: H.concrete, roughness: 0.85 });
  // 水に浸かる本体は、上面より暗いコンクリート（壁が白く浮かないように）
  const caisson = new THREE.MeshStandardMaterial({ color: H.caisson, roughness: 0.95 });
  const block = new THREE.MeshStandardMaterial({ color: H.block, roughness: 0.95, flatShading: true });
  const wall = new THREE.MeshStandardMaterial({ color: H.wall, roughness: 0.8 });

  // ---- 防波堤：本体（ケーソン）＋外海の側の胸壁＋消波ブロック ----
  const blocks: THREE.Matrix4[] = [];
  const rnd = mulberry32(7);
  const top = 0.16, width = 0.2;
  for (const bw of BREAKWATERS) {
    for (let i = 0; i < bw.path.length - 1; i++) {
      const [ax, az] = bw.path[i], [bx, bz] = bw.path[i + 1];
      const a = new THREE.Vector2(wx(ax), wz(az)), b = new THREE.Vector2(wx(bx), wz(bz));
      const d = b.clone().sub(a), len = d.length();
      d.normalize();
      const out = new THREE.Vector2(-d.y, d.x).multiplyScalar(bw.outside);
      const angle = Math.atan2(d.x, d.y);
      const mid = a.clone().add(b).multiplyScalar(0.5);
      // 角で途切れないよう、幅の分だけ長くする
      // 本体は海底の少し下まで（先端の水深は最大13m前後。強調12倍で1.56単位）。深くすると描く面が増えて重い
      const body = new THREE.Mesh(new THREE.BoxGeometry(width, top + BODY_DEPTH, len + width), caisson);
      body.position.set(mid.x, (top - BODY_DEPTH) / 2 - 0.01, mid.y);
      body.rotation.y = angle;
      const deck = new THREE.Mesh(new THREE.BoxGeometry(width, 0.02, len + width), concrete);
      deck.position.set(mid.x, top - 0.01, mid.y);
      deck.rotation.y = angle;
      const parapet = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.07, len + width), concrete);
      parapet.position.set(mid.x + out.x * (width / 2 - 0.02), top + 0.035, mid.y + out.y * (width / 2 - 0.02));
      parapet.rotation.y = angle;
      g.add(body, deck, parapet);
      // 消波ブロック：外海の側に2列。大きさと向きを少しずつ変えて、積み上げた形にする
      for (let s = 0; s <= len; s += 0.05) {
        for (let row = 0; row < 2; row++) {
          const off = width / 2 + 0.04 + row * 0.07 + (rnd() - 0.5) * 0.02;
          const p = a.clone().add(d.clone().multiplyScalar(s)).add(out.clone().multiplyScalar(off));
          const m = new THREE.Matrix4().compose(
            new THREE.Vector3(p.x, 0.04 - row * 0.07 + (rnd() - 0.5) * 0.03, p.y),
            new THREE.Quaternion().setFromEuler(new THREE.Euler(rnd() * 6.28, rnd() * 6.28, rnd() * 6.28)),
            new THREE.Vector3().setScalar(0.04 + rnd() * 0.012),
          );
          blocks.push(m);
        }
      }
    }
    // 先端の灯台
    const [hx, hz] = bw.path[bw.path.length - 1];
    g.add(lighthouse(wx(hx), wz(hz), top, bw.light));
  }
  const inst = new THREE.InstancedMesh(new THREE.TetrahedronGeometry(1, 0), block, blocks.length);
  blocks.forEach((m, i) => inst.setMatrixAt(i, m));
  inst.instanceMatrix.needsUpdate = true;

  // ---- 船だまりの漁船 ----
  const hullGeo = boatHull();
  const cabinGeo = new THREE.BoxGeometry(0.035, 0.035, 0.04);
  const cabinMat = new THREE.MeshStandardMaterial({ color: H.cabin, roughness: 0.6 });
  const mats = new Map<string, THREE.MeshStandardMaterial>();
  for (const b of MOORED) {
    const mat = mats.get(b.hull) ?? new THREE.MeshStandardMaterial({ color: b.hull, roughness: 0.55 });
    mats.set(b.hull, mat);
    const boat = new THREE.Group();
    const hull = new THREE.Mesh(hullGeo, mat);
    const cabin = new THREE.Mesh(cabinGeo, cabinMat);
    cabin.position.set(0, 0.052, 0.025);
    boat.add(hull, cabin);
    boat.position.set(wx(b.x), -0.01, wz(b.z));
    boat.rotation.y = b.rot;
    boat.scale.setScalar(1.25); // 遠くからも船と分かる大きさに（約24m）
    g.add(boat);
  }

  // ---- 岸の建物（壁と、少しはみ出す屋根） ----
  for (const b of BUILDINGS) {
    const w = (b.x1 - b.x0) * SIZE, dz = (b.z1 - b.z0) * SIZE;
    const body = new THREE.Mesh(new THREE.BoxGeometry(w, b.h, dz), wall);
    body.position.set(wx((b.x0 + b.x1) / 2), LAND_Y + b.h / 2, wz((b.z0 + b.z1) / 2));
    const roof = new THREE.Mesh(new THREE.BoxGeometry(w + 0.03, 0.015, dz + 0.03), new THREE.MeshStandardMaterial({ color: b.roof, roughness: 0.7 }));
    roof.position.set(body.position.x, LAND_Y + b.h + 0.0075, body.position.z);
    g.add(body, roof);
  }

  // 部品ごとに描くと、描画の回数（影の分も含めて）が100回を超えて重い。
  // 色を頂点に移して1つの形にまとめ、消波ブロック（インスタンス）と合わせて2回で描く
  const out = new THREE.Group();
  out.name = "harbor";
  const merged = bake(g);
  // 影は受けるだけで落とさない。影の地図に描く分が増えると、GPUの無いCI（ソフトウェア描画）で1コマが大きく遅れる
  merged.receiveShadow = true;
  out.add(merged, inst);
  return out;
}

/** グループの中の形を、位置と色を焼き込んで1つのメッシュにする */
function bake(g: THREE.Group): THREE.Mesh {
  g.updateMatrixWorld(true);
  const parts: THREE.BufferGeometry[] = [];
  g.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const geo = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
    geo.applyMatrix4(m.matrixWorld);
    for (const k of Object.keys(geo.attributes)) if (k !== "position" && k !== "normal") geo.deleteAttribute(k);
    geo.clearGroups();
    const c = (m.material as THREE.MeshStandardMaterial).color, n = geo.attributes.position.count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
    geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
    parts.push(geo);
  });
  const merged = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  g.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.geometry.dispose();
    (m.material as THREE.Material).dispose();
  });
  if (!merged) throw new Error("港の構造物の形をまとめられませんでした");
  return new THREE.Mesh(merged, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }));
}

/** 灯台：白か赤の塔と、上の灯室 */
function lighthouse(x: number, z: number, base: number, kind: "red" | "white") {
  const g = new THREE.Group();
  const color = kind === "red" ? H.lighthouseRed : H.lighthouseWhite;
  const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 0.34, 16), new THREE.MeshStandardMaterial({ color, roughness: 0.6 }));
  tower.position.y = base + 0.17;
  const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.05, 12), new THREE.MeshStandardMaterial({ color: H.lamp, emissive: kind === "red" ? H.lampGlowRed : H.lampGlowWhite }));
  lamp.position.y = base + 0.365;
  const cap = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.04, 12), new THREE.MeshStandardMaterial({ color: H.cap }));
  cap.position.y = base + 0.41;
  g.add(tower, lamp, cap);
  g.position.set(x, 0, z);
  return g;
}

/** 漁船の船体：船首のとがった平面形を押し出す（長さ0.16＝約19m） */
function boatHull() {
  const s = new THREE.Shape();
  s.moveTo(-0.022, -0.08);
  s.lineTo(0.022, -0.08);
  s.lineTo(0.024, 0.03);
  s.quadraticCurveTo(0.02, 0.07, 0, 0.085);
  s.quadraticCurveTo(-0.02, 0.07, -0.024, 0.03);
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, { depth: 0.035, bevelEnabled: false });
  // 押し出しはz方向なので、上（y）へ向け直す
  geo.rotateX(-Math.PI / 2);
  return geo;
}

/** 決まった並びの乱数（毎回同じ形にする） */
function mulberry32(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
