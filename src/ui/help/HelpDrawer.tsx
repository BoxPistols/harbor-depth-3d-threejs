// いつでも開ける使い方。画面の見かた・色の意味・操作・用語・この試作について
import type { Page } from "../AppHeader";
import { useEffect, useRef } from "react";
import { Icon, type IconName } from "../Icon";
import { useCoarse, useCompact } from "../useCompact";
import { TERMS } from "./glossary";
import type { RoleId } from "./Welcome";

/** icon の無いものは、一覧の見出しと3Dの名札に付く印（三角・ひし形・丸・四角）で示す */
const COLORS: { cls: string; icon?: IconName; label: string; text: string }[] = [
  { cls: "danger", label: "下回る", text: "必要水深より浅い所がある。対応が要る" },
  { cls: "caution", label: "注意", text: "1年以内に下回る見込み" },
  { cls: "ok", label: "問題なし", text: "必要水深に余裕がある" },
  { cls: "fishing", label: "漁場", text: "必要水深の判定をしない区画" },
  { cls: "boat", icon: "ship", label: "漁船の航跡", text: "協力漁船が通った道筋（緑の線）" },
  { cls: "sel", icon: "target", label: "選んでいるもの", text: "青い枠と名札" },
];

const OPS: [string, string][] = [
  ["ドラッグ", "回す（右ボタンのドラッグか矢印キーで移動）"],
  ["ホイール・2本指", "拡大・縮小"],
  ["区画をクリック", "その区画を選ぶ（名札を押しても同じ）"],
  ["海の上を指す", "左下に、その地点の水深と緯度・経度"],
  ["はさみのボタン", "海の上の2か所を選び、その間の断面を出す"],
  ["方位のボタン", "北を上にする"],
  ["地図のボタン", "真上から見る"],
  ["「展示会モード」のボタン", "7つの場面を順に見る。3Dに触れるか「終わる」で戻る"],
  ["「広く見る」のボタン", "外向きの矢印。板と操作を隠して、3Dだけにする。「表示を戻す」で元に戻る"],
  ["⌘／Ctrl＋\\", "広く見る・戻る（戻るのはEscでも）"],
  ["板の縁のつまみ", "左右の板を1枚ずつたたむ・開く"],
  ["⌘／Ctrl＋Enter", "記録を保存（Enterは日本語の変換の確定に使うため）"],
];
/** 指での操作 */
const TOUCH_OPS: [string, string][] = [
  ["1本指でなぞる", "回す（真上から見ているときは、動かす）"],
  ["2本指", "拡大・縮小と、見る所の移動"],
  ["区画を押す", "その区画を選ぶ（名札を押しても同じ）"],
  ["海の上を押す", "左下に、その地点の水深と緯度・経度"],
  ...OPS.filter(([k]) => k.endsWith("のボタン")),
];
const WIDE_OP = OPS.find(([k]) => k.startsWith("「広く見る」"))!;
/** 技術ガイドでの操作 */
const guideOps = (touch: boolean, compact: boolean): [string, string][] => [
  ["上の番号", "章を選ぶ。説明の下の「前へ」「次へ」でも移れる"],
  ["「見比べる」", "その章で足した描き方の、あるときとないときを切り替える"],
  [`${compact ? "「メニュー」の" : "上の"}「自由に触る」`, "章を離れて、海の見え方・高さの強調・影などを自分で選ぶ"],
  [touch ? "海の上を2か所押す" : "海の上を2か所クリック", "その間の断面を出す"],
  touch ? ["1本指・2本指", "1本指で回し、2本指で拡大・縮小"] : ["ドラッグ・ホイール", "回す・拡大と縮小"],
  WIDE_OP,
];
/** 地震の隆起での操作 */
const notoOps = (touch: boolean): [string, string][] => [
  ["「再生」", "地震前から地震後へ、陸と海底が持ち上がる動きを見る。つまみで途中の姿にもできる"],
  ["「色」", "空中写真と、隆起の量の色分けを切り替える"],
  [touch ? "地形を押す" : "地形をクリック", "その地点の、地震前と後の高さを出す。2か所選ぶと、その間の断面が出る"],
  ["「すべり量の倍率」", "断層がずれた量を変えて、隆起を計算し直す"],
  ["「CSVを読み込む」", "地震後に測った水深で、推定の海底を置き換える"],
  touch ? ["1本指・2本指", "1本指で回し、2本指で拡大・縮小"] : ["ドラッグ・ホイール", "回す・拡大と縮小"],
  WIDE_OP,
];
/** 一覧と詳細が1枚の板になる、狭い画面での操作 */
const BOARD_OP: [string, string] = ["板の上の端", "引くか押すと、板の高さが変わる"];

