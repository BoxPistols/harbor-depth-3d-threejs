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
  // 現場の眺めの上に置く板（DESIGN.md）：ライトは昼の港に、ダークは日の入りのころの港に重ねる。
  // 眺めの色（海の緑・砂・草）とけんかしないよう、板はほぼ無彩色にして、強い色は意味のある所だけに使う
  bg: { light: "oklch(0.972 0.004 225)", dark: "oklch(0.19 0.014 240)" },
  surface: { light: "oklch(0.995 0.002 225)", dark: "oklch(0.228 0.016 240)" },
  sunken: { light: "oklch(0.945 0.006 225)", dark: "oklch(0.162 0.012 240)" },
  fg: { light: "oklch(0.235 0.022 238)", dark: "oklch(0.955 0.008 220)" },
  muted: { light: "oklch(0.46 0.022 236)", dark: "oklch(0.775 0.018 226)" },
  line: { light: "oklch(0.885 0.01 230)", dark: "oklch(0.36 0.02 236)" },
  /** 主な操作・選択中 */
  accent: { light: "oklch(0.46 0.108 234)", dark: "oklch(0.82 0.095 222)" },
  "accent-soft": { light: "oklch(0.935 0.028 228)", dark: "oklch(0.32 0.045 230)" },
  "on-accent": { light: "oklch(0.99 0 0)", dark: "oklch(0.18 0.03 240)" },
  /** 展示会モードの場面の切り替えで、画面を暗転させる色（どちらのテーマでも黒） */
  fade: { light: "oklch(0 0 0)", dark: "oklch(0 0 0)" },
  /** 断面の始点 */
  start: { light: "oklch(0.58 0.15 60)", dark: "oklch(0.85 0.15 85)" },
  chart: { light: "oklch(0.47 0.108 234)", dark: "oklch(0.82 0.095 222)" },
  "chart-area": { light: "oklch(0.47 0.108 234 / 0.12)", dark: "oklch(0.82 0.095 222 / 0.15)" },
  /** 3D の上に重ねる半透明の板。後ろの眺めの明暗を GLASS_TONE でならしてから重ね、文字が読める濃さにする（contrast.test.ts） */
  glass: { light: "oklch(0.995 0.002 225 / 0.8)", dark: "oklch(0.2 0.016 240 / 0.74)" },
  "glass-line": { light: "oklch(0.3 0.03 238 / 0.13)", dark: "oklch(0.95 0.02 225 / 0.15)" },
  /** 板の中の、押せる所や溝の淡い地。板の上に重ねて使う */
  veil: { light: "oklch(0.3 0.03 238 / 0.06)", dark: "oklch(0.95 0.02 225 / 0.08)" },
  "veil-strong": { light: "oklch(0.3 0.03 238 / 0.12)", dark: "oklch(0.95 0.02 225 / 0.15)" },
  /** 3D の上に板を敷かずに置く地名と、その縁取り */
  "on-view": { light: "oklch(0.995 0 0)", dark: "oklch(0.97 0.012 90)" },
  "view-shade": { light: "oklch(0.24 0.035 235 / 0.8)", dark: "oklch(0.14 0.02 240 / 0.85)" },
  /** 明るい地図の上に置く地名と、その縁 */
  "on-map": { light: "oklch(0.27 0.03 240)", dark: "oklch(0.97 0.012 90)" },
  "map-halo": { light: "oklch(0.99 0.005 90 / 0.92)", dark: "oklch(0.14 0.02 240 / 0.85)" },
  /** ダイアログや案内の後ろの幕。前の板へ目を向けさせるだけにとどめ、3D は見えるままにする */
  scrim: { light: "oklch(0.2 0.02 238 / 0.2)", dark: "oklch(0.1 0.012 240 / 0.4)" },
  focus: { light: "oklch(0.5 0.15 240)", dark: "oklch(0.86 0.1 215)" },
  /** 潜る画面への入口。業務の操作の青と分けて、水の中の青緑にする */
  "dive-entry": { light: "oklch(0.47 0.105 175)", dark: "oklch(0.84 0.13 170)" },
  "dive-entry-soft": { light: "oklch(0.94 0.04 175)", dark: "oklch(0.3 0.06 175)" },
} satisfies Record<string, ThemePair>;

