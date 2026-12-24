"""建物・木・消波ブロック・船を拾うための下ごしらえ：点群と写真を 0.2m 格子にそろえる。

  python3 -I tools/site/objects.py grids
2021年の航空レーザー点群（VIRTUAL SHIZUOKA の LP Original）から、升ごとのいちばん高い点・低い点・途中で返った反射の割合を取る。
地面の高さは、陸の面（core_shape.py shape）と同じ値を使う。物の足もとが陸の面から浮かないように。
"""
import os, pickle, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *
from scipy import ndimage as nd

WORK = os.path.join(CACHE, "work/")
MINE = os.path.join(CACHE, "work-objects/")
R, RES, S = 819.2, 0.2, 8192  # 範囲 ±819.2m、升 0.2m


def grids():
    import laspy
    os.makedirs(MINE, exist_ok=True)
    top, low = np.full((S, S), np.nan, "f4"), np.full((S, S), np.nan, "f4")
    multi, count = np.zeros((S, S), "u2"), np.zeros((S, S), "u2")
    for name, _, path in shizuoka(["2021"], "LP", "Original", sheets(-R, -R, R, R)):
        z = zipfile.ZipFile(path)
        las = laspy.read(io.BytesIO(z.read(next(i for i in z.namelist() if i.lower().endswith((".las", ".laz"))))))
        x, y = np.asarray(las.x) - E0 + R, N0 - np.asarray(las.y) + R
        h, c = np.asarray(las.z).astype("f4"), np.asarray(las.classification)
        ok = (x >= 0) & (y >= 0) & (x < 2 * R) & (y < 2 * R) & (c != 7) & (c != 12)
        if not ok.any():
            continue
        ix, iy, h = (x[ok] / RES).astype(int), (y[ok] / RES).astype(int), h[ok]
        many = np.asarray(las.number_of_returns)[ok] > 1
        x0, y0 = ix.min(), iy.min()
        w, d = ix.max() - x0 + 1, iy.max() - y0 + 1
        k = (iy - y0) * w + ix - x0
        o = np.argsort(h, kind="stable")
        a, b = np.full(w * d, np.nan, "f4"), np.full(w * d, np.nan, "f4")
        a[k[o]] = h[o]
        b[k[o[::-1]]] = h[o[::-1]]
        s = (slice(y0, y0 + d), slice(x0, x0 + w))
        top[s] = np.fmax(top[s], a.reshape(d, w))
        low[s] = np.fmin(low[s], b.reshape(d, w))
        multi[s] += np.bincount(k, many, w * d).reshape(d, w).astype("u2")
        count[s] += np.bincount(k, minlength=w * d).reshape(d, w).astype("u2")
        print(name, len(las), flush=True)
    np.save(MINE + "top.npy", top)
    np.save(MINE + "low.npy", low)
    np.save(MINE + "multi.npy", multi)
    np.save(MINE + "count.npy", count)
    # 地面：陸の面のもと（0.5m 格子、±820）を 0.2m 格子へ
    g = pickle.load(open(WORK + "shape.pkl", "rb"))
    u = ((np.arange(S) + 0.5) * RES - R + HALF) * 2 - 0.5
    rows = [nd.map_coordinates(g["top"], np.meshgrid(u[i:i + 1024], u, indexing="ij"), order=1, mode="nearest") for i in range(0, S, 1024)]
    np.save(MINE + "ground.npy", np.vstack(rows).astype("f4"))
    n = np.clip(np.round(u).astype(int), 0, g["land"].shape[0] - 1)
    np.save(MINE + "land.npy", g["land"][np.ix_(n, n)])
    photo, ok = mosaic(["2021"], "LP", -R, -R, R, R, RES)
    np.save(MINE + "photo.npy", photo)
    print("点のある升", round(float(np.isfinite(top).mean()), 3), "写真", round(float(ok.mean()), 3))


def load(name, mmap=True):
    return np.load(MINE + name + ".npy", mmap_mode="r" if mmap else None)


def cell(v):
    """場面の座標（m）→ 0.2m 格子の番号"""
    return np.floor((np.asarray(v) + R) / RES).astype(int)


def window(x0, z0, x1, z1):
    """場面の座標の四角 → 格子の切り出し"""
    a, b, c, d = np.clip([cell(z0), cell(z1), cell(x0), cell(x1)], 0, S)
    return slice(a, b), slice(c, d)


def fill(a, reach=None):
    """値の無い升に、いちばん近い升の値を入れる。reach（升の数）より遠い所は nan のまま"""
    ok = np.isfinite(a)
    dist, i = nd.distance_transform_edt(~ok, return_indices=True)
    out = a[tuple(i)]
    return out if reach is None else np.where(dist <= reach, out, np.nan)


def linear(rgb):
    """写真の色（sRGB 0〜255）→ 反射率（リニア 0〜1）"""
    c = np.asarray(rgb, float) / 255
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def srgb8(c):
    c = np.clip(np.asarray(c, float), 0, 1)
    return np.round(np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055) * 255).astype(int)
