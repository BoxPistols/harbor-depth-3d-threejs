// 業務の画面：記録（しゅんせつ要望・再測深依頼・操業メモ）の作成・閲覧・更新・削除
import { test, expect, ui, waitForScene } from "./fixtures";
import type { Page } from "@playwright/test";

// 記録のCRUDだけを確かめるので、3Dの描画は1秒に2回に抑える。
// CIのソフトウェア描画（SwiftShader）では毎コマ描くと画面の処理が遅れ、保存の応答を待つ間に期限を過ぎることがあった
test.beforeEach(async ({ page }) => { await page.goto("/?fps=2"); });

const form = (page: Page) => {
  const d = ui(page).detail;
  return {
    title: d.getByRole("textbox", { name: /件名/ }),
    zone: d.getByRole("combobox", { name: /区画/ }),
    value: d.getByRole("spinbutton"),
    status: d.getByRole("combobox", { name: /状態/ }),
    memo: d.getByRole("textbox", { name: /申し送り/ }),
    save: d.getByRole("button", { name: /保存/ }),
    remove: d.getByRole("button", { name: /削除/ }),
    message: d.locator("p.status"),
    sub: d.locator(".dhead .sub"),
  };
};

test.describe("立場ごとに作る", () => {
  const cases = [
    { role: "漁港の管理者", zone: "中の航路", action: "しゅんせつ要望を作る", heading: "しゅんせつ要望", title: "中の航路のしゅんせつ", valueLabel: "概算費用（万円）" },
    { role: "データ収集", zone: "東の岸壁の前", action: "再測深を頼む", heading: "再測深依頼", title: "東の岸壁の前を測り直したい", valueLabel: "期限（日以内）" },
    { role: "漁業者", zone: "港の南の漁場", action: "操業メモを残す", heading: "操業メモ", title: "港の南の漁場のメモ", valueLabel: "水深（m）" },
  ] as const;
  for (const c of cases) {
    test(`${c.role}：${c.action} → 保存 → 一覧と区画に出る`, async ({ page }) => {
      const u = ui(page), f = form(page);
      await u.role(c.role).click();
      await u.tab("区画").click();
      await u.item(new RegExp(c.zone)).click();
      await u.detail.getByRole("button", { name: c.action }).click();
      await expect(u.heading()).toHaveText(`${c.heading}を作る`);
      await expect(f.title).toHaveValue(c.title);
      await expect(f.zone).toHaveValue(/z-/);
      await expect(u.detail.getByText(c.valueLabel)).toBeVisible();
      await expect(f.status).toHaveValue("draft");
      // 下書きの中身は区画の数値から作られる
      await expect(f.value).not.toHaveValue("");

      await f.save.click();
      await expect(u.heading()).toHaveText(c.heading);
      await expect(f.sub).toContainText("版 1");
      await expect(f.message).toHaveText("保存しました");
      await expect(u.tab("記録")).toHaveAttribute("aria-selected", "true");
      await expect(u.tab("記録")).toContainText("4");
      // 初期データに同じ件名があることもあるので、選ばれている1件で確かめる
      await expect(u.browser.locator('.oitem[aria-pressed="true"]')).toContainText(c.title);

      await u.detail.getByRole("button", { name: "区画を見る" }).click();
      await expect(u.heading()).toHaveText(c.zone);
      await expect(u.detail.getByRole("button", { name: new RegExp(c.title) }).last()).toBeVisible();
    });
  }
});

test("⌘/Ctrl+Enterで保存でき、Enterだけでは保存しない", async ({ page }) => {
  const u = ui(page), f = form(page);
  await u.item(/中の航路/).click();
  await u.detail.getByRole("button", { name: "しゅんせつ要望を作る" }).click();
  await f.title.press("Enter");
  await page.waitForTimeout(400);
  await expect(u.heading()).toHaveText("しゅんせつ要望を作る");
  await f.memo.press("ControlOrMeta+Enter");
  await expect(u.heading()).toHaveText("しゅんせつ要望");
});

