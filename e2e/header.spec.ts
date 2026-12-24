// 見出し：横向きのタブレットほどの幅でも、画面の切り替えと右の操作が重ならず、ページが横にはみ出さない
import { test, expect } from "./fixtures";

test.use({ newsUnread: true }); // 件数の付いたお知らせが、いちばん幅を取る

for (const [name, path] of [["業務の画面", "/?fps=1"], ["技術ガイド", "/?fps=1#/guide"], ["地震の隆起", "/?fps=1#/noto"]] as const) {
  test(`${name}：どの幅でも、見出しの部品が重ならず、画面に収まる`, async ({ page }) => {
    test.slow();
    await page.goto(path);
    await expect(page.locator(".view canvas")).toBeVisible();
    await expect(page.locator(".news-count")).toBeVisible();
    for (const width of [901, 940, 1000, 1001, 1024, 1061, 1100, 1101, 1180, 1181, 1280, 1366]) {
      await page.setViewportSize({ width, height: 720 });
      const found = await page.evaluate(() => {
        const parts = [...document.querySelectorAll<HTMLElement>(".bar h1, .bar .tabs a, .bar .lead, .bar-group + .bar-group > :not(.lead)")].map((el) => ({ name: el.innerText || el.ariaLabel || el.className, r: el.getBoundingClientRect() })).filter(({ r }) => r.width);
        const hit = parts.flatMap((a, i) => parts.slice(i + 1).filter((b) => a.r.left < b.r.right - 0.5 && b.r.left < a.r.right - 0.5 && a.r.top < b.r.bottom && b.r.top < a.r.bottom).map((b) => `${a.name}と${b.name}`));
        const out = parts.filter(({ r }) => r.left < 0 || r.right > innerWidth - 8).map((p) => `${p.name}が画面の外`);
        const d = document.documentElement;
        return [...hit, ...out, ...(d.scrollWidth > d.clientWidth ? ["ページが横に動く"] : [])];
      });
      expect(found, `幅${width}px`).toEqual([]);
    }
  });
}
