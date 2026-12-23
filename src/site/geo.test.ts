import { describe, expect, it } from "vitest";
import { bearing, compassName, degMin, distanceText, fromTile, tilesOver, toLonLat, toScene, toTile } from "./geo";

/** public/data/sites/fukude/site.json の一次式 */
const GEO = { lon0: 137.905344463, lonX: 1.09105917132e-5, lonZ: 6.44099101103e-8, lat0: 34.665340887, latX: 5.32179308481e-8, latZ: -9.01474497244e-6 };

describe("座標の変換", () => {
  it("場面の座標 → 経緯度は、測地の変換（pyproj）と 0.4m 以内で合う", () => {
    // 平面直角座標8系 → JGD2011 を pyproj で計算した値
    const truth: [number, number, number, number][] = [
      [87.5, 192.5, 137.906311518, 34.663613314], [-700, -700, 137.897661383, 34.671616819], [815, -815, 137.914184885, 34.672734074], [300, 600, 137.90865607, 34.659951069],
    ];
    for (const [x, z, lon, lat] of truth) {
      const p = toLonLat(GEO, x, z), [bx, bz] = toScene(GEO, { lon, lat });
      expect(Math.hypot((p.lon - lon) * 91_700, (p.lat - lat) * 110_900)).toBeLessThan(0.4);
      expect(Math.hypot(bx - x, bz - z)).toBeLessThan(0.4);
    }
  });

  it("場面 → 経緯度 → 場面で元に戻る", () => {
    const [x, z] = toScene(GEO, toLonLat(GEO, 123.4, -567.8));
    expect(x).toBeCloseTo(123.4, 6);
    expect(z).toBeCloseTo(-567.8, 6);
  });

  it("タイルの番号は、ウェブメルカトル（EPSG:3857）の座標から求めた値と合い、逆にも戻る", () => {
    const truth = [[137.905344463, 34.665340887, 18, 231491.607275, 104131.55706], [-73.98, 40.75, 12, 1206.272, 1539.458804], [151.2, -33.86, 10, 942.08, 614.464321]];
    for (const [lon, lat, zoom, x, y] of truth) {
      const t = toTile({ lon, lat }, zoom);
      expect(t.x).toBeCloseTo(x, 5);
      expect(t.y).toBeCloseTo(y, 5);
    }
    const back = fromTile(231491.607275, 104131.55706, 18);
    expect(back.lon).toBeCloseTo(137.905344463, 7);
    expect(back.lat).toBeCloseTo(34.665340887, 7);
  });

  it("範囲を覆うタイルは、四つの角を含み、北西から並ぶ", () => {
    const tiles = tilesOver(GEO, [-820, -820, 820, 820], 16), has = (x: number, z: number) => {
      const t = toTile(toLonLat(GEO, x, z), 16);
      return tiles.some((q) => q.x === Math.floor(t.x) && q.y === Math.floor(t.y));
    };
    expect([has(-820, -820), has(820, -820), has(-820, 820), has(820, 820), has(0, 0)]).toEqual([true, true, true, true, true]);
    expect(tiles[0].x).toBeLessThan(tiles[1].x);
    expect(tiles[0].y).toBeLessThan(tiles.at(-1)!.y);
    expect(tilesOver(GEO, [0, 0, 1, 1], 16)).toHaveLength(1);
  });
});

describe("表記", () => {
  it("度と分。60分になるときは繰り上げ、分は2桁にそろえる", () => {
    expect(degMin(toLonLat(GEO, 0, 0))).toBe("34°39.9′N 137°54.3′E");
    expect(degMin({ lat: 34.99995, lon: -0.05 })).toBe("35°00.0′N 0°03.0′W");
    expect(degMin({ lat: -1.5, lon: 9.999 }, 3)).toBe("1°30.000′S 9°59.940′E");
  });

  it("方位は真北から測る（pyproj の値と 0.01 度以内）", () => {
    expect(bearing(GEO, [0, 0], [0, -500])).toBeCloseTo(359.6617, 2);
    expect(bearing(GEO, [0, 0], [500, 0])).toBeCloseTo(89.6618, 2);
    expect(bearing(GEO, [0, 0], [-250, 120])).toBeCloseTo(244.0208, 2);
  });

  it("16方位の名前は、境目と一周で切り替わる", () => {
    expect([0, 11.2, 11.3, 180, 225, 348.7, 348.8, 360].map(compassName)).toEqual(["北", "北", "北北東", "南", "南西", "北北西", "北", "北"]);
  });

  it("距離は m と海里を並べ、1km からは km にする", () => {
    expect(distanceText(312)).toBe("312m（0.17海里）");
    expect(distanceText(1852)).toBe("1.85km（1.00海里）");
    expect(distanceText(999.6)).toBe("1.00km（0.54海里）");
  });
});
