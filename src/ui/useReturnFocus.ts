// 前に出る窓（使い方・お知らせ・出典・はじめての方へ・ツアー）を閉じたら、開くときに使っていた部品へ、キーボードの位置を戻す。
// 窓はReactが取り除くので、ブラウザは戻してくれない
import { useEffect, useRef, type RefObject } from "react";

export function useReturnFocus() {
  const from = useRef<Element | null>(null);
  useEffect(() => {
    from.current ??= document.activeElement;
    return () => {
      // 閉じたのと同時に、別の部品へ移っていれば、そのままにする
      if (document.activeElement && document.activeElement !== document.body) return;
      // 携帯のメニューの中から開いたときは、押した行がもう無いので、メニューのボタンへ戻す
      const at = from.current, back = at instanceof HTMLElement && at.isConnected && at !== document.body ? at : document.querySelector<HTMLElement>(".menu-btn, .help-btn");
      back?.focus({ preventScroll: true });
    };
  }, []);
}

/** 窓の外（暗い所）を押したら閉じる。窓の中の余白を押したときと、文字をなぞって外で離したときは、閉じない */
export function useBackdrop(ref: RefObject<HTMLDialogElement | null>, onClose: () => void) {
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    let began = false;
    const outside = (e: MouseEvent) => {
      const r = d.getBoundingClientRect();
      return e.target === d && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom);
    };
    const down = (e: MouseEvent) => { began = outside(e); };
    const click = (e: MouseEvent) => { if (began && outside(e)) close.current(); began = false; };
    d.addEventListener("pointerdown", down);
    d.addEventListener("click", click);
    return () => { d.removeEventListener("pointerdown", down); d.removeEventListener("click", click); };
  }, [ref]);
}

/** dialogを開く。first を渡すと、はじめにそこへ移る（渡さなければ、中の最初のボタン） */
export function useModal(ref: RefObject<HTMLDialogElement | null>, onClose: () => void, first?: RefObject<HTMLElement | null>) {
  useReturnFocus();
  useBackdrop(ref, onClose);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    first?.current?.focus({ preventScroll: true });
  }, [ref, first]);
}
