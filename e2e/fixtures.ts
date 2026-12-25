// 全テスト共通の準備：
// - ページ内の例外と console.error を集め、テストの終わりに0件であることを確かめる
import { test as base, expect, type Page } from "@playwright/test";
import { UPDATES } from "../src/ui/news/updates";

type Options = {
  /** そのテストで出るのが分かっている console.error（WebGL が無いときの Three.js の報告など） */
  expectedErrors: RegExp[];
  /** 更新の知らせをまだ見ていない人として開くか。既定は、操作の邪魔にならないよう見た人として開く */
  newsUnread: boolean;
  /** はじめて開いた人（展示会モードの大きい入口が出る人）として開くか。既定は、入口を済ませた人として開く */
  firstVisit: boolean;
  /**
   * 3Dを1秒に描く回数の上限（アプリの ?fps= で渡す）。上限が無いと、ソフトウェア描画では描くだけで手がふさがり、
   * 1つの操作に1〜2秒かかって時間切れになる。上限なしで描かせるテストだけ test.use({ fps: 0 }) で外す。
   * URLに ?fps= を書いたテストでは、そちらを使う
   */
  fps: number;
};
type Fixtures = { errors: string[] };

// WebGL をソフトウェアで描くときにだけ出る、動作に関係のない警告
const IGNORE = [/GPU stall due to ReadPixels/, /Automatic fallback to software WebGL/, /WebGL: CONTEXT_LOST_WEBGL/];

export const test = base.extend<Options & Fixtures>({
  expectedErrors: [[], { option: true }],
  newsUnread: [false, { option: true }],
  firstVisit: [false, { option: true }],
  fps: [2, { option: true }],
  page: async ({ page, newsUnread, firstVisit, fps }, use) => {
    const goto = page.goto.bind(page);
    page.goto = (url, options) => goto(withFps(url, fps), options);
    if (!newsUnread) await page.addInitScript((id) => localStorage.setItem("harbor-news-seen", id), UPDATES[0].id);
    if (!firstVisit) await page.addInitScript(() => localStorage.setItem("harbor-showcase-seen", "1"));
    await use(page);
  },
  errors: [async ({ page, expectedErrors }, use) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
    page.on("console", (m) => {
      if (m.type() === "error" && ![...IGNORE, ...expectedErrors].some((re) => re.test(m.text()))) errors.push(`console: ${m.text()}`);
    });
    await use(errors);
    expect(errors, "画面でエラーが出ていないこと").toEqual([]);
  }, { auto: true }],
});
export { expect };

/** 音そのものは聞けないので、作られた音の数で確かめる。ページを開く前に呼ぶ */
export async function listen(page: Page) {
  await page.addInitScript(() => {
    const s = { tones: 0, sides: 0, all: [] as AudioContext[] };
    Object.assign(window, { __sound: s });
    const proto = AudioContext.prototype, { createOscillator, createStereoPanner } = proto;
    proto.createOscillator = function () { s.tones++; if (!s.all.includes(this as AudioContext)) s.all.push(this as AudioContext); return createOscillator.call(this); };
    proto.createStereoPanner = function () { s.sides++; return createStereoPanner.call(this); };
  });
  const read = () => page.evaluate(() => { const { tones, sides, all } = (window as unknown as { __sound: { tones: number; sides: number; all: AudioContext[] } }).__sound; return { tones, sides, states: all.map((c) => String(c.state)) }; });
  return {
    /** 高さのある音の数 */
    tones: async () => (await read()).tones,
    /** 左右の位置を決めて置いた音の数。息の音は、泡を左右に散らすのでまとめて増える */
    sides: async () => (await read()).sides,
    /** 音の出口の状態（running・suspended・closed） */
    states: async () => (await read()).states,
  };
}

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

/** 描く回数の上限をURLに足す。すでに書いてあれば、そのまま使う */
function withFps(url: string, fps: number) {
  const { pathname, search, hash } = new URL(url, "http://localhost/");
  const query = new URLSearchParams(search);
  if (!fps || query.has("fps")) return url;
  query.set("fps", String(fps));
  return `${pathname}?${query}${hash}`;
}

/** 3D の場面ができ、港のデータを読み終え、区画の名札が出るまで待つ */
export async function waitForScene(page: Page) {
  await expect(page.locator(".view canvas")).toBeVisible();
  await expect(page.locator(".zlabel").first()).toBeAttached({ timeout: 30_000 });
  await expect(page.locator(".view .veil")).toHaveCount(0, { timeout: 30_000 });
}
