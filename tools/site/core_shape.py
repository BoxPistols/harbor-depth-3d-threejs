"""港の芯（±820m）の形：海底の高さ、陸と海の境目、海面を描くための場。

  python3 -I tools/site/core_shape.py grids   … 0.5m 格子を読んで控えに置く（最初の1回）
  python3 -I tools/site/core_shape.py depth   … 陸の境目と、海底の高さを作る
  python3 -I tools/site/core_shape.py sea     … 海面の場を作る（depth のあと）
"""
import os, pickle, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *
from scipy import ndimage as nd

WORK = os.path.join(CACHE, "work/")
S = 3280  # 0.5m 格子の一辺の升の数
# 海底の格子（1m）と、海面の場（2m）
DEPTH = dict(file="depth.bin", cols=1640, rows=1080, step=1, x0=-820, z0=-260)
SEA = dict(file="sea.bin", cols=820, rows=820, step=2, x0=-820, z0=-820)


def grids():
    """2025年の海の測量（ALB）と 2021年の陸の測量（LP）を、同じ 0.5m 格子に並べる"""
    os.makedirs(WORK, exist_ok=True)
    for typ, year in (("ALB", "2025"), ("LP", "2021")):
        z, t = np.full((S, S), np.nan, "f4"), np.full((S, S), -1, "i2")  # t: -1=無し 0=水 1,2=陸
        for _, _, p in shizuoka([year], typ, "Grid", sheets(-HALF, -HALF, HALF, HALF)):
            d = read_grid(p)
            ix = np.floor((d[:, 0] - E0 + HALF) * 2).astype(int)
            iy = np.floor((N0 - d[:, 1] + HALF) * 2 - 1e-6).astype(int)
            ok = (ix >= 0) & (iy >= 0) & (ix < S) & (iy < S) & (d[:, 2] > -500)
            z[iy[ok], ix[ok]] = d[ok, 2]
            t[iy[ok], ix[ok]] = np.where(d[ok, 3] < -1, 0, d[ok, 3] + 1)
        np.savez_compressed(WORK + f"grid_{typ}.npz", z=z, t=t)
        print(typ, "データのある割合", round(float(np.isfinite(z).mean()), 3))


def land_mask():
    """陸の印（0.5m 格子）と、陸の高さ。海の測量がある所は 2025年、無い所は 2021年の値"""
    a, l = np.load(WORK + "grid_ALB.npz"), np.load(WORK + "grid_LP.npz")
    az, at, lz, lt = a["z"], a["t"], l["z"], l["t"]
    use = at >= 0
    land = np.where(use, at > 0, lt > 0)
    h = np.where(use & np.isfinite(az), az, lz)
    h = np.where(land | use, h, np.nan)
    land &= ~(h < 0.05)  # 波や船の点を陸と数えない
    # 70m² 未満の島（船・浮き・杭）を除き、100m² 未満の水たまりを埋める
    lab, n = nd.label(land)
    keep = nd.sum_labels(land, lab, np.arange(n + 1)) >= 280
    keep[0] = False
    land = keep[lab]
    hole, m = nd.label(~land)
    small = nd.sum_labels(~land, hole, np.arange(m + 1)) < 400
    small[0] = False
    return land | small[hole], h, (at == 0) & np.isfinite(az), az


def outlines(land):
    """陸の輪郭を多角形にする（m）。0.55m までのずれで点を間引く"""
    import contourpy
    from shapely.geometry import Polygon
    f = np.pad(nd.gaussian_filter(land.astype("f4"), 0.9), 1)
    pts, offs = contourpy.contour_generator(z=f, fill_type="OuterOffset").filled(0.5, 2.0)
    out = []
    for p, o in zip(pts, offs):
        rings = [(p[o[i]:o[i + 1]] - 0.5) * 0.5 - HALF for i in range(len(o) - 1)]
        g = Polygon(rings[0], [r for r in rings[1:] if len(r) > 3]).buffer(0)
        out += list(g.geoms) if g.geom_type == "MultiPolygon" else [g]
    return [g.simplify(0.55) for g in out if g.area > 60]


def fill_near(v, ok):
    """値の無い升に、いちばん近い升の値を入れる"""
    i = nd.distance_transform_edt(~ok, return_distances=False, return_indices=True)
    return v[tuple(i)]


def middle(v, ok, r):
    """周り (2r+1)m 四方の、測った升だけの中央値"""
    pad = np.pad(np.where(ok, v, np.nan), r, constant_values=np.nan)
    out = np.empty_like(v)
    n = 2 * r + 1
    for y in range(0, v.shape[0], 90):  # 一度に広げると大きいので、帯に分ける
        rows = min(90, v.shape[0] - y)
        w = np.lib.stride_tricks.sliding_window_view(pad[y:y + rows + 2 * r], (n, n))
        out[y:y + rows] = np.nanmedian(w.reshape(rows, v.shape[1], n * n), -1)
    return out


