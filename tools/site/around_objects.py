"""周り ±4km の街並みと木立（around-objects.bin）。遠目の立体感のための、軽い箱と木のかたまり。

  python3 -I tools/site/around_objects.py
建物の輪郭は Overture Maps（© OpenStreetMap contributors、Microsoft ML Buildings、East Asian Buildings ほか）、
高さは VIRTUAL SHIZUOKA の 2021年の点群。輪郭は向きのついた四角で近似し、点群で高さが確かめられない輪郭は使わない。
木は点群の「いちばん高い点 − 地面」から拾う。around_points.py・around_overture.py building・around_ground.py height のあとに動かす。
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *
from scipy import ndimage as nd
import cv2, shapely
import around_points as points
import around_ground as ground
from around_overture import load

R, SOUTH, CORE = 4096, 1024, 819.2
GABLE, FLAT, GLASS = 0, 1, 2


def split(g, depth=0):
    """輪郭を、向きのついた四角の並びにする。L字など、四角で埋まらない形は、長い方の真ん中で切って繰り返す"""
    box = shapely.minimum_rotated_rectangle(g)
    if box.geom_type != "Polygon" or g.area < 6:
        return []
    c = np.asarray(box.exterior.coords)[:4]
    u, v = c[1] - c[0], c[3] - c[0]
    if g.area / max(box.area, 1e-6) > 0.8 or g.area < 90 or depth == 3:
        return [(c, g.area / box.area)]
    if np.hypot(*u) < np.hypot(*v):
        c, u, v = np.roll(c, -1, 0), v, -u
        c = np.asarray(box.exterior.coords)[[1, 2, 3, 0]]
        u, v = c[1] - c[0], c[3] - c[0]
    out = []
    for a, b in ((0, 0.5), (0.5, 1)):
        part = g.intersection(shapely.Polygon([c[0] + u * a, c[0] + u * b, c[0] + u * b + v, c[0] + u * a + v]))
        for p in getattr(part, "geoms", [part]):
            if p.geom_type == "Polygon":
                out += split(p, depth + 1)
    return out


def buildings(tall, base):
    rows, seen, low = [], 0, 0
    for kind, _, g in load("building"):
        for p in getattr(g, "geoms", [g]):
            q = p.centroid
            if not (-R + 12 < q.x < R - 12 and -R + 12 < q.y < SOUTH) or max(abs(q.x), abs(q.y)) < CORE + 4 or p.area < 18:
                continue
            seen += 1
            for c, share in split(p.simplify(0.4)):
                u, v = c[1] - c[0], c[3] - c[0]
                if np.hypot(*u) < np.hypot(*v):
                    u, v = v, -u
                w, d, (x, z) = np.hypot(*u), np.hypot(*v), c.mean(0)
                if d < 2.2:
                    continue
                n = np.stack(np.meshgrid((np.arange(max(3, int(w))) + 0.5) / max(3, int(w)) - 0.5, (np.arange(max(3, int(d))) + 0.5) / max(3, int(d)) - 0.5), -1).reshape(-1, 2) * 0.84
                at = np.array([x, z]) + n[:, :1] * u + n[:, 1:] * v
                i, j = np.floor(at[:, 1] + R).astype(int), np.floor(at[:, 0] + R).astype(int)
                ok = (i >= 0) & (j >= 0) & (i < tall.shape[0]) & (j < tall.shape[1])
                t = tall[i[ok], j[ok]]
                t = t[np.isfinite(t)]
                if len(t) < 4 or np.mean(t > 1.8) < 0.45:
                    low += 1
                    continue
                h = float(np.percentile(t[t > 1.2], 80))
                green = kind == "greenhouse"
                shape = GLASS if green else FLAT if w * d > 420 or h > 9.5 else GABLE
                rows.append((x, z, w * np.sqrt(share), d * np.sqrt(share), np.arctan2(u[1], u[0]) % np.pi, min(h, 45), shape))
    print("建物", seen, "棟 → 四角", len(rows), "・点群で確かめられず除いた", low)
    return rows


def trees(tall, built):
    """高さの山を、間隔をあけて拾う。建物の上と電線（まわりより飛び出した細い線）は除く"""
    t = np.where(np.isfinite(tall), tall, 0)
    t = nd.grey_opening(t, size=(3, 3))
    t[nd.binary_dilation(built, iterations=2)] = 0
    s = nd.gaussian_filter(t, 1.2)
    rows = []
    # 林は 8m、まばらな木は 5m おき
    for step, least in ((7, 3.2),):
        peak = (s == nd.maximum_filter(s, size=step)) & (s > least)
        i, j = np.nonzero(peak)
        wide = nd.uniform_filter((t > 2.2).astype("f4"), 9)[i, j]
        keep = wide > 0.3
        for a, b, k in zip(i[keep], j[keep], wide[keep]):
            x, z = b + 0.5 - R, a + 0.5 - R
            if max(abs(x), abs(z)) < CORE + 3 or z > SOUTH - 4:
                continue
            rows.append((x, z, float(min(t[a, b], 30)), 2.4 + 2.6 * float(k)))
    print("木", len(rows))
    return rows


if __name__ == "__main__":
    t0 = time.time()
    top, low = points.raster(-R, -R, R, SOUTH)
    q = np.load(ground.WORK + "ground.npz")
    bare = cv2.resize(q["bare"], (2 * R, R + SOUTH), interpolation=cv2.INTER_LINEAR)
    tall = np.where(top == points.NONE, np.nan, top / 100 - bare)
    tall[(tall > 60) | (tall < -3)] = np.nan
    land = cv2.resize(q["d"], (2 * R, R + SOUTH), interpolation=cv2.INTER_LINEAR) > 4
    tall[~land] = np.nan
    print("高さ", f"{time.time() - t0:.0f} 秒", flush=True)
    b = buildings(tall, bare)
    mask = ground.paint([g for _, _, g in load("building")], 1)
    t = trees(tall, mask)
    # 近い順に並べる。弱い端末では、前から必要な数だけ使う
    b.sort(key=lambda r: max(abs(r[0]), abs(r[1])))
    t.sort(key=lambda r: max(abs(r[0]), abs(r[1])))
    b, t = np.array(b, "f8"), np.array(t, "f8")
    foot = lambda a: ground.at(q["y"], a[:, 0], a[:, 1])
    ints = lambda *c: np.stack([np.round(v) for v in c]).astype("<i2").tobytes()
    data = ints(b[:, 0] * 4, b[:, 1] * 4, foot(b) * 100, b[:, 2] * 10, b[:, 3] * 10, b[:, 4] * 1000, b[:, 5] * 10, b[:, 6]) + ints(t[:, 0] * 4, t[:, 1] * 4, foot(t) * 100, t[:, 2] * 10, t[:, 3] * 10)
    write_bin("around-objects.bin", data)
    ground.note(objects=dict(file="around-objects.bin", buildings=len(b), trees=len(t)))
    print("高さの分布", np.percentile(b[:, 5], [5, 50, 95, 99.9]).round(1), "形", np.bincount(b[:, 6].astype(int)), f"{time.time() - t0:.0f} 秒")
