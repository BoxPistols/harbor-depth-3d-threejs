// 展示会モード：説明する人がいなくても、見どころを順に見せる。
// 場面は「何を出すか（show）」と「どこから見るか（camera）」の組で書く。業務の画面の状態は書き換えず、上から重ねるだけにする
import { useCallback, useEffect, useRef, type RefObject } from "react";
import type { SoundScene } from "../../lib/harbor-sound";
import type { PortScene, View } from "../../scene/port/PortScene";
import type { SeabedColor } from "../../scene/port/seabed";
import { VIEWS, viewOfZone } from "../../site/views";
import type { Zone } from "../../site/zones";

/** 場面のあいだ、画面に出すもの */
export interface Shown {
  look: SeabedColor;
  years: number;
  zones: boolean;
  tracks: boolean;
  places: boolean;
  /** 選んだ見せ方にする区画 */
  zone: string | null;
  /** 掘ったあとの海底を見せるか */
  dug: boolean;
  /** 日の入りのころの空と海にするか。null は表示テーマに合わせる */
  dusk: boolean | null;
  /** 能登半島地震の隆起の3Dを重ねるか */
  uplift: boolean;
}
const PLAIN: Shown = { look: "real", years: 0, zones: false, tracks: false, places: false, zone: null, dug: false, dusk: null, uplift: false };

/** 場面。ms のあいだ見せる。then があれば、at ミリ秒の所で、同じ視点のまま見せるものと説明を変える */
export interface ShowScene {
  caption: string;
  sub: string;
  ms: number;
  sound: SoundScene;
  show: Partial<Shown>;
  camera: (scene: PortScene, zone: Zone) => void;
  then?: { at: number; caption: string; sub: string; show: Partial<Shown> };
}

const view = (id: string): View => VIEWS.find((v) => v.id === id)!;
/** 決めた所へ一度に移り、そこからゆっくり寄る（または離れる） */
const drift = (scene: PortScene, from: View, scale: number, ms: number) => { scene.go(from, 0); scene.zoomBy(scale, ms); };

/** urgent は、いちばん急ぐ区画 */
export function showScenes(urgent: Zone): ShowScene[] {
  return [
    {
      caption: "福田漁港", sub: "静岡県磐田市。公開されている測量と空中写真から作った、実際の港の形", ms: 15000, sound: "harbor",
      show: { places: true }, camera: (s) => drift(s, { position: [900, 330, 1560], target: [60, 0, 60] }, 0.62, 16000),
    },
    {
      caption: "協力漁船の航跡", sub: "漁の行き帰りに、魚群探知機で水深を測って送る（船と航跡は架空）", ms: 17000, sound: "track",
      show: { tracks: true }, camera: (s) => { drift(s, view("over"), 0.6, 17000); s.setTrackProgress(0); s.playTracks(true); },
    },
    {
      caption: "水の下の海底", sub: "2025年10月の測量。1mごとの水深を、縦に強調して見せる", ms: 14000, sound: "underwater",
      show: { look: "depth" }, camera: (s) => { s.go({ position: [-240, 260, 760], target: [70, 0, 120] }, 0); s.setAutoRotate(true); },
    },
    {
      caption: "必要水深との差", sub: "赤：必要水深より浅い　橙：1年以内に足りなくなる", ms: 14000, sound: "need",
      show: { look: "need", zones: true, zone: urgent.id }, camera: (s, z) => s.frameTo((lens) => viewOfZone(z, { ...lens, margin: 0.3 }), 0),
      then: { at: 6500, caption: "3年後の見込み", sub: "砂がたまる速さ（仮の値）から求めた海底", show: { years: 3 } },
    },
    {
      caption: "しゅんせつの計画", sub: "必要水深を下回る所と、掘る量を区画ごとに求める", ms: 12000, sound: "future",
      show: { look: "need", zones: true, zone: urgent.id }, camera: (s, z) => { s.frameTo((lens) => viewOfZone(z, { ...lens, margin: 0.2, tilt: 26 }), 0); s.setAutoRotate(true); },
      then: { at: 4000, caption: "掘ったあとの海底", sub: "必要水深より0.5m深く、縁には斜面を残して掘る", show: { dug: true } },
    },
    {
      caption: "日の入りのころの港", sub: "太陽の高さと向きから、空と海と影の色を計算する", ms: 14000, sound: "dusk",
      show: { dusk: true, tracks: true }, camera: (s) => drift(s, { position: [470, 62, 640], target: [60, 0, 90] }, 0.72, 15000),
    },
    {
      caption: "能登半島地震の隆起（2024年）", sub: "輪島市門前町 鹿磯漁港の周り。地震前と地震後は空中写真、途中は計算。隆起の量は暫定モデルの計算値", ms: 13000, sound: "uplift",
      show: { uplift: true }, camera: () => {},
    },
  ];
}

/** 場面の切り替えで暗くしておく時間（ミリ秒）。暗い間にカメラと表示を切り替え、切れ目を見せない */
const FADE_MS = 320;

/** 1周にかかる時間。10秒単位に丸めて書く */
export function showLength(scenes: ShowScene[]): string {
  const s = Math.round(scenes.reduce((sum, x) => sum + x.ms + FADE_MS, 0) / 10_000) * 10, rest = s % 60;
  return `約${Math.floor(s / 60)}分${rest ? `${rest}秒` : ""}`;
}

/** いま何番目の場面か・途中の切り替えが済んだか・暗転しているか・止めているか */
export interface ShowState { step: number; then: boolean; fade: boolean; paused: boolean }
export const SHOW_START: ShowState = { step: 0, then: false, fade: false, paused: false };

