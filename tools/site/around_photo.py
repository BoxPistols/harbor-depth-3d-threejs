"""周り ±4km の写真（around.webp：2m/px、around-s.webp：4m/px。東西 ±4096m、南北 −4096〜1024m）。

  python3 -I tools/site/around_photo.py load   … 写真をつないで控えに置く（時間が来たら途中で止まる。もう一度動かすと続きから）
  python3 -I tools/site/around_photo.py make   … 砂浜を2025年に合わせ、田畑の色の段差をならす
  python3 -I tools/site/around_photo.py finish … 芯の写真・遠くの衛星の写真との境をなじませ、水の所を岸の色で埋めて書き出す
around_ground.py height と around_far.py（s2 0 3）と core_photo.py のあとに動かす。
2021年の写真は、撮った日の違う絵をつないであるので、刈り取り前後の田の色が、道を境に大きく変わる。
田畑の色だけを場所ごとの平均で近づけ、屋根や道の色は変えない。
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *
import cv2
from scipy import ndimage as nd
import around_ground as ground

R, SOUTH, W, H = 4096, 1024, 4096, 2560
WORK = ground.WORK
CORE = 819.2


def load(seconds=50):
    t0 = time.time()
    for name, year, typ, z0 in (("lp", "2021", "LP", -R), ("alb", "2025", "ALB", -512)):
        parts = []
        for z in range(z0, SOUTH, 512):
            path = WORK + f"photo_{name}_{z}.npy"
            if not os.path.exists(path):
                if time.time() - t0 > seconds:
                    print("続きがあります")
                    return
                a, ok = mosaic([year], typ, -R, z, R, min(z + 512, SOUTH), 2, workers=2)
                np.save(path, np.dstack([a, ok.astype("u1")]))
            parts.append(np.load(path))
        np.save(WORK + f"photo_{name}.npy", np.vstack(parts))
        print(name, np.vstack(parts).shape, "写っている割合", round(float(np.vstack(parts)[..., 3].mean()), 3))


lin = lambda a: np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4).astype("f4")
srgb = lambda a: np.where(a <= 0.0031308, a * 12.92, 1.055 * np.maximum(a, 1e-6) ** (1 / 2.4) - 0.055).astype("f4")
ease = lambda t: np.clip(t, 0, 1) ** 2 * (3 - 2 * np.clip(t, 0, 1))
box = lambda a, n: cv2.resize(a, (a.shape[1] // n, a.shape[0] // n), interpolation=cv2.INTER_AREA)
wide = lambda a, w=W, h=H: cv2.resize(a, (w, h), interpolation=cv2.INTER_LINEAR)


def mean(a, w, s):
    """重み w を付けた、まわり s 升の平均"""
    g = lambda q: cv2.GaussianBlur(q, (0, 0), s, borderType=cv2.BORDER_REFLECT)
    return g(a * w[..., None]) / np.maximum(g(w), 1e-4)[..., None]


def fieldness(a):
    """田畑・木らしさ（0〜1）。黄〜緑に寄った色ほど大きい。屋根・道・砂は 0 に近い"""
    c = srgb(a)
    m = np.minimum(c[..., 0], c[..., 1])
    return ease(((m - c[..., 2]) / np.maximum(c[..., :2].max(2), 0.02) - 0.12) / 0.2)


def seam(logc, w, step):
    """刈り取りの終わった西と、まだ緑の東の境（道に沿って曲がる）。行ごとの東西の位置を動的計画法で決める"""
    x = lambda v: round((v + R) / step)
    tint = cv2.GaussianBlur(logc[..., 0] - logc[..., 1], (0, 0), 1.0)
    rows = slice(0, x(-1560))
    pick = lambda a, b: np.average(tint[rows, x(a):x(b)], weights=w[rows, x(a):x(b)] + 1e-3)
    west, east = pick(-250, 60), pick(760, 1100)
    a, b = x(40), x(760)
    t, ww = tint[rows, a:b], w[rows, a:b]
    score = np.cumsum(ww * ((t - west) ** 2 - (t - east) ** 2), 1) / (west - east) ** 2
    n, bend = b - a, 0.22  # 1升ぶん横へずれるときの罰
    cost, back = score[0].copy(), []
    near = np.abs(np.arange(n)[:, None] - np.arange(n)[None]) * bend
    for r in range(1, len(score)):
        k = np.argmin(cost[None] + near, 1)
        back.append(k)
        cost = cost[k] + near[np.arange(n), k] + score[r]
    path = [int(np.argmin(cost))]
    for k in back[::-1]:
        path.append(int(k[path[-1]]))
    return np.array(path[::-1]) + a + 1


def make():
    a = np.load(WORK + "photo_lp.npy")
    out, ok = lin(a[..., :3] / np.float32(255)), a[..., 3] > 0
    d = np.load(WORK + "ground.npz")["d"]
    land = d > 0

    # 砂浜は形が変わったので 2025年の写真にする。明るさは 2021年の写真に合わせる
    b = np.load(WORK + "photo_alb.npy")
    r0 = (R - 512) // 2
    new, seen = lin(b[..., :3] / np.float32(255)), (b[..., 3] > 0) & (d[r0:] > 1)
    sand = lambda q: (fieldness(cv2.GaussianBlur(q, (0, 0), 2)) < 0.35) & (q.mean(2) > 0.13)  # 草や松林の色は、砂の色合わせに入れない
    both = (seen & ok[r0:] & (d[r0:] > 26) & sand(out[r0:]) & sand(new)).astype("f4")
    fix = mean(box(np.log(out[r0:] + 1e-3), 8), box(both, 8), 20) - mean(box(np.log(new + 1e-3), 8), box(both, 8), 20)
    new = np.exp(np.log(new + 1e-3) + wide(fix, W, H - r0)) - 1e-3
    k = cv2.GaussianBlur(ease(nd.distance_transform_edt(np.pad(seen, 1, constant_values=True))[1:-1, 1:-1] * 2 / 30), (0, 0), 2)
    k = np.where(seen, np.maximum(k, (d[r0:] < 14) | ~ok[r0:]), 0)[..., None]
    out[r0:] = out[r0:] * (1 - k) + new * k
    ok[r0:] |= seen

    # 田畑の色の段差をならす。平均は 16m の格子で取り、境の西と東で別々に求める
    n = 8
    logc = box(np.log(out + 1e-3), n)
    f = fieldness(out)
    w = box(f * (ok & land), n)
    cut = seam(logc, w, 2 * n)
    side = np.zeros(w.shape, "f4")  # 1＝境の西
    both = np.zeros(w.shape, bool)
    for r in range(w.shape[0]):
        if r < len(cut):
            side[r, :cut[r]] = 1
        else:
            both[r] = True
    print("境の位置（x）", (cut[::12] * 2 * n - R).tolist())
    m0, m1 = (mean(logc, w * np.maximum(q, both), 10) for q in (side, 1 - side))
    goal = mean(logc, w, 60)
    edge = np.zeros((H, W), bool)
    for r in range(H):
        q = cut[min(r // n, len(cut) - 1)]
        edge[r, :q * n] = True
    move = np.where(edge[..., None], wide(goal - m0), wide(goal - m1)) * 0.85
    out = np.exp(np.log(out + 1e-3) + move * f[..., None]) - 1e-3
    np.save(WORK + "photo_even.npy", out.astype("f2"))
    show(out, "even")


axes = lambda a: np.stack([np.log(np.maximum(a.mean(-1), 1e-4)), np.log((a[..., 0] + .004) / (a[..., 1] + .004)), np.log((a[..., 2] + .004) / (a[..., 1] + .004))], -1)


def like_photo(a, t):
    """衛星の写真の色を、周りの写真の色あいにする（明るさ・赤み・青みの平均とばらつきをそろえる）"""
    q = (axes(a) - np.float32(t["from"])) * np.float32(t["gain"]) + np.float32(t["to"])
    r, b = np.exp(q[..., 1]), np.exp(q[..., 2])
    g = 3 * np.exp(q[..., 0]) / (1 + r + b)
    return np.stack([g * r, g, g * b], -1)


def satellite():
    """衛星の写真（10m、±12.8km）を、周りの写真の 4m の格子へ"""
    s = np.load(WORK + "far/s2_3_0.npy").astype("f4").transpose(1, 2, 0) / 10000
    u, v = (((np.arange(n) + 0.5) * 4 - R + 12800) / 10 - 0.5 for n in (W // 2, H // 2))
    return cv2.remap(s, *np.meshgrid(u.astype("f4"), v.astype("f4")), cv2.INTER_LINEAR)


def finish(quality="66"):
    out = np.load(WORK + "photo_even.npy").astype("f4")
    d = np.load(WORK + "ground.npz")["d"]
    x, z = np.meshgrid((np.arange(W) + 0.5) * 2 - R, (np.arange(H) + 0.5) * 2 - R)
    x, z = x.astype("f4"), z.astype("f4")
    land = (d > 6).astype("f4")
    look = lambda a, w: mean(box(np.log(a + 1e-3), 8), box(w, 8), 3)

    # 芯との境目：芯の写真の色に、150m かけて近づける
    c = Image.open(CACHE + "work/photo_full.png").resize((819, 819), Image.BOX)
    core = np.zeros_like(out)
    core[1638:2457, 1638:2457] = lin(np.asarray(c, "f4") / 255)
    far = np.maximum(np.abs(x), np.abs(z)) - CORE
    rim = ((far < -2) & (far > -70)).astype("f4") * land
    step = np.clip(wide(look(core, rim) - look(out, rim)), -0.7, 0.7)
    near = np.exp(-np.clip(far, 0, None) / 130) * (far < 900) * ease(wide(cv2.GaussianBlur(box(rim, 8), (0, 0), 3)) / 0.02)
    out = np.exp(np.log(out + 1e-3) + step * near[..., None]) - 1e-3
    out = np.where((far < -4)[..., None], core, out)

    # 外の縁：衛星の写真の色に近づける。縁の外は、衛星の写真を貼った地面が続く
    s = satellite()
    w4 = box(land * (np.minimum(np.abs(x).max() - np.abs(x), z + R) > 200), 2) > 0.9
    p4 = axes(cv2.GaussianBlur(box(out, 2), (0, 0), 1.6))
    q4 = axes(s)
    tone = {"from": q4[w4].mean(0), "to": p4[w4].mean(0), "gain": np.clip(p4[w4].std(0) / q4[w4].std(0), 0.7, 1.25)}
    json.dump({k: np.asarray(v, float).tolist() for k, v in tone.items()}, open(WORK + "tone.json", "w"))
    print("衛星 → 写真", {k: np.round(v, 3).tolist() for k, v in tone.items()})
    s = like_photo(s, tone)
    s2 = wide(s)
    rim = np.minimum(R - np.abs(x), z + R)  # 縁までの距離
    k = ease(1 - rim / 900)[..., None]
    out = np.exp(np.log(out + 1e-3) + k * wide(mean(box(np.log(s2 + 1e-3), 8), box(land, 8), 6) - mean(box(np.log(out + 1e-3), 8), box(land, 8), 6))) - 1e-3
    k = ease(1 - rim / 110)[..., None]
    out = out * (1 - k) + s2 * k

    # 水の所：岸の色を延ばす。波で濡れた砂は暗く、沖は濁った海の底の色へ
    keep = d > 7
    out *= (1 - 0.3 * ease(1 - (d - 6) / 26) * (z > -520) * (d > 0))[..., None]
    at = nd.distance_transform_edt(~keep, return_distances=False, return_indices=True)
    fill = cv2.GaussianBlur(out[at[0], at[1]], (0, 0), 4)
    deep = np.float32([0.045, 0.06, 0.05])
    t = ease((-d - 6) / 40)[..., None]
    out = np.where(keep[..., None], out, (fill * (1 - t) + deep * t) * (1 - 0.35 * ease((7 - d) / 14))[..., None])
    # 芯の中は見えないので、軽くするために、ぼかしておく
    hide = ease((-far - 40) / 60)[..., None]
    soft = wide(cv2.GaussianBlur(box(out, 16), (0, 0), 4))
    out = np.clip(out * (1 - hide) + soft * hide, 0, 1)
    show(out, "final")
    np.save(WORK + "photo_final.npy", (srgb(out) * 255 + 0.5).astype("u1"))
    write(int(quality))


def write(quality):
    a = np.load(WORK + "photo_final.npy")
    small = (srgb(box(lin(a / np.float32(255)), 2)) * 255 + 0.5).astype("u1")
    # 半分にした絵は、ぼけて見えないように、輪郭を少し立てる
    small = np.clip(small + 0.35 * (small - cv2.GaussianBlur(small.astype("f4"), (0, 0), 1.0)), 0, 255).astype("u1")
    for name, im, q in (("around.webp", a, quality), ("around-s.webp", small, quality - 4)):
        Image.fromarray(im).save(os.path.join(OUT, name), quality=q, method=6)
        print(name, im.shape[1], "×", im.shape[0], round(os.path.getsize(os.path.join(OUT, name)) / 1e6, 2), "MB")
    ground.note(photo=dict(file="around.webp", small="around-s.webp", rect=[-R, -R, R, SOUTH]))


def show(a, name):
    cv2.imwrite(WORK + f"look_{name}.jpg", cv2.resize((np.clip(srgb(a), 0, 1) * 255).astype("u1")[..., ::-1], (2048, 1280), interpolation=cv2.INTER_AREA), [cv2.IMWRITE_JPEG_QUALITY, 88])


if __name__ == "__main__":
    dict(load=load, make=make, finish=finish)[sys.argv[1]](*sys.argv[2:])
