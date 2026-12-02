// 業務の画面。対象物（区画・漁船・記録）を選び、その対象物に対してできる操作を並べる（OOUI）。
// 左：対象物の一覧　中：3D（選んだ対象物を強調）　右：選んだ対象物の詳細と操作
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { useSeabedScene } from "../react/useSeabedScene";
import type { PickResult, SeabedOptions } from "../scene/SeabedScene";
import { makeHarborDepth, type ProfilePoint } from "../scene/depth";
import { LEGEND } from "../scene/terrain";
import { STATUS_COLOR } from "../scene/overlays";
import {
  ZONES, KIND_LABEL as ZONE_KIND, STATUS_LABEL as ZONE_STATUS, OVERDIG,
  applySediment, byUrgency, zoneAt, zoneAxis, zoneCenter, zoneStats, type Zone, type ZoneStats, type ZoneStatus,
} from "../domain/zones";
import { BOATS, STALE_DAYS, freshness, zonesOfBoat, type Boat } from "../domain/boats";
import {
  ConflictError, ValidationError, recordsApi,
  KIND_LABEL as REC_KIND, STATUS_LABEL as REC_STATUS, VALUE_LABEL,
  type HarborRecord, type RecordKind, type RecordStatus,
} from "../domain/records";
import { AppHeader } from "../ui/AppHeader";
import { Icon, type IconName } from "../ui/Icon";
import { ProfileChart } from "../ui/ProfileChart";
import type { useTheme } from "../ui/useTheme";
import { HelpTip } from "../ui/help/HelpTip";
import { HelpDrawer } from "../ui/help/HelpDrawer";
import { Tour, type TourStep } from "../ui/help/Tour";
import { Welcome } from "../ui/help/Welcome";

const SEEN_KEY = "harbor-onboarded-v1";
function firstVisit() {
  try { return !localStorage.getItem(SEEN_KEY); } catch { return true; }
}
function markSeen() {
  try { localStorage.setItem(SEEN_KEY, "1"); } catch { /* 保存できなくても続ける */ }
}

type Role = "admin" | "collect" | "fisher";
type Tab = "zones" | "boats" | "records";
type Selection =
  | { type: "zone"; id: string } | { type: "boat"; id: string } | { type: "record"; id: string }
  | { type: "new"; kind: RecordKind; zoneId: string } | null;
type ZoneRow = { zone: Zone; stats: ZoneStats; fresh: ReturnType<typeof freshness> };

const ROLES: { id: Role; label: string; icon: IconName; tab: Tab; kind: RecordKind }[] = [
  { id: "admin", label: "漁港の管理者", icon: "anchor", tab: "zones", kind: "dredge" },
  { id: "collect", label: "データ収集", icon: "ship", tab: "boats", kind: "resurvey" },
  { id: "fisher", label: "漁業者", icon: "fish", tab: "zones", kind: "memo" },
];
const FLOW: Record<Role, string[]> = {
  admin: ["全体を見る", "区画を確かめる", "見積もる", "要望を作る", "進み具合を追う"],
  collect: ["データの新しさを見る", "区画を確かめる", "漁船を選ぶ", "再測深を頼む", "進み具合を追う"],
  fisher: ["漁場と通り道を見る", "区画を確かめる", "断面を読む", "メモを残す", "メモを見返す"],
};
const STATUS_ICON: Record<ZoneStatus, IconName> = { danger: "alert", caution: "clock", ok: "check", fishing: "fish" };
const REC_ICON: Record<RecordKind, IconName> = { dredge: "anchor", resurvey: "ship", memo: "fish" };
const STATS_N = 128; // 業務の数値は表示の細かさによらず、この格子で求める

const m = (v: number, digits = 1) => (Number.isNaN(v) ? "—" : `${v.toFixed(digits)}m`);
const yen = (v: number) => `${Math.round(v).toLocaleString("ja-JP")}万円`;
const m3 = (v: number) => `${Math.round(v).toLocaleString("ja-JP")}m³`;
function yearsText(y: number | null) {
  if (y === null) return "—";
  if (y === 0) return "すでに下回る";
  return y < 1 ? `約${Math.max(1, Math.round(y * 12))}か月後` : `約${y.toFixed(1)}年後`;
}

interface ApiLog { at: string; method: string; path: string; result: string; ok: boolean }

