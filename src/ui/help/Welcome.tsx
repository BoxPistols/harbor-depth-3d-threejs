// はじめて開いたときの案内。何の画面かを1行で伝え、立場を選ぶとその立場のツアーが始まる
import { useRef } from "react";
import { Icon, type IconName } from "../Icon";
import { useCoarse, useCompact } from "../useCompact";
import { useModal } from "../useReturnFocus";

export type RoleId = "admin" | "collect" | "fisher";

const CHOICES: { id: RoleId; icon: IconName; label: string; goal: string; steps: string[] }[] = [
  { id: "admin", icon: "anchor", label: "漁港の管理者", goal: "浅くなった区画を見つけて、しゅんせつ（掘り下げ）の要望を出す", steps: ["区画", "判定", "見積もり", "要望"] },
  { id: "collect", icon: "ship", label: "データ収集", goal: "データが古い区画を見つけて、漁船に通ってもらうよう頼む", steps: ["漁船", "通った区画", "連絡文", "依頼"] },
  { id: "fisher", icon: "fish", label: "漁業者", goal: "漁場や通り道の水深を確かめて、気づいたことをメモに残す", steps: ["漁場", "断面", "メモ"] },
];

export function Welcome({ onStart, onSkip }: { onStart: (r: RoleId) => void; onSkip: () => void }) {
  const ref = useRef<HTMLDialogElement>(null), title = useRef<HTMLHeadingElement>(null), compact = useCompact(), coarse = useCoarse();
  // 最初のボタンは下の方にあるので、題へ移して、先頭から見せる
  useModal(ref, title);

  return (
    <dialog ref={ref} className="welcome" aria-labelledby="welcome-title" onCancel={(e) => { e.preventDefault(); onSkip(); }} onClick={(e) => { if (e.target === ref.current) onSkip(); }}>
      <div className="w-head">
        <span className="w-mark"><Icon name="anchor" size={22} /></span>
        <div>
          <h2 id="welcome-title" ref={title} tabIndex={-1}>福田漁港の水深管理</h2>
          <p>静岡県磐田市に実在する福田（ふくで）漁港の、実際に測られた海底を3Dで見ながら、「浅くなった場所への対応」を進める画面の試作です。</p>
        </div>
        <button type="button" className="icon-btn plain" onClick={onSkip} aria-label="閉じる"><Icon name="x" /></button>
      </div>

      <div className="w-layout" aria-label="画面の見かた">
        {compact ? <>
          <div className="w-col main"><Icon name="layers" /><b>後ろ：実際の港の3D</b><span>{coarse ? "1本指で回し、2本指で寄せる" : "ドラッグで回し、ホイールで寄せる"}</span></div>
          <div className="w-col"><Icon name="zone" /><b>手前の板：一覧と詳細</b><span>選ぶと3Dが寄る。上の端を引くと高さが変わる</span></div>
        </> : <>
          <div className="w-col"><Icon name="zone" /><b>左：一覧</b><span>区画・漁船・記録から選ぶ</span></div>
          <div className="w-col main"><Icon name="layers" /><b>中央：実際の港の3D</b><span>選んだものへ寄り、水を透かして海底も見られる</span></div>
          <div className="w-col"><Icon name="file" /><b>右：詳細と操作</b><span>数値と、次にできること</span></div>
        </>}
      </div>

      <h3>どの立場で見ますか</h3>
      <div className="w-roles">
        {CHOICES.map((c) => (
          <button key={c.id} type="button" className="w-role" onClick={() => onStart(c.id)}>
            <span className="w-ricon"><Icon name={c.icon} size={20} /></span>
            <b>{c.label}</b>
            <span className="w-goal">{c.goal}</span>
            <span className="w-steps">{c.steps.map((s, i) => <span key={s}>{i > 0 && <Icon name="arrow" size={12} />}{s}</span>)}</span>
            <span className="w-go">ツアーで見る<Icon name="arrow" size={14} /></span>
          </button>
        ))}
      </div>

      <div className="w-foot">
        <p><Icon name="info" />地形・水深・建物・写真は公開データです。区画の分け方・必要水深・漁船・記録は、試作のための仮の内容です。</p>
        <button type="button" className="btn" onClick={onSkip}>案内なしで触る</button>
      </div>
    </dialog>
  );
}
