"""写真：地震前（2020年8〜10月）と地震後（2024年1月11日）の空中写真を、同じ明るさ・色合いにそろえ、地面の色の画像にする。

  python3 -I tools/noto/photo.py   （先に terrain.py を動かしておく）

手を入れるのは次の4つだけ。写っている物の形は変えない。
1. 空気のかすみ（どの画素にも足されている明るさ）を引く
2. 斜面の向きによる明るさの差をならす（3Dの側で、もう一度日差しを当てるため）
3. 道・岸壁・浜のように、地震の前後で変わらない所の明るさと色合いをそろえる
4. 海の水と白波は、まわりの岩と砂の色で埋める（海はブラウザで描く）
"""
import sys
import cv2
from scipy.ndimage import binary_dilation, distance_transform_edt
sys.path.insert(0, __file__.rsplit("/", 1)[0])
from tiles import *

PHOTO = (136.7125, SOUTH, EAST, NORTH)                        # 写真を貼る範囲。これより西は、岩礁も写っていない海
SIZE = (3072, 4096)                                           # 横・縦の画素数（1画素が約 0.94m）
LUMA = np.array([0.2126, 0.7152, 0.0722], np.float32)
SUN = {BEFORE_PHOTO: (226, 50), AFTER_PHOTO: (207, 29)}       # 写真に写っている日差しの方角と高さ（度）。斜面の明るさから求めた


def linear(a):
    a = a.astype(np.float32) / 255
    return np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4).astype(np.float32)


def display(a):
    a = np.clip(a, 0, 1)
    return np.round(np.where(a <= 0.0031308, a * 12.92, 1.055 * a ** (1 / 2.4) - 0.055) * 255).astype(np.uint8)


def read(layer, z, lon, lat, box):
    image, at = mosaic(layer, z, box)
    seen = sample((image[..., 3] > 250).astype(np.float32), at, lon, lat, z) > 0.99
    # 外枠の黒い所は、写っていないものとして扱う
    seen &= sample(cv2.GaussianBlur((image[..., :3].max(-1) < 4).astype(np.float32), (0, 0), 3), at, lon, lat, z) < 0.05
    colour = linear(image[..., :3])
    return np.stack([sample(colour[..., k], at, lon, lat, z) for k in range(3)], -1), seen


def level(photo, seen, height, step, sun):
    """かすみを引き、斜面の向きによる明るさの差をならす"""
    land = seen & (height > 6)
    photo = np.maximum(photo - np.percentile(photo[land][::7], 0.6, axis=0) * 0.9, 0)
    gy, gx = np.gradient(cv2.GaussianBlur(height, (0, 0), 9 / step), step)
    a, e = np.radians(sun)
    facing = np.maximum((-gx * np.sin(a) * np.cos(e) + gy * np.cos(a) * np.cos(e) + np.sin(e)) / np.sqrt(1 + gx ** 2 + gy ** 2), 0)
    hill = land & (np.hypot(gx, gy) > 0.15)
    for k in range(3):                                        # 明るさ = a × 日の当たり方 + b に当てはめ、平らな所の明るさへ直す
        slope, base = np.polyfit(facing[hill][::11], photo[..., k][hill][::11], 1)
        c = max(base, 0) / max(slope, 1e-6) + 0.12
        photo[..., k] *= np.clip((np.sin(e) + c) / (facing + c), 0.5, 2.6)
    return photo


def spread(colour, known):
    """known でない所を、粗い画像から順に埋める（近くの色ほど強く効く）"""
    weight = known.astype(np.float32)
    levels = [(colour * weight[..., None], weight)]
    while min(levels[-1][1].shape) > 4:
        c, w = levels[-1]
        levels.append((cv2.pyrDown(c), cv2.pyrDown(w)))
    out = levels[-1][0] / np.maximum(levels[-1][1], 1e-6)[..., None]
    for c, w in reversed(levels[:-1]):
        up = cv2.pyrUp(out, dstsize=w.shape[::-1])
        k = np.clip(w, 0, 1)[..., None]
        out = up * (1 - k) + c / np.maximum(w, 1e-6)[..., None] * k
    return out


def water(photo):
    """水面らしさ：赤が、緑と青よりはっきり弱い所"""
    p = cv2.GaussianBlur(photo, (0, 0), 1.5)
    return p[..., 0] < 0.72 * np.minimum(p[..., 1], p[..., 2] * 1.25)


GREY = 0.30 * np.array([1.03, 1.0, 0.94], np.float32)         # 乾いたコンクリートと砂の、おおよその反射率


def match(a, sa, b, sb, before):
    """地震の前後で変わらない所（明るく、色みの少ない、平らな陸。道・岸壁・浜）が、同じ色になる倍率"""
    la, lb = a @ LUMA, b @ LUMA
    grey = lambda p, l: (p.max(-1) - p.min(-1)) < 0.35 * l
    same = sa & sb & (before > 1.2) & (la > np.percentile(la[before > 1], 85)) & (lb > np.percentile(lb[before > 1], 85)) & grey(a, la) & grey(b, lb)
    return GREY / np.median(a[same], 0), GREY / np.median(b[same], 0)


