// 色のトークンの唯一の定義。画面（CSS 変数）はここから生成した tokens.css を読み、
// 3D（Three.js）は src/design/three.ts の threeColor() でここの値を THREE.Color にする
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
  bg: { light: "oklch(0.975 0.002 250)", dark: "oklch(0.255 0.004 100)" },
  surface: { light: "oklch(1 0 0)", dark: "oklch(0.29 0.005 100)" },
  sunken: { light: "oklch(0.955 0.003 250)", dark: "oklch(0.235 0.004 100)" },
  fg: { light: "oklch(0.27 0.005 250)", dark: "oklch(0.93 0.01 100)" },
  muted: { light: "oklch(0.47 0.006 250)", dark: "oklch(0.76 0.01 100)" },
  line: { light: "oklch(0.89 0.004 250)", dark: "oklch(0.38 0.006 100)" },
  /** 主な操作 */
  accent: { light: "oklch(0.5 0.11 215)", dark: "oklch(0.82 0.12 200)" },
  "accent-soft": { light: "oklch(0.94 0.03 215)", dark: "oklch(0.36 0.04 200)" },
  "on-accent": { light: "oklch(0.99 0 0)", dark: "oklch(0.22 0.01 200)" },
  /** 断面の始点 */
  start: { light: "oklch(0.6 0.15 60)", dark: "oklch(0.8 0.14 65)" },
  chart: { light: "oklch(0.52 0.12 240)", dark: "oklch(0.8 0.11 220)" },
  "chart-area": { light: "oklch(0.52 0.12 240 / 0.14)", dark: "oklch(0.8 0.11 220 / 0.16)" },
  /** 3D の上に重ねる半透明の面 */
  glass: { light: "oklch(0.99 0 0 / 0.72)", dark: "oklch(0.24 0.004 100 / 0.66)" },
  "glass-line": { light: "oklch(0.2 0 0 / 0.1)", dark: "oklch(1 0 0 / 0.1)" },
  focus: { light: "oklch(0.55 0.15 250)", dark: "oklch(0.82 0.12 200)" },
} satisfies Record<string, ThemePair>;

/**
 * 業務の意味の色：危険・注意・問題なし・漁船・完了。
 * fg は --danger、soft は --danger-soft のように出る
 */
export const semantic = {
  danger: {
    fg: { light: "oklch(0.52 0.18 8)", dark: "oklch(0.8 0.13 8)" },
    soft: { light: "oklch(0.95 0.03 8)", dark: "oklch(0.36 0.07 8)" },
  },
  caution: {
    fg: { light: "oklch(0.52 0.13 60)", dark: "oklch(0.83 0.12 65)" },
    soft: { light: "oklch(0.95 0.04 70)", dark: "oklch(0.37 0.06 65)" },
  },
  ok: {
    fg: { light: "oklch(0.5 0.01 250)", dark: "oklch(0.8 0.01 100)" },
    soft: { light: "oklch(0.95 0.004 250)", dark: "oklch(0.33 0.005 100)" },
  },
  boat: {
    fg: { light: "oklch(0.48 0.13 135)", dark: "oklch(0.85 0.16 130)" },
    soft: { light: "oklch(0.95 0.04 135)", dark: "oklch(0.36 0.06 130)" },
  },
  done: {
    fg: { light: "oklch(0.48 0.1 160)", dark: "oklch(0.83 0.1 165)" },
    soft: { light: "oklch(0.95 0.03 160)", dark: "oklch(0.36 0.05 165)" },
  },
} satisfies Record<string, SemanticColor>;

/**
 * 3D の印の色：区画の面と枠、航跡、選択の印。凡例の色見本もこれを使う（3D を説明する見本なので）。
 * 光が当たる面に塗るので、画面の文字の色（semantic の fg）より明るい。
 * CSS には --danger-mark のように出る。今はライトとダークで同じ値（ダーク用の調整は別の PR）
 */
export const mark = {
  danger: { light: "#e0577e", dark: "#e0577e" },
  caution: { light: "#e8973a", dark: "#e8973a" },
  /** 問題なし・漁場の区画 */
  ok: { light: "#a7b4bc", dark: "#a7b4bc" },
  /** 必要水深に対して余裕あり（地形の色分け） */
  safe: { light: "#7fb3cf", dark: "#7fb3cf" },
  boat: { light: "#7cc35a", dark: "#7cc35a" },
  selected: { light: "#37c2e3", dark: "#37c2e3" },
} satisfies Record<string, ThemePair>;

/** 水深の色。浅い→深いの順の段階と、陸。テーマで変えない */
export const depth = {
  ramp: ["#f2e2b0", "#9fdccb", "#45b0cc", "#2577b3", "#1b4a86", "#162f5c"],
  land: "#cfcfcc",
};

/** 3D の場面の色（背景・霧・光・線）。CSS には出さない */
export const scene = {
  bg: { light: "#dfe4e6", dark: "#2b2c27" } satisfies ThemePair,
  /** 水中の霧 */
  fog: "#0b4f5f",
  /** 断面の線と端の印 */
  sectionLine: "#f4f4f2",
  /** 色を付けない表示の地形 */
  floorPlain: "#c9cdd0",
  /** 必要水深との差の表示で、区画の外を薄めるときに混ぜる灰色 */
  unknown: "#b9bfc2",
  sunLight: "#ffffff",
  skyLight: "#ffffff",
  groundLight: "#334455",
};

export type Theme = keyof ThemePair;

/** CSS 変数の名前と値の一覧（テーマごと） */
export function cssVariables(theme: Theme): [string, string][] {
  return [
    ...Object.entries(base).map(([k, v]): [string, string] => [`--${k}`, v[theme]]),
    ...Object.entries(semantic).flatMap(([k, v]): [string, string][] => [
      [`--${k}`, v.fg[theme]],
      [`--${k}-soft`, v.soft[theme]],
    ]),
    ...Object.entries(mark).map(([k, v]): [string, string] => [`--${k}-mark`, v[theme]]),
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
