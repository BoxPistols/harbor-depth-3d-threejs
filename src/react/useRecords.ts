// 記録の一覧と、モックAPIの呼び出し記録を持つ。
// 保存・削除の結果は再読み込みを待たずに一覧へ反映し、選んだ記録が一覧にない瞬間を作らない
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ConflictError, NotFoundError, ValidationError, dropRecord, recordsApi, upsertRecord, type HarborRecord,
} from "../domain/records";

export interface ApiLog { at: string; method: string; path: string; result: string; ok: boolean }
export type ApiCall = <T>(method: string, path: string, fn: () => Promise<T>) => Promise<T>;

export function statusCode(e: unknown) {
  return e instanceof ConflictError ? "409" : e instanceof ValidationError ? "422" : e instanceof NotFoundError ? "404" : "500";
}

export function useRecords() {
  const [records, setRecords] = useState<HarborRecord[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [log, setLog] = useState<ApiLog[]>([]);
  // 後から出した一覧の要求だけを採用する（古い応答で新しい保存結果を上書きしない）
  const reqSeq = useRef(0);

  const call: ApiCall = useCallback(async (method, path, fn) => {
    const t0 = performance.now();
    const at = new Date().toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    try {
      const v = await fn();
      setLog((l) => [{ at, method, path, result: `200 ${Math.round(performance.now() - t0)}ms`, ok: true }, ...l].slice(0, 12));
      return v;
    } catch (e) {
      setLog((l) => [{ at, method, path, result: statusCode(e), ok: false }, ...l].slice(0, 12));
      throw e;
    }
  }, []);

  const reload = useCallback(async () => {
    const my = ++reqSeq.current;
    try {
      const list = await call("GET", "/records", recordsApi.list);
      if (my === reqSeq.current) { setRecords(list); setLoaded(true); }
    } catch { if (my === reqSeq.current) setLoaded(true); }
  }, [call]);
  useEffect(() => { void reload(); }, [reload]);

  /** 保存できた記録を一覧に入れ、裏で最新を読み直す */
  const saved = useCallback((r: HarborRecord) => {
    reqSeq.current++; // 保存より前に出した一覧の要求は捨てる
    setRecords((l) => upsertRecord(l, r));
    void reload();
  }, [reload]);
  const removed = useCallback((id: string) => {
    reqSeq.current++;
    setRecords((l) => dropRecord(l, id));
    void reload();
  }, [reload]);

  return { records, loaded, log, call, reload, saved, removed };
}
export type RecordStore = ReturnType<typeof useRecords>;
