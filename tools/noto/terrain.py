"""地形：地震前の高さの格子（bed.bin）と、値の出どころ（kind.bin）、まわりの低い細かさの地形（around.bin）を作る。

1. 測ってある陸（地震前）  標高タイル dem5a のテキスト版。更新が止まっていて、地震前の測量のまま残っている
2. 地震で海から出た所      標高タイル dem1a_png（地震後の航空レーザ測量。時期の記載は見つかっていない）から、断層モデルの隆起を引く
   漁港の防波堤と岸壁も、こちらを使う（1 の 5m の升では、斜めの防波堤が階段の形になるため）
3. 今も海の下の所          推定。地震後の海岸線からの距離と、砂浜の平衡断面（水深 = 0.1 × 距離^(2/3)。Dean 1977）
4. 消波ブロックの山        推定。標高タイルでは取り除かれているので、写真で範囲を読み、山の形を足す

ほかに、岩場の細かい起伏（relief.bin）と、消波ブロックを1つずつ置く位置（blocks.bin）を書く。
"""
import json
import sys
import cv2
from scipy.ndimage import distance_transform_edt, label, minimum_filter
sys.path.insert(0, __file__.rsplit("/", 1)[0])
from tiles import *

LAND, SURVEYED, GUESS = 0, 1, 2                               # kind.bin の値（noto.ts の Kind と同じ）
BOX = (WEST, SOUTH, EAST, NORTH)
DEAN = 0.1
PORT = (180, -780, 580, -280)                                 # 漁港のまわり（場面の座標の西・北・東・南。m）
BOAT = (398, -526, 428, -502)                                 # 漁港に浮かぶ船。標高タイルに船の高さが入っているので、海として扱う（同上）
# 消波ブロックの山（写真から読んだ範囲。角は場面の座標。m）。地震前の、すその高さ（m）・山の高さ（m）・ブロックの足の長さ（0.9 か 1.6）は、写真からの見込み
PILES = [
    ([(228, -645), (210, -655), (206, -620), (204, -580), (199, -556), (199, -536), (208, -510), (221, -482), (231, -457), (236, -440), (263, -440), (247, -482.5), (240, -492), (220.5, -553), (226.5, -640)], -3.5, 4.0, 1.6),
    ([(293, -800), (282, -797), (268, -755), (250, -720), (237, -698), (226, -672), (210, -655), (228, -645), (240, -665), (256, -700), (266, -722), (281, -757)], -1.5, 3.0, 0.9),
    ([(301, -328), (312, -334), (314.5, -330.5), (327, -303.5), (318, -297), (303, -304)], -3.5, 2.2, 1.6),
    ([(407, -492), (413, -482), (428, -477), (440, -480), (470, -481), (497, -485), (502, -494)], -2.0, 1.8, 0.9),
]
# 砂浜の沖の、消波ブロックの列（両端の経度・緯度）。幅は 13m
ROWS_OFF = [
    ((136.73102, 37.29265), (136.73159, 37.29235)),
    ((136.73193, 37.29220), (136.73239, 37.29163)),
    ((136.73252, 37.29140), (136.73312, 37.29065)),
    ((136.73325, 37.29042), (136.73365, 37.28992)),
    ((136.73206, 37.28082), (136.73203, 37.28013)),
    ((136.73197, 37.28004), (136.73174, 37.27908)),
    ((136.73145, 37.27891), (136.73118, 37.27812)),
    ((136.73104, 37.27783), (136.73088, 37.27708)),
    ((136.73073, 37.27683), (136.73034, 37.27608)),
]
# 漁港の岸壁の縁（1m の標高タイルで高さが急に変わる所に、直線を当てはめた。陸の側へ 5m の幅をつけた形。同上）
QUAYS = [
    [(236, -636.5), (332.2, -656), (331.2, -661), (235, -641.4)],
    [(332.2, -656), (363, -735), (358.3, -736.8), (327.5, -657.8)],
    [(363, -735), (500, -660), (502.4, -664.4), (365.4, -739.4)],
    [(502, -598), (471.2, -501.8), (476, -500.4), (506.8, -596.6)],
]
# 漁港の防波堤と突堤の輪郭（1m の標高タイルから読んだ、角の場面の座標。x が東、z が南。m）。高さの違う所ごとに、凸の形に分ける
WALLS = [
    [(226.5, -640), (232, -640), (226, -553), (220.5, -553)],                                # 西の岸壁の胸壁
    [(232, -640), (236.5, -638), (232.5, -552), (226, -553)],                                # 西の岸壁の通路
    [(220.5, -553), (223.5, -553), (247, -498), (240, -492)],                                # 防波堤の根元の胸壁
    [(247, -498), (254, -488), (247, -482.5), (240, -492)],
    [(223.5, -553), (228, -553), (253.5, -497), (247, -498)],
    [(228, -553), (233, -552), (258.5, -498), (253.5, -497)],
    [(247, -482.5), (257.5, -488), (272, -461.5), (289, -424), (279.5, -418.5), (276, -417)],
    [(279.5, -418.5), (289, -424), (297.5, -406), (287, -401)],
    [(276, -417), (279.5, -418.5), (287, -401), (283, -399.5)],
    [(283, -399.5), (299.5, -406.5), (331.5, -337), (314.5, -330.5)],
    [(314.5, -330.5), (331.5, -337), (342.5, -311.5), (327, -303.5)],                        # 防波堤の先端
    [(259, -495.5), (323, -495), (323, -489), (259, -490)],                                  # 西の突堤
    [(370, -498.5), (471, -499.5), (471, -494), (370, -492)],                                # 東の突堤
    [(417, -497.6), (471, -497), (471, -494.8), (417, -495.4)],                              # 東の突堤の胸壁
]


