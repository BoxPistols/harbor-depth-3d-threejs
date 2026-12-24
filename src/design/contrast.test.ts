// 色の組み合わせが読めるか（WCAG 2 のコントラスト比）を、ライトとダークの両方で確かめる。
// 文字は 4.5:1 以上、文字でない印（凡例の色見本・3D の印・フォーカスの枠）は 3:1 以上
import { describe, expect, it } from "vitest";
import { toLinearRgb } from "./color";
import { GLASS_TONE, base, mark, scene, semantic, type Theme } from "./tokens";

const luminance = (c: string) => {
  const { r, g, b } = toLinearRgb(c);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

const THEMES: Theme[] = ["light", "dark"];
const B = (k: keyof typeof base, t: Theme) => base[k][t];

/** 基準に届かない組を「名前 比」の形で返す（失敗したとき、どの組かが分かるように） */
function below(pairs: [string, string, string][], min: number) {
  return pairs
    .map(([name, fg, bg]) => [name, contrast(fg, bg)] as const)
    .filter(([, r]) => r < min)
    .map(([name, r]) => `${name} ${r.toFixed(2)}`);
}

describe.each(THEMES)("コントラスト（%s）", (t) => {
  const grounds = (["bg", "surface", "sunken"] as const).map((g) => [g, B(g, t)] as const);

  it("本文・補足・操作の文字は、地（bg・surface・sunken）に対して 4.5:1 以上", () => {
    const pairs = (["fg", "muted", "accent", "dive-entry"] as const).flatMap((k) =>
      grounds.map(([g, bg]): [string, string, string] => [`${k}/${g}`, B(k, t), bg]));
    expect(below(pairs, 4.5)).toEqual([]);
  });

  it("塗った地の上の文字（on-accent・淡い地の上の fg）は 4.5:1 以上", () => {
    const pairs: [string, string, string][] = [
      ["on-accent/accent", B("on-accent", t), B("accent", t)],
      ["fg/accent-soft", B("fg", t), B("accent-soft", t)],
      ["fg/dive-entry-soft", B("fg", t), B("dive-entry-soft", t)],
    ];
    expect(below(pairs, 4.5)).toEqual([]);
  });

  it("眺めの上に浮く板の文字は、下が真っ白（白波）でも真っ黒（夜の海）でも読める", () => {
    // 半透明の重なりは、ガンマのかかった値どうしで混ざる。CSS のフィルターも同じ値に掛かる
    const encode = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
    const decode = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    const tone = GLASS_TONE[t];
    /** 後ろの眺めが、明暗の幅を縮めたあとにどの明るさになるか */
    const behind = (v: number) => Math.min(1, Math.max(0, ((v - 0.5) * tone.contrast + 0.5) * tone.brightness));
    /** 眺め（0 が黒、1 が白）の上に、半透明の色を順に重ねた明るさ */
    const over = (under: number, ...layers: string[]) => stack(behind(under), layers);
    const overBare = (under: number, ...layers: string[]) => stack(under, layers);
    const stack = (from: number, layers: string[]) => {
      let ground = [from, from, from];
      for (const c of layers) {
        const alpha = Number(/\/\s*([\d.]+)\)/.exec(c)![1]), { r, g, b } = toLinearRgb(c);
        ground = [r, g, b].map((v, i) => encode(v) * alpha + ground[i] * (1 - alpha));
      }
      const [R, G, Bl] = ground.map(decode);
      return 0.2126 * R + 0.7152 * G + 0.0722 * Bl;
    };
    const ratio = (text: string, ground: number) => {
      const [hi, lo] = [luminance(text), ground].sort((x, y) => y - x);
      return (hi + 0.05) / (lo + 0.05);
    };
    const texts: [string, string][] = [
      ...(["fg", "muted", "accent", "dive-entry"] as const).map((k): [string, string] => [k, B(k, t)]),
      ...Object.entries(semantic).map(([k, v]): [string, string] => [k, v.fg[t]]),
    ];
    // 板の中の淡い地（指している行・窓の中の札）と、用語の「？」の地の上でも同じ
    const glass = B("glass", t), grounds: [string, string[], [string, string][]][] = [
      ["板", [glass], texts],
      ["淡い地", [glass, B("veil", t)], texts.filter(([k]) => ["fg", "muted", "accent", "danger", "caution"].includes(k))],
      ["濃いめの地", [glass, B("veil-strong", t)], texts.filter(([k]) => k === "fg")],
    ];
    const bad = grounds.flatMap(([name, layers, on]) => on.flatMap(([k, c]) => [0, 1].map((under) => [`${k}／${name}・${under ? "白" : "黒"}`, ratio(c, over(under, ...layers))] as const)))
      .filter(([, x]) => x < 4.5).map(([k, x]) => `${k} ${x.toFixed(2)}`);
    expect(bad).toEqual([]);
    // 薄い板（glass-thin）は、後ろの明暗をならさずに重ねる。文字は fg だけ
    expect(Math.min(...[0, 1].map((under) => ratio(B("fg", t), overBare(under, B("glass-thin", t)))))).toBeGreaterThan(4.5);
  });

  it("板は後ろの眺めが透け、幕は眺めを隠さない（100%隠す板を作らない）", () => {
    const alpha = (c: string) => Number(/\/\s*([\d.]+)\)/.exec(c)![1]);
    expect(alpha(B("glass", t))).toBeLessThanOrEqual(0.85);
    expect(alpha(B("scrim", t))).toBeLessThanOrEqual(0.45);
  });

  it("意味の色の文字は、自分の淡い地と surface に対して 4.5:1 以上。淡い地の上の fg も同じ", () => {
    const pairs = Object.entries(semantic).flatMap(([k, v]): [string, string, string][] => [
      [`${k}/${k}-soft`, v.fg[t], v.soft[t]],
      [`${k}/surface`, v.fg[t], B("surface", t)],
      [`fg/${k}-soft`, B("fg", t), v.soft[t]],
    ]);
    expect(below(pairs, 4.5)).toEqual([]);
  });

  it("フォーカスの枠と断面の始点は、地に対して 3:1 以上", () => {
    const pairs: [string, string, string][] = [
      ["focus/bg", B("focus", t), B("bg", t)],
      ["focus/surface", B("focus", t), B("surface", t)],
      ["start/surface", B("start", t), B("surface", t)],
    ];
    expect(below(pairs, 3)).toEqual([]);
  });

  it("3D の印は、3D の背景と凡例の地（surface）に対して 3:1 以上", () => {
    const pairs = Object.entries(mark).flatMap(([k, v]): [string, string, string][] => [
      [`${k}-mark/scene.bg`, v[t], scene.bg[t]],
      [`${k}-mark/surface`, v[t], B("surface", t)],
    ]);
    expect(below(pairs, 3)).toEqual([]);
  });

  it("区画の状態（下回る・注意・問題なし・漁場）の印は、すべて違う色", () => {
    const values = [mark.danger, mark.caution, mark.ok, mark.fishing].map((p) => p[t].toLowerCase());
    expect(new Set(values).size).toBe(values.length);
  });
});
