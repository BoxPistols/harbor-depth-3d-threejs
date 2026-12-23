// 区画ごとの必要水深。初めは仮の値で、利用者が書き換えた分だけをこのブラウザに覚える
import { useCallback, useMemo, useState } from "react";
import { ZONES, type Zone } from "../site/zones";

const KEY = "harbor-needs-v1";
/** 受け付ける範囲（m） */
export const NEED_RANGE = { min: 0.5, max: 12, step: 0.5 };

function read(): Record<string, number> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    if (!saved || typeof saved !== "object") return {};
    // 古い区画や壊れた値が残っていても、使えるものだけを取り出す
    return Object.fromEntries(Object.entries(saved).filter(([id, v]) =>
      ZONES.some((z) => z.id === id && z.need !== null) && typeof v === "number" && v >= NEED_RANGE.min && v <= NEED_RANGE.max));
  } catch { return {}; }
}

/** 必要水深を当てた区画の一覧と、変える関数（null で仮の値に戻す） */
export function useNeeds(): [zones: Zone[], setNeed: (id: string, need: number | null) => void] {
  const [own, setOwn] = useState(read);
  // 書き換えていない区画は元の物をそのまま返す。集計の覚え書き（zoneStats）が、区画の物ごとに付いているため
  const zones = useMemo(() => ZONES.map((z) => (own[z.id] !== undefined && own[z.id] !== z.need ? { ...z, need: own[z.id] } : z)), [own]);
  const setNeed = useCallback((id: string, need: number | null) => setOwn((cur) => {
    const next = { ...cur };
    if (need === null) delete next[id]; else next[id] = need;
    try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* 保存できない環境では、この画面の間だけ持つ */ }
    return next;
  }), []);
  return [zones, setNeed];
}
