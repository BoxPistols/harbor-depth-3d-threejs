// 地図：map.json の線・面・地名を canvas に描く。陸の面に貼る写真の代わりにも、真上から見る2次元の地図にも使う。
// 太さと文字の大きさは m で決める（実寸と、描く範囲に対する割合の大きい方）。画素数を変えても同じ見た目になる
import * as THREE from "three";
import { mapStyle, type Theme } from "../../design/tokens";
import { SiteLoadError } from "../../site/load";
import type { SceneRect } from "../../site/tiles";
import { patch } from "../engine/patch";
import { TONE_GLSL } from "../engine/tone";
import type { Tier } from "../engine/types";

/** 線や輪。0.1m 単位の整数で、はじめの2つが点の x・z、そのあとは1つ前の点との差 */
export type MapPath = number[];
/** 長方形の建物の並び。5つで1棟：中心の x・z（1つ前との差）、幅、奥行（0.1m）、向き（度） */
export type MapBoxes = number[];

type AreaKind = "farm" | "grass" | "scrub" | "forest" | "sand" | "industry" | "school" | "park" | "pitch" | "grave" | "solar" | "parking" | "pier";
type RoadKind = "trunk" | "primary" | "secondary" | "tertiary" | "minor" | "street" | "service" | "track" | "cycle" | "path";

/** 地名の種類。place は地区の名前 */
export type LabelKind = "sea" | "river" | "road" | "bridge" | "park" | "facility" | "place";

export interface MapLabel {
  kind: LabelKind;
  name: string;
  /** 位置（m） */
  x: number;
  z: number;
  /** 大事な順。1 がいちばん先 */
  rank: number;
  /** 道や川に沿わせる文字の向き（度。東向きが 0、時計回り） */
  angle?: number;
  /** その向きで文字を並べてよい長さ（m）。無ければ決まりなし */
  span?: number;
  /** 国道（national）・県道（pref）の番号 */
  ref?: string;
  net?: "national" | "pref";
  /** 地図記号：小中学校・役所・漁港 */
  sign?: "school" | "office" | "port";
}

export interface MapData {
  unit: number;
  /** 範囲。原点から東西南北に何 m か */
  half: number;
  areas: Record<AreaKind, MapPath[]>;
  /** open は海と川の面、river・stream は面を持たない細い流れの線 */
  water: { open: MapPath[]; pond: MapPath[]; river: MapPath[]; stream: MapPath[] };
  hedges: MapPath[];
  buildings: { boxes: MapBoxes; shapes: MapPath[]; glassBoxes: MapBoxes; glassShapes: MapPath[] };
  roads: Partial<Record<RoadKind, MapPath[]>>;
  bridges: Partial<Record<RoadKind, MapPath[]>>;
  rails: MapPath[];
  power: { lines: MapPath[]; towers: MapPath };
  labels: MapLabel[];
  sources: { name: string; url?: string; licence?: string; note?: string }[];
  notes: string[];
}

export interface MapOptions {
  /** 海と川も塗るか。3D の陸に貼るときは、水の所は海面が別に描かれるので塗らない（既定）。2次元の地図では true にする */
  water?: boolean;
  /** 地名を描くか（既定は描く）。HTML の名札で出すときは false にする */
  labels?: boolean;
  /** 地名を置かない範囲。別の画像が上に来る所（芯の範囲など）を渡す */
  hole?: SceneRect;
  /** 文字の大きさの倍率（既定 1） */
  text?: number;
}

/** 芯の地図の範囲。写真（photo.webp）と同じ */
export const CORE_RECT: SceneRect = { x0: -819.2, z0: -819.2, x1: 819.2, z1: 819.2 };
/** 周りの地図の範囲 */
export const AROUND_RECT: SceneRect = { x0: -4096, z0: -4096, x1: 4096, z1: 4096 };

/** 段ごとの、芯と周りの画像の一辺（画素） */
const SIZES: Record<Tier, { core: number; around: number }> = {
  high: { core: 4096, around: 4096 },
  medium: { core: 2048, around: 2048 },
  low: { core: 2048, around: 2048 },
};