export function OpsPage({ theme }: { theme: ReturnType<typeof useTheme> }) {
  const [role, setRole] = useState<Role>("admin");
  const [tab, setTab] = useState<Tab>("zones");
  const [sel, setSel] = useState<Selection>(null);
  const [years, setYears] = useState(0);
  const [colorMode, setColorMode] = useState<"depth" | "need">("need");
  const [overlay, setOverlay] = useState(true);
  const [hover, setHover] = useState<PickResult | null>(null);
  const [profile, setProfile] = useState<ProfilePoint[]>([]);
  const [failed, setFailed] = useState(false);
  const [records, setRecords] = useState<HarborRecord[]>([]);
  const [log, setLog] = useState<ApiLog[]>([]);
  const [unitPrice, setUnitPrice] = useState(6000);
  // はじめての人への案内：初回の案内 → 立場ごとのツアー。使い方はいつでも開ける
  const [welcome, setWelcome] = useState(firstVisit);
  const [tourRole, setTourRole] = useState<Role | null>(null);
  const [help, setHelp] = useState(false);

  // ---- 業務の数値（区画ごとの判定） ----
  const baseDepth = useMemo(() => makeHarborDepth(STATS_N), []);
  const rows: ZoneRow[] = useMemo(() => {
    const d = applySediment(baseDepth, STATS_N, years);
    return ZONES.map((zone) => ({ zone, stats: zoneStats(zone, d, STATS_N), fresh: freshness(zone) })).sort(byUrgency);
  }, [baseDepth, years]);
  const rowOf = (id: string) => rows.find((r) => r.zone.id === id);

  // ---- モックAPI（呼び出しを記録して、画面で見えるようにする） ----
  const call = useCallback(async <T,>(method: string, path: string, fn: () => Promise<T>): Promise<T> => {
    const t0 = performance.now();
    const at = new Date().toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    try {
      const v = await fn();
      setLog((l) => [{ at, method, path, result: `200 ${Math.round(performance.now() - t0)}ms`, ok: true }, ...l].slice(0, 12));
      return v;
    } catch (e) {
      const code = e instanceof ConflictError ? "409" : e instanceof ValidationError ? "422" : "500";
      setLog((l) => [{ at, method, path, result: code, ok: false }, ...l].slice(0, 12));
      throw e;
    }
  }, []);
  const reload = useCallback(() => call("GET", "/records", recordsApi.list).then(setRecords), [call]);
  useEffect(() => { void reload(); }, [reload]);

  // ---- 3D ----
  const options: SeabedOptions = {
    resolution: 256, exag: 6, shadows: true, wireframe: false, water: true, caustics: false, dim: true,
    dark: theme.dark, colored: true, colorMode, years,
  };
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const labelRef = useRef<HTMLDivElement>(null);
  const select = useCallback((s: Selection) => setSel(s), []);
  const sceneRef = useSeabedScene(canvasRef, options, {
    onHover: setHover,
    onPick: (p) => {
      if (!p) return;
      const z = zoneAt(p.x / 10 + 0.5, p.z / 10 + 0.5);
      select(z ? { type: "zone", id: z.id } : null);
    },
    onSelectZone: (id) => select({ type: "zone", id }),
    onError: () => setFailed(true),
  }, labelRef);

  const selectedZoneId = sel?.type === "zone" ? sel.id : sel?.type === "new" ? sel.zoneId
    : sel?.type === "record" ? records.find((r) => r.id === sel.id)?.zoneId ?? null : null;
  const selectedBoatId = sel?.type === "boat" ? sel.id : null;

  // 区画と航跡を3Dに重ねる。判定（色）・選択・表示の切り替えが変わったら描き直す
  useEffect(() => {
    sceneRef.current?.setOverlays(rows.map((r) => ({ zone: r.zone, status: r.stats.status })), BOATS, selectedZoneId, selectedBoatId, overlay);
  }, [rows, selectedZoneId, selectedBoatId, overlay, sceneRef]);

  // 区画を選んだら、カメラを寄せて、長い方向の断面を出す
  useEffect(() => {
    const z = ZONES.find((x) => x.id === selectedZoneId);
    if (!z) { sceneRef.current?.setSection(null, null); setProfile([]); return; }
    const c = zoneCenter(z), ax = zoneAxis(z);
    sceneRef.current?.flyTo(c.x, c.z, z.kind === "ground" ? 8 : 6);
    setProfile(sceneRef.current?.setSection(ax.a, ax.b) ?? []);
  }, [selectedZoneId, years, sceneRef]);

  useEffect(() => {
    if (sel?.type !== "boat") return;
    const b = BOATS.find((x) => x.id === sel.id);
    if (!b) return;
    const [nx, nz] = b.track[Math.floor(b.track.length / 2)];
    sceneRef.current?.flyTo((nx - 0.5) * 10, (nz - 0.5) * 10, 8);
  }, [sel, sceneRef]);

  const goHome = () => { setSel(null); sceneRef.current?.resetCamera(); };

  // ---- 業務の流れ：今どの段階にいるか ----
  const roleDef = ROLES.find((r) => r.id === role)!;
  const step = sel?.type === "new" ? 3 : sel?.type === "record" ? 4 : sel?.type === "boat" ? 2
    : sel?.type === "zone" ? 1 : tab === "records" ? 4 : 0;
  const onFlow = (i: number) => {
    const urgent = rows[0];
    if (i === 0) { setTab(roleDef.tab); goHome(); }
    if (i === 1 || (i === 2 && role !== "collect")) { setTab("zones"); setSel({ type: "zone", id: selectedZoneId ?? urgent.zone.id }); }
    if (i === 2 && role === "collect") { setTab("boats"); setSel({ type: "boat", id: BOATS[0].id }); }
    if (i === 3) setSel({ type: "new", kind: roleDef.kind, zoneId: selectedZoneId ?? urgent.zone.id });
    if (i === 4) { setTab("records"); setSel(null); }
  };

  // 漁業者は漁場の水深を見ることが多いので、色を水深にする。ほかの立場は必要水深との差
  const changeRole = (r: Role) => { setRole(r); setTab(ROLES.find((x) => x.id === r)!.tab); setSel(null); setColorMode(r === "fisher" ? "depth" : "need"); };

  const zoneName = (id: string) => ZONES.find((z) => z.id === id)?.name ?? "—";

  const startTour = (r: Role) => {
    markSeen(); setWelcome(false); setHelp(false);
    changeRole(r); setYears(0); setOverlay(true);
    setTourRole(r);
  };
  const tourSteps: Record<Role, TourStep[]> = {
    admin: [
      { target: "browser", title: "区画の一覧", body: "港を管理の単位（区画）に分けています。対応を急ぐ順に並び、アイコンと文字で判定を示します。時計の印はデータが古い区画です。", before: () => { setTab("zones"); setSel(null); sceneRef.current?.resetCamera(); } },
      { target: "view", title: "3Dの地図", body: "ドラッグで回転、ホイールで拡大できます。区画の名札かその場所をクリックすると、その区画を選べます。緑の線は協力漁船の航跡です。" },
      { target: "legend", title: "色の意味", body: "赤は必要水深より浅い所、橙は余裕が1m未満の所です。上の「1年後」「3年後」で、浅くなる見込みに切り替えられます。" },
      { target: "detail", title: "区画の詳細", body: "いちばん急ぐ「東側の通り道」を選びました。浅いところ・下回る面積・下回る時期と、区画を通る断面を確かめます。数値の横の「？」で言葉の意味が出ます。", before: () => setSel({ type: "zone", id: "z-east" }) },
      { target: "estimate", title: "見積もり", body: "必要水深まで掘る砂や泥の量（土量）と概算費用です。単価は仮の値で、ここで変えられます。" },
      { target: "actions", title: "次にできること", body: "選んだ区画でできる操作がここに出ます。管理者は「しゅんせつ要望を作る」。押すと、数値の入った下書きができます。" },
      { target: "flow", title: "業務の流れ", body: "今どの段階にいるかを示します。番号を押すと、その段階の画面に移れます。" },
      { target: "roles", title: "立場の切り替え", body: "立場を変えると、最初に開く一覧と、出てくる操作が変わります。使い方はいつでも右上から開けます。" },
    ],
    collect: [
      { target: "browser", title: "協力漁船の一覧", body: "漁の行き帰りに魚群探知機で水深を測ってくれる船です。最後の航海が古い船は橙で示します。", before: () => { setTab("boats"); setSel(null); sceneRef.current?.resetCamera(); } },
      { target: "view", title: "航跡と区画", body: "緑の線が各船の航跡です。航跡が通らない区画は、年1回の測量船のデータのままになります。" },
      { target: "detail", title: "漁船の詳細", body: "「大漁丸」を選びました。通った区画と、次の航海で通ってほしい区画が分かります。連絡文はコピーしてそのまま使えます。", before: () => setSel({ type: "boat", id: "b-3" }) },
      { target: "detail", title: "データが古い区画", body: "「西岸壁の前」は240日前のデータです。データの欄の時計の印が目印です。", before: () => { setTab("zones"); setSel({ type: "zone", id: "z-berth" }); } },
      { target: "actions", title: "再測深を頼む", body: "データ収集の立場では、ここに「再測深を頼む」が出ます。押すと依頼の下書きができ、記録の一覧で進み具合を追えます。" },
      { target: "flow", title: "業務の流れ", body: "今どの段階にいるかを示します。番号を押すと、その段階の画面に移れます。" },
    ],
    fisher: [
      { target: "browser", title: "区画と漁場", body: "通り道の区画と、沖の漁場が並びます。漁業者の立場では、地図の色は水深（浅い＝黄〜深い＝紺）になります。", before: () => { setTab("zones"); setSel(null); sceneRef.current?.resetCamera(); } },
      { target: "view", title: "3Dの地図", body: "ドラッグで回転、ホイールで拡大。地形に重ねると、左下にその地点の水深が出ます。" },
      { target: "detail", title: "漁場の断面", body: "「沖の漁場」を選びました。漁場を横切る断面で、駆け上がり（急に浅くなる所）などの地形を確かめられます。", before: () => setSel({ type: "zone", id: "z-ground" }) },
      { target: "actions", title: "操業メモを残す", body: "気づいたことを、区画にひも付けてメモに残せます。記録の一覧から、あとで見返せます。" },
    ],
  };
  const hoverZone = hover && !Number.isNaN(hover.depth) ? zoneAt(hover.x / 10 + 0.5, hover.z / 10 + 0.5) : undefined;

  return (
    <div className="app ops">
      <AppHeader page="ops" choice={theme.choice} setChoice={theme.setChoice} onHelp={() => setHelp(true)}>
        <div className="seg roles" role="group" aria-label="使う人の立場" data-tour="roles">
          {ROLES.map((r) => (
            <button key={r.id} type="button" aria-pressed={role === r.id} onClick={() => changeRole(r.id)}>
              <Icon name={r.icon} /><span>{r.label}</span>
            </button>
          ))}
        </div>
      </AppHeader>

      <nav className="flow" aria-label="業務の流れ" data-tour="flow">
        {FLOW[role].map((label, i) => (
          <button key={label} type="button" aria-current={i === step ? "step" : undefined} className={i < step ? "done" : undefined} onClick={() => onFlow(i)}>
            <span className="num">{i + 1}</span><span className="lbl">{label}</span>
            {i < FLOW[role].length - 1 && <Icon name="arrow" size={14} />}
          </button>
        ))}
      </nav>

      <main className="ops-layout">
        {/* 左：対象物の一覧 */}
        <aside className="browser" aria-label="対象物の一覧" data-tour="browser">
          <div className="otabs" role="tablist" aria-label="対象物の種類">
            {([["zones", "zone", "区画", rows.length], ["boats", "ship", "漁船", BOATS.length], ["records", "file", "記録", records.length]] as [Tab, IconName, string, number][]).map(([t, icon, label, n]) => (
              <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)}>
                <Icon name={icon} />{label}<span className="cnt">{n}</span>
              </button>
            ))}
          </div>
          <div className="olist" role="tabpanel">
            {tab === "zones" && rows.map((r) => (
              <button key={r.zone.id} type="button" className="oitem" aria-pressed={selectedZoneId === r.zone.id} onClick={() => setSel({ type: "zone", id: r.zone.id })}>
                <span className={`sicon s-${r.stats.status}`}><Icon name={STATUS_ICON[r.stats.status]} /></span>
                <span className="otext">
                  <b>{r.zone.name}</b>
                  <small>{r.zone.need !== null ? <><span className="nw">必要 {r.zone.need}m</span>・<span className="nw">浅い所 {m(r.stats.shallow)}</span></> : <><span className="nw">漁場</span>・<span className="nw">平均 {m(r.stats.mean)}</span></>}</small>
                  {r.zone.need !== null && <small className={`st s-${r.stats.status}`}>{ZONE_STATUS[r.stats.status]}</small>}
                </span>
                {r.fresh.days > STALE_DAYS && <span className="stale" title={`データは${r.fresh.days}日前`}><Icon name="clock" size={14} />{r.fresh.days}日前</span>}
              </button>
            ))}
            {tab === "boats" && BOATS.map((b) => (
              <button key={b.id} type="button" className="oitem" aria-pressed={selectedBoatId === b.id} onClick={() => setSel({ type: "boat", id: b.id })}>
                <span className="sicon s-boat"><Icon name="ship" /></span>
                <span className="otext">
                  <b>{b.name}</b>
                  <small>測深 {b.soundings.toLocaleString("ja-JP")}点 ・通った区画 {zonesOfBoat(b).length}</small>
                  <small className={b.lastVoyageDaysAgo > STALE_DAYS ? "st s-caution" : "st"}>最後の航海 {b.lastVoyageDaysAgo}日前</small>
                </span>
              </button>
            ))}
            {tab === "records" && (
              <>
                {records.map((r) => (
                  <button key={r.id} type="button" className="oitem" aria-pressed={sel?.type === "record" && sel.id === r.id} onClick={() => setSel({ type: "record", id: r.id })}>
                    <span className="sicon"><Icon name={REC_ICON[r.kind]} /></span>
                    <span className="otext">
                      <b>{r.title}</b>
                      <small>{REC_KIND[r.kind]} ・{zoneName(r.zoneId)}</small>
                      <small className={`chip r-${r.status}`}>{REC_STATUS[r.status]}</small>
                    </span>
                  </button>
                ))}
                {!records.length && <p className="muted pad">記録はまだありません</p>}
              </>
            )}
          </div>
          <p className="about"><Icon name="info" />架空の漁港とモックデータで作った、個人開発の試作です。区画・必要水深・単価などはすべて仮の値です。</p>
        </aside>

        {/* 中：3D */}
        <section className="view" aria-label="3D表示" data-tour="view">
          {failed ? (
            <div className="fallback">この環境ではWebGLが使えないため、3Dを表示できません。左右の一覧と詳細はそのまま使えます。</div>
          ) : (
            <canvas ref={canvasRef} aria-label="港の海底地形の3D表示。ドラッグで回転、ホイールで拡大、区画をクリックで選択" />
          )}
          <div ref={labelRef} className="label-host" />
          <div className="vtop">
          <div className="glass vbar">
            <div className="seg" role="group" aria-label="色の意味">
              <button type="button" aria-pressed={colorMode === "need"} onClick={() => setColorMode("need")}><Icon name="alert" />必要水深との差</button>
              <button type="button" aria-pressed={colorMode === "depth"} onClick={() => setColorMode("depth")}><Icon name="droplet" />水深</button>
            </div>
            <div className="seg" role="group" aria-label="いつの見込みか">
              {[0, 1, 3].map((y) => (
                <button key={y} type="button" aria-pressed={years === y} onClick={() => setYears(y)}><Icon name="calendar" />{y === 0 ? "現在" : `${y}年後`}</button>
              ))}
            </div>
            <button type="button" className="toggle" aria-pressed={overlay} onClick={() => setOverlay(!overlay)}>
              <span className="box" aria-hidden="true">{overlay && <svg viewBox="0 0 16 16" width="12" height="12"><path d="M3 8.5l3 3 7-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>}</span>
              区画と航跡
            </button>
            <button type="button" className="icon-btn" onClick={goHome} aria-label="全体に戻す" title="全体に戻す"><Icon name="home" /></button>
          </div>
          <div className="glass legend2" aria-label="色の凡例" data-tour="legend">
            {colorMode === "need" ? (
              <>
                <span><i style={{ background: STATUS_COLOR.danger }} />必要水深より浅い</span>
                <span><i style={{ background: STATUS_COLOR.caution }} />余裕1m未満</span>
                <span><i style={{ background: "#7fb3cf" }} />余裕あり</span>
                <span><i className="boat-swatch" />漁船の航跡</span>
              </>
            ) : (
              <><span>0m</span><span className="ramp" style={{ background: `linear-gradient(90deg, ${LEGEND.join(",")})` }} /><span>26m</span></>
            )}
          </div>
          </div>
          <div className="glass readout" aria-live="polite">
            <Icon name="pin" />
            {hover ? (Number.isNaN(hover.depth) ? "陸" : <>水深 <b>{hover.depth.toFixed(1)}m</b>{hoverZone && <> ・{hoverZone.name}</>}</>) : "地形に重ねると水深を表示"}
          </div>
          {years > 0 && <p className="glass when"><Icon name="calendar" />{years}年後の見込み（堆積の速さはモック）</p>}
        </section>

        {/* 右：選んだ対象物の詳細と操作 */}
        <aside className="detail" aria-label="詳細" data-tour="detail">
          {sel === null && <Overview rows={rows} records={records} role={role} onZone={(id) => setSel({ type: "zone", id })} onTour={() => startTour(role)} />}
          {sel?.type === "zone" && rowOf(sel.id) && (
            <ZoneDetail
              row={rowOf(sel.id)!} role={role} profile={profile} years={years} unitPrice={unitPrice} setUnitPrice={setUnitPrice}
              records={records.filter((r) => r.zoneId === sel.id)}
              onRecord={(id) => setSel({ type: "record", id })}
              onBoat={(id) => { setTab("boats"); setSel({ type: "boat", id }); }}
              onCreate={(kind) => setSel({ type: "new", kind, zoneId: sel.id })}
            />
          )}
          {sel?.type === "boat" && (
            <BoatDetail boat={BOATS.find((b) => b.id === sel.id)!} rows={rows} onZone={(id) => { setTab("zones"); setSel({ type: "zone", id }); }} />
          )}
          {(sel?.type === "record" || sel?.type === "new") && (
            <RecordEditor
              key={sel.type === "record" ? sel.id : `new-${sel.kind}-${sel.zoneId}`}
              record={sel.type === "record" ? records.find((r) => r.id === sel.id) ?? null : null}
              draft={sel.type === "new" ? makeDraft(sel.kind, rowOf(sel.zoneId)!, unitPrice) : null}
              call={call} log={log}
              onSaved={(r) => { void reload(); setTab("records"); setSel({ type: "record", id: r.id }); }}
              onDeleted={() => { void reload(); setSel(null); }}
              onZone={(id) => { setTab("zones"); setSel({ type: "zone", id }); }}
            />
          )}
        </aside>
      </main>
      {welcome && <Welcome onStart={startTour} onSkip={() => { markSeen(); setWelcome(false); }} />}
      {help && <HelpDrawer page="ops" onClose={() => setHelp(false)} onTour={startTour} />}
      {tourRole && <Tour key={tourRole} steps={tourSteps[tourRole]} onClose={() => setTourRole(null)} />}
    </div>
  );
}

