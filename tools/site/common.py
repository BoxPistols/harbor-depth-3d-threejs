"""福田漁港のデータ作りで共通に使う部品：場面の座標、公開データの取得、画面が読む形への書き出し。

読み込んだデータは信用しない前提で、必ず `python3 -I tools/site/〇〇.py` で動かす（-I は、手元の余計な .py を読み込まない指定）。
取ってきたファイルは SITE_CACHE（既定は tools/site/.cache。git に入れない）に置き、2回目からは読み直さない。
"""
import io, json, math, os, time, urllib.error, urllib.request, zipfile, zlib
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from PIL import Image

Image.MAX_IMAGE_PIXELS = None
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "../../public/data/sites/fukude/")
CACHE = os.environ.get("SITE_CACHE", os.path.join(HERE, ".cache/"))

# 場面の座標：平面直角座標8系（EPSG:6676）の (E0, N0) を原点に、x＝東、z＝南、y＝上。単位は m
EPSG, E0, N0 = 6676, -54500.0, -147900.0
HALF = 820.0  # 港の芯の範囲は、原点から東西南北に 820 m

# ---- VIRTUAL SHIZUOKA（静岡県の点群データ。AWS の公開データ） ----
SHIZUOKA = "https://virtual-shizuoka.s3.ap-northeast-1.amazonaws.com/"


def sheet(name):
    """国土基本図の図郭番号（08NE1595 など）→ 西・南・東・北（m）。1枚は東西400m・南北300m"""
    row, col = ord(name[2]) - 65, ord(name[3]) - 65
    a, b, d, e = map(int, name[4:8])
    north = 300000 - 30000 * row - 3000 * a - 300 * d
    west = -160000 + 40000 * col + 4000 * b + 400 * e
    return west, north - 300, west + 400, north


