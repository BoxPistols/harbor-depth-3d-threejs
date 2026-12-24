// 地震の隆起（#/noto）：地震前→後の切り替え、色、地点と断面、断層の倍率、測深CSVの読み込み
import { test, expect } from "./fixtures";

test.beforeEach(() => { test.slow(); });

const panel = (page: import("@playwright/test").Page) => page.locator("aside.panel");

test("見出しから開き、地震後は鹿磯の周りで約4m隆起して海から陸になった所がある", async ({ page }) => {
  const warnings: string[] = [];
  page.on("console", (m) => { if (m.text().startsWith("THREE.")) warnings.push(m.text()); });
  await page.goto("/");
  await page.getByRole("navigation", { name: "画面" }).getByRole("link", { name: "地震の隆起" }).click();
  await expect(page).toHaveURL(/#\/noto/);
  await expect(page).toHaveTitle("地震の隆起｜港の水深管理");
  const p = panel(page);
  const stat = (name: string) => p.locator(".stats div").filter({ hasText: name }).locator("dd");
  await expect(stat("この範囲の最大隆起")).toHaveText(/^4\.\d\dm$/);
  await expect(stat("海から陸になった面積")).not.toHaveText(/^(—|0\.0ha)$/);
  await expect(page.locator(".zlabel", { hasText: "鹿磯漁港" })).toBeAttached();

  // 地震前に戻すと隆起も離水も0
  const slider = p.getByRole("slider", { name: "地震前から地震後までの変化" });
  await slider.fill("0");
  await expect(p.locator("output").first()).toHaveText("地震前");
  await expect(stat("この範囲の最大隆起")).toHaveText("0.00m");
  await expect(stat("海から陸になった面積")).toHaveText("0.0ha");

  // 再生すると地震後まで進む
  await p.getByRole("button", { name: "再生" }).click();
  await expect(p.locator("output").first()).toHaveText("地震後", { timeout: 15_000 });
  expect(warnings).toEqual([]);
});

test("色・強調・表示を切り替え、地点と断面を選べる", async ({ page }) => {
  await page.goto("/#/noto");
  const p = panel(page);
  await expect(p.locator(".stats dd").first()).toHaveText(/m$/);
  await p.getByRole("button", { name: "隆起の量" }).click();
  await expect(p.getByRole("button", { name: "隆起の量" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("色の凡例")).toContainText("4.5m");
  for (const name of ["海面", "海岸線（前・後）"]) {
    const t = p.getByRole("button", { name, exact: true });
    await t.click();
    await expect(t).toHaveAttribute("aria-pressed", "false");
  }

  const canvas = page.locator(".view canvas");
  const box = (await canvas.boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.45, box.y + box.height * 0.5);
  await expect(p.locator(".stats.two")).toContainText("隆起");
  await page.mouse.click(box.x + box.width * 0.6, box.y + box.height * 0.45);
  await expect(p.getByRole("img", { name: /^断面図。長さ\d+m、最大の隆起/ })).toBeVisible();
  await p.getByRole("button", { name: "断面を消す" }).click();
  await expect(p.getByText("地形を2回クリックすると")).toBeVisible();
});

test("写真の日付と、途中は計算でつないだことと、高さの強調を、いつも3Dの上に書く", async ({ page }) => {
  await page.goto("/#/noto");
  const p = panel(page), legend = page.getByLabel("色の凡例"), exag = page.locator(".view .exag");
  const slider = p.getByRole("slider", { name: "地震前から地震後までの変化" });
  await expect(page.getByText("地形と写真を読み込み中")).toBeHidden({ timeout: 30_000 });
  await expect(p.getByRole("button", { name: "写真", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(legend).toContainText("地震後（2024年1月11日）");
  await slider.fill("50");
  await expect(legend).toContainText("途中は計算でつないだ姿");
  await slider.fill("0");
  await expect(legend).toContainText("地震前（2020年8〜10月）");
  // はじめは実寸。強調したら、倍率と、数値は実際の値であることを書く
  await expect(exag).toHaveText("高さは実寸");
  await p.getByRole("slider", { name: "地形の高さの強調" }).fill("3");
  await expect(exag).toHaveText("高さ3倍に強調（数値は実際の値）");
});

test("すべり量の倍率で規模と隆起が変わる", async ({ page }) => {
  await page.goto("/#/noto");
  const p = panel(page);
  const max = p.locator(".stats div").filter({ hasText: "この範囲の最大隆起" }).locator("dd");
  await expect(max).toHaveText(/^4\./);
  await p.getByRole("slider", { name: "すべり量の倍率" }).fill("50");
  await expect(max).toHaveText(/^2\./);
  await expect(p.getByText(/規模 Mw 7\.\d\d/)).toBeVisible();
});

test("測深のCSVを読み込むと、海底の一部を置き換える", async ({ page }) => {
  await page.goto("/#/noto");
  const p = panel(page);
  await expect(p.locator(".stats dd").first()).toHaveText(/m$/);
  const csv = "lon,lat,depth\n136.7200,37.2850,8.5\n136.7210,37.2855,9.0\n140,40,3\n";
  await p.locator('input[type="file"]').setInputFiles({ name: "soundings.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await expect(p.getByRole("status", { name: "測深の読み込み" })).toHaveText(/2点の測深で海底を置き換えました/);
});

test("展示会モードの能登の場面でも、写真の日付と海岸線の説明を出す", async ({ page }) => {
  await page.goto("/#/showcase");
  // 港の3Dの読み込みが終わってから、能登の場面を選ぶ
  await expect(page.locator(".view canvas")).toBeVisible();
  await expect(page.locator(".view .veil")).toHaveCount(0, { timeout: 30_000 });
  // キーを見張り始めるのは表示の少しあとなので、場面が替わるまで押し直す
  await expect(async () => {
    await page.keyboard.press("7");
    await expect(page.getByRole("status", { name: "展示会モード" }).locator(".cap")).toHaveText("能登半島地震の隆起（2024年）", { timeout: 3000 });
  }).toPass({ timeout: 20_000 });
  // 場面を止めても、地震後まで動く。地震後の写真に替わるのを待つ
  await page.keyboard.press(" ");
  const note = page.locator(".showcase-uplift .legend");
  await expect(note).toContainText("写真は地震後（2024年1月11日）", { timeout: 30_000 });
  await expect(note).toContainText("地震前の海岸線");
});
