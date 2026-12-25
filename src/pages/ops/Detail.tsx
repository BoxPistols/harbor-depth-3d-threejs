// 右の板：選んだ対象物の値と、その対象物にできる操作
import { useState, type ReactNode } from "react";
import { STATUS_LABEL as REC_STATUS, type HarborRecord, type RecordKind } from "../../domain/records";
import { NEED_RANGE } from "../../react/useNeeds";
import { useSignal, type Signal } from "../../react/signal";
import type { TrackState } from "../../scene/port/PortScene";
import { STALE_DAYS, zonesOfBoat, type Boat } from "../../site/boats";
import { extremesOf, type ProfilePoint } from "../../site/field";
import { bearing, compassName, degMin, distance, distanceText, toLonLat } from "../../site/geo";
import type { Pt, SiteMeta } from "../../site/types";
import { KIND_LABEL as ZONE_KIND, NEED, OVERDIG, STATUS_LABEL as ZONE_STATUS } from "../../site/zones";
import { HelpTip } from "../../ui/help/HelpTip";
import { Icon, type IconName } from "../../ui/Icon";
import { ProfileChart } from "../../ui/ProfileChart";
import { REC_ICON } from "../../ui/RecordEditor";
import { download, sectionCsv, zonesCsv, zonesGeoJson } from "./export";
import { STATUS_ICON, m, m3, num, spanText, yearsText, yen, type Role, type ZoneRow } from "./model";

type Geo = SiteMeta["geo"];
type Compare = { points: ProfilePoint[]; label: string } | null;

export function Fact({ label, children, tone, sub, help }: { label: string; children: ReactNode; tone?: string; sub?: string; help?: string }) {
  return (
    <div className={`fact${tone ? ` t-${tone}` : ""}`}>
      <dt>{label}{help && <HelpTip id={help} />}</dt>
      <dd>{children}{sub && <small>{sub}</small>}</dd>
    </div>
  );
}

const Section = ({ icon, title, children, tour, count }: { icon: IconName; title: ReactNode; children: ReactNode; tour?: string; count?: number }) => (
  <section className="dsec" data-tour={tour}>
    <h3><Icon name={icon} />{title}{count !== undefined && <span className="cnt">{count}</span>}</h3>
    {children}
  </section>
);

// ---- 何も選んでいないとき：港の全体 ----
/** lead：画面で次に押す所として、「最初に対応する区画」の矢印を塗るか。展示会モードの大きい入口が出ている間は塗らない */
export function Overview({ rows, records, role, years, geo, lead, onZone, onTour }: {
  rows: ZoneRow[]; records: HarborRecord[]; role: Role; years: number; geo: Geo | null; lead: boolean; onZone: (id: string) => void; onTour: () => void;
}) {
  const count = (test: (r: ZoneRow) => boolean) => rows.filter(test).length;
  const first = rows[0], volume = rows.reduce((s, r) => s + r.stats.volume, 0);
  return (
    <div className="dcard">
      <div className="dhead">
        <div><h2>港の全体</h2><p className="sub">{years ? `${years}年後の見込み` : "現在"}</p></div>
      </div>
      {first && (
        <button type="button" className={`next${lead ? " is-lead" : ""}`} onClick={() => onZone(first.zone.id)}>
          <span>
            <small>{role === "fisher" ? "まず確かめる区画" : "最初に対応する区画"}</small>
            <b>{first.zone.name}</b>
            <small>浅い所 <em className={`s-${first.stats.status}`}>{m(first.stats.shallow)}</em>{first.zone.need !== null && `／必要水深 ${m(first.zone.need)}`}</small>
          </span>
          <i className="go"><Icon name="arrow" size={18} /></i>
        </button>
      )}
      <dl className="sums">
        <Fact label="必要水深を下回る">{count((r) => r.stats.status === "danger")}<i>区画</i></Fact>
        <Fact label="1年以内の見込み">{count((r) => r.stats.status === "caution")}<i>区画</i></Fact>
        {role === "admin" && <Fact label={`掘る土量（余掘り${OVERDIG}m込み）`} help="volume">{m3(volume)}</Fact>}
        <Fact label="データが30日より古い" help="fresh">{count((r) => r.fresh.days > STALE_DAYS)}<i>区画</i></Fact>
        <Fact label="未完了の記録">{records.filter((r) => r.status !== "done").length}<i>件</i></Fact>
      </dl>
      <button type="button" className="link tourlink" onClick={onTour}><Icon name="book" />はじめての方へ<small>画面の見かた・1分</small><Icon name="arrow" /></button>
      {geo && rows.length > 0 && (
        <div className="save-as">
          <span>区画の一覧を保存</span>
          <button type="button" className="btn small" onClick={() => download(`fukude-zones-${years}y.csv`, zonesCsv(rows, years))}><Icon name="download" size={14} />CSV</button>
          <button type="button" className="btn small" onClick={() => download(`fukude-zones-${years}y.geojson`, zonesGeoJson(rows, geo, years), "application/geo+json")}><Icon name="download" size={14} />GeoJSON</button>
        </div>
      )}
    </div>
  );
}