export function HelpDrawer({ onClose, onTour, page }: { onClose: () => void; onTour?: (r: RoleId) => void; page: Page }) {
  const ref = useRef<HTMLDialogElement>(null), compact = useCompact(), coarse = useCoarse();
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);
  const ops = page === "guide" ? guideOps(coarse, compact) : page === "noto" ? notoOps(coarse) : coarse ? TOUCH_OPS : OPS;

  return (
    <dialog ref={ref} className="drawer" aria-labelledby="help-title" onCancel={(e) => { e.preventDefault(); onClose(); }} onClick={(e) => { if (e.target === ref.current) onClose(); }}>
      <div className="drawer-in">
        <div className="drawer-head">
          <h2 id="help-title"><Icon name="info" />使い方</h2>
          <button type="button" className="icon-btn plain" onClick={onClose} aria-label="閉じる"><Icon name="x" /></button>
        </div>

        <section>
          <h3>この画面は</h3>
          {page === "noto" ? <p>2024年能登半島地震で陸と海底が持ち上がった様子を、石川県輪島市の鹿磯（かいそ）漁港の周りの地形と空中写真で再現したページです。地震前と地震後のあいだの姿は、計算でつないでいます。</p> : <p>静岡県磐田市の福田（ふくで）漁港の海底を3Dで見ながら、浅くなった場所への対応（判定→見積もり→要望・依頼）を進める業務画面の試作です。
            {page === "guide" ? "いま開いている「技術ガイド」は、この港の3Dをどう描いているかを、測った格子だけの状態から1つずつ足しながら説明するページです。" : `3Dの描き方は、${compact ? "「メニュー」の" : "上の"}「技術ガイド」で章ごとに説明しています。`}</p>}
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

        {page === "ops" && <section>
          <h3>画面の見かた</h3>
          <div className={`h-map${compact ? " is-stacked" : ""}`} aria-hidden="true">
            <div className="h-top">{compact ? "お知らせ・メニュー（画面の切り替え・立場・使い方）" : "画面の切り替え・立場・お知らせ・使い方"}</div>
            {compact ? <><div>実際の港の3D<small>見え方・重ねる情報・時期</small></div><div>一覧と詳細の板<small>選ぶ・数値を確かめる・次の操作</small></div></> : <><div>一覧<small>区画・漁船・記録</small></div><div>実際の港の3D<small>見え方・重ねる情報・時期</small></div><div>詳細と操作<small>数値・断面・次の操作</small></div></>}
          </div>
          <p className="muted">まず{compact ? "板の" : "左の"}一覧で区画を選ぶと、3Dがその区画に寄り、{compact ? "板が数値と「次にできること」に変わります" : "右に数値と「次にできること」が出ます"}。一覧は、急ぐ判定の組から順に並びます。</p>
        </section>}

        {page !== "noto" && <section>
          <h3>色と印の意味</h3>
          <ul className="h-colors">
            {COLORS.map((c) => <li key={c.label}><span className={`sicon s-${c.cls}`}>{c.icon ? <Icon name={c.icon} size={14} /> : <i className={`mk s-${c.cls}`} />}</span><b>{c.label}</b><span>{c.text}</span></li>)}
          </ul>
          <p className="muted">3Dは「実際の見た目」が基本です。「水深」にすると水が透けて、浅い（黄）〜深い（紺）の色になります。「必要水深との差」は、赤＝足りない（濃いほど不足が大きい）、橙＝1年以内に足りなくなる、青＝1年後も足りるです。</p>
        </section>}

        <section>
          <h3>操作</h3>
          <dl className="h-ops">{[...ops, ...(compact ? [BOARD_OP] : [])].map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        </section>

        {page !== "noto" && <section>
          <h3>用語</h3>
          <dl className="h-terms">{TERMS.map((t) => <div key={t.id}><dt>{t.word}</dt><dd>{t.text}</dd></div>)}</dl>
        </section>}

        <section>
          <h3>この試作について</h3>
          {page === "noto" ? <p className="muted">研究・検証用の暫定モデルです。防災や避難の判断には使わないでください。データの出典と注意は、{compact ? "" : "右の"}板のいちばん下にあります。</p> : <p className="muted">地形・海底・建物・写真は、公開されている測量や地図のデータです（画面の{compact ? "下" : "右下"}の「出典」に一覧があります）。区画の分け方・必要水深・堆積の速さ・単価・漁船と航跡・記録は、この試作のために置いた仮の内容で、福田漁港の管理者や漁業者の業務・判断とは関係ありません。航海には使えません。記録はこのブラウザの中だけに保存されます。</p>}
        </section>
      </div>
    </dialog>
  );
}
