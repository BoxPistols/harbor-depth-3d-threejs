// 全テスト共通の準備：
// - ページ内の例外と console.error を集め、テストの終わりに0件であることを確かめる
// - 既定では初回の案内を出さない（案内そのものを試すテストは firstVisit: true にする）
import { test as base, expect, type Page } from "@playwright/test";

type Options = {
  firstVisit: boolean;
  /** そのテストで出るのが分かっている console.error（WebGL が無いときの Three.js の報告など） */
  expectedErrors: RegExp[];
};
type Fixtures = { errors: string[] };

// WebGL をソフトウェアで描くときにだけ出る、動作に関係のない警告
const IGNORE = [/GPU stall due to ReadPixels/, /Automatic fallback to software WebGL/, /WebGL: CONTEXT_LOST_WEBGL/];

export const test = base.extend<Options & Fixtures>({
  firstVisit: [false, { option: true }],
  expectedErrors: [[], { option: true }],
  errors: [async ({ page, firstVisit, expectedErrors }, use) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
    page.on("console", (m) => {
      if (m.type() === "error" && ![...IGNORE, ...expectedErrors].some((re) => re.test(m.text()))) errors.push(`console: ${m.text()}`);
    });
    if (!firstVisit) await page.addInitScript(() => localStorage.setItem("harbor-onboarded-v1", "1"));
    await use(errors);
    expect(errors, "画面でエラーが出ていないこと").toEqual([]);
  }, { auto: true }],
});
export { expect };

// ---- 画面の部品を探す（役割と名前で探し、見た目の変更に強くする） ----
export const ui = (page: Page) => ({
  header: page.getByRole("banner"),
  roles: page.getByRole("group", { name: "使う人の立場" }),
  role: (name: "漁港の管理者" | "データ収集" | "漁業者") => page.getByRole("group", { name: "使う人の立場" }).getByRole("button", { name }),
  flow: page.getByRole("navigation", { name: "業務の流れ" }),
  browser: page.getByRole("complementary", { name: "対象物の一覧" }),
  tab: (name: "区画" | "漁船" | "記録") => page.getByRole("tablist", { name: "対象物の種類" }).getByRole("tab", { name: new RegExp(`^${name}`) }),
  item: (name: string | RegExp) => page.getByRole("complementary", { name: "対象物の一覧" }).getByRole("button", { name }),
  view: page.getByRole("region", { name: "3D表示" }),
  detail: page.getByRole("complementary", { name: "詳細" }),
  heading: () => page.getByRole("complementary", { name: "詳細" }).getByRole("heading", { level: 2 }).first(),
});

/** 3D の場面ができ、区画の名札が出るまで待つ */
export async function waitForScene(page: Page) {
  await expect(page.locator(".view canvas")).toBeVisible();
  await expect(page.locator(".zlabel").first()).toBeAttached({ timeout: 20_000 });
}