def depth():
    import warnings
    warnings.simplefilter("ignore", RuntimeWarning)  # 周りに1つも測点の無い升の中央値（nan）は、あとで近くの値に替える
    land, h, wet, az = land_mask()
    polys = outlines(land)
    # 陸の高さ：陸の升だけでならし、海側にも延ばしておく（縁の頂点が水面の高さを拾わないように）
    ok = land & np.isfinite(h)
    g = nd.gaussian_filter(np.where(ok, h, 0), 0.8) / np.maximum(nd.gaussian_filter(ok.astype("f4"), 0.8), 1e-3)
    top = fill_near(np.where(ok, g, 0), ok).astype("f4")
    print("陸の面", len(polys), "点", sum(len(p.exterior.coords) + sum(len(i.coords) for i in p.interiors) for p in polys))

    # ---- 海底（1m）。0.5m 格子の2×2の平均 → 外れた点を除く → 3m 四方の中央値 ----
    r0 = int((DEPTH["z0"] + HALF) * 2)
    crop = lambda a: a[r0:r0 + DEPTH["rows"] * 2, :DEPTH["cols"] * 2]
    pool = lambda a: a.reshape(DEPTH["rows"], 2, DEPTH["cols"], 2)
    # 岸壁から 1.5m 以内の点は、壁や船の反射が混ざるので使わない
    use = crop(wet & (nd.distance_transform_edt(~land) > 3))
    w = pool(use).sum((1, 3))
    d = (pool(np.where(use, crop(np.nan_to_num(az)), 0)).sum((1, 3)) / np.maximum(w, 1)).astype("f4")
    is_land = pool(crop(land)).mean((1, 3)) >= 0.5
    seen = (w > 0) & ~is_land & (d < 0.3)  # 水の印でも、海面より明らかに高い点は使わない
    m7 = middle(d, seen, 3)
    odd = seen & (np.abs(d - m7) > 0.6)  # 浮き・ロープ・魚群など、周り 7m 四方の中央値から 0.6m より離れた点
    seen &= ~odd
    d = np.where(seen, middle(d, seen, 1), 0)
    base = fill_near(d, seen)
    away, near = nd.distance_transform_edt(~seen), nd.distance_transform_edt(is_land)
    # 測った升から 3m 以内の抜け（岸壁ぎわ・外れた点の跡）は、周りから補った所として分ける
    kind = np.where(is_land, 2, np.where(seen, 1, np.where(away <= 3, 3, 0))).astype("u1")
    far = kind == 0
    base = np.where(kind == 3, nd.gaussian_filter(base, 1.2), base)
    # 測っていない海：近くの値を延ばして、なだらかにする（描くためだけの値。計算には kind で除く）
    base = np.where(far, nd.gaussian_filter(base, 12), base)
    # 砂浜の下：陸の面との継ぎ目に隙間ができないよう、陸の高さより少し低い面を続ける。
    # 砂浜は、水ぎわから 1〜3m 入った所が低く（0.7m 未満）、でこぼこも少ない所。岸壁と消波ブロックは当てはまらない
    t1 = pool(crop(top)).mean((1, 3))
    rough = np.sqrt(np.maximum(nd.gaussian_filter(t1 ** 2, 2.5) - nd.gaussian_filter(t1, 2.5) ** 2, 0))
    ring = is_land & (near >= 1) & (near <= 3)
    sandy = nd.gaussian_filter((ring & (t1 < 0.7) & (rough < 0.25)).astype("f4"), 6) / np.maximum(nd.gaussian_filter(ring.astype("f4"), 6), 1e-4)
    beach = fill_near(np.where(ring, sandy, 0), ring) > 0.6
    base = np.where(is_land & beach & (near < 40), np.maximum(base, np.minimum(t1 - 0.3, 2)), base)
    write_bin("depth.bin", delta16(np.round(base * 100)))
    write_bin("kind.bin", kind)
    print("測った海", int((kind == 1).sum()), "m²　補った所", int((kind == 3).sum()), "m²　未計測", int((kind == 0).sum()), "m²　外れた点", int(odd.sum()),
          "　高さ", d[seen].min().round(2), d[seen].max().round(2))
    pickle.dump(dict(polys=polys, top=top, land=land), open(WORK + "shape.pkl", "wb"))
    np.savez_compressed(WORK + "depth.npz", h=base.astype("f4"), kind=kind)
    update_site(depth=DEPTH, kind={**DEPTH, "file": "kind.bin"})


