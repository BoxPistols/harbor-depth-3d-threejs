import { describe, expect, it } from "vitest";
import { UPDATES, unreadCount, type Update } from "./updates";

const u = (id: string): Update => ({ id, date: "2026-01-01", title: id, items: [] });
const list = [u("c"), u("b"), u("a")];

describe("お知らせの未読", () => {
  it("初めて開いた人には最新の1件だけを数える", () => {
    expect(unreadCount(null, list)).toBe(1);
  });
  it("最後に見た更新より新しいものを数える", () => {
    expect(unreadCount("a", list)).toBe(2);
    expect(unreadCount("c", list)).toBe(0);
  });
  it("一覧から消えたidは、初めての人と同じ扱い", () => {
    expect(unreadCount("gone", list)).toBe(1);
  });
  it("更新が無ければ0", () => {
    expect(unreadCount(null, [])).toBe(0);
  });
  it("idは重ならず、日付は新しい順に並ぶ", () => {
    expect(new Set(UPDATES.map((x) => x.id)).size).toBe(UPDATES.length);
    const dates = UPDATES.map((x) => x.date);
    expect([...dates].sort().reverse()).toEqual(dates);
  });
});
