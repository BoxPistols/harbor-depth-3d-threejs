// 潜る画面の世界：福田漁港を実寸（1単位＝1m）で。海面がy=0、下が負。座標は業務の3Dと同じで、xが東、zが南。
// 海底は業務の画面と同じ実測の水深、消波ブロックの範囲は点群と写真から拾った位置（blocks.bin）から求める。
// Three.jsに依存しない純粋な計算なので、テストで確かめられる
import { heightAt, shoreDistanceAt, valueAt, type Raster, type SeaField } from "../../site/field";
import type { GridShape } from "../../site/polygon";
import { smooth } from "./noise";
import type { Ground } from "./terrain";

/** 泳げる範囲（m）。水深を測ってある範囲より少し内側 */
export const AREA = { x0: -810, z0: -250, x1: 810, z1: 810 };
/** 範囲の端から margin 以上、内側にいるか */
const within = (x: number, z: number, margin: number) =>
  x >= AREA.x0 + margin && x <= AREA.x1 - margin && z >= AREA.z0 + margin && z <= AREA.z1 - margin;

/** 陸と岸壁の高さ（m）。海面より上なら描かれないので、泳いで上がれない高さに置く */
export const LAND_TOP = 2;
/** ブロックの山の芯（捨石）は、ブロックの頭をなぞった測量の面から、これだけ下（m） */
export const PILE_CORE_BELOW = 1.5;
/** ブロックがあるとみなす、拾った頭からの距離（m）。水の中のすそは、これより先まで続いていても数えない */
const PILE_REACH = 9;

/** 底質：ブロック（0〜1）・泥・砂漣の度合い */
export interface Bottom { pile: number; silt: number; ripple: number }

export interface WorldSource {
  field: SeaField;
  /** 海面の場（SiteDrawing.sea）と、その格子 */
  sea: Uint8Array;
  seaGrid: GridShape;
  /** 消波ブロックの位置（m） */
  blocks: { count: number; x: ArrayLike<number>; z: ArrayLike<number> };
}

let source: (WorldSource & { pile: Raster; open: Raster }) | null = null;
/** 港のデータを渡す。海底や泳ぐ人を作る前に、1度だけ呼ぶ */
export function setWorld(s: WorldSource) {
  source = { ...s, pile: pileRaster(s.blocks), open: { grid: s.seaGrid, values: Float32Array.from({ length: s.sea.length / 4 }, (_, i) => s.sea[i * 4 + 1] / 255) } };
}
function world() {
  if (!source) throw new Error("潜る画面の港のデータ（setWorld）がまだ無い");
  return source;
}

/** ブロックからの距離を 0〜1 にした格子（2m）。1 がブロックの山の中、0 が山の外 */
function pileRaster({ count, x, z }: WorldSource["blocks"]): Raster {
  const step = 2, grid = { cols: 820, rows: 560, step, x0: -820, z0: -280 }, values = new Float32Array(grid.cols * grid.rows), r = Math.ceil(PILE_REACH / step);
  for (let i = 0; i < count; i++) {
    const c = Math.floor((x[i] - grid.x0) / step), w = Math.floor((z[i] - grid.z0) / step);
    for (let b = Math.max(0, w - r); b <= Math.min(grid.rows - 1, w + r); b++) for (let a = Math.max(0, c - r); a <= Math.min(grid.cols - 1, c + r); a++) {
      const d = Math.hypot(grid.x0 + (a + 0.5) * step - x[i], grid.z0 + (b + 0.5) * step - z[i]);
      const at = b * grid.cols + a;
      values[at] = Math.max(values[at], Math.min(1, (PILE_REACH - d) / 3));
    }
  }
  return { grid, values };
}

/** 岸までの距離（m。海が正、陸が負） */
export const shoreAt = (x: number, z: number) => { const w = world(); return shoreDistanceAt(w.sea, w.seaGrid, x, z); };
/** 消波ブロックの山の中か（0〜1） */
export const pileAt = (x: number, z: number) => valueAt(world().pile, x, z);

/** 海底と岸の高さ（m）。岸壁は切り立ち、ブロックの積まれた所は斜面になる */
export function floorY(x: number, z: number): number {
  const h = heightAt(world().field, x, z), shore = shoreAt(x, z);
  if (shore > 0.6) return h;
  const slope = 0.4 + 5 * pileAt(x, z);
  return h + (Math.max(LAND_TOP, h) - h) * (1 - smooth(-slope, 0.4, shore));
}

/** 当たり判定に使う、港の形 */
export const HARBOR: Ground = { floorAt: floorY, inside: within };

/** 描く海底の高さ（m）。ブロックの山では、ブロックのすき間から見える芯の高さまで下げる */
export const groundY = (x: number, z: number) => floorY(x, z) - PILE_CORE_BELOW * pileAt(x, z);

/** 底質。外海への開きが小さい港の中は泥、波の届く所は砂漣のある砂 */
export function bottomAt(x: number, z: number): Bottom {
  const open = smooth(0.04, 0.35, valueAt(world().open, x, z)), pile = pileAt(x, z);
  return { pile, silt: (1 - open) * (1 - pile), ripple: open * (1 - pile) };
}

/** 水の濁り（0＝外海、1＝港の中） */
export const murkAt = (x: number, z: number) => 1 - smooth(0.04, 0.35, valueAt(world().open, x, z));

/** 今いる場所の呼び名 */
export function placeAt(x: number, z: number): string {
  if (pileAt(x, z) > 0.02) return "消波ブロックのそば";
  if (shoreAt(x, z) < 8) return "岸壁や浜のそば";
  return murkAt(x, z) > 0.5 ? "港の中" : "外海";
}
