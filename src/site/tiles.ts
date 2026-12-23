// 国土地理院の地図・写真のタイルと、津波の浸水想定のタイルを読み、場面の四角にぴったり重ねた1枚の画像にする。
// タイルは経緯度の網（ウェブメルカトル）で、場面の軸は真北から少し傾いている。そのため、升ごとに位置と傾きを求めて描く
import { fromTile, tilesOver, toScene } from "./geo";
import type { SiteMeta } from "./types";

type Geo = SiteMeta["geo"];

/** 画像にする範囲（場面の座標、m）。西の端が画像の左、北の端が上 */
export interface SceneRect { x0: number; z0: number; x1: number; z1: number }
export interface Tile { z: number; x: number; y: number }

/** 下に敷く図：標準地図・淡色地図・全国最新写真 */
export type BaseLayer = "std" | "pale" | "photo";
/** 重ねる図：津波浸水想定 */
export type TileLayer = BaseLayer | "tsunami";

/** 画面に必ず出す出典。利用の条件になっている */
export interface TileCredit { text: string; url: string }

const GSI: TileCredit = { text: "国土地理院", url: "https://maps.gsi.go.jp/development/ichiran.html" };
const HAZARD: TileCredit = { text: "ハザードマップポータルサイト", url: "https://disaportal.gsi.go.jp/" };

interface Layer {
  name: string;
  /** 配っているいちばん粗いズームと、いちばん細かいズーム */
  min: number;
  max: number;
  /** 写真は、画像の画素より粗くならないズームにする。地図は字の大きさが図の縮尺に合うよう、いちばん近いズームにする */
  sharp: boolean;
  credit: TileCredit;
  url: (t: Tile) => string;
}

const gsi = (id: string, ext: string) => ({ z, x, y }: Tile) => `https://cyberjapandata.gsi.go.jp/xyz/${id}/${z}/${x}/${y}.${ext}`;

export const LAYERS: Record<TileLayer, Layer> = {
  std: { name: "標準地図", min: 5, max: 18, sharp: false, credit: GSI, url: gsi("std", "png") },
  pale: { name: "淡色地図", min: 5, max: 18, sharp: false, credit: GSI, url: gsi("pale", "png") },
  photo: { name: "全国最新写真", min: 2, max: 18, sharp: true, credit: GSI, url: gsi("seamlessphoto", "jpg") },
  tsunami: { name: "津波浸水想定", min: 2, max: 17, sharp: true, credit: HAZARD, url: ({ z, x, y }) => `https://disaportaldata.gsi.go.jp/raster/04_tsunami_newlegend_data/${z}/${x}/${y}.png` },
};

/** タイル1枚の一辺（画素） */
export const TILE = 256;
/** 同時に読む本数。配る側に負担をかけないための上限 */
export const LANES = 6;
/** 1枚の画像に使うタイルの上限。超えるときはズームを下げる */
export const MAX_TILES = 360;
/** 1枚のタイルを待つ時間（ミリ秒） */
const PATIENCE = 15000;

// ---- 置き場所の計算 ----

const corners = ({ x0, z0, x1, z1 }: SceneRect): [number, number, number, number] => [x0, z0, x1, z1];

/** そのズームのタイルの1画素が、この場所で何 m か */
export const metersPerPixel = (g: Geo, zoom: number) => 360 / (TILE * 2 ** zoom * g.lonX);

/** 四角を pixels（横の画素数）で描くときのズーム */
export function chooseZoom(g: Geo, rect: SceneRect, pixels: number, layer: TileLayer, limit = MAX_TILES): number {
  const { min, max, sharp } = LAYERS[layer], exact = Math.log2(metersPerPixel(g, 0) * pixels / (rect.x1 - rect.x0));
  // 写真でも、わずか（7%）に足りないだけなら1段粗い方で済ませる。1段上げると枚数が4倍になる
  let zoom = Math.min(max, Math.max(min, sharp ? Math.ceil(exact - 0.1) : Math.round(exact)));
  while (zoom > min && tilesOver(g, corners(rect), zoom).length > limit) zoom--;
  return zoom;
}

