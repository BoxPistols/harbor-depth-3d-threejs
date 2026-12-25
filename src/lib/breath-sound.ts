// 潜っている人の息の音。画面の泡に合わせ、吐くときは泡がこぼれる低い音、続けて、器具から空気を吸う細い音を出す。
// 音源ファイルは使わず、雑音と、高さの上がる短い音を重ねて作る

/** 吐き始めてから吸い始めるまでと、吸っている長さ（秒）。泡の間隔（effects.ts の BREATH_EVERY）に収める */
const IN_AT = 2.7;
const IN_FOR = 1.2;
/** 1回の息でこぼれる泡の音の数 */
const BLIPS = 14;

export interface BreathParts { sources: AudioScheduledSourceNode[]; nodes: AudioNode[] }

/** 時刻tに吐き始める、ひと息ぶんの音をoutへ流す。outSecondsは、泡が出ている長さ */
export function breath(ctx: AudioContext, out: AudioNode, noise: AudioBuffer | null, t: number, outSeconds: number): BreathParts {
  const sources: AudioScheduledSourceNode[] = [], nodes: AudioNode[] = [];
  /** 雑音の、hzのまわりだけを、peakの大きさまで上げて消す */
  const hiss = (at: number, seconds: number, hz: [number, number], q: number, peak: number) => {
    const s = ctx.createBufferSource(), band = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = noise;
    s.loop = true;
    band.type = "bandpass";
    band.Q.value = q;
    band.frequency.setValueAtTime(hz[0], at);
    band.frequency.linearRampToValueAtTime(hz[1], at + seconds);
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(peak, at + seconds * 0.35);
    g.gain.linearRampToValueAtTime(0, at + seconds);
    s.connect(band).connect(g).connect(out);
    s.start(at, Math.random() * 5);
    s.stop(at + seconds + 0.05);
    sources.push(s);
    nodes.push(band, g);
  };
  hiss(t, outSeconds + 0.3, [170, 320], 0.9, 0.16);
  hiss(t + IN_AT, IN_FOR, [900, 1500], 1.4, 0.05);

  for (let i = 0; i < BLIPS; i++) {
    // 泡は、小さいほど高い音で鳴り、水面へ上るにつれて少し高くなる
    const at = t + (outSeconds + 0.5) * ((i + Math.random()) / BLIPS), hz = 240 * 2 ** (Math.random() * 1.8), seconds = 0.05 + 0.06 * Math.random();
    const o = ctx.createOscillator(), g = ctx.createGain(), side = ctx.createStereoPanner();
    o.type = "sine";
    o.frequency.setValueAtTime(hz, at);
    o.frequency.exponentialRampToValueAtTime(hz * 1.5, at + seconds);
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(0.012 + 0.016 * Math.random(), at + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, at + seconds);
    side.pan.value = (Math.random() < 0.5 ? -1 : 1) * (0.25 + 0.35 * Math.random());
    o.connect(g).connect(side).connect(out);
    o.start(at);
    o.stop(at + seconds + 0.02);
    sources.push(o);
    nodes.push(g, side);
  }
  return { sources, nodes };
}
