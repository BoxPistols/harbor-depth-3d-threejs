// 「広く見る」：見出し・板・操作を隠して、3Dだけを画面いっぱいに見せる。
// 入る・戻るは ⌘／Ctrl＋\（Figmaと同じ）、戻るだけなら Esc でもできる
import { useEffect, useState } from "react";

/** JIS配列のMacでは、同じ役のキーが「¥」として届く */
const isToggle = (e: KeyboardEvent) => (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && (e.key === "\\" || e.key === "¥");
/** 窓やツアーが開いている間。Esc はそちらを閉じるのに使い、隠すこともしない */
const covered = () => !!document.querySelector("dialog[open], .tour");

/**
 * @param off 3Dを出せないときと、展示会モードの間。広く見る状態にしない
 * @param busy Esc を別の用事（断面を引くのをやめる）に使っている間
 */
export function useWide(off: boolean, busy = false): [wide: boolean, setWide: (on: boolean) => void] {
  const [on, setOn] = useState(false), wide = on && !off;
  // 3Dを出せなくなったら忘れる。直ったときに、いきなり操作が隠れないようにする
  useEffect(() => { if (off) setOn(false); }, [off]);
  useEffect(() => {
    if (off) return;
    const key = (e: KeyboardEvent) => {
      if (e.repeat || covered()) return;
      if (isToggle(e)) { e.preventDefault(); setOn(!wide); }
      else if (e.key === "Escape" && wide && !busy) setOn(false);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [off, busy, wide]);
  return [wide, setOn];
}
