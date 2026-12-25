// 右上のお知らせ：未読の件数を出し、開くと更新の一覧が出て既読になる
import { test, expect } from "./fixtures";

test.use({ newsUnread: true });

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

test("まだ見ていない更新は、画面の下の知らせから内容を開ける。見たあとは出ない", async ({ page }) => {
  await page.goto("/?fps=1");
  const notice = page.getByRole("region", { name: "更新の知らせ" });
  await expect(notice).toContainText("更新しました");
  await notice.getByRole("button", { name: "更新の内容を見る" }).click();
  const dialog = page.getByRole("dialog", { name: "お知らせ" });
  await expect(dialog.getByText("新着", { exact: true })).toHaveCount(1);
  await dialog.getByRole("button", { name: "閉じる" }).click();
  await expect(notice).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("button", { name: /^お知らせ/ })).toHaveAccessibleName("お知らせ");
  await expect(notice).toHaveCount(0);
});

test("知らせは一覧・詳細・下の操作の帯に重ならず、閉じられる", async ({ page }) => {
  await page.goto("/?fps=1");
  const notice = page.getByRole("region", { name: "更新の知らせ" });
  await expect(notice).toBeVisible();
  const a = (await notice.boundingBox())!;
  for (const other of [".browser", ".detail", ".dock", ".tools"]) {
    const b = (await page.locator(other).first().boundingBox())!;
    expect(a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height, other).toBe(false);
  }
  await notice.getByRole("button", { name: "閉じる" }).click();
  await expect(notice).toHaveCount(0);
});

test("開いている間に新しい版が公開されると、読み込み直すよう知らせる", async ({ page }) => {
  await page.goto("/?fps=1");
  const notice = page.getByRole("region", { name: "更新の知らせ" });
  await notice.getByRole("button", { name: "閉じる" }).click();
  /** 2分たってから、この画面に戻ってきたことにする */
  const comeBack = () => page.evaluate(() => {
    const now = Date.now.bind(Date);
    Date.now = () => now() + 120_000;
    document.dispatchEvent(new Event("visibilitychange"));
  });
  const checked = page.waitForResponse((r) => new URL(r.url()).pathname === "/");
  await comeBack();
  await checked;
  await expect(notice).toHaveCount(0); // 同じ版のうちは出さない
  await page.route((url) => url.pathname === "/", (route) => route.fulfill({ contentType: "text/html", body: '<script type="module" crossorigin src="./assets/index-next.js"></script>' }));
  await comeBack();
  await expect(notice).toContainText("新しい版が公開されました");
  await expect(notice.getByRole("button", { name: "読み込み直す" })).toBeVisible();
  // 低い画面や狭い画面でも、入力を保存するよう断る
  for (const size of [{ width: 1366, height: 650 }, { width: 390, height: 664 }]) {
    await page.setViewportSize(size);
    await expect(notice.getByText("保存してから読み込み直してください")).toBeInViewport({ ratio: 1 });
  }
  await notice.getByRole("button", { name: "あとで" }).click();
  await expect(notice).toHaveCount(0);
});
