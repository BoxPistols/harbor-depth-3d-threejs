// WebGLが使えない環境：3Dの代わりに案内を出し、一覧・詳細・記録はそのまま使える
import { test, expect, ui } from "./fixtures";

// Three.js は WebGL を作れなかったことを console.error で報告する。画面はそれを受けて案内に切り替える
test.use({ expectedErrors: [/THREE\.WebGLRenderer: .*WebGL context/] });
test.use({ launchOptions: { args: ["--disable-webgl", "--disable-webgl2", "--disable-3d-apis"], executablePath: process.env.PW_CHROMIUM_PATH || undefined } });

test("業務の画面：案内が出て、区画の選択と記録の保存ができる", async ({ page }) => {
  const u = ui(page);
  await page.goto("/");
  await expect(page.getByText("この環境ではWebGLが使えないため、3Dを表示できません")).toBeVisible();
  await u.item(/中の航路/).click();
  // 断面は、3Dが無くても水深のデータから描く
  await expect(u.detail.getByRole("img", { name: /^断面図/ })).toBeVisible();
  await u.detail.getByRole("button", { name: "しゅんせつ要望を作る" }).click();
  await u.detail.getByRole("button", { name: /保存/ }).click();
  await expect(u.heading()).toHaveText("しゅんせつ要望");
});

test.describe("はじめて開いた人", () => {
  test.use({ firstVisit: true });
  test("3Dを出せないときは、展示会モードの入口を出さない", async ({ page }) => {
    await page.goto("/");
    await expect(ui(page).item(/中の航路/)).toBeVisible();
    await expect(page.locator(".view")).toContainText("WebGL");
    await expect(page.getByRole("button", { name: /展示会モード/ })).toHaveCount(0);
  });
});

test("技術ガイド：案内が出て、章は読める", async ({ page }) => {
  await page.goto("/#/guide");
  await expect(page.getByText("この環境ではWebGLが使えないため、3Dを表示できません。")).toBeVisible();
  await page.locator("aside.panel").getByRole("button", { name: "次へ" }).click();
  await expect(page.locator(".card.guide h2")).toHaveText("高さを強調する");
});

test("地震の隆起：案内が出て、数値の計算は使える", async ({ page }) => {
  await page.goto("/#/noto");
  await expect(page.getByText("この環境ではWebGLが使えないため、3Dを表示できません")).toBeVisible();
  await expect(page.locator("aside.panel .stats dd").first()).toHaveText(/^4\.\d\dm$/);
});

test("潜る画面：案内が出て、「戻る」で業務の画面へ戻れる", async ({ page }) => {
  await page.goto("/#/dive");
  await expect(page.getByText("この環境ではWebGLが使えないため、3Dを表示できません。")).toBeVisible();
  // 3Dが無いので、ポイントを選ぶダイアログと計器は出さない
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator(".dive-gauges")).toHaveCount(0);
  await page.getByRole("link", { name: "戻る" }).click();
  await expect(page).toHaveTitle("港の水深管理");
});