/** 地図の文字の書体。画面の本文（styles.css）と同じ並び */
export const MAP_FONT = '"Hiragino Sans", "Noto Sans JP", "Yu Gothic UI", system-ui, sans-serif';

type StyleKey = keyof typeof mapStyle;

/**
 * 道の描き方：実際の幅のめやす（m）と、描く範囲の幅に対する下限の割合。縮尺が小さい図でも国道と農道を見分けられるようにする。
 * upTo は、1画素がこの長さ（m）より粗い図では描かない目安。小さな図が細い線で埋まるのを防ぐ
 */
const ROADS: Record<RoadKind, { width: number; share: number; upTo: number; fill: StyleKey; line?: StyleKey; dash?: number[] }> = {
  path: { width: 1.4, share: 1.5e-4, upTo: 4.5, fill: "track", dash: [3, 2] },
  track: { width: 1.8, share: 1.8e-4, upTo: 4.5, fill: "track", dash: [7, 2.4] },
  service: { width: 4, share: 5.2e-4, upTo: 5, fill: "road", line: "roadLine" },
  street: { width: 4.6, share: 6e-4, upTo: 9, fill: "road", line: "roadLine" },
  minor: { width: 5, share: 6.6e-4, upTo: 13, fill: "road", line: "roadLine" },
  cycle: { width: 2.6, share: 2.8e-4, upTo: 6, fill: "cycle", dash: [6, 3] },
  tertiary: { width: 7.5, share: 1.1e-3, upTo: 40, fill: "road", line: "roadLine" },
  secondary: { width: 8.5, share: 1.35e-3, upTo: Infinity, fill: "pref", line: "prefLine" },
  primary: { width: 9.5, share: 1.45e-3, upTo: Infinity, fill: "pref", line: "prefLine" },
  trunk: { width: 13, share: 1.9e-3, upTo: Infinity, fill: "national", line: "nationalLine" },
};
/** 建物を1棟ずつ描く、いちばん粗い縮尺（1画素が何 m か） */
const HOUSES_UP_TO = 9;
const ROAD_ORDER = Object.keys(ROADS) as RoadKind[];

// ---- 形 ----
/** 0.1m の差の並び → m の Path2D に足す */
function trace(path: Path2D, line: MapPath, unit: number, close: boolean) {
  let x = line[0] * unit, z = line[1] * unit;
  path.moveTo(x, z);
  for (let i = 2; i < line.length; i += 2) { x += line[i] * unit; z += line[i + 1] * unit; path.lineTo(x, z); }
  if (close) path.closePath();
}
function pathOf(lines: MapPath[] = [], unit: number, close = false) {
  const p = new Path2D();
  for (const l of lines) trace(p, l, unit, close);
  return p;
}
function boxPath(boxes: MapBoxes, unit: number) {
  const p = new Path2D();
  let x = 0, z = 0;
  for (let i = 0; i < boxes.length; i += 5) {
    x += boxes[i] * unit; z += boxes[i + 1] * unit;
    const w = boxes[i + 2] * unit / 2, d = boxes[i + 3] * unit / 2, a = boxes[i + 4] * Math.PI / 180;
    const ux = Math.cos(a), uz = Math.sin(a);
    p.moveTo(x - ux * w + uz * d, z - uz * w - ux * d);
    p.lineTo(x + ux * w + uz * d, z + uz * w - ux * d);
    p.lineTo(x + ux * w - uz * d, z + uz * w + ux * d);
    p.lineTo(x - ux * w - uz * d, z - uz * w + ux * d);
    p.closePath();
  }
  return p;
}

