// 技術ガイド：章ごとに読む・見比べる・自由に触る・断面・計測
import { test, expect } from "./fixtures";
import type { Page } from "@playwright/test";

const CHAPTERS = ["水深を格子にする", "高さを強調する", "水深を色にする", "空と日差しを計算する", "影を落とす", "写真を貼る", "波を作る", "水の濁りを加える", "霞と仕上げを加える", "水深と断面を読む", "区画を重ねる", "計算を3Dから分ける", "端末に合わせる", "ReactとThree.jsの分担"];
const panel = (page: Page) => page.locator("aside.panel");
const stepper = (page: Page) => page.getByRole("navigation", { name: "ガイドの段階" });
/** 3Dの用意ができるまで待つ。初めの章は区画の名札を出さないので、読み込みの表示が消えるのを見る */
async function waitForPort(page: Page) {
  await expect(page.locator(".view canvas")).toBeVisible();
  await expect(page.locator(".view .veil")).toHaveCount(0, { timeout: 30_000 });
}
const compare = (page: Page) => page.getByRole("group", { name: "見比べる" });

// 3D をソフトウェアで描くため、章の切り替えや表示の変更に時間がかかる
test.beforeEach(() => { test.slow(); });

test("見出しから技術ガイドへ移り、業務の画面へ戻れる", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("navigation", { name: "画面" }).getByRole("link", { name: "技術ガイド" }).click();
  await expect(page).toHaveURL(/#\/guide/);
  await expect(page).toHaveTitle("技術ガイド｜港の水深管理");
  await expect(page.getByRole("link", { name: "技術ガイド" })).toHaveAttribute("aria-current", "page");
  await page.getByRole("link", { name: "業務の画面" }).click();
  await expect(page).toHaveTitle("港の水深管理");
  await expect(page.getByRole("complementary", { name: "詳細" })).toBeVisible();
});

test("全14章を「次へ」で読み進め、最後に業務の画面へ進める", async ({ page }) => {
  // 章の文と画面の移動だけを確かめるので、3Dの描画は1秒に2回に抑える（ops-records.spec.ts と同じ）。
  // CIのソフトウェア描画では毎コマ描くと、最後の「業務の画面へ」でURLは変わっても画面の切り替えが10秒以上遅れた
  await page.goto("/?fps=2#/guide");
  const card = panel(page).locator(".card.guide");
  for (let i = 0; i < CHAPTERS.length; i++) {
    await expect(card.locator(".count")).toHaveText(`${i + 1} / ${CHAPTERS.length}`);
    await expect(card.getByRole("heading", { level: 2 })).toHaveText(CHAPTERS[i]);
    await expect(card.getByRole("button", { name: "前へ" })).toBeEnabled({ enabled: i > 0 });
    // どの章にも、その章の描き方を入れた状態から始まる、見比べる切り替えがある
    await expect(compare(page).getByRole("button")).toHaveCount(2);
    await expect(compare(page).getByRole("button").nth(1)).toHaveAttribute("aria-pressed", "true");
    // コードの要点を開ける
    await card.getByText("コードの要点").click();
    await expect(card.locator("pre code")).not.toBeEmpty();
    if (i < CHAPTERS.length - 1) await card.getByRole("button", { name: "次へ" }).click();
  }
  await card.getByRole("link", { name: "業務の画面へ" }).click();
  await expect(page).toHaveURL(/#\/$/);
  await expect(page).toHaveTitle("港の水深管理");
});

for (const [name, viewport] of [["携帯", { width: 390, height: 844 }], ["低い窓", { width: 1280, height: 560 }]] as const) {
  test(`次の章へ進むと、説明は先頭から読める（${name}）`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto("/?fps=2#/guide");
    const card = panel(page).locator(".card.guide");
    await card.getByRole("button", { name: "次へ" }).click(); // 説明の下にあるので、押すまでに板が送られる
    await expect(card.getByRole("heading", { level: 2 })).toHaveText(CHAPTERS[1]);
    await expect(card.getByRole("heading", { level: 2 })).toBeInViewport();
  });
}

