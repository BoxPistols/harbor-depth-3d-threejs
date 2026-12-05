// 技術ガイド：章ごとに読む・自由に触る・表示の切り替え・断面・計測
import { test, expect } from "./fixtures";
import type { Page } from "@playwright/test";

const CHAPTERS = ["格子の水深データ", "高さを強調する", "水深を色にする", "陰影と影", "水面（GLSL）", "水中の表現", "地点の水深と断面", "測って比べる", "業務の対象物を重ねる", "業務の計算とデータの持ち方", "ReactとThree.jsの分担"];
const panel = (page: Page) => page.locator("aside.panel");

// 3D をソフトウェアで描くため、章の切り替えや表示の変更に時間がかかる
test.beforeEach(() => { test.slow(); });
test.use({ screenshot: "only-on-failure" });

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

test("全11章を「次へ」で読み進め、最後に業務の画面へ進める", async ({ page }) => {
  await page.goto("/#/guide");
  const card = panel(page).locator(".card.guide");
  for (let i = 0; i < CHAPTERS.length; i++) {
    await expect(card.locator(".count")).toHaveText(`${i + 1} / ${CHAPTERS.length}`);
    await expect(card.getByRole("heading", { level: 2 })).toHaveText(CHAPTERS[i]);
    await expect(card.getByRole("button", { name: "前へ" })).toBeEnabled({ enabled: i > 0 });
    // コードの要点を開ける
    await card.getByText("コードの要点").click();
    await expect(card.locator("pre code")).not.toBeEmpty();
    if (i < CHAPTERS.length - 1) await card.getByRole("button", { name: "次へ" }).click();
  }
  const link = card.getByRole("link", { name: "業務の画面へ" });
  // 押す位置のいちばん手前にある要素を記録する（CIでだけ移れないことがあったため）
  const box = await link.boundingBox();
  const top = box && await page.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y); return e ? `${e.tagName}.${e.className}` : "none"; }, [box.x + box.width / 2, box.y + box.height / 2]);
  console.log("業務の画面へ:", JSON.stringify(box), top);
  await link.click();
  console.log("押したあとのURL:", page.url());
  await expect(page).toHaveURL(/#\/$/);
  await expect(page).toHaveTitle("港の水深管理");
});

test("段階の番号から好きな章へ飛び、「前へ」で戻れる", async ({ page }) => {
  await page.goto("/#/guide");
  const stepper = page.getByRole("navigation", { name: "ガイドの段階" });
  await stepper.getByRole("button", { name: /地点の水深と断面/ }).click();
  await expect(stepper.getByRole("button", { name: /地点の水深と断面/ })).toHaveAttribute("aria-current", "step");
  // 断面の章では断面の欄が出て、線が描かれる
  await expect(panel(page).getByRole("heading", { name: "断面", exact: true })).toBeVisible();
  await panel(page).getByRole("button", { name: "前へ" }).click();
  await expect(panel(page).locator(".card.guide h2")).toHaveText("水中の表現");
});

test("自由に触る：表示を切り替え、カメラを戻せる", async ({ page }) => {
  await page.goto("/#/guide");
  await page.getByRole("group", { name: "見かた" }).getByRole("button", { name: "自由に触る" }).click();
  await expect(page.getByRole("navigation", { name: "ガイドの段階" })).toHaveCount(0);
  const p = panel(page);
  const res = p.getByRole("group", { name: "格子の細かさ" });
  // いちばん細かい格子は描くのが重いので、最後は粗い格子に戻してから続ける
  for (const label of ["512×512", "256×256", "128×128"]) {
    const b = res.getByRole("button", { name: label });
    await b.click();
    await expect(b).toHaveAttribute("aria-pressed", "true");
  }
  const range = p.getByRole("slider");
  await range.fill("10");
  await expect(p.locator("output")).toHaveText("10倍");
  await expect(page.locator(".exag")).toHaveText("高さは10倍に強調して表示");
  for (const label of ["水深の色", "必要水深との差", "影", "網目", "水面", "光の揺らぎ", "深さで暗く"]) {
    const t = p.getByRole("button", { name: label, exact: true });
    const before = await t.getAttribute("aria-pressed");
    await t.click();
    await expect(t).toHaveAttribute("aria-pressed", before === "true" ? "false" : "true");
  }
  await p.getByRole("button", { name: "カメラを戻す" }).click();
});

test("自由に触る：地形を2回クリックすると断面が出て、消せる", async ({ page }) => {
  await page.goto("/#/guide");
  await page.getByRole("button", { name: "自由に触る" }).click();
  const p = panel(page);
  await expect(p.getByText("地形を2回クリックすると、その間の断面を表示")).toBeVisible();
  const canvas = page.locator(".view canvas");
  await expect(page.locator(".zlabel").first()).toBeAttached({ timeout: 20_000 });
  const box = (await canvas.boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.4, box.y + box.height * 0.55);
  await expect(p.getByText("終点をクリック")).toBeVisible();
  await page.mouse.click(box.x + box.width * 0.6, box.y + box.height * 0.65);
  await expect(p.getByRole("img", { name: /^断面図/ })).toBeVisible();
  await p.getByRole("button", { name: "断面を消す" }).click();
  await expect(p.getByText("地形を2回クリックすると、その間の断面を表示")).toBeVisible();
});

test("計測：条件を記録し、表をコピーし、消せる", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/#/guide");
  await page.getByRole("button", { name: "自由に触る" }).click();
  const p = panel(page);
  const rec = p.getByRole("button", { name: "この条件で記録" });
  await expect(rec).toBeEnabled({ timeout: 20_000 });
  await rec.click();
  await rec.click();
  await expect(p.locator("table.log tbody tr")).toHaveCount(2);
  await p.getByRole("button", { name: "表をコピー" }).click();
  await expect(p.getByText("Markdownの表をコピーしました")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/\|.*格子.*\|/);
  await p.getByRole("button", { name: "記録を消す" }).click();
  await expect(p.locator("table.log")).toHaveCount(0);
  await expect(p.getByRole("button", { name: "表をコピー" })).toBeDisabled();
});
