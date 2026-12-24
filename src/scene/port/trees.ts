// 木と生け垣：点群から1本ずつ拾った位置・高さ・樹冠の広さ・色（trees.bin）に、数種類の形を使い回して植える。
// 近くは葉の板を重ねた形、遠くは樹冠のかたまりだけの軽い形に替える。松・広葉樹の別は、高さと場所からの見立て
import * as THREE from "three";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Tier } from "../engine/types";
import { patch } from "../engine/patch";
import type { ScenePart } from "./types";

type V3 = [number, number, number];
interface Lobe { c: V3; r: number; f: number }
interface Shape { h: number; r: number; trunk: [radius: number, top: number] | null; lobes: Lobe[]; cards: number; leaf: number }
export interface Woods { count: number; x: Float32Array; z: Float32Array; y: Float32Array; h: Float32Array; r: Float32Array; kind: Uint8Array; color: Float32Array }

/** 位置の範囲（m）。trees.bin の x・z は、この範囲を 65535 等分した整数 */
const RANGE = 819.2;
/** 段ごとの、描く本数の上限と、葉の板・細かいかたまりを使う距離（m、画角45°のとき） */
const LEVEL: Record<Tier, { most: number; leaf: number; mass: number }> = {
  high: { most: 20000, leaf: 230, mass: 620 },
  medium: { most: 5200, leaf: 90, mass: 380 },
  low: { most: 1300, leaf: 0, mass: 0 },
};

export function decodeTrees(buf: ArrayBuffer): Woods {
  const v = new DataView(buf), n = v.getUint32(0, true);
  let at = 4;
  const read = (size: number, get: (o: number) => number) => { const a = new Float32Array(n); for (let i = 0; i < n; i++) a[i] = get(at + i * size); at += n * size; return a; };
  const place = (o: number) => (v.getUint16(o, true) / 65535) * 2 * RANGE - RANGE;
  const x = read(2, place), z = read(2, place), y = read(2, (o) => v.getInt16(o, true) / 100), h = read(1, (o) => v.getUint8(o) / 10), r = read(1, (o) => v.getUint8(o) / 20);
  const kind = new Uint8Array(buf, at, n), color = new Float32Array(n * 3), c = new THREE.Color();
  at += n;
  for (let i = 0; i < n; i++) {
    c.setRGB(v.getUint8(at + i) / 255, v.getUint8(at + n + i) / 255, v.getUint8(at + 2 * n + i) / 255, THREE.SRGBColorSpace);
    color.set([c.r, c.g, c.b], i * 3);
  }
  return { count: n, x, z, y, h, r, kind, color };
}

