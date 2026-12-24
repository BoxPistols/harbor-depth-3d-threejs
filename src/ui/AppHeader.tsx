// 全ページ共通の見出し：画面の切り替え（業務の画面／技術ガイド）と表示テーマ
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Icon, type IconName } from "./Icon";
import type { ThemeChoice } from "./useTheme";
import { useCompact } from "./useCompact";
import { DivePreview } from "./DivePreview";
import { Popover } from "./Popover";
import { NewsDrawer } from "./news/NewsDrawer";
import { UpdateNotice } from "./news/UpdateNotice";
import { useNewVersion } from "./news/newVersion";
import { FIRST_VISIT } from "./intro";
import { useNews } from "./news/useNews";
import { WideButton } from "./wide/WideButton";

export type Page = "ops" | "guide" | "noto";
const PAGE_NAME: Record<Page, string> = { ops: "業務の画面", guide: "技術ガイド", noto: "地震の隆起" };

export function AppHeader({ page, choice, setChoice, onHelp, onWide, quiet, children }: {
  page: Page;
  choice: ThemeChoice;
  setChoice: (c: ThemeChoice) => void;
  onHelp: () => void;
  /** 広く見る。3Dを出せないときは渡さない */
  onWide?: () => void;
  /** 展示会モードの大きい入口が済むまで、更新の知らせを控える */
  quiet?: boolean;
  children?: ReactNode;
}) {
  const news = useNews();
  // 開いた時点の未読の数。開くとすぐ既読にするので、一覧の「新着」はこの数で決める
  const [newsOpenUnread, setNewsOpenUnread] = useState<number | null>(null);
  const openNews = () => { setNewsOpenUnread(news.unread); news.markRead(); };
  const newer = useNewVersion(), [later, setLater] = useState(false);
  const compact = useCompact();
  const nav = (
    <nav className="tabs" aria-label="画面">
      <a href="#/" aria-current={page === "ops" ? "page" : undefined}><Icon name="zone" />{PAGE_NAME.ops}</a>
      <a href="#/guide" aria-current={page === "guide" ? "page" : undefined}><Icon name="book" />{PAGE_NAME.guide}</a>
      <a href="#/noto" aria-current={page === "noto" ? "page" : undefined}><Icon name="quake" />{PAGE_NAME.noto}</a>
      {/* 潜る画面はこの見出しを出さず、3Dを全面に出す。戻るときは、画面の左上の「戻る」を使う */}
      {compact ? <a href="#/dive" className="dive-tab"><Icon name="dive" />潜る</a> : <DiveTab />}
    </nav>
  );
  const themes = (
    <div className="seg themes" role="group" aria-label="表示テーマ">
      {([["auto", "monitor", "自動"], ["light", "sun", "ライト"], ["dark", "moon", "ダーク"]] as [ThemeChoice, IconName, string][]).map(([v, icon, label]) => (
        <button key={v} type="button" aria-pressed={choice === v} onClick={() => setChoice(v)} title={label}>
          <Icon name={icon} /><span>{label}</span>
        </button>
      ))}
    </div>
  );
  const bell = (
    <button type="button" className="btn news-btn" onClick={openNews} aria-label={news.unread ? `お知らせ（新しい更新${news.unread}件）` : "お知らせ"} title="お知らせ">
      <Icon name="bell" /><span className="lbl">お知らせ</span>
      {news.unread > 0 && <span className="news-count" aria-hidden="true">{news.unread}</span>}
    </button>
  );
  return (
    <header className="bar">
      <div className="bar-group">
        <h1><Icon name="anchor" size={18} />港の水深管理{compact && <small>{PAGE_NAME[page]}</small>}</h1>
        {!compact && nav}
      </div>
      <div className="bar-group">
        {compact ? <>
          {onWide && <WideButton onClick={onWide} />}
          {bell}
          {/* 携帯の画面では、3Dを広く見せるため、画面の切り替え・立場・使い方・テーマを1つにまとめる */}
          <Popover icon="menu" label="メニュー" button="btn menu-btn" panel="bar-menu" tour="menu">
            {(close) => <>
              {nav}
              {children}
              <button type="button" className="btn help-btn" onClick={() => { close(); onHelp(); }}><Icon name="info" />使い方</button>
              {themes}
            </>}
          </Popover>
        </> : <>
          {children}
          {onWide && <WideButton onClick={onWide} />}
          {bell}
          <button type="button" className="btn help-btn" onClick={onHelp} data-tour="help" aria-label="使い方" title="使い方"><Icon name="info" /><span className="lbl">使い方</span></button>
          {themes}
        </>}
      </div>
      {/* はじめて開いた人には、比べる前の版が無いので「更新しました」とは出さない。右上の件数だけにする */}
      <UpdateNotice
        update={news.unread && !quiet && !FIRST_VISIT ? news.updates[0] : null} newer={newer && !later}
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
