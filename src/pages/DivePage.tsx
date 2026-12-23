// 潜る画面（#/dive）。業務の画面とは別の、遊びの画面。水中の港を、泳ぐ人の目の高さから実寸で見る。
// 3Dを全面に出し、計器（水深・海底まで・時間・方位）を重ねる。計器の値は、泳ぐ人の実際の位置から求める
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Compass } from "../ui/Compass";
import { Icon } from "../ui/Icon";
import { DiveScene, type DiveHud } from "../scene/dive/DiveScene";
import { loadWorld } from "../scene/dive/load";
import { SITES, siteDepth, siteFromHash, type DiveSite } from "../scene/dive/sites";

/** スティックを端まで倒したときの、中心からの距離（px） */
const STICK_REACH = 44;

const meters = (v: number) => `${Math.max(0, v).toFixed(1)}m`;
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

export function DivePage() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sceneRef = useRef<DiveScene | null>(null);
  const [failed, setFailed] = useState<"" | "webgl" | "data">("");
  const [ready, setReady] = useState(false);
  /** 読み直した回数 */
  const [attempt, setAttempt] = useState(0);
  const [hud, setHud] = useState<DiveHud | null>(null);
  // 業務の画面の区画から来たときは、その区画から潜る。ふつうに開いたときは、まず潜るポイントを選ぶ
  const [fromZone] = useState(() => siteFromHash(window.location.hash));
  const [site, setSite] = useState<DiveSite>(fromZone ?? SITES[0]);
  const [picking, setPicking] = useState(!fromZone);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    // ?fps=2のように付けると描く回数を抑える（e2e用）。そのときと、指で操作する端末では、描画を軽くする
    const fps = Number(new URLSearchParams(window.location.search).get("fps"));
    let live = true;
    loadWorld().then(() => {
      if (!live) return;
      let scene: DiveScene;
      try {
        scene = new DiveScene(canvas, fps > 0 || window.matchMedia("(pointer: coarse)").matches);
      } catch {
        setFailed("webgl");
        return;
      }
      scene.onHud = setHud;
      if (fromZone) scene.goTo(fromZone); else scene.setPaused(true);
      if (fps > 0) scene.setMaxFps(fps);
      sceneRef.current = scene;
      setReady(true);
    }, (e: unknown) => {
      console.warn("港のデータを読めません", e);
      if (live) setFailed("data");
    });
    return () => { live = false; sceneRef.current?.dispose(); sceneRef.current = null; setReady(false); };
  }, [attempt]);

  const choose = (s: DiveSite) => {
    sceneRef.current?.goTo(s);
    setSite(s);
    setPicking(false);
  };
  // ダイアログを閉じたら、キーがそのまま泳ぎの操作になるよう、3Dに入力を移す
  useEffect(() => { if (!picking) canvasRef.current?.focus(); }, [picking]);
  // ポイントを選んでいる間は、押したままのキーで泳ぎ続けたり、潜水時間が進んだりしないようにする
  useEffect(() => { sceneRef.current?.setPaused(picking); }, [picking]);

  return (
    <div className="dive">
      {failed ? (
        <div className="fallback" role="alert">
          {failed === "webgl" ? "この環境ではWebGLが使えないため、3Dを表示できません。" : <p>港のデータを読めませんでした。通信の状態を確かめてください。<button type="button" className="btn" onClick={() => { setFailed(""); setAttempt((n) => n + 1); }}>もう一度読み込む</button></p>}
        </div>
      ) : (
        <canvas ref={canvasRef} tabIndex={0} aria-label="水中の港の3D表示。ドラッグか矢印キーで見回し、W・A・S・Dで泳ぐ。Spaceで浮上、Shiftで潜降" />
      )}

      <nav className="dive-top" aria-label="潜る画面の操作">
        <a className="btn glass-btn" href="#/"><Icon name="back" />戻る</a>
        {!failed && <button type="button" className="btn glass-btn" onClick={() => setPicking(true)}><Icon name="pin" />ポイント<span className="dive-site">{site.name}</span></button>}
      </nav>

      {!failed && hud && (
        <>
          <dl className="glass dive-gauges" aria-label="計器">
            <div className="main"><dt>水深</dt><dd>{meters(hud.depth)}</dd></div>
            <div><dt>海底まで</dt><dd>{meters(hud.toBottom)}</dd></div>
            <div><dt>最大水深</dt><dd>{meters(hud.maxDepth)}</dd></div>
            <div><dt>潜水時間</dt><dd>{clock(hud.seconds)}</dd></div>
            <div className="wide"><dt>現在地</dt><dd>{hud.place}</dd></div>
          </dl>
          <Compass heading={hud.heading} />
        </>
      )}

      {!failed && (
        <>
          <p className="glass dive-keys">
            <span>ドラッグで見回す</span>
            <span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd>泳ぐ</span>
            <span><kbd>Space</kbd>浮上</span>
            <span><kbd>Shift</kbd>潜降</span>
            <span><kbd>←</kbd><kbd>→</kbd><kbd>↑</kbd><kbd>↓</kbd>見回す</span>
          </p>
          <Stick onMove={(x, y) => sceneRef.current?.setStick(x, y)} />
          <div className="dive-rise" role="group" aria-label="浮上と潜降">
            <HoldButton label="浮上" icon="up" onHold={(on) => sceneRef.current?.setRise(on ? 1 : 0)} />
            <HoldButton label="潜降" icon="down" onHold={(on) => sceneRef.current?.setRise(on ? -1 : 0)} />
          </div>
        </>
      )}

      {!ready && !failed && <p className="glass dive-loading" role="status">港のデータを読み込んでいます</p>}
      {picking && ready && <SiteDialog current={site} onChoose={choose} onClose={() => setPicking(false)} />}
    </div>
  );
}

