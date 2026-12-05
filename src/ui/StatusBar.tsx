// 画面の下の状態バー。表示しているデータの範囲・細かさ・新しさを、計器の表示のように並べる。
// データの出どころの断り（架空・暫定など）は、各画面でここの右端の1か所にまとめる
import { Icon } from "./Icon";

export interface StatusItem {
  k: string;
  v: string;
}

export function StatusBar({ items, note }: { items: StatusItem[]; note: string }) {
  return (
    <footer className="statusbar" aria-label="データの状態">
      <dl>
        {items.map((it) => (
          <div key={it.k}><dt>{it.k}</dt><dd>{it.v}</dd></div>
        ))}
      </dl>
      <p className="statusnote"><Icon name="info" size={13} />{note}</p>
    </footer>
  );
}

/** 何日前かを、今日から数えた日付（YYYY-MM-DD）にする */
export function daysAgoDate(days: number, now = new Date()) {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - days);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
