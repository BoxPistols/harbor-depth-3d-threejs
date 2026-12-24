// 携帯の大きさの画面か。ここでは一覧と詳細を、3Dの上に重ねて高さを変えられる1枚の板（Board）にまとめる。
// 幅の狭い画面と、横に倒した携帯のように低い画面の両方が当たる。CSS（compact.css）の @media と同じ条件にする
import { useSyncExternalStore } from "react";

export const COMPACT = "(max-width: 900px), (max-height: 520px)";

const subscribe = (tell: () => void) => {
  const mq = window.matchMedia(COMPACT);
  mq.addEventListener("change", tell);
  return () => mq.removeEventListener("change", tell);
};
export const useCompact = () => useSyncExternalStore(subscribe, () => window.matchMedia(COMPACT).matches);
