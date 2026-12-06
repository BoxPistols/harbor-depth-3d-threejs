// 展示会モードの音。計測機器のような無機質な電子音で、港の水深を聞かせる。
// - 拍：124BPMの16分音符を刻む。最初の場面から、キック・ハット・低音・分散和音を重ねて走らせ、場面ごとに組み合わせを変える
// - 水深：測深のスキャンと航跡の重なりでは、船の真下の水深を音の高さとフィルターの明るさにする（浅いほど高く明るい）
// - 必要水深より浅い所：半音ずらした音を重ね、濁らせて知らせる
// - 海：低い持続音と、高さの範囲を絞った雑音（波の音）を、ゆっくり揺らす
// - 場面の切り替え：雑音を上へ掃く音と、短い電子音2つ
// ブラウザは操作なしに音を出せないので、利用者が押したときに初めてAudioContextを作る
import { MAX_DEPTH } from "../scene/depth";

/** 5音音階（ド・レ・ミ・ソ・ラ）。どの音が続いても濁らない */
const PENTATONIC = [0, 2, 4, 7, 9];
/** いちばん深い所の音（MIDIの番号。48＝C3） */
const BOTTOM_NOTE = 48;
/** 0m〜最大の水深を何段に分けるか（5音×3オクターブ） */
const STEPS = 15;
const BPM = 124;
/** 16分音符の長さ（秒） */
export const STEP_SECONDS = 60 / BPM / 4;
/** 先に予約しておく時間（秒）。描画で主の処理が詰まっても音が途切れないようにする */
const LOOKAHEAD = 0.15;
/** 場面を切り替えるときに先まで予約しておく秒数 */
const PREFILL = 1;

/** 水深（m）を音の高さ（MIDIの番号）にする。浅いほど高い */
export function depthToNote(d: number): number {
  const deep = Math.round((Math.min(MAX_DEPTH, Math.max(0, d)) / MAX_DEPTH) * (STEPS - 1));
  const k = STEPS - 1 - deep; // 下から数えた段
  return BOTTOM_NOTE + 12 * Math.floor(k / PENTATONIC.length) + PENTATONIC[k % PENTATONIC.length];
}

export const noteToHz = (note: number) => 440 * 2 ** ((note - 69) / 12);

/** 水深（m）からフィルターの明るさ（Hz）。浅いほど明るい */
export const depthToCutoff = (d: number) => 500 + (1 - Math.min(MAX_DEPTH, Math.max(0, d)) / MAX_DEPTH) * 3200;

/** 展示会モードの場面の種類。場面ごとに重ねる音を変える */
export type SoundScene = "harbor" | "track" | "need" | "future" | "underwater" | "scan" | "exposure" | "uplift";

/** 低音の並び（A1からの半音の数。nullは休み）。キックの拍を避けて16分で刻む */
const BASS_DRIVE = [null, 0, 0, 12, null, 0, 0, 3, null, 0, 0, 12, null, 0, 7, 10];
/** 隆起の場面：根音だけを刻み続けて、張りつめさせる */
const BASS_PEDAL = [null, 0, 0, 0, null, 0, 0, 0, null, 0, 0, 0, null, 0, 0, 0];
/** 水中の場面：まばらに、こもらせて鳴らす */
const BASS_DEEP = [0, null, null, null, null, null, 0, null, null, null, null, null, 0, null, null, null];
/** 低音の根音（MIDIの番号。33＝A1）。海の持続音（55Hz）と同じ高さ */
const BASS_ROOT = 33;
/** 分散和音の音（MIDIの番号）。水深の音と同じ5音（ド・レ・ミ・ソ・ラ）から選ぶ。7音を16分の拍に順に当てるので、小節ごとに当たる音がずれていく */
const ARP_NOTES = [57, 64, 69, 67, 72, 64, 76];
/** 分散和音を鳴らす拍（1小節ぶん） */
const ARP_MASK = [1, 0, 1, 1, 0, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0];

