"""海面の場：岸までの距離と、外海への開き。波の寄せ方と、港の中の静かさを決めるのに使う（見た目のため）。

  python3 -I tools/noto/sea.py   （先に terrain.py と around.py を動かしておく）
sea.bin      8m 格子・±1920m。RGBA8：岸までの距離（0.5m 刻み、128 が岸）・開き・水の透けを描く範囲・砕波
sea-far.bin  32m 格子・±8192m。RG8：岸までの距離（8m 刻み）・開き
どちらも地震前の地形で求める。地震のあいだに動く水ぎわは、ブラウザがその場の深さと傾きから求める。
"""
import sys
import cv2
from scipy.ndimage import distance_transform_edt, gaussian_filter
sys.path.insert(0, __file__.rsplit("/", 1)[0])
from around import CORE, POINTS, REACH, SPAN
from tiles import *

NEAR, FAR = (480, 8.0), (512, 32.0)


def heights(n, step):
    """中心から ±n×step/2 の、升の中心の高さ（芯は升の中のいちばん高い所。細い防波堤を残すため）"""
    c = (np.arange(n) + 0.5) * step - n * step / 2
    x, z = np.meshgrid(c, c)
    bed = np.load(os.path.join(CACHE, "around.npy"))
    at = lambda v: ((np.arcsinh(v / CORE) / SPAN + 1) / 2 * (POINTS - 1)).astype(np.float32)
    out = cv2.remap(bed, at(x), at(z), cv2.INTER_LINEAR)
    if n * step / 2 > 1941:
        return out, x, z
    core = cv2.dilate(np.load(os.path.join(CACHE, "core.npz"))["height"], np.ones((3, 3), np.uint8))
    return cv2.remap(core, ((x / WIDTH + 0.5) * (COLS - 1)).astype(np.float32), ((z / HEIGHT + 0.5) * (ROWS - 1)).astype(np.float32), cv2.INTER_LINEAR), x, z


def shore(land, step):
    return (distance_transform_edt(~land) - distance_transform_edt(land)) * step


def main():
    n, step = NEAR
    height, x, z = heights(n, step)
    wide, _, _ = heights(*FAR)
    land = height > 0.2
    far_land = wide > 0.3
    # 開き：沖の側（南から北西まで）の向きのうち、1.4km 先まで陸に当たらない向きの割合
    count, turns = np.zeros(land.shape, np.float32), np.radians(np.arange(180, 350, 8))
    for a in turns:
        clear = ~land
        for r in np.concatenate([np.arange(8, 240, 8), np.arange(240, 1400, 24)]):
            px, pz = x + np.sin(a) * r, z - np.cos(a) * r
            i, j = ((px / step) + n / 2).astype(int), ((pz / step) + n / 2).astype(int)
            inside = (i >= 0) & (i < n) & (j >= 0) & (j < n)
            hit = np.zeros_like(clear)
            hit[inside] = land[j[inside], i[inside]]
            clear &= ~hit
        count += clear
    wet = (~land).astype(np.float32)
    opened = np.clip((count / len(turns) - 0.1) / 0.3, 0, 1)
    opened = gaussian_filter(opened * wet, 1.2) / np.maximum(gaussian_filter(wet, 1.2), 0.05)
    edge = np.clip((n * step / 2 - np.maximum(np.abs(x), np.abs(z))) / 320, 0, 1)
    surf = opened * np.clip((height + 2.6) / 2.1, 0, 1) * wet
    near = np.stack([np.clip(np.round(128 + shore(land, step) / 0.5), 0, 255), opened * 255, edge * 255, surf * 255], -1).round().astype(np.uint8)
    far = np.stack([np.clip(np.round(128 + shore(far_land, FAR[1]) / 8), 0, 255), (~far_land) * 255.0], -1).round().astype(np.uint8)
    for name, data in (("sea.bin", near), ("sea-far.bin", far)):
        c = zlib.compressobj(9, zlib.DEFLATED, -15)
        packed = c.compress(data.tobytes()) + c.flush()
        with open(os.path.join(OUT, name), "wb") as f:
            f.write(packed)
        print(f"{name}: {len(packed) / 1024:.0f} KB")
    Image.fromarray(near[..., 1]).save(os.path.join(CACHE, "open.png"))


if __name__ == "__main__":
    main()
