// いつでも開ける使い方。画面の見かた・色の意味・操作・用語・この試作について
import type { Page } from "../AppHeader";
import { useEffect, useRef } from "react";
import { Icon, type IconName } from "../Icon";
import { TERMS } from "./glossary";
import type { RoleId } from "./Welcome";

const COLORS: { cls: string; icon: IconName; label: string; text: string }[] = [
  { cls: "danger", icon: "alert", label: "下回る", text: "必要水深より浅い所がある。対応が要る" },
  { cls: "caution", icon: "clock", label: "注意", text: "1年以内に下回る見込み" },
  { cls: "ok", icon: "check", label: "問題なし", text: "必要水深に余裕がある" },
  { cls: "boat", icon: "ship", label: "漁船の航跡", text: "協力漁船が通った道筋（緑の線）" },
  { cls: "sel", icon: "target", label: "選んでいるもの", text: "水色の枠と名札" },
];

const OPS: [string, string][] = [
  ["ドラッグ", "地図を回す"],
  ["ホイール・2本指", "拡大・縮小"],
  ["区画をクリック", "その区画を選ぶ（名札を押しても同じ）"],
  ["地形に重ねる", "左下にその地点の水深"],
  ["家のボタン", "全体の見え方に戻す"],
  ["⌘／Ctrl＋Enter", "記録を保存（Enterは日本語の変換の確定に使うため）"],
];

export function HelpDrawer({ onClose, onTour, page }: { onClose: () => void; onTour?: (r: RoleId) => void; page: Page }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);

  return (
    <dialog ref={ref} className="drawer" aria-labelledby="help-title" onCancel={(e) => { e.preventDefault(); onClose(); }} onClick={(e) => { if (e.target === ref.current) onClose(); }}>
      <div className="drawer-in">
        <div className="drawer-head">
          <h2 id="help-title"><Icon name="info" />使い方</h2>
          <button type="button" className="icon-btn plain" onClick={onClose} aria-label="閉じる"><Icon name="x" /></button>
        </div>

        <section>
          <h3>この画面は</h3>
          <p>架空の漁港の海底を3Dで見ながら、浅くなった場所への対応（判定→見積もり→要望・依頼）を進める業務画面の試作です。
            {page === "guide" ? "いま開いている「技術ガイド」は、その描画の仕組みを章ごとに説明するページです。" : "描画の仕組みは、上の「技術ガイド」で章ごとに説明しています。"}</p>
        </section>

        {onTour && (
          <section>
            <h3>ツアーで見る</h3>
            <div className="h-tours">
              <button type="button" className="link" onClick={() => onTour("admin")}><Icon name="anchor" />漁港の管理者<small>要望を出すまで</small></button>
              <button type="button" className="link" onClick={() => onTour("collect")}><Icon name="ship" />データ収集<small>再測深を頼むまで</small></button>
              <button type="button" className="link" onClick={() => onTour("fisher")}><Icon name="fish" />漁業者<small>メモを残すまで</small></button>
            </div>
          </section>
        )}

        <section>
          <h3>画面の見かた</h3>
          <div className="h-map" aria-hidden="true">
            <div className="h-top">立場の切り替え・業務の流れ（今どの段階か）</div>
            <div className="h-row"><div>一覧<small>区画・漁船・記録</small></div><div className="main">3Dの地図<small>色・名札・航跡</small></div><div>詳細と操作<small>数値・断面・次の操作</small></div></div>
          </div>
          <p className="muted">まず左の一覧で区画を選ぶと、3Dがその区画に寄り、右に数値と「次にできること」が出ます。一覧は対応を急ぐ順です。</p>
        </section>

        <section>
          <h3>色と印の意味</h3>
          <ul className="h-colors">
            {COLORS.map((c) => <li key={c.label}><span className={`sicon s-${c.cls}`}><Icon name={c.icon} size={14} /></span><b>{c.label}</b><span>{c.text}</span></li>)}
          </ul>
          <p className="muted">3Dの「必要水深との差」は、赤＝浅い、橙＝余裕1m未満、青＝余裕あり。「水深」に切り替えると、浅い（黄）〜深い（紺）の色になります。</p>
        </section>

        <section>
          <h3>操作</h3>
          <dl className="h-ops">{OPS.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        </section>

        <section>
          <h3>用語</h3>
          <dl className="h-terms">{TERMS.map((t) => <div key={t.id}><dt>{t.word}</dt><dd>{t.text}</dd></div>)}</dl>
        </section>

        <section>
          <h3>この試作について</h3>
          <p className="muted">港・区画・必要水深・堆積の速さ・単価・漁船はすべて架空のモックデータです。記録はこのブラウザの中だけに保存されます。業務時間外に個人で一から作成したもので、実在の組織・業務・データとは関係ありません。</p>
        </section>
      </div>
    </dialog>
  );
}
