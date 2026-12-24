// 携帯の画面で、一覧と詳細の板をどの高さで止めるか。どの高さでも、上に3Dの見える所を残す
export const SIZES = ["peek", "half", "large"] as const;
export type BoardSize = (typeof SIZES)[number];
export type Heights = Record<BoardSize, number>;

/** 画面の下の帯と、板のまわりの余白（compact.css の --foot と --gap） */
const FOOT = 28, GAP = 8;
/** いちばん広げたときに、板の上に残す高さ（見出しと、3Dの見える所） */
const KEEP = 230;

/** peek は、板をたたんだときに見せたい高さ。横長の画面では板を左に寄せるので、たたむか、縦いっぱいかの2つになる */
export function boardHeights({ width, height }: { width: number; height: number }, peek: number): Heights {
  if (width > height) {
    const full = height - FOOT - GAP * 2;
    return { peek: Math.min(peek, full), half: full, large: full };
  }
  const half = Math.round(height * 0.44), large = Math.max(half, Math.round(Math.min(height * 0.74, height - FOOT - KEEP)));
  return { peek: Math.min(peek, Math.round(half * 0.7)), half, large };
}

/** 指を離したときに止まる高さ。勢いよく払ったときは、その先でいちばん近い所にする。speed は1ミリ秒に動いた画素（上が正） */
export function settle(h: number, speed: number, heights: Heights): BoardSize {
  const aim = h + speed * 180;
  return SIZES.reduce((best, s) => (Math.abs(heights[s] - aim) < Math.abs(heights[best] - aim) ? s : best));
}

/** 端を押したときに移る高さ。引かなくても、どの高さにもできるように一巡する */
export function nextSize(size: BoardSize, heights: Heights): BoardSize {
  const i = SIZES.indexOf(size), up = SIZES.slice(i + 1).find((s) => heights[s] > heights[size]);
  return up ?? "peek";
}
