// 「広く見る」に入るボタンと、広く見ている間に1つだけ残す「表示を戻す」ボタン
import { useEffect, useRef } from "react";
import { Icon } from "../Icon";
import { useCoarse } from "../useCompact";

export function WideButton({ onClick, className = "btn" }: { onClick: () => void; className?: string }) {
  return (
    <button type="button" className={`${className} wide-btn`} onClick={onClick} aria-label="広く見る" title="広く見る（⌘／Ctrl＋\）。板と操作を隠して、3Dだけにします">
      <Icon name="wide" /><span className="lbl">広く見る</span>
    </button>
  );
}

export function WideExit({ onClick }: { onClick: () => void }) {
  const coarse = useCoarse(), ref = useRef<HTMLButtonElement>(null);
  // 押したボタンが隠れるので、キーの行き先を3Dに移す（矢印キーでそのまま動かせる）。戻ったときは、入るボタンに返す
  useEffect(() => {
    const page = ref.current?.closest(".app, .dive");
    page?.querySelector<HTMLElement>("canvas[tabindex]")?.focus({ preventScroll: true });
    return () => {
      requestAnimationFrame(() => { if (document.activeElement === document.body) page?.querySelector<HTMLElement>(".wide-btn")?.focus({ preventScroll: true }); });
    };
  }, []);
  return (
    <button type="button" className="float wide-exit" ref={ref} onClick={onClick} aria-label="表示を戻す" title="表示を戻す（Esc）">
      <Icon name="narrow" />表示を戻す{!coarse && <kbd>Esc</kbd>}
    </button>
  );
}
