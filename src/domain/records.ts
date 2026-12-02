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

const KEY = "harbor-records-v1";
const today = () => new Date().toISOString().slice(0, 10);

const SEED: HarborRecord[] = [
  { id: "r-1", kind: "dredge", zoneId: "z-east", title: "東側の通り道の浅瀬を掘り下げたい", value: 980, status: "submitted", memo: "漁協の総会で要望あり", updatedAt: "2026-11-18", version: 1 },
  { id: "r-2", kind: "resurvey", zoneId: "z-berth", title: "西岸壁の前を測り直したい", value: 30, status: "draft", memo: "", updatedAt: "2026-11-25", version: 1 },
  { id: "r-3", kind: "memo", zoneId: "z-ground", title: "南西の駆け上がりで反応あり", value: 18, status: "done", memo: "", updatedAt: "2026-11-30", version: 1 },
];

function load(): HarborRecord[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw) as HarborRecord[];
  } catch { /* 読めないときは初期値で始める */ }
  return SEED.map((r) => ({ ...r }));
}
function save(rows: HarborRecord[]) {
  try { localStorage.setItem(KEY, JSON.stringify(rows)); } catch { /* 保存できない環境では、この画面の間だけ持つ */ }
}

let rows = load();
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
    return rows.map((r) => ({ ...r }));
  },
  async create(input: Omit<HarborRecord, "id" | "updatedAt" | "version">): Promise<HarborRecord> {
    await wait();
    const f = validate(input);
    if (Object.keys(f).length) throw new ValidationError(f);
    const rec: HarborRecord = { ...input, id: `r-${Date.now().toString(36)}`, updatedAt: today(), version: 1 };
    rows = [rec, ...rows];
    save(rows);
    return { ...rec };
  },
  async update(id: string, patch: Partial<HarborRecord>, version: number): Promise<HarborRecord> {
    await wait();
    const cur = rows.find((r) => r.id === id);
    if (!cur) throw new Error("記録が見つかりません");
    if (cur.version !== version) throw new ConflictError({ ...cur });
    const next = { ...cur, ...patch, id, version: cur.version + 1, updatedAt: today() };
    const f = validate(next);
    if (Object.keys(f).length) throw new ValidationError(f);
    rows = rows.map((r) => (r.id === id ? next : r));
    save(rows);
    return { ...next };
  },
  async remove(id: string): Promise<void> {
    await wait();
    rows = rows.filter((r) => r.id !== id);
    save(rows);
  },
  /** 動作確認用：別の端末で更新されたことにする */
  touch(id: string) {
    rows = rows.map((r) => (r.id === id ? { ...r, version: r.version + 1, memo: `${r.memo}（別の端末で追記）`.trim() } : r));
    save(rows);
  },
  reset() {
    rows = SEED.map((r) => ({ ...r }));
    save(rows);
  },
};
