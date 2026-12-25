// 展示会に向けた見せ方：航跡の再生と、展示会モード（自動で見どころを順に見せる）。大きい入口は first-visit.spec.ts
import { test, expect, ui, waitForScene, listen } from "./fixtures";
import { SCORE } from "../src/lib/harbor-sound";

test.beforeEach(() => { test.slow(); });

test("航跡を再生すると、再生位置が進み、つまみで位置を決めると止まる", async ({ page }) => {
  const u = ui(page);
  await page.goto("/");
  await waitForScene(page);
  const player = u.view.getByRole("group", { name: "航跡の再生" });
  const play = player.getByRole("button");
  const pos = player.getByRole("slider", { name: "航跡の再生位置" });
  // いつもは航海の終わり（全部の航跡）を出している
  await expect(pos).toHaveValue("100");
  await play.click();
  await expect(play).toHaveAttribute("aria-pressed", "true");
  await expect(play).toHaveText("一時停止");
  // 最初から再生し、少しずつ進む
  await expect.poll(async () => Number(await pos.inputValue()), { timeout: 15_000 }).toBeGreaterThan(0);
  await pos.fill("40");
  await expect(play).toHaveAttribute("aria-pressed", "false");
  await expect(play).toHaveText("航跡を再生");
  await expect(pos).toHaveValue("40");
  // 航跡を消すと、再生の操作も消える
  await u.view.getByRole("button", { name: "重ねる情報" }).click();
  await u.view.getByRole("checkbox", { name: "漁船の航跡" }).uncheck();
  await expect(player).toBeHidden();
});

test("展示会モード：見どころの説明が順に替わり、画面に触れると操作に戻る", async ({ page }) => {
  const u = ui(page);
  await page.goto("/");
  await waitForScene(page);
  await u.view.getByRole("button", { name: "展示会モード" }).click();
  const show = page.getByRole("group", { name: "展示会モード" });
  await expect(show).toContainText("福田漁港");
  // 次の場面（航跡の重なり）へ自動で進む
  await expect(show).toContainText("協力漁船の航跡", { timeout: 25_000 });
  // 画面に触れたら終わり、始める前の表示（実際の見た目・現在）に戻る
  await page.mouse.click(700, 500);
  await expect(show).toBeHidden();
  await expect(u.view.getByRole("button", { name: "実際の見た目" })).toHaveAttribute("aria-pressed", "true");
  await expect(u.view.getByRole("group", { name: "いつの見込みか" }).locator("output")).toHaveText("現在");
});

test("展示会モード：下の帯の「出典」は、終わるのと同時に1回で開く", async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 700 }); // 帯の中身が、終える前と後で同じ場所にある幅
  await page.goto("/?fps=2");
  await waitForScene(page);
  await ui(page).view.getByRole("button", { name: "展示会モード" }).click();
  await expect(page.getByRole("group", { name: "展示会モード" })).toBeVisible();
  await page.getByRole("button", { name: /出典/ }).click();
  await expect(page.getByRole("group", { name: "展示会モード" })).toBeHidden();
  await expect(page.getByRole("dialog")).toBeVisible();
});

test("展示会モード：区画を選んだ場面で終えても、全体の表示に戻る", async ({ page }) => {
  const u = ui(page);
  await page.goto("/");
  await waitForScene(page);
  await u.view.getByRole("button", { name: "展示会モード" }).click();
  const show = page.getByRole("group", { name: "展示会モード" });
  // 5つ目の場面で、いちばん急ぐ区画を選ぶ
  await show.getByRole("button", { name: /^5\. / }).click();
  await expect(show).toContainText("しゅんせつの計画");
  await expect(page.locator(".zlabel.is-selected")).toContainText("中の航路");
  await page.keyboard.press("Escape");
  await expect(show).toBeHidden();
  await expect(u.heading()).toHaveText("港の全体");
});

test("展示会モード：サウンドをONにしても続き、最初の場面から音が鳴る", async ({ page }) => {
  test.setTimeout(60_000);
  const { chord } = await listen(page);
  const u = ui(page);
  await page.goto("/");
  await waitForScene(page);
  await u.view.getByRole("button", { name: "展示会モード" }).click();
  const show = page.getByRole("group", { name: "展示会モード" });
  const sound = show.getByRole("button", { name: "サウンド" });
  await expect(sound).toHaveAttribute("aria-pressed", "false");
  await sound.click();
  await expect(sound).toHaveAttribute("aria-pressed", "true");
  await expect(sound).toContainText("ON");
  await expect(show).toBeVisible();
  // 最初の場面の和音が鳴る
  await expect.poll(chord, { timeout: 15_000 }).toEqual(SCORE.harbor.chords[0].slice(1));
  // 場面を移ると、その場面の和音が新しく始まる
  await show.getByRole("group", { name: "場面" }).getByRole("button", { name: /^3\. / }).click();
  await expect.poll(chord, { timeout: 5_000 }).toEqual(SCORE.underwater.chords[0].slice(1));
  // 画面に触れて抜けると音は止まり、次に始めたときはOFFから始まる
  // （音のボタンにフォーカスがあるとキーは見張りに届かないので、3Dに触れて抜ける）
  const box = (await page.locator(".view canvas").boundingBox())!;
  await page.mouse.click(box.x + 20, box.y + box.height - 20);
  await expect(show).toBeHidden();
  await u.view.getByRole("button", { name: "展示会モード" }).click();
  await expect(show.getByRole("button", { name: "サウンド" })).toHaveAttribute("aria-pressed", "false");
});

