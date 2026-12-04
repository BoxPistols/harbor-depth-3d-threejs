// tokens.css が tokens.ts から作り直されているか、画面が使う CSS 変数がすべて定義されているかを確かめる
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { cssVariables, tokensCss } from "./tokens";

const CSS_PATH = join(__dirname, "tokens.css");
const SRC = join(__dirname, "..");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.(css|tsx?)$/.test(f) && p !== CSS_PATH ? [p] : [];
  });
}

describe("色のトークン", () => {
  it("tokens.css は tokens.ts から生成したものと同じ（違えば UPDATE_TOKENS=1 npm test）", () => {
    if (process.env.UPDATE_TOKENS) writeFileSync(CSS_PATH, tokensCss());
    expect(readFileSync(CSS_PATH, "utf8")).toBe(tokensCss());
  });

  it("ライトとダークで同じ名前の変数を持つ", () => {
    expect(cssVariables("dark").map(([n]) => n)).toEqual(cssVariables("light").map(([n]) => n));
  });

  it("src の中で var(--…) と書かれた変数は、すべてトークンにある", () => {
    const defined = new Set(cssVariables("light").map(([n]) => n));
    const used = new Set(files(SRC).flatMap((f) => [...readFileSync(f, "utf8").matchAll(/var\((--[a-z0-9-]+)/g)].map((m) => m[1])));
    expect([...used].filter((n) => !defined.has(n))).toEqual([]);
  });

  it("styles.css には色の変数の定義を書かない（tokens.ts に一本化する）", () => {
    const styles = readFileSync(join(SRC, "styles.css"), "utf8");
    expect(styles.match(/^\s*--[a-z0-9-]+\s*:/gm) ?? []).toEqual([]);
  });
});
