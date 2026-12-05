import { afterEach, describe, expect, it, vi } from "vitest";
import { MAX_DEPTH } from "../scene/depth";
import { SonarSound, depthToNote, noteToHz } from "./sonar-sound";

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

describe("音の部品の片付け", () => {
  // ブラウザの音の部品の代わり。つないだ・切り離したを数える
  class FakeNode {
    static live = 0;
    connected = false;
    connect(n: FakeNode) { if (!this.connected) FakeNode.live++; this.connected = true; return n; }
    disconnect() { if (this.connected) FakeNode.live--; this.connected = false; }
  }
  class FakeOsc extends FakeNode {
    static all: FakeOsc[] = [];
    type = "sine"; frequency = { value: 0 }; onended: (() => void) | null = null;
    constructor() { super(); FakeOsc.all.push(this); }
    start() {} stop() {}
  }
  const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} });
  class FakeContext {
    state = "running"; currentTime = 0; destination = new FakeNode();
    resume() { return Promise.resolve(); } suspend() { return Promise.resolve(); } close() { return Promise.resolve(); }
    createStereoPanner() { return Object.assign(new FakeNode(), { pan: param() }); }
    createOscillator() { return new FakeOsc(); }
    createGain() { return Object.assign(new FakeNode(), { gain: param() }); }
    createBiquadFilter() { return Object.assign(new FakeNode(), { type: "lowpass", frequency: { value: 0 } }); }
  }
  afterEach(() => { vi.unstubAllGlobals(); FakeNode.live = 0; FakeOsc.all = []; });

  it("鳴り終わると、その回に作った部品をすべて出力から切り離す", () => {
    vi.stubGlobal("AudioContext", FakeContext);
    const s = new SonarSound();
    s.enable();
    for (let i = 0; i < 50; i++) s.ping(3, i % 2 === 0, 0); // 浅い所（2つの音）と深い所を交互に
    expect(FakeNode.live).toBeGreaterThan(0);
    FakeOsc.all.forEach((o) => o.onended?.());
    expect(FakeNode.live).toBe(0);
  });

  it("2つの音を重ねたときは、両方が鳴り終わるまで切り離さない", () => {
    vi.stubGlobal("AudioContext", FakeContext);
    const s = new SonarSound();
    s.enable();
    s.ping(3, true, 0);
    const [first, second] = FakeOsc.all;
    second.onended?.();
    expect(FakeNode.live).toBeGreaterThan(0);
    first.onended?.();
    expect(FakeNode.live).toBe(0);
  });
});