test("入力が不正なら保存せず、欄ごとに理由を出す", async ({ page }) => {
  const u = ui(page), f = form(page);
  await u.item(/中の航路/).click();
  await u.detail.getByRole("button", { name: "しゅんせつ要望を作る" }).click();
  await f.title.fill("   ");
  await f.value.fill("-3");
  await f.save.click();
  await expect(f.message).toHaveText("入力を確認してください");
  await expect(u.detail.getByText("件名を入れてください")).toBeVisible();
  await expect(u.detail.getByText("0以上の数を入れてください")).toBeVisible();
  await expect(f.title).toHaveAttribute("aria-invalid", "true");
  await expect(u.tab("記録")).toContainText("3");
  // 直すと保存できる
  await f.title.fill("直した件名");
  await f.value.fill("");
  await f.save.click();
  await expect(u.heading()).toHaveText("しゅんせつ要望");
});

test("既存の記録を開いて更新すると版が上がり、一覧も変わる", async ({ page }) => {
  const u = ui(page), f = form(page);
  await u.tab("記録").click();
  await u.item(/東の岸壁の前を測り直したい/).click();
  await expect(u.heading()).toHaveText("再測深依頼");
  await expect(f.sub).toContainText("版 1");
  await f.title.fill("東の岸壁の前を急いで測りたい");
  await f.zone.selectOption({ label: "荷さばき所の前" });
  await f.value.fill("14");
  await f.status.selectOption({ label: "提出済み" });
  await f.memo.fill("台風のあと");
  await f.save.click();
  await expect(f.sub).toContainText("版 2");
  const item = u.item(/東の岸壁の前を急いで測りたい/);
  await expect(item).toContainText("提出済み");
  await expect(item).toContainText("荷さばき所の前");
});

test("別の端末で先に更新されていたら、最新を読み込んで知らせ、保存し直せる", async ({ page }) => {
  const u = ui(page), f = form(page);
  await u.tab("記録").click();
  await u.item(/中の航路の浅い所/).click();
  await u.detail.getByText("モックAPIの動き").click();
  await u.detail.getByRole("button", { name: "別の端末で更新されたことにする" }).click();
  await f.status.selectOption({ label: "完了" });
  await f.save.click();
  await expect(f.message).toContainText("別の端末で先に更新されていました");
  await expect(f.memo).toHaveValue(/別の端末で追記/);
  await expect(u.detail.locator(".apilog li.ng").first()).toContainText("409");
  await f.status.selectOption({ label: "完了" });
  await f.save.click();
  await expect(f.message).toHaveText("保存しました");
  await expect(f.sub).toContainText("版 3");
});

test("削除は2回押しで、一覧と全体のまとめから消える", async ({ page }) => {
  const u = ui(page), f = form(page);
  await u.tab("記録").click();
  await u.item(/東寄りで反応あり/).click();
  await f.remove.click();
  await expect(f.remove).toHaveText(/もう一度押すと削除/);
  await expect(u.tab("記録")).toContainText("3");
  await f.remove.click();
  await expect(u.heading()).toHaveText("港の全体");
  await expect(u.tab("記録")).toContainText("2");
  await expect(u.item(/東寄りで反応あり/)).toHaveCount(0);
});

test("すべて消すと「記録はまだありません」", async ({ page }) => {
  const u = ui(page), f = form(page);
  await u.tab("記録").click();
  for (let n = 3; n > 0; n--) {
    await u.browser.locator(".oitem").first().click();
    await f.remove.click();
    await f.remove.click();
    await expect(u.tab("記録")).toContainText(String(n - 1));
  }
  await expect(u.browser.getByText("記録はまだありません")).toBeVisible();
});