def grounds(a, sa, b, sb, before, after, step):
    """海を取り除いた、地震前と地震後の地面の色"""
    # 地震後：海面より上の所と、海面のすぐ下に写っている砂だけを使い、あとは近くの色で埋める
    warm = b[..., 0] > 1.12 * b[..., 2]
    near = distance_transform_edt(after <= 0) * step < 120
    known = sb & ((after > 0.1) & ~(water(b) & (after < 1)) | near & warm & ~water(b))
    known &= ~binary_dilation(~sb, iterations=6)
    late = spread(np.where(known[..., None], b, 0), known)
    # 地震前の写真に写っていない海の底には、地震後の地面の色を使う（海から出たあとに写った、同じ場所の岩と砂）
    known = sa & (before > 0.15) & ~(water(a) & (before < 4))
    land = cv2.GaussianBlur(known.astype(np.float32), (0, 0), 1.2)[..., None]
    early = spread(np.where(known[..., None], a, 0), known) * land + late * (1 - land)
    return early, late


def save(name, ground, quality):
    h, w = ground.shape[:2]
    for suffix, size in (("", (w, h)), ("-s", (w // 2, h // 2))):
        path = os.path.join(OUT, f"{name}{suffix}.webp")
        Image.fromarray(display(cv2.resize(ground, size, interpolation=cv2.INTER_AREA))).save(path, quality=quality, method=6)
        print(f"{name}{suffix}.webp: {os.path.getsize(path) / 1024:.0f} KB")


def main():
    core = np.load(os.path.join(CACHE, "core.npz"))
    lon, lat = np.meshgrid(np.linspace(PHOTO[0], PHOTO[2], SIZE[0]), np.linspace(PHOTO[3], PHOTO[1], SIZE[1]))
    step = (PHOTO[2] - PHOTO[0]) * KX / SIZE[0]
    at = np.array([(NORTH - lat) / (NORTH - SOUTH) * (ROWS - 1), (lon - WEST) / (EAST - WEST) * (COLS - 1)])
    before = map_coordinates(core["height"], at, order=1, output=np.float32)
    after = before + map_coordinates(core["up"], at, order=1, output=np.float32)
    photos = []
    for layer in (BEFORE_PHOTO, AFTER_PHOTO):
        colour, seen = read(layer, 17, lon, lat, PHOTO)
        photos += [level(colour, seen, before, step, SUN[layer]), seen]
    a, sa, b, sb = photos
    gains = match(a, sa, b, sb, before)
    np.save(os.path.join(CACHE, "gains.npy"), np.stack(gains))
    print("色をそろえる倍率 前", gains[0], "後", gains[1])
    a, b = a * gains[0], b * gains[1]
    early, late = grounds(a, sa, b, sb, before, after, step)
    save("before", early, 80)
    save("after", late, 80)
    canopy(a, before, step)


def canopy(photo, height, step):
    """林の樹冠の高さ（見た目のための推定）。夏の写真で緑が濃く、こまかい陰のある所を林とみなし、梢の明るさから凹凸をつける"""
    l = photo @ LUMA
    green = photo[..., 1] / np.maximum(photo[..., 0], 1e-4)
    soft = cv2.GaussianBlur(l, (0, 0), 6 / step)
    rough = np.sqrt(np.maximum(cv2.GaussianBlur((l - soft) ** 2, (0, 0), 6 / step), 0)) / np.maximum(soft, 1e-3)
    wood = (cv2.GaussianBlur(green, (0, 0), 4 / step) > 1.16) & (soft < 0.13) & (rough > 0.17) & (height > 3)
    disk = lambda m: cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (int(m / step) | 1,) * 2)
    wood = cv2.morphologyEx(cv2.morphologyEx(wood.astype(np.uint8), cv2.MORPH_OPEN, disk(9)), cv2.MORPH_CLOSE, disk(14))
    crown = np.clip((cv2.GaussianBlur(l, (0, 0), 1.6 / step) - soft) / np.maximum(soft, 1e-3) / 0.35, -1, 1)
    tall = cv2.GaussianBlur(wood.astype(np.float32), (0, 0), 2.5 / step) * (7.5 + 3.5 * crown)
    lon, lat = grid()
    at = np.array([(PHOTO[3] - lat) / (PHOTO[3] - PHOTO[1]) * (SIZE[1] - 1), (lon - PHOTO[0]) / (PHOTO[2] - PHOTO[0]) * (SIZE[0] - 1)])
    tall = map_coordinates(tall, at, order=1, cval=0, output=np.float32)
    print("林の割合（陸のうち）", round(float((tall > 2).sum() / (np.load(os.path.join(CACHE, "core.npz"))["height"] > 0).sum()), 2))
    write_grid("canopy.bin", np.maximum(tall, 0), 0.5)


if __name__ == "__main__":
    main()
