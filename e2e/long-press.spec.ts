// 携帯で押し続けて操作しても、文字の選択が割り込まない。
// ヘッドレスのChromiumは長押しの文字の選択を再現しないので、選択を止める指定が、実際に指の当たる所に効いているかを確かめる
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

/** 画面に見えている操作の部品と3Dのうち、指の当たる所で文字を選べてしまうもの */
const selectable = (page: Page) => page.evaluate(() => {
  const bad: string[] = [], W = window.innerWidth, H = window.innerHeight;
  let count = 0;
  const check = (x: number, y: number, inside: string) => {
    const hit = document.elementFromPoint(x, y);
    if (!hit?.closest(inside)) return;
    count++;
    if (getComputedStyle(hit).userSelect !== "none") bad.push(`${hit.tagName}.${hit.getAttribute("class") ?? ""} ${(hit.textContent ?? "").trim().slice(0, 20)}`);
  };
  const parts = "button, label, summary, input:is([type=range], [type=checkbox], [type=file]), .btn, .grip, .tabs a";
  for (const el of document.querySelectorAll(parts)) {
    if (el.closest(".board-in, .panel")) el.scrollIntoView({ block: "center" }); // 板の中は、送った先の部品も見る
    const r = el.getBoundingClientRect();
    if (r.width && r.height) check(r.left + r.width / 2, r.top + r.height / 2, parts);
  }
  // 3Dと、その上に重ねた計器・凡例・スティック
  for (let x = 6; x < W; x += 24) for (let y = 6; y < H; y += 24) check(x, y, ".view, .dive");
  return { bad: [...new Set(bad)], count };
});

const SCREENS: [name: string, url: string, ready: string][] = [
  ["業務の画面", "/?fps=2#/", ".zlabel"],
  ["技術ガイド", "/?fps=2#/guide", ".view .exag"],
  ["地震の隆起", "/?fps=2#/noto", ".view .legend"],
  ["展示会モード", "/?fps=2#/showcase", ".float.showcase"],
  ["潜る", "/?fps=2&q=low#/dive?sea=blue-cave", ".dive-gauges"],
];
for (const [name, url, ready] of SCREENS) {
  test(`${name}：操作の部品と3Dの上では、長押ししても文字を選べない`, async ({ page }) => {
    await page.goto(url);
    await expect(page.locator(ready).first()).toBeAttached({ timeout: 40_000 });
    await expect(page.locator(".view :is(.veil, .noto-loading)")).toHaveCount(0, { timeout: 30_000 });
    const { bad, count } = await selectable(page);
    expect(count).toBeGreaterThan(100);
    expect(bad).toEqual([]);
    if (name !== "業務の画面") return;
    await page.getByRole("button", { name: "重ねる情報" }).click();
    await expect(page.getByRole("checkbox", { name: "等深線" })).toBeVisible();
    expect((await selectable(page)).bad).toEqual([]);
  });
}

const select = (page: Page, selector: string) => page.locator(selector).first().evaluate((el) => getComputedStyle(el).userSelect);

test("部品を指で押している間だけ、近くの文章も選べない。文章を直に押したときは選べる", async ({ page }) => {
  await page.goto("/?fps=2#/");
  await page.locator(".browser button", { hasText: "航路" }).first().click();
  const text = page.locator(".detail dd").first(), grip = page.locator(".grip-bar");
  await expect(text).toBeInViewport();
  const cdp = await page.context().newCDPSession(page);
  const hold = async (at: typeof text) => { const r = (await at.boundingBox())!; await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: r.x + r.width / 2, y: r.y + r.height / 2 }] }); };
  const letGo = () => cdp.send("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [] });
  await hold(grip);
  await expect.poll(() => select(page, ".detail dd")).toBe("none");
  await letGo();
  await expect.poll(() => select(page, ".detail dd")).not.toBe("none");
  await hold(text);
  await page.waitForTimeout(300);
  expect(await select(page, ".detail dd")).not.toBe("none");
  await letGo();
});