/**
 * 業務の意味の色：危険・注意・問題なし・漁場・漁船・完了。
 * fg は --danger、soft は --danger-soft のように出る
 */
export const semantic = {
  danger: {
    fg: { light: "oklch(0.49 0.18 12)", dark: "oklch(0.79 0.135 16)" },
    soft: { light: "oklch(0.95 0.03 8)", dark: "oklch(0.3 0.08 15)" },
  },
  caution: {
    fg: { light: "oklch(0.48 0.12 60)", dark: "oklch(0.85 0.14 85)" },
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
  /** 区画の枠と航跡の下に敷く縁。写真の明るい所でも線が読めるようにする */
  lineCasing: "#0b1a22",
  /** 色を付けない表示の地形 */
  floorPlain: "#c9cdd0",
  /** 技術ガイドで、色を付けずに形だけを見せるときの粘土と、海底の網の目の線 */
  clay: "#a9aba8",
  meshLine: "#1f4a60",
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

/**
 * 地図の色（陸の写真の代わりに貼る地図、src/scene/port/basemap.ts）。CSS には出さない。
 * 上に重ねる水深・区画・航跡の色が主役なので、彩度を抑える。線は面より濃く、文字は地に対して 4.5:1 以上にする
 */
export const mapStyle = {
  ground: { light: "#f3f1eb", dark: "#1c232a" },
  farm: { light: "#edefdd", dark: "#1f2928" },
  grass: { light: "#e1ead2", dark: "#212e28" },
  scrub: { light: "#d9e5c9", dark: "#213129" },
  forest: { light: "#cadcbd", dark: "#1d3228" },
  sand: { light: "#f2e6c9", dark: "#34322a" },
  sandDot: { light: "#d3c094", dark: "#524d3c" },
  industry: { light: "#e6e4ea", dark: "#262b34" },
  school: { light: "#efe4db", dark: "#2d2b2e" },
  park: { light: "#c9e2bf", dark: "#203a2a" },
  pitch: { light: "#b9d8af", dark: "#274733" },
  grave: { light: "#dfddd2", dark: "#2a2d2c" },
  solar: { light: "#dae1ee", dark: "#222d40" },
  solarLine: { light: "#a9b9d5", dark: "#3a4d6c" },
  parking: { light: "#e9e9ec", dark: "#272f36" },
  /** 防波堤・岸壁・桟橋 */
  pier: { light: "#d3d6d8", dark: "#3b444c" },
  pierLine: { light: "#8c959b", dark: "#6d7983" },
  /** 生け垣と並木 */
  hedge: { light: "#b1cba2", dark: "#2f4d3b" },
  water: { light: "#b4d4e9", dark: "#10273a" },
  waterLine: { light: "#7fb0d0", dark: "#2f5a78" },
  building: { light: "#dad4ca", dark: "#313b44" },
  buildingLine: { light: "#aca497", dark: "#4d5a65" },
  /** 温室 */
  glass: { light: "#e3ebe8", dark: "#293639" },
  glassLine: { light: "#aebfb8", dark: "#465a5c" },
  road: { light: "#ffffff", dark: "#495661" },
  roadLine: { light: "#b5b0a5", dark: "#11161b" },
  /** 国道 */
  national: { light: "#f4c273", dark: "#a97a31" },
  nationalLine: { light: "#c0842a", dark: "#17120b" },
  /** 県道 */
  pref: { light: "#fae39c", dark: "#77693a" },
  prefLine: { light: "#c4a243", dark: "#14130d" },
  /** 農道・歩く道（細い線） */
  track: { light: "#a99a7d", dark: "#6d6a5c" },
  cycle: { light: "#4d8f70", dark: "#58a07f" },
  rail: { light: "#6f757b", dark: "#8b959e" },
  power: { light: "#a49bb4", dark: "#5e5870" },
  text: { light: "#37424b", dark: "#ccd6dd" },
  halo: { light: "#fbfaf6", dark: "#12181d" },
  /** 地区の名前 */
  place: { light: "#262f37", dark: "#e6edf1" },
  parkText: { light: "#2f6539", dark: "#8fc99a" },
  waterText: { light: "#1f5f8a", dark: "#86bbdb" },
  waterHalo: { light: "#dcebf5", dark: "#0d1f2e" },
  /** 国道・県道の番号の印 */
  shield: { light: "#2b5da6", dark: "#3f74bd" },
  shieldText: { light: "#ffffff", dark: "#ffffff" },
  /**
   * 海の上の水深の数字。水の色が明るくても暗くても読めるよう、明るい字に暗い縁を付ける。
   * 真っ白や鮮やかな黄は、3D の最後の明るさの変換で出せず（にじむ、桃色に寄る）、少し抑えた色にしてある
   */
  sounding: { light: "#e6edf0", dark: "#dfe8ec" },
  soundingHalo: { light: "#123243", dark: "#0a1a26" },
  /** 必要水深より浅い点の数字 */
  soundingShallow: { light: "#e8c04a", dark: "#e2b642" },
} satisfies Record<string, ThemePair>;

export type Theme = keyof ThemePair;

/** 書体。テーマで変わらない。数値・座標・単位・コードは等幅（DESIGN.md の3） */
export const fonts = {
  /** 画面の文字。数字と英字は OS の画面用の書体、日本語はそれに合うゴシックになる */
  sans: 'system-ui, -apple-system, "Segoe UI", "Hiragino Sans", "Noto Sans JP", "Yu Gothic UI", sans-serif',
  /** 座標・コード・ファイル名 */
  mono: '"JetBrains Mono", "SF Mono", "SFMono-Regular", Menlo, Consolas, "Liberation Mono", monospace',
} as const;

/** 角の丸み。板・操作・小さい札の3段だけ。テーマで変わらない */
export const shape = { "r-panel": "14px", "r-ctl": "8px", "r-chip": "5px" } as const;

/** 影。眺めの上に浮く板（panel）と、その上に開くもの（pop）の2段 */
export const elevation = {
  "shadow-panel": {
    light: "0 1px 2px oklch(0.25 0.03 238 / 0.10), 0 10px 30px oklch(0.25 0.03 238 / 0.14)",
    dark: "0 1px 2px oklch(0 0 0 / 0.4), 0 12px 34px oklch(0 0 0 / 0.38)",
  },
  "shadow-pop": {
    light: "0 2px 6px oklch(0.25 0.03 238 / 0.14), 0 18px 48px oklch(0.25 0.03 238 / 0.24)",
    dark: "0 2px 6px oklch(0 0 0 / 0.5), 0 20px 52px oklch(0 0 0 / 0.55)",
  },
} satisfies Record<string, ThemePair>;

/**
 * 半透明の板の後ろを、ぼかしたうえで明暗の幅を縮める強さ。白波のような真っ白な所や夜の海のような真っ黒な所が
 * 板の下に来ても文字が読めるので、板そのものは薄くでき、後ろの眺めの色が透ける（contrast.test.ts で同じ計算をする）
 */
export const GLASS_TONE: Record<Theme, { blur: number; saturate: number; contrast: number; brightness: number }> = {
  light: { blur: 18, saturate: 2.2, contrast: 0.5, brightness: 1.5 },
  dark: { blur: 18, saturate: 1.8, contrast: 0.6, brightness: 0.7 },
};
const glassFilter = (theme: Theme) => {
  const { blur, saturate, contrast, brightness } = GLASS_TONE[theme];
  return `blur(${blur}px) saturate(${saturate}) contrast(${contrast}) brightness(${brightness})`;
};

/** CSS 変数の名前と値の一覧（テーマごと） */
export function cssVariables(theme: Theme): [string, string][] {
  return [
    ...Object.entries(base).map(([k, v]): [string, string] => [`--${k}`, v[theme]]),
    ["--glass-filter", glassFilter(theme)],
    ...Object.entries(fonts).map(([k, v]): [string, string] => [`--${k}`, v]),
    ...Object.entries(shape).map(([k, v]): [string, string] => [`--${k}`, v]),
    ...Object.entries(elevation).map(([k, v]): [string, string] => [`--${k}`, v[theme]]),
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
