// 書き出しと記録の下書き：先の時期の値を、実測や現在の値として残さないこと
import { describe, expect, it } from "vitest";
import type { ProfilePoint } from "../../site/field";
import type { SiteMeta } from "../../site/types";
import { ZONES } from "../../site/zones";
import { sectionCsv, zonesCsv, zonesGeoJson } from "./export";
import { makeDraft, type ZoneRow } from "./model";
import meta from "../../../public/data/sites/fukude/site.json";

const geo = (meta as unknown as SiteMeta).geo;
const row = {
  zone: ZONES.find((z) => z.need !== null)!,
  stats: { status: "danger", shallow: 3, mean: 4, shortRatio: 0.5, volume: 1000, area: 5000, unmeasured: 0, yearsLeft: 0 },
  fresh: { days: 10, source: "survey", boats: [] },
} as unknown as ZoneRow;
const points = [{ distance: 0, x: 0, z: 0, depth: 3, kind: "measured" }, { distance: 5, x: 5, z: 0, depth: NaN, kind: "unmeasured" }] as ProfilePoint[];

describe("時点の書き分け", () => {
  it("断面のCSV：現在は実測、先の時期は見込みと書く", () => {
    const now = sectionCsv(points, geo, 0), later = sectionCsv(points, geo, 3);
    expect(now).toContain("実測,現在");
    expect(later).not.toContain("実測");
    expect(later).toContain("見込み,3年後の見込み");
    expect(later).toContain("測っていない,3年後の見込み");
  });
  it("区画のCSVとGeoJSON：どちらにも時点が入る", () => {
    expect(zonesCsv([row], 2)).toContain("2年後の見込み");
    expect(JSON.parse(zonesGeoJson([row], geo, 2)).features[0].properties.時点).toBe("2年後の見込み");
    expect(JSON.parse(zonesGeoJson([row], geo, 0)).features[0].properties.時点).toBe("現在");
  });
  it("記録の下書き：先の時期の見積もりなら、メモにそう書く", () => {
    expect(makeDraft("dredge", row, 6000).memo).toMatch(/^浅い所/);
    expect(makeDraft("dredge", row, 6000, 3).memo).toMatch(/^3年後の見込み：浅い所/);
    expect(makeDraft("memo", row, 6000).memo).toBe("");
    expect(makeDraft("memo", row, 6000, 3).memo).toBe("水深は3年後の見込みの平均");
  });
});
