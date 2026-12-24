// 指で押し続ける部品と3Dで、iPhoneの文字の選択や拡大鏡が割り込まないようにする。
// 長押しの文字の選択は、CSSの user-select: none（styles/base.css）で止まる。ただしiPhoneでは、その指定があっても、
// 素早く2回触れて押さえると拡大鏡が出る。ここでは、指が触れたときのブラウザの既定の動きを止めて、それを防ぐ。
// どちらもReactのrefにそのまま渡せる（Reactの onTouchStart では、既定の動きを止められない）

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