def sea():
    land = pickle.load(open(WORK + "shape.pkl", "rb"))["land"]
    q = np.load(WORK + "depth.npz")
    base, kind = q["h"], q["kind"]
    # ---- 海面の場（2m） ----
    n = SEA["cols"]
    half = lambda a: a.reshape(n, 4, n, 4).mean((1, 3))
    dist = nd.distance_transform_edt(~land) * 0.5 - nd.distance_transform_edt(land) * 0.5
    dist2 = half(dist)
    L2 = half(land.astype("f4")) > 0.5
    # 外海への開き：南寄りの各方向に、陸に当たらず範囲の外へ出られる割合。波の来る向き（南）に重みを置く
    step, acc, total = 4.0, np.zeros((n // 2, n // 2)), 0.0
    Lc = land.reshape(n // 2, 8, n // 2, 8).mean((1, 3)) > 0.3
    m = n // 2
    yy, xx = np.mgrid[0:m, 0:m]
    for ang in np.arange(-80, 81, 8):
        weight = np.cos(np.radians(ang * 0.9)) ** 2
        dx, dz = np.sin(np.radians(ang)), np.cos(np.radians(ang))
        open_ = np.ones((m, m), bool)
        for k in range(1, int(1700 / step)):
            px, pz = np.round(xx + dx * k).astype(int), np.round(yy + dz * k).astype(int)
            inside = (px >= 0) & (px < m) & (pz < m) & (pz >= 0)
            if not inside.any():
                break
            # 西の端の z<230（砂州と川）と、東の端の z<-150（浜と町）から出る向きは、外海ではない
            closed = ((px < 0) & (pz * step - HALF < 230)) | ((px >= m) & (pz * step - HALF < -150))
            open_ &= ~closed & ~(inside & Lc[np.clip(pz, 0, m - 1), np.clip(px, 0, m - 1)])
        acc += open_ * weight
        total += weight
    # 回り込み（回折）のぶん、水の上だけでならす
    water = (~Lc).astype("f4")
    o = np.where(Lc, 0, acc / total)
    for sig in (3, 6):
        o = nd.gaussian_filter(o, sig) / np.maximum(nd.gaussian_filter(water, sig), 1e-3) * water
    opened = np.clip(nd.zoom(o, 2, order=1), 0, 1)
    # 測った範囲：未計測の海から 20m かけて立ち上げる（岸壁ぎわは薄めない）
    full = np.zeros((n, n), "f4")
    k2 = kind.reshape(DEPTH["rows"] // 2, 2, DEPTH["cols"] // 2, 2)
    row = int((DEPTH["z0"] + HALF) / 2)
    unseen = np.ones((n, n), bool)
    unseen[row:row + k2.shape[0]] = (k2 == 0).mean((1, 3)) > 0.5
    unseen &= ~L2
    big, c = nd.label(unseen)
    size = nd.sum_labels(unseen, big, np.arange(c + 1))
    unseen &= (size >= 40)[big]  # 小さな抜けは周りと同じに見せる（計算では未計測のまま）
    t = np.clip(nd.distance_transform_edt(~unseen) * 2 / 24, 0, 1)
    full = t * t * (3 - 2 * t)
    # 砕波：外海に開いた浅い所。測っていない所は、浜からの距離で代える
    dd = np.full((n, n), 9.0, "f4")
    dd[row:row + k2.shape[0]] = -np.minimum(base, 0).reshape(DEPTH["rows"] // 2, 2, DEPTH["cols"] // 2, 2).mean((1, 3))
    ss = lambda a, b, v: (lambda q: q * q * (3 - 2 * q))(np.clip((v - a) / (b - a), 0, 1))
    by_depth = ss(2.9, 1.3, dd)
    by_dist = ss(150, 30, dist2)
    surf = opened * np.where(full > 0.5, by_depth, by_dist) * ~L2
    surf = nd.gaussian_filter(surf, 2)
    enc = lambda v: np.clip(np.round(v), 0, 255).astype("u1")
    sea = np.stack([enc(128 + dist2 * 2), enc(opened * 255), enc(full * 255), enc(surf * 255)], -1)
    write_bin("sea.bin", sea)
    update_site(sea=SEA)
    v = np.concatenate([np.concatenate([sea[..., 0], sea[..., 1]], 1), np.concatenate([sea[..., 2], sea[..., 3]], 1)], 0)
    Image.fromarray(v).save(WORK + "sea.png")


if __name__ == "__main__":
    dict(grids=grids, depth=depth, sea=sea)[sys.argv[1]]()
