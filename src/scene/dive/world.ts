// 潜る画面の世界：実寸（1単位＝1m）。海面がy=0、下が負。x・zは港の中心が0で、北（沖）が-z。
// 海底の高さ・構造物の高さ・泳げる範囲を、業務の画面と同じ水深の式と防波堤の配置から求める。
// Three.jsに依存しない純粋な計算なので、テストで確かめられる
import { METERS_PER_UNIT, SIZE, harborBottomAt, harborDepthAt, type Bottom } from "../depth";
import { BREAKWATERS, BREAKWATER_WIDTH } from "../harbor-layout";

/** 港の範囲の一辺（m） */
export const WORLD = SIZE * METERS_PER_UNIT;
export const HALF = WORLD / 2;
/** 陸と岸壁の天端の高さ（m）。海面より上 */
export const LAND_TOP = 2;
/** 防波堤の天端の高さ（m） */
export const WALL_TOP = 3;
/** 防波堤の幅の半分（m） */
export const WALL_HALF = (BREAKWATER_WIDTH * WORLD) / 2;
/** 消波ブロックの山の、防波堤に接する所の高さ（m）と、沖へ下る勾配（水平÷高さ） */
export const PILE_TOP = 1.5;
export const PILE_RUN = 1.4;
/** ブロックの山が届く最も深い所（m）。港の最大水深より少し深くしておく */
const PILE_DEEPEST = 30;
/** ブロックの山の芯（捨石）は、山の表面からこれだけ下（m） */
export const PILE_CORE_BELOW = 2;

/** 世界の座標（m）を、港の範囲の割合（0〜1）にする */
export const toNorm = (x: number, z: number) => ({ nx: x / WORLD + 0.5, nz: z / WORLD + 0.5 });
/** 港の範囲の割合（0〜1）を、世界の座標（m）にする */
export const toWorld = (nx: number, nz: number) => ({ x: (nx - 0.5) * WORLD, z: (nz - 0.5) * WORLD });

/** 海底の高さ（m）。水深をそのまま負の高さにする。陸は天端の高さ */
export function seabedY(x: number, z: number): number {
  const d = harborDepthAt(x / WORLD + 0.5, z / WORLD + 0.5);
  return Number.isNaN(d) ? LAND_TOP : -d;
}

/** 底質（岩・泥・砂漣の度合い） */
export function bottomAt(x: number, z: number): Bottom {
  return harborBottomAt(x / WORLD + 0.5, z / WORLD + 0.5);
}

/** 防波堤の1区間（m）。dは進む向き、outは外海の側を向く単位ベクトル */
export interface WallSegment {
  ax: number; az: number; bx: number; bz: number; dx: number; dz: number; ox: number; oz: number; len: number;
  /** 防波堤の先端の区間か。先端はブロックの山が回り込む */
  head: boolean;
}

export const WALL_SEGMENTS: WallSegment[] = BREAKWATERS.flatMap((bw) =>
  bw.path.slice(0, -1).map((p, i) => {
    const a = toWorld(p[0], p[1]), b = toWorld(bw.path[i + 1][0], bw.path[i + 1][1]);
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const dx = (b.x - a.x) / len, dz = (b.z - a.z) / len;
    return { ax: a.x, az: a.z, bx: b.x, bz: b.z, dx, dz, ox: -dz * bw.outside, oz: dx * bw.outside, len, head: i === bw.path.length - 2 };
  }),
);

/** 区間から見た位置。insideは防波堤の箱の中、qは箱の外面からの距離（m）、outsideはブロックを積む側か */
function wallSide(s: WallSegment, x: number, z: number) {
  const px = x - s.ax, pz = z - s.az;
  const raw = px * s.dx + pz * s.dz, across = px * s.ox + pz * s.oz;
  // 箱は、角で途切れないよう両端を幅の半分だけ延ばしてある（structures.tsの箱と同じ形）
  const ex = Math.max(-WALL_HALF - raw, raw - (s.len + WALL_HALF), 0), ey = Math.max(Math.abs(across) - WALL_HALF, 0);
  return { inside: ex === 0 && ey === 0, q: Math.hypot(ex, ey), outside: across > 0 || (s.head && raw > s.len) };
}

/** 消波ブロックの山の表面の高さ（m）。山が無い所と防波堤の中は-Infinity */
export function pileTopY(x: number, z: number): number {
  let top = -Infinity;
  for (const s of WALL_SEGMENTS) {
    const w = wallSide(s, x, z);
    if (w.inside) return -Infinity;
    const pile = PILE_TOP - w.q / PILE_RUN;
    // 山は海底に着くまで。最大の水深より下は、離れた防波堤の延長なので数えない
    if (w.outside && pile > -PILE_DEEPEST) top = Math.max(top, pile);
  }
  return top;
}

/**
 * 防波堤と消波ブロックの山の高さ（m）。どちらも無い所は-Infinity。
 * 防波堤は箱の中が天端まで立ち、外海の側にはブロックの山が勾配を付けて沖へ下る
 */
export function structureTopY(x: number, z: number): number {
  for (const s of WALL_SEGMENTS) if (wallSide(s, x, z).inside) return WALL_TOP;
  return pileTopY(x, z);
}

/** 描く海底の高さ（m）。ブロックの山の下は、すき間から向こうが見えないよう、山の芯（捨石）の高さまで持ち上げる */
export function groundY(x: number, z: number): number {
  return Math.max(seabedY(x, z), pileTopY(x, z) - PILE_CORE_BELOW);
}

/** ブロックの山の芯（捨石）が、海底の上に出ている所か。すそより外は、元の海底のまま */
export function onPileCore(x: number, z: number): boolean {
  return pileTopY(x, z) - PILE_CORE_BELOW > seabedY(x, z) - 0.4;
}

/** 泳ぐ人から見た「底」の高さ（m）。海底と構造物の高い方 */
export function floorY(x: number, z: number): number {
  return Math.max(seabedY(x, z), structureTopY(x, z));
}

/** 今いる場所の呼び名。構造物・底質から決める */
export function placeAt(x: number, z: number): string {
  if (WALL_SEGMENTS.some((s) => wallSide(s, x, z).q < 22)) return "防波堤のそば";
  const b = bottomAt(x, z);
  if (b.rock > 0.4) return "岩礁";
  return b.silt > 0.5 ? "港の中" : "外海";
}
