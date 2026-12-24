"""消波ブロック（blocks.bin）：点群のいちばん高い面のでこぼこから、ブロックの頭を1つずつ拾う。港の内側の斜面の小さいブロックは、写真で見える範囲に並べる。

  python3 -I tools/site/objects.py blocks
位置と高さは 2021年の点群。ブロックの形（4本足）と向きは、写真の見た目に合わせた推定。
"""
from PIL import ImageDraw
from objects_grid import *


# 防波堤の上の建物と桟橋の付け根。壁や床の角がブロックに見えるので除く（m）
HOUSES = [(-226, 183, -160, 220), (-198, 256, -184, 278)]
# 大きいブロックが積まれている防波堤（写真で確かめた線。両側 18m を見る）。岸壁の車や荷物を拾わないように、ここだけを見る
STRIPS = [
    [(-535, -88), (-440, -88), (-196, 268), (120, 560), (420, 819)], [(-52, -20), (-48, 88)], [(-48, 72), (84, 92)], [(-190, 212), (22, 206)],
    [(145, 178), (285, 186), (538, 172), (538, -60)], [(284, 186), (175, 405)], [(-440, -212), (-330, -212)],
]
# 港の内側の斜面。1.3m ほどの小さいブロックが、すき間なく置いてある
SLOPE = [(-326, 60), (-301, 100), (-265, 160), (-232, 208), (-220, 203), (-240, 176), (-262, 140), (-281, 112), (-296, 90), (-316, 60)]


