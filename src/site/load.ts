// 港のデータを読む。目次（site.json）と、縮めた格子や形（.bin）を取ってきて、計算と描画に使える配列へ戻す。
// 判定に使う水深（loadSite）と、描くためだけのデータ（loadDrawing）を分ける。3Dが使えない端末でも、一覧と判定は出せるようにするため
import type { GridMeta, SiteMeta } from "./types";

/** 計算に使うデータ。水深の格子と目次 */
export interface SiteData {
  /** データの置き場所（末尾に / が付く） */
  base: string;
  meta: SiteMeta;
  /** 海底の高さ（m。海面より下が負）。並びは meta.depth */
  height: Float32Array;
  /** 升の種類（SeaKind）。並びは height と同じ */
  kind: Uint8Array;
}

/** 描くためだけに使うデータ */
export interface SiteDrawing {
  /** 海面の場（uint8×4。SEA_FIELD）。並びは meta.sea */
  sea: Uint8Array;
  /** 周り 8km の海面の場（uint8×2）。並びは meta.seaFar */
  seaFar: Uint8Array;
  /** 陸の面。頂点と三角形が差分のまま入っている（src/scene/port/land.ts の decodeLand が戻す） */
  land: ArrayBuffer;
  /** 岸壁の縦の面。1枚あたり int16×6 */
  walls: Int16Array;
}

export type LoadFailure =
  /** 通信できない */ | "network"
  /** ファイルが無い・サーバーが返せない */ | "missing"
  /** 中身が壊れている・長さが合わない */ | "broken"
  /** ブラウザが縮めた形式を開けない */ | "unsupported";

/** 読み込みに失敗した。message は、そのまま利用者に見せられる日本語 */
export class SiteLoadError extends Error {
  constructor(message: string, readonly reason: LoadFailure, readonly file: string, cause?: unknown) {
    super(message, { cause });
    this.name = "SiteLoadError";
  }
}

export interface LoadOptions {
  signal?: AbortSignal;
  /** データの取り方。テストでファイルから読むときに差し替える */
  fetch?: (url: string, init?: RequestInit) => Promise<Response>;
}

async function get(base: string, file: string, { signal, fetch: take = fetch }: LoadOptions): Promise<Response> {
  let res: Response;
  try {
    res = await take(base + file, { signal });
  } catch (e) {
    signal?.throwIfAborted(); // 呼ぶ側が自分で止めたときは、失敗として見せない
    throw new SiteLoadError("港のデータを受け取れませんでした。通信の状態を確かめて、もう一度読み込んでください。", "network", file, e);
  }
  if (!res.ok && res.status !== 404) {
    throw new SiteLoadError(`サーバーが港のデータを返せませんでした（${res.status}）。時間をおいて、もう一度読み込んでください。`, "missing", file);
  }
  // 無いファイルに、404 の代わりにトップページの HTML を返す配信の設定がある
  if (!res.ok || res.headers.get("content-type")?.includes("text/html")) {
    throw new SiteLoadError(`港のデータの一部（${file}）が見つかりません。ページを読み込み直しても続くときは、管理者に知らせてください。`, "missing", file);
  }
  return res;
}

const broken = (file: string, why: string, cause?: unknown) =>
  new SiteLoadError(`港のデータ（${file}）が壊れています。ページを読み込み直してください。続くときは、管理者に知らせてください（${why}）。`, "broken", file, cause);

/** 縮めた .bin を読んで戻す。bytes は戻したあとの長さ */
async function getBin(base: string, file: string, bytes: number, options: LoadOptions): Promise<ArrayBuffer> {
  let expand: DecompressionStream;
  try {
    expand = new DecompressionStream("deflate-raw");
  } catch (e) {
    throw new SiteLoadError("お使いのブラウザは、港のデータの形式に対応していません。ブラウザを新しくしてから開いてください。", "unsupported", file, e);
  }
  const res = await get(base, file, options);
  let packed: ArrayBuffer;
  try {
    packed = await res.arrayBuffer();
  } catch (e) {
    options.signal?.throwIfAborted();
    throw new SiteLoadError("港のデータの受け取りが途中で切れました。通信の状態を確かめて、もう一度読み込んでください。", "network", file, e);
  }
  let raw: ArrayBuffer;
  try {
    raw = await new Response(new Response(packed).body!.pipeThrough(expand)).arrayBuffer();
  } catch (e) {
    throw broken(file, "縮めたデータを戻せない", e);
  }
  // 足りないぶんを 0 で埋めると、誤った海底を正しく見せてしまうので、長さが違えば使わない
  if (raw.byteLength !== bytes) throw broken(file, `長さが ${raw.byteLength} バイト、期待は ${bytes} バイト`);
  return raw;
}

