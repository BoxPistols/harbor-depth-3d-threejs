"""建物（buildings.json）：点群の平らな屋根の面を拾い、向きのそろった四角と、屋根の断面（折れ線）に当てはめる。

  python3 -I tools/site/objects.py buildings
屋根の高さはすべて 2021年の点群の値。Overture Maps の形は、抜けと温室の確かめにだけ使った（点群の方が輪郭も高さも細かい）。
部品（四角）の屋根の高さは A(s) + B(t)。s と t は建物の向きに沿った座標で、A と B は折れ線。平ら・片流れ・切妻・連棟・反った長い屋根を同じ形で表せる。
壁の色と窓は、上からの写真にはほとんど写らない。写真に少し写り込んだ壁と、屋根の種類から決めた（推定）。
"""
import os, sys, warnings
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from objects_grid import *
from scipy.ndimage import map_coordinates

warnings.simplefilter("ignore")


# ---- 面の下ごしらえ ----
def surface():
    """いちばん高い面から、点の抜けた穴と、電線・ポールを除く。あわせて面の粗さ（1.4m 四方の平面からのずれ）"""
    g = load("ground")
    f = fill(load("top", False), 4)
    f = np.where(np.isfinite(f), f, g).astype("f4")
    f = nd.grey_opening(nd.grey_closing(f, size=(5, 5)), size=(4, 4))
    d = (f - g).astype("f4")
    k = np.arange(7) - 3
    one, slope = np.ones(7) / 7, k / (k ** 2).sum()
    sep = lambda a, u, v: nd.correlate1d(nd.correlate1d(a, u, axis=0, mode="nearest"), v, axis=1, mode="nearest")
    m = sep(d, one, one)
    v = sep(d * d, one, one) - m * m - (sep(d, one, slope) ** 2 + sep(d, slope, one) ** 2) * (k ** 2).mean()
    many = nd.uniform_filter(load("multi").astype("f4"), 9) / np.maximum(nd.uniform_filter(load("count").astype("f4"), 9), 1e-3)
    for name, a in (("smooth", f), ("rough", np.sqrt(np.maximum(v, 0)).astype("f4")), ("many", many.astype("f4"))):
        np.save(MINE + name + ".npy", a)


# ---- 形の当てはめ ----
def direction(mask):
    """輪郭の向き（ラジアン、-45〜45度）。勾配の向きを4倍角で平均し、その近くで、輪郭の点がいちばん線にそろう角度を探す"""
    m = nd.gaussian_filter(np.pad(mask, 6).astype("f4"), 1.5)
    gz, gx = np.gradient(m)
    a0 = np.angle(((gx * gx + gz * gz) * np.exp(4j * np.arctan2(gz, gx))).sum()) / 4
    z, x = np.nonzero(mask & ~nd.binary_erosion(mask))
    best = (-1, a0)
    for a in a0 + np.radians(np.arange(-6, 6.01, 0.25)):
        s, t = x * np.cos(a) + z * np.sin(a), -x * np.sin(a) + z * np.cos(a)
        q = sum((np.histogram(v, np.arange(v.min() - 1, v.max() + 2, 1.0))[0].astype(float) ** 2).sum() for v in (s, t))
        if q > best[0]:
            best = (q, a)
    return best[1]


def lines(c, need, gap=5):
    """境目の升の数の列から、間を gap 升あけて、多い順に線を選ぶ"""
    v = np.convolve(c, [0.4, 0.8, 1, 0.8, 0.4], "same")
    out = []
    while v.max() >= need:
        i = int(v.argmax())
        a = max(0, i - 2)
        w = c[a:i + 3]
        out.append(float((w * np.arange(a, a + len(w))).sum() / max(w.sum(), 1e-6)))
        v[max(0, i - gap):i + gap + 1] = 0
    return sorted(out)


def rects(mask, least=3.0, side=1.0):
    """印を、軸にそろった四角の集まりにする。[(s0, s1, t0, t1)]（升）"""
    m = nd.binary_opening(nd.binary_closing(np.pad(mask, 4), iterations=2), iterations=2)[4:-4, 4:-4]
    if m.sum() < 40:
        return []
    p = np.pad(m, 1).astype(int)
    cx, cz = np.abs(np.diff(p, axis=1)).sum(0).astype(float), np.abs(np.diff(p, axis=0)).sum(1).astype(float)
    X, Z = lines(cx, max(6, 0.1 * cx.max())), lines(cz, max(6, 0.1 * cz.max()))
    if len(X) < 2 or len(Z) < 2:
        return []
    I, J = [max(0, round(v)) for v in X], [max(0, round(v)) for v in Z]
    g = np.array([[m[J[j]:J[j + 1], I[i]:I[i + 1]].mean() > 0.5 for i in range(len(I) - 1)] for j in range(len(J) - 1)])
    out = []
    while g.any():
        best = None
        for j0, i0 in zip(*np.nonzero(g)):
            end = g.shape[1]
            for j1 in range(j0, g.shape[0]):
                if not g[j1, i0]:
                    break
                i1 = i0
                while i1 < end and g[j1, i1]:
                    i1 += 1
                end = i1
                a = (X[i1] - X[i0]) * (Z[j1 + 1] - Z[j0])
                if best is None or a > best[0]:
                    best = (a, i0, i1, j0, j1 + 1)
        a, i0, i1, j0, j1 = best
        g[j0:j1, i0:i1] = False
        if a * RES * RES > least and min(X[i1] - X[i0], Z[j1] - Z[j0]) * RES > side:
            out.append((X[i0], X[i1], Z[j0], Z[j1]))
    return out


