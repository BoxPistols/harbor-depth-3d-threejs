"""周り ±4km の点群（VIRTUAL SHIZUOKA 2021年 LP Original）を、1m の升の「いちばん高い点」と「地面の高さ」に落とす。

点群は1枚 50〜170MB あるので手元に残さず、読んだそばから升に落として SITE_CACHE/around/points/ に小さく置く。
途中で止めても、次に続きから始まる。使い方: python3 -I tools/site/around_points.py [使ってよい秒数]
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *
import laspy

R = 4096.0            # 周りの範囲は、原点から東西南北に 4096 m
SOUTH = 1100.0        # 南はほとんど海。西の砂浜が切れる所まで読めば足りる
POINTS = os.path.join(CACHE, "around/points/")
NONE = -32768         # 点の無い升


def fetch(nm):
    """点群のファイルの中身。手元にあればそれを、無ければ読むだけで残さない。無い図郭は None"""
    key = f"2021/LP/Original/08/{nm[2:4]}/{nm[4:6]}/{nm}.zip"
    path = os.path.join(CACHE, key)
    if os.path.exists(path):
        return open(path, "rb").read() if os.path.getsize(path) else None
    for t in range(5):
        try:
            return urllib.request.urlopen(SHIZUOKA + key, timeout=60).read()
        except urllib.error.HTTPError as ex:
            if ex.code in (403, 404):
                return None
            if t == 4:
                raise
        except Exception:
            if t == 4:
                raise
        time.sleep(1 + t)


def bin_sheet(nm):
    """1枚ぶんを升に落とす。(いちばん高い点, 地面の点の平均)、どちらも int16・cm・北から南"""
    data = fetch(nm)
    top, ground = np.full(300 * 400, NONE, np.int16), np.full(300 * 400, NONE, np.int16)
    if data:
        z = zipfile.ZipFile(io.BytesIO(data))
        del data
        las = laspy.read(io.BytesIO(z.read(next(i for i in z.namelist() if i.lower().endswith((".las", ".laz"))))))
        west, _, _, north = sheet(nm)
        c, r = np.floor(np.asarray(las.x) - west).astype(np.int64), np.floor(north - np.asarray(las.y)).astype(np.int64)
        h, cls = np.asarray(las.z) * 100, np.asarray(las.classification)
        ok = (c >= 0) & (c < 400) & (r >= 0) & (r < 300) & (h > -2000) & (h < 20000) & (cls != 7) & (cls != 18)
        cell, h, cls = (r * 400 + c)[ok], h[ok], cls[ok]
        np.maximum.at(top, cell, np.round(h).astype(np.int16))
        g = cls == 2
        n = np.bincount(cell[g], minlength=300 * 400)
        s = np.bincount(cell[g], weights=h[g], minlength=300 * 400)
        ground[n > 0] = np.round(s[n > 0] / n[n > 0]).astype(np.int16)
    np.savez_compressed(os.path.join(POINTS, nm + ".part.npz"), top=top.reshape(300, 400), ground=ground.reshape(300, 400))
    os.rename(os.path.join(POINTS, nm + ".part.npz"), os.path.join(POINTS, nm + ".npz"))
    return nm


def raster(x0, z0, x1, z1):
    """升をつないだ (いちばん高い点, 地面)。int16・cm・1m。点の無い升は NONE"""
    out = np.full((2, round(z1 - z0), round(x1 - x0)), NONE, np.int16)
    for nm in sheets(x0, z0, x1, z1):
        path = os.path.join(POINTS, nm + ".npz")
        if not os.path.exists(path):
            continue
        d = np.load(path)
        west, _, _, north = sheet(nm)
        c, r = round(west - E0 - x0), round(N0 - north - z0)
        a, b, e, f = max(0, r), max(0, c), min(out.shape[1], r + 300), min(out.shape[2], c + 400)
        for i, k in enumerate(("top", "ground")):
            out[i, a:e, b:f] = d[k][a - r:e - r, b - c:f - c]
    return out


if __name__ == "__main__":
    limit, start = float(sys.argv[1]) if len(sys.argv) > 1 else 50, time.time()
    os.makedirs(POINTS, exist_ok=True)
    names = sheets(-R, -R, R, SOUTH)
    def far(nm):
        w, s, e, n = sheet(nm)
        return math.hypot((w + e) / 2 - E0, (s + n) / 2 - N0)
    left = [nm for nm in sorted(names, key=far) if not os.path.exists(os.path.join(POINTS, nm + ".npz"))]
    done = 0
    # 1枚で数百MB使うので、同時に読むのは4枚まで
    with ThreadPoolExecutor(4) as ex:
        while left and time.time() - start < limit:
            for nm in ex.map(bin_sheet, left[:8]):
                done += 1
            left = left[8:]
    print(f"{done} 枚を升に落とした。残り {len(left)} / {len(names)} 枚（{time.time() - start:.0f} 秒）")
