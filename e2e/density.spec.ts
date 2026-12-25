// 画素の密度が違うモニターへ窓を移したときに、3Dの細かさが付いてくるか
import { expect, test } from "./fixtures";

const SIZE = { width: 480, height: 400 };
test.use({ viewport: SIZE });

for (const [name, hash, canvas, limit] of [
  ["業務の画面", "#/", ".view canvas", 1.5],
  ["地震の隆起", "#/noto", ".view canvas", 1.5],
  ["潜る", "#/dive?sea=blue-cave", ".dive canvas", 1.75],
] as const) {
  test(`${name}：密度の違うモニターへ移すと、3Dの細かさが変わる`, async ({ page }) => {
    test.slow(); // 携帯の段は、ソフトウェア描画では1コマに時間がかかる
    const cdp = await page.context().newCDPSession(page);
    const move = (deviceScaleFactor: number) => cdp.send("Emulation.setDeviceMetricsOverride", { ...SIZE, deviceScaleFactor, mobile: false });
    const density = () => page.locator(canvas).first().evaluate((c: HTMLCanvasElement) => c.width / c.clientWidth);
    await page.goto(`/?q=medium&fps=1${hash}`);
    await expect(page.locator(canvas).first()).toBeVisible();
    await expect.poll(density, { timeout: 60_000 }).toBeCloseTo(1, 1);
    await move(2);
    await expect.poll(density, { timeout: 60_000 }).toBeCloseTo(limit, 1);
    await move(1);
    await expect.poll(density, { timeout: 60_000 }).toBeCloseTo(1, 1);
  });
}