function makeDraft(kind: RecordKind, row: ZoneRow, unitPrice: number): Omit<HarborRecord, "id" | "updatedAt" | "version"> {
  const z = row.zone;
  if (kind === "dredge") return { kind, zoneId: z.id, title: `${z.name}の掘り下げ`, value: Math.round((row.stats.volume * unitPrice) / 10000), status: "draft", memo: `浅いところ ${m(row.stats.shallow)}／必要 ${z.need}m／土量 ${m3(row.stats.volume)}（余掘り${OVERDIG}m込み）` };
  if (kind === "resurvey") return { kind, zoneId: z.id, title: `${z.name}を測り直したい`, value: 30, status: "draft", memo: `現在のデータは${row.fresh.days}日前` };
  return { kind, zoneId: z.id, title: `${z.name}のメモ`, value: Math.round(row.stats.mean * 10) / 10, status: "draft", memo: "" };
}

// ---- 何も選んでいないとき：全体のまとめ ----
function Overview({ rows, records, role, onZone, onTour }: { rows: ZoneRow[]; records: HarborRecord[]; role: Role; onZone: (id: string) => void; onTour: () => void }) {
  const danger = rows.filter((r) => r.stats.status === "danger").length;
  const caution = rows.filter((r) => r.stats.status === "caution").length;
  const stale = rows.filter((r) => r.fresh.days > STALE_DAYS).length;
  const open = records.filter((r) => r.status !== "done").length;
  const first = rows[0];
  return (
    <div className="dcard">
      <h2><Icon name="zone" />港の全体</h2>
      <div className="kpis four">
        <Kpi icon="alert" tone="danger" label="下回る区画" value={`${danger}`} />
        <Kpi icon="clock" tone="caution" label="1年以内の見込み" value={`${caution}`} />
        <Kpi icon="calendar" label="データが古い区画" value={`${stale}`} />
        <Kpi icon="file" label="未完了の記録" value={`${open}`} />
      </div>
      <button type="button" className="next" onClick={() => onZone(first.zone.id)}>
        <span className={`sicon s-${first.stats.status}`}><Icon name={STATUS_ICON[first.stats.status]} /></span>
        <span><small>{role === "fisher" ? "まず確かめる区画" : "最初に対応する区画"}</small><b>{first.zone.name}</b></span>
        <Icon name="arrow" />
      </button>
      <p className="muted">一覧か3Dの区画を選ぶと、ここに詳しい値と、その区画でできる操作が出ます。</p>
      <button type="button" className="tourcard" onClick={onTour}>
        <Icon name="book" size={18} />
        <span><b>はじめての方へ</b><small>画面の見かたを順に案内します（1分ほど）</small></span>
        <Icon name="arrow" />
      </button>
    </div>
  );
}

