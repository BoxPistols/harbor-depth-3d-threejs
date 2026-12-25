// 一覧と詳細の入れ物。広い画面では何もせず、中の板がそれぞれの場所に浮く。
// 携帯の画面では、3Dの上に重ねる半透明の1枚の板になる。上の端を引くか押すと高さが変わり、中身だけがスクロールする。
// 板の高さは画面全体の変数 --board に入れ、3Dの上の操作（.stage）はその上に収まる
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import { Icon } from "../Icon";
import { useCompact } from "../useCompact";
import { SIZES, boardHeights, nextSize, settle, type BoardSize } from "./heights";

const NAME: Record<BoardSize, string> = { peek: "たたんだ状態", half: "半分", large: "広げた状態" };
/** これより小さい動きは、引いたのではなく押したものとして扱う（画素） */
const SLOP = 6;

export function Board({ size, onSize, view = "list", peek = 128, onBack, children }: {
  size: BoardSize; onSize: (s: BoardSize) => void;
  /** いま見せている中身。"list" は一覧。変わると先頭から見せ、一覧に戻ると前に見ていた所に戻す */
  view?: string;
  /** たたんだときに見せる高さ */
  peek?: number;
  /** 詳細から一覧へ戻る。渡したときだけ、端に「一覧」を出す */
  onBack?: () => void;
  children: ReactNode;
}) {
  const compact = useCompact();
  const box = useRef<HTMLDivElement>(null), grip = useRef<HTMLDivElement>(null), inner = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState({ width: window.innerWidth, height: window.innerHeight });
  const heights = useMemo(() => boardHeights(room, peek), [room, peek]);

  // 画面の大きさ（携帯では、住所の欄の出し入れでも変わる）
  useLayoutEffect(() => {
    const app = box.current?.closest<HTMLElement>(".app");
    if (!app || !compact) return;
    const tell = () => setRoom((r) => (r.width === app.clientWidth && r.height === app.clientHeight ? r : { width: app.clientWidth, height: app.clientHeight }));
    tell();
    const watch = new ResizeObserver(tell);
    watch.observe(app);
    return () => watch.disconnect();
  }, [compact]);
  useLayoutEffect(() => {
    const app = box.current?.closest<HTMLElement>(".app");
    if (!app || !compact) return;
    app.style.setProperty("--board", `${heights[size]}px`);
    return () => { app.style.removeProperty("--board"); };
  }, [compact, heights, size]);

  // どこまで読んだか。中身が変わったら先頭から見せ、一覧に戻ったときと、たたんだ板を開いたときは、続きから見せる。
  // たたんでいる間は、名前と大事な値が見えるように、いつも先頭を出す
  const tops = useRef({ list: 0, detail: 0 }), was = useRef({ view, size }), part = view === "list" ? "list" : "detail";
  useLayoutEffect(() => {
    const el = inner.current, before = was.current;
    was.current = { view, size };
    if (!el) return;
    if (before.view === view && size === "peek" && before.size !== "peek") tops.current[part] = el.scrollTop;
    if (before.view !== view) tops.current.detail = 0;
    el.scrollTop = size === "peek" ? 0 : tops.current[part];
    // キーボードで選んでいる部品は、必ず見える所に置く。中身が替わったときは、先頭の見出しへ移すので送らない（下の effect）
    const at = document.activeElement;
    if (before.view === view && size !== "peek" && at && el.contains(at) && at.matches(":focus-visible")) at.scrollIntoView({ block: "nearest" });
  }, [view, size, part]);

  // 板の中で選んで中身が入れ替わると、押した部品が消える。読み上げとキーボードが画面の先頭へ戻らないように、新しい中身の見出しへ移す。
  // 一覧へ戻ったときは、開いた行へ戻す。3Dの名札から選んだときは、動かさない。
  // 広い画面では一覧と詳細が並ぶので、押した部品が消えたときだけ移す（一覧の行を押したときは、その行に残す）
  const within = useRef(false), opener = useRef<HTMLElement | null>(null), shown = useRef(view);
  useEffect(() => {
    const note = (e: Event) => { within.current = !!box.current?.contains(e.target as Node); };
    document.addEventListener("pointerdown", note, true);
    document.addEventListener("focusin", note, true);
    return () => { document.removeEventListener("pointerdown", note, true); document.removeEventListener("focusin", note, true); };
  }, []);
  useLayoutEffect(() => {
    const changed = shown.current !== view;
    shown.current = view;
    if (!changed || !within.current || (!compact && document.activeElement !== document.body)) return;
    const row = view === "list" && opener.current?.isConnected ? opener.current : null;
    const to = row ?? (view === "list" && compact ? grip.current?.querySelector<HTMLElement>(".grip-bar") : inner.current?.querySelector<HTMLElement>(".detail h2, .guide-head h2"));
    if (!to) return;
    if (to.tagName === "H2") to.tabIndex = -1;
    to.focus({ preventScroll: true });
  }, [view, compact]);

  // ---- 上の端を引いて高さを変える。たたんであるときは、中身のどこを引いてもよい ----
  const drag = useRef<{ id: number; from: number; h: number; y: number; at: number; speed: number; moved: boolean } | null>(null);
  const dragged = useRef(false);
  const app = () => box.current!.closest<HTMLElement>(".app")!;
  const down = (e: PointerEvent) => {
    if (drag.current && drag.current.id !== e.pointerId) return; // 引いている間に2本目の指やマウスが触れても、はじめの指で引き続ける
    drag.current = null;
    if (!compact || !e.isPrimary || e.button !== 0 || (size !== "peek" && !grip.current?.contains(e.target as Node))) return;
    // マウスは、板の外へ出ると知らせが届かなくなるので、押した部品に結び付けておく（指は、はじめから結び付いている）
    if (e.pointerType === "mouse") (e.target as Element).setPointerCapture(e.pointerId);
    drag.current = { id: e.pointerId, from: e.clientY, h: heights[size], y: e.clientY, at: e.timeStamp, speed: 0, moved: false };
  };
  const move = (e: PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    if (!d.moved) {
      if (Math.abs(e.clientY - d.from) < SLOP) return;
      d.moved = true;
      box.current!.setPointerCapture(e.pointerId);
      app().dataset.dragging = "";
    }
    const dt = Math.max(1, e.timeStamp - d.at);
    d.speed = d.speed * 0.6 + ((d.y - e.clientY) / dt) * 0.4;
    d.y = e.clientY; d.at = e.timeStamp;
    app().style.setProperty("--board", `${Math.min(heights.large, Math.max(heights.peek, d.h + d.from - e.clientY))}px`);
  };
  const up = (e: PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    if (!d.moved) return;
    delete app().dataset.dragging;
    // 引き終わりに届くクリックで、下のボタンを押したことにしない
    dragged.current = true;
    window.setTimeout(() => { dragged.current = false; }, 0);
    const held = e.timeStamp - d.at > 90; // 止めてから離したときは、勢いを見ない
    const to = e.type !== "pointerup" ? size : settle(d.h + d.from - d.y, held ? 0 : d.speed, heights);
    app().style.setProperty("--board", `${heights[to]}px`);
    if (to !== size) onSize(to);
  };
  // 離した知らせが届かないまま結び付きが切れたときも、引いている状態を残さない。結び付けを板へ移したときの知らせは見ない
  const lost = (e: PointerEvent) => { if (!box.current?.hasPointerCapture(e.pointerId)) up(e); };
  const swallow = (e: MouseEvent) => {
    // 一覧から何かを選ぶ直前の位置。スクロールの知らせは描画の後に届くので、間に合わないことがある
    if (size !== "peek" && inner.current) tops.current[part] = inner.current.scrollTop;
    // 広い画面では、詳細を開いたまま一覧の別の行を選べるので、行を選ぶたびに覚え直す
    const pressed = (e.target as Element).closest<HTMLElement>(".board-in button");
    if (view === "list" || pressed?.matches(".oitem")) opener.current = pressed;
    if (dragged.current) { e.preventDefault(); e.stopPropagation(); }
  };
  // たたんであるときは、文字の所を押しても開く
  const openByTap = (e: MouseEvent) => {
    if (compact && size === "peek" && !(e.target as Element).closest("button, a, input, select, textarea, label, summary")) onSize("half");
  };
  const keys = (e: KeyboardEvent) => {
    const by = e.key === "ArrowUp" ? 1 : e.key === "ArrowDown" ? -1 : 0, to = SIZES[SIZES.indexOf(size) + by];
    if (!by) return;
    e.preventDefault();
    if (to) onSize(to);
  };
  // キーボードで、たたんだ板の中に入ったら、見える高さまで開く
  const focus = (e: React.FocusEvent) => {
    if (compact && size === "peek" && inner.current?.contains(e.target) && e.target.matches(":focus-visible")) onSize("half");
  };

  const to = nextSize(size, heights);
  return (
    <div
      className={`board${compact ? " is-sheet" : ""}`} data-size={size} data-view={view === "list" ? "list" : "detail"} ref={box}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onLostPointerCapture={lost} onClickCapture={swallow} onClick={openByTap} onFocus={focus}
    >
      {compact && (
        <div className="grip" key="grip" ref={grip}>
          {onBack && <button type="button" className="grip-back" onClick={onBack}><Icon name="prev" size={14} />一覧</button>}
          <button type="button" className="grip-bar" onClick={() => onSize(to)} onKeyDown={keys} aria-label={`板の高さを変える（いまは${NAME[size]}。押すと${NAME[to]}）`}><i /></button>
        </div>
      )}
      <div className="board-in" key="in" ref={inner} onScroll={(e) => { if (size !== "peek" && e.target === inner.current) tops.current[part] = inner.current.scrollTop; }}>{children}</div>
    </div>
  );
}