interface Shapes {
  areas: Record<AreaKind, Path2D>;
  open: Path2D; pond: Path2D; river: Path2D; stream: Path2D;
  hedges: Path2D; boxes: Path2D; shapes: Path2D; glassBoxes: Path2D; glassShapes: Path2D;
  roads: Partial<Record<RoadKind, Path2D>>; bridges: Partial<Record<RoadKind, Path2D>>;
  rails: Path2D; power: Path2D; towers: [number, number][];
}
/** 芯と周り、ライトとダークで同じ形を使い回す */
const shapeCache = new WeakMap<MapData, Shapes>();
function shapesOf(map: MapData): Shapes {
  const old = shapeCache.get(map);
  if (old) return old;
  const u = map.unit, each = <K extends string>(o: Partial<Record<K, MapPath[]>>, close: boolean) =>
    Object.fromEntries(Object.entries(o).map(([k, v]) => [k, pathOf(v as MapPath[], u, close)])) as Record<K, Path2D>;
  const towers: [number, number][] = [];
  for (let i = 0, x = 0, z = 0; i < map.power.towers.length; i += 2) {
    x += map.power.towers[i] * u; z += map.power.towers[i + 1] * u;
    towers.push([x, z]);
  }
  const b = map.buildings;
  const made: Shapes = {
    areas: each(map.areas, true),
    open: pathOf(map.water.open, u, true), pond: pathOf(map.water.pond, u, true), river: pathOf(map.water.river, u), stream: pathOf(map.water.stream, u),
    hedges: pathOf(map.hedges, u),
    boxes: boxPath(b.boxes, u), shapes: pathOf(b.shapes, u, true), glassBoxes: boxPath(b.glassBoxes, u), glassShapes: pathOf(b.glassShapes, u, true),
    roads: each(map.roads, false), bridges: each(map.bridges, false),
    rails: pathOf(map.rails, u), power: pathOf(map.power.lines, u), towers,
  };
  shapeCache.set(map, made);
  return made;
}

// ---- 描く ----
/**
 * 地図を描いた canvas を作る。rect の西の端が左、北の端が上。pixels は横の画素数（縦は同じ縮尺で決まる）
 */
export function drawMap(map: MapData, rect: SceneRect, pixels: number, theme: Theme, options: MapOptions = {}): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  paintMap(canvas, map, rect, pixels, theme, options);
  return canvas;
}

