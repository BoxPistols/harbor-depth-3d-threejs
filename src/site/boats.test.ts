import { describe, expect, it } from "vitest";
import { BOATS, STALE_DAYS, TRACK_STEP, daysSince, freshness, smoothTrack, zonesOfBoat, type Boat } from "./boats";
import { distance } from "./geo";
import { segmentDistance } from "./polygon";
import type { Pt } from "./types";
import { ZONES, type Zone } from "./zones";

describe("航跡の線", () => {
  const nodes: Pt[] = [[0, 0], [100, 0], [110, 40], [300, 60]], track = smoothTrack(nodes);

  it("両端と、途中の点をすべて通る", () => {
    expect(track[0]).toEqual([0, 0]);
    expect(distance(track.at(-1)!, [300, 60])).toBeLessThan(1e-9);
    for (const n of nodes) {
      const near = Math.min(...track.slice(1).map((p, i) => segmentDistance(...n, track[i], p)));
      expect(near).toBeLessThan(0.3); // 5m おきの点を結んだ線なので、曲がり角ではわずかに内側を通る
    }
  });

  it("点は等間隔に並ぶ", () => {
    const steps = track.slice(1).map((p, i) => distance(track[i], p));
    expect(Math.min(...steps)).toBeGreaterThan(TRACK_STEP * 0.95);
    expect(Math.max(...steps)).toBeLessThan(TRACK_STEP * 1.02);
  });

  it("間隔のばらついた急な曲がり角でも、輪にならず、ふくらみは数 m で収まる", () => {
    const corner = smoothTrack([[0, 0], [200, 0], [205, 0.5], [205, 200]]);
    const heading = corner.slice(1).map((p, i) => Math.atan2(p[1] - corner[i][1], p[0] - corner[i][0]));
    const turned = heading.slice(1).reduce((s, h, i) => s + Math.abs(h - heading[i]), 0);
    expect(turned).toBeLessThan((130 * Math.PI) / 180); // 直角の角を、行き過ぎの戻りを入れても 130 度まで。輪なら 360 度を超える
    expect(Math.max(...corner.map((p) => p[0]))).toBeLessThan(210);
  });
});

describe("協力漁船とデータの新しさ", () => {
  const zone = (id: string, x0: number, x1: number): Zone => ({ id, name: id, kind: "basin", poly: [[x0, -10], [x1, -10], [x1, 10], [x0, 10]], need: 4, sedimentPerYear: 0.1 });
  const boat = (id: string, days: number, to: number): Boat => ({ id, name: id, soundings: 1, lastVoyageDaysAgo: days, track: smoothTrack([[0, 0], [to, 0]]) });
  const near = zone("近い", 20, 60), far = zone("遠い", 200, 260), boats = [boat("古い船", 46, 300), boat("新しい船", 2, 100)];

  it("通った区画は、いちばん新しい船の日数。どの船も通らなければ測量の日数", () => {
    expect(freshness(near, 431, boats)).toMatchObject({ days: 2, source: "boat" });
    expect(freshness(near, 431, boats).boats.map((b) => b.id)).toEqual(["古い船", "新しい船"]);
    expect(freshness(far, 431, boats)).toMatchObject({ days: 46, source: "boat" });
    expect(freshness(zone("外", 400, 450), 431, boats)).toEqual({ days: 431, boats: [], source: "survey" });
  });

  it("船より測量の方が新しければ、測量の日数を使う", () => {
    expect(freshness(far, 10, boats)).toEqual({ days: 10, boats: [], source: "survey" });
  });

  it("測量日からの日数は、暦の日で数える（時刻・月と年の変わり目・うるう日）", () => {
    expect(daysSince("2025-10-18", new Date(2025, 9, 18, 23, 59))).toBe(0);
    expect(daysSince("2025-10-18", new Date(2025, 9, 19, 0, 1))).toBe(1);
    expect(daysSince("2025-10-18", new Date(2026, 11, 23))).toBe(431);
    expect(daysSince("2028-02-28", new Date(2028, 2, 1))).toBe(2);
  });

  it("3隻の航跡から、新しい区画・古い区画・測量のままの区画が分かれる", () => {
    const days = Object.fromEntries(ZONES.map((z) => [z.id, freshness(z, 431).days]));
    expect(days).toMatchObject({ "z-mouth": 1, "z-approach": 1, "z-channel": 1, "z-basin": 1, "z-berth": 3, "z-east": 46, "z-eastbasin": 46, "z-deposit": 431 });
    expect(days["z-east"]).toBeGreaterThan(STALE_DAYS);
    for (const b of BOATS) expect(zonesOfBoat(b).map((z) => z.id)).toEqual(expect.arrayContaining(["z-mouth", "z-approach"])); // どの船も港口から出る
  });
});
