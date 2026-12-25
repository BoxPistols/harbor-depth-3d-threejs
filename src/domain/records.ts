// 業務の対象物「記録」：しゅんせつ要望・再測深依頼・操業メモ。
// 本番ではAPIの先のデータベースに置くものを、localStorageと遅延を使ったモックで置き換えている。
// 呼ぶ側はPromiseを返す関数だけを知っていればよく、本物のAPIに差し替えても画面は変わらない
export type RecordKind = "dredge" | "resurvey" | "memo";
export type RecordStatus = "draft" | "submitted" | "in_progress" | "done";

export interface HarborRecord {
  id: string;
  kind: RecordKind;
  zoneId: string;
  title: string;
  /** しゅんせつ要望は概算費用（万円）、再測深依頼は測ってほしい日数以内、操業メモは水深（m） */
  value: number | null;
  status: RecordStatus;
  memo: string;
  updatedAt: string;
  /** 更新のたびに1増える。別の端末での更新とぶつかったことを見分ける */
  version: number;
}

export const KIND_LABEL: Record<RecordKind, string> = { dredge: "しゅんせつ要望", resurvey: "再測深依頼", memo: "操業メモ" };
export const STATUS_LABEL: Record<RecordStatus, string> = { draft: "下書き", submitted: "提出済み", in_progress: "対応中", done: "完了" };
export const VALUE_LABEL: Record<RecordKind, string> = { dredge: "概算費用（万円）", resurvey: "期限（日以内）", memo: "水深（m）" };

export class ConflictError extends Error {
  constructor(public latest: HarborRecord) { super("別の端末で更新されています"); }
}
export class ValidationError extends Error {
  constructor(public fields: Partial<Record<keyof HarborRecord, string>>) { super("入力を確認してください"); }
}
export class NotFoundError extends Error {
  constructor(public id: string) { super("記録が見つかりません"); }
}

export type RecordInput = Omit<HarborRecord, "id" | "updatedAt" | "version">;
/** 更新で変えてよい項目。id・種類・版・更新日はサーバーが決める */
export type RecordPatch = Partial<Pick<HarborRecord, "zoneId" | "title" | "value" | "status" | "memo">>;

// v1 は架空の港の区画にひも付いた記録。区画が変わったので、混ざらないように名前を分ける（v1 の中身は消さずに残す）
const KEY = "harbor-records-v2";
/** 端末の日付（YYYY-MM-DD）。toISOString だと世界標準時になり、日本では朝9時まで前の日になる */
export const dateOf = (d: Date) => [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
const today = () => dateOf(new Date());

const SEED: HarborRecord[] = [
  { id: "r-1", kind: "dredge", zoneId: "z-channel", title: "中の航路の浅い所を掘り下げたい", value: 27144, status: "submitted", memo: "総会で要望あり（架空の例）", updatedAt: "2026-11-18", version: 1 },
  { id: "r-2", kind: "resurvey", zoneId: "z-east", title: "東の岸壁の前を測り直したい", value: 30, status: "draft", memo: "", updatedAt: "2026-11-25", version: 1 },
  { id: "r-3", kind: "memo", zoneId: "z-ground", title: "港の南の漁場、東寄りで反応あり", value: 8, status: "done", memo: "", updatedAt: "2026-11-30", version: 1 },
];

const KINDS: RecordKind[] = ["dredge", "resurvey", "memo"];
const STATUSES: RecordStatus[] = ["draft", "submitted", "in_progress", "done"];
function isRecord(v: unknown): v is HarborRecord {
  if (!v || typeof v !== "object") return false;
  const r = v as Record<string, unknown>;
  return typeof r.id === "string" && typeof r.title === "string" && typeof r.zoneId === "string"
    && KINDS.includes(r.kind as RecordKind) && STATUSES.includes(r.status as RecordStatus)
    && (r.value === null || typeof r.value === "number") && typeof r.memo === "string"
    && typeof r.updatedAt === "string" && typeof r.version === "number";
}

function load(): HarborRecord[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      // 古い形や壊れた値が混ざっていても、読める記録だけを使う
      if (Array.isArray(parsed)) return parsed.filter(isRecord);
    }
  } catch { /* 読めないときは初期値で始める */ }
  return SEED.map((r) => ({ ...r }));
}
function save(rows: HarborRecord[]) {
  try { localStorage.setItem(KEY, JSON.stringify(rows)); kept = true; } catch { kept = false; /* 保存できない環境では、この画面の間だけ持つ */ }
}

