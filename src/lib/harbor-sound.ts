// 展示会モードと、潜る画面の音。波の音と、ゆっくり移り変わる和音を中心にした静かな音にする。
// - 海：寄せて返す波の音。場面によって近さを変え、水の下ではこもらせる
// - 和音：8秒ごとに移り変わる柔らかい音。拍は刻まない
// - 鈴：和音の上に、間を空けて置く丸い音
// - 水深：航跡の場面では鈴の代わりに、船の真下の水深を音の高さにする（浅いほど高い）
// - 必要水深より浅い所：わずかに高さのずれた音を重ね、うなりで知らせる
// - 場面の切り替え：波がひとつ寄せる音。前の場面の和音と鈴は、ここで絞る
// - 潜る画面：深く潜るほど全体をこもらせ、画面の泡に合わせて息の音を足す
// ブラウザは操作なしに音を出せないので、利用者が押したときに初めてAudioContextを作る。画面を離れている間は止める
import { breath } from "./breath-sound";

/** 5音音階（ド・レ・ミ・ソ・ラ）。どの音が続いても濁らない */
const PENTATONIC = [0, 2, 4, 7, 9];
/** 水深の音の、いちばん深い所の音（MIDIの番号。60＝C4） */
const BOTTOM_NOTE = 60;
/** 水深を何段に分けるか（5音×2オクターブと、その上のド） */
const DEPTH_STEPS = 11;
/** 水深の音を付ける範囲（m）。これより深い所は、いちばん低い音にする */
export const DEEP = 10;

/** 音を置く目の長さ（秒） */
const STEP_SECONDS = 0.5;
/** 和音が移り変わるまでの目の数（8秒） */
export const CHORD_STEPS = 16;
/** 先に予約しておく時間（秒）。描画で主の処理が詰まったり、タブが裏に回ったりしても途切れないよう、長めに取る */
const LOOKAHEAD = 1.5;

/** 水深の音の間隔（秒）。測るたびに鳴らすとせわしないので、間を空ける */
const PING_SECONDS = 0.9;

/** 水深（m）を音の高さ（MIDIの番号）にする。浅いほど高い */
export function depthToNote(d: number): number {
  const k = Math.round((1 - Math.min(DEEP, Math.max(0, d)) / DEEP) * (DEPTH_STEPS - 1)); // 下から数えた段
  return BOTTOM_NOTE + 12 * Math.floor(k / PENTATONIC.length) + PENTATONIC[k % PENTATONIC.length];
}

export const noteToHz = (note: number) => 440 * 2 ** ((note - 69) / 12);

/** 深く潜ったときに、残す音の高さの上限（Hz）。水面のすぐ下と、いちばん深い所 */
const MUFFLE = { top: 4200, bottom: 500, meters: 7 };
/** こもらせないときの上限（Hz）。人の耳に聞こえる範囲をすべて残す */
const OPEN = 20_000;

/** 水深（m）で、どの高さまで音を残すか（Hz）。深いほど、高い音から消えてこもる */
export const muffleAt = (depth: number) => Math.max(MUFFLE.bottom, MUFFLE.top * Math.exp(-Math.max(0, depth) / MUFFLE.meters));

/** 音の場面の種類。前の7つは展示会モード、dive- で始まる3つは潜る画面。場面ごとに音の重ね方を変える */
export type SoundScene = "harbor" | "track" | "underwater" | "need" | "future" | "dusk" | "uplift" | "dive-harbor" | "dive-cave" | "dive-reef";

interface Score {
  /** 順に移り変わる和音（MIDIの番号。低い順） */
  chords: readonly (readonly number[])[];
  /** 鈴を置く目と、その音（MIDIの番号）。和音ひとつぶんの長さの並びを、順に使う。和音と数を変えると、同じ重なりがすぐには戻らない */
  bells: readonly Readonly<Record<number, number>>[];
  /** 和音の明るさ（Hz。これより高い音を削る） */
  tone: number;
  /** 波の音の大きさと明るさ（Hz） */
  sea: number;
  seaTone: number;
  /** 響きの広さ（ふつうは1） */
  room?: number;
  /** 潜る画面の場面。水深でこもらせ、息の音を出す */
  dive?: boolean;
}

