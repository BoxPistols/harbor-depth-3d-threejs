// 記録（しゅんせつ要望・再測深依頼・操業メモ）の作成・編集・削除
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { ZONES } from "../site/zones";
import {
  ConflictError, NotFoundError, ValidationError, recordsApi, validate,
  KIND_LABEL, STATUS_LABEL, VALUE_LABEL,
  type HarborRecord, type RecordInput, type RecordKind, type RecordStatus,
} from "../domain/records";
import type { ApiCall, ApiLog, RecordStore } from "../react/useRecords";
import { Icon, type IconName } from "./Icon";
import { useCoarse } from "./useCompact";

/** 保存のキー。MacとWindowsで、書き方を分ける */
const SAVE_KEY = /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘ Enter" : "Ctrl Enter";

export const REC_ICON: Record<RecordKind, IconName> = { dredge: "anchor", resurvey: "ship", memo: "fish" };

/** 右の欄に出す対象：既存の記録か、作りかけの下書きか */
export type RecordTarget =
  /** notice：開いたときに出す知らせ（作成の直後に「保存しました」を残すため）。later：保存を待つ間に書き足していた入力 */
  | { type: "record"; id: string; notice?: string; later?: RecordInput }
  | { type: "new"; draft: RecordInput };

/** 保存を待つ間に書き足した分が残っているときの知らせ */
const UNSAVED = "保存しました。あとから書き足した分は、まだ保存していません";

/** この部品がまだ画面に出ているか。保存や削除を待つ間に閉じたかを見る */
function useLive() {
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  return live;
}

/**
 * 選んだ記録を一覧から引いて編集フォームを出す。
 * 一覧にまだ無い（読み込み中）・もう無い（削除された）ときも落ちずに案内を出す
 */
export function RecordPanel({ target, store, onSaved, onDeleted, onZone, onClose, onDirty }: {
  target: RecordTarget; store: RecordStore;
  onSaved: (r: HarborRecord, later?: RecordInput) => void; onDeleted: () => void; onZone: (id: string) => void; onClose: () => void;
  /** 書きかけの入力があるかが変わったとき */
  onDirty?: (dirty: boolean) => void;
}) {
  // 待つ間に閉じたり別の物を選んだりしていたら、一覧にだけ反映し、選んでいる物は変えない
  const live = useLive();
  const saved = (r: HarborRecord, later?: RecordInput) => { store.saved(r); if (live.current) onSaved(r, later); };
  if (target.type === "new") {
    return (
      <RecordEditor
        initial={target.draft} record={null} call={store.call} log={store.log}
        onSaved={saved}
        onDeleted={() => undefined} onZone={onZone} onClose={onClose} onDirty={onDirty}
      />
    );
  }
  const record = store.records.find((r) => r.id === target.id) ?? null;
  if (!record) return <RecordMissing loading={!store.loaded} onClose={onClose} />;
  return (
    <RecordEditor
      initial={target.later ?? record} record={record} call={store.call} log={store.log} notice={target.notice} unsaved={!!target.later}
      onSaved={saved}
      onDeleted={() => { store.removed(record.id); if (live.current) onDeleted(); }}
      onRemoteDeleted={() => store.removed(record.id)}
      onZone={onZone} onClose={onClose} onDirty={onDirty}
    />
  );
}

function RecordMissing({ loading, onClose }: { loading: boolean; onClose: () => void }) {
  return (
    <div className="dcard" role="status">
      <div className="dhead">
        <span className="sicon"><Icon name="file" /></span>
        <div><h2>{loading ? "記録を読み込んでいます" : "記録が見つかりません"}</h2>
          <p className="sub">{loading ? "少しお待ちください" : "削除されたか、別の端末で消された可能性があります"}</p></div>
      </div>
      {!loading && <div className="actions"><button type="button" className="btn" onClick={onClose}><Icon name="home" />全体に戻る</button></div>}
    </div>
  );
}