def simplify(x, y, tol, gap):
    """折れ線の点を、ずれ tol まで間引く。gap より近い点どうしは1つにまとめる"""
    keep, todo = {0, len(x) - 1}, [(0, len(x) - 1)]
    while todo:
        a, b = todo.pop()
        if b - a < 2:
            continue
        e = np.abs(y[a:b + 1] - np.interp(x[a:b + 1], [x[a], x[b]], [y[a], y[b]]))
        k = int(e.argmax())
        if e[k] > tol:
            keep.add(a + k)
            todo += [(a, a + k), (a + k, b)]
    k = sorted(keep)
    out = [k[0]]
    for i in k[1:-1]:
        if x[i] - x[out[-1]] < gap:
            if out[-1] != k[0]:
                out[-1] = (out[-1] + i) // 2
            continue
        if x[k[-1]] - x[i] >= gap:
            out.append(i)
    n = out + [k[-1]]
    # 選んだ点の高さは、全体のずれがいちばん小さくなるように決め直す
    X = np.array([x[i] for i in n], float)
    W = np.zeros((len(x), len(n)))
    j = np.clip(np.searchsorted(X, x, side="right") - 1, 0, len(n) - 2)
    u = (x - X[j]) / (X[j + 1] - X[j])
    W[np.arange(len(x)), j], W[np.arange(len(x)), j + 1] = 1 - u, u
    h, *_ = np.linalg.lstsq(W, y, rcond=None)
    return X, h


def glass(h):
    """温室の四角 → A(s)、B(t)。膜を抜けた点を拾わないよう、上の包絡で見る。棟が何本も並ぶときは、三角の波を当てはめて棟の数を決める"""
    p = [np.nanpercentile(h, 88, axis=ax) for ax in (0, 1)]
    k = 0 if np.nanstd(p[0]) > np.nanstd(p[1]) else 1  # 高さが動く向き（棟と直角）
    i = np.nonzero(np.isfinite(p[k]))[0]
    x, y = i.astype(float), p[k][i]
    u, size = (x - x[0]) / (x[-1] - x[0]), (x[-1] - x[0]) * RES
    best = None
    for n in range(max(1, int(np.ceil(size / 12.5))), max(1, int(size / 4.4)) + 1):
        tri = 1 - np.abs(2 * ((u * n) % 1) - 1)
        (e, d), *_ = np.linalg.lstsq(np.c_[np.ones(len(u)), tri], y, rcond=None)
        r = float(np.abs(y - e - d * tri).mean()) * (1 + 0.02 * n)
        if d > 0.25 and (best is None or r < best[0]):
            best = (r, n, e, d)
    if best and best[1] > 1:
        r, n, e, d = best
        a = (x[0] + (x[-1] - x[0]) * np.arange(2 * n + 1) / (2 * n), e + d * (np.arange(2 * n + 1) % 2))
    else:  # 1棟なら左右をそろえて、丸い屋根も三角の屋根もそのまま折れ線にする
        a = simplify(x, nd.gaussian_filter1d((y + y[::-1]) / 2, 2), 0.12, 5)
        a = (a[0], (a[1] + a[1][::-1]) / 2) if np.allclose(a[0] + a[0][::-1], a[0][0] + a[0][-1], atol=2) else a
    j = np.nonzero(np.isfinite(p[1 - k]))[0]
    flat = (np.array([j[0], j[-1]], float), np.zeros(2))
    a, b = (a, flat) if k == 0 else (flat, a)
    fit = np.interp(np.arange(h.shape[1]), *a)[None] + np.interp(np.arange(h.shape[0]), *b)[:, None]
    return a, b, float(np.nanmedian(np.abs(h - fit)))


def roof(h, tol):
    """四角の中の高さ h[t, s]（升 0.2m、抜けは nan）→ A(s)、B(t) の折れ線と、ずれの中央値"""
    mid = lambda a, ax: np.nanmedian(a, axis=ax)
    A = mid(h, 0)
    for _ in range(4):
        B = mid(h - A[None], 1)
        A = mid(h - np.nan_to_num(B)[:, None], 0)
    ia, ib = np.nonzero(np.isfinite(A))[0], np.nonzero(np.isfinite(B))[0]
    if len(ia) < 3 or len(ib) < 3:
        return None
    even = lambda v: nd.median_filter(v, 5, mode="nearest") if len(v) > 12 else v
    a, b = simplify(ia, even(A[ia]), tol, 6), simplify(ib, even(B[ib]), tol, 6)
    fit = np.interp(np.arange(h.shape[1]), *a)[None] + np.interp(np.arange(h.shape[0]), *b)[:, None]
    return a, b, float(np.nanmedian(np.abs(h - fit)))


