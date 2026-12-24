// 断面図：始点Aからの距離（横）と水深（縦、下ほど深い）。陸と測っていない所では線を切る。
// 必要水深を渡すと、足りない所（海底が必要水深より上に出ている所）を塗り、掘る範囲が分かるようにする
import { useId, type PointerEvent } from "react";

export interface ChartPoint { distance: number; depth: number }

const W = 340, H = 172, PAD = { l: 34, r: 10, t: 16, b: 24 };

/** 目盛りの間隔。4〜6本くらいになる、切りのよい値を選ぶ */
function stepFor(range: number, count: number) {
  const raw = range / count, base = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 5, 10].map((k) => k * base).find((v) => v >= raw)!;
}

export function ProfileChart<P extends ChartPoint>({ profile, need, compare, onProbe }: {
  profile: P[];
  /** 必要水深（m） */
  need?: number | null;
  /** 重ねて見比べる断面（何年後の見込み・掘ったあと） */
  compare?: { points: ChartPoint[]; label: string } | null;
  /** 図の上を指したときに、その点を知らせる（3Dに印を出すため） */
  onProbe?: (p: P | null) => void;
}) {
  const clip = useId();
  const water = profile.filter((p) => !Number.isNaN(p.depth));
  const deepestDepth = Math.max(need ?? 0, ...water.map((p) => p.depth), ...(compare?.points ?? []).map((p) => (Number.isNaN(p.depth) ? 0 : p.depth)));
  const maxD = Math.max(4, deepestDepth * 1.12), maxX = profile.at(-1)?.distance || 1;
  const sx = (d: number) => PAD.l + (d / maxX) * (W - PAD.l - PAD.r);
  const sy = (d: number) => PAD.t + (Math.max(0, d) / maxD) * (H - PAD.t - PAD.b);

  // 陸や測っていない所（NaN）で途切れるごとに、別の線にする
  const runsOf = (points: ChartPoint[]) => {
    const runs: ChartPoint[][] = [];
    let cur: ChartPoint[] = [];
    for (const p of points) {
      if (Number.isNaN(p.depth)) { if (cur.length) runs.push(cur); cur = []; } else cur.push(p);
    }
    if (cur.length) runs.push(cur);
    return runs;
  };
  const path = (r: ChartPoint[]) => r.map((p, j) => `${j ? "L" : "M"}${sx(p.distance).toFixed(1)},${sy(p.depth).toFixed(1)}`).join(" ");
  const runs = runsOf(profile), floor = H - PAD.b;
  const deepest = water.reduce((a, b) => (b.depth > a.depth ? b : a), water[0]);
  const shallowest = water.reduce((a, b) => (b.depth < a.depth ? b : a), water[0]);
  const everyD = stepFor(maxD, 4), everyX = stepFor(maxX, 5);
  const depths = Array.from({ length: Math.floor(maxD / everyD) + 1 }, (_, i) => i * everyD);
  const across = Array.from({ length: Math.floor(maxX / everyX) + 1 }, (_, i) => i * everyX);

  const probe = (e: PointerEvent<SVGSVGElement>) => {
    if (!onProbe) return;
    const r = e.currentTarget.getBoundingClientRect(), d = ((((e.clientX - r.left) / r.width) * W - PAD.l) / (W - PAD.l - PAD.r)) * maxX;
    onProbe(d < 0 || d > maxX ? null : profile.reduce((a, b) => (Math.abs(b.distance - d) < Math.abs(a.distance - d) ? b : a)));
  };

  return (
    <figure className="profile">
      <svg
        viewBox={`0 0 ${W} ${H}`} role="img" onPointerMove={probe} onPointerLeave={() => onProbe?.(null)}
        aria-label={water.length ? `断面図。長さ${Math.round(maxX)}m、最も浅い${shallowest.depth.toFixed(1)}m、最も深い${deepest.depth.toFixed(1)}m` : "断面図。測った所がありません"}
      >
        {depths.map((t) => (
          <g key={t}>
            <line x1={PAD.l} x2={W - PAD.r} y1={sy(t)} y2={sy(t)} className={t ? "grid" : "sea"} />
            <text x={PAD.l - 6} y={sy(t) + 4} textAnchor="end" className="tick">{t}m</text>
          </g>
        ))}
        {across.map((t) => <text key={t} x={sx(t)} y={H - 8} textAnchor={t ? "middle" : "start"} className="tick">{t}{t ? "" : "m"}</text>)}
        <text x={PAD.l} y={11} className="tick end">A</text>
        <text x={W - PAD.r} y={11} textAnchor="end" className="tick end">B</text>
        {runs.map((r, i) => <path key={i} className="ground" d={`${path(r)} L${sx(r[r.length - 1].distance)},${floor} L${sx(r[0].distance)},${floor}Z`} />)}
        {need != null && (
          <g>
            <clipPath id={clip}>{runs.map((r, i) => <path key={i} d={`${path(r)} L${sx(r[r.length - 1].distance)},${floor} L${sx(r[0].distance)},${floor}Z`} />)}</clipPath>
            <rect x={PAD.l} y={0} width={W - PAD.l - PAD.r} height={sy(need)} clipPath={`url(#${clip})`} className="lack" />
            <line x1={PAD.l} x2={W - PAD.r} y1={sy(need)} y2={sy(need)} className="need" />
            <text x={W - PAD.r - 2} y={sy(need) + 13} textAnchor="end" className="tick need-tick">必要 {need}m</text>
          </g>
        )}
        {compare && runsOf(compare.points).map((r, i) => <path key={i} className="compare" d={path(r)} />)}
        {runs.map((r, i) => <path key={i} className="line" d={path(r)} />)}
      </svg>
      {water.length > 0 && (
        <figcaption>
          <span>最浅 <b>{shallowest.depth.toFixed(1)}m</b></span>
          <span>最深 <b>{deepest.depth.toFixed(1)}m</b></span>
          {need != null && <span className="key"><i className="k-lack" />足りない所</span>}
          {compare && <span className="key"><i className="k-compare" />{compare.label}</span>}
        </figcaption>
      )}
    </figure>
  );
}
