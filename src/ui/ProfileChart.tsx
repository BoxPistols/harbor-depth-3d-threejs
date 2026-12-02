// 断面図：始点からの距離（横）と水深（縦、下ほど深い）。陸の区間は線を切る
import type { ProfilePoint } from "../scene/depth";

const W = 320, H = 150, PAD = { l: 34, r: 8, t: 10, b: 22 };

/** need を渡すと、必要水深の線を点線で重ねる */
export function ProfileChart({ profile, need }: { profile: ProfilePoint[]; need?: number | null }) {
  const maxD = Math.max(10, need ?? 0, ...profile.map((p) => (Number.isNaN(p.depth) ? 0 : p.depth)));
  const maxX = profile.at(-1)?.distance ?? 1;
  const sx = (d: number) => PAD.l + (d / maxX) * (W - PAD.l - PAD.r);
  const sy = (d: number) => PAD.t + (d / maxD) * (H - PAD.t - PAD.b);

  // 陸（NaN）で途切れるごとに別の線にする
  const runs: ProfilePoint[][] = [];
  let cur: ProfilePoint[] = [];
  for (const p of profile) {
    if (Number.isNaN(p.depth)) { if (cur.length) runs.push(cur); cur = []; } else cur.push(p);
  }
  if (cur.length) runs.push(cur);

  const water = profile.filter((p) => !Number.isNaN(p.depth));
  const deepest = water.reduce((a, b) => (b.depth > a.depth ? b : a), water[0]);
  const shallowest = water.reduce((a, b) => (b.depth < a.depth ? b : a), water[0]);
  const ticks = [0, maxD / 2, maxD].map((v) => Math.round(v));

  return (
    <figure className="profile">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={water.length ? `断面図。長さ${Math.round(maxX)}m、最も浅い${shallowest.depth.toFixed(1)}m、最も深い${deepest.depth.toFixed(1)}m` : "断面図。すべて陸です"}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.l} x2={W - PAD.r} y1={sy(t)} y2={sy(t)} className="grid" />
            <text x={PAD.l - 6} y={sy(t) + 4} textAnchor="end" className="tick">{t}m</text>
          </g>
        ))}
        <text x={PAD.l} y={H - 6} className="tick">0m</text>
        <text x={W - PAD.r} y={H - 6} textAnchor="end" className="tick">{Math.round(maxX)}m</text>
        {runs.map((r, i) => (
          <g key={i}>
            <path className="area" d={`M${sx(r[0].distance)},${sy(0)} ${r.map((p) => `L${sx(p.distance)},${sy(p.depth)}`).join(" ")} L${sx(r[r.length - 1].distance)},${sy(0)}Z`} />
            <path className="line" d={r.map((p, j) => `${j ? "L" : "M"}${sx(p.distance)},${sy(p.depth)}`).join(" ")} />
          </g>
        ))}
        {need != null && (
          <g>
            <line x1={PAD.l} x2={W - PAD.r} y1={sy(need)} y2={sy(need)} className="need" />
            <text x={W - PAD.r - 2} y={sy(need) - 4} textAnchor="end" className="tick need-tick">必要 {need}m</text>
          </g>
        )}
        {deepest && <circle cx={sx(deepest.distance)} cy={sy(deepest.depth)} r={3.5} className="mark" />}
      </svg>
      {water.length > 0 && (
        <figcaption>
          <span>長さ <b>{Math.round(maxX)}m</b></span>
          <span>最浅 <b>{shallowest.depth.toFixed(1)}m</b></span>
          <span>最深 <b>{deepest.depth.toFixed(1)}m</b></span>
          {need != null && <span className="need-cap">点線は必要水深</span>}
        </figcaption>
      )}
    </figure>
  );
}