/** 潜るポイントを選ぶダイアログ */
function SiteDialog({ current, onChoose, onClose }: { current: DiveSite; onChoose: (s: DiveSite) => void; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);
  return (
    <dialog ref={ref} className="dive-sites" aria-labelledby="dive-sites-title" onCancel={(e) => { e.preventDefault(); onClose(); }} onClick={(e) => { if (e.target === ref.current) onClose(); }}>
      <div className="dive-sites-in">
        <div className="dive-sites-head">
          <h2 id="dive-sites-title"><Icon name="dive" size={18} />潜るポイントを選ぶ</h2>
          <button type="button" className="icon-btn plain" onClick={onClose} aria-label="閉じる"><Icon name="x" /></button>
        </div>
        <p className="muted">福田漁港の実測の水深から作った海底を、実際の大きさで泳げます。業務の画面とは別の、遊びの画面です。水の色・にごり・魚は雰囲気のための表現で、計器の値だけは泳いでいる位置の実際の値を出します。</p>
        <ul>
          {SITES.map((s) => (
            <li key={s.id}>
              <button type="button" className="dive-site-btn" aria-current={s.id === current.id ? "true" : undefined} onClick={() => onChoose(s)}>
                <b>{s.name}</b>
                <span className="depth">底の水深 {siteDepth(s).toFixed(1)}m</span>
                <span className="note">{s.note}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </dialog>
  );
}

/** 指が部品の外へ出ても、離すまで操作を受け続ける。取り込めない環境でも、操作そのものは続ける */
function capture(e: ReactPointerEvent<HTMLElement>) {
  try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* 取り込めなくても、部品の上にある間は働く */ }
}

/** 画面のスティック（指で操作する端末用）。倒した向きへ泳ぐ */
function Stick({ onMove }: { onMove: (x: number, y: number) => void }) {
  const knob = useRef<HTMLSpanElement>(null);
  const held = useRef(false);
  const move = (e: ReactPointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    let x = (e.clientX - (r.left + r.width / 2)) / STICK_REACH, y = (e.clientY - (r.top + r.height / 2)) / STICK_REACH;
    const len = Math.hypot(x, y);
    if (len > 1) { x /= len; y /= len; }
    if (knob.current) knob.current.style.transform = `translate(${x * STICK_REACH}px, ${y * STICK_REACH}px)`;
    // 画面の上へ倒すと前へ進む
    onMove(x, -y);
  };
  const end = () => {
    held.current = false;
    if (knob.current) knob.current.style.transform = "";
    onMove(0, 0);
  };
  return (
    <div className="dive-stick" role="img" aria-label="スティック。倒した向きへ泳ぐ"
      onPointerDown={(e) => { capture(e); held.current = true; move(e); }}
      onPointerMove={(e) => { if (held.current) move(e); }}
      onPointerUp={end} onPointerCancel={end}>
      <span ref={knob} />
    </div>
  );
}

/** clickだけで押されたときに、浮上・潜降を続ける時間（ミリ秒） */
const CLICK_BURST_MS = 600;

/** 押している間だけ働くボタン */
function HoldButton({ label, icon, onHold }: { label: string; icon: "up" | "down"; onHold: (on: boolean) => void }) {
  // 指やキーで押したあとに来るclickは数えない。読み上げやスイッチの操作はclickだけが届くので、短い間だけ働かせる
  const pressed = useRef(false);
  const burst = useRef(0);
  useEffect(() => () => window.clearTimeout(burst.current), []);
  const press = () => { pressed.current = true; onHold(true); };
  const click = () => {
    if (pressed.current) { pressed.current = false; return; }
    onHold(true);
    window.clearTimeout(burst.current);
    burst.current = window.setTimeout(() => onHold(false), CLICK_BURST_MS);
  };
  return (
    <button type="button" className="btn glass-btn" aria-label={label}
      onPointerDown={(e) => { capture(e); press(); }}
      onPointerUp={() => onHold(false)} onPointerCancel={() => onHold(false)}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") press(); }}
      onKeyUp={() => onHold(false)} onBlur={() => onHold(false)} onClick={click}>
      <Icon name={icon} size={20} />
    </button>
  );
}
