// 3Dを広く見せる：板を1枚ずつたたむ、板と操作をまとめて隠す
import type { Page } from "@playwright/test";
import { test, expect, ui, waitForScene } from "./fixtures";

const enter = (page: Page) => page.getByRole("button", { name: "広く見る" });
const exit = (page: Page) => page.getByRole("button", { name: "表示を戻す" });
const box = async (page: Page, q: string) => (await page.locator(q).first().boundingBox())!;

test("業務の画面：広く見ると3Dだけになり、Escとボタンとキーで行き来できる", async ({ page }) => {
  const u = ui(page);
  await page.goto("/");
  await waitForScene(page);
  await enter(page).click();
  for (const hidden of [u.header, u.browser, u.detail, page.locator(".tools"), page.locator(".dock"), page.locator(".looks")]) await expect(hidden).toBeHidden();
  await expect(page.locator(".zlabel").first()).toBeAttached();
  await expect(page.getByText("地形と水深は実測", { exact: false })).toBeVisible(); // データの断りは残す
  await expect(page.locator(".view canvas")).toBeFocused();

  await page.keyboard.press("Escape");
  await expect(u.header).toBeVisible();
  await expect(u.browser).toBeVisible();
  await page.keyboard.press("Control+\\");
  await expect(u.header).toBeHidden();
  await exit(page).click();
  await expect(u.detail).toBeVisible();
  await expect(enter(page)).toBeFocused();
});

test("業務の画面：窓を開いている間は、Escも切り替えのキーも、後ろの画面を変えない", async ({ page }) => {
  const u = ui(page);
  await page.goto("/");
  await waitForScene(page);
  await page.getByRole("button", { name: "使い方" }).click();
  const help = page.getByRole("dialog", { name: "使い方" });
  await expect(help).toBeVisible();
  await page.keyboard.press("Control+\\");
  await expect(exit(page)).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(help).toHaveCount(0);
  await expect(u.header).toBeVisible();
});

test("業務の画面：左右の板を1枚ずつたたむと、3Dの操作が広がり、選んだ区画の名前が残る", async ({ page }) => {
  const u = ui(page);
  await page.goto("/");
  await waitForScene(page);
  const before = await box(page, ".stage");
  await page.getByRole("button", { name: "詳細をたたむ" }).click();
  await expect(u.detail).toBeHidden();
  await u.item(/東の岸壁の前/).click();
  const tab = page.getByRole("button", { name: "詳細を開く（東の岸壁の前・必要水深を下回る）" });
  await expect(tab).toHaveAttribute("aria-expanded", "false");
  await expect(u.detail).toBeHidden(); // 選んだだけでは開かない
  const text = await box(page, ".fold.is-right .fold-text"), rail = await box(page, ".fold.is-right");
  expect(text.height).toBeGreaterThan(100); // 縦書きの名前が潰れていない
  expect(text.y + text.height).toBeLessThanOrEqual(rail.y + rail.height);

  await page.getByRole("button", { name: "一覧をたたむ" }).click();
  await expect(u.browser).toBeHidden();
  await expect.poll(async () => (await box(page, ".stage")).width).toBeGreaterThan(before.width + 500);
  // 選んだ区画の名札は、広がった所の真ん中あたりにある
  await expect.poll(async () => { const l = await box(page, ".zlabel.is-selected"); return Math.abs(l.x + l.width / 2 - 720); }).toBeLessThan(160);

  await tab.click();
  await expect(u.heading()).toHaveText("東の岸壁の前");
  await page.getByRole("button", { name: "一覧を開く" }).click();
  await expect(u.browser).toBeVisible();
});

test("業務の画面：記録を開いたときと断面を引き終えたときは、隠していた詳細を見せる", async ({ page }) => {
  const u = ui(page);
  await page.goto("/?fps=4");
  await waitForScene(page);
  await page.getByRole("button", { name: "詳細をたたむ" }).click();
  await u.tab("記録").click();
  await u.browser.locator(".oitem").first().click();
  await expect(u.detail).toBeVisible();

  await page.getByRole("button", { name: "断面を引く" }).click();
  await enter(page).click();
  await expect(page.getByText("断面の初めの点を", { exact: false })).toBeVisible();
  await page.keyboard.press("Escape"); // Escは、まず断面を引くのをやめる
  await expect(page.getByText("断面の初めの点を", { exact: false })).toHaveCount(0);
  await expect(exit(page)).toBeVisible();
  await exit(page).click();
  await page.getByRole("button", { name: "断面を引く" }).click();
  await enter(page).click();
  await page.locator(".view canvas").click({ position: { x: 560, y: 640 } });
  await expect(page.getByText("断面の終わりの点を", { exact: false })).toBeVisible();
  await page.locator(".view canvas").click({ position: { x: 800, y: 680 } });
  await expect(u.detail).toBeVisible();
  await expect(exit(page)).toHaveCount(0);
});

for (const [name, url, fold] of [["技術ガイド", "/#/guide", "説明"], ["地震の隆起", "/#/noto", "操作と数値"]] as const) {
  test(`${name}：説明の板をたたむと3Dの枠が広がり、広く見ると画面いっぱいになる`, async ({ page }) => {
    await page.goto(url);
    await expect(page.locator(".view :is(.veil, .noto-loading)")).toHaveCount(0, { timeout: 30_000 });
    const before = await box(page, ".view canvas");
    await page.getByRole("button", { name: `${fold}をたたむ` }).click();
    await expect(page.locator(".panel")).toBeHidden();
    expect((await box(page, ".view canvas")).width).toBeGreaterThan(before.width + 300);
    await enter(page).click();
    const v = await box(page, ".view canvas");
    expect([v.x, v.y, v.width]).toEqual([0, 0, 1440]);
    await expect(page.getByText(/^高さは実寸/)).toBeVisible(); // 倍率の断りは残す
    await page.keyboard.press("Escape");
    await expect(page.locator(".panel")).toBeHidden(); // たたんでいた板は、たたんだまま
    await page.getByRole("button", { name: new RegExp(`^${fold}を開く`) }).click();
    await expect(page.locator(".panel")).toBeVisible();
  });
}

test("潜る：広く見ると計器と説明が消え、架空の海の断りは残る", async ({ page }) => {
  test.slow(); // 架空の海は、ソフトウェア描画だと用意に時間がかかる
  await page.setViewportSize({ width: 960, height: 600 });
  await page.goto("/?fps=2&q=low#/dive?sea=tropical");
  await expect(page.getByText("最大水深")).toBeVisible({ timeout: 40_000 });
  await enter(page).click();
  await expect(page.getByText("最大水深")).toBeHidden();
  await expect(page.locator(".dive-keys")).toBeHidden();
  await expect(page.getByText("南国の海（架空の海）", { exact: false })).toBeVisible();
  await expect(page.locator(".dive canvas")).toBeFocused(); // そのままキーで泳げる
  await exit(page).click();
  await expect(page.getByText("最大水深")).toBeVisible();
});