/** 場面ごとの音の作り。どの和音も、水深の音と同じ5音の上に重ねて濁らないように選ぶ */
export const SCORE: Record<SoundScene, Score> = {
  // 港の全景：波を近くに聞かせる
  harbor: { chords: [[41, 53, 57, 60, 67], [40, 52, 55, 60, 62]], bells: [{ 4: 72, 7: 76, 12: 79 }], tone: 1100, sea: 1, seaTone: 1500 },
  // 航跡：水深の音が主役なので、鈴は休む
  track: { chords: [[45, 52, 55, 60, 64], [41, 53, 57, 60, 64]], bells: [], tone: 900, sea: 0.7, seaTone: 1300 },
  // 水の下：海も和音もこもらせる
  underwater: { chords: [[38, 50, 53, 57, 64], [45, 52, 55, 60, 64]], bells: [{ 6: 69, 13: 76 }], tone: 520, sea: 0.6, seaTone: 260 },
  // 判定と計画：説明を読む場面なので、波を遠ざける
  need: { chords: [[45, 52, 55, 59, 64], [43, 50, 55, 60, 62]], bells: [{ 5: 76, 11: 72 }], tone: 900, sea: 0.45, seaTone: 1000 },
  future: { chords: [[41, 53, 57, 60, 64], [43, 50, 55, 57, 62]], bells: [{ 4: 74, 9: 79 }], tone: 1000, sea: 0.45, seaTone: 1000 },
  // 日の入り：低めの和音で暖かく
  dusk: { chords: [[36, 48, 55, 59, 64], [41, 48, 57, 60, 64]], bells: [{ 6: 67, 12: 72 }], tone: 800, sea: 0.85, seaTone: 1100 },
  // 能登の隆起：実際の災害を扱うので、鈴も地鳴りのような効果音も置かず、低い和音と遠い波だけにする
  uplift: { chords: [[33, 45, 52, 59]], bells: [], tone: 420, sea: 0.35, seaTone: 600 },
  // ここから潜る画面。展示会モードより長く聞くので、和音と鈴の並びを増やす
  // 福田漁港の海の下：低く静かに
  "dive-harbor": { chords: [[38, 50, 53, 57, 64], [45, 52, 55, 60, 64], [41, 53, 57, 60, 67], [43, 50, 55, 60, 62]], bells: [{ 6: 69, 13: 76 }, { 9: 72 }, { 5: 74, 12: 67 }], tone: 760, sea: 0.5, seaTone: 300, dive: true },
  // 青の洞窟：音を減らして間を空け、岩の部屋に長く響かせる
  "dive-cave": { chords: [[38, 45, 52, 57, 64], [41, 48, 55, 60, 64], [33, 45, 52, 59, 64], [43, 50, 57, 62, 64]], bells: [{ 6: 76 }, { 4: 81, 11: 74 }, { 9: 79 }], tone: 820, sea: 0.35, seaTone: 340, room: 1.6, dive: true },
  // 南国の海：明るい和音と、多めの鈴
  "dive-reef": { chords: [[41, 53, 57, 60, 64], [36, 48, 55, 59, 62], [45, 52, 55, 60, 67], [43, 50, 55, 57, 62]], bells: [{ 3: 72, 7: 76, 12: 81 }, { 5: 79, 11: 74 }, { 4: 76, 8: 72, 13: 79 }], tone: 1250, sea: 0.5, seaTone: 460, dive: true },
};

/** 何番目の目で、何を鳴らすか。場面の作りをテストで確かめられるよう、音を出す所から分けておく */
export function plan(scene: SoundScene, step: number) {
  const { chords, bells } = SCORE[scene], s = step % CHORD_STEPS, bar = Math.floor(step / CHORD_STEPS);
  return {
    /** 新しく始める和音（nullは今の和音のまま） */
    chord: s === 0 ? chords[bar % chords.length] : null,
    /** 鈴の音（nullは休み） */
    bell: bells[bar % bells.length]?.[s] ?? null,
    /** 波がひとつ寄せる。和音の頭とはずらす */
    wave: s === 10,
  };
}

type Built = { sources: AudioScheduledSourceNode[]; nodes: AudioNode[] };

/**
 * iPhoneは、消音にしていると、Webページの作る音も消す。利用者が「サウンド」を押したときだけ、音楽と同じ扱いにして鳴らす。
 * 止めたら元へ戻し、ほかのアプリの音を妨げない（対応していないブラウザでは何もしない）
 */
