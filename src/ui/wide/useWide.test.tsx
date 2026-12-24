// @vitest-environment jsdom
import { act, fireEvent, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { useWide } from "./useWide";

const start = (off = false, busy = false) => renderHook((p: { off: boolean; busy: boolean }) => useWide(p.off, p.busy), { initialProps: { off, busy } });
const press = (key: string, more: KeyboardEventInit = {}) => fireEvent.keyDown(window, { key, ...more });

describe("広く見る", () => {
  afterEach(() => { document.body.innerHTML = ""; });

  it("⌘かCtrlと\\で入り、同じキーかEscで戻る。JIS配列のMacの¥でも同じ", () => {
    const { result } = start();
    press("\\"); // 一緒に押すキーが無ければ、何もしない
    expect(result.current[0]).toBe(false);
    for (const [how, back] of [[{ ctrlKey: true, key: "\\" }, "Escape"], [{ metaKey: true, key: "¥" }, "¥"]] as const) {
      press(how.key, how);
      expect(result.current[0]).toBe(true);
      press(back, back === "Escape" ? {} : how);
      expect(result.current[0]).toBe(false);
    }
  });
  it("Escを別の用事に使っている間と、窓やツアーが開いている間は、変えない", () => {
    const { result, rerender } = start(false, true);
    act(() => result.current[1](true));
    press("Escape");
    expect(result.current[0]).toBe(true);
    rerender({ off: false, busy: false });
    document.body.innerHTML = '<div class="tour"></div>';
    press("Escape");
    press("\\", { ctrlKey: true });
    expect(result.current[0]).toBe(true);
  });
  it("3Dを出せなくなったら操作を戻し、直っても勝手に隠さない", () => {
    const { result, rerender } = start();
    act(() => result.current[1](true));
    rerender({ off: true, busy: false });
    expect(result.current[0]).toBe(false);
    rerender({ off: false, busy: false });
    expect(result.current[0]).toBe(false);
  });
});
