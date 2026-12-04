// 2D の基本部品：ボタン・切り替え（seg）・チェック（toggle）・入力欄・状態の札。
// 今は CSS のクラスとして使っている。React 部品に切り出すときの見本と確認の場所
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { Icon } from "../ui/Icon";

const meta: Meta = { title: "Components/基本部品", parameters: { layout: "padded" } };
export default meta;

export const ボタン: StoryObj = {
  render: () => (
    <div className="row" style={{ gap: 10 }}>
      <button type="button" className="btn primary"><Icon name="save" />保存<kbd>⌘ Enter</kbd></button>
      <button type="button" className="btn"><Icon name="target" />区画を見る</button>
      <button type="button" className="btn danger"><Icon name="trash" />もう一度押すと削除</button>
      <button type="button" className="btn" disabled><Icon name="copy" />使えない</button>
      <button type="button" className="icon-btn" aria-label="全体に戻す"><Icon name="home" /></button>
    </div>
  ),
};

export const 切り替え: StoryObj = {
  render: () => {
    const [v, setV] = useState(0);
    const [on, setOn] = useState(true);
    return (
      <div style={{ display: "grid", gap: 16, justifyItems: "start" }}>
        <div className="seg" role="group" aria-label="いつの見込みか">
          {[0, 1, 3].map((y) => <button key={y} type="button" aria-pressed={v === y} onClick={() => setV(y)}><Icon name="calendar" />{y === 0 ? "現在" : `${y}年後`}</button>)}
        </div>
        <button type="button" className="toggle" aria-pressed={on} onClick={() => setOn(!on)}>
          <span className="box" aria-hidden="true">{on && <svg viewBox="0 0 16 16" width="12" height="12"><path d="M3 8.5l3 3 7-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>}</span>
          区画と航跡
        </button>
      </div>
    );
  },
};

export const 入力欄: StoryObj = {
  render: () => (
    <div className="dcard" style={{ maxWidth: 380, padding: 0 }}>
      <label className="fld">件名<input defaultValue="東側の通り道の掘り下げ" /></label>
      <label className="fld">件名（エラー）<input defaultValue="" aria-invalid /><small className="err">件名を入れてください</small></label>
      <label className="fld">状態<select defaultValue="draft"><option value="draft">下書き</option><option value="submitted">提出済み</option></select></label>
    </div>
  ),
};

export const 状態の札: StoryObj = {
  render: () => (
    <div style={{ display: "grid", gap: 12 }}>
      <div className="row" style={{ gap: 8 }}>
        {(["danger", "caution", "ok", "fishing"] as const).map((s) => <span key={s} className={`badge s-${s}`}>{{ danger: "必要水深を下回る", caution: "1年以内に下回る見込み", ok: "問題なし", fishing: "漁場" }[s]}</span>)}
      </div>
      <div className="row" style={{ gap: 8 }}>
        {(["draft", "submitted", "in_progress", "done"] as const).map((s) => <small key={s} className={`chip r-${s}`}>{{ draft: "下書き", submitted: "提出済み", in_progress: "対応中", done: "完了" }[s]}</small>)}
      </div>
    </div>
  ),
};
