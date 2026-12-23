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
  // 船の計器盤（DESIGN.md）：ダークは黒に近い紺×シアン、ライトは計測紙×深い青緑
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
  /** 展示会モードの場面の切り替えで、画面を暗転させる色（どちらのテーマでも黒） */
  fade: { light: "oklch(0 0 0)", dark: "oklch(0 0 0)" },
  /** 断面の始点 */
  start: { light: "oklch(0.58 0.15 60)", dark: "oklch(0.85 0.15 85)" },
  chart: { light: "oklch(0.5 0.12 222)", dark: "oklch(0.86 0.15 195)" },
  "chart-area": { light: "oklch(0.5 0.12 222 / 0.12)", dark: "oklch(0.86 0.15 195 / 0.14)" },
  /** 3D の上に重ねる半透明の板（HUD） */
  glass: { light: "oklch(0.985 0.004 230 / 0.82)", dark: "oklch(0.15 0.016 245 / 0.78)" },
  "glass-line": { light: "oklch(0.5 0.12 222 / 0.28)", dark: "oklch(0.86 0.15 195 / 0.26)" },
  focus: { light: "oklch(0.5 0.15 240)", dark: "oklch(0.86 0.15 195)" },
  /** 潜る画面への入口。業務の操作の青と分けて、水の中の青緑にする */
  "dive-entry": { light: "oklch(0.5 0.11 175)", dark: "oklch(0.84 0.13 170)" },
  "dive-entry-soft": { light: "oklch(0.94 0.04 175)", dark: "oklch(0.3 0.06 175)" },
} satisfies Record<string, ThemePair>;

/**
 * 業務の意味の色：危険・注意・問題なし・漁場・漁船・完了。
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
  /** 漁場（必要水深の判定をしない区画）。3D の mark.fishing と同じ紫の系統 */
  fishing: {
    fg: { light: "oklch(0.5 0.12 300)", dark: "oklch(0.8 0.1 300)" },
    soft: { light: "oklch(0.95 0.03 300)", dark: "oklch(0.3 0.06 300)" },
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

/**
 * 3D の印の色：区画の面と枠、航跡、選択の印、必要水深との差の地形の色。凡例の色見本もこれを使う（3D を説明する見本なので）。
 * 光が当たる面に塗るので、画面の文字の色（semantic の fg）より明るい。CSS には --danger-mark のように出る。
 * ダークは暗い背景で光るように明るく、ライトは明るい背景（scene.bg）に対して 3:1 以上になるよう暗くする（contrast.test.ts で確かめる）
 */
export const mark = {
  danger: { light: "#e04872", dark: "#e0577e" },
  caution: { light: "#c26900", dark: "#e8973a" },
  /** 問題なしの区画。判定の邪魔をしないよう、ほぼ無彩色 */
  ok: { light: "#718391", dark: "#a7b4bc" },
  /** 漁場の区画（必要水深の判定をしない）。業務の色（赤・橙・青・緑）と重ならない紫にして、問題なしと見分ける */
  fishing: { light: "#8d73bb", dark: "#b59be6" },
  /** 必要水深に対して余裕あり（地形の色分け） */
  safe: { light: "#4b86a8", dark: "#7fb3cf" },
  boat: { light: "#528e25", dark: "#7cc35a" },
  selected: { light: "#008aaf", dark: "#37c2e3" },
} satisfies Record<string, ThemePair>;

/** 水深の色。浅い→深いの順の段階と、陸。テーマで変えない */
export const depth = {
  ramp: ["#f2e2b0", "#9fdccb", "#45b0cc", "#2577b3", "#1b4a86", "#162f5c"],
  land: "#a3a9ac",
};

/** 3D の場面の色（背景・霧・光・線）。CSS には出さない */
export const scene = {
  /** 背景：計測端末の地（DESIGN.md の6）。ダークは黒に近い紺、ライトは明るい灰青 */
  bg: { light: "#dde4ea", dark: "#070c13" } satisfies ThemePair,
  /** 海底の下の方眼（座標系があることを示す） */
  floorGrid: "#2fd3e6",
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
  /** 展示会モードの作品の場面で、点だけの海底に添える海岸線 */
  artCoast: { light: "#4a5d68", dark: "#9fb8c4" } satisfies ThemePair,
  /** 測深の範囲の外に続く陸：低い（浜）→高い（岩）。水深の色より目立たないよう、彩度を抑える */
  surroundLand: ["#bdb9a4", "#93a383", "#788a6f", "#8f897b"],
  /** 測深の範囲を示す線 */
  surveyBound: { light: "#4a5d68", dark: "#9fb8c4" } satisfies ThemePair,
};

/** 地震の隆起の画面（#/noto）の3Dの色。CSS には出さない */
export const uplift = {
  /** 海：浅い→深い */
  sea: ["#cfe8f3", "#5aa6cf", "#1d4f7a"],
  /** 陸：低い→高い */
  land: ["#c9d8a8", "#8fae6b", "#a58a5f", "#e9e4da"],
  /** 地震で海から陸になった所 */
  emerged: "#e8973a",
  /** 隆起の量：小さい→大きい */
  up: ["#f4f1ea", "#e7b38a", "#c9553f", "#6e1f3f"],
  /** 実測の水深がある所に混ぜる色 */
  measured: "#3fb59a",
  coastBefore: "#1d4f7a",
  coastAfter: "#c9553f",
  section: "#e8973a",
  /** 海面の板と、断面図の海面の線 */
  seaSurface: "#3d8fbf",
  groundLight: "#445566",
};

/** 漁港の構造物（防波堤・灯台・漁船・建物）。見た目だけで、意味は持たない */
export const harbor = {
  concrete: "#c4c8cb",
  caisson: "#6f777d",
  block: "#8e9397",
  wall: "#d9dde0",
  cabin: "#f2f4f5",
  hullWhite: "#e9edf0",
  hullBlue: "#2d5f8a",
  hullRed: "#8a3b32",
  roof: "#5f7480",
  roofBrick: "#7d5a4c",
  /** 灯台：港に入るとき右手が赤（IALA B） */
  lighthouseRed: "#c8342c",
  lighthouseWhite: "#f1f3f4",
  lamp: "#24303a",
  lampGlowRed: "#601010",
  lampGlowWhite: "#555544",
  cap: "#2b3238",
};

/** 潜る画面（#/dive）の3Dの色。水の中の見え方は光の計算で決まるので、ここは物の元の色と光の色だけを持つ。CSSには出さない */
export const dive = {
  /** 水が散らして目に届く光の色：濁りの少ない外海 */
  waterOpen: "#1f86a6",
  /** 同じく、濁った港の中（植物プランクトンと泥で緑に寄る） */
  waterHarbor: "#7a9a78",
  sun: "#fff3dc",
  /** 海面の上の空：水平線の近く→真上 */
  skyHorizon: "#cfe6f2",
  skyZenith: "#6fabe6",
  sand: "#d3c29b",
  sandShade: "#a8956e",
  silt: "#77755f",
  rock: "#5a554e",
  /** 岩に付く藻：緑の藻、石灰藻（うすい紅色）、褐色の藻 */
  algaeGreen: "#46582a",
  algaeCoralline: "#a06a78",
  algaeBrown: "#5a4420",
  concrete: "#9a9fa2",
  /** コンクリートに付く藻と、海面の近くに付くフジツボ */
  growth: "#47523a",
  barnacle: "#c4c1b2",
  particle: "#eaf6f1",
  bubble: "#eefaff",
  /** 回遊魚：背の青緑と、腹の銀白 */
  fishBack: "#3f6672",
  fishBelly: "#e4eaea",
};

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
