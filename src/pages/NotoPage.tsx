// 能登半島地震（2024年1月1日）の隆起を、地震前の地形に重ねて再現するシミュレーション。
// 断層モデル（Okada 1985）の上下変位を、地震前→地震後の割合で足していく。
// 海底は推定。測量船やドローンの測深（CSV）を読み込むと、その範囲を置き換える
import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { uplift as UPLIFT_COLOR } from "../design/tokens";
import { AppHeader } from "../ui/AppHeader";
import { Compass } from "../ui/Compass";
import { Icon } from "../ui/Icon";
import { Board } from "../ui/board/Board";
import type { BoardSize } from "../ui/board/heights";
import { HelpDrawer } from "../ui/help/HelpDrawer";
import type { useTheme } from "../ui/useTheme";
import { CAVEATS, FIT_RMS, NOTO_FAULTS, SOURCES, applySoundings, decodeTerrain, emergedArea, parseSoundingsCsv, upliftGrid, type Terrain, type TerrainJson } from "../domain/uplift/noto";
import { momentMagnitude } from "../domain/uplift/okada";
import { StatusBar } from "../ui/StatusBar";
import { TERRAIN_LEGEND, UPLIFT_LEGEND, UP_MAX, UP_MIN, UpliftScene, type SectionPoint, type UpliftColor, type UpliftPick } from "../scene/UpliftScene";

const PLAY_SECONDS = 4;
const fmt = (v: number, d = 1) => `${v >= 0 ? "" : "−"}${Math.abs(v).toFixed(d)}`;
const elevText = (v: number) => (v > 0 ? `標高 ${fmt(v)}m` : `水深 ${fmt(-v)}m`);