/** ハットの種類。0は鳴らさない、1は短い音、2は長い音（裏拍） */
export type Hat = 0 | 1 | 2;

/** 16分音符の何番目で、どの音を鳴らすか。場面の作りを表にしておき、テストで確かめる */
export function pattern(scene: SoundScene, step: number) {
  const s = step % 16;
  const calm = scene === "underwater";
  const tense = scene === "uplift";
  /** 水深の音が主役の場面。分散和音は休み、水深の音に譲る */
  const data = scene === "scan" || scene === "exposure";
  const full = data || scene === "track";
  const arp = calm || tense || data ? false
    : scene === "track" ? s % 4 !== 0
    : scene === "future" ? s % 2 === 0
    : ARP_MASK[s] === 1;
  const hat: Hat = calm || tense ? 0 : s % 4 === 2 ? 2 : full || s % 2 === 1 ? 1 : 0;
  return {
    /** キック。水中は1小節に2回だけ、ほかは最初の場面から4つ打ち */
    kick: calm ? s === 0 || s === 10 : s % 4 === 0,
    /** ハット（高い雑音）。裏拍は長く、ほかは短く */
    hat,
    /** 手拍子。航跡・スキャン・重なりの2拍目と4拍目 */
    clap: full && (s === 4 || s === 12),
    /** 低音（根音からの半音の数。nullは休み） */
    bass: (calm ? BASS_DEEP : tense ? BASS_PEDAL : BASS_DRIVE)[s],
    /** 分散和音（MIDIの番号。nullは休み）。3年後の見込みは1オクターブ上 */
    arp: arp ? ARP_NOTES[step % ARP_NOTES.length] + (scene === "future" ? 12 : 0) : null,
    /** ソナーの音。水中は小節ごと、地形・航跡・判定・見込みは2小節に1回 */
    sonar: calm ? s === 0 : !data && !tense && step % 32 === 0,
    /** 水深の音。スキャンは16分、重なりは8分 */
    depth: scene === "scan" || (scene === "exposure" && s % 2 === 0),
  };
}

interface DepthState { note: number; cutoff: number; short: boolean; pan: number; at: number }
type Built = { sources: AudioScheduledSourceNode[]; nodes: AudioNode[] };

export class SonarSound {
  private ctx: AudioContext | null = null;
  private on = false;
  private master: GainNode | null = null;
  /** ソナーと水深の音を送る反響（付点8分のディレイ） */
  private echo: GainNode | null = null;
  /** 空間の残響 */
  private reverb: GainNode | null = null;
  private droneFilter: BiquadFilterNode | null = null;
  private droneGain: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private persistent: AudioScheduledSourceNode[] = [];
  private scene: SoundScene = "harbor";
  private depth: DepthState | null = null;
  private timer = 0;
  private step = 0;
  private next = 0;

  get enabled() { return this.on; }

  /** 音を出す。利用者の操作（クリック）の中で呼ぶ */
  enable() {
    if (!this.ctx) this.build();
    const ctx = this.ctx!;
    void ctx.resume();
    this.on = true;
    const t = ctx.currentTime;
    this.ramp(this.master!.gain, 0.9, t, 0.4);
    this.step = 0;
    this.next = t + 0.05;
    window.clearInterval(this.timer);
    this.timer = window.setInterval(() => this.schedule(), 25);
    // オンになったことを、その場で耳で分かるようにする（上がる2音）
    this.blip(1318.5, t + 0.02, 0.08);
    this.blip(1975.5, t + 0.1, 0.08);
    this.applyScene(t);
  }

  disable() {
    this.on = false;
    window.clearInterval(this.timer);
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const t = ctx.currentTime;
    // オフになったことを下がる2音で知らせてから、音量を落として止める
    this.blip(1975.5, t, 0.06);
    this.blip(987.8, t + 0.08, 0.06);
    this.ramp(this.master.gain, 0, t + 0.12, 0.35);
    window.setTimeout(() => { if (!this.on) void ctx.suspend(); }, 600);
  }

