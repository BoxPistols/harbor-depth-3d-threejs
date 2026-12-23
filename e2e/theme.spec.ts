// 表示テーマ：自動・ライト・ダーク。選んだものは再読み込みしても残る
import { test, expect, waitForScene } from "./fixtures";

for (const path of ["/", "/#/guide"]) {
  test(`${path === "/" ? "業務の画面" : "技術ガイド"}：テーマを切り替え、残る`, async ({ page }) => {
    await page.goto(path);
    const html = page.locator("html");
    const seg = page.getByRole("group", { name: "表示テーマ" });
    await expect(html).not.toHaveAttribute("data-theme", /./);
    await seg.getByRole("button", { name: "ダーク" }).click();
    await expect(html).toHaveAttribute("data-theme", "dark");
    await expect(seg.getByRole("button", { name: "ダーク" })).toHaveAttribute("aria-pressed", "true");
    await page.reload();
    await expect(html).toHaveAttribute("data-theme", "dark");
    await seg.getByRole("button", { name: "ライト" }).click();
    await expect(html).toHaveAttribute("data-theme", "light");
    await seg.getByRole("button", { name: "自動" }).click();
    await expect(html).not.toHaveAttribute("data-theme", /./);
  });
}

test("OSがダークなら自動でダークの色になる", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/");
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  await page.emulateMedia({ colorScheme: "light" });
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).not.toBe(bg);
});

test("凡例の色見本（3Dの印の色）もテーマで切り替わり、区画の名札の数は変わらない", async ({ page }) => {
  await page.goto("/");
  await waitForScene(page);
  const labels = page.locator(".zlabel");
  const count = await labels.count();
  const swatch = page.getByLabel("色の凡例").locator("i").first();
  const color = () => swatch.evaluate((el) => getComputedStyle(el).backgroundColor);
  const seg = page.getByRole("group", { name: "表示テーマ" });
  const frames = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await seg.getByRole("button", { name: "ライト" }).click();
  await frames();
  await expect(labels).toHaveCount(count);
  const light = await color();
  await seg.getByRole("button", { name: "ダーク" }).click();
  await expect.poll(color).not.toBe(light);
  await frames();
  await expect(labels).toHaveCount(count);
});

test("テーマが自動のままOSの配色が変わっても、区画の名札のフォーカスと数は変わらない", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/");
  await waitForScene(page);
  const labels = page.locator(".zlabel");
  const count = await labels.count();
  const swatch = page.getByLabel("色の凡例").locator("i").first();
  const swatchColor = () => swatch.evaluate((el) => getComputedStyle(el).backgroundColor);
  const focused = () => page.evaluate(() => (document.activeElement?.classList.contains("zlabel") ? document.activeElement.textContent : null));
  // 3D にテーマが届いたのを待つ：凡例の色が変わり、その後に描画が2回進む（3D の更新は React の描画の後に走る）
  const settle = async (before: string) => {
    await expect.poll(swatchColor).not.toBe(before);
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  };
  const label = labels.first();
  await label.focus();
  const name = await label.textContent();
  for (const scheme of ["dark", "light"] as const) {
    const before = await swatchColor();
    await page.emulateMedia({ colorScheme: scheme });
    await settle(before);
    await expect(page.locator("html")).not.toHaveAttribute("data-theme", /./);
    expect(await focused()).toBe(name);
    await expect(labels).toHaveCount(count);
  }
});