function Kpi({ icon, label, value, tone, sub, help }: { icon: IconName; label: string; value: string; tone?: string; sub?: string; help?: string }) {
  return (
    <div className={`kpi${tone ? ` t-${tone}` : ""}`}>
      <span className="kl"><Icon name={icon} size={14} />{label}{help && <HelpTip id={help} />}</span>
      <b>{value}</b>
      {sub && <small>{sub}</small>}
    </div>
  );
}

// ---- 区画 ----
function ZoneDetail({ row, role, profile, years, unitPrice, setUnitPrice, records, onRecord, onBoat, onCreate }: {
  row: ZoneRow; role: Role; profile: ProfilePoint[]; years: number; unitPrice: number; setUnitPrice: (v: number) => void;
  records: HarborRecord[]; onRecord: (id: string) => void; onBoat: (id: string) => void; onCreate: (k: RecordKind) => void;
}) {
  const { zone: z, stats: s, fresh } = row;
  const cost = (s.volume * unitPrice) / 10000;
  return (
    <div className="dcard">
      <div className="dhead">
        <span className={`sicon s-${s.status}`}><Icon name={STATUS_ICON[s.status]} /></span>
        <div>
          <h2>{z.name}</h2>
          <p className="sub">{ZONE_KIND[z.kind]}{z.need !== null && <> ・必要水深 {z.need}m<HelpTip id="need" /></>}{years > 0 && <> ・{years}年後の見込み</>}</p>
        </div>
        <span className={`badge s-${s.status}`}>{ZONE_STATUS[s.status]}</span>
      </div>

      <div className="kpis">
        <Kpi icon="droplet" label="浅いところ" value={m(s.shallow)} sub="浅い方から5%の値" help="shallow" />
        <Kpi icon="droplet" label="平均" value={m(s.mean)} />
        {z.need !== null && <>
          <Kpi icon="zone" label="下回る面積" value={`${(s.shortRatio * 100).toFixed(1)}%`} tone={s.shortRatio > 0 ? "danger" : undefined} help="short" />
          <Kpi icon="clock" label="下回る時期" value={yearsText(s.yearsLeft)} tone={s.status === "danger" ? "danger" : s.status === "caution" ? "caution" : undefined} sub={`堆積 ${Math.round(z.sedimentPerYear * 100)}cm/年`} help="years" />
        </>}
        <Kpi icon="calendar" label="データ" value={`${fresh.days}日前`} tone={fresh.days > STALE_DAYS ? "caution" : undefined} sub={fresh.source === "boat" ? "協力漁船" : "測量船（年1回）"} help="fresh" />
      </div>

      <section className="dsec">
        <h3><Icon name="section" />区画を通る断面</h3>
        {profile.length ? <ProfileChart profile={profile} need={z.need} /> : <p className="muted">3Dが使えないため断面は出せません</p>}
      </section>

      {role === "admin" && z.need !== null && (
        <section className="dsec" data-tour="estimate">
          <h3><Icon name="calc" />しゅんせつの見積もり<HelpTip id="dredge" /></h3>
          <dl className="est">
            <div><dt>土量（余掘り{OVERDIG}m込み）<HelpTip id="overdig" /></dt><dd>{m3(s.volume)}</dd></div>
            <div><dt><label htmlFor="unit">単価（仮）</label></dt><dd><input id="unit" type="number" min={0} step={500} value={unitPrice} onChange={(e) => setUnitPrice(Math.max(0, Number(e.target.value) || 0))} /> 円/m³</dd></div>
            <div className="total"><dt>概算</dt><dd>{yen(cost)}</dd></div>
          </dl>
        </section>
      )}

      {role !== "fisher" && fresh.boats.length > 0 && (
        <section className="dsec">
          <h3><Icon name="ship" />この区画を測った漁船</h3>
          <div className="links">
            {fresh.boats.map((b) => <button key={b.id} type="button" className="link" onClick={() => onBoat(b.id)}><Icon name="ship" />{b.name}<small>{b.lastVoyageDaysAgo}日前</small></button>)}
          </div>
        </section>
      )}

      <section className="dsec">
        <h3><Icon name="file" />この区画の記録<span className="cnt">{records.length}</span></h3>
        {records.length ? (
          <div className="links">
            {records.map((r) => <button key={r.id} type="button" className="link" onClick={() => onRecord(r.id)}><Icon name={REC_ICON[r.kind]} />{r.title}<small className={`chip r-${r.status}`}>{REC_STATUS[r.status]}</small></button>)}
          </div>
        ) : <p className="muted">まだありません</p>}
      </section>

      <div className="actions" data-tour="actions">
        {role === "admin" && z.need !== null && <button type="button" className="btn primary" onClick={() => onCreate("dredge")}><Icon name="plus" />しゅんせつ要望を作る</button>}
        {role === "collect" && <button type="button" className={`btn${fresh.days > STALE_DAYS ? " primary" : ""}`} onClick={() => onCreate("resurvey")}><Icon name="plus" />再測深を頼む</button>}
        {role === "fisher" && <button type="button" className="btn primary" onClick={() => onCreate("memo")}><Icon name="plus" />操業メモを残す</button>}
      </div>
    </div>
  );
}

