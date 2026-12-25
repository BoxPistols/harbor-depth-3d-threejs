// 更新の知らせ。まだ見ていない更新があるときと、開いている間に新しい版が公開されたときに、画面の下へ出す。
// 見る・閉じるを選ぶまで残し、選んだあとは右上の「お知らせ」からいつでも読み返せる
import { Icon } from "../Icon";
import type { Update } from "./updates";

export function UpdateNotice({ update, newer, onOpen, onClose }: { update: Update | null; newer: boolean; onOpen: () => void; onClose: () => void }) {
  if (!newer && !update) return null;
  return (
    <section className={`update-notice${newer ? " is-newer" : ""}`} aria-label="更新の知らせ">
      <div role="status">
        <p className="update-kind"><Icon name={newer ? "refresh" : "bell"} size={14} />{newer ? "新しい版が公開されました" : "更新しました"}</p>
        <p className="update-title">{newer ? "読み込み直すと、新しい画面になります" : update!.title}</p>
        <p className="update-text">{newer ? "入力の途中なら、保存してから読み込み直してください。" : update!.items[0]}</p>
      </div>
      <div className="update-actions">
        {newer
          ? <button type="button" className="btn primary" onClick={() => location.reload()}>読み込み直す</button>
          : <button type="button" className="btn" onClick={onOpen}>更新の内容を見る</button>}
        <button type="button" className="btn" onClick={onClose}>{newer ? "あとで" : "閉じる"}</button>
      </div>
    </section>
  );
}