def nearest(values, known):
    """known でない所を、いちばん近い known の値で埋める"""
    at = distance_transform_edt(~known, return_distances=False, return_indices=True)
    return values[tuple(at)]


def fill(before, after, up, step):
    """地震前の高さと、値の出どころ。before と after は測量の値で、無い所は NaN"""
    had, has = np.isfinite(before), np.isfinite(after)
    out, kind = np.where(had, before, after - up), np.where(had, LAND, SURVEYED).astype(np.uint8)
    empty = ~had & ~has
    groups, count = label(empty)
    low = nearest(np.where(has, after, 0), has)
    low = minimum_filter(low, max(3, int(30 / step) | 1))     # まわりの地面のいちばん低い所
    sea = np.zeros_like(empty)
    if count:
        edge = np.unique(np.concatenate([groups[:, 0], groups[0], groups[-1]]))
        big = np.bincount(groups.ravel())
        for g in edge[edge > 0]:
            if big[g] * step ** 2 > 2e6:
                sea |= groups == g
    # 川と水たまりは海とつながっていても、まわりの地面が海面より高ければ、その低い所に合わせる
    inland = empty & (~sea | (low > 0.5))
    wide = cv2.morphologyEx(empty.astype(np.uint8), cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (max(3, int(70 / step) | 1),) * 2)) > 0
    inland &= ~cv2.dilate(wide.astype(np.uint8), np.ones((3, 3), np.uint8), iterations=max(1, int(30 / step))).astype(bool)
    under = empty & ~inland
    out[inland], kind[inland] = (low - 0.2 - up)[inland], SURVEYED
    gap = distance_transform_edt(under) * step
    out[under], kind[under] = (-0.05 - DEAN * gap ** (2 / 3) - up)[under], GUESS
    return out.astype(np.float32), kind


def survey(image, origin, lon, lat):
    """1m の標高タイルを、2.5m の升の中の9点の平均で読む。値と、升のうち陸が占める割合"""
    total, seen = np.zeros(lon.shape, np.float32), np.zeros(lon.shape, np.float32)
    for a in (-1 / 3, 0, 1 / 3):
        for b in (-1 / 3, 0, 1 / 3):
            v = sample(image, origin, lon + a * STEP / KX, lat + b * STEP / KY, 17, 0)
            total += np.nan_to_num(v)
            seen += np.isfinite(v)
    return total / np.maximum(seen, 1), seen / 9


