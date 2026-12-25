// 能登半島地震（2024年1月1日）の隆起を、地震前の地形に重ねて再現するシミュレーション。
// 断層モデル（Okada 1985）の上下変位を、地震前→地震後の割合で足していく。写真があるのは地震前と地震後だけで、途中は計算でつなぐ。
// 今も海の下の海底は推定。測量船やドローンの測深（CSV）を読み込むと、その範囲を置き換える
import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { uplift as UPLIFT_COLOR } from "../design/tokens";
import { AppHeader } from "../ui/AppHeader";
import { Compass } from "../ui/Compass";
import { Icon } from "../ui/Icon";
import { Board } from "../ui/board/Board";
import type { BoardSize } from "../ui/board/heights";
import { useCoarse, useCompact } from "../ui/useCompact";
import { HelpDrawer } from "../ui/help/HelpDrawer";
import type { useTheme } from "../ui/useTheme";
import { Fold } from "../ui/wide/Fold";
import { WideExit } from "../ui/wide/WideButton";
import { useWide } from "../ui/wide/useWide";
import { CAVEATS, FIT_RMS, Kind, NOTO_FAULTS, SOURCES, applySoundings, emergedArea, nowText, parseSoundingsCsv, photoText, sceneAt, sectionOf, slipText, spotAt, type SectionPoint, type Sounding, type Spot, type Terrain } from "../domain/uplift/noto";
import { momentMagnitude } from "../domain/uplift/okada";
import { StatusBar } from "../ui/StatusBar";
import { UP_MAX, UP_MIN, UpliftScene, type UpliftColor } from "../scene/UpliftScene";
import { loadUplift, type UpliftData } from "../scene/uplift/load";

const PLAY_SECONDS = 4;
const fmt = (v: number, d = 1) => `${v >= 0 ? "" : "−"}${Math.abs(v).toFixed(d)}`;
const elevText = (v: number) => (v > 0 ? `標高 ${fmt(v)}m` : `水深 ${fmt(-v)}m`);
/** 地震前の高さの出どころ */
const KIND_TEXT: Record<number, string> = {
  [Kind.before]: "地震前の測量", [Kind.after]: "地震後の測量から逆算", [Kind.guess]: "推定", [Kind.sounding]: "読み込んだ測深",
};
/** 3Dの下の読み取りで、測った値でない高さに添える断り */
const KIND_NOTE: Record<number, string> = { [Kind.after]: "（逆算）", [Kind.guess]: "（推定）" };

