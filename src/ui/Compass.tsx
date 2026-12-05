// 方位計：カメラの向き（画面の上がどの方角か）を示す。3Dを回すと目盛りが回る。
// 飾りではなく、回転させても「北はどちらか」を見失わないための計器（DESIGN.md の4）
export function Compass({ heading }: { heading: number }) {
  const h = ((Math.round(heading) % 360) + 360) % 360;
  const dirs = ["北", "北東", "東", "南東", "南", "南西", "西", "北西"];
  return (
    <div className="glass compass" role="img" aria-label={`方位計。画面の奥は${dirs[Math.round(h / 45) % 8]}向き（${h}度）`}>
      <svg viewBox="-24 -24 48 48" width="48" height="48" aria-hidden="true">
        <circle r="21" className="c-ring" />
        <g transform={`rotate(${-h})`}>
          {Array.from({ length: 24 }, (_, i) => (
            <line key={i} y1={-21} y2={i % 6 === 0 ? -16 : -18.5} transform={`rotate(${i * 15})`} className={i === 0 ? "c-n" : "c-tick"} />
          ))}
          <path d="M0 -14 L3.2 0 L-3.2 0 Z" className="c-n-fill" />
          <path d="M0 14 L3.2 0 L-3.2 0 Z" className="c-s-fill" />
          <text y={-6} className="c-label" transform="translate(0 -3)">N</text>
        </g>
        <line y1={-24} y2={-20} className="c-index" />
      </svg>
      <span>{String(h).padStart(3, "0")}°</span>
    </div>
  );
}
