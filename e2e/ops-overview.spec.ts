// 業務の画面：全体のまとめ・立場の切り替え・業務の流れ・3Dの表示切り替え
import { test, expect, ui, waitForScene } from "./fixtures";

test.beforeEach(async ({ page }) => { await page.goto("/"); });

test("開くと全体のまとめと3Dが出る", async ({ page }) => {
  const u = ui(page);
  await expect(page).toHaveTitle("港の水深管理");
  await waitForScene(page);
  await expect(u.heading()).toHaveText("港の全体");
  for (const k of ["必要水深を下回る", "1年以内の見込み", "データが30日より古い", "未完了の記録"]) await expect(u.detail.getByText(k)).toBeVisible();
  await expect(u.detail.getByRole("button", { name: /最初に対応する区画\s*中の航路/ })).toBeVisible();
  // 区画は急ぐ順に並ぶ（最初は下回っている中の航路）
  await expect(u.browser.locator(".oitem").first()).toContainText("中の航路");
  await expect(u.browser.locator(".oitem")).toHaveCount(9);
});

test("「最初に対応する区画」から区画の詳細へ進める", async ({ page }) => {
  const u = ui(page);
  await u.detail.getByRole("button", { name: /最初に対応する区画/ }).click();
  await expect(u.heading()).toHaveText("中の航路");
  await expect(u.flow.getByRole("button", { name: /区画を確かめる/ })).toHaveAttribute("aria-current", "step");
});

test.describe("立場を切り替える", () => {
  const cases = [
    { role: "漁港の管理者", tab: "区画", flow: ["全体を見る", "区画を確かめる", "見積もる", "要望を作る", "進み具合を追う"], action: "しゅんせつ要望を作る", estimate: true },
    { role: "データ収集", tab: "漁船", flow: ["データの新しさを見る", "区画を確かめる", "漁船を選ぶ", "再測深を頼む", "進み具合を追う"], action: "再測深を頼む", estimate: false },
    { role: "漁業者", tab: "区画", flow: ["漁場と通り道を見る", "区画を確かめる", "断面を読む", "メモを残す", "メモを見返す"], action: "操業メモを残す", estimate: false },
  ] as const;
  for (const c of cases) {
    test(`${c.role}：最初の一覧・業務の流れ・できる操作が変わる`, async ({ page }) => {
      const u = ui(page);
      await u.role(c.role).click();
      await expect(u.role(c.role)).toHaveAttribute("aria-pressed", "true");
      await expect(u.tab(c.tab)).toHaveAttribute("aria-selected", "true");
      await expect(u.flow.getByRole("button")).toHaveCount(c.flow.length);
      for (const [i, l] of c.flow.entries()) await expect(u.flow.getByRole("button").nth(i)).toHaveAccessibleName(l);
      await u.tab("区画").click();
      await u.item(/中の航路/).click();
      await expect(u.detail.getByRole("button", { name: c.action })).toBeVisible();
      await expect(u.detail.getByRole("heading", { name: /しゅんせつの見積もり/ })).toHaveCount(c.estimate ? 1 : 0);
    });
  }

  test("海の見え方を変えると、凡例も変わる", async ({ page }) => {
    const looks = page.getByRole("group", { name: "海の見え方" }), legend = page.getByRole("group", { name: "色の凡例" });
    await expect(looks.getByRole("button", { name: "実際の見た目" })).toHaveAttribute("aria-pressed", "true");
    await expect(legend).toContainText("必要水深を下回る区画");
    await looks.getByRole("button", { name: "水深", exact: true }).click();
    await expect(legend).toContainText("10m");
    await looks.getByRole("button", { name: "必要水深との差" }).click();
    await expect(legend).toContainText("必要水深より浅い");
    await expect(legend).toContainText("測っていない");
  });
});

