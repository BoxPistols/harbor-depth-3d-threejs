// 業務の対象物「区画」。福田漁港の水面を、管理の単位（航路・泊地・岸壁前など）に分けたもの。
// 形は、空中写真と実測の水深図に重ねて決めた。名前は場所が分かる言い方で、港の正式な名称ではない
import { futureHeight, valueAt, type SeaField } from "./field";
import { cellsIn, centerOf, chord, inside, longDirection } from "./polygon";
import { SeaKind, type Pt, type ZoneKind } from "./types";

export type ZoneStatus = "danger" | "caution" | "ok" | "fishing";

export interface Zone {
  id: string;
  name: string;
  kind: ZoneKind;
  /** 形。場面の座標（m）の頂点の列。最後の点は最初の点につながる */
  poly: Pt[];
  /** 船が安全に通るのに必要な水深（m）。漁場は null */
  need: number | null;
  /** 1年に浅くなる量（m）。仮の値 */
  sedimentPerYear: number;
  /** 断面の初めの位置。形から決めた線では読みにくい区画だけに書く */
  axis?: [Pt, Pt];
}

/**
 * 必要水深（m）。仮の値。静岡県の資料に「-5m航路」「-3.0m 陸揚用岸壁」という言い方があるので、航路 5・岸壁前 3 とし、
 * 泊地は、着く岸壁と同じ深さがあれば足りると見て 3 とした。
 * 資料の水深は最低水面からの値で、ここで比べる実測の水深とは基準が違う（field.ts の DATUM）
 */
export const NEED: Record<ZoneKind, number | null> = { channel: 5, basin: 3, berth: 3, ground: null };

const zone = (id: string, name: string, kind: ZoneKind, sedimentPerYear: number, poly: Pt[], axis?: [Pt, Pt]): Zone =>
  ({ id, name, kind, poly, need: NEED[kind], sedimentPerYear, axis });

/** 港の口に近いほど、外から入る砂が多いと見て、堆積の速さを大きく置いてある（仮の値） */
export const ZONES: Zone[] = [
  // 正方形に近く、長い方向が決まらないので、断面は船の通る向き（北から南）に取る
  zone("z-mouth", "港口", "channel", 0.35, [[38, 122], [118, 104], [150, 118], [141, 156], [139, 205], [38, 227]], [[92, 111], [90, 214]]),
  zone("z-approach", "港口の外の航路", "channel", 0.3, [[38, 227], [139, 205], [142, 296], [126, 374], [150, 446], [118, 480], [-14, 384], [-26, 330], [-6, 276]]),
  zone("z-channel", "中の航路", "channel", 0.15, [[-288, 60], [-142, 60], [-68, 112], [38, 122], [38, 182], [-200, 184], [-212, 167]]),
  // 真ん中を浮き消波堤が斜めに横切り、その下は測れていない。断面は、船が通る西側に平行にずらす
  zone("z-basin", "西の泊地", "basin", 0.08, [[-398, -112], [-334, -205], [-264.5, -127.5], [-154.5, -136], [-143, 9], [-142, 60], [-288, 60], [-360, -45]], [[-377, -140], [-199, 59]]),
  zone("z-berth", "荷さばき所の前", "berth", 0.05, [[-23, -141.5], [84, -150.5], [88, -121], [120, -86], [59, -14], [22, -38.5], [-16, -48]]),
  zone("z-east", "東の岸壁の前", "berth", 0.12, [[152, -71], [397, -92.6], [397, 14], [83, 14], [145, -61]]),
  zone("z-eastbasin", "東の泊地", "basin", 0.1, [[118, 14], [470, 14], [481, 50], [446, 84], [332, 110], [240, 121], [150, 118], [118, 104]]),
  zone("z-deposit", "東防波堤の内側", "basin", 0.25, [[240, 121], [332, 110], [446, 84], [481, 50], [503, 50], [508, 108], [507, 151], [234, 167]]),
  zone("z-ground", "港の南の漁場", "ground", 0.05, [[-20, 680], [180, 665], [395, 665], [372, 715], [300, 800], [0, 800]]),
];

export const KIND_LABEL: Record<ZoneKind, string> = { channel: "航路", basin: "泊地", berth: "岸壁前", ground: "漁場" };
export const STATUS_LABEL: Record<ZoneStatus, string> = { danger: "必要水深を下回る", caution: "1年以内に下回る見込み", ok: "問題なし", fishing: "漁場" };

/** 余掘り（m）。必要水深より少し深く掘る分 */
export const OVERDIG = 0.5;

/** 点の入っている区画 */
export const zoneAt = (x: number, z: number, zones: readonly Zone[] = ZONES) => zones.find((q) => inside(q.poly, x, z));

/** 区画の中心。必ず区画の中に入る */
export const zoneCenter = (z: Zone): Pt => centerOf(z.poly);

/** 断面の初めの位置。ふつうは、中心を通って区画の長い方向に沿った線の両端。西から東（南北に長ければ北から南）の順 */
export const zoneAxis = (z: Zone): [Pt, Pt] => z.axis ?? chord(z.poly, centerOf(z.poly), longDirection(z.poly));

