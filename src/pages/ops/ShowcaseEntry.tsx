// 展示会モードの入口。はじめて開いた人には、3Dの下に絵の付いた大きい入口を出し、見るか閉じるかしたあとは、名前の付いた小さいボタンにする
import { Icon } from "../../ui/Icon";
import { showLength, type ShowScene } from "./showcase";
// 3つ目の場面（水の下の海底）の実際の画面。README の docs/images/showcase-terrain.jpg から切り抜いた。場面の見た目を変えたら、どちらも撮り直す
import poster from "./showcase-poster.webp";

export function ShowcaseEntry({ scenes, onStart, onClose }: { scenes: ShowScene[]; onStart: () => void; onClose: () => void }) {
  const length = showLength(scenes);
  return (
    <section className="float show-entry" aria-label="展示会モードの案内">
      <button type="button" className="go" onClick={onStart}>
        <span className="poster"><img src={poster} alt="" width={290} height={170} /><i><Icon name="play" size={20} /></i></span>
        <span className="text">
          <b>{scenes.length}つの場面を順に見る</b>
          <small><span className="mode">展示会モード・</span>{length}・音なし</small>
        </span>
      </button>
      <button type="button" className="icon-btn plain" onClick={onClose} aria-label="展示会モードの案内を閉じる" title="閉じる"><Icon name="x" /></button>
    </section>
  );
}

export function ShowcaseButton({ scenes, onStart, className }: { scenes: ShowScene[]; onStart: () => void; className: string }) {
  return (
    <button type="button" className={`${className} show-btn`} onClick={onStart} title={`${scenes.length}つの場面を自動で案内（${showLength(scenes)}）。3Dに触れると止まる`}>
      <Icon name="play" /><span>展示会モード</span>
    </button>
  );
}