// ---- 協力漁船 ----
function BoatDetail({ boat, rows, onZone }: { boat: Boat; rows: ZoneRow[]; onZone: (id: string) => void }) {
  const passed = zonesOfBoat(boat).map((z) => rows.find((r) => r.zone.id === z.id)!);
  const notPassed = rows.filter((r) => !passed.includes(r) && r.zone.need !== null);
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
      </div>
      <div className="kpis">
        <Kpi icon="pin" label="測深点" value={`${boat.soundings.toLocaleString("ja-JP")}点`} />
        <Kpi icon="calendar" label="最後の航海" value={`${boat.lastVoyageDaysAgo}日前`} tone={boat.lastVoyageDaysAgo > STALE_DAYS ? "caution" : undefined} help="boat" />
      </div>
      <section className="dsec">
        <h3><Icon name="zone" />通った区画</h3>
        <div className="links">
          {passed.map((r) => <button key={r.zone.id} type="button" className="link" onClick={() => onZone(r.zone.id)}><span className={`dot s-${r.stats.status}`} />{r.zone.name}<small>{ZONE_STATUS[r.stats.status]}</small></button>)}
        </div>
      </section>
      {notPassed.length > 0 && (
        <section className="dsec">
          <h3><Icon name="target" />次の航海で通ってほしい区画</h3>
          <pre className="msg">{text}</pre>
          <button type="button" className="btn" onClick={copy}><Icon name="copy" />連絡文をコピー</button>
          <p className="status" role="status">{copied}</p>
        </section>
      )}
    </div>
  );
}

