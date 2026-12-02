// 画面の組み立て。Reactは操作と表示の状態だけを持ち、3Dの持ち物はuseSeabedSceneの中に閉じる
import { useCallback, useEffect, useRef, useState } from "react";
import { useSeabedScene } from "./react/useSeabedScene";
import type { PickResult, SeabedOptions, SeabedStats } from "./scene/SeabedScene";
import type { ProfilePoint } from "./scene/depth";
import { LEGEND } from "./scene/terrain";
import { describeEnv, rowsToMarkdown, toRow, type MeasureRow } from "./lib/measure";
import { Icon, type IconName } from "./ui/Icon";
import { ProfileChart } from "./ui/ProfileChart";
import { useTheme, type ThemeChoice } from "./ui/useTheme";

const RESOLUTIONS = [128, 256, 512] as const;

type Point = { x: number; z: number };

export default function App() {
  const { choice, setChoice, dark } = useTheme();
  const [resolution, setResolution] = useState<number>(256);
  const [exag, setExag] = useState(6);
  const [shadows, setShadows] = useState(true);
  const [wireframe, setWireframe] = useState(false);
  const [water, setWater] = useState(true);
  const [caustics, setCaustics] = useState(true);
  const [dim, setDim] = useState(true);

  const [stats, setStats] = useState<SeabedStats | null>(null);
  const [hover, setHover] = useState<PickResult | null>(null);
  const [points, setPoints] = useState<{ a: Point | null; b: Point | null }>({ a: null, b: null });
  const [profile, setProfile] = useState<ProfilePoint[]>([]);
  const [rows, setRows] = useState<MeasureRow[]>([]);
  const [failed, setFailed] = useState(false);
  const [notice, setNotice] = useState("");

  const options: SeabedOptions = { resolution, exag, shadows, wireframe, water, caustics, dim, dark };
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sceneRef = useSeabedScene(canvasRef, options, {
    onStats: setStats,
    onHover: setHover,
    // 1回目で始点、2回目で終点、3回目で始点からやり直す
    onPick: (p) => {
      if (!p) return;
      setPoints((cur) => (cur.a && !cur.b ? { a: cur.a, b: p } : { a: p, b: null }));
    },
    onError: () => setFailed(true),
  });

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
      <header className="bar">
        <h1>海底地形3Dビューア</h1>
        <p className="lead">格子の水深データ（合成）を、色・陰影・水中の表現で読む</p>
        <div className="seg" role="group" aria-label="表示テーマ">
          {([["auto", "monitor", "自動"], ["light", "sun", "ライト"], ["dark", "moon", "ダーク"]] as [ThemeChoice, IconName, string][]).map(([v, icon, label]) => (
            <button key={v} type="button" aria-pressed={choice === v} onClick={() => setChoice(v)}>
              <Icon name={icon} /><span>{label}</span>
            </button>
          ))}
        </div>
      </header>

      <main className="layout">
        <section className="view" aria-label="3D表示">
          {failed ? (
            <div className="fallback">この環境ではWebGLが使えないため、3Dを表示できません。</div>
          ) : (
            <canvas ref={canvasRef} aria-label="海底地形の3D表示。ドラッグで回転、ホイールで拡大、クリックで断面の地点を選ぶ" />
          )}
          <div className="glass legend" aria-label="水深の凡例">
            <span>0m</span>
            <span className="ramp" style={{ background: `linear-gradient(90deg, ${LEGEND.join(",")})` }} />
            <span>26m</span>
          </div>
          <div className="glass readout" aria-live="polite">
            <Icon name="pin" />
            {hover ? (Number.isNaN(hover.depth) ? "陸" : <>水深 <b>{hover.depth.toFixed(1)}m</b></>) : "地形に重ねると水深を表示"}
          </div>
          <p className="glass hint">ドラッグで回転・ホイールで拡大・クリック2回で断面</p>
          <p className="glass exag">高さは{exag}倍に強調して表示</p>
        </section>

        <aside className="panel">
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
              <Toggle label="影" on={shadows} set={setShadows} />
              <Toggle label="網目" on={wireframe} set={setWireframe} />
              <Toggle label="水面" on={water} set={setWater} />
              <Toggle label="光の揺らぎ" on={caustics} set={setCaustics} />
              <Toggle label="深さで暗く" on={dim} set={setDim} />
            </div>
            <button type="button" className="btn" onClick={() => sceneRef.current?.resetCamera()}>
              <Icon name="home" />カメラを戻す
            </button>
          </section>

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
        </aside>
      </main>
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
