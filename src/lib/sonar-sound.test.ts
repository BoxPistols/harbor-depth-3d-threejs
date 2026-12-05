import { describe, expect, it } from "vitest";
import { MAX_DEPTH } from "../scene/depth";
import { depthToNote, noteToHz } from "./sonar-sound";

describe("水深を音にする", () => {
  it("浅いほど高い音で、5音音階（ド・レ・ミ・ソ・ラ）に乗る", () => {
    const notes = Array.from({ length: 27 }, (_, d) => depthToNote(d));
    for (let i = 1; i < notes.length; i++) expect(notes[i]).toBeLessThanOrEqual(notes[i - 1]);
    for (const n of notes) expect([0, 2, 4, 7, 9]).toContain(((n % 12) + 12) % 12);
    expect(depthToNote(MAX_DEPTH)).toBe(48);
    expect(depthToNote(0)).toBe(81);
  });

  it("範囲の外の水深は端の音にする", () => {
    expect(depthToNote(-5)).toBe(depthToNote(0));
    expect(depthToNote(99)).toBe(depthToNote(MAX_DEPTH));
  });

  it("MIDIの69番は440Hz", () => {
    expect(noteToHz(69)).toBe(440);
    expect(noteToHz(81)).toBeCloseTo(880);
  });
});
