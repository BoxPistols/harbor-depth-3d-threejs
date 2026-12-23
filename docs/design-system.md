# 3Dを含むデザインシステムの検討

画面（HTML/CSS）と3D（Three.js）の両方で、同じ意味に同じ色・同じ振る舞いを使えるようにするための検討メモ。
Storybook はその置き場所であり、確認の場所でもある。
（2026-12-06にStorybookは外した。見る人がおらず、CIの時間を短くするため。以下は当時の検討の記録として残す）
見た目の方針（研究室の計測端末：等幅の数値・HUD・方眼・発光）は [DESIGN.md](../DESIGN.md) にまとめた。

## 1. 今の状態と困りごと

| 層 | 今どこにあるか | 困りごと |
|---|---|---|
| 色のトークン（画面） | `src/design/tokens.ts`（唯一の定義）から生成した `src/design/tokens.css` | 解消済み（手順2の前半）。ダークの値の重複は生成で出すだけになった |
| 色（3D） | `src/design/tokens.ts` の `mark`（印）・`depth`（水深）・`scene`（背景・霧・光・線）。`src/design/three.ts` の `threeColor()` で `THREE.Color` にする | 解消済み（手順2）。凡例の色見本も `var(--*-mark)` で同じ値を使う。16進の直書きは単体テストで止める。3D の印もライトとダークで値を分け、コントラストを単体テストで確かめる |
| 部品（画面） | `.btn`・`.seg`・`.toggle`・`.chip`・`.badge` などの CSS クラスと、`OpsPage.tsx` 内の `Kpi`・`ZoneDetail` など | ページの中にあり、単体で見たり試したりできない |
| 部品（3D） | `SeabedScene` が地形・水面・区画・航跡・名札・断面線をまとめて持つ | 1つの部品だけを条件を変えて見る場所がない |

## 2. 方針

### 2.1 トークンを1か所にし、CSS と 3D の両方へ出す

```
src/design/tokens.ts   ← 唯一の定義（意味の名前 → ライト／ダークの値）
  ├─ CSS 変数を生成（:root / [data-theme="dark"] / prefers-color-scheme）
  └─ THREE.Color を生成（oklch → sRGB → リニア。3D は色空間に注意）
```

- 意味の名前で持つ：`status.danger`・`status.caution`・`status.ok`・`boat`・`selected`・`depth.ramp[]`・`land`・`scene.bg` など
- 3D 側の色も「ライト／ダーク」を持つ（今は背景と霧だけが切り替わる）
- 凡例・名札・3D の面が**同じトークン**を参照するので、色の食い違いが構造上起きない
- コントラストの確認（文字色と地の色、3D の上に重ねるガラス面）は、トークンに対して単体テストで機械的に行う

### 2.2 部品を3つの層に分ける

| 層 | 例 | 置き場所 |
|---|---|---|
| Foundations | 色（意味・水深の段階）・文字・間隔・角丸・アイコン | `src/design/` |
| 2D 部品 | Button・Segmented・Toggle・Field・Kpi・Chip/Badge・HelpTip・Dialog（Welcome／HelpDrawer）・Tour・ProfileChart・RecordEditor | `src/ui/` |
| 3D 部品 | Terrain（色の付け方）・Water・ZoneOverlay（面と枠）・BoatTrack・ZoneLabel（HTML の名札）・SectionLine・CameraPreset | `src/scene/` を部品ごとに分ける |
| 組み合わせ | SeabedViewer（3D 部品＋凡例＋読み取り表示）・各ページ | `src/pages/` |

3D 部品は「Three.js の `Object3D` を作って返す関数／クラス」と「受け取る設定（色はトークン）」に分け、
React からは `useSeabedScene` の境界を保ったまま組み合わせる（React の状態に3Dの物は入れない、という今の方針を維持）。

### 2.3 Storybook の使い方

- `@storybook/react-vite`。テーマ（自動／ライト／ダーク）はツールバーの切り替えで `data-theme` を付け替える
- **3D のストーリー**：`canvas` を持つラッパーで `SeabedScene` を作り、Controls（args）で格子の細かさ・高さの強調・色の意味・見込みの年・水面・影などを変える。
  WebGL が無い場合の表示もストーリーにする
- **操作の確かめ**：`play` 関数で、保存・入力エラー・競合などの操作をストーリーの上で再生する
- **見た目の確かめ**：Playwright でストーリーを撮り、前回の画像と比べる。3D は SwiftShader で描き、比較の許容差を少し広めにとる
- **アクセシビリティ**：`@storybook/addon-a11y` でストーリーごとに確認する

## 3. 進め方

1. **土台（このPR）**：Storybook を入れる。Foundations（色・水深の段階・アイコン、画面と3Dの色の並べ比べ）、2D 部品（RecordEditor・ProfileChart・HelpTip・Welcome・HelpDrawer・Tour）、3D（SeabedScene を Controls で操作）のストーリーを置く
2. **トークンの一本化**（済み。値を変えたら `UPDATE_TOKENS=1 npm test` で `tokens.css` を作り直す）：`src/design/tokens.ts` を唯一の定義にし、意味ごとに文字（`fg`）・淡い地（`soft`）・3D の印（`mark`）の役割を持たせた。画面は生成した `tokens.css`、3D は `threeColor()` / `themeColor()` で同じ値を使う。3D の印（`mark`）はライトとダークで値を分け、テーマを切り替えると区画・航跡・必要水深との差の地形を塗り直す。「漁場」は「問題なし」と分けて紫（`mark.fishing`・`semantic.fishing`）にした。読めるかどうかは `src/design/contrast.test.ts` で確かめる（文字 4.5:1、凡例の色見本・3D の印・フォーカスの枠 3:1。ライトの 3D の印は明るい背景に対して 3:1 になるよう濃くした）
3. **部品の切り出し**：`OpsPage.tsx` 内の `Kpi`・`ZoneDetail`・`BoatDetail`・`Overview` と、`.btn`・`.seg` などを React 部品にする
4. **3D 部品の分割**：`SeabedScene` から ZoneOverlay・BoatTrack・SectionLine を分け、それぞれのストーリーを作る
5. **見た目の回帰テスト**：ストーリーの撮影を CI に入れる

## 4. MUI を使う場合

このリポジトリは素の CSS で軽く保っている。MUI に寄せる場合も、2.1 のトークンを
`createTheme({ palette, colorSchemes })` に流し込めば、MUI の部品と 3D が同じ色を参照できる。
3D 側は MUI とは独立なので、トークンを経由する形にしておけば移行の影響を受けない。
