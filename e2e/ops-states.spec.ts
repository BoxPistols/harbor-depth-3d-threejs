// 業務の画面：表示の状態が混ざらず、途中で失敗しても立て直せる
import { test, expect, ui, waitForScene } from "./fixtures";

test("必要水深を、消してから打ち直せる。使えない値は離れると元に戻る", async ({ page }) => {
  const u = ui(page);
  await page.goto("/?fps=1");
  await u.item(/中の航路/).click();
  const need = u.detail.getByLabel("必要水深（仮）");
  await need.click();
  await need.press("End");
  await need.press("Backspace");
  await expect(need).toHaveValue("");
  await need.pressSequentially("6");
  await expect(u.detail.getByText("必要水深 6.0m に")).toBeVisible();
  await need.fill("99");
  await need.blur();
  await expect(need).toHaveValue("6");
});

test("「掘ったあと」の表示は、立場を変えると終わる", async ({ page }) => {
  const u = ui(page);
  await page.goto("/?fps=1");
  await u.item(/中の航路/).click();
  await u.detail.getByRole("button", { name: "掘ったあとの海底を3Dで見る" }).click();
  await expect(u.detail.getByText("掘ったあと", { exact: true })).toBeVisible();
  await u.role("漁業者").click();
  await u.item(/中の航路/).click();
  await expect(u.detail.getByRole("img", { name: /^断面図/ })).toBeVisible();
  await expect(u.detail.getByText("掘ったあと", { exact: true })).toHaveCount(0);
});

test("区画の名札をキーボードで選んでも、フォーカスが名札に残る", async ({ page }) => {
  await page.goto("/");
  await waitForScene(page);
  const label = page.locator(".zlabel", { hasText: "荷さばき所の前" });
  await label.focus();
  await label.press("Enter");
  await expect(label).toHaveAttribute("aria-pressed", "true");
  await expect(label).toBeFocused();
});

test.describe("3Dのデータを読めないとき", () => {
  test.use({ expectedErrors: [/Failed to load resource/] });
  test("理由を伝え、読み直すと3Dが出る", async ({ page }) => {
    let broken = true;
    await page.route("**/data/sites/fukude/land.bin*", (route) => (broken ? route.abort() : route.continue()));
    await page.goto("/");
    await expect(page.getByText("3Dのデータを読み込めませんでした。通信の状態を確かめてください。")).toBeVisible();
    await expect(page.getByText("WebGLが使えない")).toHaveCount(0);
    broken = false;
    await page.locator(".view").getByRole("button", { name: "もう一度読み込む" }).click();
    await waitForScene(page);
  });
});

test("描画の環境が失われて戻っても、3Dが出続ける", async ({ page }) => {
  await page.goto("/");
  await waitForScene(page);
  const canvas = page.locator(".view canvas");
  /** 3Dの真ん中あたりの、赤・緑・青の平均 */
  const colour = async () => {
    const box = (await canvas.boundingBox())!;
    const shot = await page.screenshot({ clip: { x: box.x + box.width * 0.35, y: box.y + box.height * 0.6, width: box.width * 0.3, height: box.height * 0.25 } });
    return page.evaluate(async (src) => {
      const image = new Image();
      image.src = src;
      await image.decode();
      const c = new OffscreenCanvas(1, 1).getContext("2d")!;
      c.drawImage(image, 0, 0, 1, 1);
      return [...c.getImageData(0, 0, 1, 1).data].slice(0, 3);
    }, `data:image/png;base64,${shot.toString("base64")}`);
  };
  // 街・山・船は、港が見えてから順に足される。色が落ち着いてから、比べる元にする
  let before = await colour(), last = [NaN, NaN, NaN];
  await expect.poll(async () => { last = before; await page.waitForTimeout(1600); before = await colour(); return Math.max(...before.map((v, i) => Math.abs(v - last[i]))); }, { timeout: 25_000 }).toBeLessThan(2);
  await canvas.evaluate(async (c: HTMLCanvasElement) => {
    const lose = c.getContext("webgl2")!.getExtension("WEBGL_lose_context")!;
    const back = new Promise((r) => c.addEventListener("webglcontextrestored", r, { once: true }));
    lose.loseContext();
    await new Promise((r) => setTimeout(r, 300));
    lose.restoreContext();
    await back;
  });
  await expect(page.locator(".zlabel:visible").first()).toBeVisible();
  // 名札は HTML なので、3Dが真っ黒でも残る。3Dの色も、前と同じくらいに戻ることを見る
  await expect.poll(async () => Math.max(...(await colour()).map((v, i) => Math.abs(v - before[i]))), { timeout: 20_000 }).toBeLessThan(16);
});
