// 携帯の大きさ：ページをスクロールさせず、3Dを見たまま、区画の確認から記録の保存まで進められる
import type { Page } from "@playwright/test";
import { test, expect, ui, waitForScene } from "./fixtures";

/** ページがスクロールしないこと（縦にも横にも、はみ出す所がない） */
async function expectNoScroll(page: Page) {
  const over = await page.evaluate(() => {
    const d = document.documentElement;
    window.scrollTo(0, 400);
    return { x: d.scrollWidth - d.clientWidth, y: d.scrollHeight - d.clientHeight, moved: window.scrollY };
  });
  expect(over).toEqual({ x: 0, y: 0, moved: 0 });
}
const board = (page: Page) => page.locator(".board");
const grip = (page: Page) => page.getByRole("button", { name: /^板の高さを変える/ });
/** 板の高さが落ち着くまで待って、その上に残っている3Dの高さを返す */
async function viewAbove(page: Page) {
  await expect.poll(() => board(page).evaluate((el) => el.getAnimations().length)).toBe(0);
  const [v, b] = await Promise.all([page.locator(".view canvas").boundingBox(), board(page).boundingBox()]);
  expect(v!.height).toBe(page.viewportSize()!.height); // 3Dは画面いっぱいに敷いたまま
  return b!.y;
}

/** 3Dの上に重なるもの（見出し・板・操作）のうち、その部品に掛かっているもの。画面の外へ出ているときも知らせる */
const coveredBy = (page: Page, target: string) => page.locator(target).first().evaluate((el) => {
  const r = el.getBoundingClientRect(), hit = [".bar-group", ".board", ".looks", ".legend", ".tools", ".dock"].filter((q) => {
    const p = document.querySelector(q);
    if (!p || p.contains(el)) return false;
    const l = p.getBoundingClientRect();
    return l.width > 0 && l.left < r.right && r.left < l.right && l.top < r.bottom && r.top < l.bottom;
  });
  if (!r.width || r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight) hit.push("画面の外");
  return hit;
});

/** 指でなぞる。mouse では、端末がスクロールとして受け取ってしまう不具合に気づけない */
async function swipe(page: Page, x: number, from: number, to: number) {
  const cdp = await page.context().newCDPSession(page), at = (y: number) => [{ x, y }];
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at(from) });
  for (let i = 1; i <= 8; i++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: at(from + (to - from) * (i / 8)) });
  await page.waitForTimeout(150); // 止めてから離す
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await cdp.detach();
}

test("業務の画面：ページは動かさず、3Dを見たまま主な流れを進められる", async ({ page }) => {
  const u = ui(page);
  await page.goto("/");
  await waitForScene(page);
  await expectNoScroll(page);
  expect(await viewAbove(page)).toBeGreaterThan(300);
  await u.item(/中の航路/).click();
  await expect(u.heading()).toHaveText("中の航路");
  await expect(u.browser).toBeHidden(); // 一覧の代わりに詳細を出す
  await expectNoScroll(page);
  expect(await viewAbove(page)).toBeGreaterThan(300);
  // 選んだ区画の名札は、板と3Dの操作に隠れない所にある
  await expect.poll(() => coveredBy(page, ".zlabel.is-selected")).toEqual([]);
  await u.detail.getByRole("button", { name: "しゅんせつ要望を作る" }).click();
  await u.detail.getByRole("button", { name: /保存/ }).click();
  await expect(u.heading()).toHaveText("しゅんせつ要望");
  await expect(u.detail.getByRole("status").filter({ hasText: "保存しました" })).toBeInViewport();
  await expectNoScroll(page);
  await page.getByRole("button", { name: "一覧", exact: true }).click();
  await expect(u.browser).toBeVisible();
  await expect(u.tab("記録")).toHaveAttribute("aria-selected", "true");
});

test("業務の画面：板の高さは、押す・引く・矢印キーで変えられ、広げても3Dが残る", async ({ page }) => {
  await page.goto("/?fps=2");
  await waitForScene(page);
  const half = await viewAbove(page);
  // 押すと、半分→広げる→たたむ
  await grip(page).click();
  await expect(board(page)).toHaveAttribute("data-size", "large");
  const large = await viewAbove(page);
  expect(large).toBeLessThan(half);
  expect(large).toBeGreaterThan(190); // いちばん広げても、見出しの下に3Dの見える所が残る
  await grip(page).click();
  await expect(board(page)).toHaveAttribute("data-size", "peek");
  const peek = await viewAbove(page);
  expect(peek).toBeGreaterThan(half);
  // たたんであるときは、中身を引き上げても開く
  const b = (await board(page).boundingBox())!, x = b.x + b.width / 2;
  await page.mouse.move(x, b.y + 60);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(x, b.y + 60 - (peek - half) * (i / 8));
  await page.waitForTimeout(150); // 止めてから離す
  await page.mouse.up();
  await expect(board(page)).toHaveAttribute("data-size", "half");
  await expect(ui(page).browser).toBeVisible(); // 引いただけで、下のボタンは押したことにならない
  await expect(page.locator(".flow-now .count")).toHaveText("1/5");
  await grip(page).press("ArrowDown");
  await expect(board(page)).toHaveAttribute("data-size", "peek");
  await grip(page).press("ArrowUp");
  await expect(board(page)).toHaveAttribute("data-size", "half");
  // 上の端のすぐ近くを、すばやく払っても付いてくる
  const top = await viewAbove(page);
  await page.mouse.move(x, top + 3);
  await page.mouse.down();
  await page.mouse.move(x, top - 160);
  await page.waitForTimeout(150);
  await page.mouse.up();
  await expect(board(page)).toHaveAttribute("data-size", "large");
});

