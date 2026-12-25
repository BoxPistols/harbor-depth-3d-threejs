// 技術ガイド。業務の画面と同じ福田漁港の3Dを、測った格子だけの状態から、章ごとに1つずつ描き方を足して見せる。
// 章ごとに、その章の描き方だけを切り替えて見比べられる。「自由に触る」では、すべてを1つずつ切り替えられる
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { describeEnv, rowsToMarkdown, type MeasureRow } from "../lib/measure";
import { createSignal, useSignal, type Signal } from "../react/signal";
import { useNeeds } from "../react/useNeeds";
import { usePortScene } from "../react/usePortScene";
import { useSite } from "../react/useSite";
import type { PickResult } from "../scene/port/PortScene";
import { SPACING, type SeabedColor } from "../scene/port/seabed";
import { BOATS } from "../site/boats";
import type { ProfilePoint } from "../site/field";
import type { Pt } from "../site/types";
import { viewOfZone } from "../site/views";
import { OVERDIG, byUrgency, zoneStats } from "../site/zones";
import { AppHeader } from "../ui/AppHeader";
import { Compass } from "../ui/Compass";
import { Icon } from "../ui/Icon";
import { Board } from "../ui/board/Board";
import type { BoardSize } from "../ui/board/heights";
import { ProfileChart } from "../ui/ProfileChart";
import { StatusBar } from "../ui/StatusBar";
import { CHAPTERS, CUT, SWITCHES, idleOf, toOptions, type Show } from "../ui/guide";
import { HelpDrawer } from "../ui/help/HelpDrawer";
import { useCoarse, useCompact } from "../ui/useCompact";
import type { useTheme } from "../ui/useTheme";
import { Fold } from "../ui/wide/Fold";
import { WideExit } from "../ui/wide/WideButton";
import { useWide } from "../ui/wide/useWide";
import { SourcesDialog } from "./ops/SourcesDialog";
import { Legend } from "./ops/Stage";

type Ends = { a: Pt | null; b: Pt | null };
const NONE: Ends = { a: null, b: null };
/** 3Dの上に重ねる札と板 */
const COVERS = ".bar-group, .stepper, .guide-top > *, .readout, .compass, .board.is-sheet, .fold, .wide-exit";
const TIER_NAME = { high: "高", medium: "中", low: "低" } as const;
const COLORS: [SeabedColor, string][] = [["real", "実際の見た目"], ["depth", "水深"], ["need", "必要水深との差"]];