def cluster(seed, ids, s, high=False, turn=None):
    """窓 s の中の種（平らな面）ids を、1つの建物の部品の集まりにする"""
    F, T = np.array(load("smooth")[s]), np.array(load("top")[s])
    M = np.isin(seed, ids)
    a = direction(nd.binary_closing(M, iterations=5)) if turn is None else turn
    zz, xx = np.nonzero(M)
    cx, cz, ca, sa = xx.mean(), zz.mean(), np.cos(a), np.sin(a)
    Z, X = np.mgrid[0:M.shape[0], 0:M.shape[1]]
    s_, t_ = (X - cx) * ca + (Z - cz) * sa, -(X - cx) * sa + (Z - cz) * ca
    # 種は縁が削れているので、面の続きの高さにある近くの升を足し戻す
    cost = []
    for i in ids:
        q = seed == i
        if high:
            cost.append(np.where(q, 0, 1e9))
            continue
        far, ix = nd.distance_transform_edt(~q, return_indices=True)
        co, *_ = np.linalg.lstsq(np.c_[s_[q], t_[q], np.ones(q.sum())], F[q], rcond=None)
        ix = tuple(ix)
        ext = F[ix] + (s_ - s_[ix]) * co[0] + (t_ - t_[ix]) * co[1]
        e = np.minimum(np.abs(F - ext), np.abs(np.where(np.isfinite(T), T, 99) - ext))
        cost.append(np.where((far < 7) & (e < 0.22), far + e * 10, 1e9))
    cost = np.array(cost)
    own = np.where(cost.min(0) < 1e8, cost.argmin(0), -1)
    parts = []
    for k, i in enumerate(ids):
        q = own == k
        zs, xs = np.nonzero(q)
        s0, t0 = int(np.floor(s_[zs, xs].min())) - 2, int(np.floor(t_[zs, xs].min())) - 2
        n, m = int(np.ceil(s_[zs, xs].max())) - s0 + 3, int(np.ceil(t_[zs, xs].max())) - t0 + 3
        tt, ss = np.mgrid[0:m, 0:n]
        at = [cz + (ss + s0) * sa + (tt + t0) * ca, cx + (ss + s0) * ca - (tt + t0) * sa]
        rm = map_coordinates(q.astype("f4"), at, order=1) > 0.5
        rh = map_coordinates(F, at, order=1, mode="nearest")
        for r in rects(rm):
            a0, a1, b0, b1 = (int(round(v)) for v in r)
            inner = np.where(rm, rh, np.nan)[b0:b1, a0:a1].copy()
            e = 2 if min(inner.shape) > 12 else 1 if min(inner.shape) > 6 else 0  # 縁の升は、隣の段と混ざるので使わない
            if e:
                inner[:e], inner[-e:], inner[:, :e], inner[:, -e:] = np.nan, np.nan, np.nan, np.nan
            fit = glass(inner) if high else roof(inner, 0.12)
            if fit is None:
                continue
            (xa, ya), (xb, yb), res = fit
            m_ = lambda v, o: (np.asarray(v, float) + o) * RES
            box = [m_(r[0] - 0.5, s0), m_(r[1] - 0.5, s0), m_(r[2] - 0.5, t0), m_(r[3] - 0.5, t0)]
            # 折れ線の端は四角の端まで、傾きのまま延ばす
            parts.append(dict(box=[float(v) for v in box], A=stretch(m_(xa + a0, s0), ya, *box[:2]), B=stretch(m_(xb + b0, t0), yb, *box[2:]), res=res, seed=int(i)))
    ox, oz = (s[1].start + cx + 0.5) * RES - R, (s[0].start + cz + 0.5) * RES - R
    return dict(a=float(a), x=float(ox), z=float(oz), parts=parts)


def stretch(x, y, lo, hi):
    x, y = np.asarray(x, float).copy(), np.asarray(y, float).copy()
    k0, k1 = (y[1] - y[0]) / (x[1] - x[0]), (y[-1] - y[-2]) / (x[-1] - x[-2])
    y[0] += (lo - x[0]) * k0
    y[-1] += (hi - x[-1]) * k1
    x[0], x[-1] = lo, hi
    return [[float(u), float(v)] for u, v in zip(x, y)]


# ---- 拾い出しの直し（写真と点群を並べて見て決めた。場面の座標 x, z） ----
# 建物でないもの：車・茂み・沖の船と、別に作る桟橋（structures.ts）・橋・下水の施設・塔・荷さばき所
NOT = [(-455, -744), (495, -678), (22, -646), (-377, -596), (-426, -557), (0, -548), (-423, -536), (-155, -465), (367, -459), (330, -454), (485, -409), (-305, -371),
       (-109, -370), (-95, -358), (-108, -357), (-245, -160), (513, -257), (186, -190), (391, 573), (-184, 254), (-189, 275), (-219, 331), (-199, 203), (-205, 210), (462, -235), (28, -161), (-356, -555), (699, -409)]
# 縁が細い・屋根が荒れているなどで基準から外れた建物：基準をゆるめて、この近く（±w）だけ拾う
MORE = [(-190, -363, 6), (-190, -357, 5), (-137, -700, 9), (81, -725, 8), (0, -704, 6), (-474, -698, 8), (-450, -721, 7), (-448, -701, 7), (-450, -765, 6), (-364, -807, 6), (-353, -809, 5), (-233, -750, 8)]
# 温室と、膜や波板で反射がばらつく屋根。点は屋根の上の1点
GLASS = [(70, -808), (69, -796), (72, -782), (73, -770), (72, -756), (73, -745), (100, -814), (185, -814), (187, -798), (187, -790), (108, -763), (-132, -713), (337, -669), (344, -670), (329, -668), (322, -668),
         (314, -668), (224, -659), (196, -656), (-230, -470), (-59, -443), (-38, -445), (-74, -441), (-108, -437), (-143, -433), (-168, -429), (-199, -426), (-220, -423), (318, -720)]

