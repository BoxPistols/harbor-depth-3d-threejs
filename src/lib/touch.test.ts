import { describe, expect, it } from "vitest";
import { blockDoubleTouch, blockTouch } from "./touch";

/** 触れた時刻を決めて送れる、仮の部品 */
function part() {
  const on = new Map<string, (e: TouchEvent) => void>();
  const el = {
    addEventListener: (type: string, f: (e: TouchEvent) => void) => { on.set(type, f); },
    removeEventListener: (type: string, f: (e: TouchEvent) => void) => { if (on.get(type) === f) on.delete(type); },
  } as unknown as HTMLElement;
  /** 既定の動きが止められたか */
  const send = (type: string, timeStamp: number, cancelable = true) => {
    let stopped = false;
    on.get(type)?.({ timeStamp, cancelable, preventDefault: () => { stopped = true; } } as unknown as TouchEvent);
    return stopped;
  };
  return { el, on, send };
}

describe("指で押し続ける部品", () => {
  it("blockTouchは、触れるたびに既定の動きを止める", () => {
    const { el, send } = part();
    blockTouch(el);
    expect(send("touchstart", 0)).toBe(true);
    send("touchend", 100);
    expect(send("touchstart", 5000)).toBe(true);
  });

  it("blockDoubleTouchは、素早い2回目だけを止め、離してから時間がたてば止めない", () => {
    const { el, send } = part();
    blockDoubleTouch(el);
    expect(send("touchstart", 1000)).toBe(false);
    send("touchend", 1080);
    expect(send("touchstart", 1300)).toBe(true);
    send("touchend", 3000); // 2回目を長く押したあと
    expect(send("touchstart", 3200)).toBe(true);
    send("touchcancel", 3300);
    expect(send("touchstart", 3900)).toBe(false);
  });

  it("止められない知らせには手を出さず、片付けると何も残らない", () => {
    const { el, on, send } = part();
    const off = blockTouch(el);
    expect(send("touchstart", 0, false)).toBe(false);
    off();
    expect(on.size).toBe(0);
  });
});
