import { describe, expect, it } from "vitest";
import { createField } from "./field";
import { fakeSite } from "./fixtures";
import { SeaKind, type Pt } from "./types";
import { OVERDIG, ZONES, byUrgency, zoneAt, zoneAxis, zoneCenter, zoneStats, type Zone } from "./zones";

const square: Pt[] = [[0, 0], [20, 0], [20, 10], [0, 10]];
const zone = (o: Partial<Zone> = {}): Zone => ({ id: "t", name: "試験", kind: "channel", poly: square, need: 5, sedimentPerYear: 0.5, ...o });
/** 20×10m の海。depth（m）と種類を升の中心の座標から決める */
const field = (depth: (x: number, z: number) => number, kind?: (x: number, z: number) => number, z = zone()) => createField(fakeSite(20, 10, (x, zz) => -depth(x, zz), kind), [z]);

describe("区画の判定", () => {
  it("必要水深より深ければ問題なし。残りの年数は、差 ÷ 堆積の速さ", () => {
    const z = zone(), s = zoneStats(field(() => 6), z);
    expect(s).toMatchObject({ shallow: 6, mean: 6, shortRatio: 0, volume: 0, status: "ok", cells: 200, area: 200, unmeasured: 0 });
    expect(s.yearsLeft).toBeCloseTo(2, 5);
  });

  it("1年以内に下回るなら注意、ちょうど必要水深でも「すでに下回る」とは言わない", () => {
    expect(zoneStats(field(() => 5.25), zone())).toMatchObject({ status: "caution", yearsLeft: expect.closeTo(0.5, 5) });
    const exact = zoneStats(field(() => 5), zone());
    expect(exact.status).toBe("caution");
    expect(exact.yearsLeft).toBeGreaterThan(0);
  });

  it("下回っていれば、土量は（必要＋余掘り − 水深）× 面積。深い所からは引かない", () => {
    // 西の半分は 4m、東の半分は 9m
    const s = zoneStats(field((x) => (x < 10 ? 4 : 9)), zone());
    expect(s).toMatchObject({ status: "danger", yearsLeft: 0, shortRatio: 0.5, shallow: 4, mean: 6.5 });
    expect(s.volume).toBeCloseTo((5 + OVERDIG - 4) * 100, 5);
  });

  it("「浅い方から5%」は、狭い浅瀬に引きずられない", () => {
    expect(zoneStats(field((x, z) => (x < 1 && z < 9 ? 1 : 6)), zone()).shallow).toBe(6); // 200 升のうち 9 升
    expect(zoneStats(field((x) => (x < 1 ? 1 : 6)), zone()).shallow).toBe(6); // 10 升（ちょうど 5%）
    expect(zoneStats(field((x, z) => (x < 1 || (x < 2 && z < 1) ? 1 : 6)), zone()).shallow).toBe(1); // 11 升
  });

  it("計算には測った升だけを使い、測れていない割合を返す。陸は面積に入れない", () => {
    const { land, unmeasured, filled, measured } = SeaKind;
    const kind = (x: number) => (x < 4 ? land : x < 6 ? unmeasured : x < 8 ? filled : measured);
    const s = zoneStats(field((x) => (x < 8 ? 0 : 6), kind), zone());
    expect(s).toMatchObject({ mean: 6, shallow: 6, volume: 0, cells: 120, area: 160, unmeasured: 0.25 });
  });

  it("測った所が無い区画は、「問題なし」にせず誤りとして止める", () => {
    expect(() => zoneStats(field(() => 6, () => SeaKind.unmeasured), zone())).toThrow("測った所がありません");
  });

  it("漁場は、水深だけを返して判定しない", () => {
    expect(zoneStats(field(() => 8), zone({ kind: "ground", need: null }))).toMatchObject({ status: "fishing", yearsLeft: null, volume: 0, shortRatio: 0, mean: 8 });
  });

  it("年数を進めると浅くなり、「あと何年」と、実際に下回る年が合う", () => {
    const z = zone(), f = field((x) => 5.6 + x * 0.1), left = zoneStats(f, z).yearsLeft!;
    expect(zoneStats(f, z, 1).mean).toBeCloseTo(zoneStats(f, z).mean - 0.5, 5);
    expect(zoneStats(f, z, 1).yearsLeft).toBeCloseTo(left - 1, 5);
    expect(zoneStats(f, z, left - 0.01).status).toBe("caution");
    expect(zoneStats(f, z, left + 0.01).status).toBe("danger");
  });

  it("必要水深を書き換えた区画でも、新しい必要水深で判定する（升の覚え書きを使い回しても、結果は使い回さない）", () => {
    const f = field(() => 6), z = zone();
    expect(zoneStats(f, z)).toMatchObject({ status: "ok", yearsLeft: expect.closeTo(2, 5) });
    expect(zoneStats(f, { ...z, need: 5.8 })).toMatchObject({ status: "caution", yearsLeft: expect.closeTo(0.4, 5) });
    expect(zoneStats(f, { ...z, need: 7 })).toMatchObject({ status: "danger", shortRatio: 1, volume: 1.5 * 200 });
    expect(zoneStats(f, { ...z, poly: [[0, 0], [10, 0], [10, 10], [0, 10]] }).area).toBe(100);
  });

  it("急ぐ順は、危険（下回る面積の広い順）→ 注意 → 問題なし → 漁場", () => {
    const of = (id: string, depth: (x: number) => number, o: Partial<Zone> = {}) => { const z = zone({ id, ...o }); return { id, stats: zoneStats(field(depth), z) }; };
    const rows = [of("漁場", () => 9, { need: null }), of("問題なし", () => 9), of("半分", (x) => (x < 10 ? 4 : 9)), of("注意", () => 5.3), of("全部", () => 4), of("もうすぐ", () => 5.1)];
    expect(rows.sort(byUrgency).map((r) => r.id)).toEqual(["全部", "半分", "もうすぐ", "注意", "問題なし", "漁場"]);
  });
});

describe("区画の形", () => {
  it("点から区画を引ける。どの区画でもない所は undefined", () => {
    expect(zoneAt(88, 192)?.id).toBe("z-mouth");
    expect(zoneAt(-120, 128)?.id).toBe("z-channel");
    expect(zoneAt(270, -40)?.id).toBe("z-east");
    expect(zoneAt(0, -300)).toBeUndefined();
  });

  it("中心は、どの区画でもその区画の中に入る", () => {
    for (const z of ZONES) expect(zoneAt(...zoneCenter(z))?.id).toBe(z.id);
  });

  it("断面の初めの位置は、長い方向に沿って、区画の中を通る", () => {
    expect(zoneAxis(zone())).toEqual([[0, 5], [20, 5]]);
    for (const z of ZONES) {
      const [a, b] = zoneAxis(z), at = (t: number) => zoneAt(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)?.id;
      expect([0.02, 0.25, 0.5, 0.75, 0.98].map(at)).toEqual(Array(5).fill(z.id));
      expect(Math.hypot(b[0] - a[0], b[1] - a[1])).toBeGreaterThan(90);
    }
  });
});