function paintMap(canvas: HTMLCanvasElement, map: MapData, rect: SceneRect, pixels: number, theme: Theme, { water = false, labels = true, hole, text = 1 }: MapOptions) {
  const extent = rect.x1 - rect.x0, k = pixels / extent, coarse = 1 / k;
  canvas.width = pixels;
  canvas.height = Math.round((rect.z1 - rect.z0) * k);
  const c = canvas.getContext("2d", { alpha: false });
  if (!c) throw new Error("地図を描く canvas を作れない");
  const s = shapesOf(map), ink = (key: StyleKey) => mapStyle[key][theme];
  /** 太さ（m）：実寸・範囲に対する割合・0.8画素のうち、いちばん太いもの */
  const wide = (metres: number, share = 0) => Math.max(metres, share * extent, 0.8 / k);
  const fill = (p: Path2D, key: StyleKey, rule: CanvasFillRule = "evenodd") => { c.fillStyle = ink(key); c.fill(p, rule); };
  const stroke = (p: Path2D, key: StyleKey, width: number, dash: number[] = []) => {
    c.strokeStyle = ink(key); c.lineWidth = width; c.setLineDash(dash); c.stroke(p);
  };

  c.fillStyle = ink("ground");
  c.fillRect(0, 0, canvas.width, canvas.height);
  c.setTransform(k, 0, 0, k, -rect.x0 * k, -rect.z0 * k);
  c.lineJoin = "round";
  c.lineCap = "butt";

  // 土地の使い方
  for (const kind of ["farm", "grass", "scrub", "sand", "forest", "industry", "school", "park", "pitch", "grave", "solar", "parking"] as const) fill(s.areas[kind], kind);
  dots(c, s.areas.sand, rect, ink("sandDot"), wide(13, 1.3e-3)); // 芯と周りの境目で模様がずれないよう、どちらでも 13m になる値
  hatch(c, s.areas.solar, rect, ink("solarLine"), wide(7, 1.6e-3), wide(1.6, 4e-4));
  stroke(s.hedges, "hedge", wide(5, 5e-4));

  // 水。面のある海と川は、頼まれたときだけ塗る
  c.lineCap = "round";
  stroke(s.stream, "waterLine", wide(1.6, 1.7e-4));
  stroke(s.river, "water", wide(6, 6e-4));
  c.lineCap = "butt";
  fill(s.pond, "water");
  stroke(s.pond, "waterLine", wide(0.5));
  if (water) { fill(s.open, "water"); stroke(s.open, "waterLine", wide(0.9, 2e-4)); }
  // 構造物の縁は、水に接する側だけに引く（陸とのつなぎ目には出さない）。構造物の内側に、水の輪郭を太く描く
  fill(s.areas.pier, "pier");
  c.save();
  c.clip(s.areas.pier, "evenodd");
  stroke(s.open, "pierLine", wide(1.2, 2.8e-4));
  c.restore();

  // 建物
  if (coarse < HOUSES_UP_TO) {
    const edge = wide(0.45, 1e-4);
    fill(s.glassBoxes, "glass", "nonzero"); fill(s.glassShapes, "glass");
    stroke(s.glassBoxes, "glassLine", edge); stroke(s.glassShapes, "glassLine", edge);
    fill(s.boxes, "building", "nonzero"); fill(s.shapes, "building");
    if (coarse < 3) { stroke(s.boxes, "buildingLine", edge); stroke(s.shapes, "buildingLine", edge); }
  }

  // 送電線と鉄塔
  stroke(s.power, "power", wide(0.7, 1.4e-4));
  c.fillStyle = ink("power");
  const t = wide(5, 7e-4);
  for (const [x, z] of s.towers) c.fillRect(x - t / 2, z - t / 2, t, t);

  // 道：先に全部の縁、あとから中を塗ると、交差点の縁が切れてつながって見える。橋は、いちばん上にもう一度描く
  const casing = wide(0.7, 2e-4);
  const lay = (set: Partial<Record<RoadKind, Path2D>>, bridge: boolean) => {
    c.lineCap = bridge ? "butt" : "round";
    const shown = ROAD_ORDER.filter((kind) => coarse <= ROADS[kind].upTo);
    for (const kind of shown) {
      const p = set[kind], r = ROADS[kind];
      if (p && r.line) stroke(p, bridge ? "pierLine" : r.line, wide(r.width, r.share) + casing * (bridge ? 3.2 : 2));
    }
    for (const kind of shown) {
      const p = set[kind], r = ROADS[kind], w = wide(r.width, r.share);
      if (!p) continue;
      if (r.dash) { c.lineCap = "butt"; stroke(p, r.fill, w, r.dash.map((d) => d * Math.max(1, w / r.width))); c.lineCap = "round"; }
      else stroke(p, r.fill, w);
    }
  };
  lay(s.roads, false);
  c.lineCap = "butt";
  const rail = wide(5, 7e-4);
  stroke(s.rails, "rail", rail); stroke(s.rails, "road", rail * 0.6, [rail * 5, rail * 5]);
  lay(s.bridges, true);

  // 字の大きさは、図の幅の 1/117（芯の図で 14m、広い範囲の図で 70m）。小さな図でも 11画素より小さくしない
  if (labels) write(c, map.labels, rect, k, Math.max(extent / 117, 11 / k) * text, water, hole, ink);
  c.setTransform(1, 0, 0, 1, 0, 0);
}

/** 砂の点々。地図の砂地の記号 */
function dots(c: CanvasRenderingContext2D, area: Path2D, rect: SceneRect, color: string, gap: number) {
  c.save();
  c.clip(area, "evenodd");
  c.fillStyle = color;
  const r = gap * 0.085;
  c.beginPath();
  for (let j = Math.floor(rect.z0 / gap); j * gap < rect.z1; j++) for (let i = Math.floor(rect.x0 / gap); i * gap < rect.x1; i++) {
    // 格子に見えないよう、番号から決めたずれを足す。毎回同じ所に出る
    const h = Math.sin(i * 127.1 + j * 311.7) * 43758.5453, a = h - Math.floor(h), b = (a * 57.31) % 1;
    const x = (i + a) * gap, z = (j + b) * gap;
    c.moveTo(x + r, z);
    c.arc(x, z, r, 0, Math.PI * 2);
  }
  c.fill();
  c.restore();
}