test("見比べる：その章の描き方だけを抜いて、戻せる", async ({ page }) => {
  await page.goto("/?fps=2#/guide");
  await waitForPort(page);
  await stepper(page).getByRole("button", { name: /高さを強調する/ }).click();
  const exag = page.locator(".exag"), [off, on] = [compare(page).getByRole("button", { name: "実寸" }), compare(page).getByRole("button", { name: "5倍" })];
  await expect(exag).toHaveText("海底の高さは5倍に強調して表示");
  await off.click();
  await expect(off).toHaveAttribute("aria-pressed", "true");
  await expect(exag).toHaveText("高さは実寸で表示");
  await on.click();
  await expect(exag).toHaveText("海底の高さは5倍に強調して表示");
  // 抜いたまま次の章へ進んでも、次の章は描き方を入れた状態から始まる
  await off.click();
  await panel(page).getByRole("button", { name: "次へ" }).click();
  await expect(exag).toHaveText("海底の高さは5倍に強調して表示");
});

test("計算の章：3年後にすると、掘る土量が増える", async ({ page }) => {
  await page.goto("/?fps=2#/guide");
  await stepper(page).getByRole("button", { name: /計算を3Dから分ける/ }).click();
  const soil = panel(page).locator(".stats dd").last(), volume = async () => Number((await soil.textContent())!.replace(/m³$|,/g, ""));
  await expect(soil).toHaveText(/^[\d,]+m³$/, { timeout: 30_000 });
  const later = await volume();
  await compare(page).getByRole("button", { name: "いま" }).click();
  await expect.poll(volume).toBeLessThan(later);
});

test("段階の番号から好きな章へ飛び、「前へ」で戻れる", async ({ page }) => {
  await page.goto("/?fps=2#/guide");
  await stepper(page).getByRole("button", { name: /水深と断面を読む/ }).click();
  await expect(stepper(page).getByRole("button", { name: /水深と断面を読む/ })).toHaveAttribute("aria-current", "step");
  // 断面の章では、初めから引いてある断面が図になる
  const chart = panel(page).getByRole("img", { name: /^断面図/ });
  await expect(chart).toBeVisible({ timeout: 30_000 });
  await expect(chart).toBeInViewport({ ratio: 1 }); // 説明の下に隠れず、開いてすぐに全体が見える
  await compare(page).getByRole("button", { name: "断面なし" }).click();
  await expect(chart).toHaveCount(0);
  await panel(page).getByRole("button", { name: "前へ" }).click();
  await expect(panel(page).locator(".card.guide h2")).toHaveText("霞と仕上げを加える");
});

test("どの章でも、海の上を2か所押すと断面が出て、消せる", async ({ page }) => {
  await page.goto("/#/guide");
  await waitForPort(page);
  const p = panel(page), clear = p.getByRole("button", { name: "断面を消す" }), box = (await page.locator(".view canvas").boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.4, box.y + box.height * 0.6);
  await expect(p.getByText("終点を押してください")).toBeVisible();
  await page.mouse.click(box.x + box.width * 0.6, box.y + box.height * 0.65);
  await expect(p.getByRole("img", { name: /^断面図/ })).toBeInViewport();
  for (const end of ["A", "B"]) await expect(page.locator(".label-host").getByText(end, { exact: true })).toBeVisible(); // 図の両端が、3Dの線のどちら側か
  await clear.click();
  await expect(clear).toHaveCount(0);
});

