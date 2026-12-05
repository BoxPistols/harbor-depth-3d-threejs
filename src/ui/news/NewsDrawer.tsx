// 「お知らせ」の一覧。使い方と同じく、右から開く引き出しに出す
import { useEffect, useRef } from "react";
import { Icon } from "../Icon";
import type { Update } from "./updates";

export function NewsDrawer({ updates, unread, onClose }: { updates: Update[]; unread: number; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);

  return (
    <dialog ref={ref} className="drawer" aria-labelledby="news-title" onCancel={(e) => { e.preventDefault(); onClose(); }} onClick={(e) => { if (e.target === ref.current) onClose(); }}>
      <div className="drawer-in">
        <div className="drawer-head">
          <h2 id="news-title"><Icon name="bell" />お知らせ</h2>
          <button type="button" className="icon-btn plain" onClick={onClose} aria-label="閉じる"><Icon name="x" /></button>
        </div>
        {updates.map((u, i) => (
          <section key={u.id} className="news-item" aria-labelledby={`news-${u.id}`}>
            <p className="news-meta">
              <time dateTime={u.date}>{u.date.replaceAll("-", ".")}</time>
              {/* 開いた時点で未読だったもの。開くと既読になるので、この一覧の中でだけ示す */}
              {i < unread && <span className="badge news-new">新着</span>}
            </p>
            <h3 id={`news-${u.id}`}>{u.title}</h3>
            <ul>{u.items.map((t) => <li key={t}>{t}</li>)}</ul>
          </section>
        ))}
      </div>
    </dialog>
  );
}
