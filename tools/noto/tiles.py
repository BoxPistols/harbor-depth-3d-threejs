"""地震の隆起（#/noto）のデータ作りで共通に使う部品：範囲と格子、地理院タイルの取得、断層モデルの隆起、書き出し。

必ず `python3 -I tools/noto/〇〇.py` で動かす。取ってきたタイルは NOTO_CACHE（既定は tools/noto/.cache。git に入れない）に置く。
"""
import io, math, os, time, urllib.error, urllib.request, zlib
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from PIL import Image
from scipy.ndimage import map_coordinates

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "../../public/data/noto/")
CACHE = os.environ.get("NOTO_CACHE", os.path.join(HERE, ".cache/"))

# 芯の範囲（輪島市門前町 鹿磯漁港の周り）と、2.5m 格子。行は北から南、列は西から東
WEST, SOUTH, EAST, NORTH = 136.70, 37.2705, 136.745, 37.3055
COLS, ROWS = 1595, 1554
KX, KY = 111320 * math.cos(math.radians(37.3)), 110950.0      # 1度の長さ（m）。src/domain/uplift/noto.ts と同じ
WIDTH, HEIGHT = (EAST - WEST) * KX, (NORTH - SOUTH) * KY
STEP = WIDTH / (COLS - 1)

# ---- 地理院タイル ----
GSI = "https://cyberjapandata.gsi.go.jp/xyz/"
BEFORE_PHOTO = "nendophoto2020"                               # 簡易空中写真（2020年8月〜10月撮影）
AFTER_PHOTO = "20240102noto_wazimanishi_0111do"               # 正射画像（2024年1月11日撮影）


def pixel(lon, lat, z):
    """経度・緯度 → ズーム z の画素の位置"""
    n = 256 * 2 ** z
    return (np.asarray(lon) + 180) / 360 * n, (1 - np.arcsinh(np.tan(np.radians(lat))) / math.pi) / 2 * n


def tile(layer, z, x, y, ext):
    path = os.path.join(CACHE, layer, str(z), f"{x}_{y}.{ext}")
    if not os.path.exists(path):
        os.makedirs(os.path.dirname(path), exist_ok=True)
        for wait in (1, 3, 9, 27):
            try:
                with urllib.request.urlopen(f"{GSI}{layer}/{z}/{x}/{y}.{ext}", timeout=60) as r:
                    data = r.read()
                break
            except urllib.error.HTTPError as e:
                if e.code != 404:
                    raise
                data = b""                                    # データの無い所
                break
            except OSError:
                time.sleep(wait)
        else:
            raise SystemExit(f"{layer}/{z}/{x}/{y} を読めませんでした")
        with open(path, "wb") as f:
            f.write(data)
    with open(path, "rb") as f:
        return f.read()