export function NotoPage({ theme }: { theme: ReturnType<typeof useTheme> }) {
  const { choice, setChoice, dark } = theme;
  const compact = useCompact(), press = useCoarse() ? "タップ" : "クリック";
  const viewRef = useRef<HTMLElement>(null), notesRef = useRef<HTMLDivElement>(null), readRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const labelRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<UpliftScene | null>(null);
  const [data, setData] = useState<UpliftData | null>(null);
  /** 地震前の地形。測深を読み込むと入れ替わる */
  const [terrain, setTerrain] = useState<Terrain | null>(null);
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [failed, setFailed] = useState(false);
  const [help, setHelp] = useState(false);
  const [board, setBoard] = useState<BoardSize>("half");
  const [folded, setFolded] = useState(false), [wide, setWide] = useWide(failed || loadError);

  const [t, setT] = useState(1);
  const [playing, setPlaying] = useState(false);
  const [exag, setExag] = useState(1);
  const [upExag, setUpExag] = useState(1);
  const [color, setColor] = useState<UpliftColor>("photo");
  const [water, setWater] = useState(true);
  const [coast, setCoast] = useState(true);
  const [slipScale, setSlipScale] = useState(100);
  const [heading, setHeading] = useState(0);
  const [hover, setHover] = useState<Spot | null>(null);
  const [picked, setPicked] = useState<Spot | null>(null);
  const [sec, setSec] = useState<{ a: Spot | null; b: Spot | null }>({ a: null, b: null });
  const [soundings, setSoundings] = useState<string>("");

  /** 読み直した回数。増えると、地形と写真を読み直す */
  const [tries, setTries] = useState(0);

  // 地形を読む（約1.6MB。写真は3Dの側で読む）
  useEffect(() => {
    let alive = true;
    loadUplift().then((d) => { if (alive) { setData(d); setTerrain(d.terrain); } }, () => { if (alive) setLoadError(true); });
    return () => { alive = false; };
  }, [tries]);

  const uplift = data?.uplift ?? null, slip = slipScale / 100, rise = t * slip;
  const mw = useMemo(() => momentMagnitude(NOTO_FAULTS.map((f) => ({ ...f, slip: f.slip * slip }))), [slip]);
  const max = useMemo(() => uplift?.reduce((a, b) => Math.max(a, b), -Infinity), [uplift]);
  const area = useMemo(() => terrain && uplift ? emergedArea(terrain, uplift, rise) : null, [terrain, uplift, rise]);
  const profile = useMemo<SectionPoint[]>(() => terrain && uplift && sec.a && sec.b ? sectionOf(terrain, uplift, sec.a, sec.b, rise) : [], [terrain, uplift, sec, rise]);

  // 3Dを作る（地形が届いてから1回）
  const latest = useRef({ t, slip, exag, upExag, color, water, coast, dark });
  latest.current = { t, slip, exag, upExag, color, water, coast, dark };
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !data) return;
    let scene: UpliftScene;
    try {
      scene = new UpliftScene(canvas, data, latest.current, labelRef.current ?? undefined);
    } catch {
      setFailed(true);
      return;
    }
    scene.onHover = setHover;
    scene.onHeading = setHeading;
    scene.onReady = () => setReady(true);
    scene.onError = () => setLoadError(true);
    scene.onPick = (p) => {
      setPicked(p);
      // 同じ所を2度押したときは、長さの無い断面になるので、終点にしない
      setSec((s) => (!s.a || s.b ? { a: p, b: null } : Math.hypot(p.x - s.a.x, p.z - s.a.z) < 5 ? s : { a: s.a, b: p }));
    };
    const fps = Number(new URLSearchParams(window.location.search).get("fps"));
    if (fps > 0) scene.setMaxFps(fps);
    sceneRef.current = scene;
    return () => { scene.dispose(); sceneRef.current = null; };
  }, [data, tries]);

  useEffect(() => { sceneRef.current?.update({ t, slip, exag, upExag, color, water, coast, dark }); }, [t, slip, exag, upExag, color, water, coast, dark]);
  // 携帯の画面では、板と3Dの上の札に隠れていない所の真ん中に、見ている所が来るようにする
  useEffect(() => {
    const view = viewRef.current, notes = notesRef.current, read = readRef.current;
    if (!view || !notes || !read) return;
    const tell = () => {
      const v = view.getBoundingClientRect(), n = notes.getBoundingClientRect(), r = read.getBoundingClientRect();
      sceneRef.current?.setInsets(compact ? { left: n.left - v.left, right: 0, top: n.bottom - v.top, bottom: v.bottom - r.top } : { left: 0, right: 0, top: 0, bottom: 0 });
    };
    tell();
    const watch = new ResizeObserver(tell);
    for (const el of [view, notes, view.parentElement?.querySelector(".board")]) if (el) watch.observe(el);
    return () => watch.disconnect();
  }, [data, ready, compact, board, wide]);
  useEffect(() => { sceneRef.current?.setSection(sec.a, sec.b); }, [sec, rise, exag, upExag, terrain]);

  // 再生：地震前から地震後まで PLAY_SECONDS 秒で動かす
  useEffect(() => {
    if (!playing) return;
    let id = 0;
    const start = performance.now();
    const t0 = t >= 1 ? 0 : t;
    const tick = (now: number) => {
      const v = Math.min(1, t0 + (now - start) / 1000 / PLAY_SECONDS);
      setT(v);
      if (v < 1) id = requestAnimationFrame(tick); else setPlaying(false);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [playing]); // eslint-disable-line react-hooks/exhaustive-deps

  const points = useRef<Sounding[]>([]);
  const onCsv = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !terrain || !uplift) return;
    try {
      // 地形は地震前の高さで持っているので、地震後に測った値からは、持ち上がった分を引く
      const before = parseSoundingsCsv(await file.text()).map((p) => {
        const { x, z } = sceneAt(terrain, p.lon, p.lat);
        return { ...p, z: p.z - (spotAt(terrain, uplift, x, z)?.uplift ?? 0) };
      });
      const next = applySoundings(terrain, before);
      setTerrain(next.terrain);
      sceneRef.current?.setTerrain(next.terrain, points.current = [...points.current, ...next.used]);
      setSoundings(next.used.length ? `${next.used.length.toLocaleString("ja-JP")}点の測深で海底を置き換えました（3Dの緑の点）` : "範囲の中の海に当たる点がありませんでした。経度,緯度,水深 の順か確かめてください");
    } catch {
      setSoundings("ファイルを読み込めませんでした。もう一度選び直してください");
    } finally {
      e.target.value = "";
    }
  };

  const now = nowText(t, slip), tLabel = t === 0 || (t === 1 && slip === 1) ? now : `${Math.round(t * 100)}%`, spot = hover ?? picked;

  return (
    <div className={`app${wide ? " is-wide" : ""}${!compact && folded ? " fold-right" : ""}`}>
      <AppHeader page="noto" choice={choice} setChoice={setChoice} onHelp={() => setHelp(true)} onWide={failed || loadError ? undefined : () => setWide(true)}>
        <p className="lead">2024年 能登半島地震の隆起を、地震前後の写真と地形で再現</p>
      </AppHeader>

      <main className="layout">
        <section className="view" ref={viewRef} aria-label="3D表示">
          {loadError ? (
            <div className="fallback">
              <p><Icon name="alert" size={20} />地形のデータを読めませんでした。通信の状態を確かめてください。</p>
              <button type="button" className="btn" onClick={() => { setLoadError(false); setSoundings(""); points.current = []; setTries((n) => n + 1); }}><Icon name="refresh" />もう一度読み込む</button>
            </div>
          ) : failed ? (
            <div className="fallback">この環境ではWebGLが使えないため、3Dを表示できません。</div>
          ) : (
            <canvas ref={canvasRef} tabIndex={0} aria-label="鹿磯漁港の周りの地形の3D表示。ドラッグで回転、ホイールで拡大、矢印キーで移動、クリックかEnter（真ん中の印の所）で地点と断面を選ぶ" />
          )}
          <div ref={labelRef} className="label-host" />
          <div className="noto-notes" ref={notesRef}>
            <div className="glass legend" aria-label="色の凡例">
              {color === "uplift" ? (
                <><span>隆起 {UP_MIN}m以下</span><span className="ramp" style={{ background: `linear-gradient(90deg, ${UPLIFT_COLOR.up.join(",")})` }} /><span>{UP_MAX}m</span></>
              ) : <span>{photoText(t, slip)}</span>}
              {color === "uplift" && slip !== 1 && t > 0 && <span>{slipText(slip)}</span>}
              {color === "uplift" && water && <span><i className="hatch" style={{ background: `repeating-linear-gradient(135deg, ${UPLIFT_COLOR.seaSurface} 0 1.5px, ${UPLIFT_COLOR.up[2]} 1.5px 5px)` }} />斜線は海</span>}
              {color === "photo" && !water && t < 1 && <span>海の底の色は地震後の写真から</span>}
              {coast && (
                <>
                  <span><i className="line" style={{ background: UPLIFT_COLOR.coastBefore }} />地震前の海岸線</span>
                  {t > 0 && <span><i className="line" style={{ background: color === "uplift" ? UPLIFT_COLOR.coastOnUp : UPLIFT_COLOR.coastAfter }} />{now}の海岸線</span>}
                </>
              )}
            </div>
            <p className="glass exag">{exag === 1 && upExag === 1 ? "高さは実寸" : `高さ${exag}倍${upExag > 1 ? `・隆起はさらに${upExag}倍` : ""}に強調（数値は実際の値）`}</p>
          </div>
          {!ready && !failed && !loadError && <p className="glass noto-loading" role="status">地形と写真を読み込み中</p>}
          {!failed && <Compass heading={heading} />}
          <div className="glass readout" ref={readRef} aria-live="polite">
            <Icon name="pin" />
            {spot ? <span>{elevText(spot.before)}{KIND_NOTE[spot.kind]} → <b>{elevText(spot.before + spot.uplift * rise)}</b>（隆起 {fmt(spot.uplift * rise, 2)}m）</span> : "地形を選ぶと、地震前と後の高さを表示"}
          </div>
        </section>

        <Board size={board} onSize={setBoard}>
        <aside className="panel">
          <section className="card">
            <h2><Icon name="clock" />地震前 → 地震後</h2>
            <div className="row">
              <button type="button" className="btn primary" onClick={() => setPlaying((p) => !p)} aria-pressed={playing}>
                <Icon name={playing ? "pause" : "play"} />{playing ? "止める" : "再生"}
              </button>
              <label className="field grow">
                <span className="label">変化の進み <output>{tLabel}</output></span>
                <input type="range" min={0} max={100} step={1} value={Math.round(t * 100)} aria-label="地震前から地震後までの変化"
                  onChange={(e) => { setPlaying(false); setT(Number(e.target.value) / 100); }} />
              </label>
            </div>
            <dl className="stats">
              <div><dt>この範囲の最大隆起</dt><dd>{max === undefined ? "—" : `${fmt(max * rise, 2)}m`}</dd></div>
              <div><dt>海から陸になった面積</dt><dd>{area === null ? "—" : `${(area / 1e4).toFixed(1)}ha`}</dd></div>
            </dl>
            <p className="muted">海面は0mのまま動きません。隆起した浅い海底が海面から出て、砂浜と岩場が広がり、港の中の一部が干上がります。写真があるのは地震前と地震後だけで、途中は計算でつないだ姿です。山の色の違いは、夏と冬の季節の差です。</p>
          </section>

          <section className="card">
            <h2><Icon name="layers" />表示</h2>
            <div className="field">
              <span className="label" id="color-label">色</span>
              <div className="seg" role="group" aria-labelledby="color-label">
                <button type="button" aria-pressed={color === "photo"} onClick={() => setColor("photo")}>写真</button>
                <button type="button" aria-pressed={color === "uplift"} onClick={() => setColor("uplift")}>隆起の量</button>
              </div>
            </div>
            <label className="field">
              <span className="label">地形の高さの強調 <output>{exag}倍</output></span>
              <input type="range" aria-label="地形の高さの強調" min={1} max={3} step={1} value={exag} onChange={(e) => setExag(Number(e.target.value))} />
            </label>
            <label className="field">
              <span className="label">隆起の強調（形だけ） <output>{upExag}倍</output></span>
              <input type="range" aria-label="隆起の強調" min={1} max={5} step={1} value={upExag} onChange={(e) => setUpExag(Number(e.target.value))} />
            </label>
            <div className="toggles">
              <Toggle label="海面" on={water} set={setWater} />
              <Toggle label="海岸線（前・後）" on={coast} set={setCoast} />
            </div>
            <button type="button" className="btn" onClick={() => sceneRef.current?.resetCamera()}><Icon name="home" />カメラを戻す</button>
          </section>

          <section className="card">
            <h2><Icon name="pin" />地点</h2>
            {picked ? (
              <dl className="stats two">
                <div><dt>位置</dt><dd>{picked.lat.toFixed(4)}, {picked.lon.toFixed(4)}</dd></div>
                <div><dt>地震前</dt><dd>{elevText(picked.before)}</dd></div>
                <div><dt>隆起</dt><dd>{fmt(picked.uplift * rise, 2)}m</dd></div>
                <div><dt>{now}</dt><dd>{elevText(picked.before + picked.uplift * rise)}</dd></div>
                <div className="wide"><dt>地震前の高さの出どころ</dt><dd>{KIND_TEXT[picked.kind]}</dd></div>
              </dl>
            ) : <p className="muted">地形を{press}すると、その地点の地震前と後の高さを表示</p>}
          </section>

          <section className="card">
            <h2><Icon name="section" />断面</h2>
            {profile.length ? <UpliftProfile profile={profile} now={now} /> : <p className="muted">{sec.a ? `終点を${press}` : `地形を2回${press}すると、その間の断面（地震前・後）を表示`}</p>}
            {sec.a && <button type="button" className="btn" onClick={() => setSec({ a: null, b: null })}><Icon name="x" />断面を消す</button>}
          </section>

          <section className="card">
            <h2><Icon name="gauge" />断層モデル</h2>
            <label className="field">
              <span className="label">すべり量の倍率 <output>{slipScale}%</output></span>
              <input type="range" aria-label="すべり量の倍率" min={50} max={150} step={5} value={slipScale} onChange={(e) => setSlipScale(Number(e.target.value))} />
            </label>
            <p className="muted">規模 Mw {mw.toFixed(2)}（剛性率30GPa）・観測との差 RMS {FIT_RMS}m{slip !== 1 && "（すべり量100%のとき）"}</p>
            <table className="log faults">
              <thead><tr><th scope="col">断層</th><th scope="col">長さ×幅</th><th scope="col">傾斜</th><th scope="col">すべり</th></tr></thead>
              <tbody>
                {NOTO_FAULTS.map((f) => (
                  <tr key={f.name}><td>{f.name}</td><td>{Math.round(f.length)}×{Math.round(f.width)}km</td><td>{Math.round(f.dip)}°</td><td>{(f.slip * slip).toFixed(1)}m</td></tr>
                ))}
              </tbody>
            </table>
          </section>

          <section className="card">
            <h2><Icon name="ship" />測深データで海底を置き換える</h2>
            <p className="muted">今も海の下にある海底は、推定の値です。地震後に測った水深を「経度,緯度,水深」のCSVで読み込むと、その周り（半径60m）を置き換えます。データは端末の中だけで使い、送信しません。</p>
            <label className="btn file-btn">
              <Icon name="file" />CSVを読み込む
              <input type="file" accept=".csv,.txt,text/csv" onChange={onCsv} disabled={!terrain} />
            </label>
            <p className="status" role="status" aria-label="測深の読み込み">{soundings}</p>
          </section>

          <section className="card">
            <h2><Icon name="info" />出典と注意</h2>
            <ul className="points">{CAVEATS.map((c) => <li key={c}>{c}</li>)}</ul>
            <ul className="sources">
              {SOURCES.map((s) => (
                <li key={s.what}><b>{s.what}</b>：{s.url ? <a href={s.url} target="_blank" rel="noreferrer">{s.by}</a> : s.by}</li>
              ))}
            </ul>
          </section>
        </aside>
        </Board>
        {!compact && <Fold side="right" name="操作と数値" folded={folded} onFold={setFolded} />}
      </main>
      <StatusBar
        items={[
          { k: "範囲", v: terrain ? `${(terrain.widthM / 1000).toFixed(1)} × ${(terrain.heightM / 1000).toFixed(1)} km` : "—" },
          { k: "格子", v: terrain ? `${terrain.cols}×${terrain.rows}・${(terrain.widthM / (terrain.cols - 1)).toFixed(1)} m` : "—" },
          { k: "中心", v: terrain ? `${((terrain.bbox.north + terrain.bbox.south) / 2).toFixed(4)}°N ${((terrain.bbox.east + terrain.bbox.west) / 2).toFixed(4)}°E` : "—" },
          { k: "断層", v: `${NOTO_FAULTS.length}枚・Mw ${mw.toFixed(2)}` },
          { k: "観測との差", v: `RMS ${FIT_RMS.toFixed(2)} m${slip === 1 ? "" : "（すべり量100%のとき）"}` },
        ]}
        note="研究・検証用の暫定モデル。防災の判断には使わない"
      />
      {wide && <WideExit onClick={() => setWide(false)} />}
      {help && <HelpDrawer page="noto" onClose={() => setHelp(false)} />}
    </div>
  );
}