test("海を描いていない章でも、指した所に見えている海底の水深を読む", async ({ page }) => {
  await page.goto("/#/guide");
  await waitForPort(page);
  await stepper(page).getByRole("button", { name: /高さを強調する/ }).click();
  await expect(page.locator(".exag")).toHaveText("海底の高さは5倍に強調して表示");
  await page.getByRole("button", { name: "自由に触る" }).click();
  await page.waitForTimeout(2500); // 視点が移り終わるまで
  const box = (await page.locator(".view canvas").boundingBox())!, readout = page.locator(".readout");
  const read = async () => {
    const depths: string[] = [];
    for (const [x, y] of [[0.5, 0.75], [0.7, 0.6], [0.3, 0.7]]) {
      await page.mouse.move(box.x + box.width * x - 200, 30); // 前の値が残らないように、いったん3Dの外へ出す
      await expect(readout).toHaveText("海の上を指すと水深を表示");
      await page.mouse.move(box.x + box.width * x, box.y + box.height * y);
      await expect(readout).toHaveText(/^水深 [\d.]+m$/);
      depths.push((await readout.textContent())!);
    }
    return depths;
  };
  // 色を付ける前（粘土）と付けたあとで、同じ視点・同じ所の水深は変わらない
  const clay = await read();
  await panel(page).getByRole("group", { name: "海の見え方" }).getByRole("button", { name: "水深", exact: true }).click();
  await expect(panel(page).getByRole("button", { name: "海底の色", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.waitForTimeout(1500); // 水が澄み終わるまで
  expect(await read()).toEqual(clay);
});

test("水深の色は、ライトでもダークでも同じに見える", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
  await page.goto("/#/guide");
  await waitForPort(page);
  await stepper(page).getByRole("button", { name: /水深を色にする/ }).click();
  const box = (await page.locator(".view canvas").boundingBox())!;
  const shoot = async () => {
    await page.waitForTimeout(2500); // 止まって、細かく描き直すまで
    const shot = await page.screenshot({ clip: { x: box.x + box.width * 0.5, y: box.y + box.height * 0.52, width: box.width * 0.3, height: box.height * 0.12 } });
    return page.evaluate(async (src) => {
      const image = new Image();
      image.src = src;
      await image.decode();
      const c = Object.assign(document.createElement("canvas"), { width: image.width, height: image.height }).getContext("2d")!;
      c.drawImage(image, 0, 0);
      return [...c.getImageData(0, 0, image.width, image.height).data];
    }, `data:image/png;base64,${shot.toString("base64")}`);
  };
  const light = await shoot();
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  const dark = await shoot();
  // 平均の差が、256段階のうち2段以内
  expect(dark.reduce((sum, v, i) => sum + Math.abs(v - light[i]), 0) / dark.length).toBeLessThan(2);
});

test("描き込みの段を変えても、見ている向きが変わらず、作り直す間も直前の絵が見えている", async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 600 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/?q=medium&fps=2#/guide"); // GPU の無い環境でも、中の段で描かせる
  await expect(page.locator(".view .veil")).toHaveCount(0, { timeout: 60_000 });
  await stepper(page).getByRole("button", { name: /端末に合わせる/ }).click();
  const heading = page.locator(".compass span"), box = (await page.locator(".view canvas").boundingBox())!;
  const degrees = async () => parseInt((await heading.textContent())!, 10);
  const apart = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);
  await page.waitForTimeout(1500); // 章の視点へ移るまで
  const start = await degrees();
  await page.mouse.move(box.x + 300, box.y + 200);
  await page.mouse.down();
  await page.mouse.move(box.x + 420, box.y + 200, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => apart(await degrees(), start), { timeout: 30_000 }).toBeGreaterThan(10);
  // 手を離したあとも惰性で少しずつ回っているので、押した瞬間の向きを、押すのと同時に読む
  const before = await compare(page).getByRole("button", { name: "低の段" }).evaluate((button: HTMLButtonElement) => {
    const deg = parseInt(document.querySelector(".compass span")!.textContent!, 10);
    button.click();
    return deg;
  });
  await expect(page.locator(".view .still")).toBeVisible();
  await expect(page.locator(".view .still")).toHaveCount(0, { timeout: 60_000 });
  await expect(page.locator(".statusbar")).toContainText("描き込みの段低");
  expect(apart(await degrees(), before)).toBeLessThanOrEqual(3); // 方位計の数字は、惰性の1コマぶん遅れることがある
});

test.describe("描き込みの段を変える途中で、データを読めなくなったとき", () => {
  test.use({ expectedErrors: [/Failed to load resource/] });
  test("直前の絵を外して理由を見せ、「もう一度読み込む」で戻れる", async ({ page }) => {
    await page.setViewportSize({ width: 1000, height: 600 });
    await page.goto("/?q=medium&fps=1#/guide");
    await expect(page.locator(".view .veil")).toHaveCount(0, { timeout: 60_000 });
    await stepper(page).getByRole("button", { name: /端末に合わせる/ }).click();
    await page.route("**/data/sites/**", (r) => r.abort());
    await compare(page).getByRole("button", { name: "低の段" }).click();
    const again = page.getByRole("button", { name: "もう一度読み込む" });
    await expect(again).toBeVisible({ timeout: 40_000 });
    await expect(page.locator(".view .still")).toHaveCount(0);
    await page.unroute("**/data/sites/**");
    await again.click();
    await waitForPort(page);
  });
});

