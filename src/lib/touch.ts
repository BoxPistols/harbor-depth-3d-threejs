// 指で押し続ける部品と3Dで、iPhoneの文字の選択や拡大鏡が割り込まないようにする。
// 長押しの文字の選択は、CSSの user-select: none（styles/base.css）で止まる。ただしiPhoneでは、その指定があっても、
// 素早く2回触れて押さえると拡大鏡が出る。ここでは、指が触れたときのブラウザの既定の動きを止めて、それを防ぐ。
// blockTouch と blockDoubleTouch は、Reactのrefにそのまま渡せる（Reactの onTouchStart では、既定の動きを止められない）

/** この間（ミリ秒）に続けて触れたら、素早い2回とみなす */
const AGAIN_MS = 500;

const guard = (blocks: (sinceLast: number) => boolean) => (el: HTMLElement | null) => {
  if (!el) return () => {}; // Reactのrefの型のため。片付けを返すrefに、nullは届かない
  let last = -Infinity;
  const start = (e: TouchEvent) => { if (blocks(e.timeStamp - last) && e.cancelable) e.preventDefault(); };
  const end = (e: TouchEvent) => { last = e.timeStamp; };
  el.addEventListener("touchstart", start, { passive: false });
  el.addEventListener("touchend", end);
  el.addEventListener("touchcancel", end);
  return () => {
    el.removeEventListener("touchstart", start);
    el.removeEventListener("touchend", end);
    el.removeEventListener("touchcancel", end);
  };
};

/** 触れるたびに止める。clickもフォーカスも要らない部品に使う */
export const blockTouch = guard(() => true);
/** 素早い2回目だけを止める。1回目のclickは届くので、読み上げの操作でも押せる */
export const blockDoubleTouch = guard((sinceLast) => sinceLast < AGAIN_MS);

/** 指を離したあとも、この間（ミリ秒）は文字を選ばせない。iPhoneでは、離した直後にも選択が始まることがある */
const AFTER_MS = 300;

/**
 * 文字を選ばせない部品を指で押している間だけ、ページ全体の文字を選ばせない（html に .pressing を付ける）。
 * iPhoneでは、部品だけに指定しても、近くの文章が選ばれることがあるため。文章を直に長押ししたときは、ふつうに選べる
 */
export function keepTextStill() {
  const root = document.documentElement, fingers = new Set<number>();
  let timer = 0;
  const down = (e: PointerEvent) => {
    if (e.pointerType !== "touch") return;
    if (e.isPrimary) fingers.clear(); // 離した知らせが届かなかった指を忘れる
    if (getComputedStyle(e.target as Element).webkitUserSelect !== "none") return;
    window.clearTimeout(timer);
    fingers.add(e.pointerId);
    root.classList.add("pressing");
  };
  const up = (e: PointerEvent) => {
    if (!fingers.delete(e.pointerId) || fingers.size) return;
    timer = window.setTimeout(() => root.classList.remove("pressing"), AFTER_MS);
  };
  window.addEventListener("pointerdown", down, true);
  window.addEventListener("pointerup", up, true);
  window.addEventListener("pointercancel", up, true);
}
