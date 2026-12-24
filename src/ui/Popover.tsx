// 押すと下に開く小さな板。外を押すか Esc で閉じる
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Icon, type IconName } from "./Icon";

export function Popover({ icon, label, button = "float ctl", panel = "", tour, children }: {
  icon: IconName; label: string;
  /** ボタンと、開く板のクラス */
  button?: string; panel?: string;
  tour?: string;
  children: ReactNode | ((close: () => void) => ReactNode);
}) {
  const [open, setOpen] = useState(false), ref = useRef<HTMLDivElement>(null), id = useId();
  useEffect(() => {
    if (!open) return;
    const out = (e: Event) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); ref.current?.querySelector("button")?.focus(); } };
    document.addEventListener("pointerdown", out);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", out); document.removeEventListener("keydown", esc); };
  }, [open]);
  return (
    <div className="popover" ref={ref}>
      <button type="button" className={button} aria-expanded={open} aria-controls={id} aria-label={label} title={label} data-tour={tour} onClick={() => setOpen(!open)}><Icon name={icon} /><span className="lbl">{label}</span></button>
      {open && <div id={id} className={`float sheet ${panel}`} role="group" aria-label={label}>{typeof children === "function" ? children(() => setOpen(false)) : children}</div>}
    </div>
  );
}
