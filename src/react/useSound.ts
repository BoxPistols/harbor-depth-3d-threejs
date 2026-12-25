import { useCallback, useEffect, useMemo, useState } from "react";
import { HarborSound } from "../lib/harbor-sound";

/** 画面ひとつぶんの音。ブラウザは操作なしに音を出せないので、OFFから始める。画面を離れると片付ける */
export function useSound() {
  const sound = useMemo(() => new HarborSound(), []), [on, setOn] = useState(false);
  useEffect(() => () => sound.dispose(), [sound]);
  /** 音を出す・止める。出すときは、利用者の操作（クリック）の中で呼ぶ */
  const turn = useCallback((next: boolean) => {
    if (next) sound.enable(); else sound.disable();
    setOn(next);
  }, [sound]);
  return { sound, on, turn };
}
