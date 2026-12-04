// Storybook：すべてのストーリーが描け、play（操作の再生）が最後まで通ることを確かめる。
// storybook-static を配信した状態で、iframe.html を1つずつ開く
import { test, expect } from "./fixtures";
import { readFileSync, existsSync } from "node:fs";

type Entry = { id: string; title: string; name: string; type: string };
const index = "storybook-static/index.json";
const stories: Entry[] = existsSync(index)
  ? Object.values((JSON.parse(readFileSync(index, "utf8")) as { entries: Record<string, Entry> }).entries).filter((e) => e.type === "story")
  : [];

// 3D の場面は WebGL をソフトウェアで描くので遅い
test.describe.configure({ mode: "parallel" });
test.use({ baseURL: "http://127.0.0.1:6007/" });

test("ストーリーが見つかる", () => { expect(stories.length).toBeGreaterThan(20); });

for (const s of stories) {
  test(`${s.title} / ${s.name}`, async ({ page }) => {
    if (s.title.startsWith("3D/")) test.slow();
    await page.goto(`iframe.html?id=${s.id}&viewMode=story`);
    // 描画と play が終わるまで待つ
    await expect.poll(
      () => page.evaluate(() => (window as unknown as { __STORYBOOK_PREVIEW__?: { currentRender?: { phase?: string } } }).__STORYBOOK_PREVIEW__?.currentRender?.phase),
      { timeout: 30_000 },
    ).toMatch(/^(completed|finished|errored|aborted)$/);
    await expect(page.locator("body")).not.toHaveClass(/sb-show-errordisplay/);
    const phase = await page.evaluate(() => (window as unknown as { __STORYBOOK_PREVIEW__: { currentRender: { phase: string } } }).__STORYBOOK_PREVIEW__.currentRender.phase);
    expect(phase).toMatch(/^(completed|finished)$/);
    await expect(page.locator("#storybook-root")).not.toBeEmpty();
  });
}