function claimSpeaker(on: boolean) {
  const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
  if (session) session.type = on ? "playback" : "auto";
}

export class HarborSound {
  private ctx: AudioContext | null = null;
  private on = false;
  private master: GainNode | null = null;
  /** 和音・鈴・波が通る口。潜る画面では、水深に合わせて高い音を削る */
  private water: BiquadFilterNode | null = null;
  private depth = 0;
  /** 空間の残響へ送る口 */
  private reverb: GainNode | null = null;
  private sea: GainNode | null = null;
  private seaFilter: BiquadFilterNode | null = null;
  /** 今の場面の和音・鈴・息の音の通り道。場面が変わったら丸ごと絞り、先に予約した音も次の場面へ持ち越さない */
  private layer: { pads: GainNode; bells: GainNode; breath: GainNode; cut: () => void } | null = null;
  /** 今鳴っている和音を消すための音量。次の和音が始まるときに下げる */
  private pad: GainNode | null = null;
  /** 主音量の動き（from から to へ、at から seconds かけて）。途中で向きを変えるとき、今の大きさを計算するのに使う */
  private fade = { from: 0, to: 0, at: 0, seconds: 1 };
  private noise: AudioBuffer | null = null;
  private persistent: AudioScheduledSourceNode[] = [];
  private scene: SoundScene = "harbor";
  /** 水深の音と、そのうち必要水深より浅い所の音を、最後に鳴らした時刻（秒） */
  private pinged = -Infinity;
  private warned = -Infinity;
  private timer = 0;
  private stopping = 0;
  private step = 0;
  private next = 0;
  /** 音が止まっている間に、場面が変わったか */
  private moved = false;

  /** 音を出す。利用者の操作（クリック）の中で呼ぶ */
  enable() {
    if (!this.ctx) this.build();
    const ctx = this.ctx!, t = ctx.currentTime;
    void ctx.resume();
    this.on = true;
    this.moved = false;
    window.clearTimeout(this.stopping);
    this.fadeMaster(0.85, t, 0.25);
    this.newLayer(t);
    // オンになったことを、その場で耳で分かるようにする（上がる2音）
    this.bell(t + 0.15, 72);
    this.bell(t + 0.45, 79);
    this.begin(t + 0.1);
    window.clearInterval(this.timer);
    this.timer = window.setInterval(() => this.schedule(), 200);
    claimSpeaker(true);
    document.addEventListener("visibilitychange", this.wake);
    document.addEventListener("pointerup", this.wake);
  }

  /** 画面を離れたら止め、戻ったら続きから鳴らす。電話などで止められた音も、戻ったときか、次に触れたときに鳴らし直す */
  private wake = () => {
    const ctx = this.ctx;
    if (!this.on || !ctx) return;
    if (document.hidden) void ctx.suspend();
    else if (ctx.state !== "running") void ctx.resume();
  };

  /** 画面を離れたときの見張りをやめ、iPhoneの音の扱いを元に戻す */
  private letGo() {
    document.removeEventListener("visibilitychange", this.wake);
    document.removeEventListener("pointerup", this.wake);
    claimSpeaker(false);
  }

  disable() {
    if (this.on) this.letGo();
    this.on = false;
    window.clearInterval(this.timer);
    window.clearTimeout(this.stopping);
    const ctx = this.ctx;
    if (!ctx) return;
    this.fadeMaster(0, ctx.currentTime, 0.9);
    this.stopping = window.setTimeout(() => void ctx.suspend(), 1000);
  }

  /**
   * 場面が変わったとき。波をひとつ寄せ、次の場面の和音へゆっくり移る。
   * 画面を離れて止まっている間は、場面が何度変わっても覚えておくだけにし、鳴り始めたときに1回だけ移る（音の時計が止まっているので、予約すると同じ時刻に積み重なる）
   */
  setScene(scene: SoundScene) {
    this.scene = scene;
    if (!this.on || !this.ctx) return;
    if (this.ctx.state === "running") this.enter(); else this.moved = true;
  }

  private enter() {
    const t = this.ctx!.currentTime;
    this.moved = false;
    this.newLayer(t);
    this.wave(t, 0.8);
    this.begin(t + 0.3);
  }