/** 太陽光発電所の、並んだ板に見える横の線 */
function hatch(c: CanvasRenderingContext2D, area: Path2D, rect: SceneRect, color: string, gap: number, width: number) {
  c.save();
  c.clip(area, "evenodd");
  c.strokeStyle = color;
  c.lineWidth = width;
  c.setLineDash([]);
  c.beginPath();
  for (let z = Math.floor(rect.z0 / gap) * gap; z < rect.z1; z += gap) { c.moveTo(rect.x0, z); c.lineTo(rect.x1, z); }
  c.stroke();
  c.restore();
}

// ---- 地名 ----
/** 地名の種類ごとの、大きさ（em）・字の間（em）・色 */
const TYPE: Record<LabelKind, { size: number; gap: number; ink: StyleKey; halo: StyleKey; weight: number }> = {
  sea: { size: 2, gap: 1.3, ink: "waterText", halo: "waterHalo", weight: 500 },
  river: { size: 1.2, gap: 0.55, ink: "waterText", halo: "waterHalo", weight: 500 },
  place: { size: 1.15, gap: 0.16, ink: "place", halo: "halo", weight: 600 },
  road: { size: 0.84, gap: 0.12, ink: "text", halo: "halo", weight: 500 },
  bridge: { size: 0.84, gap: 0.08, ink: "text", halo: "halo", weight: 500 },
  park: { size: 0.92, gap: 0.03, ink: "parkText", halo: "halo", weight: 500 },
  facility: { size: 0.92, gap: 0.03, ink: "text", halo: "halo", weight: 600 },
};
const KIND_ORDER: LabelKind[] = ["sea", "facility", "place", "river", "road", "park", "bridge"];

/** 1文字の置き場所（場面の座標、m）と傾き */
interface Glyph { ch: string; x: number; z: number; turn: number }

/**
 * 文字を線に沿って並べる。急な向き（45°より縦）では縦書きにして、字を立てたまま上から下へ並べる（日本の地図の書き方）。
 * advance は字ごとの送り（m）、length は並べた全体の長さ
 */
export function layoutText(chars: string[], advance: number[], gap: number, em: number, x: number, z: number, angle: number): { glyphs: Glyph[]; length: number } {
  const steep = Math.abs(angle) > 45, a = (steep && angle < 0 ? angle + 180 : angle) * Math.PI / 180;
  const step = steep ? chars.map(() => em) : advance;
  const length = step.reduce((s, v) => s + v, 0) + gap * (chars.length - 1), dx = Math.cos(a), dz = Math.sin(a);
  let at = -length / 2;
  const glyphs = chars.map((ch, i) => {
    const m = at + step[i] / 2;
    at += step[i] + gap;
    return { ch, x: x + dx * m, z: z + dz * m, turn: steep ? a - Math.PI / 2 : a };
  });
  return { glyphs, length };
}