def walls(image, origin):
    """防波堤と突堤の輪郭と、地震前の天端の高さ（m）。高さは、輪郭の中の標高の中央値から、断層モデルの隆起を引く"""
    out = []
    for corners in WALLS + QUAYS:
        quay = corners in QUAYS
        x0, z0 = np.floor(np.min(corners, 0)).astype(int)
        x, z = np.meshgrid(x0 + np.arange(110) + 0.5, z0 + np.arange(110) + 0.5)
        inside = np.zeros(x.shape, np.uint8)
        cv2.fillPoly(inside, [np.round((np.array(corners) - (x0, z0)) * 16).astype(np.int32)], 1, shift=4)
        lon, lat = (WEST + EAST) / 2 + x / KX, (SOUTH + NORTH) / 2 - z / KY
        height = (sample(image, origin, lon, lat, 17, 0) - model_uplift(lon, lat))[inside > 0]
        # 岸壁の上は陸の面と同じ高さなので、重なってちらつかないように 0.1m だけ高く描く
        out.append({"at": corners, "top": round(float(np.nanmedian(height)) + 0.1 * quay, 2), "quay": quay})
        print(f"防波堤 {corners[0]}: 地震前の天端 {out[-1]['top']}m")
    with open(os.path.join(OUT, "walls.json"), "w") as f:
        json.dump(out, f, separators=(",", ":"))


def piles():
    """消波ブロックの山：範囲の角、すその高さ、山の高さ、ブロックの足の長さ"""
    out = list(PILES)
    for ends in ROWS_OFF:
        a, b = (np.array([(lon - (WEST + EAST) / 2) * KX, ((SOUTH + NORTH) / 2 - lat) * KY]) for lon, lat in ends)
        side = np.array([a[1] - b[1], b[0] - a[0]]) / np.hypot(*(b - a)) * 6.5
        out.append(([tuple(p) for p in (a + side, b + side, b - side, a - side)], -3.0, 1.4, 1.6))
    return out


def inside(corners, x, z):
    """点の表 x・z が、多角形の中か"""
    shape = np.array(corners, np.float32).reshape(-1, 1, 2)
    return np.array([cv2.pointPolygonTest(shape, (float(a), float(b)), False) >= 0 for a, b in zip(x.ravel(), z.ravel())]).reshape(x.shape)


def raise_piles(height, kind, x, z):
    """山の形：すそから 1:1.2 で上がり、山の高さで頭打ち。芯の高さなので、ブロックの分だけ低くする"""
    for corners, toe, crown, size in piles():
        (x0, z0), (x1, z1) = np.min(corners, 0) - 3, np.max(corners, 0) + 3
        part = (slice(*np.searchsorted(z[:, 0], (z0, z1))), slice(*np.searchsorted(x[0], (x0, x1))))
        within = inside(corners, x[part], z[part])
        rise = np.minimum(toe + distance_transform_edt(np.pad(within, 1))[1:-1, 1:-1] * STEP / 1.2, crown) - size * 0.4
        higher = within & (rise > height[part])
        height[part][higher], kind[part][higher] = rise[higher], GUESS


def blocks(height, x, z):
    """消波ブロックを1つずつ置く位置（blocks.bin。形式は sites/fukude と同じ）。山の範囲に、重なりすぎない間隔で散らす"""
    random, found = np.random.default_rng(7), []
    for corners, _, _, size in piles():
        near, (low, high) = size * 1.55, (np.min(corners, 0), np.max(corners, 0))
        tries = random.uniform(low, high, (int(np.prod(high - low) / size ** 2 * 14), 2))
        tries, kept = tries[inside(corners, tries[:, 0], tries[:, 1])], np.empty((0, 2))
        for p in tries:
            if not len(kept) or np.min(np.hypot(*(kept - p).T)) > near:
                kept = np.vstack([kept, p])
        found += [(px, pz, size) for px, pz in kept]
    px, pz, size = np.array(found).T
    at = np.array([(pz / HEIGHT + 0.5) * (ROWS - 1), (px / WIDTH + 0.5) * (COLS - 1)])
    top = map_coordinates(height, at, order=1) + size * 0.75
    np.save(os.path.join(CACHE, "blocks.npy"), np.stack([px, pz, top, size]))
    print("消波ブロック", len(px), "個")