# 壁の色（反射率、リニア）と、窓・継ぎ目の柄の種類（buildings.ts の STYLES）
WHITE, PALE, CREAM, BEIGE, GREY, STEEL, BROWN, CONCRETE = (.6, .6, .58), (.47, .49, .49), (.56, .51, .41), (.45, .39, .3), (.34, .35, .35), (.38, .41, .42), (.2, .15, .11), (.3, .29, .265)
STYLES = ["metal", "office", "house", "glass", "plain", "open", "solar"]
# 大きい建物は1つずつ決める。写真に写り込んだ壁（白い庁舎・船員の施設・白い倉庫など）はその色、ほかは屋根からの推定
LOOK = {(-316, -268): ("office", WHITE), (-252, -185): ("metal", WHITE), (396, -223): ("office", CREAM),
        (-260, -539): ("open", CONCRETE), (-100, -525): ("metal", STEEL), (21, -576): ("metal", BEIGE), (80, -568): ("metal", PALE), (56, -567): ("metal", STEEL), (1, -535): ("metal", PALE), (70, -613): ("plain", CONCRETE),
        (729, -458): ("metal", PALE), (752, -428): ("metal", PALE), (-243, -739): ("metal", PALE), (-329, -762): ("metal", WHITE), (62, -726): ("metal", PALE), (-564, -793): ("metal", PALE), (-151, -481): ("metal", WHITE),
        (-136, -701): ("house", BROWN), (-36, -62): ("office", CONCRETE), (249, -155): ("open", BROWN), (4, -190): ("plain", WHITE), (-350, -506): ("metal", BEIGE), (-196, -392): ("house", BEIGE), (-299, -273): ("plain", GREY)}


def height():
    return (np.asarray(load("smooth")) - np.asarray(load("ground"))).astype("f4")


def group(good, seed, box, size):
    """近くの種どうしをまとめて、1つの建物にする"""
    near, k = nd.label(nd.binary_dilation(good[seed], iterations=5))
    of = {}
    for i in np.nonzero(good)[0]:
        q = np.argwhere(seed[box[i - 1]] == i)[0]
        of.setdefault(int(near[box[i - 1]][tuple(q)]), []).append(int(i))
    around, out = nd.find_objects(near), []
    for j, ids in of.items():
        if sum(size[i] for i in ids) < 6:
            continue
        s = tuple(slice(max(0, b.start - 12), min(S, b.stop + 12)) for b in around[j - 1])
        out.append(cluster(np.where(good[seed[s]], seed[s], 0), ids, s))
    return out


def near(c, points, d):
    return any((c["x"] - p[0]) ** 2 + (c["z"] - p[1]) ** 2 < d * d for p in points)


def solid(C, skip):
    """しっかりした屋根：平らで、反射が1回で返る面"""
    rough, many = load("rough"), load("many")
    seed, n = nd.label(nd.binary_opening((C > 1.5) & (rough < 0.06) & (many < 0.45) & ~skip, iterations=2))
    size, box = nd.sum_labels(seed > 0, seed, np.arange(n + 1)) * RES * RES, nd.find_objects(seed)
    good = np.zeros(n + 1, bool)
    for i in np.nonzero(size >= 4)[0]:
        q = seed[box[i - 1]] == i
        good[i] = np.median(rough[box[i - 1]][q]) < 0.03 and many[box[i - 1]][q].mean() < 0.22
    out = [c for c in group(good, seed, box, size) if not near(c, NOT, 5)]
    for x, z, w in MORE:
        s = window(x - w - 6, z - w - 6, x + w + 6, z + w + 6)
        lab, n = nd.label(nd.binary_opening((C[s] > 1.4) & (rough[s] < 0.09) & (many[s] < 0.5) & ~skip[s], iterations=2))
        Z, X = np.mgrid[s[0], s[1]]
        inside = (np.abs((X + 0.5) * RES - R - x) < w) & (np.abs((Z + 0.5) * RES - R - z) < w)
        ids = [i for i in range(1, n + 1) if (lab == i).sum() * RES * RES > 3 and (inside & (lab == i)).sum() > 0.5 * (lab == i).sum()]
        if ids and not near(cluster(lab, ids, s), [(c["x"], c["z"]) for c in out], 3):
            out.append(cluster(lab, ids, s))
    return out


def houses_of_glass(C, green):
    lab, n = nd.label(nd.binary_opening((C > 1.1) & ~green, iterations=3))
    box, out, seen = nd.find_objects(lab), [], set()
    for x, z in GLASS:
        j, i = cell(z), cell(x)
        w = lab[j - 5:j + 6, i - 5:i + 6]
        a = int(np.bincount(w[w > 0]).argmax()) if (w > 0).any() else 0
        if not a or a in seen:
            continue
        seen.add(a)
        s = tuple(slice(max(0, b.start - 12), min(S, b.stop + 12)) for b in box[a - 1])
        c = cluster(lab[s], [a], s, high=True)
        c["parts"] = [p for p in c["parts"] if (p["box"][1] - p["box"][0]) * (p["box"][3] - p["box"][2]) > 14 and min(p["box"][1] - p["box"][0], p["box"][3] - p["box"][2]) > 2.6]
        c.update(kind="glass", wall=(.5, .52, .5))
        out.append(c)
    return out


