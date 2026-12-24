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

  // 板の幅やつまみの位置のような、画面の中だけで決まる寸法の変数。色ではないので、使う所の近くで決める
  const LAYOUT = ["--gap", "--head", "--foot", "--left", "--right", "--side", "--board", "--top", "--at"];

  it("src の中で var(--…) と書かれた変数は、すべてトークンにある（寸法の変数は除く）", () => {
    const defined = new Set([...cssVariables("light").map(([n]) => n), ...LAYOUT]);
    const used = new Set(files(SRC).flatMap((f) => [...readFileSync(f, "utf8").matchAll(/var\((--[a-z0-9-]+)/g)].map((m) => m[1])));
    expect([...used].filter((n) => !defined.has(n))).toEqual([]);
  });

  /** 画面の CSS すべて（生成した tokens.css は除く） */
  const styles = files(SRC).filter((f) => f.endsWith(".css")).map((f) => readFileSync(f, "utf8")).join("\n");

  it("画面の CSS には、寸法のほかの変数の定義を書かない（色は tokens.ts に一本化する）", () => {
    const own = [...styles.matchAll(/(?:^|[;{\s])(--[a-z0-9-]+)\s*:/g)].map((m) => m[1]).filter((n) => !LAYOUT.includes(n));
    expect(own).toEqual([]);
  });

  it("ぼかしは-webkit-backdrop-filterを先に書く（逆の順だと、ビルドの圧縮でbackdrop-filterが落ちる）", () => {
    expect(styles.match(/(?<!-webkit-)backdrop-filter:[^;]+;\s*-webkit-backdrop-filter:/g) ?? []).toEqual([]);
  });

  it("画面と3Dのコードに16進の色を直書きしない（色は tokens.ts に置く）", () => {
    // src/learn は単独で読んで写せるようにした学習用のサンプルなので、色もその場に書く（画面のトークンとは別）
    const targets = files(SRC).filter((f) => !f.includes("/design/") && !f.includes("/learn/") && !/\.test\.tsx?$/.test(f));
    const found = targets.flatMap((f) => {
      const text = readFileSync(f, "utf8");
      const re = f.endsWith(".css") ? /#[0-9a-fA-F]{3,8}\b/g : /["'`]#[0-9a-fA-F]{3,8}\b|\b0x[0-9a-fA-F]{6}\b/g;
      return [...text.matchAll(re)].map((m) => `${f.slice(SRC.length + 1)}: ${m[0]}`);
    });
    expect(found).toEqual([]);
  });
});
