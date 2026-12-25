// 潜る画面（#/dive）。業務の画面とは別の、遊びの画面。水の中を、泳ぐ人の目の高さから実寸で見る。
// 福田漁港の実測の海底のほかに、架空の海（青の洞窟・南国の海）を選べる。架空の海では、いつも「架空の海」と出す。
// 3Dを全面に出し、計器（水深・海底まで・時間・方位）を重ねる。計器の値は、泳ぐ人の実際の位置から求める
import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type SyntheticEvent } from "react";
import { Compass } from "../ui/Compass";
import { Icon } from "../ui/Icon";
import { WideButton, WideExit } from "../ui/wide/WideButton";
import { useWide } from "../ui/wide/useWide";
import { SoundButton } from "../ui/SoundButton";
import type { SoundScene } from "../lib/harbor-sound";
import { blockDoubleTouch, blockTouch } from "../lib/touch";
import { useSound } from "../react/useSound";
import { hasNewer } from "../ui/news/newVersion";
import { useBackdrop } from "../ui/useReturnFocus";
import { DiveScene, type DiveHud } from "../scene/dive/DiveScene";
import { openSea } from "../scene/dive/seas";
import { BONUS, SITES, diveHrefOf, siteFromHash, startAt, type DiveSite, type SeaId } from "../scene/dive/sites";

/** スティックを端まで倒したときの、中心からの距離（px） */
const STICK_REACH = 44;

/** 海ごとの音 */
const TUNES: Record<SeaId, SoundScene> = { harbor: "dive-harbor", "blue-cave": "dive-cave", tropical: "dive-reef" };

