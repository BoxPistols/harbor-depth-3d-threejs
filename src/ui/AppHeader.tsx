// 全ページ共通の見出し：画面の切り替え（業務の画面／技術ガイド）と表示テーマ
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Icon, type IconName } from "./Icon";
import type { ThemeChoice } from "./useTheme";
import { DivePreview } from "./DivePreview";
import { NewsDrawer } from "./news/NewsDrawer";
import { UpdateNotice } from "./news/UpdateNotice";
import { useNewVersion } from "./news/newVersion";
import { useNews } from "./news/useNews";

export type Page = "ops" | "guide" | "noto";

export function AppHeader({ page, choice, setChoice, onHelp, children }: {
  page: Page;
  choice: ThemeChoice;
  setChoice: (c: ThemeChoice) => void;
  onHelp: () => void;
  children?: ReactNode;
}) {
  const news = useNews();
  // 開いた時点の未読の数。開くとすぐ既読にするので、一覧の「新着」はこの数で決める
  const [newsOpenUnread, setNewsOpenUnread] = useState<number | null>(null);
  const openNews = () => { setNewsOpenUnread(news.unread); news.markRead(); };
  const newer = useNewVersion(), [later, setLater] = useState(false);
  return (
    <header className="bar">
      <div className="bar-group">
        <h1><Icon name="anchor" size={18} />港の水深管理</h1>
        <nav className="tabs" aria-label="画面">
          <a href="#/" aria-current={page === "ops" ? "page" : undefined}><Icon name="zone" />業務の画面</a>
          <a href="#/guide" aria-current={page === "guide" ? "page" : undefined}><Icon name="book" />技術ガイド</a>
          <a href="#/noto" aria-current={page === "noto" ? "page" : undefined}><Icon name="quake" />地震の隆起</a>
          {/* 潜る画面はこの見出しを出さず、3Dを全面に出す。戻るときは、画面の左上の「戻る」を使う */}
          <DiveTab />
        </nav>
      </div>
      <div className="bar-group">
        {children}
        <button type="button" className="btn news-btn" onClick={openNews} aria-label={news.unread ? `お知らせ（新しい更新${news.unread}件）` : "お知らせ"} title="お知らせ">
          <Icon name="bell" /><span className="lbl">お知らせ</span>
          {news.unread > 0 && <span className="news-count" aria-hidden="true">{news.unread}</span>}
        </button>
        <button type="button" className="btn help-btn" onClick={onHelp} data-tour="help" aria-label="使い方" title="使い方"><Icon name="info" /><span className="lbl">使い方</span></button>
        <div className="seg themes" role="group" aria-label="表示テーマ">
          {([["auto", "monitor", "自動"], ["light", "sun", "ライト"], ["dark", "moon", "ダーク"]] as [ThemeChoice, IconName, string][]).map(([v, icon, label]) => (
            <button key={v} type="button" aria-pressed={choice === v} onClick={() => setChoice(v)} title={label}>
              <Icon name={icon} /><span>{label}</span>
            </button>
          ))}
        </div>
      </div>
      <UpdateNotice
        update={news.unread ? news.updates[0] : null} newer={newer && !later}
        onOpen={openNews} onClose={() => { if (newer && !later) setLater(true); else news.markRead(); }}
      />
      {newsOpenUnread !== null && <NewsDrawer updates={news.updates} unread={newsOpenUnread} onClose={() => setNewsOpenUnread(null)} />}
    </header>
  );
}

/** 小窓を出すまでの待ち（ミリ秒）。マウスが通り過ぎただけでは3Dを作らない */
const PREVIEW_DELAY_MS = 300;

/**
 * 見出しの「潜る」。初めての人にも気づけるよう、色を分け、マウスを乗せるかキーボードで選ぶと小窓で中を見せる。
 * 指で操作する端末にはホバーが無いので、業務の画面の3Dの上と区画の詳細にも入口を置いている
 */
function DiveTab() {
  const [open, setOpen] = useState(false);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const show = () => { window.clearTimeout(timer.current); timer.current = window.setTimeout(() => setOpen(true), PREVIEW_DELAY_MS); };
  const hide = () => { window.clearTimeout(timer.current); setOpen(false); };
  return (
    <span className="dive-tab-wrap" onPointerEnter={(e) => { if (e.pointerType === "mouse") show(); }} onPointerLeave={hide}>
      <a href="#/dive" className="dive-tab" data-tour="dive-tab" aria-describedby={open ? "dive-preview" : undefined}
        onFocus={(e) => { if (e.currentTarget.matches(":focus-visible")) show(); }} onBlur={hide}
        onKeyDown={(e) => { if (e.key === "Escape") hide(); }}>
        <Icon name="dive" />潜る
      </a>
      {open && <DivePreview id="dive-preview" />}
    </span>
  );
}