function random(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** 葉の柄。左半分は松の葉の束、右半分は広い葉。色は明るさのむらだけで、葉の色は木ごとに掛ける */
function leaves(): THREE.DataTexture {
  const N = 256, rnd = random(7), lum = new Float32Array(N * N).fill(0.6), alpha = new Float32Array(N * N);
  const dot = (x: number, y: number, l: number, x0: number) => {
    const i = Math.floor(x), j = Math.floor(y);
    if (i < x0 + 1 || i > x0 + 126 || j < 1 || j > 254) return;
    lum[j * N + i] = l; alpha[j * N + i] = 1;
  };
  for (let tile = 0; tile < 4; tile++) {
    const pine = tile < 2, x0 = pine ? 0 : 128, y0 = (tile % 2) * 128;
    const pick = (): [number, number] => { const a = rnd() * Math.PI * 2, q = Math.sqrt(rnd()) * (0.82 + 0.18 * Math.sin(a * 3 + tile)); return [64 + Math.cos(a) * q * 54, 64 + Math.sin(a) * q * 54]; };
    for (let k = 0, n = pine ? 88 : 230; k < n; k++) {
      const [cx, cy] = pick(), depth = 0.45 + 0.55 * (k / n), turn = rnd() * Math.PI * 2;
      if (pine) for (let m = 0; m < 17; m++) { // 枝先から放射状に出る葉の束
        const a = turn + (m / 17) * Math.PI * 1.7, l = 7 + rnd() * 5;
        for (let s = 0; s < l; s += 0.5) dot(x0 + cx + Math.cos(a) * s, y0 + cy + Math.sin(a) * s, depth * (0.7 + 0.3 * (s / l)), x0);
      } else { // 先のとがった葉
        const l = 5 + rnd() * 3.5, w = l * 0.42, ca = Math.cos(turn), sa = Math.sin(turn), tone = depth * (0.82 + 0.3 * rnd());
        for (let u = -l; u <= l; u += 0.5) for (let t = -w; t <= w; t += 0.5) if ((t / w) ** 2 < 1 - Math.abs(u / l) ** 1.6) dot(x0 + cx + u * ca - t * sa, y0 + cy + u * sa + t * ca, tone * (Math.abs(t) < 0.4 ? 0.86 : 1), x0);
      }
    }
  }
  for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) { lum[j * N + i] = 1; alpha[j * N + i] = 1; } // 幹と芯が使う、すき間の無い所
  // 縮小した絵でも葉の量が減らないよう、段ごとに、しきい値を越える割合をそろえる
  const share = (a: Float32Array, k: number) => { let n = 0; for (const v of a) if (v * k > 0.5) n++; return n / a.length; };
  const full = share(alpha, 1), mipmaps: { data: Uint8Array; width: number; height: number }[] = [];
  let l = lum, a = alpha;
  for (let n = N; n >= 1; n >>= 1) {
    let lo = 0.5, hi = 8;
    for (let i = 0; i < 12; i++) { const k = (lo + hi) / 2; if (share(a, k) < full) lo = k; else hi = k; }
    const d = new Uint8Array(n * n * 4), k = n === N ? 1 : hi;
    for (let i = 0; i < n * n; i++) { d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = Math.min(255, l[i] * 255); d[i * 4 + 3] = Math.min(255, a[i] * k * 255); }
    mipmaps.push({ data: d, width: n, height: n });
    const m = n >> 1, l2 = new Float32Array(m * m), a2 = new Float32Array(m * m);
    for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) {
      const q = [j * 2 * n + i * 2, j * 2 * n + i * 2 + 1, (j * 2 + 1) * n + i * 2, (j * 2 + 1) * n + i * 2 + 1];
      a2[j * m + i] = (a[q[0]] + a[q[1]] + a[q[2]] + a[q[3]]) / 4; l2[j * m + i] = (l[q[0]] + l[q[1]] + l[q[2]] + l[q[3]]) / 4;
    }
    l = l2; a = a2;
  }
  const t = new THREE.DataTexture(mipmaps[0].data, N, N);
  t.mipmaps = mipmaps as unknown as THREE.DataTexture["mipmaps"]; t.generateMipmaps = false;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}