// ---- 引いた断面 ----
export function SectionDetail({ a, b, years, profile, compare, geo, onProbe, onAgain, onClose }: {
  a: Pt; b: Pt; years: number; profile: ProfilePoint[]; compare: Compare; geo: Geo; onProbe: (p: ProfilePoint | null) => void; onAgain: () => void; onClose: () => void;
}) {
  const e = extremesOf(profile), deg = bearing(geo, a, b), measured = profile.filter((p) => p.kind === "measured").length / Math.max(1, profile.length);
  return (
    <div className="dcard">
      <div className="dhead">
        <span className="sicon s-sel"><Icon name="cut" /></span>
        <div><h2>引いた断面</h2><p className="sub">{distanceText(distance(a, b))}・{compassName(deg)}へ {Math.round(deg)}°{years > 0 && `・${years}年後の見込み`}</p></div>
        <button type="button" className="icon-btn plain" onClick={onClose} aria-label="断面を消す" title="断面を消す"><Icon name="x" /></button>
      </div>
      {e ? <ProfileChart profile={profile} compare={compare} onProbe={onProbe} /> : <p className="muted">この線の下には、測った所がありません。海の上の2か所を選び直してください。</p>}
      <dl className="ends">
        <div><dt>A</dt><dd>{degMin(toLonLat(geo, ...a), 3)}</dd></div>
        <div><dt>B</dt><dd>{degMin(toLonLat(geo, ...b), 3)}</dd></div>
      </dl>
      {e && measured < 0.98 && <p className="muted">線の{Math.round((1 - measured) * 100)}%は、陸か、測っていない所です。</p>}
      <div className="actions">
        <button type="button" className="btn primary" onClick={onAgain}><Icon name="cut" />引き直す</button>
        {e && <button type="button" className="btn" onClick={() => download(`fukude-section-${years}y.csv`, sectionCsv(profile, geo, years))}><Icon name="download" />CSVで保存</button>}
      </div>
    </div>
  );
}

/** 必要水深の入力。打っている途中の空や範囲の外の値も、そのまま見せる。使える値になったときだけ反映し、離れたら使っている値に戻す */
function NeedInput({ value, onNeed }: { value: number; onNeed: (need: number) => void }) {
  const [text, setText] = useState<string | null>(null);
  return (
    <input id="need" type="number" {...NEED_RANGE} value={text ?? value} onBlur={() => setText(null)} onChange={(e) => {
      setText(e.target.value);
      const v = Number(e.target.value);
      if (v >= NEED_RANGE.min && v <= NEED_RANGE.max) onNeed(v);
    }} />
  );
}

