// 携帯の幅：はみ出さずに、区画の確認から記録の保存まで進められる
import { test, expect, ui } from "./fixtures";

test("業務の画面：横にはみ出さず、主な流れを進められる", async ({ page }) => {
  const u = ui(page);
  await page.goto("/");
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(await overflow()).toBeLessThanOrEqual(1);
  await u.item(/中の航路/).click();
  await expect(u.heading()).toHaveText("中の航路");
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
    const l = document.querySelector(".view .legend")!.getBoundingClientRect();
    return [...document.querySelectorAll(".zlabel")].filter((z) => {
      const r = z.getBoundingClientRect();
      return l.left < r.right && r.left < l.right && l.top < r.bottom && r.top < l.bottom;
    }).map((z) => z.textContent);
  });
  expect(hits).toEqual([]);
});

test("潜る画面：横にはみ出さず、スティックと浮上・潜降のボタンで操作できる", async ({ page }) => {
  await page.goto("/?fps=2#/dive");
  await page.getByRole("dialog", { name: "潜るポイントを選ぶ" }).getByRole("button", { name: /港口/ }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  // 指で操作する端末では、キーの説明の代わりに、スティックとボタンを出す
  await expect(page.locator(".dive-keys")).toBeHidden();
  await expect(page.getByRole("img", { name: /^スティック/ })).toBeVisible();
  const depth = async () => parseFloat((await page.locator(".dive-gauges .main dd").innerText()).replace("m", ""));
  const start = await depth();
  // 「浮上」を押している間だけ浮上する
  const up = await page.getByRole("button", { name: "浮上" }).boundingBox();
  await page.mouse.move(up!.x + up!.width / 2, up!.y + up!.height / 2);
  await page.mouse.down();
  await expect.poll(depth, { timeout: 20_000 }).toBeLessThan(start - 0.5);
  await page.mouse.up();
  // 読み上げやスイッチの操作のようにclickだけが届いても、少しだけ潜降する（先に、浮上の勢いが止まるのを待つ）
  await page.waitForTimeout(2000);
  const settled = await depth();
  await page.getByRole("button", { name: "潜降" }).dispatchEvent("click");
  await expect.poll(depth, { timeout: 20_000 }).toBeGreaterThan(settled + 0.3);
  // 計器とボタンが重ならない
  const [a, b] = await Promise.all([".dive-gauges", ".dive-rise"].map((s) => page.locator(s).boundingBox()));
  expect(a && b && a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height).toBe(false);
});

test.describe("更新の知らせ", () => {
  test.use({ newsUnread: true });
  test("狭い画面でもはみ出さず、内容を開ける", async ({ page }) => {
    await page.goto("/?fps=1");
    const notice = page.getByRole("region", { name: "更新の知らせ" });
    await expect(notice).toBeInViewport({ ratio: 1 });
    await notice.getByRole("button", { name: "更新の内容を見る" }).click();
    await expect(page.getByRole("dialog", { name: "お知らせ" })).toBeVisible();
  });
});
