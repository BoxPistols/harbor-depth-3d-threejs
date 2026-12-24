import { describe, expect, it } from "vitest";
import { rowsToMarkdown } from "./measure";

describe("rowsToMarkdown", () => {
  it("条件と計測値を1行にまとめ、環境を先頭に書く", () => {
    const md = rowsToMarkdown([{ tier: "high", spacing: 2.5, shadows: true, sea: false, ratio: 1.5, fps: 59.8, frameMs: 1.234, calls: 1234, triangles: 1300500, geometries: 90, textures: 41 }], "テスト環境");
    expect(md.split("\n")[0]).toBe("測定環境: テスト環境");
    expect(md).toContain("| high | 2.5m | 1.50 | あり | なし | 1,300,500 | 1,234 | 90 | 41 | 60 | 1.23 |");
  });
});
