import { afterEach, describe, expect, it, vi } from "vitest";
import { MAX_DEPTH } from "../scene/depth";
import { STEP_SECONDS, SonarSound, depthToCutoff, depthToNote, noteToHz, pattern } from "./sonar-sound";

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

  it("浅いほどフィルターが明るい", () => {
    expect(depthToCutoff(0)).toBeGreaterThan(depthToCutoff(10));
    expect(depthToCutoff(10)).toBeGreaterThan(depthToCutoff(MAX_DEPTH));
  });
});

describe("場面ごとの拍の作り", () => {
  type Key = keyof ReturnType<typeof pattern>;
  // 低音と分散和音は、休みがnull（低音の0は根音という音なので数える）。ほかは偽なら鳴らさない
  const sounds = (key: Key, v: unknown) => (key === "bass" || key === "arp" ? v !== null : Boolean(v));
  const count = (scene: Parameters<typeof pattern>[0], key: Key, steps = 32) =>
    Array.from({ length: steps }, (_, i) => pattern(scene, i)[key]).filter((v) => sounds(key, v)).length;

  it("スキャンは16分ごと、重なりは8分ごとに水深を鳴らし、ほかの場面では鳴らさない", () => {
    expect(count("scan", "depth")).toBe(32);
    expect(count("exposure", "depth")).toBe(16);
    for (const s of ["harbor", "track", "need", "future", "underwater", "uplift"] as const) expect(count(s, "depth")).toBe(0);
  });

  const SCENES = ["harbor", "track", "need", "future", "underwater", "scan", "exposure", "uplift"] as const;
  /** 最初の1小節で鳴る数 */
  const bar = (scene: Parameters<typeof pattern>[0], key: Key) => count(scene, key, 16);

  it("最初の場面は、最初の小節から4つ打ち・ハット・低音・分散和音がそろう", () => {
    expect(pattern("harbor", 0).kick).toBe(true);
    expect(bar("harbor", "kick")).toBe(4);
    expect(bar("harbor", "hat")).toBe(12);
    expect(bar("harbor", "bass")).toBe(12);
    expect(bar("harbor", "arp")).toBeGreaterThanOrEqual(8);
  });

  it("どの場面も、最初の小節にキックと低音がある", () => {
    for (const s of SCENES) {
      expect(bar(s, "kick")).toBeGreaterThanOrEqual(2);
      expect(bar(s, "bass")).toBeGreaterThanOrEqual(3);
    }
  });

  it("手拍子は航跡・スキャン・重なりの2拍目と4拍目だけ", () => {
    for (const s of SCENES) expect(bar(s, "clap")).toBe(["track", "scan", "exposure"].includes(s) ? 2 : 0);
    expect(pattern("track", 4).clap).toBe(true);
    expect(pattern("track", 12).clap).toBe(true);
  });

  it("水中は拍を減らし、ソナーを小節ごとに鳴らす。ほかは2小節に1回", () => {
    expect(bar("underwater", "kick")).toBe(2);
    expect(bar("underwater", "hat")).toBe(0);
    expect(count("underwater", "sonar")).toBe(2);
    expect(count("harbor", "sonar")).toBe(1);
    expect(count("scan", "sonar")).toBe(0);
  });

  it("分散和音は水深の音と同じ5音に乗り、水深の音が主役の場面では休む", () => {
    for (const s of SCENES) {
      for (let i = 0; i < 64; i++) {
        const n = pattern(s, i).arp;
        if (n !== null) expect([0, 2, 4, 7, 9]).toContain(n % 12);
      }
    }
    expect(count("scan", "arp")).toBe(0);
    expect(count("exposure", "arp")).toBe(0);
  });
});

describe("音の部品の片付け", () => {
  // ブラウザの音の部品の代わり。つないだ・切り離したを数える
  class FakeNode {
    static live = 0;
    links = 0;
    connect(n: unknown) { this.links++; FakeNode.live++; return n; }
    disconnect() { FakeNode.live -= this.links; this.links = 0; }
  }
  const param = () => ({
    value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {},
    setTargetAtTime() {}, cancelScheduledValues() {},
  });
  class FakeSource extends FakeNode {
    static all: FakeSource[] = [];
    stopped = false;
    type = "sine"; frequency = param(); buffer: unknown = null; loop = false; onended: (() => void) | null = null;
    constructor() { super(); FakeSource.all.push(this); }
    start() {}
    stop() { this.stopped = true; }
  }
  class FakeContext {
    state = "running"; currentTime = 0; sampleRate = 8000; destination = new FakeNode();
    resume() { return Promise.resolve(); } suspend() { return Promise.resolve(); } close() { return Promise.resolve(); }
    createStereoPanner() { return Object.assign(new FakeNode(), { pan: param() }); }
    createOscillator() { return new FakeSource(); }
    createBufferSource() { return new FakeSource(); }
    createGain() { return Object.assign(new FakeNode(), { gain: param() }); }
    createBiquadFilter() { return Object.assign(new FakeNode(), { type: "lowpass", frequency: param(), Q: param() }); }
    createDelay() { return Object.assign(new FakeNode(), { delayTime: param() }); }
    createConvolver() { return Object.assign(new FakeNode(), { buffer: null }); }
    createDynamicsCompressor() { return Object.assign(new FakeNode(), { threshold: param(), ratio: param() }); }
    createBuffer(ch: number, len: number) { const d = Array.from({ length: ch }, () => new Float32Array(len)); return { getChannelData: (c: number) => d[c] }; }
  }
  // 鳴り終わる音（止める時刻を決めた音）だけ、鳴り終わった知らせを出す。海の持続音などは鳴り続ける
  const endAll = () => FakeSource.all.filter((s) => s.stopped && s.onended).forEach((s) => { const f = s.onended!; s.onended = null; f(); });
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); FakeNode.live = 0; FakeSource.all = []; });

  it("拍を刻んで鳴らした音は、鳴り終わると出力から切り離し、つながりが増え続けない", () => {
    vi.useFakeTimers();
    vi.stubGlobal("AudioContext", FakeContext);
    vi.stubGlobal("window", { setInterval, clearInterval, setTimeout, clearTimeout });
    const s = new SonarSound();
    s.enable();
    endAll();
    const base = FakeNode.live;
    s.setScene("scan");
    const ctx = (s as unknown as { ctx: FakeContext }).ctx;
    // 4小節ぶん、浅い所（2つの音）と深い所を交互に知らせながら時間を進める
    for (let i = 0; i < 64; i++) {
      s.ping(i % 2 ? 3 : 20, i % 2 === 1, 0);
      ctx.currentTime += STEP_SECONDS;
      vi.advanceTimersByTime(25);
    }
    expect(FakeNode.live).toBeGreaterThan(base);
    endAll();
    expect(FakeNode.live).toBe(base);
    s.dispose();
  });
});