function write(c: CanvasRenderingContext2D, labels: MapLabel[], rect: SceneRect, k: number, em: number, water: boolean, hole: SceneRect | undefined, ink: (key: StyleKey) => string) {
  /** 置いた字の円。重なりを見る */
  const taken: [number, number, number][] = [];
  const free = (g: { x: number; z: number }[], r: number) => g.every(({ x, z }) =>
    x - r > rect.x0 && x + r < rect.x1 && z - r > rect.z0 && z + r < rect.z1
    && !(hole && x + r > hole.x0 && x - r < hole.x1 && z + r > hole.z0 && z - r < hole.z1)
    && taken.every(([a, b, q]) => (a - x) ** 2 + (b - z) ** 2 > (q + r) ** 2));
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.setLineDash([]);
  const seen = new Set<string>();
  const order = [...labels].sort((a, b) => a.rank - b.rank || KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind));
  for (const l of order) {
    // 海面が別に描かれるときは、水の上の名前は陸に隠れて切れるので描かない
    if (!water && (l.kind === "sea" || l.kind === "river" || l.kind === "bridge")) continue;
    if (l.kind === "sea" && seen.has(l.name)) continue;
    const t = TYPE[l.kind], size = em * t.size * (l.kind === "place" && l.rank === 1 ? 1.3 : l.rank >= 3 ? 0.92 : 1);
    // 文字は画素で大きさを決めないと崩れるので、いったん画素の単位に戻して測る
    const px = size * k;
    if (px < 5) continue;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.font = `${t.weight} ${px.toFixed(1)}px ${MAP_FONT}`;
    const chars = [...l.name], advance = chars.map((ch) => c.measureText(ch).width / k);
    const lead = l.sign || l.kind === "facility" ? size * 0.62 : 0;
    const candidates: [number, number][] = l.span || l.kind === "sea" || l.kind === "place" ? [[0, 0]] : spread(advance, size, lead);
    for (const [ox, oz] of candidates) {
      const { glyphs, length } = layoutText(chars, advance, t.gap * size, size, l.x + ox, l.z + oz, l.angle ?? 0);
      if (l.span && length > l.span * 1.02) break;
      const r = size * 0.6, own = lead ? [{ x: l.x, z: l.z }] : [];
      if (!free([...glyphs, ...own], r)) continue;
      taken.push(...[...glyphs, ...own].map(({ x, z }): [number, number, number] => [x, z, r]));
      if (lead) sign(c, l, rect, k, size, ink);
      const at = (g: Glyph) => c.setTransform(Math.cos(g.turn), Math.sin(g.turn), -Math.sin(g.turn), Math.cos(g.turn), (g.x - rect.x0) * k, (g.z - rect.z0) * k);
      c.lineJoin = "round";
      c.lineWidth = Math.max(2, px * 0.26);
      c.strokeStyle = ink(t.halo);
      for (const g of glyphs) { at(g); c.strokeText(g.ch, 0, 0); }
      c.fillStyle = ink(t.ink);
      for (const g of glyphs) { at(g); c.fillText(g.ch, 0, 0); }
      seen.add(l.name);
      break;
    }
    if (l.ref && l.net) shield(c, l, rect, k, em * 1.05, ink, free, taken);
  }
}

/** 点の名前を置く所の候補：下・右・左・上 */
function spread(advance: number[], size: number, lead: number): [number, number][] {
  const half = advance.reduce((s, v) => s + v, 0) / 2, off = lead ? size * 1.25 : 0;
  return lead ? [[0, off], [half + size * 0.95, 0], [-half - size * 0.95, 0], [0, -off]] : [[0, 0]];
}

/** 施設の点。小中学校・役所・漁港は地図記号、ほかは丸 */
function sign(c: CanvasRenderingContext2D, l: MapLabel, rect: SceneRect, k: number, size: number, ink: (key: StyleKey) => string) {
  const r = size * k * 0.5, x = (l.x - rect.x0) * k, z = (l.z - rect.z0) * k;
  c.setTransform(1, 0, 0, 1, x, z);
  c.fillStyle = ink("halo");
  c.strokeStyle = ink("text");
  c.lineWidth = Math.max(1, r * 0.16);
  c.beginPath();
  c.arc(0, 0, l.sign ? r : r * 0.42, 0, Math.PI * 2);
  c.fill();
  c.stroke();
  c.fillStyle = ink("text");
  if (l.sign === "school") {
    const font = c.font;
    c.font = `600 ${(r * 1.25).toFixed(1)}px ${MAP_FONT}`;
    c.fillText("文", 0, r * 0.04);
    c.font = font;
  } else if (l.sign === "office") {
    c.beginPath(); c.arc(0, 0, r * 0.5, 0, Math.PI * 2); c.stroke();
  } else if (l.sign === "port") {
    // いかり
    c.beginPath();
    c.arc(0, -r * 0.48, r * 0.14, 0, Math.PI * 2);
    c.moveTo(0, -r * 0.34); c.lineTo(0, r * 0.62);
    c.moveTo(-r * 0.3, -r * 0.16); c.lineTo(r * 0.3, -r * 0.16);
    c.moveTo(-r * 0.56, r * 0.12); c.quadraticCurveTo(-r * 0.48, r * 0.6, 0, r * 0.62); c.quadraticCurveTo(r * 0.48, r * 0.6, r * 0.56, r * 0.12);
    c.stroke();
  }
}

