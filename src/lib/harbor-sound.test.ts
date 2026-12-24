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

describe("音を鳴らす・止める・場面を移る", () => {
  // ブラウザの音の部品の代わり。つなぎ先と、音量などを最後にどこへ向けたかを覚える
  class FakeNode {
    static live = 0;
    to: FakeNode[] = [];
    connect(n: FakeNode) { this.to.push(n); FakeNode.live++; return n; }
    disconnect() { FakeNode.live -= this.to.length; this.to = []; }
  }
  const param = () => {
    const p = {
      value: 0, goal: null as number | null,
      setValueAtTime() {}, linearRampToValueAtTime(v: number) { p.goal = v; }, exponentialRampToValueAtTime() {},
      setTargetAtTime(v: number) { p.goal = v; }, cancelScheduledValues() {},
    };
    return p;
  };
  /** 出口までのどの道でも、途中で音量0へ絞られているか */
  const silenced = (n: FakeNode): boolean => (n as FakeNode & { gain?: { goal: number | null } }).gain?.goal === 0 || (n.to.length > 0 && n.to.every(silenced));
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
    return { sound, ...(sound as unknown as { ctx: FakeContext; master: { gain: { goal: number } } }) };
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
    // 続けて浅くても間は空けるが、ふつうの水深の音の直後なら、浅い知らせは捨てない
    expect(made(() => sound.ping(2, true))).toBe(0);
    ctx.currentTime += 1;
    expect(made(() => sound.ping(4, false))).toBe(2);
    expect(made(() => sound.ping(2, true))).toBe(3);
    sound.dispose();
  });

  it("オンにすると音量が上がり、場面を移ると、その場面の最初の和音が始まる", () => {
    const { sound, master } = start();
    expect(master.gain.goal).toBeGreaterThan(0.5);
    for (const scene of ["underwater", "dusk", "uplift"] as const) {
      const n = FakeSource.all.length;
      sound.setScene(scene);
      const hz = FakeSource.all.slice(n).map((s) => s.frequency.value);
      for (const note of SCORE[scene].chords[0]) expect(hz.some((v) => Math.abs(v / noteToHz(note) - 1) < 0.004), `${scene} ${note}`).toBe(true);
    }
    sound.dispose();
  });

  it("場面を移ると、前の場面の和音と、先に予約した鈴を絞る。能登の隆起へ鈴を持ち越さない", () => {
    const { sound, ctx } = start();
    sound.setScene("dusk");
    // 自動で進むときの、日の入りの場面の長さ
    for (let s = 0; s < 14.3; s += 0.2) { ctx.currentTime += 0.2; vi.advanceTimersByTime(200); }
    const tones = () => FakeSource.all.filter((s) => s.stopped && s.frequency.value > 0);
    const before = tones();
    expect(before.every(silenced)).toBe(false);
    sound.setScene("uplift");
    expect(before.every(silenced)).toBe(true);
    // 新しい場面の和音は絞られていない
    expect(tones().slice(before.length).some(silenced)).toBe(false);
    sound.dispose();
  });

  it("続けて押しても、前に止めたときの後始末で、鳴らし直した音を止めない", () => {
    const { sound, ctx } = start(), suspend = vi.spyOn(ctx, "suspend");
    sound.disable();
    vi.advanceTimersByTime(300);
    sound.enable();
    vi.advanceTimersByTime(400);
    sound.disable();
    vi.advanceTimersByTime(500);
    expect(suspend).not.toHaveBeenCalled();
    vi.advanceTimersByTime(600);
    expect(suspend).toHaveBeenCalledTimes(1);
    sound.dispose();
  });
});
