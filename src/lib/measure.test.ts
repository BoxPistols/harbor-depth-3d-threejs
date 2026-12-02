import { describe, expect, it } from "vitest";
import { rowsToMarkdown } from "./measure";

describe("rowsToMarkdown", () => {
  it("条件と計測値を1行にまとめ、環境を先頭に書く", () => {
    const md = rowsToMarkdown([{ resolution: 256, shadows: true, water: false, fps: 60, frameMs: 1.234, calls: 3, triangles: 130050 }], "テスト環境");
    expect(md.split("\n")[0]).toBe("測定環境: テスト環境");
    expect(md).toContain("| 256×256 | あり | なし | 130,050 | 3 | 60 | 1.23 |");
  });
});
