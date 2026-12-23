// 値が細かく変わるもの（指した地点・方角・縮尺・航跡の位置）を、画面全体を描き直さずに一部の部品へ渡すための小さな入れ物。
// 値を読む部品だけが useSignal で描き直される
import { useSyncExternalStore } from "react";

export interface Signal<T> { get: () => T; set: (value: T) => void; subscribe: (fn: () => void) => () => void }

export function createSignal<T>(value: T): Signal<T> {
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set(next) {
      if (Object.is(next, value)) return;
      value = next;
      listeners.forEach((fn) => fn());
    },
    subscribe(fn) { listeners.add(fn); return () => { listeners.delete(fn); }; },
  };
}

export const useSignal = <T,>(s: Signal<T>): T => useSyncExternalStore(s.subscribe, s.get);
