// 水深の目盛り：区画の「浅い所」と「平均」が、必要水深に足りているかを1本の線で見せる。
// 右ほど深い。必要水深の印より左に浅い所の点があれば、足りていない
import type { ZoneRow } from "./model";

const W = 100, MAX = 7;
const x = (d: number) => Math.min(1, Math.max(0, d / MAX)) * W;

export function DepthGauge({ row: { zone, stats } }: { row: ZoneRow }) {
  return (
    <svg className={`gauge s-${stats.status}`} viewBox={`0 0 ${W} 12`} preserveAspectRatio="none" aria-hidden="true">
      <line x1={0} x2={W} y1={6} y2={6} className="g-rail" />
      <line x1={x(stats.shallow)} x2={x(stats.mean)} y1={6} y2={6} className="g-range" />
      {zone.need !== null && <line x1={x(zone.need)} x2={x(zone.need)} y1={1} y2={11} className="g-need" />}
    </svg>
  );
}
