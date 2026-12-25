// 潜る画面（#/dive）：見出しから開き、ポイントを選んで潜り、キーで泳ぎ、業務の画面へ戻る
import { test, expect, listen } from "./fixtures";
import { SCORE } from "../src/lib/harbor-sound";
import type { Page } from "@playwright/test";

test.beforeEach(() => { test.slow(); });

/** 計器の値（名前がちょうど一致する行） */
const gauge = (page: Page, name: string) => page.locator(".dive-gauges div", { has: page.locator("dt", { hasText: new RegExp(`^${name}$`) }) }).locator("dd");
const meters = async (page: Page, name: string) => parseFloat((await gauge(page, name).innerText()).replace("m", ""));
const sites = (page: Page) => page.getByRole("dialog", { name: "潜るポイントを選ぶ" });
/** 潜水時間（秒） */
const seconds = async (page: Page) => { const [m, s] = (await gauge(page, "潜水時間").innerText()).split(":").map(Number); return m * 60 + s; };

test("見出しの「潜る」から開き、ポイントを選ぶと計器が出て、キーで浮上・潜降と見回しができる", async ({ page }) => {
  await page.goto("/?fps=2");
  await page.getByRole("navigation", { name: "画面" }).getByRole("link", { name: "潜る" }).click();
  await expect(page).toHaveURL(/#\/dive/);
  await expect(page).toHaveTitle("潜る：沖の防波堤のすそ｜港の水深管理");

  // 開くと、まずポイントを選ぶ
  await expect(sites(page).getByRole("region", { name: "福田漁港（実測の海底）" }).getByRole("listitem")).toHaveCount(5);
  await expect(sites(page).getByRole("region", { name: "スキューバダイビング（架空の海）" }).getByRole("listitem")).toHaveCount(2);
  // 一覧は透かしてあり、後ろの海を隠しきらない
  const [box, view] = [await sites(page).boundingBox(), page.viewportSize()!];
  expect((box!.width * box!.height) / (view.width * view.height)).toBeLessThan(0.5);
  await sites(page).getByRole("button", { name: /南の漁場の砂地/ }).click();
  await expect(sites(page)).toBeHidden();
  await expect(page.getByRole("button", { name: /ポイント/ })).toContainText("南の漁場の砂地");

  // 計器は、泳ぐ人の位置の値を出す（南の漁場の砂地は深い）
  await expect(gauge(page, "水深")).toHaveText(/^\d+\.\dm$/);
  const start = await meters(page, "水深");
  expect(start).toBeGreaterThan(6);
  // 最大水深は、潜り始めの深さから数える
  expect(await meters(page, "最大水深")).toBeGreaterThanOrEqual(start - 0.05);
  await expect(gauge(page, "現在地")).toHaveText("外海");
  expect(await meters(page, "海底まで")).toBeGreaterThan(0.5);

  // Spaceで浮上すると水深が減り、海底までの距離が増える
  await page.keyboard.down("Space");
  await expect.poll(() => meters(page, "水深"), { timeout: 20_000 }).toBeLessThan(start - 1);
  await page.keyboard.up("Space");
  expect(await meters(page, "海底まで")).toBeGreaterThan(2.5);
  // 最大水深は、浮上しても潜り始めの値を覚えている
  expect(await meters(page, "最大水深")).toBeGreaterThanOrEqual(start - 0.05);

  // Shiftで潜降すると、また深くなる
  const shallow = await meters(page, "水深");
  await page.keyboard.down("ShiftLeft");
  await expect.poll(() => meters(page, "水深"), { timeout: 20_000 }).toBeGreaterThan(shallow + 0.5);
  await page.keyboard.up("ShiftLeft");

  // 矢印キーで見回すと、方位計が回る
  const compass = page.getByRole("img", { name: /^方位計/ });
  await expect(compass).toHaveAccessibleName(/（320度）/);
  await page.keyboard.down("ArrowRight");
  await expect(compass).not.toHaveAccessibleName(/（320度）/, { timeout: 20_000 });
  await page.keyboard.up("ArrowRight");
});

test("ポイントを変えると場所と時間が変わり、「戻る」で業務の画面へ戻る", async ({ page }) => {
  await page.goto("/?fps=2#/dive");
  await sites(page).getByRole("button", { name: /沖の防波堤のすそ/ }).click();
  await expect(gauge(page, "現在地")).toHaveText("外海");

  // 港の中のポイントへ移ると、場所の呼び名が変わり、時間を数え直す
  await page.getByRole("button", { name: /ポイント/ }).click();
  await sites(page).getByRole("button", { name: /荷さばき所の前/ }).click();
  await expect(gauge(page, "現在地")).toHaveText("港の中");
  await expect(gauge(page, "潜水時間")).toHaveText(/^0:0\d$/);
  expect(await meters(page, "水深")).toBeLessThan(6);

  // ダイアログは、選ばずに閉じられる。開いている間は、潜水時間を進めない
  await page.getByRole("button", { name: /ポイント/ }).click();
  await expect(sites(page)).toBeVisible();
  await page.waitForTimeout(1000); // 重い環境では計器の表示が遅れて届くので、落ち着いてから読む
  const opened = await seconds(page);
  await page.waitForTimeout(2500);
  await page.keyboard.press("Escape");
  await expect(sites(page)).toBeHidden();
  expect(await seconds(page)).toBeLessThanOrEqual(opened + 1);
  await expect(gauge(page, "現在地")).toHaveText("港の中");

  await page.getByRole("link", { name: "戻る" }).click();
  await expect(page).toHaveTitle("港の水深管理");
  await expect(page.getByRole("banner")).toBeVisible();
});

test("区画の詳細の「ここから潜る」から潜れる", async ({ page }) => {
  await page.goto("/?fps=2");
  // 区画から潜ると、ポイントを選ばずに、その区画の中心から潜り始める
  await page.getByRole("complementary", { name: "対象物の一覧" }).getByRole("button", { name: /東の岸壁の前/ }).click();
  await page.getByRole("complementary", { name: "詳細" }).getByRole("link", { name: "ここから潜る" }).click();
  await expect(page).toHaveURL(/#\/dive\/z-east$/);
  await expect(sites(page)).toBeHidden();
  await expect(page.getByRole("button", { name: /ポイント/ })).toContainText("東の岸壁の前");
  await expect(gauge(page, "現在地")).toHaveText("港の中");
});

test("見出しの「潜る」にマウスを乗せると、3Dの小窓で中を見せる", async ({ page }) => {
  await page.goto("/?fps=2");
  const tab = page.getByRole("navigation", { name: "画面" }).getByRole("link", { name: "潜る" });
  await tab.hover();
  const preview = page.getByRole("tooltip");
  await expect(preview).toContainText("港の海に潜る");
  await expect(preview.locator("canvas")).toBeVisible();
  await expect(tab).toHaveAttribute("aria-describedby", "dive-preview");
  // 離れると消え、業務の画面のキー操作はそのまま使える
  await page.mouse.move(700, 600);
  await expect(preview).toHaveCount(0);
});

for (const { name, place, href } of [
  { name: "青の洞窟", place: "青の洞窟（架空の海）・洞窟の中", href: /#\/dive\?sea=blue-cave$/ },
  { name: "南国の海", place: "南国の海（架空の海）・砂地", href: /#\/dive\?sea=tropical$/ },
]) {
  test(`架空の海「${name}」を選んで泳げる。架空の海だと分かり、計器は泳いだ分だけ動く`, async ({ page }) => {
    // ソフトウェア描画では重いので、画面を小さくする
    await page.setViewportSize({ width: 800, height: 500 });
    await page.goto("/?fps=2#/dive");
    await sites(page).getByRole("button", { name: new RegExp(name) }).click();
    await expect(sites(page)).toBeHidden();
    await expect(page).toHaveURL(href);
    await expect(gauge(page, "現在地")).toHaveText(place, { timeout: 60_000 });

    const start = await meters(page, "水深"), below = await meters(page, "海底まで");
    expect(start).toBeGreaterThan(3);
    await page.keyboard.down("Space");
    await expect.poll(() => meters(page, "水深"), { timeout: 30_000 }).toBeLessThan(start - 1);
    await page.keyboard.up("Space");
    expect(await meters(page, "海底まで")).toBeGreaterThan(below + 0.5);
    expect(await meters(page, "最大水深")).toBeGreaterThanOrEqual(start - 0.05);

    // 流れに乗ると、何も押さなくても進む。自分で泳ぎ始めると終わる
    const drift = page.getByRole("button", { name: "流れに乗る" });
    await drift.click();
    await expect(drift).toHaveAttribute("aria-pressed", "true");
    const from = await gauge(page, "海底まで").innerText();
    await expect(gauge(page, "海底まで")).not.toHaveText(from, { timeout: 30_000 });
    await page.keyboard.press("KeyW", { delay: 300 });
    await expect(drift).toHaveAttribute("aria-pressed", "false");

    // 福田漁港へ戻ると、実測の海の呼び名に変わり、「流れに乗る」は出ない
    await page.getByRole("button", { name: /ポイント/ }).click();
    await sites(page).getByRole("button", { name: /南の漁場の砂地/ }).click();
    await expect(gauge(page, "現在地")).toHaveText("外海", { timeout: 60_000 });
    await expect(drift).toHaveCount(0);
    await page.getByRole("link", { name: "戻る" }).click();
    await expect(page).toHaveTitle("港の水深管理");
  });
}

test("架空の海はURLで直接開け、福田漁港のデータを読まない", async ({ page }) => {
  const asked: string[] = [];
  page.on("request", (r) => { if (r.url().includes("/data/")) asked.push(r.url()); });
  await page.goto("/?fps=2#/dive?sea=blue-cave");
  await expect(page.getByRole("status")).toContainText("青の洞窟（架空の海）を用意しています");
  await expect(gauge(page, "現在地")).toHaveText(/青の洞窟（架空の海）/, { timeout: 60_000 });
  await expect(sites(page)).toBeHidden();
  expect(asked).toEqual([]);
});

test("動きを減らす設定では、自動で進む「流れに乗る」を出さない", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/?fps=2#/dive?sea=tropical");
  await expect(gauge(page, "現在地")).toHaveText(/南国の海（架空の海）/, { timeout: 60_000 });
  await expect(page.getByRole("button", { name: "流れに乗る" })).toHaveCount(0);
});

for (const [width, height] of [[390, 844], [844, 390]]) {
  test.describe(`携帯の大きさ（${width}×${height}）`, () => {
    test.use({ viewport: { width, height }, hasTouch: true, isMobile: true });
    test("架空の海を指で操作でき、ページはスクロールせず、一覧の後ろに海が残る", async ({ page }) => {
      await page.goto("/?fps=2#/dive");
      const box = (await sites(page).boundingBox())!;
      // 一覧は画面の6割までで、残りに海が見える。長い分は、一覧の中でスクロールする
      expect((box.width * box.height) / (width * height)).toBeLessThanOrEqual(0.6);
      // 架空の海の名前まで、スクロールせずに見える
      for (const name of ["青の洞窟", "南国の海"]) await expect(sites(page).locator("b", { hasText: name })).toBeInViewport({ ratio: 1 });
      const item = sites(page).getByRole("button", { name: /南国の海/ });
      await item.scrollIntoViewIfNeeded();
      await item.tap();
      await expect(gauge(page, "現在地")).toHaveText(/南国の海（架空の海）/, { timeout: 60_000 });

      const still = () => page.evaluate(() => [document.scrollingElement!.scrollTop, document.scrollingElement!.scrollHeight <= window.innerHeight, document.scrollingElement!.scrollWidth <= window.innerWidth]);
      expect(await still()).toEqual([0, true, true]);
      // 操作の部品どうしと計器が、重ならない
      const parts = [".dive-gauges", ".dive-stick", ".dive-rise", ".dive-drift", ".compass", ".dive-sound", ...[1, 2, 3].map((n) => `.dive-top > .btn:nth-child(${n})`)];
      const boxes = await Promise.all(parts.map(async (s) => (await page.locator(s).first().boundingBox())!));
      boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b, k) => {
        const apart = a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
        expect(apart, `${parts[i]}と${parts[i + 1 + k]}`).toBe(true);
      }));

      // 浮上のボタンを押し続けると、浅くなる
      const start = await meters(page, "水深"), up = page.getByRole("button", { name: "浮上" });
      await up.dispatchEvent("pointerdown", { pointerId: 1 });
      await expect.poll(() => meters(page, "水深"), { timeout: 30_000 }).toBeLessThan(start - 0.5);
      await up.dispatchEvent("pointerup", { pointerId: 1 });
      expect(await still()).toEqual([0, true, true]);

      // スティックを倒している間に別の指が触れて離れても、泳ぎ続ける
      const stick = page.locator(".dive-stick"), knob = stick.locator("span"), s = (await stick.boundingBox())!;
      const touch = (id: number, dx: number, dy: number) => ({ pointerId: id, pointerType: "touch", bubbles: true, clientX: s.x + s.width / 2 + dx, clientY: s.y + s.height / 2 + dy });
      await stick.dispatchEvent("pointerdown", touch(21, 0, -30));
      const tilt = await knob.evaluate((e) => (e as HTMLElement).style.transform);
      await stick.dispatchEvent("pointerdown", touch(22, 30, 20));
      await stick.dispatchEvent("pointerup", touch(22, 30, 20));
      expect(await knob.evaluate((e) => (e as HTMLElement).style.transform)).toBe(tilt);
      await stick.dispatchEvent("pointerup", touch(21, 0, -30));
      expect(await knob.evaluate((e) => (e as HTMLElement).style.transform)).toBe("");

      // 画面が低い横向き（小さめの携帯や、ブラウザのバーが出ているとき）でも、サウンドと浮上は重ならない
      await page.setViewportSize({ width: 692, height: 280 });
      const [sound, rise] = await Promise.all([".dive-sound", ".dive-rise"].map(async (s) => (await page.locator(s).boundingBox())!));
      expect(sound.y + sound.height <= rise.y || sound.x + sound.width <= rise.x).toBe(true);
    });
  });
}

