// 色のトークンの唯一の定義。画面（CSS 変数）はここから生成した tokens.css を読む。
// 3D（Three.js）もここを参照するように順に移す（docs/design-system.md の手順2）
// 値を変えたら UPDATE_TOKENS=1 npm test で tokens.css を作り直す

/** ライトとダークの値の組 */
export interface ThemePair { light: string; dark: string }

/** 意味の色の役割：文字に使う濃さ（fg）と、地に使う淡さ（soft） */
export interface SemanticColor { fg: ThemePair; soft: ThemePair }

/**
 * 画面の基本の色。中立色はほぼ無彩色、アクセントは意味ごとに1色。
 * キーがそのまま CSS 変数の名前になる（bg → --bg）
 */
export const base = {
  // 研究室の計測端末（DESIGN.md）：ダークは黒に近い紺×シアン、ライトは計測紙×深い青緑
  bg: { light: "oklch(0.968 0.006 230)", dark: "oklch(0.165 0.016 245)" },
  surface: { light: "oklch(0.993 0.003 230)", dark: "oklch(0.198 0.02 245)" },
  sunken: { light: "oklch(0.94 0.009 230)", dark: "oklch(0.135 0.014 245)" },
  fg: { light: "oklch(0.22 0.022 245)", dark: "oklch(0.94 0.018 210)" },
  muted: { light: "oklch(0.45 0.026 240)", dark: "oklch(0.74 0.03 220)" },
  line: { light: "oklch(0.86 0.016 235)", dark: "oklch(0.33 0.035 225)" },
  /** 主な操作・選択中 */
  accent: { light: "oklch(0.5 0.12 222)", dark: "oklch(0.86 0.15 195)" },
  "accent-soft": { light: "oklch(0.93 0.035 215)", dark: "oklch(0.3 0.06 210)" },
  "on-accent": { light: "oklch(0.99 0 0)", dark: "oklch(0.16 0.02 245)" },
  /** 選択中・再生中の外側の光（ダークだけ光る） */
  glow: { light: "oklch(0.5 0.12 222 / 0)", dark: "oklch(0.86 0.15 195 / 0.35)" },
  /** 3Dの上の方眼 */
  grid: { light: "oklch(0.45 0.1 225 / 0.07)", dark: "oklch(0.86 0.15 195 / 0.06)" },
  /** 断面の始点 */
  start: { light: "oklch(0.58 0.15 60)", dark: "oklch(0.85 0.15 85)" },
  chart: { light: "oklch(0.5 0.12 222)", dark: "oklch(0.86 0.15 195)" },
  "chart-area": { light: "oklch(0.5 0.12 222 / 0.12)", dark: "oklch(0.86 0.15 195 / 0.14)" },
  /** 3D の上に重ねる半透明の板（HUD） */
  glass: { light: "oklch(0.985 0.004 230 / 0.82)", dark: "oklch(0.15 0.016 245 / 0.78)" },
  "glass-line": { light: "oklch(0.5 0.12 222 / 0.28)", dark: "oklch(0.86 0.15 195 / 0.26)" },
  focus: { light: "oklch(0.5 0.15 240)", dark: "oklch(0.86 0.15 195)" },
} satisfies Record<string, ThemePair>;

/**
 * 業務の意味の色：危険・注意・問題なし・漁船・完了。
 * fg は --danger、soft は --danger-soft のように出る
 */
export const semantic = {
  danger: {
    fg: { light: "oklch(0.52 0.18 8)", dark: "oklch(0.75 0.17 15)" },
    soft: { light: "oklch(0.95 0.03 8)", dark: "oklch(0.3 0.08 15)" },
  },
  caution: {
    fg: { light: "oklch(0.52 0.13 60)", dark: "oklch(0.85 0.15 85)" },
    soft: { light: "oklch(0.95 0.04 70)", dark: "oklch(0.31 0.06 85)" },
  },
  ok: {
    fg: { light: "oklch(0.48 0.025 240)", dark: "oklch(0.78 0.03 220)" },
    soft: { light: "oklch(0.94 0.008 230)", dark: "oklch(0.26 0.025 235)" },
  },
  boat: {
    fg: { light: "oklch(0.48 0.13 135)", dark: "oklch(0.87 0.19 140)" },
    soft: { light: "oklch(0.95 0.04 135)", dark: "oklch(0.3 0.07 140)" },
  },
  done: {
    fg: { light: "oklch(0.48 0.1 160)", dark: "oklch(0.84 0.13 165)" },
    soft: { light: "oklch(0.95 0.03 160)", dark: "oklch(0.3 0.06 165)" },
  },
} satisfies Record<string, SemanticColor>;

export type Theme = keyof ThemePair;

/** 書体。テーマで変わらない。数値・座標・単位・コードは等幅（DESIGN.md の3） */
export const fonts = {
  mono: '"JetBrains Mono", "SF Mono", "SFMono-Regular", Menlo, Consolas, "Liberation Mono", monospace',
} as const;

/** CSS 変数の名前と値の一覧（テーマごと） */
export function cssVariables(theme: Theme): [string, string][] {
  return [
    ...Object.entries(base).map(([k, v]): [string, string] => [`--${k}`, v[theme]]),
    ...Object.entries(fonts).map(([k, v]): [string, string] => [`--${k}`, v]),
    ...Object.entries(semantic).flatMap(([k, v]): [string, string][] => [
      [`--${k}`, v.fg[theme]],
      [`--${k}-soft`, v.soft[theme]],
    ]),
  ];
}

/**
 * tokens.css の中身を作る。ダークは「OS がダークで、ライトを選んでいない」と
 * 「ダークを選んだ」の2つの条件で使うので、同じ値を2か所に出す（手で書くのはここだけ）
 */
export function tokensCss(): string {
  const block = (theme: Theme, indent: string) =>
    [...cssVariables(theme).map(([n, v]) => `${indent}${n}: ${v};`), `${indent}color-scheme: ${theme};`].join("\n");
  return [
    "/* 自動生成：src/design/tokens.ts から作る。直接書き換えず、UPDATE_TOKENS=1 npm test で作り直す */",
    `:root {\n${block("light", "  ")}\n}`,
    `@media (prefers-color-scheme: dark) {\n  :root:not([data-theme="light"]) {\n${block("dark", "    ")}\n  }\n}`,
    `:root[data-theme="dark"] {\n${block("dark", "  ")}\n}`,
    "",
  ].join("\n");
}
