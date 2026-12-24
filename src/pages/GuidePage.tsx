// 技術ガイド。業務の画面で使っている描画の技術を、1章ずつ設定とカメラを切り替えながら説明する。
// Reactは操作と表示の状態だけを持ち、3Dの持ち物はuseSeabedSceneの中に閉じる
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSeabedScene } from "../react/useSeabedScene";
import type { PickResult, SeabedOptions, SeabedStats } from "../scene/SeabedScene";
import type { ProfilePoint } from "../scene/depth";
import { LEGEND } from "../scene/terrain";
import { describeEnv, rowsToMarkdown, toRow, type MeasureRow } from "../lib/measure";
import { Compass } from "../ui/Compass";
import { Icon } from "../ui/Icon";
import { Board } from "../ui/board/Board";
import type { BoardSize } from "../ui/board/heights";
import { ProfileChart } from "../ui/ProfileChart";
import type { useTheme } from "../ui/useTheme";
import { AppHeader } from "../ui/AppHeader";
import { HelpDrawer } from "../ui/help/HelpDrawer";
import { STEPS } from "../ui/guide";
import { ZONES, zoneStats } from "../domain/zones";
import { BOATS } from "../domain/boats";
import { METERS_PER_UNIT, SIZE, makeHarborDepth } from "../scene/depth";
import { StatusBar } from "../ui/StatusBar";

const RESOLUTIONS = [128, 256, 512] as const;

type Point = { x: number; z: number };