def panels(C, photo):
    """太陽光の板：青くて平らで、低い所にある、南へ傾いた細長い面"""
    P = np.asarray(photo).astype("i2")
    blue = nd.uniform_filter(((P[..., 2] - P[..., 0]) > 12).astype("f4"), 7) > 0.45
    q = nd.binary_opening((C > 0.35) & (C < 3.6) & blue & (np.asarray(load("rough")) < 0.12) & (np.asarray(load("many")) < 0.35), iterations=3)
    lab, n = nd.label(q)
    size, box, g = nd.sum_labels(q, lab, np.arange(n + 1)) * RES * RES, nd.find_objects(lab), load("ground")
    out, mask = [], np.zeros((S, S), bool)
    for a in np.nonzero(size > 8)[0]:
        s = tuple(slice(max(0, b.start - 12), min(S, b.stop + 12)) for b in box[a - 1])
        c = cluster(lab[s], [a], s)
        keep = []
        for p in c["parts"]:
            (s0, s1, t0, t1), A, B = p["box"], p["A"], p["B"]
            tilt = (B[0][1] - B[-1][1]) / (t1 - t0)
            x, z = spot(c, (s0 + s1) / 2, t1)
            low = (A[0][1] + A[-1][1]) / 2 + B[-1][1] - g[cell(z), cell(x)]
            if 0.08 < tilt < 0.4 and 0.2 < low < 1.7 and t1 - t0 > 2 and (s1 - s0) * (t1 - t0) > 10:
                p["A"], p["B"] = [A[0], A[-1]], [B[0], B[-1]]
                keep.append(p)
        if keep:
            c.update(parts=keep, kind="solar", wall=(.3, .31, .32))
            out.append(c)
            mask[s] |= nd.binary_dilation(lab[s] == a, iterations=4)
    return out, mask


def spot(c, s, t):
    ca, sa = np.cos(c["a"]), np.sin(c["a"])
    return c["x"] + s * ca - t * sa, c["z"] + s * sa + t * ca


def sample(c, box, name="smooth", inset=0.3):
    """建物の向きの四角の中の高さ h[t, s]（0.2m 間隔）"""
    s = np.arange(box[0] + inset, box[1] - inset + 0.01, RES)
    t = np.arange(box[2] + inset, box[3] - inset + 0.01, RES)
    T, Q = np.meshgrid(t, s, indexing="ij")
    x, z = spot(c, Q, T)
    return map_coordinates(np.asarray(load(name)), [(z + R) / RES - 0.5, (x + R) / RES - 0.5], order=1), s, t


def hand(x, z, deg, boxes, tol=None, under=99, **more):
    """位置を手で決めた建物。高さは、その四角の中の点群から取る。tol を渡すと断面も当てはめる。under より高い所（上に重なる棟）は見ない"""
    c = dict(a=float(np.radians(deg)), x=x, z=z, parts=[], **more)
    for b in boxes:
        h, s, t = sample(c, b)
        h = np.where(h < under, h, np.nan)
        fit = roof(h, tol) if tol else None
        if fit:
            (xa, ya), (xb, yb), res = fit
            A, B = stretch(s[0] + np.asarray(xa) * RES, ya, *b[:2]), stretch(t[0] + np.asarray(xb) * RES, yb, *b[2:])
        else:
            m = float(np.nanpercentile(h, 25))  # 上に載った物に引っぱられないよう、低い方を屋根の面と見る
            A, B, res = [[b[0], m], [b[1], m]], [[b[2], 0.0], [b[3], 0.0]], float(np.nanmedian(np.abs(h - m)))
        c["parts"].append(dict(box=list(map(float, b)), A=A, B=B, res=res))
    return c


