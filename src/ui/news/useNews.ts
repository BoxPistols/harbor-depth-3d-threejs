// お知らせの既読を、開いた人のブラウザに残す。読めない環境（保存が禁止されたブラウザなど）では毎回初めての扱いになる
import { useState } from "react";
import { UPDATES, unreadCount } from "./updates";

export const NEWS_KEY = "harbor-news-seen";

function readSeen(): string | null {
  try {
    return localStorage.getItem(NEWS_KEY);
  } catch {
    return null;
  }
}

export function useNews() {
  const [seen, setSeen] = useState(readSeen);
  const unread = unreadCount(seen);
  const markRead = () => {
    const latest = UPDATES[0]?.id;
    if (!latest) return;
    setSeen(latest);
    try {
      localStorage.setItem(NEWS_KEY, latest);
    } catch {
      // 残せなくても、開いている間は既読として扱う
    }
  };
  return { updates: UPDATES, unread, markRead };
}
