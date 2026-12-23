// 左の板：業務の流れの現在地と、対象物（区画・漁船・記録）の一覧
import { KIND_LABEL as REC_KIND, STATUS_LABEL as REC_STATUS, type HarborRecord } from "../../domain/records";
import { BOATS, STALE_DAYS, zonesOfBoat } from "../../site/boats";
import { STATUS_LABEL as ZONE_STATUS } from "../../site/zones";
import { Icon, type IconName } from "../../ui/Icon";
import { REC_ICON } from "../../ui/RecordEditor";
import { DepthGauge } from "./DepthGauge";
import { FLOW, STATUS_ICON, m, num, stepOf, type Role, type Selection, type Tab, type ZoneRow } from "./model";

export function Browser({ role, tab, setTab, sel, setSel, rows, records, zoneName, onFlow, loading, place }: {
  role: Role; tab: Tab; setTab: (t: Tab) => void;
  sel: Selection; setSel: (s: Selection) => void;
  rows: ZoneRow[]; records: HarborRecord[]; zoneName: (id: string) => string;
  onFlow: (step: number) => void; loading: boolean;
  /** 港の名前と所在地。データを読むまでは null */
  place: { name: string; place: string } | null;
}) {
  const step = stepOf(sel, tab), flow = FLOW[role];
  const zoneId = sel?.type === "zone" ? sel.id : sel?.type === "new" ? sel.zoneId : null;
  const tabs: [Tab, IconName, string, number][] = [["zones", "zone", "区画", rows.length], ["boats", "ship", "漁船", BOATS.length], ["records", "file", "記録", records.length]];
  return (
    <aside className="browser float" aria-label="対象物の一覧" data-tour="browser">
      <p className="place"><b>{place?.name ?? "福田漁港"}</b><span>{place?.place ?? "静岡県磐田市"}</span></p>
      <nav className="flow" aria-label="業務の流れ" data-tour="flow">
        <p className="flow-now"><span className="count">{step + 1}/{flow.length}</span>{flow[step]}</p>
        <div className="flow-steps">
          {flow.map((label, i) => (
            <button key={label} type="button" aria-label={label} title={label} aria-current={i === step ? "step" : undefined} className={i < step ? "done" : undefined} onClick={() => onFlow(i)} />
          ))}
        </div>
      </nav>
      <div className="otabs" role="tablist" aria-label="対象物の種類">
        {tabs.map(([t, icon, label, n]) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)}>
            <Icon name={icon} />{label}<span className="cnt">{n}</span>
          </button>
        ))}
      </div>
      <div className="olist" role="tabpanel">
        {tab === "zones" && loading && Array.from({ length: 7 }, (_, i) => <div key={i} className="oitem skeleton" aria-hidden="true"><i /><span><b /><small /></span></div>)}
        {tab === "zones" && rows.map((r) => (
          <button key={r.zone.id} type="button" className="oitem" aria-pressed={zoneId === r.zone.id} onClick={() => setSel({ type: "zone", id: r.zone.id })}>
            <span className={`sicon s-${r.stats.status}`}><Icon name={STATUS_ICON[r.stats.status]} /></span>
            <span className="otext">
              <b>{r.zone.name}</b>
              <small className={`st s-${r.stats.status}`}>{r.zone.need === null ? "漁場" : ZONE_STATUS[r.stats.status]}</small>
            </span>
            <span className="oval">
              <span className="big">{r.stats.shallow.toFixed(1)}<i>m</i></span>
              <small>{r.zone.need === null ? "浅い所" : `必要 ${m(r.zone.need)}`}</small>
            </span>
            <DepthGauge row={r} />
          </button>
        ))}
        {tab === "boats" && BOATS.map((b) => (
          <button key={b.id} type="button" className="oitem" aria-pressed={sel?.type === "boat" && sel.id === b.id} onClick={() => setSel({ type: "boat", id: b.id })}>
            <span className="sicon s-boat"><Icon name="ship" /></span>
            <span className="otext">
              <b>{b.name}</b>
              <small>測深 {num(b.soundings)}点・通った区画 {zonesOfBoat(b).length}</small>
            </span>
            <span className="oval">
              <span className={`big${b.lastVoyageDaysAgo > STALE_DAYS ? " s-caution" : ""}`}>{b.lastVoyageDaysAgo}<i>日前</i></span>
              <small>最後の航海</small>
            </span>
          </button>
        ))}
        {tab === "records" && (records.length ? records.map((r) => (
          <button key={r.id} type="button" className="oitem" aria-pressed={sel?.type === "record" && sel.id === r.id} onClick={() => setSel({ type: "record", id: r.id })}>
            <span className="sicon"><Icon name={REC_ICON[r.kind]} /></span>
            <span className="otext">
              <b>{r.title}</b>
              <small>{REC_KIND[r.kind]}・{zoneName(r.zoneId)}</small>
            </span>
            <small className={`chip r-${r.status}`}>{REC_STATUS[r.status]}</small>
          </button>
        )) : <p className="muted pad">記録はまだありません</p>)}
      </div>
    </aside>
  );
}