/** 四角にかかるタイル。真ん中に近い順（見ている所から先に読む） */
export function tilesFor(g: Geo, rect: SceneRect, zoom: number): Tile[] {
  const list = tilesOver(g, corners(rect), zoom), mid = (k: "x" | "y") => (list[0][k] + list[list.length - 1][k]) / 2, cx = mid("x"), cy = mid("y");
  return list.map(({ x, y }) => ({ z: zoom, x, y })).sort((a, b) => Math.hypot(a.x - cx, a.y - cy) - Math.hypot(b.x - cx, b.y - cy));
}

/** canvas の setTransform に渡す並び */
export type Matrix = [number, number, number, number, number, number];

/** タイルの中の画素（左上が 0）→ 画像の画素。1枚の中では、曲がりは 0.01 画素より小さく、一次の変換で足りる */
export function tileMatrix(g: Geo, { z, x, y }: Tile, rect: SceneRect, pixels: number): Matrix {
  const k = pixels / (rect.x1 - rect.x0);
  const at = (tx: number, ty: number) => { const [sx, sz] = toScene(g, fromTile(tx, ty, z)); return [(sx - rect.x0) * k, (sz - rect.z0) * k]; };
  const o = at(x, y), east = at(x + 1, y), south = at(x, y + 1);
  return [(east[0] - o[0]) / TILE, (east[1] - o[1]) / TILE, (south[0] - o[0]) / TILE, (south[1] - o[1]) / TILE, o[0], o[1]];
}

// ---- 読み込み ----

/** タイルを1枚も読めなかった。message は、そのまま利用者に見せられる日本語 */
export class TileLoadError extends Error {
  constructor(message: string, readonly failed: number, cause?: unknown) {
    super(message, { cause });
    this.name = "TileLoadError";
  }
}

/** list を順に、同時に lanes 本まで動かす。1つ失敗しても残りを続け、失敗した物と、最初の理由を返す */
export async function inLanes<T>(list: readonly T[], lanes: number, job: (item: T) => Promise<void>, signal?: AbortSignal): Promise<{ failed: T[]; cause: unknown }> {
  const failed: T[] = [];
  let next = 0, cause: unknown;
  const lane = async () => {
    while (next < list.length) {
      signal?.throwIfAborted();
      const item = list[next++];
      try {
        await job(item);
      } catch (e) {
        signal?.throwIfAborted(); // 呼ぶ側が自分で止めたときは、失敗に数えない
        cause ??= e;
        failed.push(item);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(lanes, list.length) }, lane));
  signal?.throwIfAborted();
  return { failed, cause };
}

/** タイルの画像を1枚読む */
export function loadTile(url: string, signal?: AbortSignal): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    const end = (error?: unknown) => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", stop);
      image.onload = image.onerror = null;
      if (error === undefined) return resolve(image);
      image.src = ""; // 読みかけの通信を止める
      reject(error);
    };
    const stop = () => end(signal?.reason);
    const timer = setTimeout(() => end(new Error(`${PATIENCE / 1000}秒待っても届かない：${url}`)), PATIENCE);
    image.crossOrigin = "anonymous"; // これが無いと、描いた canvas を WebGL のテクスチャに使えない
    image.onload = () => end();
    image.onerror = () => end(new Error(`読めない：${url}`));
    if (signal?.aborted) return stop();
    signal?.addEventListener("abort", stop);
    image.src = url;
  });
}

// ---- 1枚の画像にする ----

export interface TileOptions {
  /** 津波の浸水想定を重ねる */
  hazard?: boolean;
  /** 浸水想定を重ねる濃さ（0〜1、既定 0.75） */
  hazardOpacity?: number;
  /** 読めなかった升に塗る色。無ければ透明のまま */
  background?: string;
  signal?: AbortSignal;
  /** 読み終えた枚数を知らせる */
  onProgress?: (done: number, total: number) => void;
  /** タイルの取り方。試すときに差し替える */
  load?: (tile: Tile, layer: TileLayer, signal?: AbortSignal) => Promise<CanvasImageSource>;
}

export interface TileImage {
  canvas: HTMLCanvasElement;
  zoom: number;
  /** 下に敷く図の枚数と、読めなかった枚数 */
  total: number;
  failed: number;
  /**
   * 浸水想定の枚数と、読めなかった枚数。浸水の無い所のタイルは初めから配られていないので、
   * absent があっても失敗とは限らない。全部が absent のときだけ、範囲の外か通信の失敗かを疑う
   */
  hazard: { total: number; absent: number } | null;
  /** 画面に出す出典 */
  credits: TileCredit[];
}