def specials():
    """形を手で決めたもの。寸法は点群の断面から読んだ値"""
    # 荷さばき所：長手に波打つ屋根（いちばん高い所 T.P. 7.8m）の両側に、T.P. 5.2m の低いひさしが付く
    hall = hand(27.6, -161.5, -5.0, [(-49.7, 50.2, -4.6, 4.75)], 0.035, kind="open", wall=PALE)
    hall["canopy"] = [[[-41, -4.5, 5.2], [42.5, -4.5, 5.2], [38, -7.1, 5.32], [-36.5, -7.1, 5.32]], [[-41, 4.7, 5.2], [42.5, 4.7, 5.2], [38, 7.25, 5.32], [-36.5, 7.25, 5.32]]]
    plant = hand(-199, 204, -4.0, [(-.9, 11.9, -8.1, 8.3), (-11.9, -.9, 2.3, 8.3), (-12, -.9, -8.2, 2.3)], kind="office", wall=CONCRETE)  # 海砂を送る施設（サンドバイパス）
    # 旅館：低い棟が、4階建ての棟を囲む。瓦の斜面が縁を回る
    inn = hand(-110, -363, -4.5, [(-20, -5.6, -15.3, 11.3), (-5.6, 13.6, -14.9, -.2), (13.6, 19.6, -.9, 12.6)], 0.2, 13, kind="house", wall=BEIGE, lean=(-.15, .03))
    inn["parts"] += hand(-110, -363, -4.5, [(-11.3, -7, -2.4, 10.4), (-7, 13.5, .1, 11.7), (-7, -1.7, -2.4, .1)], 0.25)["parts"]
    white = hand(-243, -160, -3.6, [(-6.6, 2.3, -3.1, 5.9), (2.3, 8.8, -2.6, 5.4), (-6.5, 1.4, -7, -3.1)], kind="office", wall=WHITE)
    cabins = [hand(-400.3, -647.6, 3, [(-2.2, 2.2, -1.3, 1.3)], kind="plain", wall=WHITE), hand(-395.1, -745.9, -5, [(-1.2, 1.2, -2.3, 2.3)], kind="plain", wall=WHITE)]
    # 円いもの：[x, z, 半径, 上の高さ, 丸屋根の高さ]
    rounds = [[-355.7, -554.4, 3.45, 7.75, .7, .62, .63, .63], [682.2, -409.3, 1.75, 0, .5, .62, .62, .6], [706.9, -409.9, 1.1, 0, .4, .5, .46, .4], [710.8, -410, 1.1, 0, .4, .5, .46, .4]]
    f, g = load("smooth"), load("ground")
    for r in rounds:
        s = window(r[0] - 0.8, r[1] - 0.8, r[0] + 0.8, r[1] + 0.8)
        top = float(np.median(f[s]))
        r[3] = top - r[4]
        r.append(float(np.percentile(g[window(r[0] - r[2] - 1, r[1] - r[2] - 1, r[0] + r[2] + 1, r[1] + r[2] + 1)], 10)))
    # 円い塔：4本の柱と中央の筒で、窓の並ぶ輪の部屋（T.P. 17.5〜21.55m）を持ち上げている
    tower = dict(x=462.4, z=-235.67, ground=6.4, floor=17.5, roof=21.55, r=9.15, slot=[19.45, 20.55], pillars=[-142, -48, 40, 131], core=5.4, rail=[7.45, 23.0], pent=[3.35, 24.5], dome=[1.1, 25.5], lean=[.2, -.17])
    return [hall, plant, inn, white, *cabins], rounds, tower


def leans(items):
    """写真の屋根は、カメラから見て外へ倒れて写る。高さ1m あたりのずれを、屋根の面ごとの色がいちばんそろう所から求める
    （屋根の面の中のばらつき ÷ すぐ外側も入れたばらつき。縁の明暗だけで合わせると、影の縁に引っぱられる）。
    1棟ずつでは決めきれないので、近くの建物の結果も足して選ぶ。写真のつなぎ目で値が変わるので、遠くは見ない"""
    ph = np.sqrt(np.asarray(load("photo")).astype("f4") / 255)
    k = np.arange(-15, 16) * 0.03
    LZ, LX = np.meshgrid(k, k, indexing="ij")
    rng, score = np.random.default_rng(1), np.zeros((len(items), len(k), len(k)))
    for n, c in enumerate(items):
        g = float(np.percentile([load("ground")[tuple(np.clip(cell(v)[::-1], 0, S - 1))] for p in c["parts"] for v in [spot(c, u, w) for u in p["box"][:2] for w in p["box"][2:]]], 20))
        inside, ring = [], []
        for p in c["parts"]:
            b, sa, ta = p["box"], [v[0] for v in p["A"]], [v[0] for v in p["B"]]
            at = lambda u, w: np.interp(u, *zip(*p["A"])) + np.interp(w, *zip(*p["B"])) - g
            for i in range(len(sa) - 1):
                for j in range(len(ta) - 1):
                    if min(sa[i + 1] - sa[i], ta[j + 1] - ta[j]) < 1.3:
                        continue
                    m = int(np.clip((sa[i + 1] - sa[i]) * (ta[j + 1] - ta[j]) * 2, 20, 160))
                    u, w = rng.uniform(sa[i] + 0.3, sa[i + 1] - 0.3, m), rng.uniform(ta[j] + 0.3, ta[j + 1] - 0.3, m)
                    inside.append(np.array([*spot(c, u, w), at(u, w)]))
            m = int(np.clip((b[1] - b[0] + b[3] - b[2]) * 3, 24, 200))
            side, e, o = rng.integers(0, 4, m), rng.uniform(0, 1, m), rng.uniform(0.3, 1.3, m)
            u = np.where(side < 2, np.where(side == 0, b[0], b[1]), b[0] + (b[1] - b[0]) * e)
            w = np.where(side < 2, b[2] + (b[3] - b[2]) * e, np.where(side == 2, b[2], b[3]))
            h = at(u, w)
            u, w = u + np.select([side == 0, side == 1], [-o, o], 0), w + np.select([side == 2, side == 3], [-o, o], 0)
            keep = np.ones(m, bool)
            for q in c["parts"]:
                keep &= ~((u > q["box"][0]) & (u < q["box"][1]) & (w > q["box"][2]) & (w < q["box"][3]))
            ring.append(np.array([*spot(c, u[keep], w[keep]), h[keep]]))
        if not inside:
            continue
        c["high"] = float(np.median(np.hstack(inside)[2]))
        within, total, tot2, count = 0, 0, 0, 0
        for i, q in enumerate(inside + ring):
            x, z = cell(q[0][:, None, None] + LX * q[2][:, None, None]), cell(q[1][:, None, None] + LZ * q[2][:, None, None])
            v = ph[np.clip(z, 0, S - 1), np.clip(x, 0, S - 1)]
            if i < len(inside):
                within = within + (v.var(0) * len(v)).sum(-1)
            total, tot2, count = total + v.sum(0), tot2 + (v ** 2).sum(0), count + len(v)
        score[n] = 1 - within / np.maximum((tot2 - total ** 2 / count).sum(-1), 1e-6)
        score[n] = (score[n] - np.median(score[n])) * min(1, c["high"] / 2.5)
    X = np.array([(c["x"], c["z"]) for c in items])
    small = (LX ** 2 + LZ ** 2) * 0.2  # 迷ったら小さいずれを選ぶ
    for n, c in enumerate(items):
        if "lean" in c:
            continue
        w = np.exp(-((X - X[n]) ** 2).sum(1) / (2 * 25 ** 2)) * 0.5
        w[n] = 1
        q = np.tensordot(w, score, 1) / w.sum() - small
        j, i = np.unravel_index(q.argmax(), q.shape)
        c["lean"] = (float(k[i]), float(k[j]))


