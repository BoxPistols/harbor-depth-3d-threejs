// 業務の画面。対象物（区画・漁船・記録）を選び、その対象物に対してできる操作を並べる（OOUI）。
// 左：対象物の一覧　中：3D（選んだ対象物を強調）　右：選んだ対象物の詳細と操作
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSeabedScene } from "../react/useSeabedScene";
import type { PickResult, SeabedOptions, TrackState } from "../scene/SeabedScene";
import { METERS_PER_UNIT, SIZE, makeHarborDepth, type ProfilePoint } from "../scene/depth";
import { LEGEND } from "../scene/terrain";
import {
  ZONES, KIND_LABEL as ZONE_KIND, STATUS_LABEL as ZONE_STATUS, OVERDIG,
  applySediment, byUrgency, zoneAt, zoneAxis, zoneCenter, zoneStats, type Zone, type ZoneStats, type ZoneStatus,
} from "../domain/zones";
import { BOATS, STALE_DAYS, freshness, zonesOfBoat, type Boat } from "../domain/boats";
import {
  KIND_LABEL as REC_KIND, STATUS_LABEL as REC_STATUS,
  type HarborRecord, type RecordInput, type RecordKind,
} from "../domain/records";
import { useRecords } from "../react/useRecords";
import { REC_ICON, RecordPanel } from "../ui/RecordEditor";
import { AppHeader } from "../ui/AppHeader";
import { Compass } from "../ui/Compass";
import { Icon, type IconName } from "../ui/Icon";
import { ProfileChart } from "../ui/ProfileChart";
import type { useTheme } from "../ui/useTheme";
import { HelpTip } from "../ui/help/HelpTip";
import { HelpDrawer } from "../ui/help/HelpDrawer";
import { Tour, type TourStep } from "../ui/help/Tour";
import { diveHrefOfZone } from "../scene/dive/sites";
import { Welcome } from "../ui/help/Welcome";
import { StatusBar, daysAgoDate } from "../ui/StatusBar";
import { ShowcaseUplift } from "../ui/ShowcaseUplift";
import { SonarSound, type SoundScene } from "../lib/sonar-sound";


type Role = "admin" | "collect" | "fisher";
type Tab = "zones" | "boats" | "records";
type Selection =
  | { type: "zone"; id: string } | { type: "boat"; id: string } | { type: "record"; id: string; notice?: string }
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
const STATS_N = 128; // 業務の数値は表示の細かさによらず、この格子で求める

const m = (v: number, digits = 1) => (Number.isNaN(v) ? "—" : `${v.toFixed(digits)}m`);
const yen = (v: number) => `${Math.round(v).toLocaleString("ja-JP")}万円`;
const m3 = (v: number) => `${Math.round(v).toLocaleString("ja-JP")}m³`;
function yearsText(y: number | null) {
  if (y === null) return "—";
  if (y === 0) return "すでに下回る";
  return y < 1 ? `約${Math.max(1, Math.round(y * 12))}か月後` : `約${y.toFixed(1)}年後`;
}

/**
 * 展示会モードの1場面。runで表示を切り替え、msのあいだ見せる。soundは重ねる音の種類。
 * thenがあれば、場面の途中（atミリ秒）で表示と説明を切り替える（同じ角度のまま見比べさせたいとき）
 */
type ShowScene = {
  caption: string; sub: string; ms: number; sound: SoundScene; run: () => void;
  then?: { at: number; caption: string; sub: string; run: () => void };
};
/** 場面の切り替えで暗くしておく時間（ミリ秒）。暗い間にカメラと表示を切り替え、切れ目を見せない */
const SHOW_FADE_MS = 300;
/** 展示会用の画面（#/showcase）で、操作が止まってから展示会モードに戻るまで */
const KIOSK_IDLE_MS = 30_000;
/** 展示会モードで、水中の表現を出す場面と、能登の隆起を重ねる場面の番号（0から数える） */
const SHOW_UNDERWATER = 5;
const SHOW_UPLIFT = 6;
/**
 * 縦長の画面では、横に入りきらないぶんカメラを注視点から遠ざける（作品の場面は3Dを画面いっぱいに出すので、画面の縦横比で決める）
 */