test("展示会モード：番号・前後・キーで場面を選べ、一時停止でき、パネルの操作では終わらない", async ({ page }) => {
  const u = ui(page);
  await page.goto("/");
  await waitForScene(page);
  await u.view.getByRole("button", { name: "展示会モード" }).click();
  const show = page.getByRole("group", { name: "展示会モード" });
  const nav = show.getByRole("group", { name: "場面" });
  const cap = show.locator(".cap");
  await expect(cap).toHaveText("福田漁港");
  // 番号で4つ目の場面へ飛ぶ。途中の場面を通らなくても、その場面の表示になる
  await nav.getByRole("button", { name: /^4\. / }).click();
  await expect(cap).toHaveText("必要水深との差");
  await expect(nav.getByRole("button", { name: /^4\. / })).toHaveAttribute("aria-current", "step");
  // 一時停止すると、場面の長さが過ぎても次へ進まない。同じ場面の中の切り替え（3年後の見込み）は進む
  await nav.getByRole("button", { name: "一時停止" }).click();
  await expect(nav.getByRole("button", { name: "自動で進める" })).toHaveAttribute("aria-pressed", "true");
  await expect(cap).toHaveText("3年後の見込み", { timeout: 15_000 });
  await page.waitForTimeout(9000);
  await expect(cap).toHaveText("3年後の見込み");
  await nav.getByRole("button", { name: "前の場面" }).click();
  await expect(cap).toHaveText("水の下の海底");
  // キー：→で次、1で最初、Tabでは終わらない
  await page.keyboard.press("ArrowRight");
  await expect(cap).toHaveText("必要水深との差");
  await page.keyboard.press("1");
  await expect(cap).toHaveText("福田漁港");
  await page.keyboard.press("Tab");
  await expect(show).toBeVisible();
  // 3Dにキーボードの位置が残っていても、Enterで裏の業務の画面の区画を選ばない
  await page.locator(".view canvas").focus();
  await expect(page.locator(".view .aim")).toBeHidden();
  await page.keyboard.press("Enter");
  await expect(show).toBeVisible();
  // Escで終える
  await page.keyboard.press("Escape");
  await expect(show).toBeHidden();
  await expect(u.heading()).toHaveText("港の全体");
});

for (const [width, height] of [[390, 664], [750, 342]]) {
  test.describe(`携帯の大きさ（${width}×${height}）`, () => {
    test.use({ viewport: { width, height }, hasTouch: true, isMobile: true });
    test("場面の線を指で押せる幅があり、説明の板に触れても終わらず、キーの説明を出さない", async ({ page }) => {
      await page.goto("/#/showcase");
      const show = page.getByRole("group", { name: "展示会モード" });
      await expect(page.locator(".view .veil")).toHaveCount(0, { timeout: 30_000 });
      for (const b of await show.locator(".num").all()) expect((await b.boundingBox())!.width).toBeGreaterThanOrEqual(20);
      await expect(show).not.toContainText("Esc");
      await show.locator(".csub").tap();
      await show.getByRole("button", { name: /^3\. / }).tap();
      await expect(show.locator(".cap")).toHaveText("水の下の海底");
      await page.touchscreen.tap(width / 2, 60);
      await expect(show).toBeHidden();
    });
  });
}

test.describe("ブース用の画面（#/showcase）", () => {
  test("初回の案内を出さず、開くとすぐ展示会モードになる", async ({ page }) => {
    await page.goto("/#/showcase");
    // 最初の場面（福田漁港）は区画の名前のラベルを出さないので、3Dの表示を待つ
    await expect(page.locator(".view canvas")).toBeVisible();
    await expect(page.getByRole("group", { name: "展示会モード" })).toContainText("福田漁港");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    // 業務の画面から始めたときと違い、最後の場面のあとは最初に戻って続ける
    await expect(page.locator(".view .veil")).toHaveCount(0, { timeout: 30_000 });
    const show = page.getByRole("group", { name: "展示会モード" });
    await show.getByRole("button", { name: /^7\. / }).click();
    await expect(show.locator(".cap")).toContainText("能登半島地震");
    await show.getByRole("button", { name: "次の場面" }).click();
    await expect(show.locator(".cap")).toHaveText("福田漁港");
  });
});
