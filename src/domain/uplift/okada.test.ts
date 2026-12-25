import { describe, expect, it } from "vitest";
import { displacement, momentMagnitude, okada85 } from "./okada";
import { inflateRawSync } from "node:zlib";
import { readFileSync } from "node:fs";
import { AROUND, GRID, Kind, NOTO_FAULTS, applySoundings, aroundToScene, decodeGrid, emergedArea, lonLatAt, nowText, parseSoundingsCsv, photoText, sceneAt, sceneToAround, sectionOf, spotAt, toKm, upliftGrid, type Terrain } from "./noto";
import fixture from "./okada.fixture.json";

describe("okada85", () => {
  // Python版（cutde の三角形の転位と 1e-15 まで一致を確認済み）が出した値と照合する
  it.each(fixture.map((c, i) => [i, c] as const))("Python版と一致する（場合%i）", (_, c) => {
    c.pts.forEach(([e, n], k) => {
      const u = okada85(e, n, c.p);
      expect(u.e).toBeCloseTo(c.u[k][0], 8);
      expect(u.n).toBeCloseTo(c.u[k][1], 8);
      expect(u.z).toBeCloseTo(c.u[k][2], 8);
    });
  });

  it("逆断層の真上は隆起し、遠くでは変位がほぼ0", () => {
    const f = { depth: 5, strike: 0, dip: 45, length: 10, width: 6, rake: 90, slip: 1 };
    expect(okada85(-2, 0, f).z).toBeGreaterThan(0.1);
    expect(Math.abs(okada85(300, 300, f).z)).toBeLessThan(1e-3);
  });
});

describe("能登のモデル", () => {
  it("鹿磯漁港の付近で約4m隆起する（国土地理院の暫定値：輪島市西部で最大約4m）", () => {
    const { e, n } = toKm(136.727, 37.29);
    expect(displacement(e, n, NOTO_FAULTS).z).toBeCloseTo(4.01, 1);
  });

  it("規模はM7台後半", () => {
    expect(momentMagnitude(NOTO_FAULTS)).toBeGreaterThan(7.4);
    expect(momentMagnitude(NOTO_FAULTS)).toBeLessThan(7.9);
  });

  const tiny = (): Terrain => ({
    bbox: { west: 136.72, east: 136.73, south: 37.28, north: 37.29 }, cols: 3, rows: 3, widthM: 880, heightM: 1110,
    elevation: Float32Array.from([1, 2, 3, -0.5, -1, -2, -3, -4, -5]), kind: Uint8Array.from([0, 0, 0, 0, 0, 0, 0, 0, Kind.guess]),
  });

  it("隆起で海から陸になった面積を数える。すべり量を減らすと面積も減る", () => {
    const t = tiny(), up = upliftGrid(t);
    expect(up[4]).toBeGreaterThan(3);
    const cell = (880 / 2) * (1110 / 2);
    // 浅い所（-0.5〜-3m）は約4mの隆起で陸になる。-4m・-5m はならない
    expect(emergedArea(t, up) / cell).toBe(4);
    expect(emergedArea(t, up, 0.4) / cell).toBe(2);
    expect(emergedArea(t, up, 0)).toBe(0);
  });

  it("差分で書いた格子を戻し、点の数と長さが合わないデータは読まない", () => {
    // 値 [[5, 7, 6], [4, 9, -300]] の、横の差分をさらに縦に差分したもの。下位のバイト、上位のバイトの順に並ぶ
    const d = [5, 2, -1, -1, 3, -308], bytes = Uint8Array.from([...d.map((v) => v & 255), ...d.map((v) => (v >> 8) & 255)]);
    expect([...decodeGrid(bytes.buffer, 3, 2, 0.5)]).toEqual([2.5, 3.5, 3, 2, 4.5, -150]);
    expect(() => decodeGrid(bytes.buffer, 3, 3, 0.5)).toThrow(/長さが合いません/);
  });

  it("座標：経緯度と場面、まわりの画像の位置が、行って戻ると同じ", () => {
    const t = tiny(), p = lonLatAt(t, 123, -456), q = sceneAt(t, p.lon, p.lat);
    expect(q.x).toBeCloseTo(123, 6);
    expect(q.z).toBeCloseTo(-456, 6);
    expect(sceneAt(t, 136.73, 37.29)).toEqual({ x: expect.closeTo(440, 6), z: expect.closeTo(-555, 6) });   // 東と北の端
    expect(aroundToScene(sceneToAround(-3210))).toBeCloseTo(-3210, 6);
    expect(aroundToScene(1)).toBeCloseTo(AROUND.reach, 6);
  });

  it("写真の説明は、地震前と地震後だけ日付を出し、途中は計算と書く", () => {
    expect([0, 0.01, 0.99, 1].map((t) => photoText(t))).toEqual(["写真は地震前（2020年8〜10月）", "途中は計算でつないだ姿", "途中は計算でつないだ姿", "写真は地震後（2024年1月11日）"]);
    expect([0, 0.5, 1].map((t) => nowText(t))).toEqual(["地震前", "この時点", "地震後"]);
  });

  it("すべり量を変えたときは、実際に起きた姿ではないと書き、地震後と呼ばない", () => {
    expect([0, 0.5, 1].map((t) => photoText(t, 1.5))).toEqual(["写真は地震前（2020年8〜10月）", "すべり量150%の計算（実際に起きた姿ではない）", "すべり量150%の計算（実際に起きた姿ではない）"]);
    expect([0, 0.5, 1].map((t) => nowText(t, 0.55))).toEqual(["地震前", "この計算", "この計算"]);
  });

  it("地点と断面の高さを、格子の間も補間して読む", () => {
    const t = tiny(), up = Float32Array.from({ length: 9 }, () => 4), a = spotAt(t, up, -440, -555)!, b = spotAt(t, up, 440, 555)!;
    expect([a.before, b.before, spotAt(t, up, -220, -555)!.before]).toEqual([1, -5, 1.5]);
    expect(spotAt(t, up, 441, 0)).toBeNull();
    const line = sectionOf(t, up, a, b, 0.5);
    expect(line.at(0)).toEqual({ distance: 0, before: 1, after: 3, kind: Kind.before });
    expect(line.at(-1)).toEqual({ distance: expect.closeTo(Math.hypot(880, 1110), 6), before: -5, after: -3, kind: Kind.guess });
  });

  it("CSVの測深で海底を置き換え、陸ともとの地形は変えない", () => {
    const pts = parseSoundingsCsv("lon,lat,depth\n136.73,37.28,12\nbad\n136.72,37.28,\n136.72,37.29,-3");
    expect(pts).toEqual([{ lon: 136.73, lat: 37.28, z: -12 }, { lon: 136.72, lat: 37.29, z: -3 }]);
    const before = tiny(), { terrain: t, used } = applySoundings(before, [...pts, { lon: 140, lat: 40, z: -3 }], 100);
    expect(used).toEqual([pts[0]]); // 2つ目は周りがすべて陸、3つ目は範囲の外なので、海底を変えない
    expect(t.elevation[8]).toBeCloseTo(-12);
    expect(t.kind[8]).toBe(Kind.sounding);
    expect(t.elevation[0]).toBe(1); // 陸の点は測深で上書きしない
    expect(before.elevation[8]).toBe(-5);
  });
});

