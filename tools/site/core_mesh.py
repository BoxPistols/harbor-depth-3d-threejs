"""港の芯の陸の面（land.bin）と、岸壁・防波堤の縦の面（walls.bin）。core_shape.py shape のあとに動かす。

  python3 -I tools/site/core_mesh.py
境目の多角形を必ず辺に持つ三角形分割に、起伏の大きい所ほど点を足していく。平らな岸壁は少ない三角形、消波ブロックや砂丘は細かい三角形になる。
"""
import os, pickle, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *
import triangle
from matplotlib.tri import LinearTriInterpolator, Triangulation
from shapely.geometry import LineString, Point

WORK = os.path.join(CACHE, "work/")
BOTTOM = -12.0  # 岸壁の面の下の端（m）。測った海底より深い所まで下ろして隙間を作らない
EDGE = 819.2  # 写真の範囲に合わせて切る


def main():
    s = pickle.load(open(WORK + "shape.pkl", "rb"))
    from shapely.geometry import box
    polys = []
    for p in s["polys"]:
        g = p.intersection(box(-EDGE, -EDGE, EDGE, EDGE))
        polys += [q for q in (g.geoms if g.geom_type != "Polygon" else [g]) if q.geom_type == "Polygon" and q.area > 60]
    top = s["top"]
    at = lambda x, z: top[np.clip(((np.asarray(z) + HALF) * 2).astype(int), 0, top.shape[0] - 1), np.clip(((np.asarray(x) + HALF) * 2).astype(int), 0, top.shape[1] - 1)]

    # 輪郭の点。長い辺は 12m ごとに分ける（写真と高さが間のびしないように）
    pts, segs, holes = [], [], []
    for p in polys:
        for ring in (p.exterior, *p.interiors):
            r = np.asarray(LineString(ring.coords).segmentize(12).coords)[:-1]
            n0 = len(pts)
            pts += r.tolist()
            segs += [[n0 + i, n0 + (i + 1) % len(r)] for i in range(len(r))]
        holes += [list(__import__("shapely").geometry.Polygon(i).representative_point().coords[0]) for i in p.interiors]
    # 多角形どうしのすき間（海）は、外側として消えるように、海の代表の点を穴として渡す
    from shapely.ops import unary_union
    land = unary_union(polys)
    sea = box(-EDGE - 1, -EDGE - 1, EDGE + 1, EDGE + 1).difference(land)
    holes = [list(g.representative_point().coords[0]) for g in (sea.geoms if sea.geom_type == "MultiPolygon" else [sea]) if g.area > 0.5]
    border = np.array(pts)
    nb = len(border)

    import shapely
    gx, gz = np.meshgrid(np.arange(-EDGE + 1, EDGE, 2), np.arange(-EDGE + 1, EDGE, 2))
    inside = shapely.contains_xy(land.buffer(-1.2), gx, gz)
    qx, qz = gx[inside], gz[inside]
    qh = at(qx, qz)
    start = (np.abs((qx + EDGE) % 48 - 25) < 1.1) & (np.abs((qz + EDGE) % 48 - 25) < 1.1)
    inner = np.stack([qx[start], qz[start]], 1)
    for it, (block, err) in enumerate([(32, .8), (24, .6), (16, .45), (12, .35), (8, .3), (6, .26), (5, .24), (4, .22), (4, .2)]):
        t = triangle.triangulate(dict(vertices=np.vstack([border, inner]), segments=segs, holes=holes), "pQ")
        v, f = t["vertices"], t["triangles"]
        h = edge_height(v, nb, at, border, segs)
        got = np.ma.filled(LinearTriInterpolator(Triangulation(v[:, 0], v[:, 1], f), h)(qx, qz), np.nan)
        e = np.abs(np.nan_to_num(got - qh))
        key = ((qx + EDGE) // block).astype(int) * 100000 + ((qz + EDGE) // block).astype(int)
        o = np.lexsort((-e, key))
        first = np.r_[True, key[o][1:] != key[o][:-1]]
        pick = o[first][e[o[first]] > err]
        print(it, "頂点", len(v), "三角形", len(f), "ずれの平均", e.mean().round(3), "足す", len(pick), flush=True)
        if it == 8:
            break
        inner = np.unique(np.vstack([inner, np.stack([qx[pick], qz[pick]], 1)]), axis=0)
    # x, z は 5cm、y は 1cm 単位
    write_land(v, h, f)
    # 縦の面：縁の高さが 0.45m より高い辺（岸壁・防波堤）だけ。砂浜は海底の面とつなげる
    quads = []
    for a, b in segs:
        if max(abs(border[a][0]), abs(border[b][0]), abs(border[a][1]), abs(border[b][1])) > EDGE - 0.1 and (abs(border[a][0] - border[b][0]) < 0.01 or abs(border[a][1] - border[b][1]) < 0.01):
            continue  # 範囲の端の切り口
        if max(h[a], h[b]) > 0.45:
            quads.append([border[a][0] * 20, border[a][1] * 20, h[a] * 100, border[b][0] * 20, border[b][1] * 20, h[b] * 100])
    q = np.round(quads).astype("<i2")
    write_bin("walls.bin", q)
    update_site(walls=dict(file="walls.bin", count=len(q)))
    pickle.dump(dict(v=v, h=h, f=f, walls=q), open(WORK + "mesh.pkl", "wb"))


def edge_height(v, nb, at, border, segs):
    """頂点の高さ。輪郭の点は、1.2m 内側の高さを使う（縁の点が水面や法面の途中を拾わないように）"""
    h = at(v[:, 0], v[:, 1]).astype(float)
    nx = np.zeros((nb, 2))
    for a, b in segs:
        d = border[b] - border[a]
        n = np.array([-d[1], d[0]]) / max(np.hypot(*d), 1e-6)
        nx[a] += n
        nx[b] += n
    nx /= np.maximum(np.hypot(nx[:, 0], nx[:, 1]), 1e-6)[:, None]
    ins = np.stack([at(border[:, 0] + nx[:, 0] * k, border[:, 1] + nx[:, 1] * k) for k in (-1.2, 1.2)])
    # 内側がどちらかは輪郭の向きによるので、延ばした高さでなく実際の高さに近い方（＝陸側）を選ぶ
    h[:nb] = np.where(np.abs(ins[0] - h[:nb]) > np.abs(ins[1] - h[:nb]), ins[0], ins[1])
    return np.maximum(h, 0.02)


def write_land(v, h, f):
    # 近い頂点が続くように並べ替えると、差分が小さくなってよく縮む
    o = np.lexsort((v[:, 0], (v[:, 1] // 20)))
    r = np.empty(len(o), int)
    r[o] = np.arange(len(o))
    p = np.round(np.stack([v[o, 0] * 20, h[o] * 100, v[o, 1] * 20], 1)).astype(np.int32)
    t = r[f]
    # 上から見て反時計回り（法線が上を向く）にそろえる
    a, b, c = v[f[:, 0]], v[f[:, 1]], v[f[:, 2]]
    cw = (b[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (b[:, 1] - a[:, 1]) * (c[:, 0] - a[:, 0]) > 0
    t[cw] = t[cw][:, ::-1]
    t = np.take_along_axis(t, (np.argmin(t, 1)[:, None] + np.arange(3)) % 3, 1)
    t = t[np.lexsort((t[:, 1], t[:, 0]))]
    dv = np.diff(p, axis=0, prepend=np.zeros((1, 3), int)).astype("<i2")
    di = np.diff(t.ravel(), prepend=0).astype("<i4")
    write_bin("land.bin", dv.T.tobytes() + di.tobytes())
    update_site(land=dict(file="land.bin", vertices=len(p), triangles=len(t)))


if __name__ == "__main__":
    main()
