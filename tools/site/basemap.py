"""地図の線と面と地名（map.json）。画面では、陸に貼る写真をこの地図に切り替える。

  python3 -I tools/site/basemap.py fetch   … Overture Maps を読んで控えに置く（最初の1回。30秒ほど）
  python3 -I tools/site/basemap.py make    … map.json を作る（core_shape.py shape のあとに動かす）
道・水・土地の使い方・建物は Overture Maps（© OpenStreetMap contributors ほか、ODbL）。
港の芯の岸の線だけは、3D の岸とずれないように測量（VIRTUAL SHIZUOKA）から作った線を使う。
"""
import html, pickle, re, sys, os, urllib.parse
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *
import shapely
from shapely.geometry import LineString, Point, box
from shapely.ops import linemerge, substring, unary_union

OVERTURE = "https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com/"
RELEASE = "release/2026-12-16.0/"
STORE = os.path.join(CACHE, "overture/")
R = 4096.0  # 範囲は、原点から東西南北に 4096 m
CORE = 819.2  # 港の芯（写真と同じ範囲）
AREA = (137.860, 34.628, 137.951, 34.703)  # R を覆う経緯度（西・南・東・北）
COMMON = ["id", "names", "subtype", "class", "sources", "geometry", "bbox"]
TYPES = {
    "segment": ("transportation", COMMON + ["road_flags", "routes"]),
    "water": ("base", COMMON),
    "land": ("base", COMMON),
    "land_use": ("base", COMMON),
    "infrastructure": ("base", COMMON),
    "building": ("buildings", COMMON),
    "division": ("divisions", ["id", "names", "subtype", "sources", "geometry", "bbox"]),
    "place": ("places", ["id", "names", "sources", "addresses", "confidence", "geometry", "bbox"]),
}


# ---- 取得 ----
class Remote(io.RawIOBase):
    """S3 のファイルを、要る所だけ範囲読みする"""

    def __init__(self, key, size):
        self.url, self.size, self.pos = OVERTURE + urllib.parse.quote(key), size, 0

    def readable(self):
        return True

    def seekable(self):
        return True

    def tell(self):
        return self.pos

    def seek(self, offset, whence=0):
        self.pos = (0, self.pos, self.size)[whence] + offset
        return self.pos

    def readinto(self, buf):
        n = min(len(buf), self.size - self.pos)
        if n <= 0:
            return 0
        req = urllib.request.Request(self.url, headers={"Range": f"bytes={self.pos}-{self.pos + n - 1}"})
        for t in range(5):
            try:
                data = urllib.request.urlopen(req, timeout=60).read()
                break
            except Exception:
                if t == 4:
                    raise
                time.sleep(1 + t)
        buf[:len(data)] = data
        self.pos += len(data)
        return len(data)


