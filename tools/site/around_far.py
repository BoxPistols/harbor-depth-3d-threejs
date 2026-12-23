"""遠く（4〜130km）の標高と色を、場面の座標の正方形3段に切り出して SITE_CACHE/around/far/ に置く。

標高：Copernicus DEM GLO-30。色：Sentinel-2 L2A の 2023年11月1日と3日（どちらも雲がほぼ無い日）。
どちらも COG なので、段に見合う縮小版だけを読む。使い方: python3 -I tools/site/around_far.py <dem|s2> <段 0..2>
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *
import rasterio
from rasterio.enums import Resampling
from rasterio.transform import from_origin
from rasterio.vrt import WarpedVRT

FAR = os.path.join(CACHE, "around/far/")
# 段ごとの (半径 m, 1画素 m)。近いほど細かく
LEVELS = [(12800, 10), (51200, 40), (135168, 128)]
GDAL = dict(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", CPL_VSIL_CURL_ALLOWED_EXTENSIONS=".tif", GDAL_HTTP_MAX_RETRY="5",
            GDAL_HTTP_RETRY_DELAY="1", GDAL_HTTP_TIMEOUT="20", GDAL_HTTP_CONNECTTIMEOUT="10", VSI_CACHE="TRUE", GDAL_CACHEMAX=256, CURL_CA_BUNDLE=os.environ.get("CURL_CA_BUNDLE", os.environ.get("SSL_CERT_FILE", "")))
DEM = "https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_N{:02d}_00_E{:03d}_00_DEM/Copernicus_DSM_COG_10_N{:02d}_00_E{:03d}_00_DEM.tif"
S2 = "https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs/{}/{}/{}/2023/11/{}/{}.tif"
# 西は1日、東は3日の軌道が写している。重なる所は3日を優先する
SCENES = {"3": ["S2A_53SQU_20231103_0_L2A", "S2A_53SQV_20231103_0_L2A", "S2A_54STD_20231103_0_L2A", "S2A_54STE_20231103_0_L2A",
                "S2A_54SUD_20231103_0_L2A", "S2A_54SUE_20231103_0_L2A", "S2A_54SVD_20231103_0_L2A", "S2A_54SVE_20231103_0_L2A"],
          "1": ["S2B_53SPU_20231101_0_L2A", "S2B_53SPV_20231101_0_L2A", "S2B_53SQU_20231101_0_L2A", "S2B_53SQV_20231101_0_L2A",
                "S2B_53SNU_20231101_0_L2A", "S2B_53SNV_20231101_0_L2A"]}


def grid(level):
    half, step = LEVELS[level]
    n = round(2 * half / step)
    return n, from_origin(E0 - half, N0 + half, step, step)


def read(url, level, how, nodata, overview=None):
    """1枚を場面の格子に合わせて読む。overview は読む縮小版の番号（0 が 1/2）。無い図郭は None"""
    n, tr = grid(level)
    try:
        src = rasterio.open("/vsicurl/" + url, **({} if overview is None else {"OVERVIEW_LEVEL": overview}))
    except rasterio.errors.RasterioIOError as ex:
        if "404" in str(ex) or "does not exist" in str(ex) or "403" in str(ex):
            print("無い:", url.split("/")[-2], url.split("/")[-1]); return None
        raise
    with src, WarpedVRT(src, crs=f"EPSG:{EPSG}", transform=tr, width=n, height=n, resampling=how, nodata=nodata, src_nodata=nodata) as v:
        return v.read(1)


if __name__ == "__main__":
    what, level = sys.argv[1], int(sys.argv[2])
    os.makedirs(FAR, exist_ok=True)
    start = time.time()
    n, _ = grid(level)
    with rasterio.Env(**GDAL):
        if what == "dem":
            out = np.full((n, n), np.nan, np.float32)
            tiles = [(la, lo) for la in (33, 34, 35) for lo in (136, 137, 138, 139)] if level == 2 else [(la, lo) for la in (34, 35) for lo in (137, 138)]
            with ThreadPoolExecutor(6) as ex:
                for a in ex.map(lambda t: read(DEM.format(*t, *t), level, Resampling.average if level else Resampling.bilinear, -9999, (None, None, 0)[level]), tiles):
                    if a is not None:
                        ok = a > -9000
                        out[ok] = a[ok]
            np.save(os.path.join(FAR, f"dem{level}.npy"), out)
            print("dem", level, out.shape, "写っている割合", np.isfinite(out).mean().round(3), "高さ", np.nanmin(out), np.nanmax(out), f"{time.time() - start:.0f} 秒")
        else:
            day = sys.argv[3]
            out = np.zeros((3, n, n), np.uint16)
            def one(job):
                scene, band, i = job
                t = scene.split("_")[1]
                return i, read(S2.format(t[:2].lstrip("0"), t[2], t[3:], scene, band), level, Resampling.average, 0, (None, 0, 2)[level])
            with ThreadPoolExecutor(8) as ex:
                for i, a in ex.map(one, [(s, b, i) for s in SCENES[day] for i, b in enumerate(("B04", "B03", "B02"))]):
                    if a is not None:
                        ok = (a > 0) & (out[i] == 0)
                        out[i][ok] = a[ok]
            np.save(os.path.join(FAR, f"s2_{day}_{level}.npy"), out)
            print("s2", day, level, out.shape, "写っている割合", (out[0] > 0).mean().round(3), f"{time.time() - start:.0f} 秒")
