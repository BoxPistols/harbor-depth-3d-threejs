# 海のシェーダーを段階で学ぶ

Three.js の ShaderMaterial で海の面を書くための、段階ごとの最小サンプルです。`npm run storybook` を開き、「学習/海のシェーダー」を上から順に見ます。つまみ（Controls）の名前はそのまま uniform の名前です。

| 段階 | ストーリー | 増やした1つのこと | 見る点 |
| --- | --- | --- | --- |
| 1 | UVで色を付けて動かす | ShaderMaterial、attribute / uniform / varying | 縞が流れる。板は平らなまま |
| 2 | sin波で頂点を動かす | 頂点シェーダーで `position.y` を書き換える | 網目を出すと頂点の上下が見える。光が無いので立体感は弱い |
| 3 | ノイズとfBm | hash → value noise → simplex → fBm | value noise は格子の筋が見える。`uDisplace` で模様を高さにする |
| 4 | 法線を3つの方法で出す | 差分法・解析的微分・dFdx | 法線を色で見比べる（4b・4c も） |
| 5 | 光を当てる | ランバート → 照り返し → フレネルと空 | 水平に近い角度ほど空を映す |
| 6 | Gerstner波 | 点を横にも動かす | 尖りを上げると頂が尖り、谷が平らになる |
| 7 | 仕上げ | さざ波・泡・深さの色・霧・昼と夜 | 昼（7）と夜（7b）を見比べる |

## ファイル

```
src/learn/ocean/
├─ OceanCanvas.tsx           共通の器（renderer・カメラ・OrbitControls・uTime の更新）
├─ OceanSteps.stories.tsx    段階ごとのストーリー
├─ types.ts                  1段階の定義（シェーダーとつまみ）
├─ waves.ts / waves.test.ts  波の式の TypeScript 版と、法線の式を数値で確かめるテスト
├─ glsl/
│  ├─ noise.glsl             hash21 / valueNoise / snoise / fbm
│  ├─ waves.glsl             sineHeight / sineSlope / gerstnerWaves
│  ├─ lighting.glsl          skyColor / fresnelSchlick / blinnPhong / sunDirection
│  └─ debug.glsl             法線や高さを色で見る表示（uDebug）
└─ steps/                    s1〜s7 の各段階
```

GLSL は Vite の `?raw` で文字列として読み、段階ごとに必要な部品をつなげて使います。

## 法線について分かったこと（waves.test.ts で確かめた）

- 解析的微分の傾きは、ずらし幅 0.0001 の差分法と小数5桁まで一致する
- 差分法のずらし幅を 0.5 にすると、法線が1度以上ずれる（短い波の傾きを取りこぼす）
- Gerstner波の法線の式（GPU Gems 1 第1章）は、波が1本なら位置の偏微分の外積と一致する。重ねると近似になり、尖りを強くするほど差が開く
- 尖り（`uSteepness`）を1以下にしておけば、法線は上を向いたまま（波が裏返らない）

## 気をつけること

- `PlaneGeometry` は XY 平面に立っているので、`rotateX(-Math.PI / 2)` で寝かせてから使う
- `uTime` は `% 1000` で巻き戻す。値が大きいと float の精度が落ちて波がガタつく
- WebGPURenderer では ShaderMaterial（GLSL）はそのまま使えない。TSL で書き直す（次の段階の課題）