def sheets(x0, z0, x1, z1):
    """場面の座標の範囲に重なる図郭番号"""
    west, east, south, north = E0 + x0, E0 + x1, N0 - z1, N0 - z0
    out = []
    x = math.floor(west / 400) * 400
    while x < east:
        y = math.floor(south / 300) * 300
        while y < north:
            n, e = y + 150, x + 200
            r, c = int((300000 - n) // 30000), int((e + 160000) // 40000)
            rn, ce = 300000 - 30000 * r - n, e + 160000 - 40000 * c
            a, b = int(rn // 3000), int(ce // 4000)
            out.append(f"08{chr(65 + r)}{chr(65 + c)}{a}{b}{int((rn - 3000 * a) // 300)}{int((ce - 4000 * b) // 400)}")
            y += 300
        x += 400
    return out


def download(url, path):
    """1つ取ってきて path に置く。無い（403・404）ときは空のファイルを置いて None を返す"""
    if os.path.exists(path):
        return path if os.path.getsize(path) > 0 else None
    os.makedirs(os.path.dirname(path), exist_ok=True)
    for t in range(6):
        try:
            data = urllib.request.urlopen(url, timeout=60).read()
            break
        except urllib.error.HTTPError as ex:
            if ex.code in (403, 404):
                open(path, "wb").close()
                return None
            if t == 5:
                raise
        except Exception:
            if t == 5:
                raise
        time.sleep(1 + t)
    with open(path + ".part", "wb") as f:
        f.write(data)
    os.rename(path + ".part", path)
    return path


def shizuoka(years, typ, kind, names, workers=12):
    """図郭ごとに、years の順で最初に見つかったファイルを取る。[(図郭番号, 年, パス)]"""
    def one(nm):
        for y in years:
            key = f"{y}/{typ}/{kind}/08/{nm[2:4]}/{nm[4:6]}/{nm}.zip"
            p = download(SHIZUOKA + key, os.path.join(CACHE, key))
            if p:
                return nm, y, p
        return None
    with ThreadPoolExecutor(workers) as ex:
        return [r for r in ex.map(one, names) if r]


def read_grid(path):
    """0.5m 格子の CSV（id, 東, 北, 高さ, 属性）→ [東, 北, 高さ, 属性] の配列"""
    z = zipfile.ZipFile(path)
    name = next(i for i in z.namelist() if i.lower().endswith((".txt", ".csv", ".xyz")))
    return np.loadtxt(io.BytesIO(z.read(name)), delimiter=",")[:, 1:]


def read_photo(path):
    z = zipfile.ZipFile(path)
    name = next(i for i in z.namelist() if i.lower().endswith(".tif"))
    return Image.open(io.BytesIO(z.read(name))).convert("RGB")


def mosaic(years, typ, x0, z0, x1, z1, res, workers=3):
    """空中写真を1枚につなぐ。(写真, 写っている所の印)"""
    w, h = round((x1 - x0) / res), round((z1 - z0) / res)
    out, got = np.zeros((h, w, 3), np.uint8), np.zeros((h, w), bool)

    def one(item):
        nm, _, path = item
        im = read_photo(path)
        west, south, east, north = sheet(nm)
        ax, ay, bx, by = (west - E0 - x0) / res, (N0 - north - z0) / res, (east - E0 - x0) / res, (N0 - south - z0) / res
        ix0, iy0, ix1, iy1 = max(0, math.floor(ax)), max(0, math.floor(ay)), min(w, math.ceil(bx)), min(h, math.ceil(by))
        if ix1 <= ix0 or iy1 <= iy0:
            return None
        sx, sy = im.size[0] / (bx - ax), im.size[1] / (by - ay)
        box = (max(0, (ix0 - ax) * sx), max(0, (iy0 - ay) * sy), min(im.size[0], (ix1 - ax) * sx), min(im.size[1], (iy1 - ay) * sy))
        return ix0, iy0, np.asarray(im.resize((ix1 - ix0, iy1 - iy0), Image.BOX if sx > 1.2 else Image.BILINEAR, box=box))
    with ThreadPoolExecutor(workers) as ex:
        for r in ex.map(one, shizuoka(years, typ, "Ortho", sheets(x0, z0, x1, z1))):
            if r is None:
                continue
            ix, iy, a = r
            ok = ~((a.max(2) < 4) | (a.min(2) > 252))
            hh, ww = a.shape[:2]
            out[iy:iy + hh, ix:ix + ww][ok] = a[ok]
            got[iy:iy + hh, ix:ix + ww] |= ok
    return out, got


# ---- 画面が読む形への書き出し ----
def write_bin(name, data):
    """deflate（ヘッダー無し）で縮めて書く。ブラウザは DecompressionStream("deflate-raw") で戻す"""
    c = zlib.compressobj(9, zlib.DEFLATED, -15, 9)
    raw = data if isinstance(data, (bytes, bytearray)) else np.ascontiguousarray(data).tobytes()
    packed = c.compress(raw) + c.flush()
    os.makedirs(OUT, exist_ok=True)
    with open(os.path.join(OUT, name), "wb") as f:
        f.write(packed)
    print(f"{name}: {len(raw) / 1e6:.2f} MB → {len(packed) / 1e6:.2f} MB")


def delta16(a):
    """int16 の格子を、行ごとに左どなりとの差にする（よく縮む）。戻すときは行ごとに足し込む"""
    a = np.asarray(a).astype(np.int16)
    d = a.copy()
    d[:, 1:] = (a[:, 1:].astype(np.int32) - a[:, :-1].astype(np.int32)).astype(np.int16)
    return d.astype("<i2")


def update_site(**parts):
    """site.json の一部を書き換える。ほかの項目はそのまま残す"""
    path = os.path.join(OUT, "site.json")
    site = json.load(open(path)) if os.path.exists(path) else {}
    site.update(parts)
    os.makedirs(OUT, exist_ok=True)
    with open(path, "w") as f:
        json.dump(site, f, ensure_ascii=False, indent=1)
        f.write("\n")