/** 形は実寸（m）で作り、木ごとの高さと半径に伸び縮みさせる */
function shapes(): Shape[][] {
  const rnd = random(21), at = (a: number, d: number, y: number): V3 => [Math.cos(a) * d, y, Math.sin(a) * d], out: Shape[][] = [[], [], []];
  for (let v = 0; v < 2; v++) {
    const pine: Lobe[] = [{ c: [0.3, 10.8, -0.2], r: 1.25, f: 0.62 }];
    for (let i = 0; i < 8; i++) { const k = i / 7; pine.push({ c: at(i * 2.4 + v * 1.1, (1.25 + 0.75 * rnd()) * (1 - k * k * 0.5), 5.9 + 4.2 * k + rnd() * 0.6), r: 1.25 + 0.4 * rnd(), f: 0.55 + 0.12 * rnd() }); }
    out[0].push({ h: 12, r: 3, trunk: [0.19, 10.4], lobes: pine, cards: 9, leaf: 0 });
    const broad: Lobe[] = [{ c: [-0.2, 4.75, 0.2], r: 1.2, f: 0.9 }];
    for (const [n, y, d, r] of [[4, 3.7, 1.25, 1.3], [5, 2.3, 1.75, 1.3], [4, 1, 1.6, 1.15]]) for (let i = 0; i < n; i++) broad.push({ c: at((i / n) * Math.PI * 2 + y + v * 2 + rnd() * 0.5, d * (0.82 + 0.3 * rnd()), y + (rnd() - 0.5) * 0.7), r: r * (0.85 + 0.3 * rnd()), f: 0.92 });
    out[1].push({ h: 6, r: 3, trunk: [0.14, 3], lobes: broad, cards: 7, leaf: 1 });
    const shrub: Lobe[] = [{ c: [0.1, 1.15, 0], r: 0.6, f: 0.85 }];
    for (let i = 0; i < 5; i++) shrub.push({ c: at((i / 5) * Math.PI * 2 + v + rnd() * 0.5, 0.52 + 0.2 * rnd(), 0.55 + rnd() * 0.35), r: 0.52 + 0.16 * rnd(), f: 0.95 });
    out[2].push({ h: 1.8, r: 1.1, trunk: null, lobes: shrub, cards: 7, leaf: 1 });
  }
  return out;
}

