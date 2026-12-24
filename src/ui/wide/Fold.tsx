// 板の縁に付ける、たたむ・開くのつまみ。たたむと、板の代わりに名前を縦に書いた細い見出しだけを残し、3Dを広げる。
// 広い画面だけで使う。携帯の画面では、板の高さを変える（Board）
import { Icon } from "../Icon";

export function Fold({ side, name, folded, onFold, note }: {
  side: "left" | "right";
  /** 板の名前 */
  name: string;
  folded: boolean; onFold: (folded: boolean) => void;
  /** たたんでいる間に、名前に添えて見せる中身（選んでいる区画の名前など）。status は、区画の判定の印 */
  note?: { text: string; status?: string; statusText?: string };
}) {
  const label = folded ? `${name}を開く${note ? `（${note.text}${note.statusText ? `・${note.statusText}` : ""}）` : ""}` : `${name}をたたむ`;
  return (
    <button type="button" className={`float fold is-${side}${folded ? " is-folded" : ""}`} aria-expanded={!folded} aria-label={label} title={label} onClick={() => onFold(!folded)}>
      <Icon name={(side === "left") === folded ? "next" : "prev"} size={14} />
      {folded && <span className="fold-text">{name}{note && <b className={note.status && `s-${note.status}`}>{note.text}</b>}</span>}
    </button>
  );
}