/** 国道（逆さの丸い三角）と県道（六角形）の番号の印。道に沿って、名前の前か後ろに置く */
function shield(c: CanvasRenderingContext2D, l: MapLabel, rect: SceneRect, k: number, size: number, ink: (key: StyleKey) => string,
  free: (g: { x: number; z: number }[], r: number) => boolean, taken: [number, number, number][]) {
  const a = (l.angle ?? 0) * Math.PI / 180, reach = (l.span ?? 0) / 2;
  const spot = [reach * 0.98, -reach * 0.98, reach * 0.7, -reach * 0.7].map((d) => ({ x: l.x + Math.cos(a) * d, z: l.z + Math.sin(a) * d })).find((p) => free([p], size * 0.7));
  if (!spot) return;
  taken.push([spot.x, spot.z, size * 0.7]);
  const r = size * k * 0.72;
  c.setTransform(1, 0, 0, 1, (spot.x - rect.x0) * k, (spot.z - rect.z0) * k);
  c.beginPath();
  if (l.net === "national") {
    c.moveTo(-r * 0.62, -r * 0.82);
    c.quadraticCurveTo(0, -r * 1.02, r * 0.62, -r * 0.82);
    c.quadraticCurveTo(r * 1.06, -r * 0.66, r * 0.94, -r * 0.22);
    c.quadraticCurveTo(r * 0.7, r * 0.6, r * 0.22, r * 0.92);
    c.quadraticCurveTo(0, r * 1.04, -r * 0.22, r * 0.92);
    c.quadraticCurveTo(-r * 0.7, r * 0.6, -r * 0.94, -r * 0.22);
    c.quadraticCurveTo(-r * 1.06, -r * 0.66, -r * 0.62, -r * 0.82);
  } else {
    for (let i = 0; i < 6; i++) { const q = Math.PI / 3 * i; c[i ? "lineTo" : "moveTo"](Math.cos(q) * r * 1.02, Math.sin(q) * r * 0.94); }
  }
  c.closePath();
  c.lineJoin = "round";
  c.strokeStyle = ink("halo");
  c.lineWidth = Math.max(2, r * 0.3);
  c.stroke();
  c.fillStyle = ink("shield");
  c.fill();
  c.fillStyle = ink("shieldText");
  c.font = `700 ${(r * (l.ref!.length > 2 ? 0.86 : 1)).toFixed(1)}px ${MAP_FONT}`;
  c.fillText(l.ref!, 0, l.net === "national" ? -r * 0.12 : r * 0.04);
}

// ---- テクスチャ ----
export interface Basemap {
  /** 芯（±819.2m）用。貼り方は写真と同じ：u は西→東、v は南→北（u = x / 1638.4 + 0.5、v = 0.5 − z / 1638.4） */
  core: THREE.CanvasTexture;
  /** 周り（±4096m）用。u = x / 8192 + 0.5、v = 0.5 − z / 8192。芯の範囲にも道や建物は描いてあり、地名だけ空けてある */
  around: THREE.CanvasTexture;
  /** ライトとダークを切り替える（描き直す） */
  setTheme(theme: Theme): void;
  dispose(): void;
}

/** 地図や地理院タイルの canvas を、陸に貼るテクスチャにする。canvas は北が上のまま渡す */
export function mapTexture(canvas: HTMLCanvasElement, tier: Tier): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = tier === "low" ? 2 : 8;
  return texture;
}

