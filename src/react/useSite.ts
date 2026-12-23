// 福田漁港のデータ（目次と水深の格子）を読んで、集計に使える形で返す。
// 画面を行き来しても読み直さないよう、読んだ結果はモジュールに1つだけ持つ
import { useCallback, useEffect, useState } from "react";
import { createField, type SeaField } from "../site/field";
import { SiteLoadError, loadSite, type SiteData } from "../site/load";
import { ZONES } from "../site/zones";

export interface Site { data: SiteData; field: SeaField }
export type SiteState = { status: "loading" } | { status: "ready"; site: Site } | { status: "error"; message: string };

export const SITE_BASE = `${import.meta.env.BASE_URL}data/sites/fukude/`;

let pending: Promise<Site> | null = null;
let ready: Site | null = null;

/** 読み込みは1回だけ始める。失敗したら、次に呼ばれたときにやり直す */
export function loadHarbor(): Promise<Site> {
  pending ??= loadSite(SITE_BASE).then((data) => {
    ready = { data, field: createField(data, ZONES.map(({ poly, sedimentPerYear }) => ({ poly, sedimentPerYear }))) };
    return ready;
  }).catch((e: unknown) => { pending = null; throw e; });
  return pending;
}

export function useSite(): [SiteState, retry: () => void] {
  const [state, setState] = useState<SiteState>(() => (ready ? { status: "ready", site: ready } : { status: "loading" }));
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    loadHarbor().then(
      (site) => { if (live) setState({ status: "ready", site }); },
      (e: unknown) => { if (live) setState({ status: "error", message: e instanceof SiteLoadError ? e.message : "港のデータを読み込めませんでした。もう一度読み込んでください。" }); },
    );
    return () => { live = false; };
  }, [attempt]);
  const retry = useCallback(() => { setState({ status: "loading" }); setAttempt((n) => n + 1); }, []);
  return [state, retry];
}
