// 描くのが追いつかない端末で、画素の密度を下げる判断。Three.jsに依存しない計算なので、テストで確かめられる

/** 1度に測るコマの数と、これより長くかかるなら遅いとみなす1コマの時間（ミリ秒） */
const FRAMES = 45;
const SLOW = 26;
/** 1度に下げる割合（画素の数はおよそ半分になる）と、密度の下限 */
const STEP = 0.7;
export const MIN_RATIO = 0.75;
/** 元に戻したときより何倍遅くなったら、もう一度下げてみるか */
const AGAIN = 1.4;

/**
 * 遅いコマが続いたら密度を下げる。下げても速くならなければ、描く重さのせいではない
 * （省電力の設定などで、端末が描く回数を抑えている）ので、元の密度に戻す。場面が替わって、そのときより目立って遅くなったら、測り直す
 */
export class Pace {
  private frames: number[] = [];
  /** 下げる前の密度と、1コマの時間 */
  private before: { ratio: number; ms: number } | null = null;
  /** 密度を下げても縮まらなかった、1コマの時間 */
  private held = 0;

  /** baseは、ふだんの密度。それより細かく描き始めたときは、まずbaseまで下げて、追いつくかを見る */
  constructor(public ratio: number, private base = ratio) {}

  /** 1コマにかかった時間を伝える。密度を変えたらtrueを返す */
  push(ms: number): boolean {
    if (this.frames.push(ms) < FRAMES) return false;
    // 真ん中の値で比べる。読み込みなどで1〜2コマだけ引っかかっても、遅い端末とは見なさない
    const typical = this.frames.sort((a, b) => a - b)[FRAMES >> 1], { before } = this;
    this.frames = [];
    this.before = null;
    // 速くなったとみなす境。baseまでの1段は下げ幅がまちまちなので、減らした画素の割合に合わせる
    if (before && typical > before.ms * (this.ratio < this.base ? 0.88 : 1 - 0.24 * (1 - (this.ratio / before.ratio) ** 2))) { this.held = before.ms; this.ratio = before.ratio; return true; }
    if (before) this.held = 0;
    if (typical <= Math.max(SLOW, this.held * AGAIN) || this.ratio <= MIN_RATIO) return false;
    this.before = { ratio: this.ratio, ms: typical };
    this.ratio = Math.max(this.ratio > this.base ? this.base : MIN_RATIO, this.ratio * STEP);
    return true;
  }
}