export function GuidePage({ theme }: { theme: ReturnType<typeof useTheme> }) {
  const { choice, setChoice, dark } = theme;
  const [resolution, setResolution] = useState<number>(256);
  const [exag, setExag] = useState(6);
  const [shadows, setShadows] = useState(true);
  const [wireframe, setWireframe] = useState(false);
  const [water, setWater] = useState(true);
  const [caustics, setCaustics] = useState(true);
  const [dim, setDim] = useState(true);
  const [snow, setSnow] = useState(true);
  const [rays, setRays] = useState(true);
  const [colored, setColored] = useState(true);
  // 「ガイド」は段階ごとに設定とカメラを切り替える。「自由に触る」はすべての操作を開く
  const [mode, setMode] = useState<"guide" | "free">("guide");
  const [step, setStep] = useState(0);

  const [stats, setStats] = useState<SeabedStats | null>(null);
  const [hover, setHover] = useState<PickResult | null>(null);
  const [heading, setHeading] = useState(0);
  const [points, setPoints] = useState<{ a: Point | null; b: Point | null }>({ a: null, b: null });
  const [profile, setProfile] = useState<ProfilePoint[]>([]);
  const [rows, setRows] = useState<MeasureRow[]>([]);
  const [failed, setFailed] = useState(false);
  const [notice, setNotice] = useState("");

  const [needColors, setNeedColors] = useState(false);
  const [help, setHelp] = useState(false);
  const [board, setBoard] = useState<BoardSize>("half");
  const options: SeabedOptions = { resolution, exag, shadows, wireframe, water, caustics, dim, dark, colored, colorMode: needColors ? "need" : "depth", years: 0, snow, rays };
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const labelRef = useRef<HTMLDivElement>(null);
  const sceneRef = useSeabedScene(canvasRef, options, {
    onStats: setStats,
    onHeading: setHeading,
    onHover: setHover,
    // 1回目で始点、2回目で終点、3回目で始点からやり直す
    onPick: (p) => {
      if (!p) return;
      setPoints((cur) => (cur.a && !cur.b ? { a: cur.a, b: p } : { a: p, b: null }));
    },
    onError: () => setFailed(true),
  }, labelRef);

  // 「業務の対象物を重ねる」の章から先と、自由に触るときは、区画と航跡を重ねる
  const overlayFrom = STEPS.findIndex((g) => g.id === "overlay");
  const showOverlay = mode === "free" || step >= overlayFrom;
  const views = useMemo(() => {
    const d = makeHarborDepth(128);
    return ZONES.map((zone) => ({ zone, status: zoneStats(zone, d, 128).status }));
  }, []);
  useEffect(() => {
    sceneRef.current?.setOverlays(views, BOATS, null, null, showOverlay);
  }, [views, showOverlay, resolution, exag, sceneRef]);

  // ガイドの段階を開いたら、その段階の表示とカメラにそろえる
  useEffect(() => {
    if (mode !== "guide") return;
    const g = STEPS[step], d = g.display;
    setResolution(d.resolution); setExag(d.exag); setShadows(d.shadows); setWireframe(d.wireframe);
    setWater(d.water); setCaustics(d.caustics); setDim(d.dim); setSnow(!!d.snow); setRays(!!d.rays); setColored(d.colored); setNeedColors(d.colorMode === "need");
    setPoints(g.section ? { a: { x: -3.2, z: -2.6 }, b: { x: 3.4, z: 2.2 } } : { a: null, b: null });
    // 設定を反映した次の描画でカメラを動かす
    const id = requestAnimationFrame(() => sceneRef.current?.setView(g.view.position, g.view.target));
    return () => cancelAnimationFrame(id);
  }, [mode, step, sceneRef]);

  // 断面は、2点か地形の形が変わったら描き直す
  useEffect(() => {
    setProfile(sceneRef.current?.setSection(points.a, points.b) ?? []);
  }, [points, resolution, exag, sceneRef]);

  // 画面の条件と、最後に届いた計測値の条件がそろうまで記録させない
  const ready = !!stats && stats.resolution === resolution && stats.shadows === shadows && stats.water === water;
  const record = () => { if (stats && ready) setRows((r) => [...r, toRow(stats)]); };

  const copy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(rowsToMarkdown(rows, describeEnv()));
      setNotice("Markdownの表をコピーしました");
    } catch {
      setNotice("コピーできませんでした。ブラウザの設定を確認してください");
    }
  }, [rows]);

  return (
    <div className="app">
      <AppHeader page="guide" choice={choice} setChoice={setChoice} onHelp={() => setHelp(true)}>
        <div className="seg" role="group" aria-label="見かた">
          <button type="button" aria-pressed={mode === "guide"} onClick={() => setMode("guide")}><Icon name="book" /><span>章ごとに読む</span></button>
          <button type="button" aria-pressed={mode === "free"} onClick={() => setMode("free")}><Icon name="hand" /><span>自由に触る</span></button>
        </div>
      </AppHeader>

      {mode === "guide" && (
        <nav className="stepper" aria-label="ガイドの段階">
          {STEPS.map((g, i) => (
            <button key={g.id} type="button" aria-current={i === step ? "step" : undefined} className={i < step ? "done" : undefined} onClick={() => setStep(i)}>
              <span className="num">{i + 1}</span><span className="lbl">{g.title}</span>
            </button>
          ))}
        </nav>
      )}

      <main className="layout">
        <section className="view" aria-label="3D表示">
          {failed ? (
            <div className="fallback">この環境ではWebGLが使えないため、3Dを表示できません。</div>
          ) : (
            <canvas ref={canvasRef} aria-label="海底地形の3D表示。ドラッグで回転、ホイールで拡大、クリックで断面の地点を選ぶ" />
          )}
          <div ref={labelRef} className="label-host" />
          <div className="glass legend" aria-label="水深の凡例">
            <span>0m</span>
            <span className="ramp" style={{ background: `linear-gradient(90deg, ${LEGEND.join(",")})` }} />
            <span>26m</span>
          </div>
          {!failed && <Compass heading={heading} />}
          <div className="glass readout" aria-live="polite">
            <Icon name="pin" />
            {hover ? (Number.isNaN(hover.depth) ? "陸" : <>水深 <b>{hover.depth.toFixed(1)}m</b></>) : "地形に重ねると水深を表示"}
          </div>
          <p className="glass hint">ドラッグで回転・ホイールで拡大・クリック2回で断面</p>
          <p className="glass exag">高さは{exag}倍に強調して表示</p>
        </section>

        <Board size={board} onSize={setBoard}>
        <aside className="panel">
          {mode === "guide" && (
            <section className="card guide" aria-live="polite">
              <div className="guide-head"><span className="count">{step + 1} / {STEPS.length}</span><h2>{STEPS[step].title}</h2></div>
              <p>{STEPS[step].body}</p>
              <ul className="points">{STEPS[step].points.map((t) => <li key={t}>{t}</li>)}</ul>
              <p className="try"><Icon name="pin" />{STEPS[step].tryIt}</p>
              <p className="where"><Icon name="zone" /><span><b>業務の画面では</b>{STEPS[step].where}</span></p>
              <details>
                <summary><Icon name="code" />コードの要点<span className="file">{STEPS[step].file}</span></summary>
                <pre><code>{STEPS[step].code}</code></pre>
              </details>
              <div className="row nav">
                <button type="button" className="btn" disabled={step === 0} onClick={() => setStep((v) => v - 1)}>前へ</button>
                {step < STEPS.length - 1
                  ? <button type="button" className="btn primary" onClick={() => setStep((v) => v + 1)}>次へ</button>
                  : <a className="btn primary" href="#/">業務の画面へ</a>}
              </div>
            </section>
          )}
          <section className="card">
            <h2><Icon name="layers" />表示</h2>
            <div className="field">
              <span className="label" id="res-label">格子の細かさ</span>
              <div className="seg" role="group" aria-labelledby="res-label">
                {RESOLUTIONS.map((r) => (
                  <button key={r} type="button" aria-pressed={resolution === r} onClick={() => setResolution(r)}>{r}×{r}</button>
                ))}
              </div>
            </div>
            <label className="field">
              <span className="label">高さの強調 <output>{exag}倍</output></span>
              <input type="range" min={2} max={12} step={1} value={exag} onChange={(e) => setExag(Number(e.target.value))} />
            </label>
            <div className="toggles">
              <Toggle label="水深の色" on={colored} set={setColored} />
              <Toggle label="必要水深との差" on={needColors} set={setNeedColors} />
              <Toggle label="影" on={shadows} set={setShadows} />
              <Toggle label="網目" on={wireframe} set={setWireframe} />
              <Toggle label="水面" on={water} set={setWater} />
              <Toggle label="光の揺らぎ" on={caustics} set={setCaustics} />
              <Toggle label="深さで暗く" on={dim} set={setDim} />
              <Toggle label="漂う粒" on={snow} set={setSnow} />
              <Toggle label="光の筋" on={rays} set={setRays} />
            </div>
            <button type="button" className="btn" onClick={() => sceneRef.current?.resetCamera()}>
              <Icon name="home" />カメラを戻す
            </button>
          </section>

          {(mode === "free" || STEPS[step].section) && (
          <section className="card">
            <h2><Icon name="section" />断面</h2>
            {points.a && points.b ? (
              <ProfileChart profile={profile} />
            ) : (
              <p className="muted">{points.a ? "終点をクリック" : "地形を2回クリックすると、その間の断面を表示"}</p>
            )}
            {points.a && (
              <button type="button" className="btn" onClick={() => setPoints({ a: null, b: null })}>
                <Icon name="x" />断面を消す
              </button>
            )}
          </section>

          )}

          {(mode === "free" || STEPS[step].measure || STEPS[step].id === "react") && (
          <section className="card">
            <h2><Icon name="gauge" />計測</h2>
            <dl className="stats">
              <div><dt>fps</dt><dd>{stats?.fps ?? "—"}</dd></div>
              <div><dt>描画の処理</dt><dd>{stats ? `${stats.frameMs.toFixed(2)}ms` : "—"}</dd></div>
              <div><dt>ドローコール</dt><dd>{stats?.calls ?? "—"}</dd></div>
              <div><dt>三角形</dt><dd>{stats?.triangles.toLocaleString("ja-JP") ?? "—"}</dd></div>
              <div><dt>GPU上の形</dt><dd>{stats?.geometries ?? "—"}</dd></div>
              <div><dt>テクスチャ</dt><dd>{stats?.textures ?? "—"}</dd></div>
            </dl>
            <div className="row">
              <button type="button" className="btn primary" onClick={record} disabled={!ready}>
                <Icon name="plus" />{ready ? "この条件で記録" : "計測中"}
              </button>
              <button type="button" className="btn" onClick={copy} disabled={!rows.length}><Icon name="copy" />表をコピー</button>
              <button type="button" className="btn" onClick={() => setRows([])} disabled={!rows.length} aria-label="記録を消す"><Icon name="trash" /></button>
            </div>
            {rows.length > 0 && (
              <table className="log">
                <thead><tr><th scope="col">格子</th><th scope="col">影</th><th scope="col">水面</th><th scope="col">三角形</th><th scope="col">fps</th><th scope="col">ms</th></tr></thead>
                <tbody>
                  {rows.map((r, i) => (
                    <tr key={i}>
                      <td>{r.resolution}</td><td>{r.shadows ? "あり" : "なし"}</td><td>{r.water ? "あり" : "なし"}</td>
                      <td>{r.triangles.toLocaleString("ja-JP")}</td><td>{r.fps}</td><td>{r.frameMs.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <p className="status" role="status">{notice}</p>
          </section>
          )}
        </aside>
        </Board>
      </main>
      <StatusBar
        items={[
          { k: "格子", v: `${resolution}×${resolution}・${((SIZE * METERS_PER_UNIT) / (resolution - 1)).toFixed(1)} m` },
          { k: "範囲", v: `${(SIZE * METERS_PER_UNIT / 1000).toFixed(1)} × ${(SIZE * METERS_PER_UNIT / 1000).toFixed(1)} km` },
          { k: "高さの強調", v: `${exag}倍` },
        ]}
        note="港・数値はすべて架空のモックデータ（個人の試作）"
      />
      {help && <HelpDrawer page="guide" onClose={() => setHelp(false)} />}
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
