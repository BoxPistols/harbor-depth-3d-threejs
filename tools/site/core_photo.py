"""港の芯の写真（photo.webp 4096²・photo-s.webp 2048²、±819.2m）。陸の面に貼る。

  python3 -I tools/site/core_photo.py load   … 写真をつないで控えに置く（最初の1回）
  python3 -I tools/site/core_photo.py make   … 色をそろえて重ね、海の所を岸の色で埋める
陸は 2021年の写真、形が変わった砂浜だけ 2025年の写真を使う。海はブラウザで描くので、写真の海は使わない。
"""
import os, pickle, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *
from scipy import ndimage as nd

WORK = os.path.join(CACHE, "work/")
R, N = 819.2, 4096


def load():
    for name, year, typ in (("lp", "2021", "LP"), ("alb", "2025", "ALB")):
        a, g = mosaic([year], typ, -R, -R, R, R, 0.4)
        np.save(WORK + f"photo_{name}.npy", a)
        np.save(WORK + f"photo_{name}_ok.npy", g)
        print(name, "写っている割合", round(float(g.mean()), 3))


def make():
    lp, lg = np.load(WORK + "photo_lp.npy"), np.load(WORK + "photo_lp_ok.npy")
    al, ag = np.load(WORK + "photo_alb.npy"), np.load(WORK + "photo_alb_ok.npy")
    s = pickle.load(open(WORK + "shape.pkl", "rb"))
    # 0.5m 格子（±820）→ 0.4m の写真の升
    i = np.clip(((np.arange(N) + 0.5) * 0.4 - R + HALF) * 2, 0, 3279).astype(int)
    land, top = s["land"][np.ix_(i, i)], s["top"][np.ix_(i, i)]
    old = np.load(WORK + "grid_LP.npz")
    was = (old["t"][np.ix_(i, i)] > 0)  # 2021年も陸だった所
    # 砂浜の範囲：西の砂州・東の浜・港の中のポケットビーチ（舗装の広場は除く）
    zone = np.zeros((N, N), bool)
    for x0, z0, x1, z1 in ((-820, -40, -395, 260), (520, -330, 820, 60), (-175, 205, -35, 330)):
        a, b, c, d = [int((v + R) / 0.4) for v in (x0, z0, x1, z1)]
        zone[max(0, b):d, max(0, a):c] = True
    f, out = al.astype("f4"), lp.astype("f4")
    slope = nd.gaussian_gradient_magnitude(top.astype("f4"), 2) / 0.4
    flat = land & zone & (top < 4.5) & (slope < 0.25)
    pale = lambda p: (p.max(2) > 120) & (np.ptp(p, axis=2) < 55) & (p[..., 0] >= p[..., 1] - 5)  # 乾いた砂の色
    dry21, dry25 = flat & was & lg & pale(out) & (top > 1.2), flat & ag & pale(f) & (top > 1.2)
    # 色合わせ：乾いた砂の中央の色とばらつきを、2021年の写真にそろえる
    m0, d0 = np.median(f[dry25], 0), f[dry25].std(0)
    m1, d1 = np.median(out[dry21], 0), out[dry21].std(0)
    print("砂の色 2025", m0.round(), "→ 2021", m1.round())
    fit = (f - m0) * np.clip(d1 / d0, 0.7, 1.2) + m1
    # 2025年の写真で水をかぶっている所（緑がかって暗い）は、砂の色に置きかえる。低い所ほど濡れて暗い。濃淡だけは写真から残す
    water = (~ag | (f[..., 1] - f[..., 0] > 3) | (f.max(2) < 118)) & flat
    q = nd.gaussian_filter(water.astype("f4"), 9)[..., None]
    q = np.clip(q * 1.6, 0, 1)
    grey = f.mean(2)
    detail = np.clip(grey - nd.gaussian_filter(grey, 12), -10, 10) * 0.5
    damp = 1 - 0.24 * np.clip((1.3 - top) / 1.0, 0, 1)
    sandy = m1 * nd.gaussian_filter(damp, 6)[..., None] + (detail * ag)[..., None]
    fit = fit * (1 - q) + sandy * q
    # 重ね方：2021年に海だった陸は2025年の写真。ほかは、2025年の写真の端から 30m かけて移る
    must = land & zone & ~was
    ease = lambda t: np.clip(t, 0, 1) ** 2 * (3 - 2 * np.clip(t, 0, 1))
    into = ease(nd.distance_transform_edt(ag) * 0.4 / 30) * (nd.gaussian_filter((flat & ag).astype("f4"), 4) > 0.6)
    w = np.maximum(ease(1 - nd.distance_transform_edt(~must) * 0.4 / 18) * (flat | must), into)
    w = np.where(must, 1, nd.gaussian_filter(w.astype("f4"), 3))[..., None] * zone[..., None]
    out = out * (1 - w) + fit * w
    ok = land & (lg | must)
    # 海の所：いちばん近い陸の色を延ばす（岸の縁に海の色がにじまないように）。離れた所は粗くして、ファイルを軽くする
    inner = nd.binary_erosion(ok, iterations=2)
    far, near = nd.distance_transform_edt(~inner, return_indices=True)
    fill = out[tuple(near)]
    rough = np.asarray(Image.fromarray(np.clip(fill, 0, 255).astype("u1")).resize((64, 64), Image.BOX).resize((N, N), Image.BICUBIC), "f4")
    k = np.clip((far[..., None] - 8) / 16, 0, 1)
    out = np.where(inner[..., None], out, fill * (1 - k) + rough * k)
    im = Image.fromarray(np.clip(out, 0, 255).astype("u1"))
    im.save(WORK + "photo_full.png")
    im.save(OUT + "photo.webp", quality=84, method=6)
    im.resize((2048, 2048), Image.LANCZOS).save(OUT + "photo-s.webp", quality=84, method=6)
    for n in ("photo.webp", "photo-s.webp"):
        print(n, round(os.path.getsize(OUT + n) / 1e6, 2), "MB")


if __name__ == "__main__":
    dict(load=load, make=make)[sys.argv[1]]()
