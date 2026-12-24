import { describe, expect, it } from "vitest";
import { entryOf, isNewer } from "./newVersion";

const page = (src: string) => `<!doctype html><html><head><script type="module" crossorigin src="${src}"></script></head><body></body></html>`;

describe("新しい版の見分け", () => {
  it("index.html から入口のファイル名を読む", () => {
    expect(entryOf(page("./assets/index-a1.js"))).toBe("./assets/index-a1.js");
    expect(entryOf("<html></html>")).toBeNull();
  });
  it("入口が変わったときだけ、新しい版とみなす", () => {
    expect(isNewer("./assets/index-a1.js", page("./assets/index-b2.js"))).toBe(true);
    expect(isNewer("./assets/index-a1.js", page("./assets/index-a1.js"))).toBe(false);
  });
  it("入口が分からないときは知らせない", () => {
    expect(isNewer("./assets/index-a1.js", "<p>ログインしてください</p>")).toBe(false);
    expect(isNewer(null, page("./assets/index-b2.js"))).toBe(false);
  });
});
