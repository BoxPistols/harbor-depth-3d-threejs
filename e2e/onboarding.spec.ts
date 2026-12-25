// はじめての人への案内：自動では開かない案内・立場ごとのツアー・使い方の引き出し
import type { Page } from "@playwright/test";
import { test, expect, ui, waitForScene } from "./fixtures";

test.describe("はじめての方への案内", () => {
  const openWelcome = async (page: Page) => {
    await ui(page).detail.getByRole("button", { name: /はじめての方へ/ }).click();
    const dialog = page.getByRole("dialog", { name: "港の水深管理" });
    await expect(dialog).toBeVisible();
    return dialog;
  };

  test("初めて開いても案内の窓は自動で出ない", async ({ page }) => {
    await page.goto("/");
    await expect(ui(page).heading()).toHaveText("港の全体");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("「はじめての方へ」から開き、「案内なしで触る」で閉じる", async ({ page }) => {
    await page.goto("/");
    const dialog = await openWelcome(page);
    await dialog.getByRole("button", { name: "案内なしで触る" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("窓の外を押すと閉じる。中の余白を押したときと、文字をなぞって外で離したときは、閉じない", async ({ page }) => {
    await page.goto("/");
    const dialog = await openWelcome(page), r = (await dialog.boundingBox())!;
    await page.mouse.click(r.x + 10, r.y + r.height / 2); // 左の余白
    await expect(dialog).toBeVisible();
    const title = (await dialog.getByRole("heading", { level: 2 }).boundingBox())!;
    await page.mouse.move(title.x + 5, title.y + title.height / 2);
    await page.mouse.down();
    await page.mouse.move(r.x - 40, title.y);
    await page.mouse.up();
    await expect(dialog).toBeVisible();
    await page.mouse.click(r.x - 40, r.y + 40);
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("Escでも閉じられる", async ({ page }) => {
    await page.goto("/");
    await openWelcome(page);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("立場を選ぶと、その立場のツアーが始まる", async ({ page }) => {
    await page.goto("/");
    const dialog = await openWelcome(page);
    await dialog.getByRole("button", { name: /データ収集/ }).click();
    const tour = page.getByRole("dialog", { name: "協力漁船の一覧" });
    await expect(tour).toBeVisible();
    await expect(ui(page).role("データ収集")).toHaveAttribute("aria-pressed", "true");
  });
});

test.describe("キーボードの位置", () => {
  test("窓を閉じると、開いたボタンへ戻る", async ({ page }) => {
    await page.goto("/");
    const windows = [
      [page.getByRole("button", { name: "使い方" }), "使い方"],
      [page.getByRole("button", { name: /^お知らせ/ }), "お知らせ"],
      [ui(page).detail.getByRole("button", { name: /はじめての方へ/ }), "福田漁港の水深管理"],
      [page.getByRole("contentinfo").getByRole("button", { name: /出典/ }), "データの出典と、仮の値"],
    ] as const;
    for (const [button, name] of windows) {
      await button.focus();
      await page.keyboard.press("Enter");
      await expect(page.getByRole("dialog", { name })).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(button, name).toBeFocused();
    }
  });

  test("ツアーの間は、Tabで札の外へ出ない。終えると、使い方のボタンへ戻る", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "使い方" }).click();
    await page.getByRole("dialog", { name: "使い方" }).getByRole("button", { name: /漁港の管理者/ }).click();
    await expect(page.locator(".tour-card")).toBeVisible();
    for (const key of ["Tab", "Tab", "Tab", "Shift+Tab", "Shift+Tab", "Shift+Tab", "Shift+Tab"]) {
      await page.keyboard.press(key);
      await expect(page.locator(".tour-card button:focus")).toHaveCount(1);
    }
    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: "使い方" })).toBeFocused();
  });

  test("詳細の中のボタンで中身が入れ替わると、新しい見出しへ移る", async ({ page }) => {
    await page.goto("/");
    await ui(page).detail.getByRole("button", { name: /最初に対応する区画/ }).focus();
    await page.keyboard.press("Enter");
    await expect(ui(page).heading()).toHaveText("中の航路");
    await expect(ui(page).heading()).toBeFocused();
    // 一覧で別の行を選んでから詳細を閉じると、その行へ戻る
    const row = ui(page).item(/東の泊地/);
    await row.focus();
    await page.keyboard.press("Enter");
    await ui(page).detail.getByRole("button", { name: "区画の選択をやめる" }).focus();
    await page.keyboard.press("Enter");
    await expect(ui(page).heading()).toHaveText("港の全体");
    await expect(row).toBeFocused();
  });

  test("記録を作って保存すると、保存ボタンに残る", async ({ page }) => {
    const u = ui(page), save = u.detail.getByRole("button", { name: /^保存/ });
    await page.goto("/");
    await u.item(/中の航路/).click();
    await u.detail.getByRole("button", { name: "しゅんせつ要望を作る" }).click();
    await save.focus();
    await page.keyboard.press("Enter");
    await expect(u.detail).toContainText("保存しました");
    await expect(save).toBeFocused();
    // 保存済みの記録を書き足して、もう一度保存したとき
    await u.detail.locator("textarea").fill("書き足し");
    await save.focus();
    await page.keyboard.press("Enter");
    await expect.poll(() => page.evaluate(() => JSON.stringify({ ...localStorage }).includes("書き足し"))).toBe(true);
    await expect(save).toBeFocused();
  });

  test("Enterで選んだ所の水深は、時期を変えると出し直す", async ({ page }) => {
    const depth = page.locator(".readout .ro-depth");
    await page.goto("/");
    await waitForScene(page);
    await ui(page).item(/中の航路/).click();
    await page.locator(".view canvas").focus();
    await expect(async () => {
      await page.keyboard.press("Enter");
      await expect(depth).toContainText("水深", { timeout: 1000 });
    }).toPass({ timeout: 20_000 });
    const before = await depth.textContent();
    await page.getByRole("group", { name: "いつの見込みか" }).getByRole("slider").fill("5");
    await expect(depth).toContainText("水深");
    await expect(depth).not.toHaveText(before!);
  });

  test("断面を引き始めると3Dへ移り、「引き直す」でも移る", async ({ page }) => {
    const u = ui(page), canvas = page.locator(".view canvas");
    await page.goto("/");
    await waitForScene(page);
    await u.view.getByRole("button", { name: "断面を引く" }).focus();
    await page.keyboard.press("Enter");
    await expect(canvas).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByText("断面の終わりの点を")).toBeVisible();
    for (let i = 0; i < 6; i++) await page.keyboard.press("ArrowRight");
    const again = u.detail.getByRole("button", { name: "引き直す" });
    await expect(async () => {
      await page.keyboard.press("Enter");
      await expect(again).toBeVisible({ timeout: 1000 });
    }).toPass({ timeout: 20_000 });
    await again.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByText("断面の初めの点を")).toBeVisible();
    await expect(canvas).toBeFocused();
  });
});

test.describe("携帯の大きさ", () => {
  test.use({ viewport: { width: 390, height: 664 }, hasTouch: true, isMobile: true });
  test("「はじめての方へ」は題から見え、×で閉じられる", async ({ page }) => {
    await page.goto("/");
    await ui(page).detail.getByRole("button", { name: /はじめての方へ/ }).click();
    const dialog = page.getByRole("dialog", { name: "福田漁港の水深管理" });
    await expect(dialog.getByRole("heading", { level: 2 })).toBeInViewport({ ratio: 1 });
    await dialog.getByRole("button", { name: "閉じる" }).tap();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });
});

test.describe("立場ごとのツアーを最後まで進める", () => {
  const tours = [
    { role: "漁港の管理者", titles: ["区画の一覧", "実際の港の3D", "水を透かして見る", "何年後かの海底", "区画の詳細", "見積もり", "次にできること", "業務の流れ", "立場の切り替え", "潜る画面"], selects: { 5: "中の航路" } },
    { role: "データ収集", titles: ["協力漁船の一覧", "航跡と区画", "漁船の詳細", "データが古い区画", "再測深を頼む", "業務の流れ", "潜る画面"], selects: { 3: "大漁丸", 4: /./ } },
    { role: "漁業者", titles: ["区画と漁場", "実際の港の3D", "漁場の断面", "断面を引く", "操業メモを残す", "潜る画面"], selects: { 3: "港の南の漁場" } },
  ] as const;
  for (const t of tours) {
    test(t.role, async ({ page }) => {
      await page.goto("/");
      await page.getByRole("button", { name: "使い方" }).click();
      await page.getByRole("dialog", { name: "使い方" }).getByRole("button", { name: new RegExp(t.role) }).click();
      const n = t.titles.length;
      for (let i = 0; i < n; i++) {
        const tour = page.getByRole("dialog", { name: t.titles[i] });
        await expect(tour).toBeVisible();
        await expect(tour.locator(".tour-count")).toHaveText(`${i + 1} / ${n}`);
        // 説明の対象が照らされている
        await expect(page.locator(".tour-spot")).toBeVisible();
        const sel = (t.selects as Record<number, string | RegExp>)[i + 1];
        if (sel) await expect(ui(page).heading()).toHaveText(sel);
        if (i < n - 1) await tour.getByRole("button", { name: "次へ" }).click();
        else await tour.getByRole("button", { name: "自分で触ってみる" }).click();
      }
      await expect(page.locator(".tour")).toHaveCount(0);
    });
  }

  test("矢印キーで進み・戻り、Escで終わる", async ({ page }) => {
    await page.goto("/");
    await ui(page).detail.getByRole("button", { name: /はじめての方へ/ }).click();
    await page.getByRole("dialog", { name: "港の水深管理" }).getByRole("button", { name: /漁港の管理者/ }).click();
    await expect(page.getByRole("dialog", { name: "区画の一覧" })).toBeVisible();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("dialog", { name: "実際の港の3D" })).toBeVisible();
    await page.keyboard.press("ArrowLeft");
    await expect(page.getByRole("dialog", { name: "区画の一覧" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator(".tour")).toHaveCount(0);
  });

  test("×ボタンでも終われる", async ({ page }) => {
    await page.goto("/");
    await ui(page).detail.getByRole("button", { name: /はじめての方へ/ }).click();
    await page.getByRole("dialog", { name: "港の水深管理" }).getByRole("button", { name: /漁港の管理者/ }).click();
    await page.getByRole("button", { name: "ツアーを終える" }).click();
    await expect(page.locator(".tour")).toHaveCount(0);
  });
});

test.describe("使い方", () => {
  test("地震の隆起では、その画面の説明だけを出し、福田漁港の業務の説明は出さない", async ({ page }) => {
    await page.goto("/#/noto");
    await page.getByRole("button", { name: "使い方" }).click();
    const drawer = page.getByRole("dialog", { name: "使い方" });
    for (const s of ["能登半島地震", "すべり量の倍率", "CSVを読み込む", "防災や避難の判断には使わないでください"]) await expect(drawer).toContainText(s);
    for (const s of ["福田", "必要水深", "断面のボタン"]) await expect(drawer).not.toContainText(s);
  });
  test("技術ガイドの操作は、章の移り方と見比べ方を説明する", async ({ page }) => {
    await page.goto("/#/guide");
    await page.getByRole("button", { name: "使い方" }).click();
    const drawer = page.getByRole("dialog", { name: "使い方" });
    await expect(drawer).toContainText("「見比べる」");
    await expect(drawer).not.toContainText("展示会モード");
  });
  for (const path of ["/", "/#/guide"]) {
    test(`${path === "/" ? "業務の画面" : "技術ガイド"}：開いて閉じる`, async ({ page }) => {
      await page.goto(path);
      await page.getByRole("button", { name: "使い方" }).click();
      const drawer = page.getByRole("dialog", { name: "使い方" });
      await expect(drawer).toBeVisible();
      await expect(drawer).toContainText("必要水深");
      await drawer.getByRole("button", { name: "閉じる" }).click();
      await expect(drawer).toHaveCount(0);
      await page.getByRole("button", { name: "使い方" }).click();
      await page.keyboard.press("Escape");
      await expect(drawer).toHaveCount(0);
    });
  }
});