/** 目次に、使う項目がそろっているか */
function checkMeta(v: unknown): SiteMeta {
  const m = v as Partial<SiteMeta> | null;
  const numbers = (o: unknown, keys: string[]) => !!o && keys.every((k) => Number.isFinite((o as Record<string, unknown>)[k]));
  const grid = (g: unknown) => numbers(g, ["cols", "rows", "step", "x0", "z0"]) && typeof (g as GridMeta).file === "string";
  const missing = [
    !grid(m?.depth) && "depth", !grid(m?.kind) && "kind", !grid(m?.sea) && "sea", !grid(m?.seaFar) && "seaFar",
    !numbers(m?.land, ["vertices", "triangles"]) && "land", !numbers(m?.walls, ["count"]) && "walls",
    !numbers(m?.geo, ["lon0", "lat0", "lonX", "lonZ", "latX", "latZ"]) && "geo",
    !/^\d{4}-\d{2}-\d{2}$/.test(m?.survey?.sea ?? "") && "survey",
  ].filter(Boolean);
  if (missing.length) throw broken("site.json", `${missing.join("・")} が無い`);
  if (m!.depth!.cols !== m!.kind!.cols || m!.depth!.rows !== m!.kind!.rows) throw broken("site.json", "水深と種類の格子の大きさが違う");
  return m as SiteMeta;
}

/** 行ごとに左どなりとの差で書かれた int16 を、元の値に戻す（その場で書き換える）。あふれは 16 ビットで回り込ませて打ち消す */
function undelta16(d: Int16Array, cols: number): Int16Array {
  for (let r = 0; r < d.length; r += cols) for (let c = 1; c < cols; c++) d[r + c] += d[r + c - 1];
  return d;
}

/** 目次と水深の格子を読む。base はデータの置き場所（例：`${import.meta.env.BASE_URL}data/sites/fukude/`） */
export async function loadSite(base: string, options: LoadOptions = {}): Promise<SiteData> {
  const root = base.endsWith("/") ? base : `${base}/`;
  const res = await get(root, "site.json", options);
  let json: unknown;
  try {
    json = await res.json();
  } catch (e) {
    options.signal?.throwIfAborted();
    throw broken("site.json", "目次を読めない", e);
  }
  const meta = checkMeta(json);
  const cells = meta.depth.cols * meta.depth.rows;
  const [depth, kind] = await Promise.all([
    getBin(root, meta.depth.file, cells * 2, options),
    getBin(root, meta.kind.file, cells, options),
  ]);
  // 目次の並びのとおり、リトルエンディアンの環境（今のブラウザすべて）で読む前提
  const cm = undelta16(new Int16Array(depth), meta.depth.cols), height = new Float32Array(cells);
  for (let i = 0; i < cells; i++) height[i] = cm[i] / 100;
  return { base: root, meta, height, kind: new Uint8Array(kind) };
}

/** 描くためのデータ（海面の場・陸・岸壁）を読む。写真と、建物などの部品はそれぞれの担当が base から読む */
export async function loadDrawing({ base, meta }: Pick<SiteData, "base" | "meta">, options: LoadOptions = {}): Promise<SiteDrawing> {
  const [sea, seaFar, land, walls] = await Promise.all([
    getBin(base, meta.sea.file, meta.sea.cols * meta.sea.rows * 4, options),
    getBin(base, meta.seaFar.file, meta.seaFar.cols * meta.seaFar.rows * 2, options),
    getBin(base, meta.land.file, meta.land.vertices * 6 + meta.land.triangles * 12, options),
    getBin(base, meta.walls.file, meta.walls.count * 12, options),
  ]);
  return { sea: new Uint8Array(sea), seaFar: new Uint8Array(seaFar), land, walls: new Int16Array(walls) };
}