/** その場面で出すものと説明 */
export function shownAt(scenes: ShowScene[], { step, then }: ShowState): { shown: Shown; caption: string; sub: string } {
  const now = scenes[step], part = then && now.then ? now.then : now;
  return { shown: { ...PLAIN, ...now.show, ...(then ? now.then?.show : null) }, caption: part.caption, sub: part.sub };
}

/**
 * 場面を時間で進める。on の間だけ動く。
 * 3Dに触れるか Esc で終わる。←→で前後、数字でその場面、スペースで一時停止。
 * loop でなければ、最後の場面のあとで終わる
 */
export function useShowcase({ on, loop, ready, scenes, scene, urgent, setState, onEnd, onScene }: {
  on: boolean; loop: boolean; ready: boolean; scenes: ShowScene[]; scene: RefObject<PortScene | null>; urgent: Zone | null;
  setState: (f: (s: ShowState) => ShowState) => void; onEnd: () => void; onScene: (s: SoundScene) => void;
}) {
  const nav = useRef<{ go: (k: number) => void; pause: () => void } | null>(null);
  const latest = useRef({ scenes, urgent, onEnd, onScene });
  latest.current = { scenes, urgent, onEnd, onScene };

  useEffect(() => {
    if (!on) return;
    let step = 0, timer = 0, thenTimer = 0, paused = false, first = true, fading = false;
    const n = latest.current.scenes.length, reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // 再生中なら、いまの場面の長さが過ぎたら次へ進める。3Dが出る前は、時間を進めずに待つ
    const schedule = () => {
      window.clearTimeout(timer);
      if (ready && !paused) timer = window.setTimeout(() => go(step + 1), latest.current.scenes[step].ms);
    };
    const show = (k: number) => {
      step = k;
      fading = false;
      const current = latest.current.scenes[k], sc = scene.current;
      setState(() => ({ step: k, then: false, fade: false, paused }));
      latest.current.onScene(current.sound);
      if (sc && latest.current.urgent) {
        sc.setAutoRotate(false);
        sc.setTrackProgress(1);
        current.camera(sc, latest.current.urgent);
      }
      // 途中の切り替えは、一時停止の間も進める（同じ場面の中の見比べなので、止めると片方しか見られない）
      window.clearTimeout(thenTimer);
      if (ready && current.then) thenTimer = window.setTimeout(() => setState((s) => ({ ...s, then: true })), current.then.at);
      schedule();
    };
    const go = (k: number) => {
      if (!loop && k >= n) { latest.current.onEnd(); return; }
      const to = loop ? ((k % n) + n) % n : Math.max(0, k);
      window.clearTimeout(timer);
      window.clearTimeout(thenTimer);
      if (first || reduce) { first = false; show(to); return; }
      fading = true;
      setState((s) => ({ ...s, fade: true }));
      timer = window.setTimeout(() => show(to), FADE_MS);
    };
    // 暗転の途中で止めたときは、次の場面を出し終えてから止まる（取り消すと、画面が暗いまま残る）
    const pause = () => { paused = !paused; setState((s) => ({ ...s, paused })); if (!fading) schedule(); };
    // 3Dが出る前に場面を選んでも、出たときに最初へ戻ってしまうので、待つ間は選べないようにする
    nav.current = ready ? { go, pause } : null;
    go(0);

    const stop = () => latest.current.onEnd();
    // 3Dに触れて終えると、指の下に業務の画面のボタンが戻ってくる。同じ指の動きでそれを押したことにならないよう、続くクリックを1回捨てる。
    // 下の帯の「出典」や、開いたままの窓は、終わったあとも同じ場所にあるので、そのまま押せるようにする
    const touch = (e: PointerEvent) => {
      stop();
      if (!(e.target instanceof Element && e.target.closest(".view"))) return;
      const drop = (c: Event) => { c.stopPropagation(); c.preventDefault(); release(); };
      const release = () => {
        window.removeEventListener("click", drop, true);
        (["pointerdown", "keydown"] as const).forEach((n) => window.removeEventListener(n, release, true));
      };
      window.addEventListener("click", drop, true);
      // 指を動かして離すとクリックは来ないので、次の操作が始まったら捨てるのをやめる。いまの押し始めは数えない
      window.setTimeout(() => (["pointerdown", "keydown"] as const).forEach((n) => window.addEventListener(n, release, true)), 0);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { stop(); return; }
      if (!ready) return;
      if (e.key === "ArrowRight") go(step + 1);
      else if (e.key === "ArrowLeft") go(step - 1);
      else if (e.key === " " && !(e.target instanceof HTMLButtonElement)) pause();
      else if (/^[1-9]$/.test(e.key) && Number(e.key) <= n) go(Number(e.key) - 1);
      else return;
      e.preventDefault();
    };
    // 始めたときのクリックを拾わないよう、次の処理から見張る。説明の板の中の操作は、板の側で止めてここへ届かせない
    const arm = window.setTimeout(() => {
      window.addEventListener("pointerdown", touch, { once: true });
      window.addEventListener("wheel", stop, { once: true });
    }, 0);
    window.addEventListener("keydown", key); // キーは待たずに受ける。描画が重いと、始めた直後の Esc を取りこぼす
    return () => {
      nav.current = null;
      [timer, thenTimer, arm].forEach((t) => window.clearTimeout(t));
      window.removeEventListener("pointerdown", touch);
      window.removeEventListener("wheel", stop);
      window.removeEventListener("keydown", key);
      const sc = scene.current;
      sc?.setAutoRotate(false);
      sc?.setTrackProgress(1);
      setState(() => SHOW_START);
    };
    // 3Dの用意ができたら、最初の場面からやり直す（用意の前は視点を動かせないため）
  }, [on, loop, ready, scene, setState]);

  return { go: useCallback((k: number) => nav.current?.go(k), []), pause: useCallback(() => nav.current?.pause(), []) };
}
