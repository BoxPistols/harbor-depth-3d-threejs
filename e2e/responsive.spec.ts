// 携帯の幅：はみ出さずに、区画の確認から記録の保存まで進められる
import { test, expect, ui } from "./fixtures";

test("業務の画面：横にはみ出さず、主な流れを進められる", async ({ page }) => {
  const u = ui(page);
  await page.goto("/");
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(await overflow()).toBeLessThanOrEqual(1);
  await u.item(/東側の通り道/).click();
  await expect(u.heading()).toHaveText("東側の通り道");
  await u.detail.getByRole("button", { name: "しゅんせつ要望を作る" }).click();
  await u.detail.getByRole("button", { name: /保存/ }).click();
  await expect(u.heading()).toHaveText("しゅんせつ要望");
  expect(await overflow()).toBeLessThanOrEqual(1);
});

test("技術ガイド：横にはみ出さず、章を進められる", async ({ page }) => {
  await page.goto("/#/guide");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  await page.locator("aside.panel").getByRole("button", { name: "次へ" }).click();
  await expect(page.locator(".card.guide h2")).toHaveText("高さを強調する");
});

test("地震の隆起：横にはみ出さず、地震前に戻せる", async ({ page }) => {
  await page.goto("/#/noto");
  await expect(page.locator("aside.panel .stats dd").first()).toHaveText(/m$/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  await page.getByRole("slider", { name: "地震前から地震後までの変化" }).fill("0");
  await expect(page.locator("aside.panel output").first()).toHaveText("地震前");
});

// 3Dの上の凡例と強調の倍率が、狭い画面で重ならない
for (const path of ["/#/guide", "/#/noto"]) {
  test(`3Dの上の凡例と強調の倍率が重ならない（${path}）`, async ({ page }) => {
    await page.goto(path);
    await expect(page.locator(".exag")).toBeVisible();
    const [a, b] = await Promise.all([".legend", ".exag"].map((s) => page.locator(s).boundingBox()));
    expect(a && b && a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height).toBe(false);
  });
}

// 業務の画面の色の凡例は、狭い画面では3Dの下の端に置き、区画の名札に重ならない
test("業務の画面：色の凡例が区画の名札に重ならない", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".zlabel").first()).toBeVisible();
  const hits = await page.evaluate(() => {
    const l = document.querySelector(".legend2")!.getBoundingClientRect();
    return [...document.querySelectorAll(".zlabel")].filter((z) => {
      const r = z.getBoundingClientRect();
      return l.left < r.right && r.left < l.right && l.top < r.bottom && r.top < l.bottom;
    }).map((z) => z.textContent);
  });
  expect(hits).toEqual([]);
});
