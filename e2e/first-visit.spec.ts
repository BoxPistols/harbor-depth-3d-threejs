// はじめて開いた人の画面：展示会モードの大きい入口と、見る順（強調色で塗るボタンが、次の1つへ移る）
import { test, expect, ui, waitForScene } from "./fixtures";
import type { Locator, Page } from "@playwright/test";

test.use({ firstVisit: true });

const entry = (page: Page) => page.getByRole("region", { name: "展示会モードの案内" });
const start = (page: Page) => entry(page).getByRole("button", { name: /7つの場面を順に見る/ });
const small = (page: Page) => page.getByRole("button", { name: "展示会モード", exact: true });
const show = (page: Page) => page.getByRole("group", { name: "展示会モード" });
const background = (l: Locator) => l.evaluate((e) => getComputedStyle(e).backgroundColor);

/** 入口が、ほかの板や操作に重ならず、画面に収まっていること */
async function expectClear(page: Page, others: string[]) {
  const a = (await entry(page).boundingBox())!, { width, height } = page.viewportSize()!;
  expect(a.x).toBeGreaterThanOrEqual(0);
  expect(a.x + a.width).toBeLessThanOrEqual(width);
  expect(a.y + a.height).toBeLessThanOrEqual(height);
  for (const other of others) {
    const b = await page.locator(other).first().boundingBox();
    if (b) expect(a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height, other).toBe(false);
  }
  // 題は1行に収まり、切れない
  const title = await start(page).locator("b").evaluate((e) => ({ over: e.scrollWidth - e.clientWidth, height: e.clientHeight, line: parseFloat(getComputedStyle(e).lineHeight) }));
  expect(title.over).toBeLessThanOrEqual(0);
  expect(title.height).toBeLessThan(title.line * 1.5);
}

test("大きい入口が、板や操作に重ならずに出る。更新の知らせは同時に出さない", async ({ page }) => {
  await page.goto("/?fps=1");
  for (const size of [{ width: 1440, height: 900 }, { width: 1100, height: 700 }, { width: 910, height: 700 }]) {
    await page.setViewportSize(size);
    await expect(start(page)).toBeVisible();
    await expectClear(page, [".browser", ".detail", ".dock", ".tools", ".stage-top", ".stage .legend"]);
  }
  await expect(start(page)).toContainText("約1分40秒");
  await expect(small(page)).toHaveCount(0);
});

test("済んだあとの小さいボタンは、幅の狭い窓でも1行のまま、左右の板に重ならない", async ({ page }) => {
  await page.goto("/?fps=1");
  await entry(page).getByRole("button", { name: "展示会モードの案内を閉じる" }).press("Enter");
  await expect(small(page)).toBeFocused(); // 閉じるボタンは消えるので、キーボードの位置を代わりのボタンへ移す
  for (const width of [910, 960, 1024, 1440]) {
    await page.setViewportSize({ width, height: 700 });
    const [b, left, right] = await Promise.all([small(page), page.locator(".browser"), page.locator(".detail")].map((l) => l.boundingBox()));
    expect(b!.height, `${width}px幅`).toBeLessThanOrEqual(42);
    expect(b!.x, `${width}px幅`).toBeGreaterThanOrEqual(left!.x + left!.width);
    expect(b!.x + b!.width, `${width}px幅`).toBeLessThanOrEqual(right!.x);
    // 「重ねる情報」を開くと、2段目に回った小さいボタンより前に出る
    await page.getByRole("button", { name: "重ねる情報" }).click();
    const covered = await page.locator(".stage .sheet").evaluate((e) => {
      const r = e.getBoundingClientRect();
      return [0.1, 0.5, 0.9].flatMap((x) => [8, 30, 60].map((y) => document.elementFromPoint(r.left + r.width * x, r.top + y))).some((hit) => !e.contains(hit));
    });
    expect(covered, `${width}px幅の「重ねる情報」`).toBe(false);
    await page.keyboard.press("Escape");
  }
});

test("塗るのは次に押すボタン1つ：入口 → 最初に対応する区画 → 次の操作", async ({ page }) => {
  const u = ui(page);
  await page.goto("/?fps=1");
  const next = u.detail.getByRole("button", { name: /最初に対応する区画/ }).locator(".go");
  const accent = await background(start(page));
  expect(await background(next)).not.toBe(accent);
  await entry(page).getByRole("button", { name: "展示会モードの案内を閉じる" }).click();
  await expect(entry(page)).toHaveCount(0);
  await expect.poll(() => background(next)).toBe(accent);
  await expect(small(page)).toBeVisible();
  await next.click();
  await expect.poll(() => background(u.detail.getByRole("button", { name: "しゅんせつ要望を作る" }))).toBe(accent);
  // 次に開いたときは、小さいボタンだけ
  await page.reload();
  await expect(small(page)).toBeVisible();
  await expect(entry(page)).toHaveCount(0);
});

test("入口から始め、最後の場面のあとで業務の画面に戻る", async ({ page }) => {
  test.slow();
  await page.goto("/?fps=2");
  await waitForScene(page);
  await start(page).click();
  await expect(show(page)).toContainText("福田漁港");
  // 1つ目の場面で3Dに触れただけなら、入口は残る
  await page.mouse.click(700, 400);
  await expect(show(page)).toBeHidden();
  await start(page).click();
  await page.keyboard.press("Escape");
  await expect(start(page)).toBeFocused(); // キーボードの位置は、始めたボタンに戻る
  await page.keyboard.press("Enter");
  const nav = show(page).getByRole("group", { name: "場面" });
  await nav.getByRole("button", { name: /^7\. / }).click();
  await expect(show(page).locator(".cap")).toContainText("能登半島地震");
  await nav.getByRole("button", { name: "次の場面" }).click();
  await expect(show(page)).toBeHidden();
  await expect(ui(page).heading()).toHaveText("港の全体");
  await expect(entry(page)).toHaveCount(0);
  await expect(small(page)).toBeFocused();
});