class Leafage {
  position: number[] = []; normal: number[] = []; color: number[] = []; uv: number[] = []; index: number[] = [];
  constructor(private shape: Shape) {}
  private middle(): V3 { const { lobes: l } = this.shape, w = l.reduce((s, q) => s + q.r, 0); return [0, 1, 2].map((i) => l.reduce((s, q) => s + q.c[i] * q.r, 0) / w) as V3; }
  /** 樹冠の内側・下側ほど暗い（空が見えない） */
  private shade([x, y, z]: V3) {
    const s = this.shape, low = Math.min(...s.lobes.map((l) => l.c[1] - l.r * l.f)), k = THREE.MathUtils.clamp((y - low) / (s.h - low), 0, 1), d = Math.min(1, Math.hypot(x, z) / s.r);
    return 0.42 + 0.58 * Math.min(1, 0.72 * k + 0.45 * d * d);
  }
  private push(p: V3, n: V3, tone: number, uv: [number, number], tint: V3 = [1, 1, 1]) {
    const l = Math.hypot(...n) || 1;
    this.position.push(...p); this.normal.push(n[0] / l, n[1] / l, n[2] / l); this.color.push(tone * tint[0], tone * tint[1], tone * tint[2]); this.uv.push(...uv);
  }
  /** 幹。葉の色で割り戻しておき、木ごとの色を掛けたあとで樹皮の色に近づける */
  trunk(sides: number) {
    const t = this.shape.trunk;
    if (!t) return this;
    const k = this.position.length / 3, lean = 0.35;
    for (const [y, w] of [[-0.6, 1.25], [t[1] * 0.5, 0.85], [t[1], 0.4]]) for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2, x = Math.cos(a), z = Math.sin(a);
      this.push([x * t[0] * w + lean * (y / t[1]) ** 2, y, z * t[0] * w], [x, 0.1, z], 0.75, [0.004, 0.004], [1.25, 0.8, 1.1]);
    }
    for (let j = 0; j < 2; j++) for (let i = 0; i < sides; i++) { const a = k + j * sides + i, b = k + j * sides + ((i + 1) % sides); this.index.push(a, a + sides, b, b, a + sides, b + sides); }
    return this;
  }
  /** かたまりごとの芯。detail 0 で20面 */
  cores(scale: number, tone: number) {
    const g = mergeVertices(new THREE.IcosahedronGeometry(1, 0).deleteAttribute("uv").deleteAttribute("normal")), p = g.attributes.position, ix = g.index!, m = this.middle(), rnd = random(5);
    for (const l of this.shape.lobes) {
      const k = this.position.length / 3;
      for (let i = 0; i < p.count; i++) {
        const j = scale * (0.86 + 0.28 * rnd()), d: V3 = [p.getX(i), p.getY(i), p.getZ(i)], q: V3 = [l.c[0] + d[0] * l.r * j, l.c[1] + d[1] * l.r * l.f * j, l.c[2] + d[2] * l.r * j];
        this.push(q, [d[0] + (q[0] - m[0]) * 0.2, d[1] / l.f + 0.25, d[2] + (q[2] - m[2]) * 0.2], this.shade(q) * tone, [0.004, 0.004]);
      }
      for (let i = 0; i < ix.count; i++) this.index.push(k + ix.getX(i));
    }
    g.dispose();
    return this;
  }
  /** 樹冠ぜんたいを1つの面で包む。遠くの木と、近くの広葉樹の芯に使う */
  hull(detail: number, scale: number, tone: number, solid: "ico" | "oct" = "ico") {
    const raw = solid === "ico" ? new THREE.IcosahedronGeometry(1, detail) : new THREE.OctahedronGeometry(1, detail);
    const g = mergeVertices(raw.deleteAttribute("uv").deleteAttribute("normal")), p = g.attributes.position, m = this.middle(), k = this.position.length / 3;
    const s = this.shape;
    for (let i = 0; i < p.count; i++) {
      const d: V3 = [p.getX(i), p.getY(i), p.getZ(i)];
      let far = 0.35 * s.r;
      for (const l of s.lobes) { // 向き d の半直線が、かたまり（つぶれた球）から出る所
        const o = [m[0] - l.c[0], (m[1] - l.c[1]) / l.f, m[2] - l.c[2]], e = [d[0], d[1] / l.f, d[2]], a = e[0] ** 2 + e[1] ** 2 + e[2] ** 2, b = o[0] * e[0] + o[1] * e[1] + o[2] * e[2], c = o[0] ** 2 + o[1] ** 2 + o[2] ** 2 - l.r ** 2, D = b * b - a * c;
        if (D > 0) far = Math.max(far, (-b + Math.sqrt(D)) / a);
      }
      const q: V3 = [m[0] + d[0] * far * scale, m[1] + d[1] * far * scale, m[2] + d[2] * far * scale];
      p.setXYZ(i, ...q);
    }
    g.computeVertexNormals();
    const n = g.attributes.normal, ix = g.index!;
    for (let i = 0; i < p.count; i++) { const q: V3 = [p.getX(i), p.getY(i), p.getZ(i)]; this.push(q, [n.getX(i), n.getY(i) + 0.15, n.getZ(i)], this.shade(q) * tone, [0.004, 0.004]); }
    for (let i = 0; i < ix.count; i++) this.index.push(k + ix.getX(i));
    g.dispose(); raw.dispose();
    return this;
  }
  /** 葉の板。かたまりの表面に、外向きを中心にばらした角度で置く */
  cards(seed: number) {
    const rnd = random(seed), m = this.middle(), s = this.shape;
    for (const l of s.lobes) for (let i = 0; i < s.cards; i++) {
      const y = 1 - (2 * (i + 0.5)) / s.cards, a = i * 2.39996 + rnd() * 0.9, w = Math.sqrt(1 - y * y), d = new THREE.Vector3(w * Math.cos(a), y, w * Math.sin(a));
      const c = new THREE.Vector3(...l.c).add(new THREE.Vector3(d.x, d.y * l.f, d.z).multiplyScalar(l.r * 0.74)), half = l.r * (0.62 + 0.2 * rnd());
      const n = d.clone().add(new THREE.Vector3(rnd() - 0.5, rnd() * 0.5, rnd() - 0.5).multiplyScalar(1.5)).normalize();
      const u = new THREE.Vector3(0, 1, 0).cross(n); if (u.lengthSq() < 0.01) u.set(1, 0, 0); u.normalize();
      const v = n.clone().cross(u), spin = rnd() * Math.PI * 2, k = this.position.length / 3, tone = 1.42 * (0.84 + 0.32 * rnd()), warm = 0.94 + 0.14 * rnd();
      const ox = s.leaf * 0.5, oy = rnd() < 0.5 ? 0 : 0.5;
      for (const [e, f] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const p = c.clone().addScaledVector(u, (e * Math.cos(spin) - f * Math.sin(spin)) * half).addScaledVector(v, (e * Math.sin(spin) + f * Math.cos(spin)) * half);
        const q: V3 = [p.x, p.y, p.z];
        this.push(q, [(p.x - l.c[0]) / l.r + (p.x - m[0]) * 0.22, (p.y - l.c[1]) / l.r + 0.42, (p.z - l.c[2]) / l.r + (p.z - m[2]) * 0.22], this.shade(q) * tone, [ox + 0.004 + 0.246 * (e + 1), oy + 0.004 + 0.246 * (f + 1)], [warm, 1, 2 - warm]);
      }
      this.index.push(k, k + 1, k + 2, k, k + 2, k + 3);
    }
    return this;
  }
  build() {
    const g = new THREE.BufferGeometry(), f = (a: number[], n: number) => new THREE.BufferAttribute(new Float32Array(a), n);
    g.setAttribute("position", f(this.position, 3)); g.setAttribute("normal", f(this.normal, 3)); g.setAttribute("color", f(this.color, 3)); g.setAttribute("uv", f(this.uv, 2));
    g.setIndex(this.index);
    return g;
  }
}