export function NotoPage({ theme }: { theme: ReturnType<typeof useTheme> }) {
  const { choice, setChoice, dark } = theme;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const labelRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<UpliftScene | null>(null);
  const [terrain, setTerrain] = useState<Terrain | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [failed, setFailed] = useState(false);
  const [help, setHelp] = useState(false);
  const [board, setBoard] = useState<BoardSize>("half");

  const [t, setT] = useState(1);
  const [playing, setPlaying] = useState(false);
  const [exag, setExag] = useState(2);
  const [upExag, setUpExag] = useState(5);
  const [color, setColor] = useState<UpliftColor>("terrain");
  const [water, setWater] = useState(true);
  const [coast, setCoast] = useState(true);
  const [slipScale, setSlipScale] = useState(100);
  const [hover, setHover] = useState<UpliftPick | null>(null);
  const [heading, setHeading] = useState(0);
  const [picked, setPicked] = useState<UpliftPick | null>(null);
  const [sec, setSec] = useState<{ a: UpliftPick | null; b: UpliftPick | null }>({ a: null, b: null });
  const [profile, setProfile] = useState<SectionPoint[]>([]);
  const [soundings, setSoundings] = useState<string>("");
  const [rev, setRev] = useState(0);

  // 地形を読む（約170KB）
  useEffect(() => {
    let alive = true;
    fetch(`${import.meta.env.BASE_URL}data/noto/kaiso.json`)
      .then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json() as Promise<TerrainJson>; })
      .then((j) => { if (alive) setTerrain(decodeTerrain(j)); })
      .catch(() => { if (alive) setLoadError(true); });
    return () => { alive = false; };
  }, []);

  const uplift = useMemo(() => (terrain ? upliftGrid(terrain, NOTO_FAULTS, slipScale / 100) : null), [terrain, slipScale]);
  const mw = useMemo(() => momentMagnitude(NOTO_FAULTS.map((f) => ({ ...f, slip: (f.slip * slipScale) / 100 }))), [slipScale]);
  const summary = useMemo(() => {
    if (!terrain || !uplift) return null;
    let max = -Infinity;
    for (const v of uplift) max = Math.max(max, v);
    return { max, area: emergedArea(terrain, uplift, t) };
    // rev：測深で地形が変わったときも数え直す
  }, [terrain, uplift, t, rev]); // eslint-disable-line react-hooks/exhaustive-deps

  // 3Dを作る（地形が届いてから1回）
  const latest = useRef({ t, exag, upExag, color, water, coast, dark });
  latest.current = { t, exag, upExag, color, water, coast, dark };
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !terrain || !uplift) return;
    if (sceneRef.current) return;
    let scene: UpliftScene;
    try {
      scene = new UpliftScene(canvas, terrain, uplift, latest.current, labelRef.current ?? undefined);
    } catch {
      setFailed(true);
      return;
    }
    scene.onHover = setHover;
    scene.onHeading = setHeading;
    scene.onPick = (p) => {
      if (!p) return;
      setPicked(p);
      setSec((s) => (!s.a || s.b ? { a: p, b: null } : { a: s.a, b: p }));
    };
    const fps = Number(new URLSearchParams(window.location.search).get("fps"));
    if (fps > 0) scene.setMaxFps(fps);
    sceneRef.current = scene;
    return () => { scene.dispose(); sceneRef.current = null; };
  }, [terrain]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { sceneRef.current?.update({ t, exag, upExag, color, water, coast, dark }); }, [t, exag, upExag, color, water, coast, dark]);
  useEffect(() => { if (uplift) sceneRef.current?.setUplift(uplift); }, [uplift]);
  useEffect(() => { setProfile(sceneRef.current?.setSection(sec.a, sec.b) ?? []); }, [sec, t, exag, upExag, uplift, rev]);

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

  const onCsv = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !terrain) return;
    try {
      const pts = parseSoundingsCsv(await file.text());
      const used = applySoundings(terrain, pts);
      sceneRef.current?.refreshTerrain();
      setRev((r) => r + 1);
      setSoundings(used ? `${used.toLocaleString("ja-JP")}点の測深で海底を置き換えました（緑がかった所）` : "範囲内の点がありませんでした。経度,緯度,水深 の順か確かめてください");
    } catch {
      setSoundings("ファイルを読み込めませんでした。もう一度選び直してください");
    } finally {
      e.target.value = "";
    }
  };

  const tLabel = t === 0 ? "地震前" : t === 1 ? "地震後" : `${Math.round(t * 100)}%`;
  const info = hover ?? null;

  return (
    <div className="app">
      <AppHeader page="noto" choice={choice} setChoice={setChoice} onHelp={() => setHelp(true)}>
        <p className="lead">2024年 能登半島地震の隆起を、地震前の地形に重ねて再現</p>
      </AppHeader>

      <main className="layout">
        <section className="view" aria-label="3D表示">
          {loadError ? (
            <div className="fallback">地形のデータを読めませんでした。</div>
          ) : failed ? (
            <div className="fallback">この環境ではWebGLが使えないため、3Dを表示できません。</div>
          ) : (
            <canvas ref={canvasRef} aria-label="鹿磯漁港の周りの地形の3D表示。ドラッグで回転、ホイールで拡大、クリックで地点と断面を選ぶ" />
          )}
          <div ref={labelRef} className="label-host" />
          <div className="glass legend" aria-label="色の凡例">
            {color === "uplift" ? (
              <><span>隆起 {UP_MIN}m以下</span><span className="ramp" style={{ background: `linear-gradient(90deg, ${UPLIFT_LEGEND.join(",")})` }} /><span>{UP_MAX}m</span></>
            ) : (
              <>
                <span>海</span><span className="ramp short" style={{ background: `linear-gradient(90deg, ${TERRAIN_LEGEND.sea.join(",")})` }} />
                <span className="ramp short" style={{ background: `linear-gradient(90deg, ${TERRAIN_LEGEND.land.join(",")})` }} /><span>陸</span>
                <span className="chip" style={{ background: TERRAIN_LEGEND.emerged }} /><span>離水</span>
              </>
            )}
          </div>
          {!failed && <Compass heading={heading} />}
          <div className="glass readout" aria-live="polite">
            <Icon name="pin" />
            {info ? <>{elevText(info.before)} → <b>{elevText(info.before + info.uplift * t)}</b>（隆起 {fmt(info.uplift * t, 2)}m）</> : "地形に重ねると、地震前と後の高さを表示"}
          </div>
          <p className="glass exag">高さ{exag}倍・隆起はさらに{upExag}倍に強調（数値は実際の値）</p>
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
              <div><dt>この範囲の最大隆起</dt><dd>{summary ? `${fmt(summary.max * t, 2)}m` : "—"}</dd></div>
              <div><dt>海から陸になった面積</dt><dd>{summary ? `${(summary.area / 1e4).toFixed(1)}ha` : "—"}</dd></div>
            </dl>
            <p className="muted">海面は0mのまま動きません。隆起した浅い海底が海面から出て、港の中が干上がる様子を見られます。</p>
          </section>

          <section className="card">
            <h2><Icon name="layers" />表示</h2>
            <div className="field">
              <span className="label" id="color-label">色</span>
              <div className="seg" role="group" aria-labelledby="color-label">
                <button type="button" aria-pressed={color === "terrain"} onClick={() => setColor("terrain")}>地形と離水</button>
                <button type="button" aria-pressed={color === "uplift"} onClick={() => setColor("uplift")}>隆起の量</button>
              </div>
            </div>
            <label className="field">
              <span className="label">地形の高さの強調 <output>{exag}倍</output></span>
              <input type="range" aria-label="地形の高さの強調" min={1} max={6} step={1} value={exag} onChange={(e) => setExag(Number(e.target.value))} />
            </label>
            <label className="field">
              <span className="label">隆起の強調（形だけ） <output>{upExag}倍</output></span>
              <input type="range" aria-label="隆起の強調" min={1} max={20} step={1} value={upExag} onChange={(e) => setUpExag(Number(e.target.value))} />
            </label>
            <div className="toggles">
              <Toggle label="海面" on={water} set={setWater} />
              <Toggle label="海岸線（前・後）" on={coast} set={setCoast} />
            </div>
            {coast && <p className="muted"><span className="swatch" style={{ background: UPLIFT_COLOR.coastBefore }} />地震前の海岸線　<span className="swatch" style={{ background: UPLIFT_COLOR.coastAfter }} />地震後の海岸線</p>}
            <button type="button" className="btn" onClick={() => sceneRef.current?.resetCamera()}><Icon name="home" />カメラを戻す</button>
          </section>

          <section className="card">
            <h2><Icon name="pin" />地点</h2>
            {picked ? (
              <dl className="stats two">
                <div><dt>位置</dt><dd>{picked.lat.toFixed(4)}, {picked.lon.toFixed(4)}</dd></div>
                <div><dt>地震前</dt><dd>{elevText(picked.before)}{picked.before <= 0 && !picked.measured ? "（推定）" : ""}</dd></div>
                <div><dt>隆起</dt><dd>{fmt(picked.uplift * t, 2)}m</dd></div>
                <div><dt>{t === 1 ? "地震後" : "この時点"}</dt><dd>{elevText(picked.before + picked.uplift * t)}</dd></div>
              </dl>
            ) : <p className="muted">地形をクリックすると、その地点の地震前と後の高さを表示</p>}
          </section>

          <section className="card">
            <h2><Icon name="section" />断面</h2>
            {profile.length ? <UpliftProfile profile={profile} /> : <p className="muted">{sec.a ? "終点をクリック" : "地形を2回クリックすると、その間の断面（地震前・後）を表示"}</p>}
            {sec.a && <button type="button" className="btn" onClick={() => setSec({ a: null, b: null })}><Icon name="x" />断面を消す</button>}
          </section>

          <section className="card">
            <h2><Icon name="gauge" />断層モデル</h2>
            <label className="field">
              <span className="label">すべり量の倍率 <output>{slipScale}%</output></span>
              <input type="range" aria-label="すべり量の倍率" min={50} max={150} step={5} value={slipScale} onChange={(e) => setSlipScale(Number(e.target.value))} />
            </label>
            <p className="muted">規模 Mw {mw.toFixed(2)}（剛性率30GPa）・観測との差 RMS {FIT_RMS}m</p>
            <table className="log faults">
              <thead><tr><th scope="col">断層</th><th scope="col">長さ×幅</th><th scope="col">傾斜</th><th scope="col">すべり</th></tr></thead>
              <tbody>
                {NOTO_FAULTS.map((f) => (
                  <tr key={f.name}><td>{f.name}</td><td>{Math.round(f.length)}×{Math.round(f.width)}km</td><td>{Math.round(f.dip)}°</td><td>{((f.slip * slipScale) / 100).toFixed(1)}m</td></tr>
                ))}
              </tbody>
            </table>
          </section>

          <section className="card">
            <h2><Icon name="ship" />測深データで海底を置き換える</h2>
            <p className="muted">海底はいま推定の値です。測量船やドローンの測深を「経度,緯度,水深」のCSVで読み込むと、その周り（半径60m）を置き換えます。データは端末の中だけで使い、送信しません。</p>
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
      </main>
      <StatusBar
        items={[
          { k: "範囲", v: terrain ? `${(terrain.widthM / 1000).toFixed(1)} × ${(terrain.heightM / 1000).toFixed(1)} km` : "—" },
          { k: "格子", v: terrain ? `${terrain.n}×${terrain.n}・${(terrain.widthM / (terrain.n - 1)).toFixed(1)} m` : "—" },
          { k: "中心", v: terrain ? `${((terrain.bbox.north + terrain.bbox.south) / 2).toFixed(4)}°N ${((terrain.bbox.east + terrain.bbox.west) / 2).toFixed(4)}°E` : "—" },
          { k: "断層", v: `${NOTO_FAULTS.length}枚・Mw ${mw.toFixed(2)}` },
          { k: "観測との差", v: `RMS ${FIT_RMS.toFixed(2)} m` },
        ]}
        note="研究・検証用の暫定モデル。防災の判断には使わない"
      />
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

/** 断面図：横は始点からの距離、縦は標高（上が高い）。地震前は点線、地震後は実線、0mは海面 */
function UpliftProfile({ profile }: { profile: SectionPoint[] }) {
  const all = profile.flatMap((p) => [p.before, p.after]);
  const lo = Math.min(-2, ...all), hi = Math.max(2, ...all);
  const maxX = profile.at(-1)?.distance ?? 1;
  const sx = (d: number) => PAD.l + (d / maxX) * (W - PAD.l - PAD.r);
  const sy = (v: number) => PAD.t + ((hi - v) / (hi - lo)) * (H - PAD.t - PAD.b);
  const path = (k: "before" | "after") => profile.map((p, i) => `${i ? "L" : "M"}${sx(p.distance).toFixed(1)},${sy(p[k]).toFixed(1)}`).join(" ");
  const maxUp = Math.max(...profile.map((p) => p.after - p.before));
  return (
    <figure className="profile">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`断面図。長さ${Math.round(maxX)}m、最大の隆起${maxUp.toFixed(2)}m`}>
        {[lo, 0, hi].map((v) => (
          <g key={v}>
            <line x1={PAD.l} x2={W - PAD.r} y1={sy(v)} y2={sy(v)} className={v === 0 ? "sealevel" : "grid"} stroke={v === 0 ? UPLIFT_COLOR.seaSurface : undefined} />
            <text x={PAD.l - 6} y={sy(v) + 4} textAnchor="end" className="tick">{Math.round(v)}m</text>
          </g>
        ))}
        <text x={PAD.l} y={H - 6} className="tick">0m</text>
        <text x={W - PAD.r} y={H - 6} textAnchor="end" className="tick">{Math.round(maxX)}m</text>
        <path className="line before" d={path("before")} />
        <path className="line" d={path("after")} />
      </svg>
      <figcaption className="muted">点線＝地震前、実線＝地震後、青い線＝海面（0m）。最大の隆起 {maxUp.toFixed(2)}m</figcaption>
    </figure>
  );
}