/** 陸に貼る地図の画像を、芯と周りの2枚作る */
export function createBasemap(map: MapData, tier: Tier, theme: Theme, options: Pick<MapOptions, "labels" | "text"> = {}): Basemap {
  const size = SIZES[tier];
  const make = (rect: SceneRect, pixels: number, hole?: SceneRect) => {
    const canvas = document.createElement("canvas"), texture = mapTexture(canvas, tier);
    return { texture, paint: (t: Theme) => { paintMap(canvas, map, rect, pixels, t, { ...options, hole }); texture.needsUpdate = true; } };
  };
  const core = make(CORE_RECT, size.core), around = make(AROUND_RECT, size.around, CORE_RECT);
  let now = theme;
  const paint = () => { core.paint(now); around.paint(now); };
  paint();
  return {
    core: core.texture, around: around.texture,
    setTheme(t) { if (t !== now) { now = t; paint(); } },
    dispose() { core.texture.dispose(); around.texture.dispose(); },
  };
}

/**
 * 地図を貼る陸の材質に足す。地図の色は凡例なので、日差しの強さや夕日の色に左右されず、図と同じ色で見せる（光は、起伏の陰影と影にだけ使う）。
 * 日なたにそのまま置くと、白い道と淡い地の色がどちらも白く飛んで見分けられない。
 * on は 0 で写真（もとの描き方のまま）、1 で地図。間の値は混ぜる。芯と周りで同じ on を使うと、境目がそろう
 */
export const keepMapColors = <M extends THREE.MeshStandardMaterial>(material: M, on: THREE.IUniform<number>): M => patch(material, "map-colors", (s) => {
  s.uniforms.uMapOn = on;
  s.fragmentShader = s.fragmentShader
    .replace("void main() {", `uniform float uMapOn;\n${s.fragmentShader.includes("vec3 toneInverse(") ? "" : TONE_GLSL}\nvoid main() {`)
    .replace("#include <opaque_fragment>", `
if (uMapOn > 0.) {
  float shade = 1.;
#if NUM_DIR_LIGHTS > 0
  vec3 toSun = directionalLights[0].direction;
  float flatLit = max(dot(normalize((viewMatrix * vec4(0., 1., 0., 0.)).xyz), toSun), .15), lit = max(dot(normal, toSun), 0.);
  // 影：実際に届いた日差し ÷ 影が無いときの日差し
  float whole = dot(directionalLights[0].color * diffuseColor.rgb, vec3(1.)) * lit * RECIPROCAL_PI;
  float open = whole > 1e-5 ? clamp(dot(reflectedLight.directDiffuse, vec3(1.)) / whole, 0., 1.) : 0.;
  shade = clamp(.6 + .4 * lit * open / flatLit, .55, 1.06);
#endif
  outgoingLight = mix(outgoingLight, toneInverse(min(diffuseColor.rgb * shade * .78, vec3(.9))), uMapOn);
}
#include <opaque_fragment>`);
});

/** 地図のデータを読む。base はデータの置き場所（末尾に / が付く） */
export async function loadMap(base: string, signal?: AbortSignal): Promise<MapData> {
  let res: Response;
  try {
    res = await fetch(`${base}map.json`, { signal });
  } catch (e) {
    signal?.throwIfAborted(); // 呼ぶ側が自分で止めたときは、失敗として見せない
    throw new SiteLoadError("地図を受け取れませんでした。通信の状態を確かめて、もう一度選んでください。", "network", "map.json", e);
  }
  if (!res.ok) throw new SiteLoadError(`サーバーが地図を返せませんでした（${res.status}）。時間をおいて、もう一度選んでください。`, "missing", "map.json");
  try {
    return await res.json() as MapData;
  } catch (e) {
    signal?.throwIfAborted();
    throw new SiteLoadError("地図のデータが壊れていて、開けませんでした。", "broken", "map.json", e);
  }
}