  /** 船の真下の水深（m）を測ったとき。航跡の場面だけ、その場で鳴らす。shortは必要水深より浅いか、panは画面の左右の位置（-1〜1） */
  ping(depth: number, short: boolean, pan = 0) {
    const ctx = this.ctx;
    if (!this.on || this.scene !== "track" || !ctx || ctx.state !== "running") return;
    // 浅い所の知らせは、直前にふつうの水深の音を鳴らしていても捨てない
    if (ctx.currentTime - (short ? this.warned : this.pinged) < PING_SECONDS) return;
    this.pinged = ctx.currentTime;
    if (short) this.warned = ctx.currentTime;
    this.bell(ctx.currentTime + 0.02, depthToNote(depth), Math.max(-1, Math.min(1, pan)) * 0.6, short);
  }

  /** 潜っている深さ（m）。深いほどこもらせる */
  setDepth(depth: number) {
    if (Math.abs(depth - this.depth) < 0.2) return;
    this.depth = depth;
    if (this.on && this.ctx) this.muffle(this.ctx.currentTime);
  }

  /** 画面で息を吐き始めたとき。secondsは、泡が出ている長さ */
  breathe(seconds: number) {
    const ctx = this.ctx;
    if (!this.on || !SCORE[this.scene].dive || !ctx || ctx.state !== "running") return;
    this.oneShot((c, out) => breath(c, out, this.noise, c.currentTime + 0.02, seconds), 0, this.layer?.breath);
  }

  /** 片付ける。鳴っているときは、途中で切れて雑音にならないように、短く絞ってから閉じる */
  dispose() {
    if (this.on) this.letGo();
    this.on = false;
    window.clearInterval(this.timer);
    window.clearTimeout(this.stopping);
    const ctx = this.ctx, always = this.persistent;
    if (!ctx) return;
    const end = () => {
      always.forEach((s) => { try { s.stop(); } catch { /* 止まっていれば何もしない */ } });
      void ctx.close();
    };
    if (ctx.state === "running") { this.fadeMaster(0, ctx.currentTime, 0.25); window.setTimeout(end, 300); } else end();
    this.ctx = this.layer = this.pad = null;
    this.persistent = [];
  }

  // ---- ここから内部の処理 ----

  /** 主音量を動かす。今の大きさは、ブラウザによって読み取れる値が違うので、前の動きから計算する */
  private fadeMaster(to: number, t: number, seconds: number) {
    const f = this.fade, g = this.master!.gain, now = f.from + (f.to - f.from) * Math.min(1, Math.max(0, (t - f.at) / f.seconds));
    this.fade = { from: now, to, at: t, seconds };
    g.cancelScheduledValues(t);
    g.setValueAtTime(now, t);
    g.linearRampToValueAtTime(to, t + seconds);
  }

  private muffle(t: number) {
    const f = this.water!.frequency;
    f.cancelScheduledValues(t);
    f.setTargetAtTime(SCORE[this.scene].dive ? muffleAt(this.depth) : OPEN, t, 0.4);
  }

  /** 場面ひとつぶんの通り道に差し替える。前の場面の音は、予約したものも含めて絞ってから切り離す */
  private newLayer(t: number) {
    const ctx = this.ctx!, old = this.layer;
    if (old) {
      old.pads.gain.setTargetAtTime(0, t, 0.7);
      old.bells.gain.setTargetAtTime(0, t, 0.08);
      old.breath.gain.setTargetAtTime(0, t, 0.3);
      window.setTimeout(old.cut, 6000);
    }
    const parts: AudioNode[] = [], { room = 1 } = SCORE[this.scene];
    const make = (send: number, to: AudioNode = this.water!) => {
      const g = ctx.createGain(), wet = ctx.createGain();
      wet.gain.value = send;
      g.connect(to);
      g.connect(wet).connect(this.reverb!);
      parts.push(g, wet);
      return g;
    };
    this.layer = { pads: make(0.7 * room), bells: make(0.9 * room), breath: make(0.12 * room, this.master!), cut: () => parts.forEach((n) => n.disconnect()) };
    this.pad = null;
  }