  /** 展示会モードの場面が変わったとき。切り替えの効果音を鳴らし、海の音の色を変える */
  setScene(scene: SoundScene) {
    this.scene = scene;
    this.depth = null;
    const ctx = this.ctx;
    if (!this.on || !ctx || ctx.state !== "running") return;
    const t = ctx.currentTime;
    this.sweep(t);
    this.blip(2093, t + 0.2, 0.05);
    this.blip(1568, t + 0.28, 0.05);
    this.applyScene(t);
    if (scene === "uplift") this.rumble(t + 1.8, 6.5);
    this.prefill();
  }

  /**
   * 表示を大きく切り替える直前に呼ぶ。切り替えで主スレッドが0.2〜0.3秒止まると、ふだんの先読み（0.15秒）では
   * 予約が間に合わず拍がずれるので、PREFILL秒先まで予約しておく
   */
  prefill() {
    this.schedule(PREFILL);
  }

  /** 船の真下の水深。次の拍から、この水深の音を鳴らす。panは左右の位置（-1〜1） */
  ping(depth: number, short: boolean, pan = 0) {
    this.depth = { note: depthToNote(depth), cutoff: depthToCutoff(depth), short, pan, at: this.ctx?.currentTime ?? 0 };
  }

  dispose() {
    this.on = false;
    window.clearInterval(this.timer);
    this.persistent.forEach((s) => { try { s.stop(); } catch { /* 止まっていれば何もしない */ } });
    this.persistent = [];
    void this.ctx?.close();
    this.ctx = null;
  }

  // ---- ここから内部の処理 ----

  private ramp(p: AudioParam, value: number, t: number, seconds: number) {
    p.cancelScheduledValues(t);
    p.setValueAtTime(p.value, t);
    p.linearRampToValueAtTime(value, t + seconds);
  }

  /** 音の通り道を作る：各音 →（反響・残響へも送る）→ 主音量 → 圧縮 → スピーカー */
  private build() {
    const ctx = new AudioContext();
    this.ctx = ctx;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.ratio.value = 4;
    comp.connect(ctx.destination);
    this.master = ctx.createGain();
    this.master.gain.value = 0;
    this.master.connect(comp);

    // 反響：付点8分（16分×3）遅らせ、高い音を削りながら繰り返す
    this.echo = ctx.createGain();
    const delay = ctx.createDelay(2);
    delay.delayTime.value = STEP_SECONDS * 3;
    const fb = ctx.createGain();
    fb.gain.value = 0.38;
    const damp = ctx.createBiquadFilter();
    damp.type = "lowpass";
    damp.frequency.value = 2400;
    const wet = ctx.createGain();
    wet.gain.value = 0.5;
    this.echo.connect(delay);
    delay.connect(damp).connect(fb).connect(delay);
    damp.connect(wet).connect(this.master);

    // 残響：減衰する雑音を応答にして畳み込む（外部の音源ファイルを読まない）
    this.reverb = ctx.createGain();
    const conv = ctx.createConvolver();
    conv.buffer = this.impulse(ctx, 2.8);
    const rwet = ctx.createGain();
    rwet.gain.value = 0.35;
    this.reverb.connect(conv).connect(rwet).connect(this.master);

    // 雑音（波の音・データの音・掃く音に使う）
    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const ch = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;

    // 海の持続音：低い音を3つ（根音・5度・オクターブ）と、高さの範囲を絞った雑音をゆっくり揺らす
    this.droneGain = ctx.createGain();
    this.droneGain.gain.value = 0.5;
    this.droneFilter = ctx.createBiquadFilter();
    this.droneFilter.type = "lowpass";
    this.droneFilter.frequency.value = 900;
    this.droneGain.connect(this.droneFilter).connect(this.master);
    this.droneFilter.connect(this.reverb);
    for (const [hz, g] of [[55, 0.05], [82.41, 0.035], [110.3, 0.012]] as const) {
      const o = ctx.createOscillator();
      o.type = "sine";
      o.frequency.value = hz;
      const og = ctx.createGain();
      og.gain.value = g;
      o.connect(og).connect(this.droneGain);
      o.start();
      this.persistent.push(o);
    }
    const sea = ctx.createBufferSource();
    sea.buffer = this.noise;
    sea.loop = true;
    const band = ctx.createBiquadFilter();
    band.type = "bandpass";
    band.frequency.value = 420;
    band.Q.value = 0.8;
    const seaGain = ctx.createGain();
    seaGain.gain.value = 0.05;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.07;
    const lfoAmt = ctx.createGain();
    lfoAmt.gain.value = 260;
    lfo.connect(lfoAmt).connect(band.frequency);
    // 波が寄せて返すように、音量も別の速さで揺らす
    const swell = ctx.createOscillator();
    swell.frequency.value = 0.11;
    const swellAmt = ctx.createGain();
    swellAmt.gain.value = 0.03;
    swell.connect(swellAmt).connect(seaGain.gain);
    sea.connect(band).connect(seaGain).connect(this.droneGain);
    sea.start();
    lfo.start();
    swell.start();
    this.persistent.push(sea, lfo, swell);
  }