def read_overture(typ):
    """範囲に重なる行だけを読む。統計（bbox の最小・最大）で、関係のない塊は読み飛ばす"""
    import pyarrow.compute as pc
    import pyarrow.parquet as pq
    theme, cols = TYPES[typ]
    west, south, east, north = AREA
    query = urllib.parse.urlencode({"list-type": "2", "prefix": f"{RELEASE}theme={theme}/type={typ}/"})
    listing = urllib.request.urlopen(f"{OVERTURE}?{query}", timeout=60).read().decode()
    files = [(html.unescape(k), int(s)) for k, s in re.findall(r"<Contents><Key>(.*?)</Key>.*?<Size>(\d+)</Size>", listing)]

    def one(f):
        pf = pq.ParquetFile(io.BufferedReader(Remote(*f), 1 << 16))
        md = pf.metadata
        ix = {md.schema.column(i).path: i for i in range(md.num_columns)}
        stat = lambda g, c: md.row_group(g).column(ix["bbox." + c]).statistics
        groups = [g for g in range(md.num_row_groups)
                  if stat(g, "xmin").min < east and stat(g, "xmax").max > west and stat(g, "ymin").min < north and stat(g, "ymax").max > south]
        if not groups:
            return []
        t = pf.read_row_groups(groups, columns=cols)
        b = t["bbox"].combine_chunks()
        near = pc.and_(pc.and_(pc.less(b.field("xmin"), east), pc.greater(b.field("xmax"), west)),
                       pc.and_(pc.less(b.field("ymin"), north), pc.greater(b.field("ymax"), south)))
        return t.filter(near).to_pylist()

    clip, rows = box(west - 0.02, south - 0.02, east + 0.02, north + 0.02), []
    with ThreadPoolExecutor(24) as ex:
        for part in ex.map(one, files):
            rows += part
    out = []
    for r in rows:
        g = shapely.from_wkb(r.pop("geometry"))
        b = r.pop("bbox")
        if b["xmax"] - b["xmin"] > 0.04 or b["ymax"] - b["ymin"] > 0.04:  # 海や本州のような大きい形は、先に切る
            g = shapely.make_valid(g).intersection(clip)
        r["name"] = (r.pop("names") or {}).get("primary")
        r["sources"] = [[s["dataset"], s.get("license"), s.get("record_id")] for s in r["sources"]]
        out.append({**r, "wkb": g.wkb_hex})
    return out


def fetch(types):
    os.makedirs(STORE, exist_ok=True)
    for typ in types or TYPES:
        t = time.time()
        rows = read_overture(typ)
        with open(STORE + typ + ".json", "w") as f:
            json.dump(rows, f, ensure_ascii=False, default=str)
        print(typ, len(rows), "行", round(time.time() - t, 1), "秒", flush=True)


# ---- 場面の座標へ ----
def rows(typ):
    """控えを読み、形を場面の座標（m）に直して返す"""
    from pyproj import Transformer
    if not hasattr(rows, "to"):
        rows.to = Transformer.from_crs(4326, EPSG, always_xy=True)

    def scene(c):
        e, n = rows.to.transform(c[:, 0], c[:, 1])
        return np.stack([np.asarray(e) - E0, N0 - np.asarray(n)], 1)
    out = json.load(open(STORE + typ + ".json"))
    for r in out:
        g = shapely.transform(shapely.from_wkb(r.pop("wkb")), scene)
        r["g"] = g if g.is_valid else shapely.make_valid(g)
    return out


FRAME = box(-R, -R, R, R)
parts = lambda g, t: [p for p in (g.geoms if hasattr(g, "geoms") else [g]) if p.geom_type == t and not p.is_empty]


def merge_areas(gs, close=0.0, tol=0.5, least=40.0):
    """重なりとすき間（close m まで）をならして1つにまとめ、点を間引く。least m² 未満のかけらと穴は捨てる"""
    gs = [g for g in gs if g.area > 0]
    if not gs:
        return []
    u = unary_union([g.buffer(close, join_style="mitre") for g in gs]).buffer(-close, join_style="mitre") if close else unary_union(gs)
    out = []
    for p in parts(shapely.make_valid(shapely.make_valid(u).intersection(FRAME).simplify(tol)), "Polygon"):
        if p.area >= least:
            out.append(shapely.Polygon(p.exterior, [h for h in p.interiors if shapely.Polygon(h).area >= least]))
    return out


def flat(coords):
    """点の並び → 0.1m 単位の整数。はじめの点はそのまま、2つ目からは前の点との差。同じ点は除く"""
    q = np.round(np.asarray(coords)[:, :2] * 10).astype(int)
    keep = np.r_[True, np.any(np.diff(q, axis=0) != 0, axis=1)]
    q = q[keep]
    return np.concatenate([q[:1], np.diff(q, axis=0)]).ravel().tolist()