def tidy(c):
    """となり合う四角の縁をそろえて、すき間を閉じる。足もとの高さ・屋根の縁の立ち上がり・ひさしを出す辺も決める"""
    P = c["parts"]
    for k in (0, 2):
        v = sorted({(p["box"][k + i], n, i) for n, p in enumerate(P) for i in (0, 1)})
        run = [v[0]] if v else []
        for e in v[1:] + [(1e9, 0, 0)]:
            if e[0] - run[-1][0] < 0.45 and e[0] - run[0][0] < 0.8:
                run.append(e)
                continue
            m = float(np.average([q[0] for q in run], weights=[P[q[1]]["box"][3 - k] - P[q[1]]["box"][2 - k] for q in run]))
            for _, n, i in run:
                P[n]["box"][k + i] = m
            run = [e]
    P[:] = [p for p in P if min(p["box"][1] - p["box"][0], p["box"][3] - p["box"][2]) > 0.9]
    at = lambda q, u: float(np.interp(u, [v[0] for v in q], [v[1] for v in q]))
    for p in P:
        b = p["box"]
        for q, lo, hi in ((p["A"], b[0], b[1]), (p["B"], b[2], b[3])):
            q[0][0], q[-1][0] = lo, hi
            q[:] = [v for i, v in enumerate(q) if i in (0, len(q) - 1) or lo + 0.4 < v[0] < hi - 0.4]
        gs = np.array([load("ground")[tuple(np.clip(cell(v)[::-1], 0, S - 1))] for v in
                       [spot(c, u, w) for u in np.linspace(b[0] - 0.4, b[1] + 0.4, 9) for w in (b[2] - 0.4, b[3] + 0.4)] + [spot(c, u, w) for w in np.linspace(b[2] - 0.4, b[3] + 0.4, 9) for u in (b[0] - 0.4, b[1] + 0.4)]])
        p["ground"] = float(np.percentile(gs, 5))
        # ひさしを出す辺（s0, s1, t0, t1 の順のビット）：同じ高さか、より高い部品が付いている辺には出さない
        free = 0
        for i in range(4):
            k = 0 if i < 2 else 2
            lo, hi, e, ys = b[2 - k], b[3 - k], b[i], []
            for q in P:
                o = q["box"]
                if q is p or abs(o[k + 1 - i % 2] - e) > 0.35:
                    continue
                a0, a1 = max(lo, o[2 - k]), min(hi, o[3 - k])
                if a1 - a0 > 0.1:
                    m = (a0 + a1) / 2
                    y0 = at(p["A"], e if k == 0 else m) + at(p["B"], m if k == 0 else e)
                    y1 = at(q["A"], e if k == 0 else m) + at(q["B"], m if k == 0 else e)
                    if y1 > y0 - 0.4:
                        ys.append(a1 - a0)
            if sum(ys) < 0.6 * (hi - lo):
                free |= 1 << i
        p["free"] = free
        # 平らな屋根の縁の立ち上がり：外に面した縁から 0.6m の帯の高い点と、中ほどの高さの差
        p["rim"] = 0.0
        flat = max(v[1] for v in p["A"]) - min(v[1] for v in p["A"]) + max(v[1] for v in p["B"]) - min(v[1] for v in p["B"])
        if c["kind"] in ("office", "plain", "open") and flat < 0.35 and (b[1] - b[0]) * (b[3] - b[2]) > 25:
            Q, T = np.meshgrid(np.arange(b[0], b[1], 0.1), np.arange(b[2], b[3], 0.1))
            x, z = spot(c, Q, T)
            h = np.asarray(load("top"))[np.clip(cell(z), 0, S - 1), np.clip(cell(x), 0, S - 1)]
            d = np.min([np.where(free >> i & 1, e, 99) for i, e in enumerate((Q - b[0], b[1] - Q, T - b[2], b[3] - T))], 0)
            if (d < 0.6).any():
                r = float(np.nanpercentile(h[d < 0.6], 70) - np.nanpercentile(h[d > 1.4], 30))
                p["rim"] = r if 0.18 < r < 1.3 else 0.0