test.describe("別の海を用意できなかったとき", () => {
  test.use({ expectedErrors: [/Failed to load resource/] });
  test("用意できなかった海の名前を出し、前の海へ戻って泳ぎ続けられる", async ({ page }) => {
    await page.route(/\/reef-[^/]*\.js$/, (r) => r.abort());
    await page.goto("/?fps=2#/dive");
    await sites(page).getByRole("button", { name: /南の漁場の砂地/ }).click();
    await expect(gauge(page, "現在地")).toHaveText("外海", { timeout: 60_000 });
    await page.getByRole("button", { name: /ポイント/ }).click();
    await sites(page).getByRole("button", { name: /南国の海/ }).click();
    await expect(page.getByRole("alert")).toContainText("南国の海（架空の海）を用意できませんでした", { timeout: 30_000 });
    await expect(page.getByRole("button", { name: /ポイント/ })).toContainText("南の漁場の砂地");
    await expect(page.locator(".dive canvas")).toHaveAccessibleName(/^水中の港の3D表示/);
    // 知らせを閉じると、前の海の計器に戻る。一覧で示す「今いる所」も、URLも、前の海のまま
    await page.getByRole("button", { name: "「南の漁場の砂地」へ戻る" }).click();
    await expect(page.getByRole("alert")).toHaveCount(0);
    await expect(page.locator(".dive canvas")).toBeFocused();
    await expect(gauge(page, "現在地")).toHaveText("外海");
    await expect(page).not.toHaveURL(/sea=/);
    await page.getByRole("button", { name: /ポイント/ }).click();
    await expect(sites(page).locator('[aria-current="true"]')).toContainText("南の漁場の砂地");
  });

  test("読み直している間に別の所を選ぶと、そちらを出したままにする", async ({ page }) => {
    await page.route(/\/reef-[^/]*\.js$/, (r) => r.abort());
    // 読み直す前の、新しい版が出ていないかの確かめを遅らせる
    let asked = 0;
    await page.route((u) => u.pathname === "/", async (r) => {
      if (r.request().resourceType() === "fetch") { asked++; await new Promise((done) => setTimeout(done, 2500)); }
      await r.continue();
    });
    await page.goto("/?fps=2#/dive?sea=tropical");
    await page.getByRole("button", { name: "もう一度読み込む" }).click({ timeout: 30_000 });
    await expect(page.getByRole("status")).toContainText("南国の海（架空の海）を用意しています");
    await page.getByRole("button", { name: /ポイント/ }).click();
    await sites(page).getByRole("button", { name: /南の漁場の砂地/ }).click();
    await expect(gauge(page, "現在地")).toHaveText("外海", { timeout: 60_000 });
    await page.waitForTimeout(3000);
    expect(asked).toBe(1);
    await expect(gauge(page, "現在地")).toHaveText("外海");
    await expect(page).not.toHaveURL(/sea=/);
  });
});