test("「終わる」のボタンで終えられる", async ({ page }) => {
  await page.goto("/?fps=2");
  await waitForScene(page);
  await start(page).click();
  const end = show(page).getByRole("button", { name: "終わる" });
  expect((await end.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await end.click();
  await expect(show(page)).toBeHidden();
});

test("読み込みの途中で押しても、読み終わると始まる", async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((r) => { release = r; });
  await page.route("**/data/**", async (route) => { await held; await route.continue(); });
  await page.goto("/?fps=2");
  await start(page).click();
  await expect(page.locator(".view .veil")).toBeVisible();
  release();
  await expect(show(page)).toContainText("福田漁港", { timeout: 30_000 });
});

test("区画を選ぶ・ツアー・広く見るの間は、入口を引っ込める", async ({ page }) => {
  const u = ui(page);
  await page.goto("/?fps=2");
  await waitForScene(page);
  await u.item(/中の航路/).click();
  await expect(entry(page)).toHaveCount(0);
  await expect(small(page)).toBeVisible();
  await u.detail.getByRole("button", { name: "区画の選択をやめる" }).click();
  await expect(start(page)).toBeVisible();
  await page.getByRole("button", { name: "広く見る" }).click();
  await expect(entry(page)).toBeHidden();
  await page.getByRole("button", { name: "表示を戻す" }).click();
  await expect(start(page)).toBeVisible();
  await u.detail.getByRole("button", { name: /はじめての方へ/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: /漁港の管理者/ }).click();
  await expect(entry(page)).toHaveCount(0);
});

test.describe("更新の知らせとの順番", () => {
  test.use({ newsUnread: true });
  const notice = (page: Page) => page.getByRole("region", { name: "更新の知らせ" });
  const close = (page: Page) => entry(page).getByRole("button", { name: "展示会モードの案内を閉じる" }).click();

  test("はじめて開いた人には、その回は、画面を移っても出さない", async ({ page }) => {
    await page.goto("/?fps=1");
    await expect(start(page)).toBeVisible();
    await expect(notice(page)).toHaveCount(0);
    await close(page);
    await expect(small(page)).toBeVisible();
    await expect(notice(page)).toHaveCount(0);
    await page.getByRole("link", { name: "地震の隆起" }).click();
    await expect(page.getByRole("button", { name: /^お知らせ（新しい更新/ })).toBeVisible();
    await expect(notice(page)).toHaveCount(0);
    await page.getByRole("link", { name: "業務の画面" }).click();
    await expect(small(page)).toBeVisible();
    await expect(notice(page)).toHaveCount(0);
  });

  test("前に開いたことのある人には、入口が済んでから出す", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("harbor-news-seen", "2026-12-06-showcase"));
    await page.goto("/?fps=1");
    await expect(start(page)).toBeVisible();
    await expect(notice(page)).toHaveCount(0);
    await close(page);
    await expect(notice(page)).toContainText("更新しました");
  });
});

test.describe("港のデータを読めないとき", () => {
  test.use({ expectedErrors: [/Failed to load resource/] });

  test("入口も小さいボタンも出さず、読み直すと入口が出る", async ({ page }) => {
    await page.route("**/data/**", (r) => r.abort());
    await page.goto("/?fps=1");
    const retry = page.getByRole("button", { name: "もう一度読み込む" });
    await expect(retry).toBeVisible();
    await expect(page.getByRole("button", { name: /展示会モード/ })).toHaveCount(0);
    await page.unroute("**/data/**");
    await retry.click();
    await expect(start(page)).toBeVisible();
  });

  test("待っている間に終えられる。始めたあとに失敗しても、業務の画面に戻る", async ({ page }) => {
    let fail = () => {};
    const held = new Promise<void>((r) => { fail = r; });
    await page.route("**/data/**", async (r) => { await held; await r.abort(); });
    await page.goto("/?fps=1");
    await start(page).click();
    await expect(show(page)).toContainText("読み込みが終わると始まります");
    await expect(show(page).getByRole("button", { name: "次の場面" })).toBeDisabled();
    await page.keyboard.press("Escape");
    await expect(show(page)).toBeHidden();
    await start(page).click();
    await expect(show(page)).toBeVisible();
    fail();
    await expect(page.getByRole("button", { name: "もう一度読み込む" })).toBeVisible();
    await expect(show(page)).toBeHidden();
  });
});

test.describe("保存できないブラウザ", () => {
  test("入口は出て、閉じれば、開いている間は出ない", async ({ page }) => {
    await page.addInitScript(() => {
      Storage.prototype.getItem = () => { throw new Error("保存できない"); };
      Storage.prototype.setItem = () => { throw new Error("保存できない"); };
    });
    await page.goto("/?fps=1");
    await entry(page).getByRole("button", { name: "展示会モードの案内を閉じる" }).click();
    await expect(entry(page)).toHaveCount(0);
    await expect(small(page)).toBeVisible();
  });
});