test.describe("業務の流れの番号で移る", () => {
  // 港のデータを読み終えるまでは、番号を押しても進まない
  test.beforeEach(async ({ page }) => { await expect(ui(page).item(/中の航路/)).toBeVisible(); });
  test("管理者：1〜5", async ({ page }) => {
    const u = ui(page);
    const step = (n: number) => u.flow.getByRole("button").nth(n - 1);
    await step(2).click();
    await expect(u.heading()).toHaveText("中の航路");
    // 3番目を押すと、見積もりの節が見える所まで動く
    await step(3).click();
    await expect(step(3)).toHaveAttribute("aria-current", "step");
    await expect(u.detail.getByRole("heading", { name: /しゅんせつの見積もり/ })).toBeInViewport();
    await step(4).click();
    await expect(u.heading()).toHaveText("しゅんせつ要望を作る");
    await expect(step(4)).toHaveAttribute("aria-current", "step");
    await step(5).click();
    await expect(u.tab("記録")).toHaveAttribute("aria-selected", "true");
    await step(1).click();
    await expect(u.heading()).toHaveText("港の全体");
  });
  test("3で節へ動いたあと、別の区画を選ぶと先頭から見せる。詳細をたたんでいれば、開いてから動く", async ({ page }) => {
    const u = ui(page), step = (n: number) => u.flow.getByRole("button").nth(n - 1);
    const estimate = u.detail.getByRole("heading", { name: /しゅんせつの見積もり/ });
    await page.setViewportSize({ width: 1366, height: 768 });
    await step(3).click();
    await expect(estimate).toBeInViewport();
    await u.item(/東の泊地/).click();
    await expect(u.heading()).toHaveText("東の泊地");
    await expect(u.heading()).toBeInViewport({ ratio: 1 });
    await step(3).click();
    await expect(estimate).toBeInViewport();
    await step(2).click();
    await expect(u.heading()).toBeInViewport({ ratio: 1 });
    // 技術ガイドから戻ると、区画の先頭（2番目）から始まる
    await step(3).click();
    const nav = page.getByRole("navigation", { name: "画面" });
    await nav.getByRole("link", { name: "技術ガイド" }).click();
    await nav.getByRole("link", { name: "業務の画面" }).click();
    await expect(step(2)).toHaveAttribute("aria-current", "step");
    await expect(u.heading()).toBeInViewport({ ratio: 1 });
    // たたんだ詳細は、開いてから見積もりの節へ動く
    await page.locator(".fold.is-right").click();
    await expect(u.detail).toBeHidden();
    await step(3).click();
    await expect(estimate).toBeInViewport();
  });
  test("データ収集：3は漁船を選ぶ", async ({ page }) => {
    const u = ui(page);
    await u.role("データ収集").click();
    await u.flow.getByRole("button").nth(2).click();
    await expect(u.tab("漁船")).toHaveAttribute("aria-selected", "true");
    await expect(u.heading()).toHaveText("第一 海幸丸");
  });
  test("漁業者：3は断面を読む。一覧から漁船を選んでも、3へは進まない", async ({ page }) => {
    const u = ui(page), step = (n: number) => u.flow.getByRole("button").nth(n - 1);
    await u.role("漁業者").click();
    await step(3).click();
    await expect(step(3)).toHaveAttribute("aria-current", "step");
    await expect(u.detail.getByRole("heading", { name: "区画を通る断面" })).toBeInViewport();
    await u.tab("漁船").click();
    await u.item(/海幸丸/).click();
    await expect(step(2)).toHaveAttribute("aria-current", "step");
  });
});

