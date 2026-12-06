// 潜る画面（#/dive）：見出しから開き、ポイントを選んで潜り、キーで泳ぎ、業務の画面へ戻る
import { test, expect } from "./fixtures";
import type { Page } from "@playwright/test";

test.beforeEach(() => { test.slow(); });

/** 計器の値（名前がちょうど一致する行） */
const gauge = (page: Page, name: string) => page.locator(".dive-gauges div", { has: page.locator("dt", { hasText: new RegExp(`^${name}$`) }) }).locator("dd");
const meters = async (page: Page, name: string) => parseFloat((await gauge(page, name).innerText()).replace("m", ""));
const sites = (page: Page) => page.getByRole("dialog", { name: "潜るポイントを選ぶ" });
/** 潜水時間（秒） */
const seconds = async (page: Page) => { const [m, s] = (await gauge(page, "潜水時間").innerText()).split(":").map(Number); return m * 60 + s; };

test("見出しの「潜る」から開き、ポイントを選ぶと計器が出て、キーで浮上・潜降と見回しができる", async ({ page }) => {
  await page.goto("/?fps=2");
  await page.getByRole("navigation", { name: "画面" }).getByRole("link", { name: "潜る" }).click();
  await expect(page).toHaveURL(/#\/dive/);
  await expect(page).toHaveTitle("潜る｜港の水深管理");

  // 開くと、まずポイントを選ぶ
  await expect(sites(page).getByRole("listitem")).toHaveCount(5);
  await sites(page).getByRole("button", { name: /沖の砂地/ }).click();
  await expect(sites(page)).toBeHidden();
  await expect(page.getByRole("button", { name: /ポイント/ })).toContainText("沖の砂地");

  // 計器は、泳ぐ人の位置の値を出す（沖の砂地は深い）
  await expect(gauge(page, "水深")).toHaveText(/^\d+\.\dm$/);
  const start = await meters(page, "水深");
  expect(start).toBeGreaterThan(15);
  await expect(gauge(page, "現在地")).toHaveText("外海");
  expect(await meters(page, "海底まで")).toBeGreaterThan(0.5);

  // Spaceで浮上すると水深が減り、海底までの距離が増える
  await page.keyboard.down("Space");
  await expect.poll(() => meters(page, "水深"), { timeout: 20_000 }).toBeLessThan(start - 1);
  await page.keyboard.up("Space");
  expect(await meters(page, "海底まで")).toBeGreaterThan(2.5);
  // 最大水深は、浮上しても潜り始めの値を覚えている
  expect(await meters(page, "最大水深")).toBeGreaterThanOrEqual(start - 0.05);

  // Shiftで潜降すると、また深くなる
  const shallow = await meters(page, "水深");
  await page.keyboard.down("ShiftLeft");
  await expect.poll(() => meters(page, "水深"), { timeout: 20_000 }).toBeGreaterThan(shallow + 0.5);
  await page.keyboard.up("ShiftLeft");

  // 矢印キーで見回すと、方位計が回る
  const compass = page.getByRole("img", { name: /^方位計/ });
  await expect(compass).toHaveAccessibleName(/（300度）/);
  await page.keyboard.down("ArrowRight");
  await expect(compass).not.toHaveAccessibleName(/（300度）/, { timeout: 20_000 });
  await page.keyboard.up("ArrowRight");
});

test("ポイントを変えると場所と時間が変わり、「戻る」で業務の画面へ戻る", async ({ page }) => {
  await page.goto("/?fps=2#/dive");
  await sites(page).getByRole("button", { name: /東の岩礁/ }).click();
  await expect(gauge(page, "現在地")).toHaveText("岩礁");

  // 港の中のポイントへ移ると、場所の呼び名が変わり、時間を数え直す
  await page.getByRole("button", { name: /ポイント/ }).click();
  await sites(page).getByRole("button", { name: /船だまり/ }).click();
  await expect(gauge(page, "現在地")).toHaveText("港の中");
  await expect(gauge(page, "潜水時間")).toHaveText(/^0:0\d$/);
  expect(await meters(page, "水深")).toBeLessThan(6);

  // ダイアログは、選ばずに閉じられる。開いている間は、潜水時間を進めない
  await page.getByRole("button", { name: /ポイント/ }).click();
  const opened = await seconds(page);
  await page.waitForTimeout(2500);
  await page.keyboard.press("Escape");
  await expect(sites(page)).toBeHidden();
  expect(await seconds(page)).toBeLessThanOrEqual(opened + 1);
  await expect(gauge(page, "現在地")).toHaveText("港の中");

  await page.getByRole("link", { name: "戻る" }).click();
  await expect(page).toHaveTitle("港の水深管理");
  await expect(page.getByRole("banner")).toBeVisible();
});

test("業務の画面の3Dの上のボタンと、区画の詳細の「ここから潜る」から潜れる", async ({ page }) => {
  await page.goto("/?fps=2");
  await page.getByRole("region", { name: "3D表示" }).getByRole("link", { name: "この海に潜る" }).click();
  await expect(page).toHaveURL(/#\/dive$/);
  await expect(sites(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("link", { name: "戻る" }).click();

  // 区画から潜ると、ポイントを選ばずに、その区画の中心から潜り始める
  await page.getByRole("complementary", { name: "対象物の一覧" }).getByRole("button", { name: /西岸壁の前/ }).click();
  await page.getByRole("complementary", { name: "詳細" }).getByRole("link", { name: "ここから潜る" }).click();
  await expect(page).toHaveURL(/#\/dive\/z-berth$/);
  await expect(sites(page)).toBeHidden();
  await expect(page.getByRole("button", { name: /ポイント/ })).toContainText("西岸壁の前");
  await expect(gauge(page, "現在地")).toHaveText("港の中");
});

test("見出しの「潜る」にマウスを乗せると、3Dの小窓で中を見せる", async ({ page }) => {
  await page.goto("/?fps=2");
  const tab = page.getByRole("navigation", { name: "画面" }).getByRole("link", { name: "潜る" });
  await tab.hover();
  const preview = page.getByRole("tooltip");
  await expect(preview).toContainText("港の海に潜る");
  await expect(preview.locator("canvas")).toBeVisible();
  await expect(tab).toHaveAttribute("aria-describedby", "dive-preview");
  // 離れると消え、業務の画面のキー操作はそのまま使える
  await page.mouse.move(700, 600);
  await expect(preview).toHaveCount(0);
});
