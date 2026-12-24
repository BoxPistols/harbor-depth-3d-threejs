"""まわりの景色：芯の外、±45km までの地形（around.bin）と写真（around-*.webp）。中心ほど細かく、遠いほど粗い1枚にする。
写真は ±14km まで。その先は、霞の向こうの山並みの形だけが分かればよいので、14km の近くの陸の平均の色で塗る。

  python3 -I tools/noto/around.py   （先に terrain.py と photo.py を動かしておく）
"""
import sys
import cv2
sys.path.insert(0, __file__.rsplit("/", 1)[0])
from photo import BEFORE_PHOTO, AFTER_PHOTO, SUN, grounds, level, measure, read, save
from terrain import fill
from tiles import *

# 画像の位置 u（0〜1）→ 場面の座標：CORE × sinh((2u − 1) × SPAN)。src/domain/uplift/noto.ts の AROUND と同じ
CORE, REACH, POINTS, PIXELS = 1400.0, 45000.0, 640, 3072
NEAR = 14000.0                                                # 細かい地形と写真を使う範囲（m）
SPAN = math.asinh(REACH / CORE)
LON0, LAT0 = (WEST + EAST) / 2, (SOUTH + NORTH) / 2


def around(half):
    return LON0 - half / KX, LAT0 - half / KY, LON0 + half / KX, LAT0 + half / KY


BOX = around(NEAR)


def even(step, half=NEAR):
    """等間隔の格子の経度・緯度"""
    n = round(2 * half / step) + 1
    return grid(n, n, around(half))


def warp(image, step, size, centres, outer, outer_step=REACH):
    """等間隔の画像 → 中心ほど細かい画像。遠くの粗い所では、先にならしてから読む。NEAR の外は outer から読む"""
    u = (np.arange(size) + 0.5) / size if centres else np.linspace(0, 1, size)
    m = CORE * np.sinh((2 * u - 1) * SPAN)
    x, z = np.meshgrid(m, m)
    wide = 2 * SPAN / size * np.sqrt(CORE ** 2 + np.maximum(np.abs(x), np.abs(z)) ** 2) / step
    out = None
    for k in range(6):
        source = image if k == 0 else cv2.GaussianBlur(image, (0, 0), 0.5 * 2 ** k)
        got = cv2.remap(source, ((x + NEAR) / step).astype(np.float32), ((z + NEAR) / step).astype(np.float32), cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
        w = np.clip(np.log2(np.maximum(wide, 1)) - k + 1, 0, 1)[(...,) + (None,) * (image.ndim - 2)] if k else 1
        out = got if k == 0 else out * (1 - w) + got * w
    far = cv2.remap(outer, ((x + REACH) / outer_step).astype(np.float32), ((z + REACH) / outer_step).astype(np.float32), cv2.INTER_LINEAR)
    w = np.clip((np.maximum(np.abs(x), np.abs(z)) - NEAR + 2500) / 2400, 0, 1)[(...,) + (None,) * (image.ndim - 2)]
    return (out * (1 - w) + far * w).astype(np.float32)


def main():
    step = 20.0
    lon, lat = even(step)
    dem10, at10 = mosaic("dem_png", 14, BOX, "png", height_png, 0)            # 10m メッシュ（地形図の等高線から作られた、地震前の値）
    near = (LON0 - 3400 / KX, LAT0 - 3400 / KY, LON0 + 3400 / KX, LAT0 + 3400 / KY)
    dem5, at5 = mosaic("dem5a", 15, near, "txt", height_text, 0)
    dem1, at1 = mosaic("dem1a_png", 14, BOX, "png", height_png, 0)
    before, fine, up = sample(dem10, at10, lon, lat, 14), sample(dem5, at5, lon, lat, 15), model_uplift(lon, lat)
    inside = (np.abs(lon - LON0) * KX < 3300) & (np.abs(lat - LAT0) * KY < 3300)
    before = np.where(inside, fine, np.where(before > 0.3, before, np.nan))
    height, _ = fill(before, sample(dem1, at1, lon, lat, 14), up, step)
    far_step, far_lon, far_lat = 120.0, *even(120.0, REACH)
    far10, far_at = mosaic("dem_png", 11, around(REACH), "png", height_png, 0)
    far = sample(far10, far_at, far_lon, far_lat, 11)
    bed = warp(height, step, POINTS, False, np.where(far > 0.3, far, -20).astype(np.float32), far_step)
    write_grid("around.bin", bed, 0.1)
    np.save(os.path.join(CACHE, "around.npy"), bed)

    fine_step = 7.0
    lon, lat = even(fine_step)
    where = np.array([(BOX[3] - lat) / (BOX[3] - BOX[1]) * (height.shape[0] - 1), (lon - BOX[0]) / (BOX[2] - BOX[0]) * (height.shape[1] - 1)])
    before = map_coordinates(height, where, order=1, output=np.float32)
    after = before + map_coordinates(up, where, order=1, output=np.float32)
    photos = []
    for layer, gain in zip((BEFORE_PHOTO, AFTER_PHOTO), np.load(os.path.join(CACHE, "gains.npy"))):
        colour, seen = read(layer, 15, lon, lat, BOX)
        photos += [level(colour, before, fine_step, SUN[layer], measure(colour, seen, before, fine_step, SUN[layer])) * gain, seen]
    edge = (np.maximum(np.abs(lon - LON0) * KX, np.abs(lat - LAT0) * KY) > NEAR - 4000) & (before > 1)
    for name, ground in zip(("around-before", "around-after"), grounds(*photos, before, after, fine_step)):
        plain = np.broadcast_to(np.median(ground[edge], 0).astype(np.float32), (3, 3, 3)).copy()
        save(name, warp(ground.astype(np.float32), fine_step, PIXELS, True, plain), 74)


if __name__ == "__main__":
    main()