function sheet(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("地図のタイルを描く canvas を作れない");
  return { canvas, context };
}

/**
 * タイルを画像に置く。少し傾けて描くと縁の画素が半分だけ塗られ、となりとの間に下の色の筋が出る。
 * そこで縁を1画素ずつ外へ延ばして重ね、重なった所は「足す」のではなく「置き換える」。半透明の図でも、継ぎ目だけ濃くならない
 */
function stamper(target: CanvasRenderingContext2D) {
  const { canvas: pad, context: p } = sheet(TILE + 2, TILE + 2);
  return (image: CanvasImageSource, m: Matrix) => {
    p.clearRect(0, 0, TILE + 2, TILE + 2);
    // 中を 1 ずつずらして重ね描きすると、外側の1画素に縁の色が残る。半透明でも濃くならないよう、縁だけを切り出して描く
    for (const [from, size, to] of [[0, 1, 0], [0, TILE, 1], [TILE - 1, 1, TILE + 1]]) for (const [fromY, sizeY, toY] of [[0, 1, 0], [0, TILE, 1], [TILE - 1, 1, TILE + 1]]) {
      p.drawImage(image, from, fromY, size, sizeY, to, toY, size, sizeY);
    }
    target.setTransform(...m);
    target.globalCompositeOperation = "destination-out";
    target.fillRect(-1, -1, TILE + 2, TILE + 2);
    target.globalCompositeOperation = "lighter";
    target.drawImage(pad, -1, -1);
    target.globalCompositeOperation = "source-over";
    target.setTransform(1, 0, 0, 1, 0, 0);
  };
}

/** 四角 rect の図を、横 pixels 画素の canvas に描く。1枚も読めなければ TileLoadError になる */
export async function drawTiles(g: Geo, rect: SceneRect, pixels: number, layer: BaseLayer, options: TileOptions = {}): Promise<TileImage> {
  const { hazard = false, hazardOpacity = 0.75, background, signal, onProgress, load = (t, l, s) => loadTile(LAYERS[l].url(t), s) } = options;
  const height = Math.round(pixels * (rect.z1 - rect.z0) / (rect.x1 - rect.x0));
  const below = sheet(pixels, height), above = hazard ? sheet(pixels, height) : null;
  const plan = (l: TileLayer, target: CanvasRenderingContext2D) => {
    const zoom = chooseZoom(g, rect, pixels, l), put = stamper(target);
    target.imageSmoothingQuality = "high";
    return { zoom, jobs: tilesFor(g, rect, zoom).map((tile) => ({ tile, layer: l, put })) };
  };
  const base = plan(layer, below.context), over = above ? plan("tsunami", above.context) : null;
  const jobs = [...base.jobs, ...(over?.jobs ?? [])];
  let done = 0;
  const { failed, cause } = await inLanes(jobs, LANES, async (j) => {
    try {
      j.put(await load(j.tile, j.layer, signal), tileMatrix(g, j.tile, rect, pixels));
    } finally {
      onProgress?.(++done, jobs.length);
    }
  }, signal);
  const lost = failed.filter((j) => j.layer === layer).length;
  if (lost === base.jobs.length) {
    const why = globalThis.navigator?.onLine === false ? "端末がネットワークにつながっていません。" : "国土地理院の配信に届かないか、応答がありませんでした。";
    throw new TileLoadError(`${LAYERS[layer].name}を表示できませんでした。${why}時間をおいて、もう一度選んでください。`, lost, cause);
  }
  if (background) {
    below.context.globalCompositeOperation = "destination-over";
    below.context.fillStyle = background;
    below.context.fillRect(0, 0, pixels, height);
    below.context.globalCompositeOperation = "source-over";
  }
  if (above) {
    below.context.globalAlpha = hazardOpacity;
    below.context.drawImage(above.canvas, 0, 0);
    below.context.globalAlpha = 1;
    above.canvas.width = 0; // 大きな控えのメモリを、すぐに返す
  }
  return {
    canvas: below.canvas, zoom: base.zoom, total: base.jobs.length, failed: lost,
    hazard: over && { total: over.jobs.length, absent: failed.length - lost },
    credits: [LAYERS[layer].credit, ...(over ? [HAZARD] : [])],
  };
}
