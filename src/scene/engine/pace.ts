// 描くのが追いつかない端末で、画素の密度を下げる判断。Three.jsに依存しない計算なので、テストで確かめられる

/** 1度に測るコマの数と、これより長くかかるなら遅いとみなす1コマの時間（ミリ秒） */
const FRAMES = 45;
const SLOW = 26;
/** 1度に下げる割合（画素の数はおよそ半分になる）と、密度の下限 */
const STEP = 0.7;
export const MIN_RATIO = 0.75;

/**
 * 遅いコマが続いたら密度を下げる。下げても速くならなければ、描く重さのせいではない
 * （省電力の設定などで、端末が描く回数を抑えている）ので、元の密度に戻して、以後は変えない
 */
export class Pace {
  private total = 0;
  private count = 0;
  /** 下げる前の密度と、1コマの時間 */
  private before: { ratio: number; ms: number } | null = null;
  private settled = false;

  /** baseは、ふだんの密度。それより細かく描き始めたときは、まずbaseまで下げて、追いつくかを見る */
  constructor(public ratio: number, private base = ratio) {}

  /** 1コマにかかった時間を伝える。密度を変えたらtrueを返す */
  push(ms: number): boolean {
    if (this.settled) return false;
    this.total += ms;
    if (++this.count < FRAMES) return false;
    const mean = this.total / FRAMES, { before } = this;
    this.total = this.count = 0;
    this.before = null;
    // 速くなったとみなす境。baseまでの1段は下げ幅がまちまちなので、減らした画素の割合に合わせる
    if (before && mean > before.ms * (this.ratio < this.base ? 0.88 : 1 - 0.24 * (1 - (this.ratio / before.ratio) ** 2))) { this.settled = true; this.ratio = before.ratio; return true; }
    if (mean <= SLOW || this.ratio <= MIN_RATIO) return false;
    this.before = { ratio: this.ratio, ms: mean };
    this.ratio = Math.max(this.ratio > this.base ? this.base : MIN_RATIO, this.ratio * STEP);
    return true;
  }
}
