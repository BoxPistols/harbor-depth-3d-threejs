"""周り ±4km の地面：高さの格子・水の印（around-mask.webp）・陸の面の三角形（around-ground.bin）。

  python3 -I tools/site/around_ground.py coast   … 2025年の海岸の測量（ALB Grid）を 1m の升に落とす（最初の1回）
  python3 -I tools/site/around_ground.py height  … 高さと水の印を作る（around_overture.py water のあと）
  python3 -I tools/site/around_ground.py mesh    … 三角形にする
around_points.py のあとに動かす。陸は 2021年の点群、砂浜は形が変わったので 2025年の測量を使う。
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *
from scipy import ndimage as nd
import around_points as points

R = points.R
SOUTH = 1024
WORK = os.path.join(CACHE, "around/")
CORE = 819.2          # 芯の範囲。ここには別の陸の面がある
STEP = 2              # 高さの格子の升（m）
COLS, ROWS = round(2 * R / STEP), round((R + SOUTH) / STEP)
ALB = dict(x0=-4096, z0=-600, x1=4096, z1=1100)


def coast():
    """2025年の海岸の測量。高さ（cm）と、陸の印（1＝陸、0＝水、-1＝測っていない）。1m"""
    w, h = ALB["x1"] - ALB["x0"], ALB["z1"] - ALB["z0"]
    s, n, land = np.zeros(w * h, "f8"), np.zeros(w * h, "i4"), np.zeros(w * h, "i4")

    def one(item):
        d = read_grid(item[2])
        c, r = np.floor(d[:, 0] - E0 - ALB["x0"]).astype(int), np.floor(N0 - d[:, 1] - ALB["z0"] - 1e-6).astype(int)
        ok = (c >= 0) & (r >= 0) & (c < w) & (r < h) & (d[:, 2] > -500)
        return (r * w + c)[ok], d[ok, 2], d[ok, 3] > -1
    with ThreadPoolExecutor(2) as ex:
        for k, z, dry in ex.map(one, shizuoka(["2025"], "ALB", "Grid", sheets(ALB["x0"], ALB["z0"], ALB["x1"], ALB["z1"]))):
            s += np.bincount(k, z, w * h)
            n += np.bincount(k, minlength=w * h)
            land += np.bincount(k, dry, w * h).astype("i4")
    height = np.where(n > 0, np.round(s / np.maximum(n, 1) * 100), points.NONE).astype("i2").reshape(h, w)
    kind = np.where(n > 0, (land * 2 >= n).astype("i1"), -1).astype("i1").reshape(h, w)
    np.savez_compressed(WORK + "coast.npz", height=height, kind=kind)
    print("2025年の海岸：測った割合", (kind >= 0).mean().round(3), "陸", (kind == 1).mean().round(3))


def pool(a, n, how):
    h, w = a.shape
    return how(a.reshape(h // n, n, w // n, n), axis=(1, 3))


def fill(v, ok, rounds=12):
    """値の無い升を、周りの値でなだらかに埋める（粗い格子から順に）"""
    v, ok = np.where(ok, v, 0).astype("f4"), ok.astype("f4")
    levels = [(v, ok)]
    while min(levels[-1][0].shape) > 4 and len(levels) < rounds:
        a, b = levels[-1]
        a, b = (np.pad(q, ((0, q.shape[0] % 2), (0, q.shape[1] % 2))) for q in (a, b))
        levels.append((pool(a, 2, np.sum), pool(b, 2, np.sum)))
    a, b = levels[-1]
    out = a / np.maximum(b, 1e-6)
    for a, b in levels[-2::-1]:
        up = np.asarray(Image.fromarray(out).resize((a.shape[1], a.shape[0]), Image.BILINEAR))
        k = np.minimum(b, 1)
        out = a / np.maximum(b, 1e-6) * k + up * (1 - k)
    return out


def paint(shapes, step=STEP):
    """多角形を格子に塗る"""
    import cv2
    out = np.zeros((round((R + SOUTH) / step), round(2 * R / step)), np.uint8)
    px = lambda ring: np.round((np.asarray(ring.coords) + R) / step * 16).astype(np.int32)
    for g in shapes:
        for p in getattr(g, "geoms", [g]):
            if p.geom_type == "Polygon" and not p.is_empty:
                cv2.fillPoly(out, [px(p.exterior), *(px(i) for i in p.interiors)], 1, cv2.LINE_8, 4)
    return out > 0


def sea_drawn():
    """海の描画（engine）が、岸からの距離として使う値（m）。-10 より内陸では海が描かれない"""
    f = np.frombuffer(zlib.decompress(open(os.path.join(OUT, "sea-far.bin"), "rb").read(), -15), "u1").reshape(512, 512, 2)[..., 0]
    at = lambda n: ((np.arange(n) + 0.5) * STEP - R + 8192) / 32 - 0.5
    return nd.map_coordinates((f.astype("f4") - 128) * 8, np.meshgrid(at(ROWS), at(COLS), indexing="ij"), order=1).astype("f4")


def height():
    """地面の高さ（2m 格子、m）と、水の印。水の印は、岸からの距離を ±24m の白黒にした画像にする（縁がなめらかに切れる）"""
    from around_overture import load
    top, ground = points.raster(-R, -R, R, SOUTH)
    ok = ground != points.NONE
    n = pool(ok, 2, np.sum)
    g = pool(np.where(ok, ground, 0).astype("f8"), 2, np.sum) / np.maximum(n, 1) / 100
    c = np.load(WORK + "coast.npz")
    r0, r1 = round((ALB["z0"] + R) / STEP), ROWS
    kind, high = c["kind"][:(r1 - r0) * 2], c["height"][:(r1 - r0) * 2]
    sea25, land25 = pool(kind == 0, 2, np.sum) >= 2, pool(kind == 1, 2, np.sum) >= 2
    h25 = pool(np.where(kind == 1, high, 0).astype("f8"), 2, np.sum) / np.maximum(pool(kind == 1, 2, np.sum), 1) / 100

    # 水：海と川の面（OSM）のうち、点群で陸と分かった所を除く。海岸は 2025年の測量で決める
    shapes = [s for k, _, s in load("water") if k in ("ocean", "river", "canal")]
    wet = paint(shapes) & ~((n > 0) & (g > 0.7))
    wet[r0:r1][sea25] = True
    wet[r0:r1][land25] = False
    wet = nd.binary_opening(nd.binary_closing(wet, iterations=2), iterations=2)
    # 海の描画が途切れる所（細い水路など）では穴を空けず、写真の水の色をそのまま見せる
    seen = sea_drawn() > -7
    wide = nd.distance_transform_edt(wet) * STEP
    hole = nd.binary_propagation(wet & seen & (wide > 14), mask=wet & seen & (nd.grey_dilation(wide, 13) > 12))
    lab, m = nd.label(hole)
    size = nd.sum_labels(hole, lab, np.arange(m + 1))
    size[0] = 0
    hole = (size * STEP ** 2 > 6000)[lab]
    dry, m = nd.label(~hole)  # 川の中の小さな島は、海の描画に任せて消す
    size = nd.sum_labels(~hole, dry, np.arange(m + 1))
    size[0] = 0
    hole |= (size * STEP ** 2 < 500)[dry] & ~hole
    d = (nd.distance_transform_edt(~hole) - nd.distance_transform_edt(hole)) * STEP  # 陸が正
    d = nd.gaussian_filter(d.astype("f4"), 1.2)

    # 高さ：建物の下は周りの地面でつなぐ。水の中は、岸から離れるほど下げて、海面の下へもぐらせる
    ok = (n > 0) & (np.abs(g) < 60)
    g[r0:r1] = np.where(land25, h25, g[r0:r1])
    ok[r0:r1] |= land25
    ok &= ~wet
    g = fill(g, ok)
    g = nd.gaussian_filter(np.where(ok, g, nd.gaussian_filter(g, 2)), 0.7)
    land = np.maximum(g, np.clip(0.12 + d * 0.03, 0.12, 0.6))  # 海抜 0m 近くの田が、海面と重ならないように
    y = np.where(d > 0, np.minimum(land, 0.12 + np.maximum(d, 0) * 0.5), np.clip(0.12 + d * 0.16, -1.6, 0.12))
    y = nd.gaussian_filter(y.astype("f4"), 0.6)
    np.savez_compressed(WORK + "ground.npz", y=y.astype("f4"), d=d, wet=wet, bare=g.astype("f4"))
    # 画像の値 128 が岸から 5m 沖。そこで陸の面を切る。1段は 1/8 m より細かくしても見分けられない
    sdf = np.clip(np.round(128 + (pool(d, 2, np.mean) + 5) * 5), 0, 255)
    sdf = np.where(sdf < 24, 0, np.where(sdf > 232, 255, np.round(sdf / 4) * 4)).clip(0, 255).astype("u1")
    Image.fromarray(sdf).save(os.path.join(OUT, "around-mask.webp"), lossless=True, quality=100, method=6)
    print("水の穴", hole.mean().round(3), "地面", np.percentile(y[d > 20], [1, 50, 99]).round(2),
          "around-mask.webp", sdf.shape, round(os.path.getsize(os.path.join(OUT, "around-mask.webp")) / 1e3), "KB")


def at(a, x, z):
    """格子の値を、場面の座標で引く（双一次）"""
    return nd.map_coordinates(a, [(np.asarray(z) + R) / STEP - 0.5, (np.asarray(x) + R) / STEP - 0.5], order=1, mode="nearest")


def tolerance(x, z):
    """許す高さのずれ（m）。港から離れるほど粗くする"""
    return 0.34 + 0.24 * np.clip(np.hypot(x, z) - 900, 0, None) / 1000


def mesh(limit="9"):
    """三角形にする。ずれの大きい所から点を足していく（堤防や砂丘は細かく、田や町は粗くなる）"""
    import triangle
    from matplotlib.tri import LinearTriInterpolator, Triangulation
    q = np.load(WORK + "ground.npz")
    y, d = q["y"], q["d"]
    ring = lambda x0, z0, x1, z1, n: np.concatenate([np.stack([np.linspace(a, c, n, endpoint=False), np.linspace(b, e, n, endpoint=False)], 1)
                                                     for a, b, c, e in ((x0, z0, x1, z0), (x1, z0, x1, z1), (x1, z1, x0, z1), (x0, z1, x0, z0))])
    inner, outer = ring(-CORE, -CORE, CORE, CORE, 128), ring(-R, -R, R, SOUTH, 80)
    border = np.concatenate([inner, outer])
    loop = lambda n, o: np.stack([np.arange(n), (np.arange(n) + 1) % n], 1) + o
    segs = np.concatenate([loop(len(inner), 0), loop(len(outer), len(inner))])
    # ずれを調べる点。4m おき。芯の中と、岸から離れた水の中は調べない
    gx, gz = np.meshgrid(np.arange(-R + 2, R, 4), np.arange(-R + 2, SOUTH, 4))
    gx, gz = gx.ravel(), gz.ravel()
    keep = (np.maximum(np.abs(gx), np.abs(gz)) > CORE + 2) & (at(d, gx, gz) > -14)
    gx, gz = gx[keep], gz[keep]
    gy, tol = at(y, gx, gz), tolerance(gx, gz)
    start = (np.abs((gx + R) % 128 - 66) < 2.1) & (np.abs((gz + R) % 128 - 66) < 2.1)
    pts = np.stack([gx[start], gz[start]], 1)
    for it, block in enumerate((96, 64, 48, 36, 28, 24, 20, 18, 16)[:int(limit)]):
        t = triangle.triangulate(dict(vertices=np.vstack([border, pts]), segments=segs, holes=[[0, 0]]), "pQ")
        v, f = t["vertices"], t["triangles"]
        h = at(y, v[:, 0], v[:, 1])
        got = np.ma.filled(LinearTriInterpolator(Triangulation(v[:, 0], v[:, 1], f), h)(gx, gz), 0)
        e = np.abs(got - gy) / tol
        key = ((gx + R) // block).astype(int) * 100000 + ((gz + R) // block).astype(int)
        o = np.lexsort((-e, key))
        first = np.r_[True, key[o][1:] != key[o][:-1]]
        pick = o[first][e[o[first]] > 1]
        print(it, "頂点", len(v), "三角形", len(f), "ずれ 平均", np.abs(got - gy).mean().round(3), "99%", np.percentile(np.abs(got - gy), 99).round(2), "足す", len(pick), flush=True)
        if it == int(limit) - 1 or len(pick) < 200:
            break
        pts = np.unique(np.vstack([pts, np.stack([gx[pick], gz[pick]], 1)]), axis=0)
    # 岸から離れた水の中だけの三角形は要らない
    dv = at(d, v[:, 0], v[:, 1])
    f = f[(dv[f] > -12).any(1)]
    # 芯との境目の折り返し：芯の陸の面の下へもぐらせて、高さの小さな食い違いで海や空が見えないようにする
    n, at0 = len(inner), len(v)
    v = np.vstack([v, inner * (1 - 9 / CORE)])
    h = np.r_[h, h[:n] - 1.2]
    a, b = np.arange(n), (np.arange(n) + 1) % n
    f = np.vstack([f, np.stack([a, b, a + at0], 1), np.stack([b, b + at0, a + at0], 1)])
    pack(v, h, f, "around-ground.bin", "ground")


def pack(v, h, f, name, key):
    """頂点（int16×3：x と z は 0.2m、y は 1cm。差分）と三角形（uint16×3 か int32×3。差分）"""
    used = np.unique(f)
    back = np.full(len(v), -1)
    back[used] = np.arange(len(used))
    v, h, f = v[used], h[used], back[f]
    o = np.lexsort((v[:, 0], (v[:, 1] + R) // 128))
    r = np.empty(len(o), int)
    r[o] = np.arange(len(o))
    p = np.stack([np.round(v[o, 0] * 5), np.round(h[o] * 100), np.round(v[o, 1] * 5)], 1).astype(np.int32)
    t = r[f]
    a, b, c = v[f[:, 0]], v[f[:, 1]], v[f[:, 2]]
    cw = (b[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (b[:, 1] - a[:, 1]) * (c[:, 0] - a[:, 0]) > 0
    t[cw] = t[cw][:, ::-1]  # 上から見て反時計回り（法線が上を向く）
    t = np.take_along_axis(t, (np.argmin(t, 1)[:, None] + np.arange(3)) % 3, 1)
    t = t[np.lexsort((t[:, 1], t[:, 0]))]
    # 1つ目の番号は前の三角形との差、2つ目と3つ目は1つ目との差。小さい数が並んでよく縮む
    i0 = np.diff(t[:, 0], prepend=0)
    di = np.stack([i0, t[:, 1] - t[:, 0], t[:, 2] - t[:, 0]]).astype("<i4")
    dv = np.diff(p, axis=0, prepend=np.zeros((1, 3), int)).astype("<i2")
    assert np.abs(di).max() < 32768, np.abs(di).max()
    write_bin(name, dv.T.tobytes() + di.astype("<i2").tobytes())
    note(**{key: dict(file=name, vertices=len(p), triangles=len(t))})


def note(**parts):
    """around.json（周りのデータの目次）の一部を書き換える"""
    path = os.path.join(OUT, "around.json")
    a = json.load(open(path)) if os.path.exists(path) else {}
    a.update(parts)
    with open(path, "w") as w:
        json.dump(a, w, ensure_ascii=False, indent=1)
        w.write("\n")


if __name__ == "__main__":
    dict(coast=coast, height=height, mesh=mesh)[sys.argv[1]](*sys.argv[2:])
