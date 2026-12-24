"""Overture Maps（AWS の公開データ）から、周り ±4km に重なる建物と水の面だけを読み、SITE_CACHE/around/ に置く。

  python3 -I tools/site/around_overture.py building
  python3 -I tools/site/around_overture.py water
ファイル全体は大きいので、範囲の索引（parquet の統計）を見て、要る行のかたまりだけを HTTP の範囲読みで取る。
"""
import html, os, re, sys, urllib.parse
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *
import pyarrow.compute as pc
import pyarrow.parquet as pq
import shapely
from pyproj import Transformer

HOST, RELEASE = "https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com/", "release/2026-12-16.0/"
AREA = (137.853, 34.640, 137.957, 34.7065)  # 西・南・東・北
KINDS = dict(building="theme=buildings/type=building/", water="theme=base/type=water/")
WORK = os.path.join(CACHE, "around/")


class Remote(io.RawIOBase):
    """S3 のファイルを、読む所だけ取り寄せる"""
    def __init__(self, key, size):
        self.url, self.size, self.at = HOST + urllib.parse.quote(key), size, 0

    def readable(self): return True
    def seekable(self): return True
    def tell(self): return self.at

    def seek(self, o, how=0):
        self.at = o if how == 0 else self.at + o if how == 1 else self.size + o
        return self.at

    def readinto(self, b):
        n = min(len(b), self.size - self.at)
        if n <= 0:
            return 0
        req = urllib.request.Request(self.url, headers={"Range": f"bytes={self.at}-{self.at + n - 1}"})
        for t in range(5):
            try:
                d = urllib.request.urlopen(req, timeout=40).read()
                break
            except Exception:
                if t == 4:
                    raise
                time.sleep(1 + t)
        b[:len(d)] = d
        self.at += len(d)
        return len(d)


def rows(kind):
    w, s, e, n = AREA
    x = urllib.request.urlopen(HOST + "?" + urllib.parse.urlencode({"list-type": "2", "prefix": RELEASE + KINDS[kind]}), timeout=60).read().decode()
    files = [(html.unescape(k), int(v)) for k, v in re.findall(r"<Contents><Key>(.*?)</Key>.*?<Size>(\d+)</Size>", x)]

    def one(f):
        pf = pq.ParquetFile(io.BufferedReader(Remote(*f), 1 << 16))
        md = pf.metadata
        ix = {md.schema.column(i).path: i for i in range(md.num_columns)}
        near = []
        for g in range(md.num_row_groups):
            st = lambda c: md.row_group(g).column(ix[c]).statistics
            if st("bbox.xmin").min < e and st("bbox.xmax").max > w and st("bbox.ymin").min < n and st("bbox.ymax").max > s:
                near.append(g)
        if not near:
            return []
        t = pf.read_row_groups(near, columns=["geometry", "bbox", "subtype", "class", "sources"])
        b = t["bbox"].combine_chunks()
        f = b.field
        return t.filter(pc.and_(pc.and_(pc.less(f("xmin"), e), pc.greater(f("xmax"), w)), pc.and_(pc.less(f("ymin"), n), pc.greater(f("ymax"), s)))).to_pylist()
    with ThreadPoolExecutor(20) as ex:
        return [r for part in ex.map(one, files) for r in part]


def scene(geometry, to=Transformer.from_crs(4326, EPSG, always_xy=True)):
    """経緯度の形 → 場面の座標（x＝東、z＝南）"""
    def turn(a):
        e, n = to.transform(a[:, 0], a[:, 1])
        return np.stack([e - E0, N0 - n], 1)
    return shapely.transform(geometry, turn)


def load(kind):
    """[(種類, 出典の名前, 場面の座標の形)]"""
    return [(c, src, shapely.from_wkt(g)) for c, src, g in json.load(open(WORK + kind + ".json"))]


if __name__ == "__main__":
    kind, t0 = sys.argv[1], time.time()
    os.makedirs(WORK, exist_ok=True)
    box = shapely.box(AREA[0] - 0.05, AREA[1] - 0.05, AREA[2] + 0.05, AREA[3] + 0.05)
    out = []
    for r in rows(kind):
        g = shapely.from_wkb(r["geometry"])
        if g.geom_type not in ("Polygon", "MultiPolygon"):
            continue  # 線で描かれた小川は使わない
        if kind == "water":
            g = shapely.make_valid(g).intersection(box)
        out.append((r["class"] or r["subtype"], sorted({s["dataset"] for s in r["sources"]})[0], shapely.to_wkt(scene(g), rounding_precision=2)))
    json.dump(out, open(WORK + kind + ".json", "w"), ensure_ascii=False)
    print(kind, len(out), "件", round(time.time() - t0, 1), "秒")