test("作成・更新・削除は再読み込みしても残る", async ({ page }) => {
  const u = ui(page), f = form(page);
  await u.item(/中の航路/).click();
  await u.detail.getByRole("button", { name: "しゅんせつ要望を作る" }).click();
  await f.title.fill("残るはずの要望");
  await f.save.click();
  await expect(f.sub).toContainText("版 1");
  await u.item(/東の岸壁の前を測り直したい/).click();
  await f.remove.click();
  await f.remove.click();
  await expect(u.tab("記録")).toContainText("3");

  await page.reload();
  await u.tab("記録").click();
  await expect(u.item(/残るはずの要望/)).toBeVisible();
  await expect(u.item(/東の岸壁の前を測り直したい/)).toHaveCount(0);
});

test("モックAPIの呼び出しが記録される", async ({ page }) => {
  const u = ui(page), f = form(page);
  await u.tab("記録").click();
  await u.item(/中の航路の浅い所/).click();
  await f.save.click();
  await expect(f.sub).toContainText("版 2");
  await u.detail.getByText("モックAPIの動き").click();
  const log = u.detail.locator(".apilog li");
  await expect(log.filter({ hasText: "PATCH" }).first()).toContainText("/records/r-1");
  await expect(log.filter({ hasText: "GET" }).first()).toContainText("200");
});

test("断面を引いている途中で記録を開くと、断面は引き終える。3Dを押しても、入力が消えない", async ({ page }) => {
  const u = ui(page), f = form(page);
  await waitForScene(page);
  await u.view.getByRole("button", { name: "断面を引く" }).click();
  await expect(page.getByText("断面の初めの点を")).toBeVisible();
  await u.tab("記録").click();
  await u.item(/中の航路の浅い所/).click();
  await expect(page.getByText("断面の初めの点を")).toHaveCount(0);
  await f.memo.fill("書きかけの申し送り");
  const box = (await page.locator(".view canvas").boundingBox())!;
  for (const x of [0.45, 0.55]) await page.mouse.click(box.x + box.width * x, box.y + box.height * 0.6);
  await expect(f.memo).toHaveValue("書きかけの申し送り");
});

test("書いている途中で3Dや一覧の別の物を押しても、入力が消えない。書きかけが無ければ、3Dで選べる", async ({ page }) => {
  const u = ui(page), f = form(page);
  await waitForScene(page);
  await u.item(/中の航路/).click();
  await u.detail.getByRole("button", { name: "しゅんせつ要望を作る" }).click();
  await f.memo.fill("書きかけの申し送り");
  const box = (await page.locator(".view canvas").boundingBox())!, press = () => page.mouse.click(box.x + box.width / 2, box.y + box.height * 0.6);
  await press();
  const notice = page.getByText("書きかけの記録です");
  await expect(notice).toBeVisible();
  await expect(f.memo).toHaveValue("書きかけの申し送り");
  // 3Dの上のボタン・一覧の別の行・業務の流れ・立場・「区画を見る」でも、同じように残す
  const others = [u.view.getByRole("button", { name: "断面" }), u.item(/港口の外の航路/), u.flow.getByRole("button").nth(1), u.role("漁業者"), u.detail.getByRole("button", { name: "区画を見る" })];
  for (const b of others) {
    await page.getByRole("button", { name: "知らせを閉じる" }).click();
    await b.click();
    await expect(notice).toBeVisible();
    await expect(f.memo).toHaveValue("書きかけの申し送り");
  }
  await u.view.getByRole("button", { name: "全体に戻す" }).click(); // 眺めだけを戻す
  await expect(f.memo).toHaveValue("書きかけの申し送り");
  // 閉じると下書きは残らない。もう一度作って保存すると、また3Dで選べる
  await u.detail.getByRole("button", { name: "閉じる" }).click();
  await expect(u.heading()).toHaveText("中の航路");
  await expect(notice).toHaveCount(0);
  await u.detail.getByRole("button", { name: "しゅんせつ要望を作る" }).click();
  await expect(f.memo).not.toHaveValue("書きかけの申し送り");
  await f.memo.fill("書き直した申し送り");
  await f.save.click();
  await expect(f.message).toContainText("保存しました");
  await press();
  await expect(f.memo).toHaveCount(0);
});
