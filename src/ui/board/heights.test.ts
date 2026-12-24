import { describe, expect, it } from "vitest";
import { atSide, boardHeights, nextSize, settle } from "./heights";

const PHONES = [[360, 640], [375, 667], [390, 844], [412, 915], [820, 1180]] as const;

describe("一覧と詳細の板の高さ", () => {
  it.each(PHONES)("縦の画面（%d×%d）では、広げても上に3Dの見える所を残す", (width, height) => {
    const h = boardHeights({ width, height }, 170);
    expect(h.peek).toBeLessThan(h.half);
    expect(h.half).toBeLessThan(h.large);
    // 見出し（52）と下の帯（28）を除いても、150 以上の高さで3Dが見える
    expect(height - h.large - 52 - 28).toBeGreaterThanOrEqual(150);
  });

  it("横に倒した携帯では、たたむか、縦いっぱいかの2つになる", () => {
    const h = boardHeights({ width: 844, height: 390 }, 120);
    expect(h).toEqual({ peek: 120, half: 346, large: 346 });
    expect(nextSize("peek", h)).toBe("half");
    expect(nextSize("half", h)).toBe("peek");
  });

  it.each([[320, 256], [480, 320], [320, 400], [375, 420]])("とても小さい画面（%d×%d）でも、板は下に置き、広げれば半分より大きくなる", (width, height) => {
    expect(atSide({ width, height })).toBe(false);
    const h = boardHeights({ width, height }, 170);
    expect(h.peek).toBeLessThan(h.half);
    expect(h.large).toBeGreaterThanOrEqual(h.half + 40);
    expect(height - h.large - 28).toBeGreaterThanOrEqual(60); // 見出しは隠さない
  });

  it("ゆっくり離すと近い高さに、払うとその先の高さに止まる", () => {
    const h = boardHeights({ width: 390, height: 844 }, 120);
    expect(settle(h.half + 20, 0, h)).toBe("half");
    expect(settle(h.half + 20, 1.2, h)).toBe("large");
    expect(settle(h.half - 20, -1.5, h)).toBe("peek");
    expect(settle(h.large - 10, 0, h)).toBe("large");
  });

  it("端を押すと、たたむ→半分→広げる→たたむ の順に移る", () => {
    const h = boardHeights({ width: 390, height: 844 }, 120);
    expect(nextSize("peek", h)).toBe("half");
    expect(nextSize("half", h)).toBe("large");
    expect(nextSize("large", h)).toBe("peek");
  });
});
