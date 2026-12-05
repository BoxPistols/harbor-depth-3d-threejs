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

// 3Dの上の板（凡例・強調の倍率・注意書き）が、狭い画面で互いに重ならない
for (const path of ["/#/guide", "/#/noto"]) {
  test(`3Dの上の凡例と注記が重ならない（${path}）`, async ({ page }) => {
    await page.goto(path);
    await expect(page.locator(".note-badge")).toBeVisible();
    const boxes = await Promise.all([".legend", ".exag", ".note-badge"].map((s) => page.locator(s).boundingBox()));
    const hit = (a: typeof boxes[0], b: typeof boxes[0]) =>
      !!a && !!b && a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
    expect([hit(boxes[0], boxes[1]), hit(boxes[0], boxes[2]), hit(boxes[1], boxes[2])]).toEqual([false, false, false]);
  });
}