// ---- 区画 ----
export function ZoneDetail({ row, role, years, profile, compare, dug, onDig, unitPrice, setUnitPrice, onNeed, records, onRecord, onBoat, onCreate, onProbe, onClose, diveHref }: {
  row: ZoneRow; role: Role; years: number;
  profile: ProfilePoint[]; compare: Compare;
  /** 掘ったあとの海底を3Dに出しているか */
  dug: boolean; onDig: (on: boolean) => void;
  unitPrice: number; setUnitPrice: (v: number) => void;
  /** 必要水深を変える。null で元の仮の値へ戻す */
  onNeed: (need: number | null) => void;
  records: HarborRecord[]; onRecord: (id: string) => void; onBoat: (id: string) => void; onCreate: (k: RecordKind) => void;
  onProbe: (p: ProfilePoint | null) => void; onClose: () => void; diveHref: string;
}) {
  const { zone: z, stats: s, fresh } = row, judged = z.need !== null;
  const lack = judged ? z.need! - s.shallow : 0;
  // 丸めると0.0になる差は「0.0m足りない」と出さず、0.1m未満と書く
  const gap = Math.abs(lack).toFixed(1), slight = gap === "0.0";
  return (
    <div className="dcard">
      <div className="dhead">
        <span className={`sicon s-${s.status}`}><Icon name={STATUS_ICON[s.status]} /></span>
        <div>
          <h2>{z.name}</h2>
          <p className="sub">{ZONE_KIND[z.kind]}・{num(s.area)}m²{years > 0 && `・${years}年後の見込み`}</p>
        </div>
        <button type="button" className="icon-btn plain" onClick={onClose} aria-label="区画の選択をやめる" title="全体に戻す"><Icon name="x" /></button>
      </div>

      <div className={`verdict s-${s.status}`}>
        <p className="v-main"><span>浅い所<HelpTip id="shallow" /></span><b>{s.shallow.toFixed(1)}<i>m</i></b></p>
        {judged ? (
          <p className="v-side">
            <span className={`badge s-${s.status}`}>{ZONE_STATUS[s.status]}</span>
            <span>必要水深 {z.need!.toFixed(1)}m に{lack > 0 ? <> <b>{slight ? "0.1m未満" : `${gap}m`}</b> 足りない</> : slight ? <>対して、余裕は <b>0.1m未満</b></> : <> <b>{gap}m</b> の余裕</>}</span>
          </p>
        ) : <p className="v-side"><span className={`badge s-${s.status}`}>{ZONE_STATUS[s.status]}</span><span>必要水深の判定はしません</span></p>}
      </div>

      <dl className="facts two">
        <Fact label="平均の水深">{m(s.mean)}</Fact>
        {judged && <>
          <Fact label="下回る面積" help="short" tone={s.shortRatio > 0 ? "danger" : undefined}>{(s.shortRatio * 100).toFixed(0)}<i>%</i></Fact>
          <Fact label="下回る時期" help="years" sub={`堆積 ${Math.round(z.sedimentPerYear * 100)}cm/年（仮）`}>{yearsText(s.yearsLeft)}</Fact>
        </>}
        <Fact label="データの新しさ" help="fresh" tone={fresh.days > STALE_DAYS ? "caution" : undefined} sub={fresh.source === "boat" ? "協力漁船" : "県の測量"}>{fresh.days}<i>日前</i></Fact>
      </dl>

      <Section icon="section" title="区画を通る断面" tour="profile">
        {profile.length ? <ProfileChart profile={profile} need={z.need} compare={compare} onProbe={onProbe} /> : <p className="muted">断面を計算しています</p>}
        {s.unmeasured > 0.02 && <p className="muted">区画の{Math.round(s.unmeasured * 100)}%は測れていません。面積と土量は、測れた所だけの値です。</p>}
      </Section>

      {role === "admin" && judged && (
        <Section icon="calc" title={<>しゅんせつの見積もり<HelpTip id="dredge" /></>} tour="estimate">
          <dl className="est">
            <div>
              <dt><label htmlFor="need">必要水深（仮）</label><HelpTip id="need" /></dt>
              <dd>
                {z.need !== NEED[z.kind] && <button type="button" className="reset" onClick={() => onNeed(null)}>{NEED[z.kind]}mに戻す</button>}
                <NeedInput key={z.id} value={z.need!} onNeed={onNeed} /> m
              </dd>
            </div>
            <div><dt>土量（余掘り{OVERDIG}m込み）<HelpTip id="overdig" /></dt><dd>{m3(s.volume)}</dd></div>
            <div><dt><label htmlFor="unit">単価（仮）</label></dt><dd><input id="unit" type="number" min={0} step={500} value={unitPrice || ""} placeholder="0" onChange={(e) => setUnitPrice(Math.max(0, Number(e.target.value) || 0))} /> 円/m³</dd></div>
            <div className="total"><dt>概算</dt><dd>{yen((s.volume * unitPrice) / 10000)}</dd></div>
            <div><dt>掘ったあとに保てる期間<HelpTip id="hold" /></dt><dd>{spanText(OVERDIG / z.sedimentPerYear)}</dd></div>
          </dl>
          <button type="button" className="toggle wide" aria-pressed={dug} onClick={() => onDig(!dug)}><Icon name="down" />掘ったあとの海底を3Dで見る</button>
        </Section>
      )}

      {role !== "fisher" && fresh.boats.length > 0 && (
        <Section icon="ship" title="この区画を測った漁船">
          <div className="links">
            {fresh.boats.map((b) => <button key={b.id} type="button" className="link" onClick={() => onBoat(b.id)}><Icon name="ship" />{b.name}<small>{b.lastVoyageDaysAgo}日前</small></button>)}
          </div>
        </Section>
      )}

      <Section icon="file" title="この区画の記録" count={records.length}>
        {records.length ? (
          <div className="links">
            {records.map((r) => <button key={r.id} type="button" className="link" onClick={() => onRecord(r.id)}><Icon name={REC_ICON[r.kind]} />{r.title}<small className={`chip r-${r.status}`}>{REC_STATUS[r.status]}</small></button>)}
          </div>
        ) : <p className="muted">まだありません</p>}
      </Section>

      <div className="actions stick" data-tour="actions">
        {role === "admin" && judged && <button type="button" className="btn primary" onClick={() => onCreate("dredge")}><Icon name="plus" />しゅんせつ要望を作る</button>}
        {role === "collect" && <button type="button" className={`btn${fresh.days > STALE_DAYS ? " primary" : ""}`} onClick={() => onCreate("resurvey")}><Icon name="plus" />再測深を頼む</button>}
        {role === "fisher" && <button type="button" className="btn primary" onClick={() => onCreate("memo")}><Icon name="plus" />操業メモを残す</button>}
        <a className="btn dive-link" href={diveHref}><Icon name="dive" />ここから潜る</a>
      </div>
    </div>
  );
}