function fitView(position: [number, number, number], target: [number, number, number]): [[number, number, number], [number, number, number]] {
  const k = Math.max(1, (window.innerHeight / window.innerWidth) * 1.6);
  return [position.map((v, i) => target[i] + (v - target[i]) * k) as [number, number, number], target];
}

/** kiosk：展示会のブース用。開くとすぐ展示会モードになり、触られなくなったら戻る */
export function OpsPage({ theme, kiosk = false }: { theme: ReturnType<typeof useTheme>; kiosk?: boolean }) {
  const [role, setRole] = useState<Role>("admin");
  const [tab, setTab] = useState<Tab>("zones");
  const [sel, setSel] = useState<Selection>(null);
  const [years, setYears] = useState(0);
  const [colorMode, setColorMode] = useState<"depth" | "need">("need");
  const [overlay, setOverlay] = useState(true);
  const [hover, setHover] = useState<PickResult | null>(null);
  const [heading, setHeading] = useState(0);
  const [profile, setProfile] = useState<ProfilePoint[]>([]);
  const [failed, setFailed] = useState(false);
  const [unitPrice, setUnitPrice] = useState(6000);
  // はじめての人への案内：自動では開かない。「はじめての方へ」から立場を選び、立場ごとのツアーへ
  const [welcome, setWelcome] = useState(false);
  // 航跡の再生（位置は3Dの側が持ち、ここには表示用に写す）
  const [track, setTrack] = useState<TrackState>({ t: 1, playing: false });
  // 展示会モード：説明する人がいなくても、見どころを自動で順に見せる
  const [showcase, setShowcase] = useState(kiosk);
  const [showStep, setShowStep] = useState(0);
  /** 場面の途中の切り替え（then）が済んだか */
  const [showThen, setShowThen] = useState(false);
  const underwaterShow = showcase && showStep === SHOW_UNDERWATER;
  // 能登の隆起の場面は、業務の3Dの上に別の3Dを重ねて見せる
  const upliftShow = showcase && showStep === SHOW_UPLIFT;
  const [fade, setFade] = useState(false);
  /** 展示会モードで、場面が時間で進むのを止めているか */
  const [showPaused, setShowPaused] = useState(false);
  /** 展示会モードの場面を選ぶ・一時停止を切り替える（展示会モードの間だけ中身が入る） */
  const showNav = useRef<{ go: (k: number) => void; togglePause: () => void } | null>(null);
  // 展示会モードの音。ブラウザは操作なしに音を出せないので、既定は出さない
  const sound = useMemo(() => new SonarSound(), []);
  const [soundOn, setSoundOn] = useState(false);
  useEffect(() => () => sound.dispose(), [sound]);
  const [tourRole, setTourRole] = useState<Role | null>(null);
  const [help, setHelp] = useState(false);

  // ---- 業務の数値（区画ごとの判定） ----
  const baseDepth = useMemo(() => makeHarborDepth(STATS_N), []);
  const rows: ZoneRow[] = useMemo(() => {
    const d = applySediment(baseDepth, STATS_N, years);
    return ZONES.map((zone) => ({ zone, stats: zoneStats(zone, d, STATS_N), fresh: freshness(zone) })).sort(byUrgency);
  }, [baseDepth, years]);
  const rowOf = (id: string) => rows.find((r) => r.zone.id === id);

  // ---- 記録（モックAPIの呼び出しを記録して、画面で見えるようにする） ----
  const store = useRecords();
  const { records } = store;

  // ---- 3D ----
  const options: SeabedOptions = {
    resolution: 256, exag: 6, shadows: true, wireframe: false, water: true, dim: true,
    // 水中の質感（光の揺らぎ・漂う粒・光の筋）は、展示会モードの水中の場面で見せる。
    // ほかの場面では光の模様が航跡や区画の色を邪魔するので出さない
    caustics: underwaterShow, snow: underwaterShow, rays: underwaterShow,
    dark: theme.dark, colored: true, colorMode, years, surround: true,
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
    onTrack: setTrack,
    onHeading: setHeading,
    onSonar: (d, short, pan) => sound.ping(d, short, pan),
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

  // ---- 展示会モード ----
  const urgentRef = useRef(rows[0].zone.id);
  urgentRef.current = rows[0].zone.id;
  const roleRef = useRef(role);
  roleRef.current = role;
  // 並びは、技術の見せ場（点と線の表現）から始め、面の地形、業務の判断、水中、能登へ移る。
  // 続く場面どうしで角度と表現が大きく変わるようにして、切り替わるたびに絵が変わって見えるようにする
  const showScenes: ShowScene[] = useMemo(() => [
    {
      caption: "測深のスキャン", sub: "測量船の音波が届いた幅だけ海底が現れる。浅い所ほど幅が狭く、隙間が残る", ms: 18000, sound: "scan",
      // 真上に近い角度から、往復する測線が海底を描き出すのを見せる
      run: () => { setOverlay(false); sceneRef.current?.setView(...fitView([0, 7.5, -4.5], [0, -0.8, 1.4])); sceneRef.current?.glide(0.88, 17000); sceneRef.current?.setArt("scan", 15); },
    },
    {
      caption: "協力漁船の航跡の重なり", sub: "航跡と、魚群探知機の音波が届いた幅の輪を、消さずに重ねる", ms: 14000, sound: "exposure",
      // スキャンの場面と向きを逆にし、陸の側の高い所から沖を見下ろして回る
      run: () => { setOverlay(false); sceneRef.current?.setView(...fitView([-2.2, 7, 4.6], [0.3, -0.8, -0.6])); sceneRef.current?.setAutoRotate(true); sceneRef.current?.setArt("exposure", 10); },
    },
    {
      caption: "港の海底地形", sub: "水深の格子データを3Dで表示", ms: 11000, sound: "harbor",
      // 点と線から面の地形に替わったことが分かるよう、水面すれすれの低い角度から起伏を見せる。区画の枠は次の場面から出す
      run: () => { setOverlay(false); sceneRef.current?.setView(...fitView([7, 2.2, -5.5], [0, -1.2, 0.8])); sceneRef.current?.setAutoRotate(true); },
    },
    {
      caption: "協力漁船の航跡", sub: "魚群探知機で水深を測りながら進む航跡を再生", ms: 15000, sound: "track",
      run: () => { sceneRef.current?.setView(...fitView([3, 9, -7], [0, -0.8, 0.5])); sceneRef.current?.glide(0.78, 14000); sceneRef.current?.setTrackProgress(0); sceneRef.current?.playTracks(true); },
    },
    {
      caption: "必要水深との差", sub: "赤：必要水深より浅い　橙：余裕1m未満", ms: 14000, sound: "need",
      // いちばん急ぐ区画へ寄り、同じ角度のまま3年後の見込みに切り替えて、浅くなる所の広がりを見比べる
      run: () => { setColorMode("need"); setSel({ type: "zone", id: urgentRef.current }); },
      then: { at: 6500, caption: "3年後の水深の見込み", sub: "砂や泥がたまる速さから求めた値", run: () => setYears(3) },
    },
    {
      caption: "水中からの視点", sub: "光の揺らぎ・漂う粒・差し込む光の筋", ms: 11000, sound: "underwater",
      // 水中では区画の枠や名札が視界をふさぐので、地形と水だけにする
      run: () => { setOverlay(false); sceneRef.current?.setView([2.2, -0.35, -3.6], [0, -1, 0.6]); sceneRef.current?.setAutoRotate(true); },
    },
    {
      caption: "能登半島地震の隆起（2024年）", sub: "輪島市門前町 鹿磯漁港の周りの地震前から地震後へ。隆起の量は暫定モデルの計算値", ms: 13000, sound: "uplift",
      run: () => {},
    },
  ], [sceneRef]);

  useEffect(() => {
    if (!showcase) return;
    let current = 0, timer = 0, thenTimer = 0, paused = false;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const n = showScenes.length;
    sceneRef.current?.setCinematic(true);
    setShowPaused(false);
    // 再生中なら、今の場面の長さが過ぎたら次へ進める
    const schedule = () => {
      window.clearTimeout(timer);
      if (!paused) timer = window.setTimeout(() => go(current + 1), showScenes[current].ms);
    };
    const show = (k: number) => {
      current = k;
      setShowStep(k);
      // どの場面からでも始められるよう、表示を一度そろえてから、その場面の設定を当てる
      const sc = sceneRef.current;
      sc?.setArt("none");
      sc?.setAutoRotate(false);
      sc?.setTrackProgress(1);
      setSel(null);
      setYears(0);
      setColorMode("depth");
      setOverlay(true);
      setShowThen(false);
      showScenes[k].run();
      // 途中の切り替えは、一時停止の間も進める（同じ場面の中の見比べなので、止めると片方しか見られない）
      window.clearTimeout(thenTimer);
      const then = showScenes[k].then;
      if (then) thenTimer = window.setTimeout(() => { sound.prefill(); then.run(); setShowThen(true); }, then.at);
      sound.setScene(showScenes[k].sound);
      setFade(false);
      schedule();
    };
    // 場面を移る。最初の場面のほかは、一度暗くしてから切り替える（動きを減らす設定では暗くしない）
    let first = true;
    const go = (k: number) => {
      const to = ((k % n) + n) % n;
      window.clearTimeout(timer);
      window.clearTimeout(thenTimer);
      if (first || reduce) { first = false; show(to); return; }
      setFade(true);
      timer = window.setTimeout(() => show(to), SHOW_FADE_MS);
    };
    const togglePause = () => {
      paused = !paused;
      setShowPaused(paused);
      schedule();
    };
    showNav.current = { go, togglePause };
    go(0);
    // 3Dに触れたら、ふだんの操作に戻る。始めたときのクリックを拾わないよう、次の処理から見張る。
    // 場面を選ぶパネルの中の操作は、パネルの側で止めてここへ届かせない
    const stop = () => setShowcase(false);
    // キーは、Escで終える。←→で前後、1〜場面の数で番号の場面、スペースで一時停止。ほかのキー（Tabなど）では終えない
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { stop(); return; }
      if (e.key === "ArrowRight") go(current + 1);
      else if (e.key === "ArrowLeft") go(current - 1);
      else if (e.key === " " && !(e.target instanceof HTMLButtonElement)) togglePause();
      else if (/^[1-9]$/.test(e.key) && Number(e.key) <= n) go(Number(e.key) - 1);
      else return;
      e.preventDefault();
    };
    const events = ["pointerdown", "wheel"] as const;
    const arm = window.setTimeout(() => {
      events.forEach((e) => window.addEventListener(e, stop, { once: true }));
      window.addEventListener("keydown", onKey);
    }, 0);
    return () => {
      showNav.current = null;
      window.clearTimeout(timer);
      window.clearTimeout(thenTimer);
      window.clearTimeout(arm);
      events.forEach((e) => window.removeEventListener(e, stop));
      window.removeEventListener("keydown", onKey);
      const sc = sceneRef.current;
      sc?.setAutoRotate(false);
      sc?.setCinematic(false);
      sc?.setArt("none");
      sc?.setTrackProgress(1);
      // どの場面で終えても、全体の表示から操作を始められるようにする（区画を選んだ場面や水中の場面で終えた場合も）
      sc?.resetCamera();
      // 音は展示会モードを抜けたら止め、次に始めたときも「音なし」から始める
      sound.disable();
      setSoundOn(false);
      setFade(false);
      setSel(null);
      setYears(0);
      setOverlay(true);
      setColorMode(roleRef.current === "fisher" ? "depth" : "need");
    };
  }, [showcase, showScenes, sceneRef, sound]);

  // 隆起を重ねている間は、下の港の3Dが隠れるので、描く回数を落として計算を譲る
  useEffect(() => {
    if (!upliftShow) return;
    const sc = sceneRef.current;
    sc?.setMaxFps(2);
    return () => sc?.setMaxFps(Number(new URLSearchParams(window.location.search).get("fps")) || 0);
  }, [upliftShow, sceneRef]);

  // ブース用の画面では、しばらく触られなかったら展示会モードに戻る
  useEffect(() => {
    if (!kiosk || showcase) return;
    let timer = window.setTimeout(() => setShowcase(true), KIOSK_IDLE_MS);
    const reset = () => { window.clearTimeout(timer); timer = window.setTimeout(() => setShowcase(true), KIOSK_IDLE_MS); };
    const events = ["pointerdown", "pointermove", "keydown", "wheel"] as const;
    events.forEach((e) => window.addEventListener(e, reset));
    return () => { window.clearTimeout(timer); events.forEach((e) => window.removeEventListener(e, reset)); };
  }, [kiosk, showcase]);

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
    setWelcome(false); setHelp(false);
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
      { target: "dive-tab", title: "潜る画面", body: "上の「潜る」から、この港の海底を泳ぐ人の目の高さで見られます。業務とは別の遊びの画面です。区画の詳細の「ここから潜る」からも入れます。" },
    ],
    collect: [
      { target: "browser", title: "協力漁船の一覧", body: "漁の行き帰りに魚群探知機で水深を測ってくれる船です。最後の航海が古い船は橙で示します。", before: () => { setTab("boats"); setSel(null); sceneRef.current?.resetCamera(); } },
      { target: "view", title: "航跡と区画", body: "緑の線が各船の航跡です。航跡が通らない区画は、年1回の測量船のデータのままになります。" },
      { target: "detail", title: "漁船の詳細", body: "「大漁丸」を選びました。通った区画と、次の航海で通ってほしい区画が分かります。連絡文はコピーしてそのまま使えます。", before: () => setSel({ type: "boat", id: "b-3" }) },
      { target: "detail", title: "データが古い区画", body: "「西岸壁の前」は240日前のデータです。データの欄の時計の印が目印です。", before: () => { setTab("zones"); setSel({ type: "zone", id: "z-berth" }); } },
      { target: "actions", title: "再測深を頼む", body: "データ収集の立場では、ここに「再測深を頼む」が出ます。押すと依頼の下書きができ、記録の一覧で進み具合を追えます。" },
      { target: "flow", title: "業務の流れ", body: "今どの段階にいるかを示します。番号を押すと、その段階の画面に移れます。" },
      { target: "dive-tab", title: "潜る画面", body: "上の「潜る」から、この港の海底を泳ぐ人の目の高さで見られます。業務とは別の遊びの画面です。区画の詳細の「ここから潜る」からも入れます。" },
    ],
    fisher: [
      { target: "browser", title: "区画と漁場", body: "通り道の区画と、沖の漁場が並びます。漁業者の立場では、地図の色は水深（浅い＝黄〜深い＝紺）になります。", before: () => { setTab("zones"); setSel(null); sceneRef.current?.resetCamera(); } },
      { target: "view", title: "3Dの地図", body: "ドラッグで回転、ホイールで拡大。地形に重ねると、左下にその地点の水深が出ます。" },
      { target: "detail", title: "漁場の断面", body: "「沖の漁場」を選びました。漁場を横切る断面で、駆け上がり（急に浅くなる所）などの地形を確かめられます。", before: () => setSel({ type: "zone", id: "z-ground" }) },
      { target: "actions", title: "操業メモを残す", body: "気づいたことを、区画にひも付けてメモに残せます。記録の一覧から、あとで見返せます。" },
      { target: "dive-tab", title: "潜る画面", body: "上の「潜る」から、この港の海底を泳ぐ人の目の高さで見られます。業務とは別の遊びの画面です。区画の詳細の「ここから潜る」からも入れます。" },
    ],
  };
  const hoverZone = hover && !Number.isNaN(hover.depth) ? zoneAt(hover.x / 10 + 0.5, hover.z / 10 + 0.5) : undefined;

  return (
    <div className={`app ops${showcase ? " is-showcase" : ""}`}>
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
                  <span className="ohead">
                    <b>{r.zone.name}</b>
                    {r.fresh.days > STALE_DAYS && <span className="stale" title={`データは${r.fresh.days}日前`}><Icon name="clock" size={14} />{r.fresh.days}日前</span>}
                  </span>
                  <small>{r.zone.need !== null ? <><span className="nw">必要 {r.zone.need}m</span>・<span className="nw">浅い所 {m(r.stats.shallow)}</span></> : <><span className="nw">漁場</span>・<span className="nw">平均 {m(r.stats.mean)}</span></>}</small>
                  {r.zone.need !== null && <small className={`st s-${r.stats.status}`}>{ZONE_STATUS[r.stats.status]}</small>}
                </span>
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
        </aside>

        {/* 中：3D */}
        <section className="view" aria-label="3D表示" data-tour="view">
          {failed ? (
            <div className="fallback">この環境ではWebGLが使えないため、3Dを表示できません。左右の一覧と詳細はそのまま使えます。</div>
          ) : (
            <canvas ref={canvasRef} aria-label="港の海底地形の3D表示。ドラッグで回転、ホイールで拡大、区画をクリックで選択" />
          )}
          <div ref={labelRef} className="label-host" />
          {upliftShow && !failed && <ShowcaseUplift dark={theme.dark} />}
          {showcase && <div className={`showcase-fade${fade ? " on" : ""}`} aria-hidden="true" />}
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
            {overlay && (
              <div className="player" role="group" aria-label="航跡の再生">
                <button type="button" aria-pressed={track.playing} onClick={() => sceneRef.current?.playTracks(!track.playing)}>
                  <Icon name={track.playing ? "pause" : "play"} />{track.playing ? "一時停止" : "航跡を再生"}
                </button>
                <input
                  type="range" min={0} max={100} step={1} value={Math.round(track.t * 100)} aria-label="航跡の再生位置"
                  aria-valuetext={`航海の${Math.round(track.t * 100)}%`}
                  onChange={(e) => sceneRef.current?.setTrackProgress(Number(e.target.value) / 100)}
                />
              </div>
            )}
            <span className="vtools">
              <button type="button" className="icon-btn text-btn" onClick={() => setShowcase(true)} aria-label="展示会モード" title={`展示会モード（${showScenes.length}つの場面を自動で案内。画面に触れると止まる）`}><Icon name="presentation" /><span className="lbl">展示会モード</span></button>
              <a className="icon-btn text-btn dive-link" href="#/dive" aria-label="この海に潜る" title="この港の海底を、泳ぐ人の目の高さで見る（遊びの画面）"><Icon name="dive" /><span className="lbl">この海に潜る</span></a>
              <button type="button" className="icon-btn" onClick={goHome} aria-label="全体に戻す" title="全体に戻す"><Icon name="home" /></button>
            </span>
          </div>
          <div className="glass legend2" aria-label="色の凡例" data-tour="legend" hidden={upliftShow}>
            {colorMode === "need" ? (
              <>
                <span><i style={{ background: "var(--danger-mark)" }} />必要水深より浅い</span>
                <span><i style={{ background: "var(--caution-mark)" }} />余裕1m未満</span>
                <span><i style={{ background: "var(--safe-mark)" }} />余裕あり</span>
                <span><i className="boat-swatch" />漁船の航跡</span>
              </>
            ) : (
              <><span>0m</span><span className="ramp" style={{ background: `linear-gradient(90deg, ${LEGEND.join(",")})` }} /><span>26m</span></>
            )}
          </div>
          </div>
          {/* 能登の隆起を重ねている間は、港の凡例と方位計の値が下の3Dのものになるので出さない */}
          {!failed && !upliftShow && <Compass heading={heading} />}
          <div className="glass readout" aria-live="polite">
            <Icon name="pin" />
            {hover ? (Number.isNaN(hover.depth) ? "陸" : <>水深 <b>{hover.depth.toFixed(1)}m</b>{hoverZone && <> ・{hoverZone.name}</>}</>) : "地形に重ねると水深を表示"}
          </div>
          {years > 0 && !showcase && <p className="glass when"><Icon name="calendar" />{years}年後の見込み</p>}
          {showcase && (
            <div className="glass showcase" role="status" aria-label="展示会モード">
              <p className="cap">{(showThen && showScenes[showStep].then || showScenes[showStep]).caption}</p>
              <p className="csub">{(showThen && showScenes[showStep].then || showScenes[showStep]).sub}</p>
              {/* パネルの中の操作は、押しても展示会モードを終えない（3Dに触れたら終わる見張りへ届かせない） */}
              <div className="snav" role="group" aria-label="場面" onPointerDown={(e) => e.stopPropagation()} onWheel={(e) => e.stopPropagation()}>
                <button type="button" className="btn icon" aria-label="前の場面" onClick={() => showNav.current?.go(showStep - 1)}><Icon name="prev" /></button>
                {showScenes.map((sc, i) => (
                  <button key={i} type="button" className="btn num" aria-label={`${i + 1}. ${sc.caption}`} aria-current={i === showStep ? "step" : undefined} title={sc.caption} onClick={() => showNav.current?.go(i)}>{i + 1}</button>
                ))}
                <button type="button" className="btn icon" aria-label="次の場面" onClick={() => showNav.current?.go(showStep + 1)}><Icon name="next" /></button>
                <button type="button" className="btn icon" aria-pressed={showPaused} aria-label={showPaused ? "自動で進める" : "一時停止"} onClick={() => showNav.current?.togglePause()}><Icon name={showPaused ? "play" : "pause"} /></button>
              </div>
              {/* 名前は「サウンド」で変えず、オンとオフは押されているか（aria-pressed）と表示の文字で示す */}
              <button
                type="button" className="btn sound" aria-pressed={soundOn} aria-label="サウンド"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => { if (soundOn) sound.disable(); else sound.enable(); setSoundOn(!soundOn); }}
              >
                <Icon name={soundOn ? "volume" : "mute"} />サウンド<span className="state">{soundOn ? "ON" : "OFF"}</span>
                <span className="meter" aria-hidden="true"><i /><i /><i /></span>
              </button>
              <p className="chint">{showPaused ? "一時停止中　" : ""}3Dに触れるかEscで終了　←→・1〜{showScenes.length}で場面を選ぶ</p>
            </div>
          )}
        </section>

        {/* 右：選んだ対象物の詳細と操作 */}
        <aside className="detail" aria-label="詳細" data-tour="detail">
          {sel === null && <Overview rows={rows} records={records} role={role} onZone={(id) => setSel({ type: "zone", id })} onTour={() => setWelcome(true)} />}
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
          {(sel?.type === "record" || (sel?.type === "new" && rowOf(sel.zoneId))) && (
            <RecordPanel
              key={sel.type === "record" ? sel.id : `new-${sel.kind}-${sel.zoneId}`}
              target={sel.type === "record" ? sel : { type: "new", draft: makeDraft(sel.kind, rowOf(sel.zoneId)!, unitPrice) }}
              store={store}
              onSaved={(r) => {
                // 作成のあとは編集のフォームに切り替わるので、知らせを引き継ぐ
                if (sel.type === "new") { setTab("records"); setSel({ type: "record", id: r.id, notice: "保存しました" }); }
              }}
              onDeleted={() => setSel(null)}
              onZone={(id) => { setTab("zones"); setSel({ type: "zone", id }); }}
              onClose={() => setSel(null)}
            />
          )}
        </aside>
      </main>
      <StatusBar
        items={[
          { k: "最新の測深", v: rows.length ? daysAgoDate(Math.min(...rows.map((r) => r.fresh.days))) : "—" },
          { k: "範囲", v: `${(SIZE * METERS_PER_UNIT / 1000).toFixed(1)} × ${(SIZE * METERS_PER_UNIT / 1000).toFixed(1)} km` },
          { k: "判定の格子", v: `${STATS_N}×${STATS_N}・${((SIZE * METERS_PER_UNIT) / (STATS_N - 1)).toFixed(1)} m` },
          { k: "区画", v: String(rows.length) },
          { k: "協力漁船", v: String(BOATS.length) },
          { k: "記録", v: String(records.length) },
          { k: "時点", v: years ? `${years}年後の見込み` : "現在" },
        ]}
        note="港・数値はすべて架空のモックデータ（個人の試作）"
      />
      {welcome && <Welcome onStart={startTour} onSkip={() => setWelcome(false)} />}
      {help && <HelpDrawer page="ops" onClose={() => setHelp(false)} onTour={startTour} />}
      {tourRole && <Tour key={tourRole} steps={tourSteps[tourRole]} onClose={() => setTourRole(null)} />}
    </div>
  );
}

function makeDraft(kind: RecordKind, row: ZoneRow, unitPrice: number): RecordInput {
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
        <a className="btn dive-link" href={diveHrefOfZone(z.id)}><Icon name="dive" />ここから潜る</a>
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