def lumps(c):
    """平らな屋根の上に出ている物（室外機・明かり取り・階段室）を、小さい箱として足す"""
    ca, sa, more = np.cos(c["a"]), np.sin(c["a"]), []
    for p in c["parts"]:
        b = p["box"]
        if (b[1] - b[0]) * (b[3] - b[2]) < 40 or c["kind"] in ("glass", "solar", "house"):
            continue
        h, s, t = sample(c, b, inset=0.7)
        base = np.interp(s, *zip(*p["A"]))[None] + np.interp(t, *zip(*p["B"]))[:, None]
        for q in c["parts"]:  # 同じ所に重なる、より高い棟は除く
            o = q["box"]
            if q is not p:
                h[np.ix_((t > o[2] - 0.6) & (t < o[3] + 0.6), (s > o[0] - 0.6) & (s < o[1] + 0.6))] = np.nan
        lab, n = nd.label(nd.binary_opening(np.nan_to_num(h - base) > 0.35, iterations=2))
        for i in range(1, n + 1):
            v, u = np.nonzero(lab == i)
            area, w, d = len(u) * RES * RES, (np.ptp(u) + 1) * RES, (np.ptp(v) + 1) * RES
            if area < 0.9 or area > 0.25 * h.size * RES * RES or area < 0.5 * w * d:
                continue
            m, floor = float(np.median(h[v, u])), float(np.median(base[v, u]))
            x0, z0 = s[u.min()] - RES / 2, t[v.min()] - RES / 2
            more.append(dict(box=[x0, x0 + w, z0, z0 + d], A=[[x0, m], [x0 + w, m]], B=[[z0, 0.0], [z0 + d, 0.0]], res=0.0, ground=floor - 0.1, free=0, rim=0.0))
    c["parts"] += more
    return len(more)


def looks(c):
    if "kind" in c:
        return
    d, k = min(((c["x"] - x) ** 2 + (c["z"] - z) ** 2, (x, z)) for x, z in LOOK)
    if d < 36:
        c["kind"], c["wall"] = LOOK[k]
        return
    area = sum((p["box"][1] - p["box"][0]) * (p["box"][3] - p["box"][2]) for p in c["parts"])
    n = int(abs(c["x"] * 7 + c["z"] * 13)) % 5
    c["kind"], c["wall"] = ("plain" if area < 26 else "metal"), (WHITE, PALE, STEEL, BEIGE, GREY)[n]


# 橋と、道が下をくぐる所。陸の面には入っていない。[x, 上の高さ, z] の折れ線、幅、桁の厚さ、欄干の高さ、橋脚のある所
DECKS = [dict(line=[[-378.45, 6.55, -625.5], [-378.2, 6.72, -617], [-377.75, 6.93, -599], [-377.45, 6.88, -585], [-377.2, 6.76, -569.5]], width=9.8, thick=1.35, rail=1.08, piers=[[-377.8, -600.3]], lean=[-.06, 0])]


def buildings():
    if not os.path.exists(MINE + "smooth.npy"):
        surface()
    C, photo = height(), load("photo")
    P = np.asarray(photo).astype("i2")
    green = nd.uniform_filter(((P[..., 1] - np.maximum(P[..., 0], P[..., 2])) > 6).astype("f4"), 9) > 0.5
    del P
    sun, mask = panels(C, photo)
    vinyl = houses_of_glass(C, green)
    for c in vinyl:  # 温室の屋根を、ふつうの建物として二重に拾わない
        for p in c["parts"]:
            b = p["box"]
            q = np.array([spot(c, u, v) for u in np.arange(b[0], b[1], 0.1) for v in np.arange(b[2], b[3], 0.1)])
            i = np.clip(cell(q), 0, S - 1)
            mask[i[:, 1], i[:, 0]] = True
    made, rounds, tower = specials()
    own = solid(C, mask)
    items = own + vinyl + sun + made
    items = [c for c in items if c["parts"] and max(abs(c["x"]), abs(c["z"])) < 816]
    leans(items)
    for c in items:
        looks(c)
        tidy(c)
    items = [c for c in items if c["parts"]]
    frames = []
    for c in items:  # 渚の交流館の南の日よけは、屋根の無い黄色い枠
        if near(c, [(396, -223)], 5):
            for p in [p for p in c["parts"] if p["box"][2] > 9]:
                c["parts"].remove(p)
                frames.append([c["x"], c["z"], c["a"], *p["box"], p["A"][0][1] + p["B"][0][1], p["ground"]])
    print("屋根の上の物", sum(lumps(c) for c in items))
    items.sort(key=lambda c: (STYLES.index(c["kind"]) == 6, c["z"]))
    r2 = lambda v: round(float(v), 2)
    doc = dict(styles=STYLES, buildings=[dict(x=r2(c["x"]), z=r2(c["z"]), a=round(c["a"], 4), kind=STYLES.index(c["kind"]), wall=[r2(v) for v in c["wall"]], lean=[r2(v) for v in c["lean"]],
        parts=[[[r2(v) for v in p["box"]], [r2(v) for q in p["A"] for v in q], [r2(v) for q in p["B"] for v in q], r2(p["ground"]), p["free"], r2(p["rim"])] for p in c["parts"]],
        **({"canopy": c["canopy"]} if "canopy" in c else {})) for c in items],
        rounds=[[r2(v) for v in r] for r in rounds], frames=[[round(float(v), 3) for v in f] for f in frames], tower=tower, decks=DECKS)
    with open(OUT + "buildings.json", "w") as f:
        json.dump(doc, f, separators=(",", ":"))
    pickle.dump(items, open(MINE + "buildings.pkl", "wb"))
    n = {k: sum(c["kind"] == k for c in items) for k in STYLES}
    print("建物", len(items), n, "部品", sum(len(c["parts"]) for c in items), "屋根の面からのずれの中央値（m）", round(float(np.median([p["res"] for c in own for p in c["parts"]])), 3), os.path.getsize(OUT + "buildings.json"))
