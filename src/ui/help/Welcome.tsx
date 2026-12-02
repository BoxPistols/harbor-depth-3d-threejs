// はじめて開いたときの案内。何の画面かを1行で伝え、立場を選ぶとその立場のツアーが始まる
import { useEffect, useRef } from "react";
import { Icon, type IconName } from "../Icon";

export type RoleId = "admin" | "collect" | "fisher";

const CHOICES: { id: RoleId; icon: IconName; label: string; goal: string; steps: string[] }[] = [
  { id: "admin", icon: "anchor", label: "漁港の管理者", goal: "浅くなった区画を見つけて、しゅんせつ（掘り下げ）の要望を出す", steps: ["区画", "判定", "見積もり", "要望"] },
  { id: "collect", icon: "ship", label: "データ収集", goal: "データが古い区画を見つけて、漁船に通ってもらうよう頼む", steps: ["漁船", "通った区画", "連絡文", "依頼"] },
  { id: "fisher", icon: "fish", label: "漁業者", goal: "漁場や通り道の水深を確かめて、気づいたことをメモに残す", steps: ["漁場", "断面", "メモ"] },
];

export function Welcome({ onStart, onSkip }: { onStart: (r: RoleId) => void; onSkip: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);

  return (
    <dialog ref={ref} className="welcome" aria-labelledby="welcome-title" onCancel={(e) => { e.preventDefault(); onSkip(); }}>
      <div className="w-head">
        <span className="w-mark"><Icon name="anchor" size={22} /></span>
        <div>
          <h2 id="welcome-title">港の水深管理</h2>
          <p>架空の漁港の海底を3Dで見ながら、「浅くなった場所への対応」を進める画面の試作です。</p>
        </div>
      </div>

      <div className="w-layout" aria-label="画面の見かた">
        <div className="w-col"><Icon name="zone" /><b>左：一覧</b><span>区画・漁船・記録から選ぶ</span></div>
        <div className="w-col main"><Icon name="layers" /><b>中：3Dの地図</b><span>選んだものが強調される</span></div>
        <div className="w-col"><Icon name="file" /><b>右：詳細と操作</b><span>数値と、次にできること</span></div>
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
        <p><Icon name="info" />港・区画・漁船・数値はすべて架空のモックデータです。業務時間外に個人で作った試作です。</p>
        <button type="button" className="btn" onClick={onSkip}>案内なしで触る</button>
      </div>
    </dialog>
  );
}
