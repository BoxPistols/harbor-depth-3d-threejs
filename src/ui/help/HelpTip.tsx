// 数値や見出しの横に置く「？」。押すと用語の説明を出す（マウスを重ねるだけでは出さない。タッチとキーボードでも同じに使える）
import { useEffect, useId, useRef, useState } from "react";
import { term } from "./glossary";

export function HelpTip({ id }: { id: string }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top?: number; bottom?: number; left: number }>({ top: 0, left: 0 });
  const ref = useRef<HTMLSpanElement>(null);
  const tipId = useId();
  const t = term(id);

  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", close); document.removeEventListener("keydown", esc); };
  }, [open]);

  return (
    <span className="helptip" ref={ref}>
      <button type="button" aria-label={`${t.word}とは`} aria-expanded={open} aria-controls={tipId} onClick={(e) => {
        e.stopPropagation();
        // パネルの端で切れないよう、画面の座標で置く
        const r = e.currentTarget.getBoundingClientRect();
        // 画面の下の方では、上に出す
        setPos({ ...(r.bottom > window.innerHeight - 160 ? { bottom: window.innerHeight - r.top + 6 } : { top: r.bottom + 6 }), left: Math.min(Math.max(8, r.left - 120), window.innerWidth - 268) });
        setOpen(!open);
      }}>?</button>
      {/* 前面の層に出す。ぼかした板の中に置くと、板の端で切れ、位置も板からの距離になる */}
      {open && <span id={tipId} role="note" className="tipcard" style={pos} popover="manual" ref={(el) => { el?.showPopover?.(); }}><b>{t.word}</b>{t.text}</span>}
    </span>
  );
}
