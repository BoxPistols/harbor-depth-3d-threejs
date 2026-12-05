// 画面の下の状態バー：計算した値を並べ、データの出どころの断りは右端の1か所だけに出す
import { test, expect } from "./fixtures";

const pages = [
  { path: "/", items: ["最新の測深", "範囲", "判定の格子", "区画", "協力漁船", "記録", "時点"], note: "架空のモックデータ" },
  { path: "/#/guide", items: ["格子", "範囲", "高さの強調"], note: "架空のモックデータ" },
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

test("業務の画面の状態バーは、区画の数と最新の測深日を正しく出す", async ({ page }) => {
  await page.goto("/");
  const bar = page.getByRole("contentinfo", { name: "データの状態" });
  await expect(bar.locator("div", { has: page.locator("dt", { hasText: /^区画$/ }) }).locator("dd")).toHaveText("5");
  await expect(bar.locator("div", { has: page.locator("dt", { hasText: "最新の測深" }) }).locator("dd")).toHaveText(/^\d{4}-\d{2}-\d{2}$/);
});
