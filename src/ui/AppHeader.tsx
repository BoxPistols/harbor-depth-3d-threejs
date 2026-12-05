// 全ページ共通の見出し：画面の切り替え（業務の画面／技術ガイド）と表示テーマ
import type { ReactNode } from "react";
import { Icon, type IconName } from "./Icon";
import type { ThemeChoice } from "./useTheme";

export type Page = "ops" | "guide" | "noto";

export function AppHeader({ page, choice, setChoice, onHelp, children }: {
  page: Page;
  choice: ThemeChoice;
  setChoice: (c: ThemeChoice) => void;
  onHelp: () => void;
  children?: ReactNode;
}) {
  return (
    <header className="bar">
      <h1><Icon name="anchor" size={18} />港の水深管理</h1>
      <nav className="tabs" aria-label="画面">
        <a href="#/" aria-current={page === "ops" ? "page" : undefined}><Icon name="zone" />業務の画面</a>
        <a href="#/guide" aria-current={page === "guide" ? "page" : undefined}><Icon name="book" />技術ガイド</a>
        <a href="#/noto" aria-current={page === "noto" ? "page" : undefined}><Icon name="quake" />地震の隆起</a>
      </nav>
      <div className="grow">{children}</div>
      <button type="button" className="btn help-btn" onClick={onHelp} data-tour="help"><Icon name="info" />使い方</button>
      <div className="seg" role="group" aria-label="表示テーマ">
        {([["auto", "monitor", "自動"], ["light", "sun", "ライト"], ["dark", "moon", "ダーク"]] as [ThemeChoice, IconName, string][]).map(([v, icon, label]) => (
          <button key={v} type="button" aria-pressed={choice === v} onClick={() => setChoice(v)} title={label}>
            <Icon name={icon} /><span>{label}</span>
          </button>
        ))}
      </div>
    </header>
  );
}