test("自由に触る：表示を1つずつ切り替え、カメラを戻せる", async ({ page }) => {
  await page.goto("/?fps=2#/guide");
  await waitForPort(page);
  await page.getByRole("group", { name: "見かた" }).getByRole("button", { name: "自由に触る" }).click();
  await expect(stepper(page)).toHaveCount(0);
  const p = panel(page), toggle = (label: string) => p.getByRole("button", { name: label, exact: true });
  // 切り替えても絵が変わらない項目は押せず、理由が出ている（1章は、海を描いていない）
  for (const label of ["等深線", "波", "水の濁り"]) await expect(toggle(label)).toBeDisabled();
  await expect(p.getByText("波・水の濁り：「空と海」を入れると変わります")).toBeVisible();
  // 水深の色を選ぶと、海底に色が付き、格子と色の凡例が並んで出る
  await expect(toggle("海底の色")).toHaveAttribute("aria-pressed", "false");
  for (const label of ["必要水深との差", "水深"]) {
    const b = p.getByRole("group", { name: "海の見え方" }).getByRole("button", { name: label, exact: true });
    await b.click();
    await expect(b).toHaveAttribute("aria-pressed", "true");
  }
  await expect(toggle("海底の色")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("group", { name: "格子の凡例" })).toBeVisible();
  await expect(page.getByRole("group", { name: "色の凡例" })).toBeVisible();
  await p.getByRole("slider").fill("8");
  await expect(p.locator("output")).toHaveText("8倍");
  await expect(page.locator(".exag")).toHaveText("海底の高さは8倍に強調して表示");
  for (const label of ["格子の線", "等深線", "陸の写真", "空と海", "波", "霞と仕上げ", "区画", "名札", "海底の色"]) {
    const t = toggle(label);
    const before = await t.getAttribute("aria-pressed");
    await t.click();
    await expect(t).toHaveAttribute("aria-pressed", before === "true" ? "false" : "true");
  }
  await p.getByRole("button", { name: "カメラを戻す" }).click();
});

test("自由に触る：海の上を2か所押すと断面が出て、消せる", async ({ page }) => {
  await page.goto("/#/guide");
  await waitForPort(page);
  await page.getByRole("button", { name: "自由に触る" }).click();
  const p = panel(page);
  await expect(p.getByText("海の上を2か所押すと、その間の断面を表示")).toBeVisible();
  const box = (await page.locator(".view canvas").boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.4, box.y + box.height * 0.6);
  await expect(p.getByText("終点を押してください")).toBeVisible();
  await page.mouse.click(box.x + box.width * 0.6, box.y + box.height * 0.65);
  await expect(p.getByRole("img", { name: /^断面図/ })).toBeVisible();
  await p.getByRole("button", { name: "断面を消す" }).click();
  await expect(p.getByText("海の上を2か所押すと、その間の断面を表示")).toBeVisible();
});

test("計測：描く重さを測って記録し、表をコピーし、消せる", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/#/guide");
  await waitForPort(page);
  await page.getByRole("button", { name: "自由に触る" }).click();
  const p = panel(page), measure = p.getByRole("button", { name: "この条件で測る" });
  for (const n of [1, 2]) {
    await measure.click();
    await expect(p.locator("table.log tbody tr")).toHaveCount(n, { timeout: 30_000 });
  }
  await p.getByRole("button", { name: "表をコピー" }).click();
  await expect(p.getByText("Markdownの表をコピーしました")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/\|.*海底の格子.*\|/);
  await p.getByRole("button", { name: "記録を消す" }).click();
  await expect(p.locator("table.log")).toHaveCount(0);
  await expect(p.getByRole("button", { name: "表をコピー" })).toBeDisabled();
});
