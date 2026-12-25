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

/** dialogを開く。first を渡すと、はじめにそこへ移る（渡さなければ、中の最初のボタン） */
export function useModal(ref: RefObject<HTMLDialogElement | null>, first?: RefObject<HTMLElement | null>) {
  useReturnFocus();
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    first?.current?.focus({ preventScroll: true });
  }, [ref, first]);
}
