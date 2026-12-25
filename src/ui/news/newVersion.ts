// 開いたままの画面で、新しい版が公開されたことに気づくための確かめ。
// ビルドのたびに入口のファイル名が変わるので、いま動いているものと、サーバーにある index.html のものを比べる
import { useEffect, useState } from "react";

const EVERY_MS = 10 * 60_000, REST_MS = 60_000;

/** index.html の中の、入口のファイル名 */
export const entryOf = (html: string): string | null => {
  const tag = html.match(/<script\b[^>]*\btype="module"[^>]*>/)?.[0];
  return tag?.match(/\bsrc="([^"]+)"/)?.[1] ?? null;
};

/** 入口が分からないとき（通信の途中の別のページなど）は、変わっていないとみなす */
export const isNewer = (running: string | null, html: string): boolean => {
  const latest = entryOf(html);
  return !!running && !!latest && latest !== running;
};

/** いま動いている入口のファイル名。ページを開いたときのものなので、変わらない */
const running = () => document.querySelector('script[type="module"][src]')?.getAttribute("src") ?? null;
/** 新しい版が公開されているかを、その場で確かめる。つながらないときと、4秒待っても返らないときは false */
export async function hasNewer(): Promise<boolean> {
  try {
    const res = await fetch(location.pathname, { cache: "no-store", signal: AbortSignal.timeout(4000) });
    return res.ok && isNewer(running(), await res.text());
  } catch { return false; }
}

/** 新しい版が公開されていれば true。画面に戻ってきたときと、見えている間は10分ごとに確かめる */
export function useNewVersion(): boolean {
  const [newer, setNewer] = useState(false);
  useEffect(() => {
    if (!import.meta.env.PROD || newer) return;
    let last = Date.now(), alive = true;
    const check = async () => {
      if (document.visibilityState !== "visible" || Date.now() - last < REST_MS) return;
      last = Date.now();
      if (await hasNewer() && alive) setNewer(true);
    };
    const timer = window.setInterval(check, EVERY_MS);
    document.addEventListener("visibilitychange", check);
    return () => { alive = false; window.clearInterval(timer); document.removeEventListener("visibilitychange", check); };
  }, [newer]);
  return newer;
}
