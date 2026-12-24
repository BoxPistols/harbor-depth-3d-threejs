import { afterEach, describe, expect, it, vi } from "vitest";
import { CHORD_STEPS, DEEP, HarborSound, SCORE, depthToNote, noteToHz, plan, type SoundScene } from "./harbor-sound";

describe("水深を音にする", () => {
  it("浅いほど高い音で、5音音階（ド・レ・ミ・ソ・ラ）に乗る", () => {
    const notes = Array.from({ length: DEEP * 2 + 1 }, (_, i) => depthToNote(i / 2));
    for (let i = 1; i < notes.length; i++) expect(notes[i]).toBeLessThanOrEqual(notes[i - 1]);
    for (const n of notes) expect([0, 2, 4, 7, 9]).toContain(n % 12);
    expect(depthToNote(DEEP)).toBe(60);
    expect(depthToNote(0)).toBe(84);
  });

  it("範囲の外の水深は端の音にする", () => {
    expect(depthToNote(-5)).toBe(depthToNote(0));
    expect(depthToNote(99)).toBe(depthToNote(DEEP));
  });

  it("MIDIの69番は440Hz", () => {
    expect(noteToHz(69)).toBe(440);
    expect(noteToHz(81)).toBeCloseTo(880);
  });
});

describe("場面ごとの音の作り", () => {
  const SCENES = Object.keys(SCORE) as SoundScene[];
  const steps = (scene: SoundScene, n = CHORD_STEPS * 2) => Array.from({ length: n }, (_, i) => plan(scene, i));

  it("どの場面も、最初の目で和音が始まり、8秒ごとに次の和音へ移る", () => {
    for (const s of SCENES) {
      const { chords } = SCORE[s];
      expect(plan(s, 0).chord).toBe(chords[0]);
      expect(plan(s, CHORD_STEPS).chord).toBe(chords[1 % chords.length]);
      expect(steps(s).filter((p) => p.chord)).toHaveLength(2);
    }
  });

  it("鈴は8秒に3つまでにして、1秒より詰めて並べない", () => {
    for (const s of SCENES) {
      const at = steps(s).flatMap((p, i) => (p.bell === null ? [] : [i]));
      expect(at.length).toBeLessThanOrEqual(6);
      for (let i = 1; i < at.length; i++) expect(at[i] - at[i - 1]).toBeGreaterThan(2);
    }
  });

  it("水深の音が主役の航跡と、災害を扱う隆起の場面では、鈴を置かない", () => {
    for (const s of ["track", "uplift"] as const) expect(steps(s).every((p) => p.bell === null)).toBe(true);
  });

  it("水の下では、海も和音もこもらせる", () => {
    expect(SCORE.underwater.seaTone).toBeLessThan(SCORE.harbor.seaTone / 3);
    expect(SCORE.underwater.tone).toBeLessThan(SCORE.harbor.tone);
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
  // 鳴り終わる音（止める時刻を決めた音）だけ、鳴り終わった知らせを出す。絶えず鳴る遠い波などは鳴り続ける
  const endAll = () => FakeSource.all.filter((s) => s.stopped && s.onended).forEach((s) => { const f = s.onended!; s.onended = null; f(); });
  const start = () => {
    vi.useFakeTimers();
    vi.stubGlobal("AudioContext", FakeContext);
    vi.stubGlobal("window", { setInterval, clearInterval, setTimeout, clearTimeout });
    const sound = new HarborSound();
    sound.enable();
    return { sound, ctx: (sound as unknown as { ctx: FakeContext }).ctx };
  };
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); FakeNode.live = 0; FakeSource.all = []; });

  it("鳴らした音は、鳴り終わると出力から切り離し、つながりが増え続けない", () => {
    const { sound, ctx } = start();
    endAll();
    const base = FakeNode.live;
    sound.setScene("track");
    for (let i = 0; i < 80; i++) {
      sound.ping(i % 2 ? 3 : 9, i % 2 === 1, 0);
      ctx.currentTime += 0.2;
      vi.advanceTimersByTime(200);
    }
    expect(FakeNode.live).toBeGreaterThan(base);
    endAll();
    expect(FakeNode.live).toBe(base);
    sound.dispose();
  });

  it("止めた直後に画面を離れても、閉じたあとの音の部品には触れない", () => {
    const { sound, ctx } = start(), suspend = vi.spyOn(ctx, "suspend");
    sound.disable();
    sound.dispose();
    vi.advanceTimersByTime(2000);
    expect(suspend).not.toHaveBeenCalled();
  });

  it("水深の音は航跡の場面だけで鳴らし、続けて測っても間を空ける", () => {
    const { sound, ctx } = start();
    const made = (f: () => void) => { const n = FakeSource.all.length; f(); return FakeSource.all.length - n; };
    expect(made(() => sound.ping(4, false))).toBe(0);
    sound.setScene("track");
    expect(made(() => sound.ping(4, false))).toBe(2);
    expect(made(() => sound.ping(4, false))).toBe(0);
    ctx.currentTime += 1;
    // 必要水深より浅い所は、うならせる音がひとつ増える
    expect(made(() => sound.ping(2, true))).toBe(3);
    sound.dispose();
  });
});