def mosaic(layer, z, box, ext="png", decode=None, bands=4):
    """範囲 box（西・南・東・北）のタイルを並べた1枚と、左上の画素の位置"""
    (x0, y0), (x1, y1) = (tuple(int(v // 256) for v in pixel(a, b, z)) for a, b in ((box[0], box[3]), (box[2], box[1])))
    decode = decode or (lambda data: np.asarray(Image.open(io.BytesIO(data)).convert("RGBA")))
    out = np.full(((y1 - y0 + 1) * 256, (x1 - x0 + 1) * 256) + ((bands,) if bands else ()), 0 if bands else np.nan, np.uint8 if bands else np.float32)
    at = [(x, y) for x in range(x0, x1 + 1) for y in range(y0, y1 + 1)]
    with ThreadPoolExecutor(8) as pool:
        for (x, y), data in zip(at, pool.map(lambda p: tile(layer, z, *p, ext), at)):
            if data:
                out[(y - y0) * 256:(y - y0 + 1) * 256, (x - x0) * 256:(x - x0 + 1) * 256] = decode(data)
    return out, (x0 * 256, y0 * 256)


def height_png(data):
    """標高タイル（PNG）→ m。無い所は NaN"""
    a = np.asarray(Image.open(io.BytesIO(data)).convert("RGB")).astype(np.int64)
    v = a[..., 0] * 65536 + a[..., 1] * 256 + a[..., 2]
    return np.where(v == 2 ** 23, np.nan, np.where(v < 2 ** 23, v, v - 2 ** 24) * 0.01).astype(np.float32)


def height_text(data):
    """標高タイル（テキスト）→ m。無い所は NaN"""
    rows = data.decode("ascii").strip().split("\n")
    return np.array([[np.nan if c == "e" else float(c) for c in r.rstrip(",").split(",")] for r in rows], np.float32)


def sample(image, origin, lon, lat, z, order=1):
    """並べた1枚を、経度・緯度の表の位置で読む。NaN にかかる所は NaN のまま"""
    x, y = pixel(lon, lat, z)
    at = np.array([y - origin[1] - 0.5, x - origin[0] - 0.5])
    return map_coordinates(image, at, order=order, mode="nearest", output=np.float32)


def grid(cols=COLS, rows=ROWS, box=(WEST, SOUTH, EAST, NORTH)):
    """格子の点の経度・緯度"""
    return np.meshgrid(np.linspace(box[0], box[2], cols), np.linspace(box[3], box[1], rows))


# ---- 断層モデル（src/domain/uplift/noto.ts の NOTO_FAULTS と同じ値。Okada 1985） ----
FAULTS = [
    (-24.375, -1.659, 5.25, 12.5, 30.5, 13.05, 12.45, 70.7, 8.0),
    (-0.983, 35.87, 8.13, 28.0, 39.9, 90.0, 14.81, 150.0, 6.53),
    (24.234, 28.599, 17.29, 51.8, 32.6, 54.78, 13.54, 98.9, 8.0),
]


def _up(e, n, depth, strike, dip, length, width, rake, slip):
    k, (st, di, ra) = 0.5, np.radians([strike, dip, rake])
    cd, sd, d = np.cos(di), np.sin(di), depth + np.sin(di) * width / 2
    ec, nc = e + np.cos(st) * cd * width / 2, n - np.sin(st) * cd * width / 2
    x, y = np.cos(st) * nc + np.sin(st) * ec + length / 2, np.sin(st) * nc - np.cos(st) * ec + cd * width
    p, q = y * cd + d * sd, y * sd - d * cd

    def parts(xi, eta):
        r, db, X = np.sqrt(xi ** 2 + eta ** 2 + q ** 2), eta * sd - q * cd, np.sqrt(xi ** 2 + q ** 2)
        i5 = k * 2 / cd * np.arctan((eta * (X + q * cd) + X * (r + X) * sd) / (xi * (r + X) * cd))
        i4 = k / cd * (np.log(r + db) - sd * np.log(r + eta))
        ss = db * q / (r * (r + eta)) + q * sd / (r + eta) + i4 * sd
        ds = db * q / (r * (r + xi)) + sd * np.arctan(xi * eta / (q * r)) - i5 * sd * cd
        return -(np.cos(ra) * ss + np.sin(ra) * ds) * slip / (2 * np.pi)
    return parts(x, p) - parts(x, p - width) - parts(x - length, p) + parts(x - length, p - width)


def model_uplift(lon, lat):
    """断層モデルの上下の変位（m）"""
    e, n = (np.asarray(lon) - 137.0) * KX / 1000, (np.asarray(lat) - 37.3) * KY / 1000
    return sum(_up(e - f[0], n - f[1], *f[2:]) for f in FAULTS).astype(np.float32)


# ---- 書き出し ----
def write_grid(name, metres, scale):
    """高さの格子を、横・縦の差分の int16 にして縮める（読む側は src/domain/uplift/noto.ts の decodeBed）"""
    v = np.round(metres / scale).astype(np.int32)
    d = v.copy()
    d[:, 1:] -= v[:, :-1]
    e = d.copy()
    e[1:] -= d[:-1]
    e = e.astype(np.int16)                                    # 桁あふれは、足し戻すときに元へ戻る
    b = e.view(np.uint8).reshape(-1, 2)
    raw = np.concatenate([b[:, 0], b[:, 1]]).tobytes()        # 下位と上位のバイトを分けると、よく縮む
    c = zlib.compressobj(9, zlib.DEFLATED, -15)
    data = c.compress(raw) + c.flush()
    os.makedirs(OUT, exist_ok=True)
    with open(os.path.join(OUT, name), "wb") as f:
        f.write(data)
    print(f"{name}: {len(data) / 1024:.0f} KB（{metres.shape[1]}×{metres.shape[0]}）")
