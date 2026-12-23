// @vitest-environment jsdom
// 画面の部品のテストは jsdom の上で動くので、そこでも本物のデータを読めることを確かめる
import { expect, it } from "vitest";
import { loadFukude } from "./fixtures";

it("jsdom の上でも、本物のデータを読んで戻せる", async () => {
  const { meta, height, kind } = await loadFukude();
  expect(meta.name).toBe("福田漁港");
  expect([height.length, kind.length]).toEqual([meta.depth.cols * meta.depth.rows, meta.kind.cols * meta.kind.rows]);
});
