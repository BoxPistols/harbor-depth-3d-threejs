// 業務の画面：全体のまとめ・立場の切り替え・業務の流れ・3Dの表示切り替え
import { test, expect, ui, waitForScene } from "./fixtures";

test.beforeEach(async ({ page }) => { await page.goto("/"); });

test("開くと全体のまとめと3Dが出る", async ({ page }) => {
  const u = ui(page);
  await expect(page).toHaveTitle("港の水深管理");
  await waitForScene(page);
  await expect(u.heading()).toHaveText("港の全体");
  for (const k of ["下回る区画", "1年以内の見込み", "データが古い区画", "未完了の記録"]) await expect(u.detail.getByText(k)).toBeVisible();
  await expect(u.detail.getByRole("button", { name: /最初に対応する区画\s*東側の通り道/ })).toBeVisible();
  // 区画は急ぐ順に並ぶ（最初は下回っている東側の通り道）
  await expect(u.browser.locator(".oitem").first()).toContainText("東側の通り道");
  await expect(u.browser.locator(".oitem")).toHaveCount(5);
});

test("「最初に対応する区画」から区画の詳細へ進める", async ({ page }) => {
  const u = ui(page);
  await u.detail.getByRole("button", { name: /最初に対応する区画/ }).click();
  await expect(u.heading()).toHaveText("東側の通り道");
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
      await expect(u.flow.getByRole("button")).toHaveText(c.flow.map((l, i) => new RegExp(`${i + 1}\\s*${l}`)));
      await u.tab("区画").click();
      await u.item(/東側の通り道/).click();
      await expect(u.detail.getByRole("button", { name: c.action })).toBeVisible();
      await expect(u.detail.getByRole("heading", { name: /しゅんせつの見積もり/ })).toHaveCount(c.estimate ? 1 : 0);
    });
  }

  test("漁業者にすると地図の色が水深になり、凡例も変わる", async ({ page }) => {
    const u = ui(page);
    await u.role("漁業者").click();
    const color = page.getByRole("group", { name: "色の意味" });
    await expect(color.getByRole("button", { name: "水深", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByLabel("色の凡例")).toContainText("26m");
    await u.role("漁港の管理者").click();
    await expect(color.getByRole("button", { name: "必要水深との差" })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByLabel("色の凡例")).toContainText("必要水深より浅い");
  });
});

test.describe("業務の流れの番号で移る", () => {
  test("管理者：1〜5", async ({ page }) => {
    const u = ui(page);
    const step = (n: number) => u.flow.getByRole("button").nth(n - 1);
    await step(2).click();
    await expect(u.heading()).toHaveText("東側の通り道");
    await step(4).click();
    await expect(u.heading()).toHaveText("しゅんせつ要望を作る");
    await expect(step(4)).toHaveAttribute("aria-current", "step");
    await step(5).click();
    await expect(u.tab("記録")).toHaveAttribute("aria-selected", "true");
    await step(1).click();
    await expect(u.heading()).toHaveText("港の全体");
  });
  test("データ収集：3は漁船を選ぶ", async ({ page }) => {
    const u = ui(page);
    await u.role("データ収集").click();
    await u.flow.getByRole("button").nth(2).click();
    await expect(u.tab("漁船")).toHaveAttribute("aria-selected", "true");
    await expect(u.heading()).toHaveText("第一 海幸丸");
  });
});

test.describe("3Dの表示", () => {
  test("色の意味・見込みの年・区画と航跡・全体に戻すを切り替えられる", async ({ page }) => {
    const u = ui(page);
    await waitForScene(page);
    const when = page.getByRole("group", { name: "いつの見込みか" });
    await when.getByRole("button", { name: "3年後" }).click();
    await expect(when.getByRole("button", { name: "3年後" })).toHaveAttribute("aria-pressed", "true");
    await expect(u.view.getByText("3年後の見込み", { exact: true })).toBeVisible();
    await when.getByRole("button", { name: "現在" }).click();
    await expect(u.view.getByText(/年後の見込み/)).toHaveCount(0);

    const overlay = u.view.getByRole("button", { name: "区画と航跡" });
    await overlay.click();
    await expect(overlay).toHaveAttribute("aria-pressed", "false");
    await overlay.click();
    await expect(overlay).toHaveAttribute("aria-pressed", "true");

    await u.item(/西岸壁の前/).click();
    await expect(u.heading()).toHaveText("西岸壁の前");
    await u.view.getByRole("button", { name: "全体に戻す" }).click();
    await expect(u.heading()).toHaveText("港の全体");
  });

  test("1年後にすると区画の判定と詳細が見込みに変わる", async ({ page }) => {
    const u = ui(page);
    await u.item(/港口の航路/).click();
    await expect(u.detail.locator(".badge")).toHaveText("1年以内に下回る見込み");
    await page.getByRole("group", { name: "いつの見込みか" }).getByRole("button", { name: "1年後" }).click();
    await expect(u.detail.getByText("1年後の見込み", { exact: false }).first()).toBeVisible();
    await expect(u.detail.locator(".badge")).toHaveText("必要水深を下回る");
  });

  test("区画の名札を押すと、その区画を選べる", async ({ page }) => {
    const u = ui(page);
    await waitForScene(page);
    await page.locator(".zlabel", { hasText: "沖の漁場" }).click();
    await expect(u.heading()).toHaveText("沖の漁場");
    await expect(page.locator(".zlabel.is-selected")).toContainText("沖の漁場");
  });

  test("地形に重ねると、その地点の水深が出る", async ({ page }) => {
    await waitForScene(page);
    const box = (await page.locator(".view canvas").boundingBox())!;
    const readout = page.locator(".readout");
    await expect(readout).toHaveText("地形に重ねると水深を表示");
    for (const [fx, fy] of [[0.5, 0.6], [0.45, 0.5], [0.55, 0.7]]) {
      await page.mouse.move(box.x + box.width * fx, box.y + box.height * fy);
      if (/水深|陸/.test(await readout.innerText())) break;
    }
    await expect(readout).toHaveText(/水深 \d+\.\dm|陸/);
  });
});

// ドラッグで回した直後に「全体に戻す」を押しても、残った慣性で向きがずれない
test("ドラッグ直後に「全体に戻す」を押すと、最初の向きに戻って止まる", async ({ page }) => {
  await waitForScene(page);
  const heading = page.locator(".compass span").first();
  const start = await heading.textContent();
  const box = (await page.locator(".view canvas").first().boundingBox())!;
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) { await page.mouse.move(cx + i * 25, cy); await page.waitForTimeout(16); }
  await page.mouse.up();
  await expect(heading).not.toHaveText(start!);
  await page.getByRole("button", { name: "全体に戻す" }).click();
  await page.waitForTimeout(1500);
  await expect(heading).toHaveText(start!);
});
