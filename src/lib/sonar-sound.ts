// 水深を音にする（展示会モードの測深のスキャン）。
// 浅いほど高い音、深いほど低い音。区画の必要水深より浅い所は、ざらついた音を重ねて知らせる。
// ブラウザは操作なしに音を出せないので、利用者が「音を出す」を押したときに初めてAudioContextを作る
import { MAX_DEPTH } from "../scene/depth";

/** 5音音階（ド・レ・ミ・ソ・ラ）。どの音が続いても濁らない */
const PENTATONIC = [0, 2, 4, 7, 9];
/** いちばん深い所の音（MIDIの番号。48＝C3） */
const BOTTOM_NOTE = 48;
/** 0m〜最大の水深を何段に分けるか（5音×3オクターブ） */
const STEPS = 15;

/** 水深（m）を音の高さ（MIDIの番号）にする。浅いほど高い */
export function depthToNote(d: number): number {
  const deep = Math.round((Math.min(MAX_DEPTH, Math.max(0, d)) / MAX_DEPTH) * (STEPS - 1));
  const k = STEPS - 1 - deep; // 下から数えた段
  return BOTTOM_NOTE + 12 * Math.floor(k / PENTATONIC.length) + PENTATONIC[k % PENTATONIC.length];
}

export const noteToHz = (note: number) => 440 * 2 ** ((note - 69) / 12);

export class SonarSound {
  private ctx: AudioContext | null = null;
  private on = false;

  get enabled() { return this.on; }

  /** 音を出す。利用者の操作（クリック）の中で呼ぶ */
  enable() {
    this.ctx ??= new AudioContext();
    void this.ctx.resume();
    this.on = true;
  }

  disable() {
    this.on = false;
    void this.ctx?.suspend();
  }

  /** 音波を1回鳴らす。panは左右の位置（-1〜1） */
  ping(depth: number, short: boolean, pan = 0) {
    const ctx = this.ctx;
    if (!this.on || !ctx || ctx.state !== "running") return;
    const t = ctx.currentTime;
    const out = ctx.createStereoPanner();
    out.pan.value = pan;
    out.connect(ctx.destination);
    // 鳴り終わったら、この1回で作った部品をすべて出力から切り離す（つないだままだと場面ごとに数百個たまる）
    const nodes: AudioNode[] = [out];
    let playing = 0;
    const release = () => { if (--playing === 0) nodes.forEach((n) => n.disconnect()); };
    const tone = (type: OscillatorType, hz: number, peak: number, decay: number, cutoff?: number) => {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = hz;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(peak, t + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
      let node: AudioNode = osc;
      if (cutoff) {
        const f = ctx.createBiquadFilter();
        f.type = "lowpass";
        f.frequency.value = cutoff;
        osc.connect(f);
        node = f;
      }
      node.connect(g).connect(out);
      nodes.push(osc, g);
      if (node !== osc) nodes.push(node);
      playing++;
      osc.onended = release;
      osc.start(t);
      osc.stop(t + decay + 0.02);
    };
    const hz = noteToHz(depthToNote(depth));
    tone("sine", hz, 0.09, 0.4);
    // 必要水深より浅い：半音ずらした矩形波を重ね、濁った音にする
    if (short) tone("square", hz * 2 ** (1 / 12), 0.035, 0.25, 1400);
  }

  dispose() {
    this.on = false;
    void this.ctx?.close();
    this.ctx = null;
  }
}
