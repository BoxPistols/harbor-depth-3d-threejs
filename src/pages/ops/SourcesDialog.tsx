// 出典と、実測・仮の区別。何を信じてよく、何が試作のための仮の値かを1か所で確かめられるようにする
import { useEffect, useRef } from "react";
import { DATUM } from "../../site/field";
import type { SiteMeta } from "../../site/types";
import { NEED } from "../../site/zones";
import { Icon } from "../../ui/Icon";

const REAL: [string, string][] = [
  ["海底の地形", "公開されている測量の点群（1mの格子）。静岡県が測ったもの"],
  ["陸・岸壁・建物", "公開されている航空レーザーの点群と、空中写真から起こした形"],
  ["道・川・建物の輪郭・地名", "公開されている地図のデータ"],
];
const PROVISIONAL: [string, string][] = [
  ["区画の分け方と名前", "地形と写真を見て、この試作のために決めたもの。港の正式な区分ではありません"],
  ["必要水深", `航路${NEED.channel}m・泊地${NEED.basin}m・岸壁前${NEED.berth}mと置いた値。区画の詳細で変えられます`],
  ["堆積の速さと、何年後かの見込み", "海底の測量は1回分だけなので、速さは仮の値です"],
  ["協力漁船・航跡・記録・単価", "すべて架空です。記録はこのブラウザの中だけに保存されます"],
];

export function SourcesDialog({ meta, onClose }: { meta: SiteMeta | null; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current; if (d && !d.open) d.showModal(); }, []);
  const list = (items: [string, string][]) => <dl>{items.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;
  return (
    <dialog ref={ref} className="modal sources-dialog" aria-labelledby="sources-title" onCancel={(e) => { e.preventDefault(); onClose(); }} onClick={(e) => { if (e.target === ref.current) onClose(); }}>
      <div className="modal-in">
        <div className="modal-head">
          <h2 id="sources-title">データの出典と、仮の値</h2>
          <button type="button" className="icon-btn plain" onClick={onClose} aria-label="閉じる"><Icon name="x" /></button>
        </div>
        <section><h3><span className="badge s-ok">実測・公開データ</span></h3>{list(REAL)}</section>
        <section><h3><span className="badge s-caution">この試作のための仮の値</span></h3>{list(PROVISIONAL)}</section>
        <section>
          <h3>水深の基準</h3>
          <p>{DATUM.note}</p>
          <p>航海や工事の判断には使えません。</p>
        </section>
        <section>
          <h3>出典</h3>
          <ul className="srcs">
            {(meta?.sources ?? []).map((s) => <li key={s.name}><a href={s.url} target="_blank" rel="noreferrer">{s.name}<Icon name="external" size={13} /></a><small>{s.licence}{s.note && `・${s.note}`}</small></li>)}
          </ul>
        </section>
        <section>
          <h3>展示会モードの「能登半島地震の隆起」</h3>
          <p>空中写真は国土地理院のもので、明るさ・色合い・輪郭を調整し、海の部分を塗り替えています。標高も国土地理院のもので、地震で海から出た所は、暫定モデルの隆起を引いて地震前の高さを求めました。今も海の下の深さは推定です。1つずつの出典は、<a href="#/noto">「地震の隆起」の画面</a>の右の板（携帯では下の板）に並べています。</p>
        </section>
      </div>
    </dialog>
  );
}
