import { describe, expect, it } from "vitest";
import { makeHarborDepth } from "../scene/depth";
import { ZONES, applySediment, byUrgency, cellArea, zoneAt, zoneStats, type Zone } from "./zones";
import { BOATS, SURVEY_DAYS_AGO, freshness, zonesOfBoat } from "./boats";

const flat = (n: number, d: number) => new Float32Array(n * n).fill(d);
const zone: Zone = { id: "t", name: "試験", kind: "channel", x0: 0, x1: 1, z0: 0, z1: 1, need: 5, sedimentPerYear: 0.5 };

describe("区画の判定", () => {
  it("必要水深より深ければ問題なし、残りの年数は差÷堆積の速さ", () => {
    const s = zoneStats(zone, flat(11, 6), 11);
    expect(s.status).toBe("ok");
    expect(s.yearsLeft).toBeCloseTo(2);
    expect(s.volume).toBe(0);
  });
  it("1年以内に下回るなら注意", () => {
    expect(zoneStats(zone, flat(11, 5.3), 11).status).toBe("caution");
  });
  it("下回っていれば危険で、土量は（必要＋余掘り−水深）×面積の合計", () => {
    const n = 11, s = zoneStats(zone, flat(n, 4), n);
    expect(s.status).toBe("danger");
    expect(s.shortRatio).toBe(1);
    expect(s.volume).toBeCloseTo(1.5 * cellArea(n) * n * n);
  });
  it("陸（NaN）は数えない", () => {
    const d = flat(11, 6); d.fill(NaN, 0, 11);
    expect(zoneStats(zone, d, 11).cells).toBe(110);
  });
  it("堆積を足すと浅くなり、0年なら元の配列のまま", () => {
    const d = makeHarborDepth(64);
    expect(applySediment(d, 64, 0)).toBe(d);
    const later = applySediment(d, 64, 3);
    const z = ZONES[0];
    expect(zoneStats(z, later, 64).mean).toBeLessThan(zoneStats(z, d, 64).mean);
  });
  it("急ぐ順：危険→注意→問題なし→漁場", () => {
    const d = makeHarborDepth(128);
    const rows = ZONES.map((z) => ({ zone: z, stats: zoneStats(z, d, 128) })).sort(byUrgency);
    const order = rows.map((r) => r.stats.status);
    expect(order[0]).toBe("danger");
    expect(order.at(-1)).toBe("fishing");
  });
  it("座標から区画を引ける", () => {
    expect(zoneAt(0.76, 0.33)?.id).toBe("z-east");
    expect(zoneAt(0.95, 0.95)).toBeUndefined();
  });
});

describe("協力漁船とデータの新しさ", () => {
  it("漁船が通った区画は、その船の最後の航海の日", () => {
    const east = ZONES.find((z) => z.id === "z-east")!;
    expect(freshness(east).days).toBe(46);
  });
  it("どの船も通らない区画は測量船のデータ", () => {
    const berth = ZONES.find((z) => z.id === "z-berth")!;
    expect(freshness(berth)).toMatchObject({ days: SURVEY_DAYS_AGO, source: "survey" });
  });
  it("航跡から通った区画を求める", () => {
    expect(zonesOfBoat(BOATS[0]).map((z) => z.id)).toContain("z-channel");
  });
});
