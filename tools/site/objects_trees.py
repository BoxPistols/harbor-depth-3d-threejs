"""木と生け垣：点群のいちばん高い面と地面の差（樹冠の高さ）から、木を1本ずつ拾う。

  python3 -I tools/site/objects.py trees
位置・高さ・樹冠の広さは点群、色は写真から取る。松・広葉樹・低木の別は、高さと場所からの見立て（樹種の調査ではない）。
"""
import json
from objects_grid import *
from skimage.feature import peak_local_max
from skimage.segmentation import watershed

STEP, N = 0.4, 4096
PINE, BROAD, SHRUB = 0, 1, 2
# 木ではない高い物がある所（x0, z0, x1, z1）：防波堤と消波ブロック、桟橋、橋、電柱の足場
NOT = [(-560, -120, -400, 60), (-420, -60, 830, 830), (-560, -640, -540, -90), (-385, -630, -370, -565)]
# 低い草の株だけの砂浜。ここは砂丘の草として低い木にする
BEACH = (520, -285, 830, -150)


def half(a, f):
    """0.2m 格子を 0.4m 格子へ"""
    import warnings
    out = []
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")  # 点の無い升だけの四角は nan のまま
        for i in range(0, S, 1024):
            b = np.asarray(a[i:i + 1024], "f4")
            out.append(f(b.reshape(b.shape[0] // 2, 2, N, 2), axis=(1, 3)).astype("f4"))
    return np.vstack(out)


def built():
    """建物・温室・太陽光の板・塔の印（0.4m 格子）"""
    doc, m = json.load(open(os.path.join(OUT, "buildings.json"))), np.zeros((N, N), bool)
    gx = (np.arange(N) + 0.5) * STEP - R
    for b in doc["buildings"]:
        c, s = math.cos(b["a"]), math.sin(b["a"])
        for (s0, s1, t0, t1), *_ in b["parts"]:
            r = max(abs(s0), abs(s1), abs(t0), abs(t1)) * 1.5 + 2
            i = slice(*np.clip(np.searchsorted(gx, [b["z"] - r, b["z"] + r]), 0, N))
            j = slice(*np.clip(np.searchsorted(gx, [b["x"] - r, b["x"] + r]), 0, N))
            X, Z = np.meshgrid(gx[j] - b["x"], gx[i] - b["z"])
            u, v, e = X * c + Z * s, Z * c - X * s, 0.9
            m[i, j] |= (u > s0 - e) & (u < s1 + e) & (v > t0 - e) & (v < t1 + e)
        for q in b.get("canopy", []):
            s0, s1, t0, t1 = min(p[0] for p in q) - 1, max(p[0] for p in q) + 1, min(p[1] for p in q) - 1, max(p[1] for p in q) + 1
            X, Z = np.meshgrid(gx - b["x"], gx - b["z"])
            u, v = X * c + Z * s, Z * c - X * s
            m |= (u > s0) & (u < s1) & (v > t0) & (v < t1)
    X, Z = np.meshgrid(gx, gx)
    for x, z, r, *_ in doc["rounds"] + [[doc["tower"]["x"], doc["tower"]["z"], 11]]:
        m |= (X - x) ** 2 + (Z - z) ** 2 < (r + 1) ** 2
    return m


def box(m, x0, z0, x1, z1):
    a, b, c, d = np.clip([(z0 + R) / STEP, (z1 + R) / STEP, (x0 + R) / STEP, (x1 + R) / STEP], 0, N).astype(int)
    return m[a:b, c:d]


def trees():
    top, ground = half(load("top"), np.nanmax), half(load("ground"), np.mean)
    many = nd.uniform_filter(half(load("multi"), np.sum), 5) / np.maximum(nd.uniform_filter(half(load("count"), np.sum), 5), 0.02)
    land, photo = np.asarray(load("land")[::2, ::2]), np.asarray(load("photo"))
    rgb = photo.reshape(N, 2, N, 2, 3).mean((1, 3)).astype("f4")
    c = fill(top - ground, 2.5)
    c = np.where(np.isfinite(c), c, 0)
    # 緑らしさ：赤と青より緑が強い。日陰は暗いだけなので、明るさで割る
    green = nd.uniform_filter((2 * rgb[..., 1] - rgb[..., 0] - rgb[..., 2]) / (rgb.sum(2) + 12), 3)
    rough = np.sqrt(np.maximum(nd.uniform_filter(c * c, 3) - nd.uniform_filter(c, 3) ** 2, 0))
    leafy = (green > 0.012) & ((rough > 0.10) | (many > 0.05))
    ok = (c > 0.8) & land & ~built() & leafy
    for b in NOT:
        box(ok, *b)[:] = False
    ok = nd.binary_opening(ok, iterations=1) | (ok & (c > 2.5))
    ok = nd.binary_closing(ok, iterations=1) & (c > 0.7)
    lab, n = nd.label(ok)
    size, k = np.bincount(lab.ravel()), np.arange(n + 1)
    # 小さなかたまりのうち、2m² に満たない物・細くて高い物（柱）・緑の弱い物（車や資材）は木とみなさない
    tall, tint = nd.maximum(c, lab, k), nd.mean(green, lab, k)
    good = (size >= 12) & ~((size < 90) & ((tint < 0.045) | (tall > 3.5 + size * 0.06)))
    ok &= good[lab]
    # 木のてっぺん。高い木ほど大きくならしてから山を探す
    smooth = [nd.gaussian_filter(c, k) for k in (1.1, 1.6, 2.1)]
    h = nd.maximum_filter(c, 5)
    s = np.where(h < 3, smooth[0], np.where(h < 9, smooth[1], smooth[2])) * ok
    peak = np.zeros((N, N), bool)
    for lo, hi, d in ((0.7, 2, 3), (2, 5, 3), (5, 9, 4), (9, 40, 5)):
        p = peak_local_max(np.where((h >= lo) & (h < hi), s, 0), min_distance=d, threshold_abs=0.6, exclude_border=False)
        peak[p[:, 0], p[:, 1]] = True
    mark = nd.label(peak, np.ones((3, 3)))[0]
    crown = watershed(-s, mark, mask=ok)
    k = np.arange(1, crown.max() + 1)
    area = nd.sum(ok, crown, k) * STEP * STEP
    height = nd.maximum(c, crown, k)
    zc, xc = np.array(nd.center_of_mass(ok, crown, k)).T
    # 色は、樹冠の明るい側の半分から取る（影の側は、描くときに日差しで作り直す）
    lum = rgb.mean(2)
    mid = nd.median(lum, crown, k)
    bright = ok & (crown > 0) & (lum >= np.concatenate([[0], mid])[crown])
    col = np.stack([nd.mean(rgb[..., i], np.where(bright, crown, 0), k) for i in range(3)], 1)
    x, z = (xc + 0.5) * STEP - R, (zc + 0.5) * STEP - R
    y = ground[np.clip(zc.astype(int), 0, N - 1), np.clip(xc.astype(int), 0, N - 1)]
    r = np.sqrt(area / math.pi)
    keep = (area > 1.0) & (r > 0.55) & (height > 0.9) & (r > height * 0.09)
    np.savez(MINE + "trees.npz", x=x[keep], z=z[keep], y=y[keep], h=height[keep], r=r[keep], c=col[keep], g=nd.mean(green, crown, k)[keep], crown=crown.astype("i4"), ok=ok)
    print("木", int(keep.sum()), "高さの分布", np.percentile(height[keep], [5, 25, 50, 75, 95]).round(1), "半径", np.percentile(r[keep], [5, 25, 50, 75, 95]).round(2))
    x, z, y, h, r, col = (v[keep] for v in (x, z, y, height, r, col))
    kind = np.where(h < 2.7, SHRUB, BROAD)
    kind[(h > 7.5) & (x > 215) & (z > -400) & (z < -280)] = PINE  # 海岸の防風林
    kind[(h > 10) & (kind == BROAD)] = PINE
    r = np.minimum(r, np.where(kind == PINE, 5.5, 6))
    # 大きい木から並べる。段の低い端末は、前から決まった本数だけ描く
    o = np.argsort(-(h * r * r), kind="stable")
    x, z, y, h, r, col, kind = (v[o] for v in (x, z, y, h, r, col, kind))
    pack = [np.array([len(x)], "<u4"), *(np.round((v + R) / (2 * R) * 65535).astype("<u2") for v in (x, z)), np.round(y * 100).astype("<i2"),
            np.clip(np.round(h * 10), 0, 255).astype("u1"), np.clip(np.round(r * 20), 0, 255).astype("u1"), kind.astype("u1"), *(np.round(col[:, i]).astype("u1") for i in range(3))]
    write_bin("trees.bin", b"".join(a.tobytes() for a in pack))
    for i, name in ((PINE, "松"), (BROAD, "広葉樹"), (SHRUB, "低木")):
        q = kind == i
        print(name, int(q.sum()), "高さ", np.percentile(h[q], [5, 50, 95]).round(1), "半径", np.percentile(r[q], [5, 50, 95]).round(1), "色", np.median(col[q], 0).round())


if __name__ == "__main__":
    trees()