const meters = (v: number) => `${Math.max(0, v).toFixed(1)}m`;
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
/** 動きを減らす設定の人には、自動で進む「流れに乗る」を出さない */
const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function DivePage() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  /** 3Dの場面と、そこに今出している海 */
  const stage = useRef<{ scene: DiveScene; sea: SeaId | null } | null>(null);
  const [failed, setFailed] = useState<"" | "webgl" | "data">("");
  /** 海を用意している間の進み具合（0〜1）。用意できたらnull */
  const [progress, setProgress] = useState<number | null>(0);
  const [hud, setHud] = useState<DiveHud | null>(null);
  // 業務の画面の区画や、架空の海のURLから来たときは、そこから潜る。ふつうに開いたときは、まず潜る所を選ぶ。
  // 同じ所を選び直しても潜り直せるよう、選ぶたびに新しい入れ物にする
  const [dive, setDive] = useState(() => ({ site: siteFromHash(window.location.hash) ?? SITES[0] as DiveSite }));
  /** いま選んでいる海。画面を離れたらnull */
  const latest = useRef<typeof dive | null>(dive);
  useEffect(() => { latest.current = dive; return () => { latest.current = null; }; }, [dive]);
  /** 3Dに今出している所。別の海を用意できなかったときは、選んだ所と違い、前の海が残っている */
  const [shown, setShown] = useState<DiveSite | null>(null);
  const [picking, setPicking] = useState(() => !siteFromHash(window.location.hash));
  const [drifting, setDrifting] = useState(false);
  const [wide, setWide] = useWide(!!failed);
  const { sound, on: soundOn, turn: turnSound } = useSound();
  const { site } = dive, here = progress === null && shown ? shown : site;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let scene: DiveScene;
    try {
      scene = new DiveScene(canvas);
    } catch {
      setFailed("webgl");
      return;
    }
    // ?fps=2のように付けると描く回数を抑える（e2e用）
    scene.setMaxFps(Number(new URLSearchParams(window.location.search).get("fps")) || 0);
    scene.onHud = (h) => { setHud(h); sound.setDepth(h.depth); };
    scene.onBreath = (seconds) => sound.breathe(seconds);
    scene.onDriftEnd = () => setDrifting(false);
    stage.current = { scene, sea: null };
    return () => { stage.current = null; scene.dispose(); };
  }, [sound]);

  // 音は、海を選んだところで、その海のものへ移る
  useEffect(() => sound.setScene(TUNES[here.sea]), [sound, here.sea]);

  useEffect(() => {
    const now = stage.current;
    if (!now) return;
    now.scene.setDrift(false);
    setDrifting(false);
    setFailed("");
    if (now.sea === site.sea) { now.scene.goTo(startAt(site)); setShown(site); setProgress(null); return; }
    const stop = new AbortController();
    setProgress(0);
    openSea(site.sea, now.scene.tier, setProgress, stop.signal).then(async (sea) => {
      await now.scene.setSea(sea, startAt(site), stop.signal);
      if (stop.signal.aborted) return;
      now.sea = site.sea;
      setShown(site);
      setProgress(null);
    }).catch((e: unknown) => {
      if (stop.signal.aborted) return;
      console.warn("海を用意できません", e);
      setProgress(null);
      setFailed("data");
    });
    return () => stop.abort();
  }, [dive, site]);

  // 潜る画面の中でURLが変わったとき（戻る・進む、URLの書き換え）
  useEffect(() => {
    const on = () => {
      const to = siteFromHash(window.location.hash);
      if (to) { setDive({ site: to }); setPicking(false); }
    };
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);

  const choose = (to: DiveSite) => {
    setDive({ site: to });
    setPicking(false);
    window.history.replaceState(null, "", diveHrefOf(to));
  };
  useEffect(() => { document.title = `${titleOf(here)}｜港の水深管理`; }, [here]);
  // ダイアログを閉じたら、キーがそのまま泳ぎの操作になるよう、3Dに入力を移す
  useEffect(() => { if (!picking) canvasRef.current?.focus(); }, [picking]);
  /** 別の海を用意できなかったとき、前の海へ戻る */
  const stay = (at: DiveSite) => {
    setFailed("");
    window.history.replaceState(null, "", diveHrefOf(at));
    canvasRef.current?.focus();
  };
  // 選んでいる間と、海を用意している間と、用意できなかった知らせを出している間は、押したままのキーで泳ぎ続けたり、潜水時間が進んだりしないようにする
  useEffect(() => { stage.current?.scene.setPaused(picking || progress !== null || !!failed); }, [picking, progress, failed]);

  if (failed === "webgl") {
    return (
      <main className="dive">
        <h1 className="sr-only">{titleOf(here)}</h1>
        <div className="fallback" role="alert">この環境ではWebGLが使えないため、3Dを表示できません。</div>
        <nav className="dive-top" aria-label="潜る画面の操作"><BackLink /></nav>
      </main>
    );
  }
  const swimming = progress === null && !failed;
  /** 読み直す。開いている間に新しい版が公開されていたら、古い部品はもう無いので、ページごと読み直す（選んだ海はURLに残る） */
  const retry = async () => {
    setFailed("");
    setProgress(0);
    const newer = await hasNewer();
    if (latest.current !== dive) return; // 確かめている間に、別の海を選んだか、この画面を離れた
    if (newer) window.location.reload(); else setDive({ site });
  };
  /** マウスでボタンを押したときは、続けてSpaceで浮上できるよう、入力を3Dに戻す。キーボードや読み上げで押したときは、ボタンに残す */
  const backToSea = (e: ReactMouseEvent) => { if ((e.nativeEvent as globalThis.PointerEvent).pointerType === "mouse") canvasRef.current?.focus(); };
  return (
    <main className={`dive${wide ? " is-wide" : ""}`}>
      <h1 className="sr-only">{titleOf(here)}</h1>
      <canvas ref={canvasRef} tabIndex={0} aria-label={`${made(here) ? `${here.name}（架空の海）` : "水中の港"}の3D表示。ドラッグか矢印キーで見回し、W・A・S・Dで泳ぐ。Spaceで浮上、Shiftで潜降`} />

      <nav className="dive-top" aria-label="潜る画面の操作">
        <BackLink />
        <button type="button" className="btn glass-btn" onClick={() => setPicking(true)}><Icon name="pin" />ポイント<span className="dive-site">{here.name}</span></button>
        {!failed && <WideButton className="btn glass-btn" onClick={() => setWide(true)} />}
        <SoundButton className="btn glass-btn dive-sound" on={soundOn} onClick={(e) => { turnSound(!soundOn); backToSea(e); }} />
      </nav>

      {swimming && hud && (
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

      <p className="glass dive-keys">
        <span>ドラッグで見回す</span>
        <span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd>泳ぐ</span>
        <span><kbd>Space</kbd>浮上</span>
        <span><kbd>Shift</kbd>潜降</span>
        <span><kbd>←</kbd><kbd>→</kbd><kbd>↑</kbd><kbd>↓</kbd>見回す</span>
      </p>
      <Stick onMove={(x, y) => stage.current?.scene.setStick(x, y)} />
      <div className="dive-rise" role="group" aria-label="浮上と潜降">
        <HoldButton label="浮上" icon="up" onHold={(on) => stage.current?.scene.setRise(on ? 1 : 0)} onTap={() => stage.current?.scene.nudgeRise(1, TAP_SECONDS)} />
        <HoldButton label="潜降" icon="down" onHold={(on) => stage.current?.scene.setRise(on ? -1 : 0)} onTap={() => stage.current?.scene.nudgeRise(-1, TAP_SECONDS)} />
      </div>
      {swimming && made(here) && !calm() && (
        <button type="button" className="btn glass-btn dive-drift" aria-pressed={drifting} onClick={(e) => {
          stage.current?.scene.setDrift(!drifting);
          setDrifting(!drifting);
          backToSea(e);
        }}>
          <Icon name="waves" />流れに乗る
        </button>
      )}

      {progress !== null && (
        <div className="glass dive-loading">
          <p role="status">{made(site) ? `${site.name}（架空の海）を用意しています` : "港のデータを読み込んでいます"}</p>
          {made(site) && <progress value={progress} aria-label="進み具合" />}
        </div>
      )}
      {failed === "data" && (
        <div className="glass dive-loading" role="alert">
          <p>{made(site) ? `${site.name}（架空の海）を用意できませんでした。` : "港のデータを読めませんでした。"}通信の状態を確かめてください。</p>
          <div className="row">
            <button type="button" className="btn" onClick={() => void retry()}>もう一度読み込む</button>
            {shown && <button type="button" className="btn" onClick={() => stay(shown)}>「{shown.name}」へ戻る</button>}
          </div>
        </div>
      )}
      {wide && <WideExit onClick={() => setWide(false)} />}
      {picking && <SiteDialog current={here} onChoose={choose} onClose={() => setPicking(false)} />}
    </main>
  );
}

/** 計算で作った、架空の海か */
const made = (s: DiveSite) => s.sea !== "harbor";
/** 画面の題。タブと履歴で、どの海かが分かるようにする */
const titleOf = (s: DiveSite) => `潜る：${s.name}${made(s) ? "（架空の海）" : ""}`;
const BackLink = () => <a className="btn glass-btn" href="#/"><Icon name="back" />戻る</a>;

/** 潜る所を選ぶダイアログ。後ろに、今の海が見えるようにする */
function SiteDialog({ current, onChoose, onClose }: { current: DiveSite; onChoose: (s: DiveSite) => void; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d || d.open) return;
    d.showModal();
    // 一覧が長くて隠れるときも、今いる所の行が見えるようにする
    d.querySelector('[aria-current="true"]')?.scrollIntoView({ block: "nearest" });
  }, []);
  useBackdrop(ref, onClose);
  const row = (s: DiveSite, depth?: number) => (
    <li key={s.id}>
      <button type="button" className="dive-site-btn" aria-current={s.id === current.id ? "true" : undefined} onClick={() => onChoose(s)}>
        <b>{s.name}</b>
        {depth !== undefined && <span className="depth">底の水深 {depth.toFixed(1)}m</span>}
        <span className="note">{s.note}</span>
      </button>
    </li>
  );
  return (
    <dialog ref={ref} className="dive-sites" aria-labelledby="dive-sites-title" onCancel={(e) => { e.preventDefault(); onClose(); }}>
      <div className="dive-sites-head">
        <h2 id="dive-sites-title"><Icon name="dive" size={18} />潜るポイントを選ぶ</h2>
        <button type="button" className="icon-btn plain" onClick={onClose} aria-label="閉じる"><Icon name="x" /></button>
      </div>
      <div className="dive-sites-in">
        <section aria-labelledby="dive-harbor">
          <h3 id="dive-harbor">福田漁港（実測の海底）</h3>
          <p>実測の水深から作った海底を、実寸で泳げます。水の色と魚は、雰囲気のための表現です。</p>
          <ul className="two">{SITES.map((s) => row(s, s.depth))}</ul>
        </section>
        <section aria-labelledby="dive-bonus">
          <h3 id="dive-bonus">スキューバダイビング（架空の海）</h3>
          <p>実在の場所ではなく、計算で作った海です。計器の値も、その海の中のものです。</p>
          <ul className="two">{BONUS.map((s) => row(s))}</ul>
        </section>
        <p className="note-in-short">福田漁港は、実測の水深から作った海底です。水の色と魚は、雰囲気のための表現です。架空の海は、計器の値も含めて計算で作りました。</p>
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
  /** スティックを押している指。別の指が触れても、取り合わない */
  const held = useRef<number | null>(null);
  const move = (e: ReactPointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    let x = (e.clientX - (r.left + r.width / 2)) / STICK_REACH, y = (e.clientY - (r.top + r.height / 2)) / STICK_REACH;
    const len = Math.hypot(x, y);
    if (len > 1) { x /= len; y /= len; }
    if (knob.current) knob.current.style.transform = `translate(${x * STICK_REACH}px, ${y * STICK_REACH}px)`;
    // 画面の上へ倒すと前へ進む
    onMove(x, -y);
  };
  const end = (e: ReactPointerEvent) => {
    if (held.current !== e.pointerId) return;
    held.current = null;
    if (knob.current) knob.current.style.transform = "";
    onMove(0, 0);
  };
  return (
    <div className="dive-stick" role="img" aria-label="スティック。倒した向きへ泳ぐ" ref={blockTouch} onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => { if (held.current !== null) return; capture(e); held.current = e.pointerId; move(e); }}
      onPointerMove={(e) => { if (held.current === e.pointerId) move(e); }}
      onPointerUp={end} onPointerCancel={end}>
      <span ref={knob} />
    </div>
  );
}