/** 今の写しを保存できているか。できていないときは、古い保存で今の写しを上書きしない */
let kept = true;
let rows = load();
/** 別のタブで保存された記録を取り込む。取り込まずに保存すると、あちらの記録が消える */
function sync() {
  try { if (kept && localStorage.getItem(KEY)) rows = load(); } catch { /* 読めない環境では、今の写しを使う */ }
}
let seq = 0;
const newId = () => `r-${Date.now().toString(36)}-${(seq++).toString(36)}`;
const wait = (ms = 220) => new Promise((r) => setTimeout(r, ms));

export function validate(r: Pick<HarborRecord, "title" | "value" | "kind">) {
  const f: Partial<Record<keyof HarborRecord, string>> = {};
  if (!r.title.trim()) f.title = "件名を入れてください";
  else if (r.title.length > 60) f.title = "60文字以内にしてください";
  if (r.value !== null && (!Number.isFinite(r.value) || r.value < 0)) f.value = "0以上の数を入れてください";
  return f;
}

export const recordsApi = {
  async list(): Promise<HarborRecord[]> {
    await wait(120);
    sync();
    return rows.map((r) => ({ ...r }));
  },
  async get(id: string): Promise<HarborRecord> {
    await wait(80);
    sync();
    const cur = rows.find((r) => r.id === id);
    if (!cur) throw new NotFoundError(id);
    return { ...cur };
  },
  async create(input: RecordInput): Promise<HarborRecord> {
    await wait();
    const f = validate(input);
    if (Object.keys(f).length) throw new ValidationError(f);
    sync();
    const { kind, zoneId, title, value, status, memo } = input;
    const rec: HarborRecord = { kind, zoneId, title: title.trim(), value, status, memo, id: newId(), updatedAt: today(), version: 1 };
    rows = [rec, ...rows];
    save(rows);
    return { ...rec };
  },
  async update(id: string, patch: RecordPatch, version: number): Promise<HarborRecord> {
    await wait();
    sync();
    const cur = rows.find((r) => r.id === id);
    if (!cur) throw new NotFoundError(id);
    if (cur.version !== version) throw new ConflictError({ ...cur });
    const { zoneId, title, value, status, memo } = { ...cur, ...patch };
    const next: HarborRecord = { ...cur, zoneId, title: title.trim(), value, status, memo, version: cur.version + 1, updatedAt: today() };
    const f = validate(next);
    if (Object.keys(f).length) throw new ValidationError(f);
    rows = rows.map((r) => (r.id === id ? next : r));
    save(rows);
    return { ...next };
  },
  async remove(id: string): Promise<void> {
    await wait();
    sync();
    if (!rows.some((r) => r.id === id)) throw new NotFoundError(id);
    rows = rows.filter((r) => r.id !== id);
    save(rows);
  },
  /** 動作確認用：別の端末で更新されたことにする */
  touch(id: string) {
    sync();
    rows = rows.map((r) => (r.id === id ? { ...r, version: r.version + 1, memo: `${r.memo}（別の端末で追記）`.trim() } : r));
    save(rows);
  },
  reset() {
    rows = SEED.map((r) => ({ ...r }));
    save(rows);
  },
};

// ---- 画面が持つ一覧の写しを、APIの結果に合わせて直す（再読み込みを待たずに使えるように） ----
/** 同じidがあれば置き換え、なければ先頭に入れる */
export function upsertRecord(list: HarborRecord[], rec: HarborRecord): HarborRecord[] {
  return list.some((r) => r.id === rec.id) ? list.map((r) => (r.id === rec.id ? rec : r)) : [rec, ...list];
}
export function dropRecord(list: HarborRecord[], id: string): HarborRecord[] {
  return list.filter((r) => r.id !== id);
}
