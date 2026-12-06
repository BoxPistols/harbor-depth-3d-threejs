// 展示会に向けた見せ方：航跡の再生と、展示会モード（自動で見どころを順に見せる）
import { test, expect, ui, waitForScene } from "./fixtures";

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
  // 区画と航跡を消すと、再生の操作も消える
  await u.view.getByRole("button", { name: "区画と航跡" }).click();
  await expect(player).toBeHidden();
});

test("展示会モード：見どころの説明が順に替わり、画面に触れると操作に戻る", async ({ page }) => {
  const u = ui(page);
  await page.goto("/");
  await waitForScene(page);
  await u.view.getByRole("button", { name: "展示会モード" }).click();
  const show = page.getByRole("status", { name: "展示会モード" });
  await expect(show).toContainText("測深のスキャン");
  // 次の場面（航跡の重なり）へ自動で進む
  await expect(show).toContainText("協力漁船の航跡の重なり", { timeout: 25_000 });
  // 画面に触れたら終わり、ふだんの表示（必要水深との差・現在）に戻る
  await page.mouse.click(700, 500);
  await expect(show).toBeHidden();
  await expect(u.view.getByRole("button", { name: "必要水深との差" })).toHaveAttribute("aria-pressed", "true");
  await expect(u.view.getByRole("button", { name: "現在" })).toHaveAttribute("aria-pressed", "true");
});

test("展示会モード：区画を選んだ場面で終えても、全体の表示に戻る", async ({ page }) => {
  const u = ui(page);
  await page.goto("/");
  await waitForScene(page);
  await u.view.getByRole("button", { name: "展示会モード" }).click();
  const show = page.getByRole("status", { name: "展示会モード" });
  // 5つ目の場面で、いちばん急ぐ区画を選ぶ
  await show.getByRole("button", { name: /^5\. / }).click();
  await expect(show).toContainText("必要水深との差");
  // 展示会モードの間は詳細パネルを隠しているので、隠れた見出しを見る
  await expect(page.getByRole("complementary", { name: "詳細", includeHidden: true }).getByRole("heading", { level: 2, includeHidden: true }).first()).toHaveText("東側の通り道");
  await page.keyboard.press("Escape");
  await expect(show).toBeHidden();
  await expect(u.heading()).toHaveText("港の全体");
});

test("展示会モード：サウンドをONにしても続き、最初の場面から音が鳴る", async ({ page }) => {
  test.setTimeout(60_000);
  // 鳴らした音の数を数える（音そのものは聞けないので、音を作った回数で確かめる）
  await page.addInitScript(() => {
    const w = window as unknown as { __tones: number };
    w.__tones = 0;
    const orig = AudioContext.prototype.createOscillator;
    AudioContext.prototype.createOscillator = function () { w.__tones++; return orig.call(this); };
  });
  const u = ui(page);
  await page.goto("/");
  await waitForScene(page);
  await u.view.getByRole("button", { name: "展示会モード" }).click();
  const show = page.getByRole("status", { name: "展示会モード" });
  const sound = show.getByRole("button", { name: "サウンド" });
  await expect(sound).toHaveAttribute("aria-pressed", "false");
  await sound.click();
  await expect(sound).toHaveAttribute("aria-pressed", "true");
  await expect(sound).toContainText("ON");
  await expect(show).toBeVisible();
  // 拍は最初の場面から刻む
  await expect.poll(() => page.evaluate(() => (window as unknown as { __tones: number }).__tones), { timeout: 15_000 }).toBeGreaterThan(5);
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
  const show = page.getByRole("status", { name: "展示会モード" });
  const nav = show.getByRole("group", { name: "場面" });
  const cap = show.locator(".cap");
  await expect(cap).toHaveText("測深のスキャン");
  // 番号で4つ目の場面へ飛ぶ。途中の場面を通らなくても、その場面の表示（航跡の再生）になる
  await nav.getByRole("button", { name: /^4\. / }).click();
  await expect(cap).toHaveText("協力漁船の航跡");
  await expect(nav.getByRole("button", { name: /^4\. / })).toHaveAttribute("aria-current", "step");
  // 展示会モードの間は操作のパネルを隠しているので、隠れた要素も含めて状態を見る
  await expect(u.view.getByRole("group", { name: "航跡の再生", includeHidden: true }).getByRole("button", { includeHidden: true })).toHaveAttribute("aria-pressed", "true");
  // 一時停止すると、場面の長さが過ぎても進まない
  await nav.getByRole("button", { name: "一時停止" }).click();
  await expect(nav.getByRole("button", { name: "自動で進める" })).toHaveAttribute("aria-pressed", "true");
  await nav.getByRole("button", { name: "前の場面" }).click();
  await expect(cap).toHaveText("港の海底地形");
  // 5つ目の場面は必要水深との差から始まり、同じ場面の途中で3年後の見込みに替わる。一時停止の間も替わり、次の場面へは進まない
  await nav.getByRole("button", { name: /^5\. / }).click();
  await expect(cap).toHaveText("必要水深との差");
  await expect(u.view.getByRole("button", { name: "必要水深との差", exact: true, includeHidden: true })).toHaveAttribute("aria-pressed", "true");
  await expect(u.view.getByRole("button", { name: "現在", exact: true, includeHidden: true })).toHaveAttribute("aria-pressed", "true");
  await expect(cap).toHaveText("3年後の水深の見込み", { timeout: 10_000 });
  await expect(u.view.getByRole("button", { name: "3年後", exact: true, includeHidden: true })).toHaveAttribute("aria-pressed", "true");
  await page.waitForTimeout(9000);
  await expect(cap).toHaveText("3年後の水深の見込み");
  // キー：→で次、1で最初、Tabでは終わらない
  await page.keyboard.press("ArrowRight");
  await expect(cap).toHaveText("水中からの視点");
  await page.keyboard.press("1");
  await expect(cap).toHaveText("測深のスキャン");
  await page.keyboard.press("Tab");
  await expect(show).toBeVisible();
  // Escで終える
  await page.keyboard.press("Escape");
  await expect(show).toBeHidden();
});

test.describe("ブース用の画面（#/showcase）", () => {
  test("初回の案内を出さず、開くとすぐ展示会モードになる", async ({ page }) => {
    await page.goto("/#/showcase");
    // 最初の場面（測深のスキャン）は区画の名前のラベルを出さないので、3Dの表示を待つ
    await expect(page.locator(".view canvas")).toBeVisible();
    await expect(page.getByRole("status", { name: "展示会モード" })).toContainText("測深のスキャン");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });
});
