// 携帯の大きさの画面か。ここでは一覧と詳細を、3Dの上に重ねて高さを変えられる1枚の板（Board）にまとめる。
// 幅の狭い画面と、横に倒した携帯のように低い画面の両方が当たる。CSS（compact.css）の @media と同じ条件にする
import { useSyncExternalStore } from "react";

export const COMPACT = "(max-width: 900px), (max-height: 520px)";

const media = (query: string) => {
  const subscribe = (tell: () => void) => {
    const mq = window.matchMedia(query);
    mq.addEventListener("change", tell);
    return () => mq.removeEventListener("change", tell);
  };
  return () => useSyncExternalStore(subscribe, () => window.matchMedia(query).matches);
};
export const useCompact = media(COMPACT);
/** 携帯の画面のうち、板を左に置く形か（横に倒した携帯）。幅の下限は heights.ts の SIDE_WIDTH と同じ */
export const useSide = media("(orientation: landscape) and (min-width: 560px)");
/** 指で操作する端末か。画面を拡大して狭くなったパソコンでは、携帯の形になっても、操作はマウスとキーボードのまま */
export const useCoarse = media("(pointer: coarse)");