// ---- 協力漁船 ----
export function BoatDetail({ boat, rows, onZone, track, onPlay, onClose }: {
  boat: Boat; rows: ZoneRow[]; onZone: (id: string) => void; track: Signal<TrackState>; onPlay: (on: boolean) => void; onClose: () => void;
}) {
  const { playing } = useSignal(track);
  const passed = zonesOfBoat(boat).flatMap((z) => rows.find((r) => r.zone.id === z.id) ?? []);
  // ほかの船が測ったばかりの区画は頼まない。古い順に並べる
  const notPassed = rows.filter((r) => !passed.includes(r) && r.zone.need !== null && r.fresh.days > STALE_DAYS).sort((a, b) => b.fresh.days - a.fresh.days);
  const [copied, setCopied] = useState("");
  const text = `${boat.name}さま\n次の航海で、帰りに次の区画を通っていただけると助かります。\n${notPassed.map((r) => `・${r.zone.name}（データは${r.fresh.days}日前）`).join("\n")}\n魚探の記録はいつもどおり自動で送られます。`;
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setCopied("連絡文をコピーしました"); } catch { setCopied("コピーできませんでした"); }
  };
  return (
    <div className="dcard">
      <div className="dhead">
        <span className="sicon s-boat"><Icon name="ship" /></span>
        <div><h2>{boat.name}</h2><p className="sub">協力漁船（魚群探知機の水深を自動で送信）</p></div>
        <button type="button" className="icon-btn plain" onClick={onClose} aria-label="漁船の選択をやめる" title="全体に戻す"><Icon name="x" /></button>
      </div>
      <dl className="facts two">
        <Fact label="測深点">{num(boat.soundings)}<i>点</i></Fact>
        <Fact label="最後の航海" help="boat" tone={boat.lastVoyageDaysAgo > STALE_DAYS ? "caution" : undefined}>{boat.lastVoyageDaysAgo}<i>日前</i></Fact>
      </dl>
      <button type="button" className="toggle wide" aria-pressed={playing} onClick={() => onPlay(!playing)}><Icon name={playing ? "pause" : "play"} />この船の航海を再生</button>
      <Section icon="zone" title="通った区画" count={passed.length}>
        <div className="links">
          {passed.map((r) => <button key={r.zone.id} type="button" className="link" onClick={() => onZone(r.zone.id)}><span className={`dot s-${r.stats.status}`} />{r.zone.name}<small>{ZONE_STATUS[r.stats.status]}</small></button>)}
        </div>
      </Section>
      {notPassed.length > 0 && (
        <Section icon="target" title="次の航海で通ってほしい区画">
          <pre className="msg">{text}</pre>
          <button type="button" className="btn" onClick={copy}><Icon name="copy" />連絡文をコピー</button>
          <p className="status" role="status">{copied}</p>
        </Section>
      )}
    </div>
  );
}