RELIEF = (-160, -1941, 640, -280)                             # 細かい起伏を持つ範囲（場面の座標の西・北・東・南。m）。1m 格子
def relief(image, origin, height, up, kind):
    """岩場と岸壁の細かい起伏（m）：1m の標高タイルから、2.5m 格子の高さと、10m ほどより大きいずれを引いた残り。どれも測った値"""
    fx, fz = np.meshgrid(np.arange(RELIEF[0], RELIEF[2]) + 0.5, np.arange(RELIEF[1], RELIEF[3]) + 0.5)
    fine = sample(image, origin, (WEST + EAST) / 2 + fx / KX, (SOUTH + NORTH) / 2 - fz / KY, 17)
    at = np.array([(fz / HEIGHT + 0.5) * (ROWS - 1), (fx / WIDTH + 0.5) * (COLS - 1)])
    base = map_coordinates(height + up, at, order=1, output=np.float32)
    rock = map_coordinates((kind != LAND).astype(np.float32), at, order=0) > 0
    known = np.isfinite(fine)
    gap, weight = np.where(known, fine - base, 0), known.astype(np.float32)
    gap -= cv2.GaussianBlur(gap, (0, 0), 6) / np.maximum(cv2.GaussianBlur(weight, (0, 0), 6), 0.05)
    # 山の斜面と道の1mの値には、木を取り除いた跡の段が残っているので使わない。消波ブロックと防波堤は、別の形で描く
    keep = known & (rock | (base < 6)) & (base < 9)
    for corners in [c for c, *_ in piles()] + WALLS + QUAYS:
        shape = np.round((np.array(corners) - (RELIEF[0], RELIEF[1])) * 16).astype(np.int32)
        cut = np.zeros(keep.shape, np.uint8)
        cv2.fillPoly(cut, [shape], 1, shift=4)
        keep &= cv2.dilate(cut, np.ones((5, 5), np.uint8)) == 0
    soft = np.minimum(cv2.GaussianBlur(keep.astype(np.float32), (0, 0), 1), keep)
    write_grid("relief.bin", np.clip(gap, -2, 2) * soft, 0.05)


def core():
    lon, lat = grid()
    x, z = (lon - (WEST + EAST) / 2) * KX, ((SOUTH + NORTH) / 2 - lat) * KY
    dem5, at5 = mosaic("dem5a", 15, BOX, "txt", height_text, 0)
    dem1, at1 = mosaic("dem1a_png", 17, BOX, "png", height_png, 0)
    before, up, (after, cover) = sample(dem5, at5, lon, lat, 15), model_uplift(lon, lat), survey(dem1, at1, lon, lat)
    cover[(x > BOAT[0]) & (x < BOAT[2]) & (z > BOAT[1]) & (z < BOAT[3])] = 0
    mean, after = after, np.where(cover > 0.5, after, np.nan)
    port = np.clip(np.minimum(np.minimum(x - PORT[0], PORT[2] - x), np.minimum(z - PORT[1], PORT[3] - z)) / 30, 0, 1)
    known = np.where(port == 0, before, np.where(port < 1, before + (np.where(np.isfinite(after), after - up, before) - before) * port, np.nan))
    height, kind = fill(known, after, up, STEP)
    # 陸と海の境目の升は、陸が占める割合で高さを混ぜる。境目の線が、升の階段の形にならないようにするため
    edge = (cover > 0) & (cover < 1) & ~np.isfinite(known) & (cv2.dilate((kind == GUESS).astype(np.uint8), np.ones((3, 3), np.uint8)) > 0)
    height[edge] = (cover * mean - (1 - cover) * 0.15 - up)[edge]
    raise_piles(height, kind, x, z)

    # モデルと測量の差：地震の前後どちらも測ってある、平らな陸で比べる
    gy, gx = np.gradient(before, STEP)
    flat = np.isfinite(before) & np.isfinite(after) & (np.hypot(gx, gy) < 0.15)
    gap = (after - before - up)[flat]
    near = flat & (np.hypot((lon - 136.7267) * KX, (lat - 37.2933) * KY) < 400)
    print(f"測量で分かった隆起 中央値 {np.median((after - before)[flat]):.2f}m（漁港から400m以内 {np.median((after - before)[near]):.2f}m）")
    print(f"測量 − モデル 中央値 {np.median(gap):.2f}m、ばらつき（中央絶対偏差）{np.median(np.abs(gap - np.median(gap))):.2f}m、点の数 {gap.size}")
    emerged = (height <= 0) & (height + up > 0)
    print(f"海から陸になった面積 {emerged.sum() * STEP * HEIGHT / (ROWS - 1) / 1e4:.1f}ha、うち推定の升 {(emerged & (kind == GUESS)).sum() * STEP ** 2 / 1e4:.2f}ha")
    np.savez_compressed(os.path.join(CACHE, "core.npz"), height=height, kind=kind, up=up, after=after)
    walls(dem1, at1)
    blocks(height, x, z)
    relief(dem1, at1, height, up, kind)
    write_grid("bed.bin", height, 0.05)
    write_grid("kind.bin", kind.astype(np.float32), 1)
    return height


if __name__ == "__main__":
    core()
