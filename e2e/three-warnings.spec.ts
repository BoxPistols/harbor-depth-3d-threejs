// Three.js の非推奨・廃止の警告（console.warning）が出ないこと
// fixtures は console.error だけを見ているので、ここでは warning も集めて確かめる
import { test, expect, waitForScene } from "./fixtures";
import type { Page } from "@playwright/test";

/** Three.js が出す警告（"THREE." で始まる）だけを集める。ソフトウェア描画の GL の報告は対象外 */
function collectThreeWarnings(page: Page) {
  const warnings: string[] = [];
  page.on("console", (m) => {
    if ((m.type() === "warning" || m.type() === "error") && m.text().startsWith("THREE.")) warnings.push(m.text());
  });
  return warnings;
}

test.beforeEach(() => { test.slow(); });

// 業務の画面・技術ガイド・展示会モードは、描く回数を抑えずに（ふだんの見え方で）確かめる
test.describe("描く回数を抑えない", () => {
  test.use({ fps: 0 });

  test("業務の画面の3Dを開いても Three.js の警告が出ない", async ({ page }) => {
    const warnings = collectThreeWarnings(page);
    await page.goto("/");
    await waitForScene(page);
    await page.waitForTimeout(1000); // 数フレーム描かせる
    expect(warnings, "THREE.Clock や PCFSoftShadowMap などの警告が出ていないこと").toEqual([]);
  });

  test("技術ガイドで描き方を足していっても Three.js の警告が出ない", async ({ page }) => {
    const warnings = collectThreeWarnings(page);
    await page.goto("/#/guide");
    const card = page.locator("aside.panel .card.guide");
    await expect(page.locator(".view canvas")).toBeVisible();
    await expect(page.locator(".view .veil")).toHaveCount(0, { timeout: 30_000 });
    // 粘土の海底 → 色 → 空と海 → 写真 → 波 → 霞まで進める
    for (const title of ["高さを強調する", "水深を色にする", "空と日差しを計算する", "影を落とす", "写真を貼る", "波を作る", "水の濁りを加える", "霞と仕上げを加える"]) {
      await card.getByRole("button", { name: "次へ" }).click();
      await expect(card.getByRole("heading", { level: 2 })).toHaveText(title);
    }
    await page.waitForTimeout(1000);
    expect(warnings, "THREE.Clock や PCFSoftShadowMap などの警告が出ていないこと").toEqual([]);
  });

  test("展示会モード（水中の質感・航跡の再生・自動の回転）でも Three.js の警告が出ない", async ({ page }) => {
    const warnings = collectThreeWarnings(page);
    await page.goto("/#/showcase");
    // 最初の場面（測深のスキャン）は区画の名前のラベルを出さないので、3Dの表示を待ち、航跡の再生と水中の場面へ番号のキーで移る
    await expect(page.locator(".view canvas")).toBeVisible();
    await page.waitForTimeout(1500);
    for (const key of ["4", "6"]) {
      await page.keyboard.press(key);
      await page.waitForTimeout(1500);
    }
    expect(warnings).toEqual([]);
  });
});

// 潜る画面は、いちばん細かい描き方（?q=high）で開き、ふだんのシェーダーが組み立てられて描けることを確かめる。
// ソフトウェア描画では、架空の海だと1コマに10〜20秒かかるので、画面を小さくし、次のコマは20秒あける
const FINEST = "/?q=high&fps=0.05#/dive";
/** 頼んだ描画が終わるまで待つ。待たずに閉じると、裏で描き続けて、次のテストの画面が何十秒も始まらない */
const drawn = (page: Page) => page.locator(".dive canvas").evaluate((canvas: HTMLCanvasElement) => {
  const gl = canvas.getContext("webgl2")!;
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
});

test("潜る画面（水中の光・構造物・魚の群れのシェーダー）でもThree.jsの警告が出ない", async ({ page }) => {
  const warnings = collectThreeWarnings(page);
  await page.setViewportSize({ width: 480, height: 320 });
  await page.goto(FINEST);
  await page.getByRole("dialog", { name: "潜るポイントを選ぶ" }).getByRole("button", { name: /沖の防波堤のすそ/ }).click();
  await expect(page.locator(".dive-gauges")).toBeVisible();
  await page.waitForTimeout(1500);
  await drawn(page);
  expect(warnings).toEqual([]);
});

for (const [sea, name] of [["blue-cave", "青の洞窟"], ["tropical", "南国の海"]]) {
  test(`潜る画面の架空の海（${name}）でもThree.jsの警告が出ない`, async ({ page }) => {
    const warnings = collectThreeWarnings(page);
    await page.setViewportSize({ width: 160, height: 110 });
    await page.goto(`${FINEST}?sea=${sea}`);
    await expect(page.locator(".dive-gauges")).toContainText(`${name}（架空の海）`, { timeout: 60_000 });
    await page.waitForTimeout(1500);
    await drawn(page);
    expect(warnings).toEqual([]);
  });
}
