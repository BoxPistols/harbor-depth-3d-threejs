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
  const parts = "button, label, summary, input[type=range], .btn, .grip, .tabs a";
  for (const el of document.querySelectorAll(parts)) {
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
  });
}

test("詳細の文章と入力欄は、これまでどおり選べる。Safariが使う名前の指定も、ビルドのあとに残っている", async ({ page }) => {
  await page.goto("/?fps=2#/");
  await page.locator(".browser button", { hasText: "航路" }).first().click();
  const select = (selector: string) => page.locator(selector).first().evaluate((el) => getComputedStyle(el).userSelect);
  expect(await select(".detail h2")).not.toBe("none");
  expect(await select(".detail dd")).not.toBe("none");
  expect(await select(".detail input[type=number]")).toBe("text");
  const css = await page.evaluate(async () => (await Promise.all([...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')].map(async (l) => (await fetch(l.href)).text()))).join("\n"));
  expect(css).toMatch(/\.dive[^{}]*\{[^}]*-webkit-user-select:\s*none/);
  expect(css).toMatch(/textarea[^{}]*\{[^}]*-webkit-user-select:\s*text/);
});

test("潜る：スティックと浮上のボタンは、続けて触れて押さえても働き、clickだけでも押せる", async ({ page }) => {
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

  // 読み上げやスイッチの操作はclickだけが届く。押さえ直したあとの1回目から働く
  await page.waitForTimeout(1000);
  const rested = await depth();
  await page.locator('.dive-rise button[aria-label="潜降"]').evaluate((b: HTMLButtonElement) => b.click());
  await expect.poll(depth, { timeout: 30_000 }).toBeGreaterThan(rested);
  const lower = await depth();
  await page.locator('.dive-rise button[aria-label="浮上"]').evaluate((b: HTMLButtonElement) => b.click());
  await expect.poll(depth, { timeout: 30_000 }).toBeLessThan(lower);
});