test("詳細の文章と入力欄は、これまでどおり選べる。Safariが使う名前の指定も、ビルドのあとに残っている", async ({ page }) => {
  await page.goto("/?fps=2#/");
  await page.locator(".browser button", { hasText: "航路" }).first().click();
  expect(await select(page, ".detail h2")).not.toBe("none");
  expect(await select(page, ".detail dd")).not.toBe("none");
  expect(await select(page, ".detail input[type=number]")).toBe("text");
  const css = await page.evaluate(async () => (await Promise.all([...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')].map(async (l) => (await fetch(l.href)).text()))).join("\n"));
  expect(css).toMatch(/\.dive[^{}]*\{[^}]*-webkit-user-select:\s*none/);
  expect(css).toMatch(/textarea[^{}]*\{[^}]*-webkit-user-select:\s*text/);
});

test.describe("パソコンの画面", () => {
  test.use({ viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, expectedErrors: [/Failed to load resource/] });
  test("断面を引くのをやめたあとも詳細の文章を選べ、データを読めない知らせも選べる", async ({ page }) => {
    await page.goto("/?fps=2#/");
    await expect(page.locator(".zlabel").first()).toBeAttached({ timeout: 30_000 });
    await page.getByRole("button", { name: "断面を引く" }).click();
    await page.keyboard.press("Escape");
    await page.locator(".browser button", { hasText: "航路" }).first().click();
    expect(await select(page, ".detail dd")).not.toBe("none");

    await page.route("**/data/sites/**", (r) => r.abort());
    await page.goto("/?fps=2&again=1#/guide");
    await expect(page.locator(".fallback p").first()).toBeVisible({ timeout: 30_000 });
    expect(await select(page, ".fallback p")).toBe("text");
  });
});

test("潜る：スティックと浮上のボタンは、続けて触れて押さえても働き、読み上げの操作でも押せる", async ({ page }) => {
  test.slow(); // 架空の海は、ソフトウェア描画だと用意に時間がかかる
  await page.goto("/?fps=2&q=low#/dive?sea=blue-cave");
  await expect(page.locator(".dive-gauges")).toBeVisible({ timeout: 60_000 });
  // 触れるたびに、ブラウザの既定の動き（文字の選択・拡大鏡）が止められたかを覚える
  await page.evaluate(() => {
    const w = window as unknown as { stopped: boolean[] };
    w.stopped = [];
    window.addEventListener("touchstart", (e) => w.stopped.push(e.defaultPrevented));
  });
  const stopped = () => page.evaluate(() => (window as unknown as { stopped: boolean[] }).stopped.splice(0));
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", ...touchPoints: { x: number; y: number }[]) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints });
  const center = async (selector: string) => { const r = (await page.locator(selector).boundingBox())!; return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; };
  const depth = async () => parseFloat(await page.locator(".dive-gauges .main dd").innerText());

  const stick = await center(".dive-stick"), knob = page.locator(".dive-stick span");
  await touch("touchStart", stick);
  await touch("touchMove", { x: stick.x, y: stick.y - 40 });
  await expect(knob).toHaveAttribute("style", /translate\(0px, -40px\)/);
  await touch("touchEnd");
  await expect(knob).not.toHaveAttribute("style", /translate/);
  expect(await stopped()).toEqual([true]);

  // 浮上：軽く押してすぐ押さえ直すと、2回目だけ既定の動きを止め、押している間は浅くなり続ける
  const up = await center('.dive-rise button[aria-label="浮上"]'), start = await depth();
  await touch("touchStart", up);
  await touch("touchEnd");
  await touch("touchStart", up);
  await expect.poll(depth, { timeout: 30_000 }).toBeLessThan(start - 0.5);
  await touch("touchEnd");
  expect(await stopped()).toEqual([false, true]);

  // 読み上げやスイッチの操作は、clickだけか、間を置かない「押す・離す・click」で届く。押さえ直したあとの1回目から働く
  await page.waitForTimeout(1000);
  const rested = await depth();
  await page.locator('.dive-rise button[aria-label="潜降"]').evaluate((b: HTMLButtonElement) => b.click());
  await expect.poll(depth, { timeout: 30_000 }).toBeGreaterThan(rested);
  await page.waitForTimeout(1500); // 動きが収まるまで待つ
  const lower = await depth();
  await page.locator('.dive-rise button[aria-label="浮上"]').evaluate((b: HTMLButtonElement) => {
    for (const type of ["pointerdown", "pointerup"]) b.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 9 }));
    b.click();
  });
  await expect.poll(depth, { timeout: 30_000 }).toBeLessThan(lower - 0.2);
});
