"""出典と利用条件を site.json に書く。画面の「出典」と README は、ここを元にする。

  python3 -I tools/site/sources.py
データを足したり替えたりしたら、ここも必ず直す。加工したことも、利用条件に合わせて note に書く。
"""
import json
import os

FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../public/data/sites/fukude/site.json")
SOURCES = [
    dict(name="VIRTUAL SHIZUOKA（静岡県 3次元点群データ）", url="https://registry.opendata.aws/virtual-shizuoka/", licence="CC BY 4.0 / ODbL 1.0",
         note="海底は2025年の測深、陸・建物・木・空中写真は2021年の航空測量。格子・面・画像に加工した"),
    dict(name="© OpenStreetMap contributors", url="https://www.openstreetmap.org/copyright", licence="ODbL 1.0", note="道・川・土地の使い方・建物の輪郭・地名。線を間引き、港の座標に直した"),
    dict(name="Overture Maps Foundation", url="https://docs.overturemaps.org/attribution/", licence="ODbL 1.0", note="上の地図データの受け取り元（2026-12-16.0）"),
    dict(name="Microsoft Global ML Building Footprints", url="https://github.com/microsoft/GlobalMLBuildingFootprints", licence="ODbL 1.0", note="周りの街の建物の輪郭の一部（Overture 経由）"),
    dict(name="East Asian Buildings（Zenodo 8174931）", url="https://doi.org/10.5281/zenodo.8174931", licence="CC BY 4.0", note="周りの街の建物の輪郭の一部（Overture 経由）"),
    dict(name="Copernicus DEM GLO-30", url="https://dataspace.copernicus.eu/explore-data/data-collections/copernicus-contributing-missions/collections-description/COP-DEM", licence="Copernicus DEM の利用条件（無償）",
         note="遠くの平野と山。produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved"),
    dict(name="Copernicus Sentinel-2", url="https://sentinel.esa.int/documents/247904/690755/Sentinel_Data_Legal_Notice", licence="Copernicus Sentinel の利用条件（無償・公開）", note="港の周り4kmより外の地面の色。Contains modified Copernicus Sentinel data 2023"),
]

with open(FILE, encoding="utf-8") as f:
    site = json.load(f)
site["sources"] = SOURCES
with open(FILE, "w", encoding="utf-8") as f:
    json.dump(site, f, ensure_ascii=False, separators=(",", ":"))
print("出典", len(SOURCES), "件")