test("業務の画面：名札の上から指でなぞっても3Dが回り、押せばその区画を選ぶ", async ({ page }) => {
  await page.goto("/");
  await waitForScene(page);
  const label = page.locator(".zlabel:not(.is-dot)").first(), north = page.getByRole("button", { name: /^北を上にする/ });
  const name = (await label.innerText()).split("\n")[0], before = await north.getAttribute("aria-label"), r = (await label.boundingBox())!;
  const cdp = await page.context().newCDPSession(page), at = (x: number) => [{ x, y: r.y + r.height / 2 }];
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at(r.x + r.width / 2) });
  for (let i = 1; i <= 8; i++) { await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: at(r.x + r.width / 2 + i * 12) }); await page.waitForTimeout(40); }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect(north).not.toHaveAttribute("aria-label", before!);
  await expect(ui(page).browser).toBeVisible(); // 回しただけで、選んではいない
  await page.waitForTimeout(1200); // 回った勢いが止まるまで
  const again = page.locator(".zlabel:not(.is-dot)", { hasText: name }).first(), q = (await again.boundingBox())!;
  await page.touchscreen.tap(q.x + q.width / 2, q.y + q.height / 2);
  await expect(ui(page).heading()).toHaveText(name);
});

test("業務の画面：板は指でも引ける。2本指は3Dを寄せるだけで、区画を選ばない", async ({ page }) => {
  await page.goto("/");
  await waitForScene(page);
  const half = await viewAbove(page), x = page.viewportSize()!.width / 2;
  await swipe(page, x, half + 20, half + 220);
  await expect(board(page)).toHaveAttribute("data-size", "peek");
  const peek = await viewAbove(page);
  await swipe(page, x, peek + 80, peek + 80 - (peek - half)); // たたんであるときは、中身を引き上げても開く
  await expect(board(page)).toHaveAttribute("data-size", "half");
  await viewAbove(page);
  const scale = page.locator(".stage-read .scalebar"), before = await scale.getAttribute("aria-label"), cdp = await page.context().newCDPSession(page);
  const fingers = (gap: number) => [{ x: x - gap, y: 220, id: 1 }, { x: x + gap, y: 220, id: 2 }];
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: fingers(20) });
  for (let i = 1; i <= 10; i++) { await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: fingers(20 + i * 11) }); await page.waitForTimeout(60); }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect(scale).not.toHaveAttribute("aria-label", before!);
  await expect(ui(page).browser).toBeVisible(); // 何も選んでいない
});

test("業務の画面：板を引いている間に2本目の指が触れても、1本目で引き続けられる", async ({ page }) => {
  await page.goto("/?fps=2");
  const half = await viewAbove(page), x = page.viewportSize()!.width / 2, cdp = await page.context().newCDPSession(page);
  const first = (y: number) => ({ x, y, id: 1 }), second = { x: x + 90, y: half + 120, id: 2 };
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [first(half + 20)] });
  for (let i = 1; i <= 4; i++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [first(half + 20 + i * 20)] });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [first(half + 100), second] });
  for (let i = 5; i <= 10; i++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [first(half + 20 + i * 20), second] });
  await page.waitForTimeout(150);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect(board(page)).toHaveAttribute("data-size", "peek");
  await expect(page.locator(".app")).not.toHaveAttribute("data-dragging", /.*/);
});

test("業務の画面：指で引いている間に、触れる画面のパソコンのマウスで押しても、板が止まらない", async ({ page }) => {
  await page.goto("/?fps=2");
  const half = await viewAbove(page), x = page.viewportSize()!.width / 2, cdp = await page.context().newCDPSession(page);
  const finger = (y: number) => [{ x, y, id: 1 }];
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: finger(half + 20) });
  for (let i = 1; i <= 4; i++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: finger(half + 20 + i * 20) });
  await page.mouse.move(x, half + 200);
  await page.mouse.down();
  await page.mouse.up();
  for (let i = 5; i <= 10; i++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: finger(half + 20 + i * 20) });
  await page.waitForTimeout(150);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect(page.locator(".app")).not.toHaveAttribute("data-dragging", /.*/);
  await expect(board(page)).toHaveAttribute("data-size", "peek");
});