describe("公開しているデータ（public/data/noto）", () => {
  const { cols, rows } = GRID;
  const read = (name: string, scale: number) => {
    const raw = inflateRawSync(readFileSync(`public/data/noto/${name}`));
    return decodeGrid(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length) as ArrayBuffer, cols, rows, scale);
  };
  const elevation = read("bed.bin", 0.05), kind = Uint8Array.from(read("kind.bin", 1)), t: Terrain = { ...GRID, elevation, kind }, up = upliftGrid(t);
  const at = (lon: number, lat: number) => { const { x, z } = sceneAt(t, lon, lat); return spotAt(t, up, x, z)!; };

  it("地震前の漁港の中は海で、沖の海底は推定。岸壁と山は測量した陸", () => {
    expect(at(136.7281, 37.2919).before).toBeLessThan(-1);
    expect(at(136.71, 37.29)).toMatchObject({ kind: Kind.guess });
    expect(at(136.735, 37.3)).toMatchObject({ kind: Kind.before });
    expect(at(136.735, 37.3).before).toBeGreaterThan(20);
  });

  it("防波堤の輪郭は凸で漁港の範囲に入り、天端は、その中の測った高さとほぼ同じ", () => {
    const walls = JSON.parse(readFileSync("public/data/noto/walls.json", "utf8")) as { at: [number, number][]; top: number }[];
    expect(walls.length).toBeGreaterThan(8);
    for (const { at: corners, top } of walls) {
      const turns = corners.map(([x0, z0], i) => {
        const [x1, z1] = corners[(i + 1) % corners.length], [x2, z2] = corners[(i + 2) % corners.length];
        return Math.sign((x1 - x0) * (z2 - z1) - (z1 - z0) * (x2 - x1));
      });
      expect(new Set(turns).size).toBe(1);
      const x = corners.reduce((sum, c) => sum + c[0], 0) / corners.length, z = corners.reduce((sum, c) => sum + c[1], 0) / corners.length;
      expect(x > 180 && x < 580 && z > -780 && z < -280).toBe(true);
      expect(Math.abs(spotAt(t, up, x, z)!.before - top)).toBeLessThan(2);
    }
  });

  it("海から陸になった面積は、地震後の測量で分かる広さ（約61ha）になる", () => {
    expect(emergedArea(t, up) / 1e4).toBeGreaterThan(59);
    expect(emergedArea(t, up) / 1e4).toBeLessThan(64);
  });
});