export function GuidePage({ theme }: { theme: ReturnType<typeof useTheme> }) {
  const [mode, setMode] = useState<"guide" | "free">("guide");
  const [step, setStep] = useState(0);
  const [show, setShow] = useState<Show>(CHAPTERS[0].show);
  /** この章の描き方を入れて見せているか。false なら、それだけを抜いた状態 */
  const [on, setOn] = useState(true);
  const chapter = CHAPTERS[step], reading = mode === "guide";
  const shown = useMemo(() => (reading && !on ? { ...show, ...chapter.compare.without } : show), [reading, on, show, chapter]);
  const change = (part: Partial<Show>) => setShow({ ...show, ...part });

  const [ends, setEnds] = useState<Ends>(NONE);
  const [profile, setProfile] = useState<ProfilePoint[]>([]);
  const [rows, setRows] = useState<MeasureRow[]>([]);
  const [measuring, setMeasuring] = useState(false);
  const [notice, setNotice] = useState("");
  const [failed, setFailed] = useState<"" | "webgl" | "data">("");
  const [help, setHelp] = useState(false);
  const [board, setBoard] = useState<BoardSize>("half");
  const [sources, setSources] = useState(false);
  // 細かく変わる値は、画面全体を描き直さずに、読む部品だけへ渡す
  const [hover, heading] = useMemo(() => [createSignal<PickResult | null>(null), createSignal(0)] as const, []);

  const [state, retry] = useSite(), site = state.status === "ready" ? state.site : null;
  const [zones] = useNeeds();
  const judged = useMemo(() => (site ? zones.map((zone) => ({ zone, stats: zoneStats(site.field, zone, shown.years) })).sort(byUrgency) : []), [site, zones, shown.years]);

  const compact = useCompact();
  const [folded, setFolded] = useState(false), [wide, setWide] = useWide(!!failed || state.status === "error");
  const cutRef = useRef<HTMLDivElement>(null), picked = useRef(false);
  const stepperRef = useRef<HTMLElement>(null), layoutRef = useRef<HTMLElement>(null), canvasRef = useRef<HTMLCanvasElement>(null), labelRef = useRef<HTMLDivElement>(null);
  const { ref: sceneRef, ready, progress, still } = usePortScene(canvasRef, labelRef, failed ? null : site, toOptions(shown, theme.dark), chapter.view, {
    onHover: hover.set,
    onHeading: heading.set,
    // 1回目で始点、2回目で終点、3回目で始点からやり直す
    onPick: (p) => {
      if (!p) return;
      const at: Pt = [p.x, p.z];
      picked.current = true;
      setEnds((cur) => {
        if (!cur.a || cur.b) return { a: at, b: null };
        return Math.hypot(at[0] - cur.a[0], at[1] - cur.a[1]) < 5 ? cur : { a: cur.a, b: at }; // 同じ所を2度押したときは、終点にしない
      });
    },
    onSelectZone: (id) => {
      const zone = zones.find((z) => z.id === id);
      if (zone) sceneRef.current?.frameTo((lens) => viewOfZone(zone, lens));
    },
    onNotice: setNotice,
    onError: (e, why) => { console.warn("3Dを表示できません", e); setFailed(why); },
  }, shown.light ? "low" : undefined);
  const tier = ready ? sceneRef.current?.tier : undefined;
  // low の段でも比べられる章か。低の段を自分で選んだときは、断りを出さない
  const limit = tier === "low" && !shown.light ? chapter.low : undefined;

  // 携帯の画面では、説明の板と3Dの上の札に隠れていない所の真ん中に、見せたい所が来るようにする。区画の名札は、札の下で切れないようにする
  useEffect(() => {
    const q = (s: string) => layoutRef.current?.querySelector(s), [view, top, read, sheet] = [q(".view"), q(".guide-top"), q(".readout"), q(".board")];
    if (!view || !top || !read || !sheet) return;
    const tell = () => {
      const v = view.getBoundingClientRect(), t = top.getBoundingClientRect(), r = read.getBoundingClientRect();
      const covers = [...(layoutRef.current?.closest(".app")?.querySelectorAll(COVERS) ?? [])].map((el) => el.getBoundingClientRect()).filter((c) => c.width);
      sceneRef.current?.setCovers(covers.map((c) => [c.left - v.left, c.top - v.top, c.right - v.left, c.bottom - v.top]));
      sceneRef.current?.setInsets(compact ? { left: t.left - v.left, right: 0, top: t.bottom - v.top, bottom: v.bottom - r.top } : { left: 0, right: 0, top: 0, bottom: 0 });
    };
    tell();
    const watch = new ResizeObserver(tell);
    for (const el of [view, top, sheet]) watch.observe(el);
    return () => watch.disconnect();
  }, [ready, compact, shown, folded, wide, sceneRef]);

  const open = (i: number) => { setStep(i); setShow(CHAPTERS[i].show); setOn(true); };
  useEffect(() => { if (reading) sceneRef.current?.go(chapter.view, 1800); }, [reading, chapter, sceneRef]);
  // 章の並びは横に長いので、いまの章が見える所まで送る。説明は、先頭から読めるようにする
  useEffect(() => {
    stepperRef.current?.querySelector("[aria-current]")?.scrollIntoView({ inline: "center", block: "nearest" });
    layoutRef.current?.querySelector(".panel")?.scrollTo(0, 0);
  }, [reading, step]);
  useEffect(() => { setEnds(shown.cut ? { a: CUT[0], b: CUT[1] } : NONE); }, [shown.cut, chapter]);
  useEffect(() => {
    if (!ready) return;
    sceneRef.current?.setZones(judged.map(({ zone: z, stats }) => ({ id: z.id, name: z.name, polygon: z.poly, need: z.need, status: stats.status })), null);
  }, [ready, judged, sceneRef]);
  useEffect(() => { if (ready) sceneRef.current?.setTracks(BOATS, null); }, [ready, sceneRef]);
  // 3Dで点を押したら、断面の図が見える所まで説明を送る。携帯でたたんでいる板は、半分まで開く
  useEffect(() => {
    if (!picked.current || !ends.a) return;
    picked.current = false;
    if (ends.b) setBoard((b) => (b === "peek" ? "half" : b));
    cutRef.current?.scrollIntoView({ block: "nearest" });
  }, [ends]);
  useEffect(() => { setProfile(sceneRef.current?.setSection(ends.a, ends.b) ?? []); }, [ends, ready, shown.years, sceneRef]);

  useEffect(() => setMeasuring(false), [ready]); // 測っている間に3Dを作り直したら、その計測は終わらない
  const measure = async () => {
    const scene = sceneRef.current;
    if (!scene) return;
    setMeasuring(true);
    const stats = await scene.measure();
    setMeasuring(false);
    setRows((r) => [...r, { ...stats, spacing: SPACING[stats.tier], shadows: shown.shadows && stats.tier !== "low", sea: shown.sky }]);
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(rowsToMarkdown(rows, describeEnv()));
      setNotice("Markdownの表をコピーしました");
    } catch {
      setNotice("コピーできませんでした。ブラウザの設定を確認してください");
    }
  };

  const look = shown.bed ? shown.color : "real";
  const idle = idleOf(shown, tier === "low"), idleOn = (key: string) => idle.some((i) => i.keys.includes(key as never));
  const cut = (
    <div className="cut" ref={cutRef}>
      {ends.a && ends.b
        ? <ProfileChart profile={profile} onProbe={(p) => sceneRef.current?.setProbe(p && [p.x, p.z])} />
        : <p className="muted">{ends.a ? "終点を押してください" : "海の上を2か所押すと、その間の断面を表示"}</p>}
      {ends.a && <button type="button" className="btn" onClick={() => setEnds(NONE)}><Icon name="x" />断面を消す</button>}
    </div>
  );
  return (
    <div className={`app${wide ? " is-wide" : ""}${!compact && folded ? " fold-right" : ""}`}>
      <AppHeader page="guide" choice={theme.choice} setChoice={theme.setChoice} onHelp={() => setHelp(true)} onWide={failed || state.status === "error" ? undefined : () => setWide(true)}>
        <div className="seg" role="group" aria-label="見かた">
          <button type="button" aria-pressed={reading} onClick={() => { setMode("guide"); open(step); }}><Icon name="book" /><span>章ごとに読む</span></button>
          <button type="button" aria-pressed={!reading} onClick={() => { setShow(shown); setMode("free"); }}><Icon name="hand" /><span>自由に触る</span></button>
        </div>
      </AppHeader>

      {reading && (
        <nav className="stepper" aria-label="ガイドの段階" ref={stepperRef}>
          {CHAPTERS.map((c, i) => (
            <button key={c.id} type="button" aria-current={i === step ? "step" : undefined} aria-label={`${i + 1} ${c.title}`} title={c.title} className={i < step ? "done" : undefined} onClick={() => open(i)}>
              <span className="num">{i + 1}</span><span className="lbl">{c.short}</span>
            </button>
          ))}
        </nav>
      )}

      <main className="layout" ref={layoutRef}>
        <section className="view" aria-label="3D表示">
          {failed || state.status === "error" ? (
            <div className="fallback">
              <p><Icon name="alert" size={20} />{failed === "webgl" ? "この環境ではWebGLが使えないため、3Dを表示できません。" : state.status === "error" ? state.message : "3Dのデータを読み込めませんでした。通信の状態を確かめてください。"}</p>
              {failed !== "webgl" && <button type="button" className="btn" onClick={() => { setFailed(""); if (state.status === "error") retry(); }}><Icon name="refresh" />もう一度読み込む</button>}
            </div>
          ) : (
            <canvas ref={canvasRef} tabIndex={0} aria-label="福田漁港の3D表示。ドラッグで回転、ホイールで拡大、海の上を2か所押すと断面、矢印キーで移動" />
          )}
          <div ref={labelRef} className="label-host" style={{ visibility: shown.labels ? undefined : "hidden" }} />
          {still && !ready && !failed && state.status !== "error" && <img className="still" src={still} alt="" />}
          {!failed && !ready && state.status !== "error" && <div className={still ? "veil is-over" : "veil"} role="status"><span>港を読み込んでいます</span><i style={{ width: `${Math.round((site ? 0.2 + progress * 0.8 : 0.1) * 100)}%` }} /></div>}
          <div className="guide-top">
            {shown.mesh && <div className="float legend" role="group" aria-label="格子の凡例"><span><i className="k-line" />{tier ? `${SPACING[tier]}mごと` : "網の目ごと"}</span><span><i className="k-line bold" />その10倍ごと</span></div>}
            <Legend look={look} zones={shown.zones} tracks={shown.tracks} short={compact} />
            {look === "need" && <p className="float outside">区画の外は水深の色</p>}
            <p className="glass exag">{shown.exag === 1 ? "高さは実寸で表示" : compact ? `海底の高さ${shown.exag}倍` : `海底の高さは${shown.exag}倍に強調して表示`}</p>
          </div>
          {!failed && <HeadingCompass heading={heading} />}
          <Depth hover={hover} />
          <p className="glass hint">ドラッグで回転・ホイールで拡大・海の上を2か所押すと断面</p>
        </section>

        <Board size={board} onSize={setBoard} view={reading ? chapter.id : "free"}>
        <aside className="panel">
          {reading ? (
            <section className="card guide" aria-live="polite">
              <div className="guide-head"><span className="count">{step + 1} / {CHAPTERS.length}</span><h2>{chapter.title}</h2></div>
              <p>{chapter.body}</p>
              <div className="compare" role="group" aria-label="見比べる">
                <span>見比べる</span>
                <div className="seg fill">
                  <button type="button" aria-pressed={!on} disabled={limit && !limit.usable} onClick={() => setOn(false)}>{chapter.compare.off}</button>
                  <button type="button" aria-pressed={on} disabled={limit && !limit.usable} onClick={() => setOn(true)}>{chapter.compare.on}</button>
                </div>
                {limit && <small>{limit.text}</small>}
              </div>
              {ends.a && cut}
              {chapter.id === "calc" && judged.length > 0 && (
                <dl className="stats">
                  <div><dt>必要水深を下回る</dt><dd>{judged.filter((r) => r.stats.status === "danger").length}区画</dd></div>
                  <div><dt>掘る土量（余掘り{OVERDIG}m込み）</dt><dd>{Math.round(judged.reduce((sum, r) => sum + r.stats.volume, 0)).toLocaleString("ja-JP")}m³</dd></div>
                </dl>
              )}
              <ul className="points">{chapter.points.map((t) => <li key={t}>{t}</li>)}</ul>
              <p className="try"><Icon name="pin" />{chapter.tryIt}</p>
              <p className="where"><Icon name="zone" /><span><b>業務の画面では</b>{chapter.where}</span></p>
              <details>
                <summary><Icon name="code" />コードの要点<span className="file">{chapter.file}</span></summary>
                <pre><code>{chapter.code}</code></pre>
              </details>
              <div className="row nav">
                <button type="button" className="btn" disabled={step === 0} onClick={() => open(step - 1)}>前へ</button>
                {step < CHAPTERS.length - 1
                  ? <button type="button" className="btn primary" onClick={() => open(step + 1)}>次へ</button>
                  : <a className="btn primary" href="#/">業務の画面へ</a>}
              </div>
            </section>
          ) : (
            <section className="card">
              <h2><Icon name="layers" />表示</h2>
              <Choice label="海の見え方" options={COLORS} value={shown.color} set={(color) => change({ color, bed: true })} />
              <label className="field">
                <span className="label">海底の高さの強調 <output>{shown.exag === 1 ? "実寸" : `${shown.exag}倍`}</output></span>
                <input type="range" min={1} max={8} step={1} value={shown.exag} disabled={idleOn("exag")} style={{ "--at": `${((shown.exag - 1) / 7) * 100}%` } as React.CSSProperties} onChange={(e) => change({ exag: Number(e.target.value) })} />
              </label>
              <div className="toggles">
                {SWITCHES.map(([key, label]) => <Toggle key={key} on={shown[key]} idle={idleOn(key)} set={(v) => change({ [key]: v })}>{label}</Toggle>)}
              </div>
              {idle.length > 0 && <ul className="points muted">{idle.map(({ keys, why }) => <li key={why}>{keys.map((k) => (k === "exag" ? "高さの強調" : SWITCHES.find(([key]) => key === k)![1])).join("・")}：{why}</li>)}</ul>}
              <button type="button" className="btn" onClick={() => sceneRef.current?.go(chapter.view)}><Icon name="home" />カメラを戻す</button>
            </section>
          )}

          {!reading && <section className="card"><h2><Icon name="section" />断面</h2>{cut}</section>}

          {(!reading || chapter.id === "tier") && (
            <section className="card">
              <h2><Icon name="gauge" />計測</h2>
              <p className="muted">2秒間休まず描いて、1コマの重さと速さを測ります。</p>
              <div className="row">
                <button type="button" className="btn primary" onClick={() => void measure()} disabled={!ready || measuring}><Icon name="plus" />{measuring ? "計測中" : "この条件で測る"}</button>
                <button type="button" className="btn" onClick={() => void copy()} disabled={!rows.length}><Icon name="copy" />表をコピー</button>
                <button type="button" className="btn" onClick={() => setRows([])} disabled={!rows.length} aria-label="記録を消す"><Icon name="trash" /></button>
              </div>
              {rows.length > 0 && (
                <table className="log">
                  <thead><tr><th scope="col">段</th><th scope="col">影</th><th scope="col">海</th><th scope="col">三角形</th><th scope="col">描画命令</th><th scope="col">fps</th></tr></thead>
                  <tbody>
                    {rows.map((r, i) => (
                      <tr key={i}>
                        <td>{TIER_NAME[r.tier]}</td><td>{r.shadows ? "あり" : "なし"}</td><td>{r.sea ? "あり" : "なし"}</td>
                        <td>{r.triangles.toLocaleString("ja-JP")}</td><td>{r.calls.toLocaleString("ja-JP")}</td><td>{Math.round(r.fps)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          )}
          <p className="status" role="status">{notice}</p>
        </aside>
        </Board>
        {!compact && <Fold side="right" name="説明" folded={folded} onFold={setFolded} note={reading ? { text: chapter.short } : undefined} />}
      </main>
      <StatusBar
        items={[
          { k: "海底の測量", v: site?.data.meta.survey.sea ?? "—" },
          { k: "描き込みの段", v: tier ? TIER_NAME[tier] : "—" },
          { k: "高さの強調", v: shown.exag === 1 ? "なし" : `${shown.exag}倍` },
          { k: "時点", v: shown.years ? `${shown.years}年後の見込み` : "現在" },
        ]}
        note="地形と水深は実測、区画・漁船・記録は仮"
        onSources={() => setSources(true)}
      />
      {wide && <WideExit onClick={() => setWide(false)} />}
      {help && <HelpDrawer page="guide" onClose={() => setHelp(false)} />}
      {sources && <SourcesDialog meta={site?.data.meta ?? null} onClose={() => setSources(false)} />}
    </div>
  );
}

function HeadingCompass({ heading }: { heading: Signal<number> }) { return <Compass heading={useSignal(heading)} />; }

/** 指している地点の水深 */
function Depth({ hover }: { hover: Signal<PickResult | null> }) {
  const s = useSignal(hover)?.sample, coarse = useCoarse();
  return (
    <div className="glass readout">
      <Icon name="pin" />
      {!s ? (coarse ? "海の上を押すと水深を表示" : "海の上を指すと水深を表示") : s.kind === "land" ? "陸" : s.kind === "measured" ? <>水深 <b>{s.depth.toFixed(1)}m</b></> : "測っていない所"}
    </div>
  );
}

function Choice<T extends string>({ label, options, value, set }: { label: string; options: [T, string][]; value: T; set: (v: T) => void }) {
  return (
    <div className="field">
      <span className="label">{label}</span>
      <div className="seg" role="group" aria-label={label}>
        {options.map(([v, text]) => <button key={v} type="button" aria-pressed={value === v} onClick={() => set(v)}>{text}</button>)}
      </div>
    </div>
  );
}

/** idle は、いまの組み合わせでは切り替えても絵が変わらないとき */
function Toggle({ on, idle, set, children }: { on: boolean; idle: boolean; set: (v: boolean) => void; children: ReactNode }) {
  return (
    <button type="button" className="toggle" aria-pressed={on} disabled={idle} onClick={() => set(!on)}>
      <span className="box" aria-hidden="true">{on && <svg viewBox="0 0 16 16" width="12" height="12"><path d="M3 8.5l3 3 7-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>}</span>
      {children}
    </button>
  );
}