  /** 残響の応答。左右で別の雑音にして広がりを出す */
  private impulse(ctx: AudioContext, seconds: number) {
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3;
    }
    return buf;
  }

  /** 場面に合わせて海の音の色を変える。水中はこもらせて大きく、隆起は少し暗く */
  private applyScene(t: number) {
    const f = this.droneFilter, g = this.droneGain;
    if (!f || !g) return;
    f.frequency.setTargetAtTime(this.scene === "underwater" ? 320 : this.scene === "uplift" ? 600 : 900, t, 0.4);
    g.gain.setTargetAtTime(this.scene === "underwater" ? 0.9 : 0.5, t, 0.4);
  }

  /** 先の拍まで音を予約する。aheadは何秒先まで予約するか */
  private schedule(ahead = LOOKAHEAD) {
    const ctx = this.ctx;
    if (!this.on || !ctx || ctx.state !== "running") return;
    // タブを離れて戻ったときなどに遅れが大きければ、遅れを取り戻そうとせず今から刻み直す
    if (this.next < ctx.currentTime - 0.2) this.next = ctx.currentTime + 0.02;
    while (this.next < ctx.currentTime + ahead) {
      this.playStep(this.step, this.next);
      this.next += STEP_SECONDS;
      this.step++;
    }
  }

  private playStep(step: number, t: number) {
    const p = pattern(this.scene, step);
    const calm = this.scene === "underwater";
    if (p.kick) this.kick(t, calm ? 0.3 : 0.55);
    if (p.hat) this.hat(t, p.hat === 2);
    if (p.clap) this.clap(t);
    if (p.bass !== null) this.bass(t, p.bass, calm ? 260 : 1100);
    // 分散和音は、1音ごとに左右へ振る
    if (p.arp !== null) this.arp(t, p.arp, step % 2 ? 0.45 : -0.45);
    if (p.sonar) this.sonar(t);
    // 水深の音は、直近0.6秒のうちに届いた値だけ鳴らす（陸の上では知らせが来ないので休む）
    const d = this.depth;
    if (p.depth && d && this.ctx && this.ctx.currentTime - d.at < 0.6) this.note(t, d, step % 16 === 0);
  }

  /** 1回鳴らす音の部品をまとめて扱う。鳴り終わったら出力から切り離す（つないだままだと場面ごとに数百個たまる） */
  private oneShot(build: (ctx: AudioContext, out: AudioNode) => Built, pan = 0, sends: (AudioNode | null)[] = []) {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const out = ctx.createStereoPanner();
    out.pan.value = pan;
    out.connect(this.master);
    sends.forEach((s) => { if (s) out.connect(s); });
    const { sources, nodes } = build(ctx, out);
    const all: AudioNode[] = [out, ...nodes, ...sources];
    let playing = sources.length;
    const release = () => { if (--playing === 0) all.forEach((n) => n.disconnect()); };
    sources.forEach((s) => { s.onended = release; });
  }

  /** 減衰する音量。一気に立ち上げ、指数で消す */
  private env(ctx: AudioContext, t: number, peak: number, decay: number) {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
    return g;
  }

  /** キック：音の高さを急に下げる正弦波 */
  private kick(t: number, peak: number) {
    this.oneShot((ctx, out) => {
      const o = ctx.createOscillator();
      o.frequency.setValueAtTime(150, t);
      o.frequency.exponentialRampToValueAtTime(44, t + 0.1);
      const g = this.env(ctx, t, peak, 0.3);
      o.connect(g).connect(out);
      o.start(t);
      o.stop(t + 0.33);
      return { sources: [o], nodes: [g] };
    });
  }

  /** ハット：高い所だけを残した雑音。裏拍は長く伸ばす */
  private hat(t: number, open: boolean) {
    this.oneShot((ctx, out) => {
      const s = ctx.createBufferSource();
      s.buffer = this.noise;
      const hp = ctx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.value = open ? 6000 : 8000;
      const decay = open ? 0.13 : 0.035;
      const g = this.env(ctx, t, open ? 0.075 : 0.042, decay);
      s.connect(hp).connect(g).connect(out);
      s.start(t, Math.random());
      s.stop(t + decay + 0.02);
      return { sources: [s], nodes: [hp, g] };
    }, open ? 0.15 : (Math.random() - 0.5) * 0.6);
  }

  /** 手拍子：中ほどの高さの雑音を短く鳴らし、残響を付ける */
  private clap(t: number) {
    this.oneShot((ctx, out) => {
      const s = ctx.createBufferSource();
      s.buffer = this.noise;
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = 1700;
      bp.Q.value = 1.2;
      const g = this.env(ctx, t, 0.12, 0.13);
      s.connect(bp).connect(g).connect(out);
      s.start(t, Math.random());
      s.stop(t + 0.16);
      return { sources: [s], nodes: [bp, g] };
    }, 0, [this.reverb]);
  }

  /** 低音：鋸歯状波を共振の強いフィルターに通し、明るさを一気に閉じる。1オクターブ上の音は強める */
  private bass(t: number, semis: number, cutoff: number) {
    this.oneShot((ctx, out) => {
      const o = ctx.createOscillator();
      o.type = "sawtooth";
      o.frequency.value = noteToHz(BASS_ROOT + semis);
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.Q.value = 7;
      lp.frequency.setValueAtTime(cutoff * (semis >= 12 ? 1.5 : 1), t);
      lp.frequency.exponentialRampToValueAtTime(170, t + 0.11);
      const g = this.env(ctx, t, semis >= 12 ? 0.32 : 0.27, 0.13);
      o.connect(lp).connect(g).connect(out);
      o.start(t);
      o.stop(t + 0.15);
      return { sources: [o], nodes: [lp, g] };
    });
  }

  /** 分散和音：矩形波の短い音。反響で後ろに重なっていく */
  private arp(t: number, note: number, pan: number) {
    this.oneShot((ctx, out) => {
      const o = ctx.createOscillator();
      o.type = "square";
      o.frequency.value = noteToHz(note);
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.Q.value = 4;
      lp.frequency.setValueAtTime(3200, t);
      lp.frequency.exponentialRampToValueAtTime(700, t + 0.1);
      const g = this.env(ctx, t, 0.085, 0.12);
      o.connect(lp).connect(g).connect(out);
      o.start(t);
      o.stop(t + 0.14);
      return { sources: [o], nodes: [lp, g] };
    }, pan, [this.echo]);
  }

  /** ソナー：高い正弦波が少し下がりながら消え、反響で繰り返す */
  private sonar(t: number) {
    this.oneShot((ctx, out) => {
      const o = ctx.createOscillator();
      o.frequency.setValueAtTime(1480, t);
      o.frequency.exponentialRampToValueAtTime(1320, t + 0.5);
      const g = this.env(ctx, t, 0.12, 0.9);
      o.connect(g).connect(out);
      o.start(t);
      o.stop(t + 0.95);
      return { sources: [o], nodes: [g] };
    }, 0, [this.echo, this.reverb]);
  }

  /** 水深の音：矩形波を共振の強いフィルターに通し、水深でフィルターの明るさを変える */
  private note(t: number, d: DepthState, accent: boolean) {
    const hz = noteToHz(d.note);
    this.oneShot((ctx, out) => {
      const sources: AudioScheduledSourceNode[] = [];
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.Q.value = 9;
      lp.frequency.setValueAtTime(d.cutoff * (accent ? 1.6 : 1), t);
      lp.frequency.exponentialRampToValueAtTime(Math.max(200, d.cutoff * 0.25), t + 0.14);
      const g = this.env(ctx, t, accent ? 0.16 : 0.11, 0.16);
      lp.connect(g).connect(out);
      const voices: [OscillatorType, number][] = [["square", hz]];
      // 必要水深より浅い：半音上の鋸歯状波を重ねて濁らせる
      if (d.short) voices.push(["sawtooth", hz * 2 ** (1 / 12)]);
      for (const [type, f] of voices) {
        const o = ctx.createOscillator();
        o.type = type;
        o.frequency.value = f;
        o.connect(lp);
        o.start(t);
        o.stop(t + 0.18);
        sources.push(o);
      }
      return { sources, nodes: [lp, g] };
    }, d.pan, [this.echo]);
  }

  /** 操作の電子音：短い正弦波 */
  private blip(hz: number, t: number, decay: number) {
    this.oneShot((ctx, out) => {
      const o = ctx.createOscillator();
      o.type = "sine";
      o.frequency.value = hz;
      const g = this.env(ctx, t, 0.09, decay);
      o.connect(g).connect(out);
      o.start(t);
      o.stop(t + decay + 0.02);
      return { sources: [o], nodes: [g] };
    }, 0, [this.reverb]);
  }

  /** 場面の切り替え：雑音の高さを下から上へ掃く */
  private sweep(t: number) {
    this.oneShot((ctx, out) => {
      const s = ctx.createBufferSource();
      s.buffer = this.noise;
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.Q.value = 6;
      bp.frequency.setValueAtTime(250, t);
      bp.frequency.exponentialRampToValueAtTime(5000, t + 0.5);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.12, t + 0.35);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
      s.connect(bp).connect(g).connect(out);
      s.start(t);
      s.stop(t + 0.62);
      return { sources: [s], nodes: [bp, g] };
    }, 0, [this.reverb]);
  }

  /** 地震の隆起：低い唸りが高まり、収まる */
  private rumble(t: number, seconds: number) {
    this.oneShot((ctx, out) => {
      const s = ctx.createBufferSource();
      s.buffer = this.noise;
      s.loop = true;
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = 140;
      const sub = ctx.createOscillator();
      sub.frequency.setValueAtTime(34, t);
      sub.frequency.linearRampToValueAtTime(52, t + seconds);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.45, t + seconds * 0.8);
      g.gain.exponentialRampToValueAtTime(0.0001, t + seconds + 1.5);
      s.connect(lp).connect(g);
      sub.connect(g);
      g.connect(out);
      s.start(t);
      sub.start(t);
      s.stop(t + seconds + 1.6);
      sub.stop(t + seconds + 1.6);
      return { sources: [s, sub], nodes: [lp, g] };
    }, 0, [this.reverb]);
  }
}