test("「サウンド」はOFFから始まり、押すと曲と息の音が鳴る。海を変えても続き、「戻る」と止まる", async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 500 });
  const { chord, breaths, states } = await listen(page);
  await page.goto("/?fps=2#/dive/z-east");
  await expect(gauge(page, "現在地")).toHaveText("港の中", { timeout: 60_000 });
  const sound = page.getByRole("button", { name: "サウンド" });
  await expect(sound).toHaveAttribute("aria-pressed", "false");
  await expect(sound).toContainText("OFF");
  expect(await states()).toEqual([]);

  await sound.click();
  await expect(sound).toHaveAttribute("aria-pressed", "true");
  await expect(sound).toContainText("ON");
  // 最初の和音と、画面の泡に合わせた息の音が鳴る
  await expect.poll(chord, { timeout: 15_000 }).toEqual(SCORE["dive-harbor"].chords[0].slice(1));
  await expect.poll(breaths, { timeout: 30_000 }).toBeGreaterThanOrEqual(1);
  // マウスで押したあとは入力が3Dに戻る。続けて浮上のSpaceを押しても、サウンドは切れない
  await expect(page.locator(".dive canvas")).toBeFocused();
  await page.keyboard.press("Space");
  await expect(sound).toHaveAttribute("aria-pressed", "true");

  // 別の海を選ぶと、ONのまま、その海の和音が始まる
  await page.getByRole("button", { name: /ポイント/ }).click();
  await sites(page).getByRole("button", { name: /南国の海/ }).click();
  await expect.poll(chord, { timeout: 5_000 }).toEqual(SCORE["dive-reef"].chords[0].slice(1));
  await expect(gauge(page, "現在地")).toHaveText(/南国の海/, { timeout: 60_000 });
  await expect(sound).toHaveAttribute("aria-pressed", "true");
  expect(await states()).toEqual(["running"]);

  // 業務の画面へ戻ると、音は残らない
  await page.getByRole("link", { name: "戻る" }).click();
  await expect(page).toHaveTitle("港の水深管理");
  await expect.poll(states).toEqual(["closed"]);
});

test("架空の海を用意している間に福田漁港のポイントを選び直しても、選んだ海で泳げる", async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 500 });
  // コードを読んでいる間に選び直したことにするため、青の洞窟のコードだけを遅らせる
  await page.route(/\/cave-[^/]*\.js$/, async (r) => { await new Promise((done) => setTimeout(done, 1500)); await r.continue(); });
  await page.goto("/?fps=2#/dive?sea=blue-cave");
  await expect(page.getByRole("status")).toContainText("青の洞窟（架空の海）を用意しています");
  await page.getByRole("button", { name: /ポイント/ }).click();
  await sites(page).getByRole("button", { name: /南の漁場の砂地/ }).click();
  await expect(gauge(page, "現在地")).toHaveText("外海", { timeout: 60_000 });
  await page.waitForTimeout(2500); // 遅れて届いた洞窟のコードが、今の海を上書きしないこと
  await expect(gauge(page, "現在地")).toHaveText("外海");
  expect(page.workers()).toHaveLength(0);
});
