// 展示会モードの説明の板：見出しと、場面を選ぶ操作、音の切り替え
import { Icon } from "../../ui/Icon";
import { SoundButton } from "../../ui/SoundButton";
import { useCoarse } from "../../ui/useCompact";
import type { ShowScene, ShowState } from "./showcase";

export function ShowcasePanel({ scenes, state, caption, sub, go, pause, sound, onSound, onEnd, waiting }: {
  scenes: ShowScene[]; state: ShowState; caption: string; sub: string; go: (k: number) => void; pause: () => void; sound: boolean; onSound: () => void; onEnd: () => void;
  /** 3Dの読み込みを待っているか。待つ間は場面が進まない */
  waiting: boolean;
}) {
  const coarse = useCoarse();
  return (
    // 板の上は、押しても展示会モードを終えない（3Dに触れたら終わる見張りへ届かせない）
    <div className="float showcase" role="group" aria-label="展示会モード" onPointerDown={(e) => e.stopPropagation()} onWheel={(e) => e.stopPropagation()}>
      {/* 指で操作する端末には Esc が無いので、終えるボタンを見える所に置く */}
      <button type="button" className="end" onClick={onEnd}><Icon name="x" size={14} />終わる</button>
      {/* 場面が替わったときに読み上げるのは、題と説明だけにする */}
      <div role="status">
        <p className="cap">{caption}</p>
        <p className="csub">{sub}</p>
      </div>
      <div className="snav">
        <div className="snums" role="group" aria-label="場面">
          <button type="button" className="icon" aria-label="前の場面" disabled={waiting} onClick={() => go(state.step - 1)}><Icon name="prev" /></button>
          {scenes.map((s, i) => (
            <button key={s.caption} type="button" className="num" aria-label={`${i + 1}. ${s.caption}`} aria-current={i === state.step ? "step" : undefined} title={s.caption} disabled={waiting} onClick={() => go(i)}>
              <i style={{ animationDuration: `${s.ms}ms`, animationPlayState: state.paused || waiting ? "paused" : "running" }} />
            </button>
          ))}
          <button type="button" className="icon" aria-label="次の場面" disabled={waiting} onClick={() => go(state.step + 1)}><Icon name="next" /></button>
          <button type="button" className="icon" aria-pressed={state.paused} aria-label={state.paused ? "自動で進める" : "一時停止"} disabled={waiting} onClick={pause}><Icon name={state.paused ? "play" : "pause"} /></button>
        </div>
        <SoundButton on={sound} onClick={onSound} />
        <p className="chint">{waiting ? "読み込みが終わると始まります　" : state.paused ? "一時停止中　" : ""}{coarse ? "3Dに触れると終わる" : `3Dに触れるか Esc で終わる　←→・1〜${scenes.length} で場面を選ぶ`}</p>
      </div>
    </div>
  );
}