  /** 音の通り道を作る：各音 →（残響へも送る）→ 水のこもり → 主音量 → 圧縮 → スピーカー。息の音は耳のそばで鳴るので、こもらせない */
  private build() {
    const ctx = new AudioContext();
    this.ctx = ctx;
    this.fade = { from: 0, to: 0, at: 0, seconds: 1 };
    ctx.onstatechange = () => { if (this.on && this.moved && this.ctx === ctx && ctx.state === "running") this.enter(); };
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.ratio.value = 3;
    comp.connect(ctx.destination);
    this.master = ctx.createGain();
    this.master.gain.value = 0;
    this.master.connect(comp);
    this.water = ctx.createBiquadFilter();
    this.water.type = "lowpass";
    this.water.frequency.value = OPEN;
    this.water.connect(this.master);

    // 残響：減衰する雑音を応答にして畳み込む（外部の音源ファイルを読まない）
    this.reverb = ctx.createGain();
    const conv = ctx.createConvolver(), wet = ctx.createGain();
    conv.buffer = this.impulse(ctx, 4.5);
    wet.gain.value = 0.55;
    this.reverb.connect(conv).connect(wet).connect(this.water);

    // 海：絶えず鳴る遠い波と、ときどき寄せる波（wave）を、同じ音量とフィルターに通す
    this.noise = this.softNoise(ctx, 7);
    this.sea = ctx.createGain();
    this.sea.gain.value = 0;
    this.seaFilter = ctx.createBiquadFilter();
    this.seaFilter.type = "lowpass";
    this.seaFilter.frequency.value = 1000;
    this.seaFilter.connect(this.sea).connect(this.water);
    const far = ctx.createBufferSource(), farGain = ctx.createGain();
    far.buffer = this.noise;
    far.loop = true;
    farGain.gain.value = 0.1;
    far.connect(farGain).connect(this.seaFilter);
    // 大きさを、周期の違う2つの揺れでゆっくり上下させる
    for (const [hz, amount] of [[0.071, 0.035], [0.113, 0.025]] as const) {
      const lfo = ctx.createOscillator(), by = ctx.createGain();
      lfo.frequency.value = hz;
      by.gain.value = amount;
      lfo.connect(by).connect(farGain.gain);
      lfo.start();
      this.persistent.push(lfo);
    }
    far.start();
    this.persistent.push(far);
  }