// ---- 記録（作成・編集・削除） ----
function RecordEditor({ record, draft, call, log, onSaved, onDeleted, onZone }: {
  record: HarborRecord | null;
  draft: Omit<HarborRecord, "id" | "updatedAt" | "version"> | null;
  call: <T>(method: string, path: string, fn: () => Promise<T>) => Promise<T>;
  log: ApiLog[];
  onSaved: (r: HarborRecord) => void; onDeleted: () => void; onZone: (id: string) => void;
}) {
  const base = record ?? draft!;
  const [title, setTitle] = useState(base.title);
  const [zoneId, setZoneId] = useState(base.zoneId);
  const [value, setValue] = useState(base.value === null ? "" : String(base.value));
  const [status, setStatus] = useState<RecordStatus>(base.status);
  const [memo, setMemo] = useState(base.memo);
  const [errors, setErrors] = useState<Partial<Record<string, string>>>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [armed, setArmed] = useState(false);
  const [version, setVersion] = useState(record?.version ?? 0);

  const save = async (e?: FormEvent) => {
    e?.preventDefault();
    if (busy) return;
    setBusy(true); setMessage("保存しています"); setErrors({});
    const body = { kind: base.kind, zoneId, title, value: value === "" ? null : Number(value), status, memo };
    try {
      const r = record
        ? await call("PATCH", `/records/${record.id}`, () => recordsApi.update(record.id, body, version))
        : await call("POST", "/records", () => recordsApi.create(body));
      setVersion(r.version);
      setMessage("保存しました");
      onSaved(r);
    } catch (err) {
      if (err instanceof ValidationError) { setErrors(err.fields); setMessage("入力を確認してください"); }
      else if (err instanceof ConflictError) {
        setMessage("別の端末で先に更新されていました。最新の内容を読み込みました。自分の変更を入れ直して保存してください");
        setMemo(err.latest.memo); setStatus(err.latest.status); setVersion(err.latest.version);
      } else setMessage("保存できませんでした");
    } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!record) return;
    if (!armed) { setArmed(true); return; }
    setBusy(true);
    try { await call("DELETE", `/records/${record.id}`, () => recordsApi.remove(record.id)); onDeleted(); }
    catch { setMessage("削除できませんでした"); setBusy(false); }
  };
  // Enterは日本語の変換確定に使うので送信しない。保存は ⌘/Ctrl + Enter
  const onKey = (e: KeyboardEvent<HTMLFormElement>) => {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void save(); }
    else if (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT") e.preventDefault();
  };

  return (
    <form className="dcard" onSubmit={save} onKeyDown={onKey} noValidate>
      <div className="dhead">
        <span className="sicon"><Icon name={REC_ICON[base.kind]} /></span>
        <div><h2>{record ? REC_KIND[base.kind] : `${REC_KIND[base.kind]}を作る`}</h2>
          <p className="sub">{record ? `更新 ${record.updatedAt}・版 ${version}` : "下書きから始めます"}</p></div>
      </div>
      <label className="fld">件名
        <input value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} aria-invalid={!!errors.title} placeholder="Enterでは保存されません（変換の確定に使うため）" />
        {errors.title && <small className="err">{errors.title}</small>}
      </label>
      <div className="two">
        <label className="fld">区画
          <select value={zoneId} onChange={(e) => setZoneId(e.target.value)}>
            {ZONES.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}
          </select>
        </label>
        <label className="fld">{VALUE_LABEL[base.kind]}
          <input type="number" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} aria-invalid={!!errors.value} />
          {errors.value && <small className="err">{errors.value}</small>}
        </label>
      </div>
      <label className="fld">状態
        <select value={status} onChange={(e) => setStatus(e.target.value as RecordStatus)}>
          {(Object.keys(REC_STATUS) as RecordStatus[]).map((s) => <option key={s} value={s}>{REC_STATUS[s]}</option>)}
        </select>
      </label>
      <label className="fld">申し送り
        <textarea rows={3} maxLength={500} value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="Shift+Enterで改行。保存は ⌘+Enter（WindowsはCtrl+Enter）" />
      </label>
      <div className="actions">
        <button type="submit" className="btn primary" disabled={busy}><Icon name="save" />保存<kbd>⌘ Enter</kbd></button>
        <button type="button" className="btn" onClick={() => onZone(zoneId)}><Icon name="target" />区画を見る</button>
        {record && <button type="button" className={`btn push${armed ? " danger" : ""}`} onClick={remove} disabled={busy}><Icon name="trash" />{armed ? "もう一度押すと削除" : "削除"}</button>}
      </div>
      <p className="status" role="status">{message}</p>
      <details className="apilog">
        <summary><Icon name="api" />モックAPIの動き</summary>
        <ol>{log.map((l, i) => <li key={i} className={l.ok ? "" : "ng"}><span>{l.at}</span><b>{l.method}</b><span>{l.path}</span><span>{l.result}</span></li>)}</ol>
        {record && <button type="button" className="btn" onClick={() => { recordsApi.touch(record.id); setMessage("別の端末で更新されたことにしました。保存すると409になります"); }}><Icon name="refresh" />別の端末で更新されたことにする</button>}
      </details>
    </form>
  );
}