def rings(polys):
    """面 → 輪の並び。外側と穴を区別せず並べる（塗るときは evenodd）。閉じる点は省く"""
    out = []
    for p in polys:
        for r in (p.exterior, *p.interiors):
            f = flat(np.asarray(r.coords)[:-1])
            if len(f) >= 6:
                out.append(f)
    return out


def join(lines, tol):
    """端のつながる線を1本にまとめ、点を間引く"""
    ls = [q for g in lines for q in parts(g.intersection(FRAME), "LineString") if q.length > 0.5]
    if not ls:
        return []
    m = linemerge(ls) if len(ls) > 1 else ls[0]
    return [q.simplify(tol) for q in parts(m, "LineString")]


def flats(lines):
    out = [flat(q.coords) for q in lines]
    return [f for f in out if len(f) >= 4]


# ---- 道 ----
ROADS = {"trunk": "trunk", "primary": "primary", "secondary": "secondary", "tertiary": "tertiary", "unclassified": "minor", "residential": "street",
         "living_street": "street", "service": "service", "track": "track", "cycleway": "cycle", "path": "path", "footway": "path", "steps": "path", "pedestrian": "path"}


def split_bridge(r):
    """道の線を、橋の部分とそれ以外に分ける。between は線の長さに対する割合"""
    spans = [f["between"] or [0, 1] for f in r.get("road_flags") or [] if "is_bridge" in f["values"]]
    g, on, off, at = r["g"], [], [], 0.0
    for a, b in sorted(spans):
        if a > at:
            off.append(substring(g, at, a, normalized=True))
        on.append(substring(g, max(a, at), b, normalized=True))
        at = max(at, b)
    if at < 1:
        off.append(substring(g, at, 1, normalized=True))
    return [q for q in on if q.length > 0.5], [q for q in off if q.length > 0.5]


def roads(segments):
    plain, bridge = {}, {}
    for r in segments:
        kind = ROADS.get(r["class"]) if r["subtype"] == "road" else None
        if not kind:
            continue
        on, off = split_bridge(r)
        plain.setdefault(kind, []).extend(off)
        bridge.setdefault(kind, []).extend(on)
    order = list(dict.fromkeys(ROADS.values()))
    pack = lambda d: {k: v for k in order if (v := flats(join(d.get(k, []), 0.5)))}
    return pack(plain), pack(bridge)


