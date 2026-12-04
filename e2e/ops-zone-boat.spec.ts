// 業務の画面：区画の詳細（見積もり・用語・断面）と、協力漁船の詳細（連絡文のコピー）
import { test, expect, ui, waitForScene } from "./fixtures";

test.beforeEach(async ({ page }) => { await page.goto("/"); });

test.describe("区画", () => {
  test("どの区画も詳細を開ける", async ({ page }) => {
    const u = ui(page);
    for (const name of ["東側の通り道", "港口の航路", "船だまり", "西岸壁の前", "沖の漁場"]) {
      await u.item(new RegExp(name)).click();
      await expect(u.heading()).toHaveText(name);
      await expect(u.item(new RegExp(name))).toHaveAttribute("aria-pressed", "true");
      for (const k of ["浅いところ", "平均", "データ"]) await expect(u.detail.locator(".kl", { hasText: k }).first()).toBeVisible();
    }
  });

  test("漁場には必要水深がなく、見積もりも出ない", async ({ page }) => {
    const u = ui(page);
    await u.item(/沖の漁場/).click();
    await expect(u.detail.getByText("下回る面積")).toHaveCount(0);
    await expect(u.detail.getByRole("button", { name: "しゅんせつ要望を作る" })).toHaveCount(0);
  });

  test("区画を通る断面が描かれる", async ({ page }) => {
    const u = ui(page);
    await waitForScene(page);
    await u.item(/東側の通り道/).click();
    await expect(u.detail.getByRole("img", { name: /^断面図/ })).toBeVisible();
  });

  test("単価を変えると概算費用が変わる", async ({ page }) => {
    const u = ui(page);
    await u.item(/東側の通り道/).click();
    const total = u.detail.locator(".est .total dd");
    const before = await total.innerText();
    const unit = u.detail.getByLabel("単価（仮）");
    await unit.fill("12000");
    await expect(total).not.toHaveText(before);
    const yen = (s: string) => Number(s.replace(/[^\d]/g, ""));
    expect(Math.abs(yen(await total.innerText()) - yen(before) * 2)).toBeLessThanOrEqual(1);
    // 負の値は0に丸める
    await unit.fill("-5");
    await expect(total).toHaveText("0万円");
  });

  test("用語の「？」で説明が開き、Escで閉じる", async ({ page }) => {
    const u = ui(page);
    await u.item(/東側の通り道/).click();
    const tip = u.detail.getByRole("button", { name: "必要水深とは" });
    await tip.click();
    await expect(tip).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByRole("note")).toContainText("船が底をこすらずに通る");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("note")).toHaveCount(0);
    // 外側を押しても閉じる
    await u.detail.getByRole("button", { name: "浅いところとは" }).click();
    await expect(page.getByRole("note")).toBeVisible();
    await u.heading().click();
    await expect(page.getByRole("note")).toHaveCount(0);
  });

  test("区画の記録・測った漁船から、その対象物へ移れる", async ({ page }) => {
    const u = ui(page);
    await u.item(/東側の通り道/).click();
    await u.detail.getByRole("button", { name: /東側の通り道の浅瀬を掘り下げたい/ }).click();
    await expect(u.heading()).toHaveText("しゅんせつ要望");
    await u.tab("区画").click();
    await u.item(/東側の通り道/).click();
    const boat = u.detail.locator(".dsec", { hasText: "この区画を測った漁船" }).getByRole("button").first();
    const name = (await boat.innerText()).split("\n")[0].replace(/\d+日前$/, "").trim();
    await boat.click();
    await expect(u.tab("漁船")).toHaveAttribute("aria-selected", "true");
    await expect(u.heading()).toHaveText(name);
  });

  test("データが古い区画には時計の印が付く", async ({ page }) => {
    const u = ui(page);
    await expect(u.item(/西岸壁の前/).locator(".stale")).toContainText("日前");
  });
});

test.describe("協力漁船", () => {
  test("どの船も詳細を開け、通った区画から区画へ移れる", async ({ page }) => {
    const u = ui(page);
    await u.tab("漁船").click();
    await expect(u.browser.locator(".oitem")).toHaveCount(3);
    for (const name of ["第一 海幸丸", "第三 浜風丸", "大漁丸"]) {
      await u.item(new RegExp(name)).click();
      await expect(u.heading()).toHaveText(name);
      await expect(u.detail.getByText("通った区画")).toBeVisible();
    }
    const zone = u.detail.locator(".dsec", { hasText: "通った区画" }).getByRole("button").first();
    const zoneName = (await zone.innerText()).split("\n")[0].trim();
    await zone.click();
    await expect(u.tab("区画")).toHaveAttribute("aria-selected", "true");
    await expect(u.heading()).toContainText(zoneName.replace(/(下回る|注意|問題なし|漁場)$/, ""));
  });

  test("連絡文をコピーできる", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const u = ui(page);
    await u.tab("漁船").click();
    await u.item(/大漁丸/).click();
    await expect(u.detail.locator("pre.msg")).toContainText("大漁丸さま");
    await u.detail.getByRole("button", { name: "連絡文をコピー" }).click();
    await expect(u.detail.getByRole("status")).toHaveText("連絡文をコピーしました");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("大漁丸さま");
  });
});