test("業務の画面：たたむと名前と大事な値が見え、開くと続きから読める", async ({ page }) => {
  await page.goto("/?fps=2");
  const u = ui(page), inner = page.locator(".board-in"), top = () => inner.evaluate((el) => Math.round(el.scrollTop));
  await u.item(/中の航路/).click();
  await expect(u.heading()).toBeFocused(); // 押した行は消えるので、読み上げの位置を見出しへ移す
  await inner.evaluate((el) => { el.scrollTop = 260; });
  await expect.poll(top).toBe(260);
  await grip(page).press("ArrowDown");
  await expect(board(page)).toHaveAttribute("data-size", "peek");
  expect(await top()).toBe(0);
  await expect(u.heading()).toBeInViewport({ ratio: 1 });
  await grip(page).press("ArrowUp");
  await expect.poll(top).toBe(260);
  await page.getByRole("button", { name: "一覧", exact: true }).click();
  await expect(u.item(/中の航路/)).toBeFocused();
});

test("業務の画面：一覧に戻ると、前に見ていた所から続けられる", async ({ page }) => {
  await page.goto("/?fps=2");
  const u = ui(page), inner = page.locator(".board-in");
  await u.item(/港の南の漁場/).click(); // 一覧の下の方にある
  await expect(u.heading()).toHaveText("港の南の漁場");
  expect(await inner.evaluate((el) => el.scrollTop)).toBe(0); // 詳細は先頭から
  await page.getByRole("button", { name: "一覧", exact: true }).click();
  await expect(u.item(/港の南の漁場/)).toBeInViewport();
  // 一覧が途中までスクロールしていても、3Dの名札は点になったままにならない
  await waitForScene(page);
  await expect(page.locator(".zlabel:not(.is-dot)").first()).toBeVisible();
});

test("業務の画面：横に倒しても、選んだ区画が画面に収まる", async ({ page }) => {
  await page.goto("/");
  await waitForScene(page);
  await ui(page).item(/中の航路/).click();
  await expect.poll(() => coveredBy(page, ".zlabel.is-selected")).toEqual([]);
  const tall = page.viewportSize()!, bar = page.locator(".stage-read .scalebar"), across = async () => {
    // 縮尺の棒の長さ（m）と画素から、画面の見える幅が何mかを求める
    const [m, px] = await bar.evaluate((el) => [parseFloat(el.textContent!) * (el.textContent!.includes("km") ? 1000 : 1), el.querySelector("i")!.getBoundingClientRect().width]);
    return (m / px) * (await page.locator(".stage").boundingBox())!.width;
  };
  await page.waitForTimeout(1500); // 寄る動きが終わるまで
  const before = await across();
  await page.setViewportSize({ width: tall.height, height: tall.width });
  await expect.poll(() => coveredBy(page, ".zlabel.is-selected")).toEqual([]);
  await page.setViewportSize(tall);
  await expect.poll(async () => Math.abs((await across()) / before - 1)).toBeLessThan(0.1);
  await expect.poll(() => coveredBy(page, ".zlabel.is-selected")).toEqual([]);
});

test("業務の画面：海の上を押すと、その地点の水深と位置が3Dの上に出る", async ({ page }) => {
  await page.goto("/");
  await waitForScene(page);
  const readout = page.locator(".stage-read .readout");
  await expect(readout).toHaveCount(0);
  await expect(async () => {
    await page.touchscreen.tap(120, (await page.locator(".dock").boundingBox())!.y - 80);
    await expect(readout).toContainText(/水深|陸|測っていない/, { timeout: 2000 });
  }).toPass({ timeout: 20_000 });
  await expect(readout).toContainText("°");
});

test("業務の画面：時期を変えると、押した所の水深も、その時期の値に変わる", async ({ page }) => {
  await page.goto("/");
  await waitForScene(page);
  await ui(page).item(/^港口 /).click(); // 砂がたまりやすい所
  await page.waitForTimeout(1500);
  const readout = page.locator(".stage-read .readout"), depth = async () => parseFloat((await readout.innerText()).replace(/^[^\d]*/, ""));
  await expect(async () => {
    const r = (await page.locator(".zlabel.is-selected").boundingBox())!;
    await page.touchscreen.tap(r.x + r.width / 2, r.y + r.height + 24);
    await expect(readout).toContainText(/水深/, { timeout: 2000 });
  }).toPass({ timeout: 20_000 });
  const now = await depth();
  await page.getByRole("slider", { name: "何年後の海底を見るか" }).fill("5");
  await expect.poll(depth).toBeLessThan(now);
});