def blocks():
    photo = load("photo")
    n = S // 2
    pool = lambda a, how: how(np.asarray(a)[:n * 2, :n * 2].reshape(n, 2, n, 2), axis=(1, 3))  # 0.4m の升
    with np.errstate(all="ignore"):
        import warnings
        warnings.simplefilter("ignore")
        top = pool(load("top"), np.nanmax)
        many = pool(load("multi").astype("f4"), np.sum) / np.maximum(pool(load("count").astype("f4"), np.sum), 1)
    seen = np.isfinite(top)
    top = fill(top, 3)
    top = np.where(np.isfinite(top), top, -1).astype("f4")
    c = pool(photo[..., 0].astype("f4"), np.mean), pool(photo[..., 1].astype("f4"), np.mean), pool(photo[..., 2].astype("f4"), np.mean)
    # でこぼこの大きさ：2.8m 四方をならした斜面からのずれ
    slope = nd.gaussian_filter(top, 3.4)
    bump = np.sqrt(np.maximum(nd.gaussian_filter((top - slope) ** 2, 4), 0))
    grey = (c[1] < c[0] + 6) & (c[1] < 190)                                             # 草や木（緑が強い）と、明るい砂を除く
    grey = nd.uniform_filter(grey.astype("f4"), 9) > 0.55
    leafy = nd.uniform_filter(many, 9) > 0.35
    water = nd.binary_opening(np.asarray(load("land"))[1::2, 1::2] == 0, iterations=6)
    near = nd.distance_transform_edt(~water) * 0.4 < 17
    dry = (slope > -0.2) & (slope < 6.5)
    rough = (bump > 0.13) & grey & near & ~leafy & dry & seen
    area = nd.binary_opening(nd.binary_closing(rough, iterations=3), iterations=4)
    lab, m = nd.label(nd.binary_dilation(area, iterations=2))
    size = nd.sum_labels(area, lab, np.arange(m + 1)) * 0.16
    size[0] = 0
    area &= (size > 160)[lab]
    # 港の岸壁の上（車・小屋・荷物）に当たる所は除く：平らな岸壁が半分を超える塊
    land = np.asarray(load("land"))[1::2, 1::2] > 0
    area &= nd.binary_dilation(land, iterations=2)
    # 通路や岸壁の平らな面の上は除く
    detail = np.sqrt(np.maximum(nd.uniform_filter((top - nd.uniform_filter(top, 5)) ** 2, 5), 0))
    area &= detail > 0.085
    for x0, z0, x1, z1 in HOUSES:
        area[int((z0 + R) / 0.4):int((z1 + R) / 0.4), int((x0 + R) / 0.4):int((x1 + R) / 0.4)] = False
    px = lambda pts: [((x + R) / 0.4, (z + R) / 0.4) for x, z in pts]
    drawn = Image.new("L", (n, n))
    for q in STRIPS:
        ImageDraw.Draw(drawn).line(px(q), fill=1, width=int(36 / 0.4), joint="curve")
    strip = np.array(drawn) > 0
    area &= strip
    for x0, z0, x1, z1 in HOUSES:
        strip[int((z0 + R) / 0.4):int((z1 + R) / 0.4), int((x0 + R) / 0.4):int((x1 + R) / 0.4)] = False
    drawn = Image.new("L", (n, n))
    ImageDraw.Draw(drawn).polygon(px(SLOPE), fill=1)
    slope_area = np.asarray(drawn) > 0
    area &= ~slope_area
    big = nd.uniform_filter((bump > 0.42).astype("f4"), 15) > 0.42
    rows = []
    tone = lambda a, b: sum(float(np.median(q[max(0, a - 2):a + 3, max(0, b - 2):b + 3])) for q in c) / 3
    at = lambda b: b * 0.4 + 0.2 - R
    smooth = nd.gaussian_filter(top, 0.9)
    i, j = np.nonzero((smooth == nd.maximum_filter(smooth, size=5)) & area & big & (smooth > -0.4))
    o = np.argsort(-smooth[i, j])
    taken = {}
    for a, b in zip(i[o], j[o]):  # 高い順に、間隔が 2.1m より近いものを捨てる
        close = (q for u in range(a // 6 - 1, a // 6 + 2) for v in range(b // 6 - 1, b // 6 + 2) for q in taken.get((u, v), ()))
        if any((a - p) ** 2 + (b - r) ** 2 < (2.1 / 0.4) ** 2 for p, r in close):
            continue
        taken.setdefault((a // 6, b // 6), []).append((a, b))
        rows.append((at(b), at(a), smooth[a, b], 1, tone(a, b)))
    # 拾えるのは頭の出たブロックだけなので、斜面の低い所とすき間は、同じ大きさのものを高さに沿って並べて埋める
    heads = np.ones((n, n), bool)
    for q in taken.values():
        for a, b in q:
            heads[a, b] = False
    away = nd.distance_transform_edt(heads) * 0.4
    steep = np.hypot(*np.gradient(nd.gaussian_filter(top, 2.2), 0.4))
    gaps = strip & ~slope_area & (away > 1.3) & (away < 6.5) & (steep < 1.4) & ((steep > 0.42) | (bump > 0.42)) & (slope > -0.7) & nd.binary_dilation(land, iterations=3) & ~leafy
    gaps = nd.binary_opening(gaps, iterations=2)
    rand = np.random.default_rng(7)
    for z in np.arange(50, 215, 1.25):
        for x in np.arange(-335, -205, 1.25):
            u, v = x + rand.uniform(-.45, .45), z + rand.uniform(-.45, .45)
            a, b = int((v + R) / 0.4), int((u + R) / 0.4)
            if slope_area[a, b] and slope[a, b] > -0.6:
                rows.append((u, v, slope[a, b] + 0.45, 0, tone(a, b)))
    for z in np.arange(-R + 4, R - 4, 1.9):
        for x in np.arange(-R + 4, R - 4, 1.9):
            u, v = x + rand.uniform(-.6, .6), z + rand.uniform(-.6, .6)
            a, b = int((v + R) / 0.4), int((u + R) / 0.4)
            if gaps[a, b]:
                rows.append((u, v, slope[a, b] + 0.5, 1, tone(a, b)))
    a = np.array(rows)
    o = np.lexsort((a[:, 0], np.floor(a[:, 1] / 64)))
    a = a[o]
    q = np.stack([np.round(a[:, 0] * 20), np.round(a[:, 1] * 20), np.round(a[:, 2] * 100)]).astype("<i2")
    write_bin("blocks.bin", np.uint32(len(a)).tobytes() + q.tobytes() + a[:, 3].astype("u1").tobytes() + np.clip(a[:, 4], 0, 255).astype("u1").tobytes())
    print("大きいブロック", int(a[:, 3].sum()), "小さいブロック", int((a[:, 3] == 0).sum()), "高さ", np.percentile(a[:, 2], [2, 50, 98]).round(2))
    look = np.stack(c, -1).astype("u1")
    for x, z, _, k, _ in a:
        i, j = int((z + R) / 0.4), int((x + R) / 0.4)
        look[max(0, i - 1):i + 2, max(0, j - 1):j + 2] = (255, 40, 40) if k else (40, 200, 255)
    Image.fromarray(look).save(MINE + "look_blocks.png")
