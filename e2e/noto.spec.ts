// 地震の隆起（#/noto）：地震前→後の切り替え、色、地点と断面、断層の倍率、測深CSVの読み込み
import { test, expect } from "./fixtures";

test.beforeEach(() => { test.slow(); });

const panel = (page: import("@playwright/test").Page) => page.locator("aside.panel");

test("見出しから開き、地震後は鹿磯の周りで約4m隆起して海から陸になった所がある", async ({ page }) => {
  const warnings: string[] = [];
  page.on("console", (m) => { if (m.text().startsWith("THREE.")) warnings.push(m.text()); });
  await page.goto("/");
  await page.getByRole("navigation", { name: "画面" }).getByRole("link", { name: "地震の隆起" }).click();
  await expect(page).toHaveURL(/#\/noto/);
  await expect(page).toHaveTitle("地震の隆起｜港の水深管理");
  const p = panel(page);
  const stat = (name: string) => p.locator(".stats div").filter({ hasText: name }).locator("dd");
  await expect(stat("この範囲の最大隆起")).toHaveText(/^4\.\d\dm$/);
  await expect(stat("海から陸になった面積")).not.toHaveText(/^(—|0\.0ha)$/);
  await expect(page.locator(".zlabel", { hasText: "鹿磯漁港" })).toBeAttached();

  // 地震前に戻すと隆起も離水も0
  const slider = p.getByRole("slider", { name: "地震前から地震後までの変化" });
  await slider.fill("0");
  await expect(p.locator("output").first()).toHaveText("地震前");
  await expect(stat("この範囲の最大隆起")).toHaveText("0.00m");
  await expect(stat("海から陸になった面積")).toHaveText("0.0ha");

  // 再生すると地震後まで進む
  await p.getByRole("button", { name: "再生" }).click();
  await expect(p.locator("output").first()).toHaveText("地震後", { timeout: 15_000 });
  expect(warnings).toEqual([]);
});

test("色・強調・表示を切り替え、地点と断面を選べる", async ({ page }) => {
  await page.goto("/#/noto");
  const p = panel(page);
  await expect(p.locator(".stats dd").first()).toHaveText(/m$/);
  await p.getByRole("button", { name: "隆起の量" }).click();
  await expect(p.getByRole("button", { name: "隆起の量" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("色の凡例")).toContainText("4.5m");
  await expect(page.getByLabel("色の凡例")).toContainText("斜線は海");
  for (const name of ["海面", "海岸線（前・後）"]) {
    const t = p.getByRole("button", { name, exact: true });
    await t.click();
    await expect(t).toHaveAttribute("aria-pressed", "false");
  }

  const canvas = page.locator(".view canvas");
  const box = (await canvas.boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.45, box.y + box.height * 0.5);
  await expect(p.locator(".stats.two")).toContainText("隆起");
  // 指を離しても（ポインターが3Dの外へ出ても）、選んだ地点の高さを3Dの上に残す
  await page.mouse.move(box.x + box.width / 2, box.y - 10);
  await expect(page.locator(".view .readout")).toContainText(/→.*隆起 \d\.\d\dm/);
  await page.mouse.click(box.x + box.width * 0.6, box.y + box.height * 0.45);
  await expect(p.getByRole("img", { name: /^断面図。長さ\d+m、最大の隆起/ })).toBeVisible();
  await p.getByRole("button", { name: "断面を消す" }).click();
  await expect(p.getByText("地形を2回クリックすると")).toBeVisible();
});

test("キーボードだけで、真ん中の印の所の高さと断面を見られる", async ({ page }) => {
  await page.goto("/#/noto");
  await expect(page.getByText("地形と写真を読み込み中")).toBeHidden({ timeout: 30_000 });
  const canvas = page.locator(".view canvas"), graph = panel(page).getByRole("img", { name: /^断面図。長さ[1-9]\d*m/ });
  await page.locator(".wide-btn").focus();
  await page.keyboard.press("Tab");
  await canvas.focus();
  await expect(page.locator(".view .aim")).toHaveCSS("visibility", "visible");
  await page.keyboard.press("Enter");
  await expect(page.locator(".view .readout")).toContainText(/→.*隆起/);
  // 同じ所をもう一度押しても、長さの無い断面にはならない
  await page.keyboard.press("Enter");
  await expect(panel(page).getByText("終点を")).toBeVisible();
  for (let i = 0; i < 6; i++) await page.keyboard.press("ArrowRight");
  await expect(async () => {
    await page.keyboard.press("Enter");
    await expect(graph).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 20_000 });
});

test.describe("指で操作する端末", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test("2本指で拡大しても断面の点を置かず、1本指で押すと置く", async ({ page }) => {
    await page.goto("/#/noto");
    await expect(page.getByText("地形と写真を読み込み中")).toBeHidden({ timeout: 30_000 });
    const cdp = await page.context().newCDPSession(page), hint = panel(page).getByText("地形を2回タップすると");
    const send = (type: "touchStart" | "touchMove" | "touchEnd", ...points: [number, number, number][]) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points.map(([id, x, y]) => ({ id, x, y })) });
    // 後から触れた指を止めたまま、先の指で広げて、止めていた指から離す
    await send("touchStart", [1, 160, 260]);
    await send("touchStart", [1, 160, 260], [2, 230, 260]);
    for (const x of [140, 120, 100]) await send("touchMove", [1, x, 260], [2, 230, 260]);
    await send("touchMove", [1, 100, 260]); // 並びから外した指は、離したことになる
    await send("touchEnd");
    await expect(hint).toBeVisible();
    await page.touchscreen.tap(200, 260);
    await expect(hint).toHaveCount(0);
    await expect(page.locator(".view .readout")).toContainText(/→.*隆起/);
  });
});

