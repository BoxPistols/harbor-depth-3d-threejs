"""周り 8km の海面の場（sea-far.bin。32m 格子 512×512）と、場面の座標 ↔ 経緯度の一次式。

  python3 -I tools/site/sea_far.py <Overture の water の JSON>
海岸線は Overture Maps（© OpenStreetMap contributors、ODbL）の海の面を使う。
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *
from pyproj import Transformer
from scipy import ndimage as nd
from shapely.geometry import shape, box
from shapely.ops import transform, unary_union
import shapely

FAR = dict(file="sea-far.bin", cols=512, rows=512, step=32, x0=-8192, z0=-8192)


def main(path):
    to = Transformer.from_crs(4326, EPSG, always_xy=True)
    back = Transformer.from_crs(EPSG, 4326, always_xy=True)
    to_scene = lambda lon, lat, *_: (lambda e, n: (e - E0, N0 - n))(*to.transform(lon, lat))
    # 経緯度への一次式：±4km の格子点で最小二乗
    g = np.linspace(-4096, 4096, 17)
    x, z = [a.ravel() for a in np.meshgrid(g, g)]
    lon, lat = back.transform(E0 + x, N0 - z)
    m = np.stack([np.ones_like(x), x, z], 1)
    a, b = np.linalg.lstsq(m, lon, rcond=None)[0], np.linalg.lstsq(m, lat, rcond=None)[0]
    err = np.hypot((m @ a - lon) * 91500, (m @ b - lat) * 110900)
    core = (np.abs(x) < 1100) & (np.abs(z) < 1100)
    print("一次式のずれ（m）  芯", err[core].max().round(3), " ±4km", err.max().round(3))
    r = lambda v: float(f"{v:.12g}")
    update_site(id="fukude", name="福田漁港", place="静岡県磐田市", origin=dict(epsg=EPSG, e=E0, n=N0),
                geo=dict(lon0=r(a[0]), lonX=r(a[1]), lonZ=r(a[2]), lat0=r(b[0]), latX=r(b[1]), latZ=r(b[2])),
                survey=dict(sea="2025-10-18", land="2021-09-23", datum="T.P."), seaFar=FAR)

    rows = json.load(open(path))
    area = box(-8800, -8800, 8800, 8800)
    clip = box(137.79, 34.56, 138.0, 34.76)
    ocean, river = [], []
    for w in rows:
        geo = shape(w["geometry"])
        if geo.geom_type not in ("Polygon", "MultiPolygon"):
            continue
        kind = w.get("subtype")
        if kind == "ocean":
            ocean.append(transform(to_scene, geo.intersection(clip)).intersection(area))
        elif kind in ("river", "canal", "water"):
            river.append(transform(to_scene, geo.intersection(clip)).buffer(0).intersection(area))
    ocean, river = unary_union(ocean), unary_union(river)
    n = FAR["cols"] * 2  # 16m で塗ってから半分にする
    c = (np.arange(n) + 0.5) * 16 - 8192
    X, Z = np.meshgrid(c, c)
    sea = shapely.contains_xy(ocean, X, Z)
    # 範囲の東の端（東経138.001°）より外は、海岸線がまっすぐ続くとみなして隣の値を延ばす
    wet = sea | shapely.contains_xy(river, X, Z)
    d = (nd.distance_transform_edt(wet) - nd.distance_transform_edt(~wet)) * 16
    half = lambda v: v.reshape(n // 2, 2, n // 2, 2).mean((1, 3))
    # 港の中と川は静か、海は岸から離れるほど開く
    inner = (np.abs(X) < 820) & (np.abs(Z) < 820)
    core_sea = np.frombuffer(zlib.decompress(open(OUT + "sea.bin", "rb").read(), -15), "u1").reshape(820, 820, 4)[..., 1] / 255
    o = sea.astype("f4")
    ix = np.clip(((X + 820) / 2).astype(int), 0, 819)
    iz = np.clip(((Z + 820) / 2).astype(int), 0, 819)
    o[inner] = core_sea[iz[inner], ix[inner]]
    o = nd.gaussian_filter(o, 1.5) / np.maximum(nd.gaussian_filter(wet.astype("f4"), 1.5), 0.05) * wet
    out = np.stack([np.clip(np.round(128 + half(d) / 8), 0, 255), np.clip(half(o) * 255, 0, 255)], -1).astype("u1")
    write_bin("sea-far.bin", out)
    Image.fromarray(np.concatenate([out[..., 0], out[..., 1]], 1)).save(os.path.join(CACHE, "work/sea-far.png"))


if __name__ == "__main__":
    main(sys.argv[1])