export interface ZoneStats {
  /** 浅い方から5%の水深（m）。1点だけの外れ値に引きずられない「最も浅い」の目安 */
  shallow: number;
  mean: number;
  /** 必要水深を下回る面積の割合（0〜1） */
  shortRatio: number;
  /** 必要水深＋余掘りまで掘る土量（m³）。測った所の分だけ */
  volume: number;
  /** 必要水深を下回る（浅い方から5%の水深が必要水深を割る）までの年数。すでに下回っていれば 0、漁場は null */
  yearsLeft: number | null;
  status: ZoneStatus;
  /** 測れていない面積の割合（0〜1） */
  unmeasured: number;
  /** 測った升の数と、区画の水面の面積（m²） */
  cells: number;
  area: number;
}

/** 区画の中の測った升。高さ（m）と堆積の速さ（m/年） */
interface ZoneCells { height: Float32Array; rate: Float32Array; unmeasured: number; area: number }

/** 升は区画の形だけで決まり、年数や必要水深を動かしても変わらないので、形ごとに一度だけ集める */
const memo = new WeakMap<SeaField, WeakMap<Zone["poly"], ZoneCells>>();

/** 小さい方から5%の所の値。年数や必要水深を動かすたびに要るので、全部は並べ替えず、その番目の値だけを選び出す */
function at5(values: Float32Array): number {
  const v = values.slice(), k = Math.floor(v.length * 0.05);
  let lo = 0, hi = v.length - 1;
  while (lo < hi) {
    // 真ん中の値より小さい組と大きい組に分け、k 番目のある側だけを続ける
    const pivot = v[(lo + hi) >> 1];
    let i = lo, j = hi;
    while (i <= j) {
      while (v[i] < pivot) i++;
      while (v[j] > pivot) j--;
      if (i <= j) { const t = v[i]; v[i++] = v[j]; v[j--] = t; }
    }
    if (k <= j) hi = j;
    else if (k >= i) lo = i;
    else break;
  }
  return v[k];
}

function cellsOf(f: SeaField, { name, poly }: Zone): ZoneCells {
  const known = memo.get(f) ?? new WeakMap<Zone["poly"], ZoneCells>();
  memo.set(f, known);
  let cells = known.get(poly);
  if (cells) return cells;
  const g = f.grid, within = cellsIn(poly, g), height = new Float32Array(within.length), rate = new Float32Array(within.length);
  let n = 0, water = 0;
  for (let k = 0; k < within.length; k++) {
    const i = within[k];
    if (f.kind[i] === SeaKind.land) continue;
    water++;
    if (f.kind[i] !== SeaKind.measured) continue;
    height[n] = f.height[i];
    rate[n] = valueAt(f.rate, g.x0 + ((i % g.cols) + 0.5) * g.step, g.z0 + (Math.floor(i / g.cols) + 0.5) * g.step);
    n++;
  }
  // 測った所が無いのに「問題なし」と出さない。区画の形とデータの組み合わせの誤りなので、テストで見つける
  if (!n) throw new Error(`区画「${name}」の中に、測った所がありません`);
  cells = { height: height.subarray(0, n), rate: rate.subarray(0, n), unmeasured: 1 - n / water, area: water * g.step * g.step };
  known.set(poly, cells);
  return cells;
}

/** 区画の集計と判定。測った升だけで計算する。years は、いまから何年後か */
export function zoneStats(f: SeaField, z: Zone, years = 0): ZoneStats {
  const { height, rate, unmeasured, area } = cellsOf(f, z), n = height.length;
  const need = z.need ?? 0, depth = new Float32Array(n);
  let sum = 0, short = 0, dig = 0;
  for (let i = 0; i < n; i++) {
    const d = -futureHeight(height[i], rate[i], years);
    depth[i] = d;
    sum += d;
    if (d < need) short++;
    dig += Math.max(0, need + OVERDIG - d);
  }
  const shallow = at5(depth), common = { shallow, mean: sum / n, unmeasured, cells: n, area };
  if (z.need === null) return { ...common, shortRatio: 0, volume: 0, yearsLeft: null, status: "fishing" };
  // 升ごとに「必要水深を割る年」を出し、その早い方から5%を取る。0 は「すでに下回っている」の意味に取っておき、ちょうど必要水深のときは1日とする
  const yearsLeft = shallow < need ? 0 : Math.max(1 / 365, at5(height.map((h, i) => (-h - need) / rate[i])) - years);
  return { ...common, shortRatio: short / n, volume: dig * f.grid.step * f.grid.step, yearsLeft, status: shallow < need ? "danger" : yearsLeft < 1 ? "caution" : "ok" };
}

const ORDER: Record<ZoneStatus, number> = { danger: 0, caution: 1, ok: 2, fishing: 3 };
/** 対応が急ぐ順に並べる。すでに下回っている区画どうしは、下回る面積の割合が大きい方を先にする */
export function byUrgency(a: { stats: ZoneStats }, b: { stats: ZoneStats }): number {
  return ORDER[a.stats.status] - ORDER[b.stats.status]
    || (a.stats.yearsLeft ?? 99) - (b.stats.yearsLeft ?? 99)
    || b.stats.shortRatio - a.stats.shortRatio;
}