test("業務の画面：画面の切り替え・立場・使い方・テーマは「メニュー」から使える", async ({ page }) => {
  const u = ui(page), menu = page.getByRole("button", { name: "メニュー" });
  await page.goto("/?fps=2");
  await menu.click();
  await u.role("データ収集").click();
  await expect(u.tab("漁船")).toHaveAttribute("aria-selected", "true");
  await page.getByRole("button", { name: "使い方" }).click();
  await expect(page.getByRole("dialog", { name: "使い方" })).toContainText("「広く見る」のボタン"); // 携帯では文字の無いボタンなので、使い方に書く
  await expect(page.getByRole("dialog", { name: "使い方" })).toContainText("断面のボタン");
  await page.keyboard.press("Escape");
  await menu.click();
  await page.getByRole("navigation", { name: "画面" }).getByRole("link", { name: "技術ガイド" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("技術ガイド");
});

test("前に出る板は、どれも画面を隠しきらず、後ろの3Dが透ける", async ({ page }) => {
  await page.goto("/?fps=2");
  const u = ui(page), menu = page.getByRole("button", { name: "メニュー" });
  const opens: [string, () => Promise<void>][] = [
    ["使い方", async () => { await menu.click(); await page.getByRole("button", { name: "使い方" }).click(); }],
    ["お知らせ", async () => { await page.getByRole("button", { name: /^お知らせ/ }).click(); }],
    ["データの出典と、仮の値", async () => { await page.getByRole("button", { name: /出典/ }).click(); }],
    ["福田漁港の水深管理", async () => { await u.detail.getByRole("button", { name: /はじめての方へ/ }).click(); }],
  ];
  for (const [name, open] of opens) {
    await open();
    const dialog = page.getByRole("dialog", { name });
    await expect(dialog).toBeVisible();
    const box = (await dialog.boundingBox())!, screen = page.viewportSize()!;
    expect(box.y, name).toBeGreaterThan(screen.height * 0.24); // 上に3Dの見える所を残す
    const [ground, scrim] = await dialog.evaluate((el) => [getComputedStyle(el).backgroundColor, getComputedStyle(el, "::backdrop").backgroundColor]);
    const alpha = (c: string) => Number(/\/\s*([\d.]+)\)/.exec(c)?.[1] ?? 1);
    expect(alpha(ground), name).toBeLessThan(0.9);
    expect(alpha(scrim), name).toBeLessThan(0.5);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
  }
});

for (const role of ["漁港の管理者", "データ収集", "漁業者"]) {
  test(`立場ごとのツアー（${role}）：照らす対象と説明の札が、どちらも画面に収まる`, async ({ page }) => {
    await page.goto("/?fps=2");
    await waitForScene(page);
    await page.getByRole("button", { name: "メニュー" }).click();
    await page.getByRole("button", { name: "使い方" }).click();
    await page.getByRole("dialog", { name: "使い方" }).getByRole("button", { name: new RegExp(role) }).click();
    const card = page.locator(".tour-card"), spot = page.locator(".tour-spot");
    for (let last = false; !last;) {
      const title = await card.getByRole("heading").innerText();
      await expect(card).toBeInViewport({ ratio: 0.99 });
      await expect(spot).toBeInViewport({ ratio: 0.3 });
      expect(await board(page).evaluate((e) => e.scrollTop), "板の上の端のつまみが隠れていない").toBe(0);
      // 札が対象を覆いきらない（枠は動いてから止まるので、落ち着くまで待つ）
      await expect.poll(async () => {
        const [c, t] = await Promise.all([card.boundingBox(), spot.boundingBox()]);
        const seen = Math.min(t!.y + t!.height, page.viewportSize()!.height) - Math.max(0, t!.y);
        const hidden = Math.min(c!.y + c!.height, t!.y + t!.height) - Math.max(c!.y, t!.y);
        return Math.max(0, hidden) / seen;
      }, { message: title }).toBeLessThan(0.5);
      last = (await card.getByRole("button", { name: "次へ" }).count()) === 0;
      await card.getByRole("button", { name: last ? "自分で触ってみる" : "次へ" }).click();
      if (!last) await expect(card.getByRole("heading")).not.toHaveText(title);
    }
    await expect(page.locator(".tour")).toHaveCount(0);
    await expectNoScroll(page);
  });
}

test.describe("横に倒したとき", () => {
  test.use({ viewport: { width: 844, height: 390 } });
  test("前に出る板は、幅の6割までにとどめ、左に3Dを残す", async ({ page }) => {
    await page.goto("/?fps=2");
    await page.getByRole("button", { name: /出典/ }).click();
    const box = (await page.getByRole("dialog", { name: "データの出典と、仮の値" }).boundingBox())!;
    expect(box.width).toBeLessThanOrEqual(844 * 0.6);
    expect(box.x).toBeGreaterThan(844 * 0.35);
  });
  test("一覧と詳細は左に重なり、3Dは右に見えたまま操作できる", async ({ page }) => {
    await page.goto("/?fps=2");
    await waitForScene(page);
    await expectNoScroll(page);
    const u = ui(page);
    await u.item(/中の航路/).click();
    await expect(u.heading()).toHaveText("中の航路");
    const b = (await board(page).boundingBox())!, s = (await page.locator(".stage").boundingBox())!;
    expect(b.x + b.width).toBeLessThanOrEqual(s.x); // 板と、3Dの上の操作は重ならない
    expect(b.width).toBeLessThan(844 * 0.45);
    await expect(page.locator(".dock")).toBeInViewport({ ratio: 1 });
    await expectNoScroll(page);
  });
});

// 住所の欄が出ているときの、小さい携帯の大きさ。操作が消えたり重なったりしない
for (const [name, width, height] of [["縦の小さい携帯", 375, 553], ["横の携帯", 740, 300], ["横の小さい携帯", 667, 331], ["横のとても低い携帯", 800, 280]] as const) {
  test.describe(`${name}（${width}×${height}）`, () => {
    test.use({ viewport: { width, height } });
    test("3Dの上の操作が、どれも見えて押せる。ツアーの札も収まる", async ({ page }) => {
      await page.goto("/?fps=2");
      await waitForScene(page);
      await expectNoScroll(page);
      const tools = page.getByRole("group", { name: "地図の操作" });
      for (const b of ["断面を引く", "真上から見る", "全体に戻す", "拡大"]) await expect(tools.getByRole("button", { name: b })).toBeInViewport({ ratio: 1 });
      expect(await coveredBy(page, ".tools")).toEqual([]);
      await page.getByRole("button", { name: "メニュー" }).click();
      await page.getByRole("button", { name: "使い方" }).click();
      await page.getByRole("dialog", { name: "使い方" }).getByRole("button", { name: /漁業者/ }).click();
      const card = page.locator(".tour-card"), next = card.getByRole("button", { name: /^(次へ|自分で触ってみる)$/ });
      for (;;) {
        const title = await card.getByRole("heading").innerText();
        await expect(next, title).toBeInViewport({ ratio: 1 });
        await expect(card, title).toBeInViewport({ ratio: 0.99 });
        await expect.poll(() => page.locator(".tour-spot").boundingBox().then((r) => (r ? Math.min(r.width, r.height) : 0)), { message: title }).toBeGreaterThan(30);
        if ((await next.innerText()).startsWith("自分")) break;
        await next.click();
        await expect(card.getByRole("heading")).not.toHaveText(title);
      }
    });
  });
}

test("技術ガイド：ページは動かさず、章を進められる", async ({ page }) => {
  await page.goto("/#/guide");
  await expectNoScroll(page);
  await page.locator("aside.panel").getByRole("button", { name: "次へ" }).click();
  await expect(page.locator(".card.guide h2")).toHaveText("高さを強調する");
});

test("技術ガイド：キーボードで「次へ」を押すと、次の章の見出しへ移り、先頭から読める", async ({ page }) => {
  await page.goto("/?fps=2#/guide");
  const title = page.locator(".card.guide h2");
  await page.locator(".grip-bar").focus();
  const next = page.locator("aside.panel").getByRole("button", { name: "次へ" });
  while (!(await next.evaluate((el) => el === document.activeElement))) await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(title).toHaveText("高さを強調する");
  await expect(title).toBeFocused();
  await expect(title).toBeInViewport({ ratio: 1 });
  expect(await page.locator(".board-in").evaluate((el) => el.scrollTop)).toBe(0);
});

test("地震の隆起：ページは動かさず、地震前に戻せる", async ({ page }) => {
  await page.goto("/#/noto");
  await expect(page.locator("aside.panel .stats dd").first()).toHaveText(/m$/);
  await expectNoScroll(page);
  await page.getByRole("slider", { name: "地震前から地震後までの変化" }).fill("0");
  await expect(page.locator("aside.panel output").first()).toHaveText("地震前");
});

// 3Dの上の凡例と強調の倍率が、狭い画面で重ならない
for (const path of ["/#/guide", "/#/noto"]) {
  test(`3Dの上の凡例と強調の倍率が重ならない（${path}）`, async ({ page }) => {
    await page.goto(path);
    await expect(page.locator(".exag")).toBeVisible();
    const [a, b] = await Promise.all([".legend", ".exag"].map((s) => page.locator(s).boundingBox()));
    expect(a && b && a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height).toBe(false);
  });
}

// 板に掛かる名札は、文字が途中で切れないように、色の点に縮める
for (const [size, viewport] of [["縦", undefined], ["横", { width: 844, height: 390 }]] as const) {
  test.describe(`名札（${size}）`, () => {
    if (viewport) test.use({ viewport });
    test("業務の画面：区画の名札の文字が、凡例や板の下で切れない", async ({ page }) => {
      await page.goto("/");
      await waitForScene(page);
      const cut = () => page.evaluate(() => {
        const panels = [...document.querySelectorAll(".bar-group, .board, .looks, .legend, .tools, .dock")].map((el) => el.getBoundingClientRect()).filter((r) => r.width);
        return [...document.querySelectorAll(".zlabel:not(.is-dot, .is-selected)")].filter((z) => {
          const r = z.getBoundingClientRect();
          return r.width && panels.some((l) => l.left < r.right && r.left < l.right && l.top < r.bottom && r.top < l.bottom);
        }).map((z) => z.textContent);
      });
      await expect.poll(cut).toEqual([]);
      await expect(page.locator(".zlabel:not(.is-dot)").first()).toBeVisible(); // 全部が点になってしまわない
    });
  });
}

test("潜る画面：ページは動かさず、スティックと浮上・潜降のボタンで操作できる", async ({ page }) => {
  await page.goto("/?fps=2#/dive");
  await page.getByRole("dialog", { name: "潜るポイントを選ぶ" }).getByRole("button", { name: /港口/ }).click();
  await expectNoScroll(page);
  // 指で操作する端末では、キーの説明の代わりに、スティックとボタンを出す
  await expect(page.locator(".dive-keys")).toBeHidden();
  await expect(page.getByRole("img", { name: /^スティック/ })).toBeVisible();
  const depth = async () => parseFloat((await page.locator(".dive-gauges .main dd").innerText()).replace("m", ""));
  const start = await depth();
  // 「浮上」を押している間だけ浮上する
  const up = await page.getByRole("button", { name: "浮上" }).boundingBox();
  await page.mouse.move(up!.x + up!.width / 2, up!.y + up!.height / 2);
  await page.mouse.down();
  await expect.poll(depth, { timeout: 20_000 }).toBeLessThan(start - 0.5);
  await page.mouse.up();
  // 読み上げやスイッチの操作のようにclickだけが届いても、少しだけ潜降する（先に、浮上の勢いが止まるのを待つ）
  await page.waitForTimeout(2000);
  const settled = await depth();
  await page.getByRole("button", { name: "潜降" }).dispatchEvent("click");
  await expect.poll(depth, { timeout: 20_000 }).toBeGreaterThan(settled + 0.3);
  // 計器とボタンが重ならない
  const [a, b] = await Promise.all([".dive-gauges", ".dive-rise"].map((s) => page.locator(s).boundingBox()));
  expect(a && b && a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height).toBe(false);
});

test("3Dの上に出す知らせは、操作の列に隠れず、×で閉じられる。書きかけの記録は残る", async ({ page }) => {
  const u = ui(page), memo = u.detail.getByLabel("申し送り");
  await page.goto("/");
  await u.item(/中の航路/).click();
  await u.detail.getByRole("button", { name: "しゅんせつ要望を作る" }).click();
  await memo.fill("書きかけの申し送り");
  for (const height of [664, 839]) {
    await page.setViewportSize({ width: 390, height });
    await u.detail.getByRole("button", { name: "区画を見る" }).click();
    const notice = page.locator(".stage .hint");
    await expect(notice).toContainText("書きかけの記録です");
    const n = (await notice.boundingBox())!, t = (await page.locator(".tools").boundingBox())!;
    expect(n.x + n.width <= t.x || n.y + n.height <= t.y).toBe(true);
    await notice.getByRole("button", { name: "知らせを閉じる" }).click();
    await expect(notice).toHaveCount(0);
  }
  await expect(memo).toHaveValue("書きかけの申し送り");
});

test.describe("更新の知らせ", () => {
  test.use({ newsUnread: true });
  test("狭い画面でもはみ出さず、内容を開ける", async ({ page }) => {
    await page.goto("/?fps=1");
    const notice = page.getByRole("region", { name: "更新の知らせ" });
    await expect(notice).toBeInViewport({ ratio: 1 });
    // 時期のつまみと、3Dの操作には重ねない。縦に持つ携帯では、板の下の端に重ねる
    const n = (await notice.boundingBox())!, d = (await page.locator(".dock").boundingBox())!, t = (await page.locator(".tools").boundingBox())!;
    expect(n.y).toBeGreaterThanOrEqual(d.y + d.height);
    expect(n.y).toBeGreaterThanOrEqual(t.y + t.height);
    // 詳細を開いている間と、板をたたんでいる間は、板のボタンをふさがないように引っ込む
    const u = ui(page);
    await u.item(/中の航路/).tap();
    await expect(notice).toBeHidden();
    await u.detail.getByRole("button", { name: "しゅんせつ要望を作る" }).tap({ trial: true });
    const stick = (await u.detail.locator(".actions.stick").boundingBox())!, b = (await board(page).boundingBox())!;
    expect(b.y + b.height - stick.y - stick.height, "ボタンの帯は板の下の端に付く").toBeLessThan(4);
    await page.getByRole("button", { name: "一覧", exact: true }).tap();
    await expect(notice).toBeVisible();
    // 一覧の終わりは、知らせの上まで送れる
    const end = await page.locator(".board-in").evaluate((e) => { e.scrollTop = e.scrollHeight; const last = [...e.querySelectorAll("button, a")].filter((b) => b.getBoundingClientRect().height).at(-1)!; return last.getBoundingClientRect().bottom; });
    expect(end).toBeLessThanOrEqual((await notice.boundingBox())!.y);
    // メニューを開いている間は引っ込み、メニューの中を押せる
    await page.getByRole("button", { name: "メニュー" }).click();
    await expect(notice).toBeHidden();
    await page.getByRole("button", { name: "使い方" }).click();
    await page.getByRole("dialog", { name: "使い方" }).getByRole("button", { name: "閉じる" }).click();
    await notice.getByRole("button", { name: "更新の内容を見る" }).click();
    await expect(page.getByRole("dialog", { name: "お知らせ" })).toBeVisible();
  });
});

test.describe("ほかの画面の更新の知らせ", () => {
  test.use({ newsUnread: true });
  test("技術ガイドと地震の隆起でも、板を開いている間は出る", async ({ page }) => {
    for (const path of ["guide", "noto"]) {
      await page.goto(`/?fps=1#/${path}`);
      await expect(page.getByRole("region", { name: "更新の知らせ" })).toBeInViewport({ ratio: 1 });
    }
  });
});

test.describe("はじめて開いた人", () => {
  test.use({ firstVisit: true });
  const intro = (page: Page) => page.getByRole("region", { name: "展示会モードの案内" });

  test("板をたたんで大きい入口を出し、どの幅でも重ならない。閉じると一覧が開く", async ({ page }) => {
    await page.goto("/?fps=1");
    const start = intro(page).getByRole("button", { name: /7つの場面を順に見る/ }), close = intro(page).getByRole("button", { name: "展示会モードの案内を閉じる" });
    await expect(start).toBeVisible();
    await expect(board(page)).toHaveAttribute("data-size", "peek");
    for (const size of [{ width: 320, height: 640 }, { width: 360, height: 740 }, { width: 412, height: 839 }, { width: 768, height: 1024 }, { width: 844, height: 390 }, { width: 667, height: 375 },
      { width: 375, height: 553 }, { width: 740, height: 300 }, { width: 667, height: 331 }, { width: 800, height: 280 }]) {
      await page.setViewportSize(size);
      await viewAbove(page);
      await expect.poll(() => coveredBy(page, ".show-entry"), `${size.width}x${size.height}`).toEqual([]);
      expect(await start.locator("b").evaluate((e) => e.clientHeight < parseFloat(getComputedStyle(e).lineHeight) * 1.5), `${size.width}px幅で題が1行`).toBe(true);
      const c = (await close.boundingBox())!;
      expect(Math.min(c.width, c.height)).toBeGreaterThanOrEqual(44);
      await expectNoScroll(page);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await close.tap();
    await expect(intro(page)).toHaveCount(0);
    await expect(board(page)).toHaveAttribute("data-size", "half");
    // 小さいボタンは、一覧の板の名前の行に、名前の付いた形で残る
    const small = ui(page).browser.getByRole("button", { name: "展示会モード", exact: true });
    await expect(small).toBeInViewport({ ratio: 1 });
    await expect(small).toHaveText("展示会モード");
  });

  test("3Dに触れて展示会モードを終えたとき、指の下に戻った入口を続けて押さない", async ({ page }) => {
    await page.goto("/?fps=2");
    await waitForScene(page);
    const start = intro(page).getByRole("button", { name: /7つの場面を順に見る/ }), show = page.getByRole("group", { name: "展示会モード" });
    const b = (await start.boundingBox())!, at = [b.x + b.width / 2, b.y + b.height / 2] as const;
    await start.tap();
    await expect(show).toBeVisible();
    // 入口の場所のうち、説明の板に隠れない高さを触る
    const panel = (await show.boundingBox())!;
    await page.touchscreen.tap(at[0], Math.min(at[1], panel.y - 6));
    await expect(show).toBeHidden();
    await page.waitForTimeout(600);
    await expect(show).toBeHidden();
    await expect(start).toBeVisible();
    // 次の操作は、いつもどおり効く
    await start.tap();
    await expect(show).toBeVisible();
  });

  test.describe("港のデータを読めないとき", () => {
    test.use({ expectedErrors: [/Failed to load resource/] });
    test("たたんだ板を開いて、理由と読み直しのボタンを見せる", async ({ page }) => {
      await page.route("**/data/**", (r) => r.abort());
      await page.goto("/?fps=1");
      await expect(page.getByRole("button", { name: "もう一度読み込む" })).toBeInViewport({ ratio: 1 });
      await expect(intro(page)).toHaveCount(0);
    });
  });

  test("板を引き上げると入口を引っ込め、指で始めて「終わる」で戻れる", async ({ page }) => {
    await page.goto("/?fps=2");
    await waitForScene(page);
    await grip(page).click();
    await expect(board(page)).toHaveAttribute("data-size", "half");
    await expect(intro(page)).toHaveCount(0);
    await ui(page).browser.getByRole("button", { name: "展示会モード", exact: true }).tap();
    const show = page.getByRole("group", { name: "展示会モード" });
    await expect(show).toContainText("福田漁港");
    await show.getByRole("button", { name: "終わる" }).tap();
    await expect(show).toBeHidden();
    await expect(board(page)).toBeVisible();
  });
});

test("広く見る：板と操作が隠れて、3Dだけになる。戻ると、板は元の高さのまま", async ({ page }) => {
  const u = ui(page);
  await page.goto("/");
  await waitForScene(page);
  const top = await viewAbove(page);
  await page.getByRole("button", { name: "広く見る" }).tap();
  for (const hidden of [u.header, board(page), page.locator(".tools"), page.locator(".dock")]) await expect(hidden).toBeHidden();
  await expectNoScroll(page);
  const back = page.getByRole("button", { name: "表示を戻す" });
  expect((await back.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await back.tap();
  await expect(u.browser).toBeVisible();
  expect(await viewAbove(page)).toBe(top);
});

// 幅の狭い携帯（320〜375px）でも、見出し・開いた板・潜る画面の操作が、はみ出さず重ならない
test.describe("幅の狭い携帯", () => {
  test.use({ newsUnread: true });
  /** 渡した部品のうち、画面の外へ出ているものと、互いに重なっているもの */
  const clash = (page: Page, parts: string[]) => page.evaluate((list) => {
    const boxes = list.map((q) => ({ q, r: document.querySelector(q)?.getBoundingClientRect() })), out: string[] = [];
    for (const { q, r } of boxes) if (!r?.width) out.push(`${q}が見えない`); else if (r.left < 0 || r.right > innerWidth || r.top < 0 || r.bottom > innerHeight) out.push(`${q}が画面の外`);
    boxes.forEach(({ q, r: a }, i) => boxes.slice(i + 1).forEach(({ q: p, r: b }) => { if (a?.width && b?.width && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) out.push(`${q}と${p}が重なる`); }));
    return out;
  }, parts);

  for (const width of [320, 344, 360, 375]) {
    test(`見出しのお知らせとメニューが見え、開いた板も画面に収まる（幅${width}px）`, async ({ page }) => {
      test.slow(); // 3つの画面の3Dを、続けて作る
      await page.setViewportSize({ width, height: 640 });
      await page.goto("/?fps=2");
      await waitForScene(page);
      for (const path of ["#/guide", "#/noto", "#/"]) {
        await page.evaluate((hash) => { location.hash = hash; }, path);
        await expect(page.locator(".bar h1 small")).toHaveText({ "#/guide": "技術ガイド", "#/noto": "地震の隆起", "#/": "業務の画面" }[path]!);
        expect(await clash(page, [".bar h1", ".wide-btn", ".news-btn", ".menu-btn"]), path).toEqual([]);
        expect(await clash(page, [".news-btn .news-count"]), path).toEqual([]);
        const icons = await page.locator(".bar-group + .bar-group .btn > svg").evaluateAll((all) => all.map((el) => Math.round(el.getBoundingClientRect().width)));
        expect(Math.min(...icons), path).toBeGreaterThanOrEqual(16);
      }
      await waitForScene(page);
      await page.getByRole("button", { name: "重ねる情報" }).click();
      expect(await clash(page, [".stage .sheet"])).toEqual([]);
      await expectNoScroll(page);
    });
  }

  for (const [width, height] of [[568, 320], [640, 360]]) {
    test(`横に倒した幅の狭い携帯でも、板の中の文字とボタンが、横にはみ出さない（${width}×${height}）`, async ({ page }) => {
      test.slow();
      const u = ui(page), inner = page.locator(".board-in");
      /** 板の右の端から外へ出ている部品 */
      const over = () => inner.evaluate((el) => {
        const right = el.getBoundingClientRect().right;
        return [...el.querySelectorAll<HTMLElement>("button, input, select, textarea, p, li, h2, dd")].filter((b) => b.offsetWidth && b.getBoundingClientRect().right > right + 0.5).map((b) => b.innerText || b.tagName);
      });
      await page.setViewportSize({ width, height });
      await page.goto("/?fps=2");
      await waitForScene(page);
      await u.item(/中の航路/).click();
      await expect(u.heading()).toHaveText("中の航路");
      expect(await over(), "区画の詳細").toEqual([]);
      // 固定したボタンの帯が、いちばん大事な浅い所の値を隠さない
      const [value, bar] = await Promise.all([".detail .v-main b", ".actions.stick"].map((q) => page.locator(q).first().boundingBox()));
      expect(value!.y + value!.height).toBeLessThanOrEqual(bar!.y + 1);
      await page.getByRole("button", { name: "一覧", exact: true }).click();
      await u.tab("記録").click();
      await u.item(/中の航路の浅い所/).click();
      await expect(u.detail.getByRole("button", { name: /保存/ })).toBeVisible();
      expect(await over(), "記録").toEqual([]);

      await page.evaluate(() => { location.hash = "#/guide"; });
      const panel = page.locator("aside.panel");
      for (let i = 1; i <= 14; i++) {
        await expect(panel.locator(".count")).toHaveText(`${i} / 14`);
        expect(await over(), `技術ガイドの${i}章`).toEqual([]);
        if (i < 14) await panel.getByRole("button", { name: "次へ" }).click();
      }
      await page.getByRole("button", { name: "メニュー" }).click();
      await page.getByRole("button", { name: "自由に触る" }).click();
      await expect(panel.locator(".count")).toHaveCount(0);
      expect(await over(), "自由に触る").toEqual([]);
    });
  }

  test("潜る画面：架空の海の操作と計器が重ならず、広く見ても「表示を戻す」に掛からない（幅320px）", async ({ page }) => {
    test.slow();
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto("/?fps=1&q=low#/dive?sea=tropical");
    await expect(page.locator(".dive-drift")).toBeVisible({ timeout: 60_000 });
    expect(await clash(page, [".dive-top", ".compass", ".dive-gauges", ".dive-drift", ".dive-stick", ".dive-rise"])).toEqual([]);
    await page.getByRole("button", { name: "広く見る" }).click();
    expect(await clash(page, [".dive-gauges", ".wide-exit"])).toEqual([]);
  });
});