/** 遠くの形に、葉のかたまりの明暗を付ける。画面で細かくなりすぎる距離では消す */
const crumple = <M extends THREE.MeshStandardMaterial>(material: M) => patch(material, "crumple", (s) => {
  s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vTree;")
    .replace("#include <begin_vertex>", "#include <begin_vertex>\nvTree = (modelMatrix * instanceMatrix * vec4(position, 1.)).xyz;");
  s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>
varying vec3 vTree;
float tHash(vec3 p) { p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
float tNoise(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); vec2 e = vec2(0, 1);
  return mix(mix(mix(tHash(i), tHash(i + e.yxx), f.x), mix(tHash(i + e.xyx), tHash(i + e.yyx), f.x), f.y), mix(mix(tHash(i + e.xxy), tHash(i + e.yxy), f.x), mix(tHash(i + e.xyy), tHash(i + e.yyy), f.x), f.y), f.z); }`)
    .replace("#include <color_fragment>", `#include <color_fragment>
{ float w = length(fwidth(vTree)); float a = tNoise(vTree * 1.05), b = tNoise(vTree * 2.9 + 7.);
  float fa = 1. - smoothstep(.45, 1.1, w), fb = 1. - smoothstep(.16, .42, w);
  diffuseColor.rgb *= mix(1., .52 + .92 * a, fa) * mix(1., .6 + .8 * b, fb); }`);
});

export async function createTrees(base: string, tier: Tier): Promise<ScenePart> {
  const res = await fetch(base + "trees.bin");
  if (!res.ok) throw new Error(`trees.bin ${res.status}`);
  const woods = decodeTrees(await new Response(res.body!.pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer());
  const level = LEVEL[tier], count = Math.min(woods.count, level.most), forms = shapes(), object = new THREE.Group();
  object.name = "trees";
  const leaf = level.leaf > 0 ? leaves() : null;
  const near = leaf && new THREE.MeshStandardMaterial({ map: leaf, alphaTest: 0.5, vertexColors: true, roughness: 0.86, metalness: 0, side: THREE.DoubleSide });
  const mass = crumple(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 }));

  // 木を、種類と形の番号で分ける
  const groups: number[][] = Array.from({ length: 6 }, () => []);
  for (let i = 0; i < count; i++) groups[woods.kind[i] * 2 + (i % 2)].push(i);
  const matrix = new Float32Array(count * 16), tint = new Float32Array(count * 3), rnd = random(3), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < count; i++) {
    const f = forms[woods.kind[i]][i % 2], w = woods.r[i] / f.r;
    m4.compose(new THREE.Vector3(woods.x[i], woods.y[i], woods.z[i]), q.setFromAxisAngle(up, rnd() * Math.PI * 2), new THREE.Vector3(w * (0.94 + 0.16 * rnd()), woods.h[i] / f.h, w * (0.94 + 0.16 * rnd())));
    m4.toArray(matrix, i * 16);
    const k = 1.1 * (0.92 + 0.16 * rnd());
    for (let c = 0; c < 3; c++) tint[i * 3 + c] = woods.color[i * 3 + c] * k;
  }
  // 種類ごとに、近い・中くらい・遠いの3つの入れ物を持ち、カメラが動いたら入れ直す
  const sets = groups.map((ids, g) => {
    const shape = forms[g >> 1][g % 2], make = (geometry: THREE.BufferGeometry, material: THREE.Material) => {
      const mesh = new THREE.InstancedMesh(geometry, material, ids.length);
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(ids.length * 3), 3);
      mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false; mesh.count = 0;
      object.add(mesh);
      return mesh;
    };
    const pine = g < 2, levels = [
      near && make(pine ? new Leafage(shape).trunk(6).cores(0.8, 0.5).cards(11 + g).build() : new Leafage(shape).trunk(5).hull(1, 0.84, 0.5).cards(11 + g).build(), near),
      level.mass > 0 ? make(new Leafage(shape).trunk(3).cores(1.06, 1.05).build(), mass) : null,
      make(new Leafage(shape).hull(1, 1.03, 1.08, tier === "low" ? "oct" : g < 4 ? "ico" : "oct").build(), mass),
    ];
    return { ids, levels };
  });
  const seen = new THREE.Vector3(Infinity, 0, 0), eye = new THREE.Vector3();
  let zoom = 1;
  const sort = () => {
    for (const { ids, levels } of sets) {
      const fill = [0, 0, 0];
      for (const i of ids) {
        const d = Math.hypot(woods.x[i] - eye.x, woods.y[i] + woods.h[i] / 2 - eye.y, woods.z[i] - eye.z) * zoom;
        const l = d < level.leaf ? 0 : d < level.mass * (woods.h[i] < 2.7 ? 0.5 : 1) ? 1 : 2, mesh = levels[l]!, k = fill[l]++;
        mesh.instanceMatrix.array.set(matrix.subarray(i * 16, i * 16 + 16), k * 16);
        mesh.instanceColor!.array.set(tint.subarray(i * 3, i * 3 + 3), k * 3);
      }
      levels.forEach((mesh, l) => {
        if (!mesh) return;
        mesh.count = fill[l]; mesh.visible = fill[l] > 0;
        mesh.instanceMatrix.needsUpdate = mesh.instanceColor!.needsUpdate = true;
      });
    }
  };
  eye.set(0, 1e5, 0);
  sort();
  return {
    object,
    update(_time, camera) {
      if (level.leaf === 0) return;
      eye.setFromMatrixPosition(camera.matrixWorld);
      const fov = (camera as THREE.PerspectiveCamera).fov, z = fov ? Math.tan((fov * Math.PI) / 360) / Math.tan(Math.PI / 8) : 1;
      if (eye.distanceTo(seen) < 12 && Math.abs(z - zoom) < 0.03) return;
      seen.copy(eye); zoom = z;
      sort();
    },
    dispose() {
      for (const { levels } of sets) for (const mesh of levels) { mesh?.geometry.dispose(); mesh?.dispose(); }
      near?.dispose(); mass.dispose(); leaf?.dispose();
    },
  };
}