# ---- 建物 ----
def boxes(polys, fit=0.93):
    """長方形とみなせる建物は [中心 x・z、幅、奥行、向き（度）]、ほかは輪郭で持つ。並びは近い順（差が小さくなり縮む）"""
    rect, other = [], []
    for p in polys:
        m = shapely.minimum_rotated_rectangle(p)
        if m.geom_type != "Polygon" or p.area / max(m.area, 1e-6) < (0.97 if p.centroid.distance(Point(0, 0)) < 1200 else fit):
            other.append(p)
            continue
        c = np.asarray(m.exterior.coords)[:4]
        u, v = c[1] - c[0], c[2] - c[1]
        a = math.degrees(math.atan2(u[1], u[0])) % 180
        w, d = np.hypot(*u), np.hypot(*v)
        if a >= 90:
            a, w, d = a - 90, d, w
        k = math.sqrt(p.area / m.area)  # 角の欠けた建物を大きく見せないよう、面積をそろえる
        o = c.mean(0)
        rect.append((o[0], o[1], w * k, d * k, a))
    rect.sort(key=lambda b: (b[1] // 96, b[0]))
    q = np.round(np.array(rect) * [10, 10, 10, 10, 1]).astype(int)
    q[:, :2] = np.diff(q[:, :2], axis=0, prepend=np.zeros((1, 2), int))
    return q.ravel().tolist(), rings([s for p in other for s in parts(p.simplify(0.4), "Polygon")])


# ---- 地名 ----
# 文字を並べる長さは、描く側（basemap.ts の TYPE）の字の大きさから決めた。1文字あたり、広い範囲の図で道 66m・川 130m、芯の図でその 1/5。
# 余裕を 1.18 倍みて、その長さの間がいちばんまっすぐな所に置く
WIDE = box(-R + 300, -R + 300, R - 300, R - 300)  # 文字が範囲の端で切れない所


def along(lines, length, gap, bend, inside, water=None):
    """線の上で、文字を置けるほどまっすぐな所を選ぶ。[(x, z, 向き（度）, まっすぐな長さ)]。向きは東が 0、南回りが正。
    water を渡すと、流れの真ん中に寄せる"""
    spots = []
    for q in lines:
        for s in np.arange(length / 2, q.length - length / 2 + 1e-6, 20.0):
            w = np.array([q.interpolate(t).coords[0] for t in np.linspace(s - length / 2, s + length / 2, 9)])
            d = w[-1] - w[0]
            n = np.array([-d[1], d[0]]) / max(np.hypot(*d), 1e-6)
            off = (w - w[0]) @ n
            c = w[4] * 0.5 + w[[0, -1]].mean(0) * 0.5
            if np.hypot(*d) < length * 0.9 or not inside.contains(Point(c)):
                continue
            a = math.degrees(math.atan2(d[1], d[0]))
            dev, room = float(np.ptp(off)), 0.0
            if dev >= bend:
                continue
            if water is not None:
                across = LineString([c - n * 250, c + n * 250]).intersection(water)
                here = min(parts(across, "LineString"), key=lambda q: q.distance(Point(c)), default=None)
                if here is None or here.distance(Point(c)) > 5:
                    continue
                c, room = np.asarray(here.interpolate(0.5, normalized=True).coords[0]), min(here.length, 160.0)
            # まっすぐで、流れが広く、港に近い所から選ぶ
            spots.append((dev + 0.004 * math.hypot(*c) - 0.12 * room, float(c[0]), float(c[1]), (a + 90) % 180 - 90))
    out = []
    for _, x, z, a in sorted(spots):
        if all(math.hypot(x - o[0], z - o[1]) > gap for o in out):
            out.append((x, z, a, length))
    return out


def label(kind, name, x, z, rank, angle=0.0, span=0.0, **more):
    """地名1つ。x・z は m。angle は文字の向き（度、時計回り）、span は文字を並べてよい長さ（m。0 は決まりなし）"""
    return dict(kind=kind, name=name, x=round(x), z=round(z), rank=rank, **(dict(angle=round(angle), span=round(span)) if span else {}), **more)


# 施設と公園。近くに建つ建物（または面）に合わせ、2021年の空中写真でその形の物が写っていることを1つずつ確かめた。
# 店・会社の名前は、入れ替わりが早く、業務にも要らないので使わない
CHECKED = {
    "渚の交流館": ("facility", 1), "磐田市役所 福田支所": ("facility", 2), "福田中央交流センター": ("facility", 4),
    "福田小学校": ("facility", 3), "浅羽南小学校": ("facility", 3), "磐田市役所福田中学校": ("facility", 3),
    "はまぼう公園": ("park", 2), "湊東地区命山（湊命山）": ("park", 3),
}
SHORT = {"磐田市役所福田中学校": "福田中学校", "磐田市役所 福田支所": "磐田市役所福田支所", "湊東地区命山（湊命山）": "湊命山"}


def labels(segments, water, wet, buildings):
    out = [
        label("sea", "遠州灘", 300, 2300, 1), label("sea", "遠州灘", -380, 620, 1),  # 広い範囲用と、芯用。描く側は、先に置けた方だけを使う
        label("facility", "福田漁港", 60, -210, 1, sign="port"),
    ]
    core = box(-CORE + 90, -CORE + 90, CORE - 90, CORE - 90)
    port = box(-565, -640, 560, 640)  # 港の中を通る線は、川の名前を出さない
    # 川：名前の付いた線が、水の面の上を通っている所だけ
    wet = shapely.make_valid(wet.simplify(4))  # 名前の置き場所を決めるだけなので、粗い形で足りる
    near = wet.buffer(60)
    names = {}
    for r in water:
        if r["name"] and r["class"] == "river":
            names.setdefault(r["name"], []).append(r["g"])
    for name, gs in names.items():
        lines = [q for q in join(gs, 0.5)]
        on = sum(q.intersection(wet).length for q in lines) / max(sum(q.length for q in lines), 1)
        if on < 0.5:
            print("  使わない川の名前（水の面と合わない）", name, round(on, 2))
            continue
        big = name in ("太田川", "彷僧川")
        for i, (x, z, a, s) in enumerate(along(lines, len(name) * 155, 2400, 60, WIDE.difference(port), wet)):
            out.append(label("river", name, x, z, 1 if big and i == 0 else 2, a, s))
        if name in ("太田川", "前川"):  # 芯の範囲を流れる川
            for x, z, a, s in along(lines, len(name) * 31, 900, 14, core.difference(port), wet):
                out.append(label("river", name, x, z, 1 if big else 2, a, s))
    # 道：国道と県道。番号の印のために ref と net も持つ
    names = {}
    for r in segments:
        if r["name"] and r["class"] in ("trunk", "primary", "secondary", "cycleway"):
            q = next((q for q in r.get("routes") or [] if q.get("ref")), None)
            e = names.setdefault(r["name"], dict(g=[], ref=None))
            e["g"].append(r["g"])
            if q:
                e.update(ref=q["ref"], net="national" if q["network"] == "JP:national" else "pref")
    for name, e in names.items():
        more = dict(ref=e["ref"], net=e["net"]) if e["ref"] else {}
        top = 1 if more.get("net") == "national" else 2
        lines = join([g.difference(near) for g in e["g"]], 0.5)  # 川の上は、橋の名前のために空ける
        for x, z, a, s in along(lines, len(name) * 78, 1900, 40, WIDE):
            out.append(label("road", name, x, z, top, a, s, **more))
        for x, z, a, s in along(lines, len(name) * 15.6, 600, 8, core):
            out.append(label("road", name, x, z, top, a, s, **more))
    # 橋：名前の付いた橋の面。向きは長い辺に合わせる
    for r in rows("infrastructure"):
        if r["class"] == "bridge" and r["name"] and r["g"].geom_type == "Polygon" and FRAME.contains(r["g"].centroid):
            m = np.asarray(shapely.minimum_rotated_rectangle(r["g"]).exterior.coords)
            u = max((m[1] - m[0], m[2] - m[1]), key=lambda d: np.hypot(*d))
            a = (math.degrees(math.atan2(u[1], u[0])) + 90) % 180 - 90
            out.append(label("bridge", r["name"], r["g"].centroid.x, r["g"].centroid.y, 3, a, float(np.hypot(*u))))
    # 公園・工場・球場：名前の付いた面の中ほど
    for r in rows("land_use"):
        kind = {"park": "park", "pitch": "park", "industrial": "facility"}.get(r["class"])
        if kind and r["name"] and FRAME.contains(r["g"].centroid):
            p = r["g"].representative_point() if not r["g"].contains(r["g"].centroid) else r["g"].centroid
            out.append(label(kind, r["name"], p.x, p.y, 2 if r["g"].area > 30000 else 4))
    # 施設：Overture の places の点を、いちばん近い建物の中ほどに寄せる
    places = rows("place")
    tree = shapely.STRtree(buildings)
    for r in places:
        if r["name"] in CHECKED:
            kind, rank = CHECKED[r["name"]]
            g = r["g"]
            if kind == "facility":
                near = [buildings[i] for i in tree.query(g.buffer(45)) if buildings[i].area > 200 and buildings[i].distance(g) < 45]
                if near:
                    g = min(near, key=lambda b: b.distance(r["g"])).centroid
            name = SHORT.get(r["name"], r["name"])
            mark = "school" if "学校" in name else "office" if "支所" in name else None
            out.append(label(kind, name, g.x, g.y, rank, **(dict(sign=mark) if mark else {})))
    # 地区の名前：OpenStreetMap の点のうち、1.5km 以内に、その地区の番地を住所に持つ場所（別の出典）があるものだけ
    addr = [(p["g"], " ".join(f"{a.get('freeform') or ''}" for a in p["addresses"] or [])) for p in places if p["sources"][0][0] != "OpenStreetMap"]
    for r in rows("division"):
        g = r["g"]
        if not r["name"] or not FRAME.contains(g):
            continue
        proof = sum(1 for q, a in addr if q.distance(g) < 1500 and re.search(re.escape(r["name"]) + r"\s*[0-9０-９]", a))
        if proof:
            out.append(label("place", r["name"], g.x, g.y, 1 if r["name"] in ("福田", "豊浜", "湊") else 2 if proof > 3 else 3))
        else:
            print("  使わない地区の名前（住所で確かめられない）", r["name"])
    # 同じ種類で同じ名前が近くに2つあるときは、先のもの（順位の高いもの）だけ
    keep = []
    for l in sorted(out, key=lambda l: (l["rank"], l["kind"], l["name"])):  # 並べ替えは、同じ順位どうしの順を変えない
        if not any(k["name"] == l["name"] and k["kind"] == l["kind"] and k.get("span") == l.get("span") and math.hypot(k["x"] - l["x"], k["z"] - l["z"]) < 200 for k in keep):
            keep.append(l)
    return keep


# ---- まとめ ----
def make():
    segments, water, land = rows("segment"), rows("water"), rows("land")
    use, infra, build = rows("land_use"), rows("infrastructure"), rows("building")
    pick = lambda src, *cls: [r["g"] for r in src if r["class"] in cls]
    core = box(-CORE, -CORE, CORE, CORE)

    # 水。芯の中は測量の岸、外は Overture の海と川。測量で水と出た陸の中の小さなくぼ地は、写真では畑や空き地なので数えない
    survey = unary_union([p.buffer(0) for p in pickle.load(open(os.path.join(CACHE, "work/shape.pkl"), "rb"))["polys"]])
    inside = unary_union([p for p in parts(core.difference(survey), "Polygon") if p.area > 2000])
    survey = core.difference(inside)
    outer = unary_union([g for r in water if (g := r["g"]).area > 0 and r["class"] in ("ocean", "river", "canal", "water")])
    wet = shapely.make_valid(outer.intersection(FRAME).difference(core).simplify(0.8).union(inside.simplify(0.5)))
    pond = pick(water, "pond", "swimming_pool")
    wet_near = shapely.buffer(wet, 3)
    river, stream = [], []
    for r in water:
        if r["g"].geom_type.endswith("LineString"):
            q = r["g"].difference(wet_near)
            (river if r["class"] in ("river", "canal") else stream).append(q)

    # 砂浜。河口の西の浜は Overture に面が無いので、2021年の写真で、堤防の道の内側の縁をたどった
    osm_wet = unary_union(pick(water, "ocean", "river"))
    bank = [(-1212, -38), (-1116, -58), (-1036, -76), (-980, -88), (-948, -108), (-924, -136), (-914, -172), (-914, -212), (-918, -235), (-905, -256)]
    spit = shapely.Polygon([*bank, (-620, -256), (-620, -60), (-500, -30), (-415, 60), (-395, 260), (-1212, 260)])
    # その西は、松林と海岸線のあいだがすべて砂浜
    green = unary_union(pick(land, "forest", "wood", "scrub", "grassland") + [g for g in pick(use, "farmland", "grass", "park", "pitch") if g.area > 0])
    west = box(-R, -60, -1200, 900).difference(unary_union([outer, green.buffer(1)])).buffer(-14).buffer(14)
    dune = unary_union([p for p in parts(west, "Polygon") if p.distance(outer) < 5 and p.area > 20000] + [spit]).difference(core).difference(outer)
    # 芯の中は、写真で砂と分かる範囲の、Overture が海や川とした所（満ち引きと砂の動きで変わる所）
    shore = unary_union([box(520, -290, CORE, 60), box(-175, 205, -35, 330), box(-800, -CORE, -575, -390)])
    # 防波堤・導流堤・桟橋：海や川へ細く延びた陸。輪郭は測量、種類は Overture と、もとの陸との幅の違いで決める
    big = lambda g, least: unary_union([p for p in parts(g, "Polygon") if p.area > least])
    main = big(core.difference(osm_wet).buffer(-13).buffer(13), 20000).buffer(5.5)  # 5.5m は、丸めて欠けた岸壁の角の分
    walls = unary_union(pick(infra, "breakwater", "pier")).buffer(9)
    thin = [p for p in parts(survey.difference(survey.buffer(-11).buffer(11.5)), "Polygon") if p.area > 40]
    sandy = unary_union([survey.intersection(spit), survey.intersection(shore).intersection(osm_wet), *pick(land, "beach")])
    edge = core.exterior.buffer(12)  # 範囲の端では、細く延びた所を見分けられない
    natural = unary_union([spit, shore, edge, box(20, -700, 150, -600)])  # 最後は、前川の排水機場の前の岸（写真では草地）
    pier = unary_union([survey.intersection(walls).difference(main)] + [p for p in thin if p.intersection(natural).area < p.area * 0.5]).difference(spit)
    # 構造物どうしのすき間に残った小さな所も、構造物に入れる。もとの陸に接する所（岸の線のずれ）は入れない
    rest = [p for p in parts(survey.difference(unary_union([main, sandy, pier])), "Polygon")
            if p.area < 4000 and p.distance(pier) < 1 and p.boundary.intersection(main.buffer(0.5)).length < p.length * 0.2 and p.intersection(natural).area < p.area * 0.5]
    pier = unary_union([pier, *rest]).buffer(1.5).buffer(-1.5).intersection(survey)
    sand = [dune, sandy.difference(pier.buffer(0.5))]

    solid = lambda g: g.area > 0
    areas = {
        "farm": merge_areas([g for g in pick(use, "farmland") if solid(g)], 3, 1.0, 300),
        "grass": merge_areas(pick(use, "grass") + pick(land, "grassland"), 1, 0.8, 150),
        "scrub": merge_areas(pick(land, "scrub"), 1, 0.8, 150),
        "forest": merge_areas(pick(land, "forest", "wood"), 1.5, 0.8, 120),
        "sand": merge_areas(sand, 1, 0.6, 200),
        "industry": merge_areas(pick(use, "industrial"), 0, 0.8),
        "school": merge_areas(pick(use, "school"), 0, 0.8),
        "park": merge_areas(pick(use, "park"), 0, 0.6),
        "pitch": merge_areas(pick(use, "pitch"), 0, 0.5),
        "grave": merge_areas(pick(use, "grave_yard", "cemetery"), 0, 0.6),
        "solar": merge_areas(pick(infra, "plant", "generator"), 0, 0.8),
        "parking": merge_areas(pick(infra, "parking"), 0, 0.5),
        "pier": merge_areas([pier], 0, 0.4, 60),
    }
    b_all = [q for r in build for q in parts(r["g"], "Polygon") if FRAME.contains(q.centroid) and q.area >= 9]
    glass = {r["id"] for r in build if r["class"] == "greenhouse"}
    split = lambda g: [q for r in build if (r["id"] in glass) == g for q in parts(r["g"], "Polygon") if FRAME.contains(q.centroid) and q.area >= 9]
    house, green = boxes(split(False)), boxes(split(True))
    plain, bridge = roads(segments)
    rails = join([r["g"] for r in segments if r["subtype"] == "rail"], 0.8)
    power = join(pick(infra, "power_line"), 1.0)
    towers = np.array(sorted([(g.x, g.y) for g in pick(infra, "power_tower") if FRAME.contains(g)], key=lambda p: p[1]))
    named = labels(segments, water, wet, b_all)

    data = dict(
        unit=0.1, half=R, release=RELEASE.split("/")[1],
        areas={k: rings(v) for k, v in areas.items()},
        water=dict(open=rings(parts(wet, "Polygon")), pond=rings(merge_areas(pond, 0, 0.4, 15)),
                   river=flats(join(river, 0.8)), stream=flats(join(stream, 0.8))),
        hedges=flats(join(pick(infra, "hedge") + pick(land, "tree_row"), 0.6)),
        buildings=dict(boxes=house[0], shapes=house[1], glassBoxes=green[0], glassShapes=green[1]),
        roads=plain, bridges=bridge, rails=flats(rails),
        power=dict(lines=flats(power), towers=flat(towers)),
        labels=named,
        sources=credits(segments + water + land + use + infra + build),
        notes=[
            "道・水・土地の使い方・建物は Overture Maps（多くは OpenStreetMap）。現地の測量ではなく、位置は写真と1〜3mほどずれる所がある",
            "港の芯（±819.2m）の岸の線は、静岡県の点群（2021年・2025年）から作った線",
            "地名は、別の出典の住所か2021年の空中写真で位置を確かめたものだけ。海の名前は Overture の値（日本海）が誤りなので、遠州灘に直した",
            "道の太さは種類ごとに決めた値で、測った幅ではない",
        ],
    )
    text = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    with open(os.path.join(OUT, "map.json"), "w") as f:
        f.write(text + "\n")
    size = lambda v: len(json.dumps(v, ensure_ascii=False, separators=(",", ":")))
    for k in ("areas", "water", "hedges", "buildings", "roads", "bridges", "rails", "power", "labels"):
        print(f"  {k}: {size(data[k]) / 1e3:.0f} KB", {i: round(size(j) / 1e3) for i, j in data[k].items()} if isinstance(data[k], dict) else len(data[k]))
    raw = text.encode()
    print(f"map.json: {len(raw) / 1e6:.2f} MB、gzip で {len(zlib.compress(raw, 9)) / 1e3:.0f} KB、建物 {len(house[0]) // 5 + len(house[1]) + len(green[0]) // 5 + len(green[1])}、地名 {len(named)}")
    for l in named:
        print("   ", l)


def credits(all_rows):
    """使った行の出典と利用条件（重なりを除いて、多い順）"""
    count = {}
    for r in all_rows:
        for name, licence, _ in r["sources"]:
            count[(name, licence)] = count.get((name, licence), 0) + 1
    print("出典", count)
    out = [dict(name="Overture Maps Foundation", url="https://overturemaps.org/", licence="ODbL-1.0", note=RELEASE.split("/")[1]),
           dict(name="© OpenStreetMap contributors", url="https://www.openstreetmap.org/copyright", licence="ODbL-1.0")]
    if any("Microsoft" in n for n, _ in count):
        out.append(dict(name="Microsoft ML Buildings", url="https://github.com/microsoft/GlobalMLBuildingFootprints", licence="ODbL-1.0", note="建物の形の一部"))
    if any("zenodo.8174931" in n for n, _ in count):
        out.append(dict(name="doi:10.5281/zenodo.8174931", url="https://doi.org/10.5281/zenodo.8174931", licence=next(l for n, l in count if "zenodo" in n) or "", note="建物の形の一部"))
    out.append(dict(name="VIRTUAL SHIZUOKA（静岡県）", note="港の芯の岸の線。利用条件は site.json の sources と同じ"))
    return out


if __name__ == "__main__":
    dict(fetch=lambda: fetch(sys.argv[2:]), make=make)[sys.argv[1]]()
