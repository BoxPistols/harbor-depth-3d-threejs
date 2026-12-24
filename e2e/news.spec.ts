// 右上のお知らせ：未読の件数を出し、開くと更新の一覧が出て既読になる
import { test, expect } from "./fixtures";

test("初めて開くと未読1件、開くと一覧が出て、閉じると件数が消える", async ({ page }) => {
  await page.goto("/?fps=1"); // 3Dは見ないので、描く回数を抑える
  const btn = page.getByRole("button", { name: /^お知らせ/ });
  await expect(btn).toHaveAccessibleName("お知らせ（新しい更新1件）");
  await btn.click();
  const dialog = page.getByRole("dialog", { name: "お知らせ" });
  await expect(dialog.getByRole("heading", { level: 3 }).first()).toBeVisible();
  // 開いた時点で未読だった最新の1件にだけ「新着」が付く
  await expect(dialog.getByText("新着", { exact: true })).toHaveCount(1);
  await dialog.getByRole("button", { name: "閉じる" }).click();
  await expect(btn).toHaveAccessibleName("お知らせ");
  // 読み込み直しても既読のまま
  await page.reload();
  await expect(page.getByRole("button", { name: /^お知らせ/ })).toHaveAccessibleName("お知らせ");
});

test("技術ガイドと地震の隆起の画面にもお知らせがある", async ({ page }) => {
  for (const hash of ["#/guide", "#/noto"]) {
    await page.goto("/" + hash);
    await expect(page.getByRole("button", { name: /^お知らせ/ })).toBeVisible();
  }
});
