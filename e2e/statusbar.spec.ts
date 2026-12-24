// 画面の下の状態バー：計算した値を並べ、データの出どころの断りは右端の1か所だけに出す
import { test, expect, waitForScene } from "./fixtures";

const pages = [
  { path: "/", items: ["海底の測量", "時点"], note: "地形と水深は実測、区画・漁船・記録は仮" },
  { path: "/#/guide", items: ["海底の測量", "描き込みの段", "高さの強調", "時点"], note: "地形と水深は実測、区画・漁船・記録は仮" },
  { path: "/#/noto", items: ["範囲", "格子", "中心", "断層", "観測との差"], note: "防災の判断には使わない" },
];

for (const p of pages) {
  test(`状態バー（${p.path}）`, async ({ page }) => {
    await page.goto(p.path);
    const bar = page.getByRole("contentinfo", { name: "データの状態" });
    await expect(bar).toBeVisible();
    for (const k of p.items) await expect(bar.locator("dt", { hasText: k }).first()).toBeVisible();
    await expect(bar.locator(".statusnote")).toContainText(p.note);
    // 断りは状態バーの1か所だけ（3Dの上や一覧の下に散らさない）
    await expect(page.getByText(p.note)).toHaveCount(1);
  });
}

test("業務の画面の状態バーは、測量の日付と縮尺を出す", async ({ page }) => {
  await page.goto("/");
  await waitForScene(page);
  const bar = page.getByRole("contentinfo", { name: "データの状態" });
  await expect(bar.locator("div", { has: page.locator("dt", { hasText: "海底の測量" }) }).locator("dd")).toHaveText("2025-10-18");
  await expect(bar.getByRole("img", { name: /^縮尺。棒の長さが\d+(m|km)$/ })).toBeVisible();
});