function Toggle({ label, on, set }: { label: string; on: boolean; set: (v: boolean) => void }) {
  return (
    <button type="button" className="toggle" aria-pressed={on} onClick={() => set(!on)}>
      <span className="box" aria-hidden="true">{on && <svg viewBox="0 0 16 16" width="12" height="12"><path d="M3 8.5l3 3 7-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>}</span>
      {label}
    </button>
  );
}

const W = 320, H = 160, PAD = { l: 40, r: 8, t: 10, b: 22 };

/** 断面図：横は始点からの距離、縦は標高（上が高い）。地震前は点線、now（いまの姿）は実線、0mは海面。推定の海底の所は、地に色を敷く */
function UpliftProfile({ profile, now }: { profile: SectionPoint[]; now: string }) {
  const all = profile.flatMap((p) => [p.before, p.after]);
  const lo = Math.min(-2, ...all), hi = Math.max(2, ...all);
  const maxX = profile.at(-1)?.distance || 1;
  const sx = (d: number) => PAD.l + (d / maxX) * (W - PAD.l - PAD.r);
  const sy = (v: number) => PAD.t + ((hi - v) / (hi - lo)) * (H - PAD.t - PAD.b);
  const path = (k: "before" | "after") => profile.map((p, i) => `${i ? "L" : "M"}${sx(p.distance).toFixed(1)},${sy(p[k]).toFixed(1)}`).join(" ");
  const maxUp = Math.max(...profile.map((p) => p.after - p.before));
  const half = maxX / (profile.length - 1) / 2;
  const guess = profile.filter((p) => p.kind === Kind.guess).map((p) => `M${sx(Math.max(0, p.distance - half)).toFixed(1)},${PAD.t}V${H - PAD.b}H${sx(Math.min(maxX, p.distance + half)).toFixed(1)}V${PAD.t}Z`).join("");
  return (
    <figure className="profile">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`断面図。長さ${Math.round(maxX)}m、最大の隆起${maxUp.toFixed(2)}m`}>
        {guess && <path className="guess" d={guess} />}
        {[lo, 0, hi].map((v) => (
          <g key={v}>
            <line x1={PAD.l} x2={W - PAD.r} y1={sy(v)} y2={sy(v)} className={v === 0 ? "sealevel" : "grid"} stroke={v === 0 ? UPLIFT_COLOR.seaSurface : undefined} />
            {/* 高い山を含む断面では、海面の下がごく薄くなる。0mと重なる数字は書かない */}
            {(v !== lo || sy(lo) - sy(0) >= 12) && <text x={PAD.l - 6} y={sy(v) + 4} textAnchor="end" className="tick">{Math.round(v)}m</text>}
          </g>
        ))}
        <text x={PAD.l} y={H - 6} className="tick">0m</text>
        <text x={W - PAD.r} y={H - 6} textAnchor="end" className="tick">{Math.round(maxX)}m</text>
        <path className="line before" d={path("before")} />
        {now !== "地震前" && <path className="line" d={path("after")} />}
      </svg>
      <figcaption className="muted">点線＝地震前{now !== "地震前" && `、実線＝${now}`}、青い線＝海面（0m）{guess && "、灰色の所＝推定の海底"}。最大の隆起 {maxUp.toFixed(2)}m</figcaption>
    </figure>
  );
}