test.describe("地形のデータを読めないとき", () => {
  test.use({ expectedErrors: [/Failed to load resource/] });
  test("理由を出し、「もう一度読み込む」で戻れる", async ({ page }) => {
    await page.route("**/noto/**", (r) => r.abort());
    await page.goto("/#/noto");
    const again = page.getByRole("button", { name: "もう一度読み込む" });
    await expect(again).toBeVisible();
    await page.unroute("**/noto/**");
    await again.click();
    await expect(page.locator(".view .fallback")).toHaveCount(0);
    await expect(page.getByText("地形と写真を読み込み中")).toBeHidden({ timeout: 30_000 });
    await expect(page.locator(".zlabel", { hasText: "鹿磯漁港" })).toBeAttached();
  });
});

test("写真の日付と、途中は計算でつないだことと、高さの強調を、いつも3Dの上に書く", async ({ page }) => {
  await page.goto("/#/noto");
  const p = panel(page), legend = page.getByLabel("色の凡例"), exag = page.locator(".view .exag");
  const slider = p.getByRole("slider", { name: "地震前から地震後までの変化" });
  await expect(page.getByText("地形と写真を読み込み中")).toBeHidden({ timeout: 30_000 });
  await expect(p.getByRole("button", { name: "写真", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(legend).toContainText("地震後（2024年1月11日）");
  await slider.fill("50");
  await expect(legend).toContainText("途中は計算でつないだ姿");
  // 途中と地震前の海の底は、地震後の写真の色を借りている。海面を消したときに書く
  await expect(legend).not.toContainText("海の底の色は地震後の写真から");
  await p.getByRole("button", { name: "海面", exact: true }).click();
  await expect(legend).toContainText("海の底の色は地震後の写真から");
  await slider.fill("0");
  await expect(legend).toContainText("地震前（2020年8〜10月）");
  // はじめは実寸。強調したら、倍率と、数値は実際の値であることを書く
  await expect(exag).toHaveText("高さは実寸");
  await p.getByRole("slider", { name: "地形の高さの強調" }).fill("3");
  await expect(exag).toHaveText("高さ3倍に強調（数値は実際の値）");
});

test("すべり量の倍率で規模と隆起が変わる", async ({ page }) => {
  await page.goto("/#/noto");
  const p = panel(page);
  const max = p.locator(".stats div").filter({ hasText: "この範囲の最大隆起" }).locator("dd");
  await expect(max).toHaveText(/^4\./);
  await p.getByRole("slider", { name: "すべり量の倍率" }).fill("50");
  await expect(max).toHaveText(/^2\./);
  await expect(p.getByText(/規模 Mw 7\.\d\d/)).toBeVisible();
  // 観測に合わせた値から変えたら、実際に起きた姿ではないと書き、「地震後」とは呼ばない
  const legend = page.getByLabel("色の凡例");
  await expect(legend).toContainText("すべり量50%の計算（実際に起きた姿ではない）");
  await expect(legend).toContainText("この計算の海岸線");
  await expect(legend).not.toContainText("地震後");
  // 色を「隆起の量」にしても、同じ断りを残す
  await p.getByRole("button", { name: "隆起の量" }).click();
  await expect(legend).toContainText("すべり量50%の計算（実際に起きた姿ではない）");
  // 地震前に戻すと、すべり量は効いていないので、断りも出さない
  await p.getByRole("slider", { name: "地震前から地震後までの変化" }).fill("0");
  await expect(legend).not.toContainText("すべり量");
});

test("断面の線と両端の札は、高さの強調を変えると、地面と一緒に動く", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/?fps=5#/noto");
  await expect(page.getByText("地形と写真を読み込み中")).toBeHidden({ timeout: 30_000 });
  const p = panel(page), box = (await page.locator(".view canvas").boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.45, box.y + box.height * 0.42);
  await page.mouse.click(box.x + box.width * 0.2, box.y + box.height * 0.3); // 山の上
  await expect(p.getByRole("img", { name: /^断面図/ })).toBeVisible();
  const height = async () => (await page.locator(".slabel", { hasText: "B" }).boundingBox())!.y;
  /** 札が止まるまで待って、その高さを返す */
  const settled = async () => { let last = NaN; await expect.poll(async () => { const now = await height(), same = now === last; last = now; return same; }, { intervals: [500], timeout: 20_000 }).toBe(true); return last; };
  const flat = await settled();
  await p.getByRole("slider", { name: "地形の高さの強調" }).fill("3");
  await expect.poll(height, { timeout: 20_000 }).toBeLessThan(flat - 10);
  const after = await settled();
  // 値を動かして線を引き直させても、同じ所にある
  const slider = p.getByRole("slider", { name: "地震前から地震後までの変化" });
  await slider.fill("99");
  await slider.fill("100");
  expect(Math.abs(await settled() - after)).toBeLessThanOrEqual(2);
});

test("いちばん遠くまで離れても、水平線に黒い帯が出ない", async ({ page }) => {
  await page.goto("/?q=low#/noto");
  await expect(page.getByText("地形と写真を読み込み中")).toBeHidden({ timeout: 30_000 });
  const box = (await page.locator(".view canvas").boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
  for (let i = 0; i < 30; i++) await page.mouse.wheel(0, 600);
  await page.waitForTimeout(1500);
  // 左右の板にかからない、まん中の縦1列の帯を、行ごとの明るさにする
  const shot = await page.screenshot({ clip: { x: box.x + box.width * 0.5, y: box.y + 90, width: 40, height: box.height - 180 } });
  const darkest = await page.evaluate(async (data) => {
    const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
    const c = Object.assign(document.createElement("canvas"), { width: 1, height: image.height }).getContext("2d")!;
    c.drawImage(image, 0, 0, 1, image.height);
    const { data: rgba } = c.getImageData(0, 0, 1, image.height);
    return Math.min(...Array.from({ length: image.height }, (_, y) => (rgba[y * 4] + rgba[y * 4 + 1] + rgba[y * 4 + 2]) / 3));
  }, shot.toString("base64"));
  expect(darkest).toBeGreaterThan(30);
});

test("測深のCSVを読み込むと、海底の一部を置き換える", async ({ page }) => {
  await page.goto("/#/noto");
  const p = panel(page);
  await expect(p.locator(".stats dd").first()).toHaveText(/m$/);
  const csv = "lon,lat,depth\n136.7200,37.2850,8.5\n136.7210,37.2855,9.0\n140,40,3\n";
  await p.locator('input[type="file"]').setInputFiles({ name: "soundings.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await expect(p.getByRole("status", { name: "測深の読み込み" })).toHaveText(/2点の測深で海底を置き換えました/);
});

test("展示会モードの能登の場面でも、写真の日付と海岸線の説明を出す", async ({ page }) => {
  await page.goto("/#/showcase");
  // 港の3Dの読み込みが終わってから、能登の場面を選ぶ
  await expect(page.locator(".view canvas")).toBeVisible();
  await expect(page.locator(".view .veil")).toHaveCount(0, { timeout: 30_000 });
  // キーを見張り始めるのは表示の少しあとなので、場面が替わるまで押し直す
  await expect(async () => {
    await page.keyboard.press("7");
    await expect(page.getByRole("group", { name: "展示会モード" }).locator(".cap")).toHaveText("能登半島地震の隆起（2024年）", { timeout: 3000 });
  }).toPass({ timeout: 20_000 });
  // 場面を止めても、地震後まで動く。地震後の写真に替わるのを待つ
  await page.keyboard.press(" ");
  const note = page.locator(".showcase-uplift .legend");
  await expect(note).toContainText("写真は地震後（2024年1月11日）", { timeout: 30_000 });
  await expect(note).toContainText("地震前の海岸線");
  await expect(note).toContainText("地震後の海岸線");
  await expect(note).toContainText("出典：国土地理院の空中写真と標高タイルを加工");
});
