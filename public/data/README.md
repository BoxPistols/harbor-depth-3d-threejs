# データの利用条件

このフォルダーのデータは、リポジトリの MIT ライセンスの対象ではありません。元のデータの利用条件に従います。

## sites/fukude（福田漁港）

出典と利用条件の一覧は `sites/fukude/site.json` の `sources` と、リポジトリの README「データの出典」にあります。

| ファイル | 元のデータ | 利用条件 |
|---|---|---|
| `depth.bin` `kind.bin` `land.bin` `walls.bin` `trees.bin` `blocks.bin` `boats.json` `photo*.webp` `sea.bin` | VIRTUAL SHIZUOKA（静岡県）を加工 | CC BY 4.0 / ODbL 1.0 |
| `map.json` `buildings.json` `around-objects.bin` | OpenStreetMap、Overture Maps、Microsoft Global ML Building Footprints、East Asian Buildings、VIRTUAL SHIZUOKA を加工 | ODbL 1.0 |
| `around*.webp` `around-ground.bin` `ridge.*` `sea-far.bin` | VIRTUAL SHIZUOKA、OpenStreetMap、Copernicus DEM GLO-30、Copernicus Sentinel-2 を加工 | ODbL 1.0（Copernicus の表示を含む） |

表示の例：静岡県 VIRTUAL SHIZUOKA（CC BY 4.0）／© OpenStreetMap contributors（ODbL 1.0）／Overture Maps Foundation／Contains modified Copernicus Sentinel data 2023

VIRTUAL SHIZUOKA の利用条件は、[静岡県のページ](https://www.pref.shizuoka.jp/machizukuri/1049255/1052183.html)（CC BY 4.0）と [AWS の公開データの一覧](https://registry.opendata.aws/virtual_shizuoka/)（CC BY 4.0 と ODbL）で、建物の輪郭の利用条件は [Zenodo のページ](https://doi.org/10.5281/zenodo.8174931)（CC BY 4.0）で、2026年12月24日に確かめた。

## noto（輪島市門前町 鹿磯漁港の周り）

国土地理院の地理院タイルを加工したもの。加工して作ったデータであり、国土地理院が作ったものではありません。

| ファイル | 中身 | 元のデータ（地理院タイルの ID） |
|---|---|---|
| `bed.bin` | 地震前の高さ。1595×1554点・2.5m 格子（0.05m 刻み） | 下の3つを組み合わせた |
| 〃 陸 | 地震前の測量 | 標高タイル 基盤地図情報 数値標高モデル 5mメッシュのテキスト版（`dem5a`、ズーム15） |
| 〃 地震で海から出た所と、漁港の防波堤・岸壁 | 地震後の標高 − 断層モデルの隆起 | 標高タイル 1mメッシュ（`dem1a_png`、ズーム17。地震後の航空レーザ測量で、測量した時期の記載は見つかっていない） |
| 〃 今も海の下の所 | 推定。地震後の海岸線からの距離と、砂浜の平衡断面（水深 = 0.1 × 距離^(2/3)）から | なし |
| 〃 消波ブロックの山 | 推定。標高タイルでは取り除かれているので、写真で範囲を読み、山の形を足した。山の高さは写真からの見込み | `20240102noto_wazimanishi_0111do` |
| `kind.bin` | 高さの出どころ（0 地震前の測量、1 地震後の測量から逆算、2 推定） | 同上 |
| `relief.bin` | 漁港と岩礁の、岩の細かい起伏。800×1661点・1m 格子（0.05m 刻み、±2m）。1m の標高と `bed.bin` の差 | 標高タイル 1mメッシュ（`dem1a_png`） |
| `blocks.bin` | 消波ブロックを1つずつ置く位置と向き。範囲は写真から読み、1つずつは見た目のための推定（形式は `sites/fukude/blocks.bin` と同じ） | `20240102noto_wazimanishi_0111do` |
| `walls.json` | 漁港の防波堤・突堤・岸壁の輪郭と、地震前の天端の高さ。輪郭は 1m の標高の画像から読み、高さは輪郭の中の標高の中央値から断層モデルの隆起を引いた | 標高タイル 1mメッシュ（`dem1a_png`） |
| `before.webp` `before-s.webp` | 地震前の写真（2020年8〜10月撮影） | 年度別空中写真 2020年度（`nendophoto2020`） |
| `after.webp` `after-s.webp` | 地震後の写真（2024年1月11日撮影） | 令和6年能登半島地震 輪島西地区 正射画像（`20240102noto_wazimanishi_0111do`） |
| `close-before.webp` `close-after.webp`（`-s` は縮めた物） | 漁港と岩礁だけの細かい写真。1画素が 0.4m | 上の2つと同じ写真（ズーム18） |
| `around.bin` `around-*.webp` | ±45km の地形と、±14km の写真（中心ほど細かい）。写真の外は、陸の平均の色で塗った | `dem_png` `dem5a` `dem1a_png` と、上の2つの写真 |
| `canopy.bin` | 林の樹冠の高さ。見た目のための推定で、測った値ではない | `before.webp` と同じ写真 |
| `sea.bin` `sea-far.bin` | 岸までの距離と、外海への開き（波の見た目に使う） | `bed.bin` と `around.bin` |

作り方は `tools/noto`（Python）。`terrain.py` → `photo.py` → `around.py` → `sea.py` の順に動かす。

写真への加工は次の5つ。陸に写っている物の形は変えていない。

1. かすみを引く
2. 斜面の向きによる明るさの差をならす
3. 2枚の明るさと色合いをそろえる
4. 白く写りすぎる岩と砂の明るさを抑え、輪郭を少し立てる
5. 海の水を消す。海の底は、地震後の写真に写っている岩と砂の色で塗り、写っていない所は近くの色で埋める。**地震前の写真の海の底も同じ色なので、地震前の海の底を写したものではない。** 港に浮かぶ船も消える

漁港の消波ブロックの範囲は、3Dのブロックを置くので、すき間の陰に見えるように暗くした（`close-*-s.webp` は3Dのブロックを置かない表示で使うので、写真のまま）。

地震前の高さには、テキスト版の標高タイルを使う。PNG 版（`dem5a_png`）は、能登半島では地震後の測量に入れ替わっているため（[国土地理院の説明](https://maps.gsi.go.jp/development/ichiran.html)では、テキスト版は令和6年10月から更新を止めている）。

利用条件（2026年12月24日に確かめた）：[地理院タイル一覧](https://maps.gsi.go.jp/development/ichiran.html)で、どの元データも「出典の記載のみで利用可能なもの」に入っている。[国土地理院コンテンツ利用規約](https://www.gsi.go.jp/kikakuchousei/kikakuchousei40182.html)に従い、出典と、編集・加工したことを書く。

断層モデルは、[だいち2号の干渉SARの解析結果](https://www.gsi.go.jp/uchusokuchi/20240101noto_insar.html)（国土地理院）に合わせて求めた。
