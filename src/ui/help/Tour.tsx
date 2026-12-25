// 画面の部品を1つずつ照らして説明するツアー。
// 対象は data-tour 属性で探す。各段階の前に before() で画面の状態をそろえる（区画を選ぶなど）
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Icon } from "../Icon";
import { atSide } from "../board/heights";
import { useCoarse, useCompact } from "../useCompact";
import { useReturnFocus } from "../useReturnFocus";

export interface TourStep {
  target: string;
  title: string;
  body: string;
  before?: () => void;
}

type Rect = { top: number; left: number; width: number; height: number };
const PAD = 6;
const CARD_W = 340;

export function Tour({ steps, onClose }: { steps: TourStep[]; onClose: () => void }) {
  const [i, setI] = useState(0);
  const [rect, setRect] = useState<Rect | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const compact = useCompact(), coarse = useCoarse();
  const step = steps[i];
  useReturnFocus();

  // 段階が変わったときだけ、画面の状態をそろえる（stepsは呼ぶ側の描画ごとに作り直されるので、番号で見る）
  const latest = useRef(steps);
  latest.current = steps;
  useEffect(() => { latest.current[i].before?.(); }, [i]);

  // 対象の位置を追いかける（区画を選ぶとパネルの中身が変わり、カメラも動くため、毎フレーム測る）
  useLayoutEffect(() => {
    let raf = 0, scrolled = false;
    const tick = () => {
      const el = document.querySelector<HTMLElement>(`[data-tour="${step.target}"]`);
      if (el && !scrolled) {
        // パネルの下の方にある部品は、見える位置まで送る（最初に見つけたときだけ）
        scrolled = true;
        const r0 = el.getBoundingClientRect();
        if (r0.bottom > window.innerHeight || r0.top < 0) el.scrollIntoView({ block: r0.height > window.innerHeight * 0.4 ? "start" : "center" });
      }
      const r = el?.getBoundingClientRect();
      // 画面が狭くて隠れている部品は、大きさが0になる。照らさずに、説明だけを出す
      if (r?.width && r.height) {
        setRect((cur) => (cur && cur.top === r.top && cur.left === r.left && cur.width === r.width && cur.height === r.height ? cur : { top: r.top, left: r.left, width: r.width, height: r.height }));
      } else setRect(null);
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [step.target]);

  useEffect(() => { cardRef.current?.focus(); }, [i]);
  // 説明の長さで札の高さが変わるので、測ってから置く
  const [h, setH] = useState(240);
  useLayoutEffect(() => { setH(cardRef.current?.offsetHeight ?? 240); }, [i, rect]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "Tab" && cardRef.current) {
        // 後ろの画面は暗くしてあるので、Tabは札の中だけで回す
        const all = [...cardRef.current.querySelectorAll<HTMLElement>("button:not(:disabled)")], at = all.indexOf(document.activeElement as HTMLElement);
        e.preventDefault();
        all[(at < 0 ? (e.shiftKey ? all.length - 1 : 0) : at + (e.shiftKey ? -1 : 1) + all.length) % all.length]?.focus();
      }
      if (e.key === "ArrowRight") setI((v) => Math.min(steps.length - 1, v + 1));
      if (e.key === "ArrowLeft") setI((v) => Math.max(0, v - 1));
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [onClose, steps.length]);

  // 説明の札は、対象の右・左・下・上のうち、画面に収まる側に置く
  const vw = window.innerWidth, vh = window.innerHeight, side = compact && atSide({ width: vw, height: vh });
  const w = side ? Math.min(320, vw * 0.42) - 20 : Math.min(CARD_W, vw - 16); // 横に倒したときは、左の板の幅（compact.css の --side）に収める
  let pos: React.CSSProperties = { left: vw / 2 - w / 2, top: vh / 2 - 100 };
  if (rect && compact && !side) {
    // 縦の携帯：対象が上の半分なら下に、下の半分なら上に寄せて、3Dと対象の両方を残す
    pos = rect.top + Math.min(rect.height, vh - rect.top) / 2 < vh / 2 ? { left: vw / 2 - w / 2, bottom: 12 } : { left: vw / 2 - w / 2, top: 60 };
  } else if (rect) {
    const right = rect.left + rect.width + PAD + 12, left = rect.left - PAD - 12 - w;
    const top = side ? 12 : Math.min(Math.max(12, rect.top), Math.max(12, vh - h - 12));
    if (right + w < vw - 12) pos = { left: right, top };
    else if (left > 12) pos = { left, top };
    else if (rect.top + rect.height + PAD + h + 24 < vh) pos = { left: Math.min(Math.max(12, rect.left), vw - w - 12), top: rect.top + rect.height + PAD + 12 };
    else pos = { left: Math.min(Math.max(12, rect.left), vw - w - 12), top: Math.max(12, rect.top - PAD - 12 - h) };
  }

  return (
    <div className="tour" role="dialog" aria-modal="true" aria-labelledby="tour-title">
      <div className={`tour-shade${rect ? "" : " is-plain"}`} onClick={onClose} />
      {rect && (
        <div className="tour-spot" style={{ top: rect.top - PAD, left: rect.left - PAD, width: rect.width + PAD * 2, height: rect.height + PAD * 2 }} />
      )}
      <div className="tour-card" style={{ ...pos, width: w }} ref={cardRef} tabIndex={-1}>
        <div className="tour-head">
          <span className="tour-count">{i + 1} / {steps.length}</span>
          <button type="button" className="icon-btn plain" onClick={onClose} aria-label="ツアーを終える"><Icon name="x" /></button>
        </div>
        <h2 id="tour-title">{step.title}</h2>
        <p>{step.body}</p>
        <div className="tour-dots" aria-hidden="true">{steps.map((_, k) => <i key={k} className={k === i ? "on" : k < i ? "done" : ""} />)}</div>
        {!coarse && <p className="tour-keys">← → で移動・Escで終了</p>}
        <div className="tour-nav">
          <button type="button" className="btn" onClick={() => setI(i - 1)} disabled={i === 0}>戻る</button>
          {i < steps.length - 1
            ? <button type="button" className="btn primary" onClick={() => setI(i + 1)}>次へ<Icon name="arrow" size={14} /></button>
            : <button type="button" className="btn primary" onClick={onClose}>自分で触ってみる</button>}
        </div>
      </div>
    </div>
  );
}