export function RecordEditor({ initial, record, call, log, notice = "", unsaved = false, onSaved, onDeleted, onRemoteDeleted, onZone, onClose, onDirty }: {
  initial: RecordInput;
  notice?: string;
  /** はじめから、保存していない入力が入っているか */
  unsaved?: boolean;
  record: HarborRecord | null;
  call: ApiCall;
  log: ApiLog[];
  /** later：待つ間に書き足していたときの、いまの入力 */
  onSaved: (r: HarborRecord, later?: RecordInput) => void; onDeleted: () => void; onZone: (id: string) => void;
  /** 保存しようとしたら、すでに別の端末で消されていたとき */
  onRemoteDeleted?: () => void;
  onClose: () => void; onDirty?: (dirty: boolean) => void;
}) {
  const coarse = useCoarse(); // 指で操作する端末には、キーの説明を出さない
  const kind = initial.kind;
  const [title, setTitle] = useState(initial.title);
  const [zoneId, setZoneId] = useState(initial.zoneId);
  const [value, setValue] = useState(initial.value === null ? "" : String(initial.value));
  const [status, setStatus] = useState<RecordStatus>(initial.status);
  const [memo, setMemo] = useState(initial.memo);
  const [errors, setErrors] = useState<Partial<Record<string, string>>>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(unsaved ? UNSAVED : notice);
  const [armed, setArmed] = useState(false);
  const [version, setVersion] = useState(record?.version ?? 0);
  const live = useLive();
  /** 入力した回数と、いまの入力。保存を待つ間に書き足したかを見る */
  const edits = useRef(0), now = useRef<RecordInput>(initial);
  now.current = { kind, zoneId, title, value: value.trim() === "" ? null : Number(value), status, memo };
  useEffect(() => { if (unsaved) onDirty?.(true); return () => onDirty?.(false); }, [onDirty, unsaved]);
  // 作成して保存すると、編集のフォームに作り直されて、押した保存ボタンが消える。キーボードの位置を、新しい保存ボタンへ引き継ぐ
  const submit = useRef<HTMLButtonElement>(null), taken = useRef(!!notice);
  useEffect(() => { if (taken.current && document.activeElement === document.body) submit.current?.focus({ preventScroll: true }); }, []);

  const save = async (e?: FormEvent) => {
    e?.preventDefault();
    if (busy) return;
    const body = now.current, started = edits.current;
    // 入力の誤りは送る前にその場で知らせる（APIでも同じ検査をする。こちらは待たせないため）
    const invalid = validate(body);
    if (Object.keys(invalid).length) { setErrors(invalid); setMessage("入力を確認してください"); return; }
    setBusy(true); setMessage("保存しています"); setErrors({});
    try {
      const r = record
        ? await call("PATCH", `/records/${record.id}`, () => recordsApi.update(record.id, body, version))
        : await call("POST", "/records", () => recordsApi.create(body));
      const more = edits.current !== started;
      setVersion(r.version);
      setMessage(more ? UNSAVED : "保存しました");
      setBusy(false);
      if (live.current && !more) onDirty?.(false);
      onSaved(r, more ? now.current : undefined);
    } catch (err) {
      setBusy(false);
      if (err instanceof ValidationError) { setErrors(err.fields); setMessage("入力を確認してください"); }
      else if (err instanceof ConflictError) {
        const l = err.latest;
        setMessage("別の端末で先に更新されていました。最新の内容を読み込みました。自分の変更を入れ直して保存してください");
        setTitle(l.title); setZoneId(l.zoneId); setValue(l.value === null ? "" : String(l.value));
        setStatus(l.status); setMemo(l.memo); setVersion(l.version);
      } else if (err instanceof NotFoundError) {
        setMessage("この記録は別の端末で削除されていました");
        onRemoteDeleted?.();
      } else setMessage("保存できませんでした");
    }
  };
  const remove = async () => {
    if (!record || busy) return;
    if (!armed) { setArmed(true); return; }
    setBusy(true);
    try { await call("DELETE", `/records/${record.id}`, () => recordsApi.remove(record.id)); onDeleted(); }
    catch (err) {
      setBusy(false); setArmed(false);
      if (err instanceof NotFoundError) { setMessage("この記録はすでに削除されていました"); onRemoteDeleted?.(); }
      else setMessage("削除できませんでした");
    }
  };
  // Enterは日本語の変換確定に使うので送信しない。保存は ⌘/Ctrl + Enter
  const onKey = (e: KeyboardEvent<HTMLFormElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void save(); }
    else if (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT") e.preventDefault();
  };

  return (
    <form className="dcard" onSubmit={save} onKeyDown={onKey} onChange={() => { edits.current++; onDirty?.(true); }} noValidate aria-label={record ? KIND_LABEL[kind] : `${KIND_LABEL[kind]}を作る`}>
      <div className="dhead">
        <span className="sicon"><Icon name={REC_ICON[kind]} /></span>
        <div><h2>{record ? KIND_LABEL[kind] : `${KIND_LABEL[kind]}を作る`}</h2>
          <p className="sub">{record ? `更新 ${record.updatedAt}・版 ${version}` : "下書きから始めます"}</p></div>
        <button type="button" className="icon-btn plain" onClick={onClose} aria-label="閉じる" title="保存せずに閉じる"><Icon name="x" /></button>
      </div>
      <label className="fld">件名
        <input value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} aria-invalid={!!errors.title} placeholder={coarse ? undefined : "Enterでは保存されません（変換の確定に使うため）"} />
        {errors.title && <small className="err">{errors.title}</small>}
      </label>
      <div className="two">
        <label className="fld">区画
          <select value={zoneId} onChange={(e) => setZoneId(e.target.value)}>
            {ZONES.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}
          </select>
        </label>
        <label className="fld">{VALUE_LABEL[kind]}
          <input type="number" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} aria-invalid={!!errors.value} />
          {errors.value && <small className="err">{errors.value}</small>}
        </label>
      </div>
      <label className="fld">状態
        <select value={status} onChange={(e) => setStatus(e.target.value as RecordStatus)}>
          {(Object.keys(STATUS_LABEL) as RecordStatus[]).map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
        </select>
      </label>
      <label className="fld">申し送り
        <textarea rows={3} maxLength={500} value={memo} onChange={(e) => setMemo(e.target.value)} placeholder={coarse ? undefined : `Enterで改行。保存は ${SAVE_KEY}`} />
      </label>
      <div className="actions">
        {/* disabled にすると、キーボードの位置が画面の先頭へ戻る。2度目の保存は save() が止める */}
        <button ref={submit} type="submit" className="btn primary" aria-disabled={busy || undefined}><Icon name="save" />保存{!coarse && <kbd>{SAVE_KEY}</kbd>}</button>
        <button type="button" className="btn" onClick={() => onZone(zoneId)}><Icon name="target" />区画を見る</button>
        {record && <button type="button" className={`btn push${armed ? " danger" : ""}`} onClick={remove} disabled={busy}><Icon name="trash" />{armed ? "もう一度押すと削除" : "削除"}</button>}
      </div>
      <p className="status" role="status">{message}</p>
      <details className="apilog">
        <summary><Icon name="api" />モックAPIの動き</summary>
        <ol>{log.map((l, i) => <li key={i} className={l.ok ? "" : "ng"}><span>{l.at}</span><b>{l.method}</b><span>{l.path}</span><span>{l.result}</span></li>)}</ol>
        {record && <button type="button" className="btn" onClick={() => { recordsApi.touch(record.id); setMessage("別の端末で更新されたことにしました。保存すると409になります"); }}><Icon name="refresh" />別の端末で更新されたことにする</button>}
      </details>
    </form>
  );
}
