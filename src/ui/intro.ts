// はじめて開いた人かどうか。展示会モードの大きい入口と、更新の知らせを出すかを決める
import { useCallback, useState } from "react";
import { NEWS_KEY } from "./news/useNews";

const KEY = "harbor-showcase-seen";
const read = (key: string) => {
  try { return localStorage.getItem(key); } catch { return null; }
};

/** このページを開いた時点で、お知らせも展示会モードの入口も見たことが無かった人か。画面を移っても変わらない */
export const FIRST_VISIT = read(NEWS_KEY) === null && read(KEY) === null;

// 入口を済ませたか。画面を移って戻っても、保存できないブラウザでも、開いている間は覚えておく
let done = read(KEY) !== null;

/** 展示会モードの大きい入口が、まだ済んでいないか（見るか閉じるかすると済む） */
export function useIntro(): [open: boolean, finish: () => void] {
  const [open, setOpen] = useState(!done);
  const finish = useCallback(() => {
    done = true;
    setOpen(false);
    try { localStorage.setItem(KEY, "1"); } catch { /* 残せなくても、開いている間は済んだものとして扱う */ }
  }, []);
  return [open, finish];
}
