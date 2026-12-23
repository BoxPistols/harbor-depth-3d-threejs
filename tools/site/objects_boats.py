"""係留中の船と、停めてある車（boats.json）。2021年の点群と空中写真に写っていたもの。

  python3 -I tools/site/objects.py boats
水面や舗装から出ている小さなかたまりに、向きのついた四角を当てはめる。船名や車種は読み取らない（形と色だけ）。
"""
import cv2
from objects_grid import *


# 船だまりの範囲（m）。岸壁に並ぶ所だけを見る。うしろの組は岸壁のある向き（どの船も船首を岸壁へ向けて泊まっている）
BERTHS = [((-450, -600, -398, -205), (1, 0)), ((-318, -606, -70, -545), (0, 1))]


def pieces(mask, least, most):
    lab, m = nd.label(mask)
    for k, s in enumerate(nd.find_objects(lab), 1):
        n = int((lab[s] == k).sum())
        if least <= n * RES * RES <= most:
            i, j = np.nonzero(lab[s] == k)
            yield i + s[0].start, j + s[1].start, n * RES * RES


def fit(i, j):
    (cx, cy), (w, h), a = cv2.minAreaRect(np.stack([j, i], 1).astype("f4"))
    if w < h:
        w, h, a = h, w, a + 90
    return (cx + 0.5) * RES - R, (cy + 0.5) * RES - R, (w + 1) * RES, (h + 1) * RES, math.radians(a)


def boats():
    top, ground, photo = load("top", False), load("ground"), np.asarray(load("photo"))
    top = fill(top, 3)
    land = np.asarray(load("land"))
    d = np.where(np.isfinite(top), top - np.where(land, ground, 0), 0)
    lum = photo.astype("f4").mean(-1)
    wet = nd.binary_erosion(~land, iterations=2)
    green = photo[..., 1].astype("f4") - photo[..., 0]
    out = []
    # 船は、点群を測った日と写真の日で居場所が違う。形のはっきり写っている写真から、暗い緑の水面より明るい所として拾う
    for (x0, z0, x1, z1), quay in BERTHS:
        w = window(x0, z0, x1, z1)
        bright = wet[w] & (lum[w] > np.median(lum[w][wet[w]]) + 34)
        bright = nd.binary_opening(nd.binary_fill_holes(nd.binary_closing(bright, iterations=2)), np.ones((5, 5)))
        single, crowd = [], []
        for i, j, area in pieces(bright, 12, 400):
            i, j = i + w[0].start, j + w[1].start
            x, z, l, h, a = fit(i, j)
            if 6 < l < 27 and 1.6 < h < 5.4 and 2.7 < l / h < 8 and area / (l * h) > 0.55:
                single.append((i, j, x, z, l, h, a))
            elif l > 6 and h > 3:
                crowd.append((i, j))
        # 横に並んで1つに見えるものは、1隻だけの船と同じ向きに切り分ける
        way = np.angle(np.exp(2j * np.array([q[6] for q in single])).mean()) / 2
        for i, j in crowd:
            px, pz = (j + .5) * RES - R, (i + .5) * RES - R
            t = -px * math.sin(way) + pz * math.cos(way)
            n = max(1, round((t.max() - t.min()) / 3.7))
            for k in range(n):
                q = (t >= t.min() + (t.max() - t.min()) * k / n) & (t < t.min() + (t.max() - t.min()) * (k + 1) / n)
                if q.sum() * RES * RES < 14:
                    continue
                s = px[q] * math.cos(way) + pz[q] * math.sin(way)
                lo, hi = np.percentile(s, [2, 98])
                mid, off = (lo + hi) / 2, t.min() + (t.max() - t.min()) * (k + 0.5) / n
                if hi - lo > 6:
                    single.append((i[q], j[q], mid * math.cos(way) - off * math.sin(way), mid * math.sin(way) + off * math.cos(way), min(hi - lo, 20), min((t.max() - t.min()) / n - 0.3, 4), way))
        for i, j, x, z, l, h, a in single:
            if math.cos(a) * quay[0] + math.sin(a) * quay[1] < 0:
                a += math.pi
            c = photo[i, j].astype("f4")
            tone = c[:, 1] - c[:, 0]
            deck = c[tone >= np.percentile(tone, 70)].mean(0)
            out.append(dict(at=[round(float(x), 1), round(float(z), 1)], size=[round(float(l), 1), round(float(h), 1)], turn=round((a + math.pi) % (2 * math.pi) - math.pi, 2), deck=[int(v) for v in deck]))
    cars = []
    flat = land & (d > 0.55) & (d < 2.6)
    flat &= nd.uniform_filter((green > 14).astype("f4"), 5) < 0.4
    flat = nd.binary_opening(nd.binary_closing(flat), np.ones((4, 4)))
    many = nd.uniform_filter(load("multi").astype("f4"), 5) / np.maximum(nd.uniform_filter(load("count").astype("f4"), 5), 1e-3)
    for i, j, area in pieces(flat, 3.6, 14):
        x, z, w, h, a = fit(i, j)
        if not (3.1 < w < 5.4 and 1.35 < h < 2.3 and area / (w * h) > 0.74 and many[i, j].mean() < 0.3 and green[i, j].mean() < 10 and z < 0):
            continue
        if np.ptp(np.asarray(ground)[i, j]) > 0.5:
            continue
        c = np.median(photo[i, j], 0)
        cars.append([round(x, 1), round(z, 1), round(float(np.asarray(ground)[i, j].mean()), 2), round(w, 1), round(h, 1), round(a % math.pi, 2), round(float(np.percentile(d[i, j], 90)), 1), *(int(v) for v in c)])
    with open(os.path.join(OUT, "boats.json"), "w") as f:
        json.dump(dict(boats=out, cars=cars), f, ensure_ascii=False, separators=(",", ":"))
        f.write("\n")
    print("船", len(out), "車", len(cars), round(os.path.getsize(os.path.join(OUT, "boats.json")) / 1e3), "KB")
    look = photo[::2, ::2].copy()
    for x, z, w, h, a, col in [(*b["at"], *b["size"], b["turn"], (255, 0, 0)) for b in out] + [(c[0], c[1], c[3], c[4], c[5], (0, 160, 255)) for c in cars]:
        q = cv2.boxPoints((((x + R) / .4, (z + R) / .4), (w / .4, h / .4), math.degrees(a)))
        cv2.polylines(look, [q.astype(int)], True, col, 1)
        if col[0] == 255:
            cv2.circle(look, (int((x + math.cos(a) * w / 2 + R) / .4), int((z + math.sin(a) * w / 2 + R) / .4)), 3, (255, 255, 0), -1)
    Image.fromarray(look).save(MINE + "look_boats.png")
