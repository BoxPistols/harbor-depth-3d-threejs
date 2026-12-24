"""周り ±4km の外の陸と、遠くの山並み（ridge.bin・ridge.webp）。北アルプスの手前から富士山まで、125km 先まで。

  python3 -I tools/site/around_ridge.py
標高は Copernicus DEM GLO-30、色は Copernicus Sentinel-2（2023年11月3日。写っていない西側は1日）。
周りの四角の縁から外へ、向き × 距離（遠いほど粗い）の網で表す。どこから見ても、見かけの細かさがほぼそろう。
around_far.py（dem 0〜2、s2 の 0〜2）と around_photo.py finish のあとに動かす。
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *
import cv2
import around_ground as ground
from around_far import FAR, LEVELS
from around_photo import like_photo, srgb

TURNS, RINGS = 768, 112      # 向きの数（1周）と、距離の段の数
FARTHEST = 125000
WIDE, HIGH = 3072, 512       # 色の絵。横が向き、縦が距離


def rim(a):
    """向き a（0＝東、時計回りに南）の、周りの四角の縁までの距離"""
    c, s = (np.where(np.abs(v) < 1e-9, 1e-9, v) for v in (np.cos(a), np.sin(a)))
    return np.minimum(4096 / np.abs(c), np.where(s > 0, 1024, 4096) / np.abs(s))


def reach(t, a):
    r = rim(a)
    return r * (FARTHEST / r) ** t


def pick(grids, x, z, how=cv2.INTER_LINEAR):
    """細かい段から順に、写っている所の値を引く"""
    out = None
    for (half, step), g in reversed(list(zip(LEVELS, grids))):
        u, v = ((x + half) / step - 0.5).astype("f4"), ((z + half) / step - 0.5).astype("f4")
        q = cv2.remap(g, u, v, how, borderMode=cv2.BORDER_REPLICATE)
        inside = np.maximum(np.abs(x), np.abs(z)) < half - 2 * step
        if q.ndim == 3:
            inside = (inside & (q.min(-1) > 0))[..., None]
        out = q if out is None else np.where(inside, q, out)
    return out


if __name__ == "__main__":
    t0 = time.time()
    dem = [np.nan_to_num(np.load(FAR + f"dem{i}.npy"), nan=0).astype("f4") for i in range(3)]
    a = np.arange(TURNS) / TURNS * 2 * np.pi
    k = np.arange(RINGS) / (RINGS - 1)
    # 升の中の 5×5 点を見て、平均より高い側を採る。粗い網でも、尾根の高さと形が残る
    fine = (np.arange(5) - 2) / 5
    aa = (a[None, :, None, None] + fine[None, None, None, :] * 2 * np.pi / TURNS)
    kk = np.clip(k[:, None, None, None] + fine[None, None, :, None] / (RINGS - 1), 0, 1)
    aa, kk = np.broadcast_arrays(aa, kk)
    r = reach(kk, aa).astype("f4").reshape(RINGS, -1)
    aa = aa.reshape(RINGS, -1)
    h = pick(dem, r * np.cos(aa), r * np.sin(aa)).reshape(RINGS, TURNS, 25)
    y = h.mean(-1) + 0.7 * (h.max(-1) - h.mean(-1)) * np.clip((h.max(-1) - 20) / 60, 0, 1)
    one = reach(k[:, None], a[None]).astype("f4")
    x, z = one * np.cos(a), one * np.sin(a)
    # 海の描画は、±8km の外では縁の値を延ばして陸か海かを決めている。海が描かれない所は、水面でも面を残す
    f = np.frombuffer(zlib.decompress(open(os.path.join(OUT, "sea-far.bin"), "rb").read(), -15), "u1").reshape(512, 512, 2)[..., 0].astype("f4")
    uv = lambda v: np.clip((v + 8192) / 32 - 0.5, 0, 511).astype("f4")
    dry = (cv2.remap(f, uv(x), uv(z), cv2.INTER_LINEAR) - 128) * 8 < 30
    keep = (h.max(-1) > 0.6) | dry
    # いちばん内側は、周りの陸の面の縁に高さをそろえ、その内側に折り返しを足す
    q = np.load(ground.WORK + "ground.npz")
    edge = ground.at(q["y"], x[0] * 0.9995, z[0] * 0.9995)
    y = np.maximum(y, 0.3)
    b = np.clip(k[:, None] / 0.06, 0, 1)
    y = edge * (1 - b) + y * b
    ids = np.full((RINGS, TURNS), -1)
    tri = []
    for i in range(RINGS - 1):
        j = np.arange(TURNS)
        n = (j + 1) % TURNS
        land = keep[i, j] | keep[i, n] | keep[i + 1, j] | keep[i + 1, n]
        A, B, C, D = i * TURNS + j, i * TURNS + n, (i + 1) * TURNS + j, (i + 1) * TURNS + n
        tri.append(np.concatenate([np.stack([A, C, B], 1)[land], np.stack([B, C, D], 1)[land]]))
    tri = np.concatenate(tri)
    mask = np.zeros(TURNS * RINGS, "u1")
    mask[np.unique(tri)] = 1
    v = np.where(mask.reshape(RINGS, TURNS) > 0, np.round(y * 4), 0)
    v = np.clip(v, 0, 32000).astype(np.int16)
    cells = np.zeros((RINGS - 1, TURNS), "u1")
    for i in range(RINGS - 1):
        n = np.roll(np.arange(TURNS), -1)
        cells[i] = keep[i] | keep[i, n] | keep[i + 1] | keep[i + 1, n]
    write_bin("ridge.bin", delta16(v).tobytes() + np.packbits(cells, axis=1).tobytes())

    # 色。周りの写真と同じ色あいにそろえる
    sat = []
    for i in range(3):
        s, w = (np.load(FAR + f"s2_{d}_{i}.npy").astype("f4").transpose(1, 2, 0) / 10000 for d in ("3", "1"))
        sat.append(np.where((s.min(-1) > 0)[..., None], s, w))
    aa = (np.arange(WIDE) + 0.5) / WIDE * 2 * np.pi
    kk = (np.arange(HIGH) + 0.5) / HIGH
    # 向きの継ぎ目がつながるように、少しずらした4点の平均で引く（遠い段のちらつきも消える）
    c = 0
    for da in (-0.25, 0.25):
        for dk in (-0.25, 0.25):
            r = reach(np.clip(kk[:, None] + dk / HIGH, 0, 1), aa[None] + da * 2 * np.pi / WIDE).astype("f4")
            p = pick(sat, r * np.cos(aa + da * 2 * np.pi / WIDE).astype("f4"), r * np.sin(aa + da * 2 * np.pi / WIDE).astype("f4"))
            c = c + np.maximum(p, 0.004) / 4
    tone = json.load(open(ground.WORK + "tone.json"))
    c = like_photo(c, tone)
    img = (np.clip(srgb(c), 0, 1) * 255 + 0.5).astype("u1")
    Image.fromarray(img).save(os.path.join(OUT, "ridge.webp"), quality=72, method=6)
    ground.note(ridge=dict(file="ridge.bin", photo="ridge.webp", turns=TURNS, rings=RINGS, farthest=FARTHEST, rect=[-4096, -4096, 4096, 1024]))
    print("三角形", len(tri), "頂点", int(mask.sum()), "ridge.webp", round(os.path.getsize(os.path.join(OUT, "ridge.webp")) / 1e3), "KB", "いちばん高い所", y.max().round(), f"{time.time() - t0:.0f} 秒")
