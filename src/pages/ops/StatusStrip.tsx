// 画面の下の帯：指している地点の水深と緯度・経度、縮尺、データの日付。右端に、何が実測で何が仮の値かを必ず出す
import { DATUM } from "../../site/field";
import { degMin, toLonLat } from "../../site/geo";
import type { SiteMeta } from "../../site/types";
import type { PickResult } from "../../scene/port/PortScene";
import { useSignal, type Signal } from "../../react/signal";
import { Icon } from "../../ui/Icon";

export function Readout({ hover, geo, zoneNameAt, quiet = false }: {
  hover: Signal<PickResult | null>; geo: SiteMeta["geo"] | null; zoneNameAt: (x: number, z: number) => string | null;
  /** 指すまで何も出さない（携帯の画面で、3Dの上に置くとき） */
  quiet?: boolean;
}) {
  const p = useSignal(hover), s = p?.sample, zone = p && s?.kind !== "land" ? zoneNameAt(p.x, p.z) : null;
  if (quiet && !s) return null;
  return (
    <p className="readout">
      <Icon name="pin" size={14} />
      {!p || !s ? <span className="muted">海の上を指すと、水深と位置が出ます</span> : (
        <>
          <span className="ro-depth">{s.kind === "measured" ? <>水深 <b>{s.depth.toFixed(1)}m</b></> : s.kind === "land" ? "陸" : <>測っていない所</>}</span>
          {zone && <span className="ro-zone">{zone}</span>}
          {geo && <span className="ro-pos">{degMin(toLonLat(geo, p.x, p.z), 3)}</span>}
        </>
      )}
    </p>
  );
}

/** 縮尺の棒。長さは 60〜140 画素に収まる、切りのよい距離にする */
export function ScaleBar({ scale }: { scale: Signal<number> }) {
  const mpp = useSignal(scale);
  if (!(mpp > 0)) return null;
  const metres = [10, 20, 50, 100, 200, 500, 1000, 2000, 5000].find((v) => v / mpp >= 60) ?? 10_000;
  return (
    <span className="scalebar" role="img" aria-label={`縮尺。棒の長さが${metres < 1000 ? `${metres}m` : `${metres / 1000}km`}`}>
      <i style={{ width: Math.min(140, metres / mpp) }} />{metres < 1000 ? `${metres}m` : `${metres / 1000}km`}
    </span>
  );
}

export function StatusStrip({ meta, hover, scale, zoneNameAt, years, exag, onSources }: {
  meta: SiteMeta | null; hover: Signal<PickResult | null>; scale: Signal<number>; zoneNameAt: (x: number, z: number) => string | null; years: number; exag: number; onSources: () => void;
}) {
  return (
    <footer className="statusbar" aria-label="データの状態">
      <Readout hover={hover} geo={meta?.geo ?? null} zoneNameAt={zoneNameAt} />
      <ScaleBar scale={scale} />
      {meta && (
        <dl>
          <div><dt>海底の測量</dt><dd>{meta.survey.sea}</dd></div>
          <div className="wide"><dt>陸の測量</dt><dd>{meta.survey.land}</dd></div>
          <div className="wide"><dt>高さの基準</dt><dd>{DATUM.name}</dd></div>
          <div className="wide"><dt>高さの強調</dt><dd>{exag === 1 ? "なし" : `${exag}倍`}</dd></div>
          <div><dt>時点</dt><dd>{years ? `${years}年後の見込み` : "現在"}</dd></div>
        </dl>
      )}
      <button type="button" className="statusnote" onClick={onSources}><Icon name="info" size={14} /><span>地形と水深は実測、区画・漁船・記録は仮</span><b>出典</b></button>
    </footer>
  );
}