test("別の画面から戻ると、立場・選んだ区画・時期が、離れる前のまま", async ({ page }) => {
  const u = ui(page);
  await u.role("漁業者").click();
  await u.item(/東の泊地/).click();
  await u.view.getByRole("group", { name: "いつの見込みか" }).getByRole("slider").fill("3");
  const nav = page.getByRole("navigation", { name: "画面" });
  await nav.getByRole("link", { name: "技術ガイド" }).click();
  await expect(page).toHaveURL(/#\/guide/);
  await nav.getByRole("link", { name: "業務の画面" }).click();
  await expect(u.role("漁業者")).toHaveAttribute("aria-pressed", "true");
  await expect(u.heading()).toHaveText("東の泊地");
  await expect(u.detail).toContainText("3年後の見込み");
});

test.describe("3Dの表示", () => {
  test("見込みの年・重ねる情報・下地の地図・全体に戻すを切り替えられる", async ({ page }) => {
    const u = ui(page);
    await waitForScene(page);
    const when = u.view.getByRole("group", { name: "いつの見込みか" });
    await when.getByRole("slider").fill("3");
    await expect(when.locator("output")).toHaveText("3年後の見込み");
    await when.getByRole("slider").fill("0");
    await expect(when.locator("output")).toHaveText("現在");

    await u.view.getByRole("button", { name: "重ねる情報" }).click();
    const sheet = u.view.getByRole("group", { name: "重ねる情報" });
    await sheet.getByRole("checkbox", { name: "区画" }).uncheck();
    await expect(page.locator(".zlabel:visible")).toHaveCount(0);
    await sheet.getByRole("checkbox", { name: "区画" }).check();
    await expect(page.locator(".zlabel:visible").first()).toBeVisible();
    await sheet.getByRole("checkbox", { name: "水深の数字" }).check();
    await sheet.getByRole("button", { name: "地図", exact: true }).click();
    await expect(sheet.getByRole("button", { name: "地図", exact: true })).toHaveAttribute("aria-pressed", "true");
    await sheet.getByRole("button", { name: "実寸" }).click();
    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);

    await u.item(/東の岸壁の前/).click();
    await expect(u.heading()).toHaveText("東の岸壁の前");
    await u.view.getByRole("button", { name: "全体に戻す" }).click();
    await expect(u.heading()).toHaveText("港の全体");
  });

  test("海の上を2か所押すと、その間の断面が出る", async ({ page }) => {
    const u = ui(page);
    await waitForScene(page);
    await u.view.getByRole("button", { name: "断面を引く" }).click();
    await expect(u.view.getByText("断面の初めの点を、海の上で押してください")).toBeVisible();
    const box = (await page.locator(".stage").boundingBox())!;
    await page.mouse.click(box.x + box.width * 0.4, box.y + box.height * 0.72);
    await expect(u.view.getByText("断面の終わりの点を押してください")).toBeVisible();
    await page.mouse.click(box.x + box.width * 0.6, box.y + box.height * 0.8);
    await expect(u.heading()).toHaveText("引いた断面");
    await expect(u.detail.getByRole("img", { name: /^断面図/ })).toBeVisible();
    await expect(u.detail.locator(".ends dd").first()).toHaveText(/北緯|東経|34/);
  });

  test("出典の一覧に、使ったデータと利用条件が出る", async ({ page }) => {
    await page.getByRole("button", { name: /出典/ }).click();
    const dialog = page.getByRole("dialog");
    for (const name of ["VIRTUAL SHIZUOKA", "OpenStreetMap", "Copernicus", "CC BY 4.0"]) await expect(dialog).toContainText(name);
  });

  test("年を進めると区画の判定と詳細が見込みに変わる", async ({ page }) => {
    const u = ui(page);
    await u.item(/荷さばき所の前/).click();
    await expect(u.detail.locator(".badge")).toHaveText("1年以内に下回る見込み");
    await page.getByRole("group", { name: "いつの見込みか" }).getByRole("slider").fill("2");
    await expect(u.detail.getByText("2年後の見込み", { exact: false }).first()).toBeVisible();
    await expect(u.detail.locator(".badge")).toHaveText("必要水深を下回る");
  });

  test("区画の名札を押すと、その区画を選べる", async ({ page }) => {
    const u = ui(page);
    await waitForScene(page);
    await page.locator(".zlabel", { hasText: "荷さばき所の前" }).click();
    await expect(u.heading()).toHaveText("荷さばき所の前");
    await expect(page.locator(".zlabel.is-selected")).toContainText("荷さばき所の前");
  });

  test("地形に重ねると、その地点の水深が出る", async ({ page }) => {
    await waitForScene(page);
    const box = (await page.locator(".view canvas").boundingBox())!;
    const readout = page.locator(".readout");
    await expect(readout).toHaveText("海の上を指すと、水深と位置が出ます");
    // 港口のすぐ外の海（測量の範囲の中）
    await page.mouse.move(box.x + box.width * 0.43, box.y + box.height * 0.62);
    await expect(readout).toHaveText(/水深 \d+\.\dm.*34°/, { timeout: 20_000 });
  });
});

// ドラッグで回した直後に「全体に戻す」を押しても、残った慣性で向きがずれない
test("ドラッグ直後に「全体に戻す」を押すと、最初の向きに戻って止まる", async ({ page }) => {
  await waitForScene(page);
  const heading = page.getByRole("button", { name: /^北を上にする/ });
  const start = await heading.getAttribute("aria-label");
  const box = (await page.locator(".view canvas").first().boundingBox())!;
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) { await page.mouse.move(cx + i * 25, cy); await page.waitForTimeout(16); }
  await page.mouse.up();
  await expect(heading).not.toHaveAccessibleName(start!);
  await page.getByRole("button", { name: "全体に戻す" }).click();
  await page.waitForTimeout(1500);
  await expect(heading).toHaveAccessibleName(start!);
});