  /** 残響の応答。左右で別の雑音にして広がりを出し、後ろほど高い音を削って柔らかくする */
  private impulse(ctx: AudioContext, seconds: number) {
    const len = Math.floor(ctx.sampleRate * seconds), buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0, last = 0; i < len; i++) {
        const k = 1 - i / len;
        last += (Math.random() * 2 - 1 - last) * (0.08 + 0.5 * k ** 4);
        d[i] = last * k ** 3;
      }
    }
    return buf;
  }

  /** 波に使う雑音。高い音ほど弱くして、耳に刺さらないようにする。終わりを始めに重ね、くり返しの継ぎ目を消す */
  private softNoise(ctx: AudioContext, seconds: number) {
    const len = Math.floor(ctx.sampleRate * seconds), lap = Math.floor(ctx.sampleRate * 0.5);
    const raw = new Float32Array(len + lap);
    for (let i = 0, slow = 0, mid = 0; i < raw.length; i++) {
      const w = Math.random() * 2 - 1;
      slow += (w - slow) * 0.02;
      mid += (w - mid) * 0.2;
      raw[i] = slow * 3 + mid * 0.9 + w * 0.08;
    }
    const buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) { const k = Math.min(1, i / lap); d[i] = raw[i] * Math.sqrt(k) + (i < lap ? raw[len + i] * Math.sqrt(1 - k) : 0); }
    return buf;
  }

  /** 今の場面の最初の和音から始める */
  private begin(t: number) {
    const { sea, seaTone } = SCORE[this.scene];
    this.sea!.gain.setTargetAtTime(sea, t, 1);
    this.seaFilter!.frequency.setTargetAtTime(seaTone, t, 1);
    this.muffle(t);
    this.step = 0;
    this.next = t;
    this.schedule();
  }

  /** 先の目まで音を予約する */
  private schedule() {
    const ctx = this.ctx;
    if (!this.on || !ctx || ctx.state === "closed") return;
    // タブを離れて戻ったときなどに遅れが大きければ、遅れを取り戻そうとせず今から置き直す
    if (this.next < ctx.currentTime - 0.2) this.next = ctx.currentTime + 0.05;
    for (; this.next < ctx.currentTime + LOOKAHEAD; this.next += STEP_SECONDS, this.step++) this.play(this.step, this.next);
  }

  private play(step: number, t: number) {
    const p = plan(this.scene, step);
    if (p.chord) this.chord(t, p.chord, SCORE[this.scene].tone);
    if (p.bell !== null) this.bell(t, p.bell, step % 4 < 2 ? -0.3 : 0.3);
    if (p.wave) this.wave(t, 0.6);
  }

  /** 1回鳴らす音の部品をまとめて扱う。鳴り終わったら出力から切り離す（つないだままだと増え続ける） */
  private oneShot(build: (ctx: AudioContext, out: AudioNode) => Built, pan: number, to: AudioNode | null | undefined) {
    const ctx = this.ctx;
    if (!ctx || !to) return;
    const out = ctx.createStereoPanner(), all: AudioNode[] = [out];
    out.pan.value = pan;
    out.connect(to);
    const { sources, nodes } = build(ctx, out);
    all.push(...nodes, ...sources);
    let playing = sources.length;
    const release = () => { if (--playing === 0) all.forEach((n) => n.disconnect()); };
    sources.forEach((s) => { s.onended = release; });
  }

  /** 和音：わずかに高さをずらした三角波を重ね、3秒かけて立ち上げる。前の和音は入れ替わりに消えていく */
  private chord(t: number, notes: readonly number[], tone: number) {
    const hold = CHORD_STEPS * STEP_SECONDS, end = t + hold + 4;
    this.fadePad(t, 1.6);
    this.oneShot((ctx, out) => {
      const sources: AudioScheduledSourceNode[] = [];
      const lp = ctx.createBiquadFilter(), g = ctx.createGain(), fade = ctx.createGain();   // g は立ち上げ、fade は消すとき用
      lp.type = "lowpass";
      lp.frequency.setValueAtTime(tone * 0.6, t);
      lp.frequency.linearRampToValueAtTime(tone, t + hold / 2);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(1, t + 3);
      lp.connect(g).connect(fade).connect(out);
      const nodes: AudioNode[] = [lp, g, fade];
      notes.forEach((note, i) => {
        const v = ctx.createGain();
        v.gain.value = i === 0 ? 0.075 : 0.034;
        v.connect(lp);
        nodes.push(v);
        for (const cents of i === 0 ? [0] : [-5, 5]) {
          const o = ctx.createOscillator();
          o.type = i === 0 ? "sine" : "triangle";
          o.frequency.value = noteToHz(note) * 2 ** (cents / 1200);
          o.connect(v);
          o.start(t);
          o.stop(end);
          sources.push(o);
        }
      });
      this.pad = fade;
      return { sources, nodes };
    }, 0, this.layer?.pads);
  }

  /** 鳴っている和音を消していく。seconds は、およそ3分の1まで下がる時間 */
  private fadePad(t: number, seconds: number) {
    this.pad?.gain.setTargetAtTime(0, t, seconds);
    this.pad = null;
  }

  /** 鈴：丸い音を柔らかく立ち上げ、長く響かせる。beat なら、わずかに高い音を重ねてうならせる */
  private bell(t: number, note: number, pan = 0, beat = false) {
    this.oneShot((ctx, out) => {
      const sources: AudioScheduledSourceNode[] = [], nodes: AudioNode[] = [], hz = noteToHz(note);
      const voices: [number, number, number][] = [[hz, 0.05, 2.6], [hz * 2, 0.01, 1.2]];
      if (beat) voices.push([hz * 2 ** (16 / 1200), 0.045, 2.6]);
      for (const [f, peak, decay] of voices) {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = "sine";
        o.frequency.value = f;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(peak, t + 0.03);
        g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
        o.connect(g).connect(out);
        o.start(t);
        o.stop(t + decay + 0.05);
        sources.push(o);
        nodes.push(g);
      }
      return { sources, nodes };
    }, pan, this.layer?.bells);
  }

  /** 波がひとつ寄せて、引いていく */
  private wave(t: number, peak: number) {
    this.oneShot((ctx, out) => {
      const s = ctx.createBufferSource(), g = ctx.createGain();
      s.buffer = this.noise;
      s.loop = true;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(peak * 0.25, t + 2.2);
      g.gain.setTargetAtTime(0, t + 2.2, 1.3);
      s.connect(g).connect(out);
      s.start(t, Math.random() * 6);
      s.stop(t + 9);
      return { sources: [s], nodes: [g] };
    }, (Math.random() - 0.5) * 0.8, this.seaFilter);
  }
}