/** clickだけで押されたときに、浮上・潜降を続ける時間（泳ぎの時間で数えた秒） */
const TAP_SECONDS = 0.6;
/** 離してからこの間（ミリ秒）に来たclickは、指やキーで押したことの続きとみなす */
const SAME_PRESS_MS = 700;
/** 押してからこの間（ミリ秒）に離れたら、指ではなく、読み上げの操作が送る形だけの「押す・離す」とみなす */
const INSTANT_MS = 30;

/** 押している間だけ働くボタン */
function HoldButton({ label, icon, onHold, onTap }: { label: string; icon: "up" | "down"; onHold: (on: boolean) => void; onTap: () => void }) {
  // 指やキーで押したあとに来るclickは数えない。読み上げやスイッチの操作は、clickだけか、間を置かない「押す・離す・click」で届くので、短い間だけ働かせる。
  // 素早い2回目の指のあとはclickが来ない（blockDoubleTouch）ので、来るのを待たず、離した時刻で見分ける
  const held = useRef(false), pressed = useRef(0), released = useRef(-Infinity);
  const press = (e: SyntheticEvent) => {
    if (!held.current) pressed.current = e.timeStamp;
    held.current = true;
    onHold(true);
  };
  const release = (e: SyntheticEvent) => {
    const up = e.type === "pointerup";
    onHold(false);
    if (held.current && up && e.timeStamp - pressed.current < INSTANT_MS) onTap();
    if (held.current || up) released.current = e.timeStamp;
    held.current = false;
  };
  const click = (e: SyntheticEvent) => { if (!held.current && e.timeStamp - released.current > SAME_PRESS_MS) onTap(); };
  return (
    <button type="button" className="btn glass-btn" aria-label={label} ref={blockDoubleTouch} onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => { capture(e); press(e); }}
      onPointerUp={release} onPointerCancel={release}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") press(e); }}
      onKeyUp={release} onBlur={release} onClick={click}>
      <Icon name={icon} size={20} />
    </button>
  );
}
