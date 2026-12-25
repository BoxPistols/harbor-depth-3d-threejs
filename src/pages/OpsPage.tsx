// 業務の画面。対象物（区画・漁船・記録・断面）を選び、その対象物に対してできる操作を並べる（OOUI）。
// 3Dを画面いっぱいに敷き、その上に、左：対象物の一覧　右：選んだ対象物の詳細と操作　中央：地図の操作 を浮かべる
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { usePortScene } from "../react/usePortScene";
import { createSignal } from "../react/signal";
import { useNeeds } from "../react/useNeeds";
import { useRecords } from "../react/useRecords";
import { useSite } from "../react/useSite";
import { useSound } from "../react/useSound";
import { diveHrefOfZone } from "../scene/dive/sites";
import type { PickResult, PortOptions, TrackState } from "../scene/port/PortScene";
import type { SeabedColor } from "../scene/port/seabed";
import { BOATS, daysSince, freshness } from "../site/boats";
import { sampleProfile, type ProfilePoint } from "../site/field";
import { edgeDistance } from "../site/polygon";
import type { Pt } from "../site/types";
import { VIEWS, viewOfTrack, viewOfZone } from "../site/views";
import { OVERDIG, STATUS_LABEL, byUrgency, zoneAt, zoneAxis, zoneStats, type Zone } from "../site/zones";
import { AppHeader } from "../ui/AppHeader";
import { Board } from "../ui/board/Board";
import type { BoardSize } from "../ui/board/heights";
import { Icon } from "../ui/Icon";
import { useIntro } from "../ui/intro";
import { RecordPanel } from "../ui/RecordEditor";
import { ShowcaseUplift } from "../ui/ShowcaseUplift";
import { HelpDrawer } from "../ui/help/HelpDrawer";
import { Tour } from "../ui/help/Tour";
import { Welcome } from "../ui/help/Welcome";
import { useCoarse, useCompact, useSide } from "../ui/useCompact";
import { Fold } from "../ui/wide/Fold";
import { WideExit } from "../ui/wide/WideButton";
import { useWide } from "../ui/wide/useWide";
import type { useTheme } from "../ui/useTheme";
import { Browser } from "./ops/Browser";
import { BoatDetail, Overview, SectionDetail, ZoneDetail } from "./ops/Detail";
import { ShowcaseButton, ShowcaseEntry } from "./ops/ShowcaseEntry";
import { ShowcasePanel } from "./ops/ShowcasePanel";
import { SourcesDialog } from "./ops/SourcesDialog";
import { DEFAULT_LAYERS, LayersMenu, Legend, LookSwitch, TrackPlayer, ViewTools, YearSlider } from "./ops/Stage";
import { loadUplift } from "../scene/uplift/load";
import { StatusBar } from "../ui/StatusBar";
import { Readout, ScaleBar, StatusStrip } from "./ops/StatusStrip";
import { ROLES, makeDraft, type Role, type Selection, type Tab, type ZoneRow } from "./ops/model";
import { SHOW_START, showScenes, shownAt, useShowcase } from "./ops/showcase";
import { tourSteps } from "./ops/tours";

/** 初めの視点。海の側から、港口・防波堤・街の全体が入る */
const HOME = VIEWS[0];
/** 展示会用の画面（#/showcase）で、操作が止まってから展示会モードに戻るまで（ミリ秒） */
const KIOSK_IDLE_MS = 30_000;
/** 展示会モードを、この番号の場面（0から）まで見たら、最後まで見なくても、見た人として扱う */
const SEEN_STEP = 3;

/** 3Dの上に重ねる板。名札が、この下で切れないようにする。携帯の画面では、一覧と詳細は1枚の板の中でスクロールするので、板だけを見る */
const PANELS = ".bar-group, .board:not(.is-sheet) > .board-in > :is(.browser, .detail), .board.is-sheet, .fold, .stage-top > *, .legend, .tools, .stage-read > *, .show-entry, .dock";
/** 携帯の画面で板をたたんだときに見せる高さ。名前と、いちばん大事な値までが入る */
const PEEK = { list: 148, zone: 184, boat: 164, section: 112, record: 112, new: 112 } as const;

/** 掘ったあとの断面。3D（seabed.ts）と同じ式で、縁から内側へ 1:2 の斜面を残して、必要水深＋余掘りまで下げる */
const dredged = (points: ProfilePoint[], z: Zone): ProfilePoint[] => points.map((p) =>
  (Number.isNaN(p.depth) || z.need === null ? p : { ...p, depth: Math.max(p.depth, Math.min(z.need + OVERDIG, p.depth + edgeDistance(z.poly, p.x, p.z) * 0.5)) }));

const DRAFT = "書きかけの記録です";
/** 潜る画面や技術ガイドから戻ったときに、見ていた所から続けられるよう、画面を離れる前の状態を覚えておく（ページを開き直すまで） */
let left: { role: Role; tab: Tab; sel: Selection; years: number; look: SeabedColor; layers: typeof DEFAULT_LAYERS; unitPrice: number } | null = null;
/** 覚えておく選択。書きかけの下書き・「保存しました」の知らせ・業務の流れで開いた節は、開き直さない */
const keepable = (s: Selection): Selection => (s?.type === "new" ? { type: "zone", id: s.zoneId } : s?.type === "record" ? { type: "record", id: s.id } : s?.type === "zone" ? { type: "zone", id: s.id } : s);

/** kiosk：展示会のブース用。開くとすぐ展示会モードになり、触られなくなったら戻る */
export function OpsPage({ theme, kiosk = false }: { theme: ReturnType<typeof useTheme>; kiosk?: boolean }) {
  const [was] = useState(kiosk ? null : left);
  const [role, setRole] = useState<Role>(was?.role ?? "admin");
  const [tab, setTab] = useState<Tab>(was?.tab ?? "zones");
  const [sel, setSel] = useState<Selection>(was?.sel ?? null);
  const [years, setYears] = useState(was?.years ?? 0);
  const [look, setLook] = useState<SeabedColor>(was?.look ?? "real");
  const [layers, setLayers] = useState(was?.layers ?? DEFAULT_LAYERS);
  const [plan, setPlan] = useState(false);
  const [dug, setDug] = useState(false);
  const [unitPrice, setUnitPrice] = useState(was?.unitPrice ?? 6000);
  useEffect(() => { if (!kiosk) left = { role, tab, sel: keepable(sel), years, look, layers, unitPrice }; }, [kiosk, role, tab, sel, years, look, layers, unitPrice]);
  /** 記録に、書きかけの入力があるか */
  const dirty = useRef(false);
  /** 保存するか閉じたら、書きかけの知らせも消す */
  const onDirty = useCallback((v: boolean) => { dirty.current = v; if (!v) setNotice((n) => (n.startsWith(DRAFT) ? "" : n)); }, []);
  /** 断面を引いている途中。a は、先に押した点 */
  const [cutting, setCutting] = useState<{ a: Pt | null } | null>(null);
  /** 3Dを出せないわけ。webgl は環境のせい、data は通信のせいなので読み直せる */
  const [failed, setFailed] = useState<"" | "webgl" | "data">("");
  const [notice, setNotice] = useState("");
  // 案内は自動では開かない。「はじめての方へ」から立場を選び、立場ごとのツアーへ
  const [welcome, setWelcome] = useState(false);
  const [tourRole, setTourRole] = useState<Role | null>(null);
  const [help, setHelp] = useState(false);
  const [sources, setSources] = useState(false);
  const [showcase, setShowcase] = useState(kiosk);
  // はじめて開いた人には、展示会モードの大きい入口を出す。見るか閉じるかすると、小さいボタンになる
  const [introOpen, finishIntro] = useIntro();
  // 展示会モードの音。ブラウザは操作なしに音を出せないので、既定は出さない
  const { sound, on: soundOn, turn: turnSound } = useSound();

  // 細かく変わる値は、画面全体を描き直さずに、読む部品だけへ渡す
  const [hover, heading, scale, track] = useMemo(() => [
    createSignal<PickResult | null>(null), createSignal(0), createSignal(0), createSignal<TrackState>({ t: 1, playing: false }),
  ] as const, []);

  // ---- 港のデータと、区画ごとの判定 ----
  const [state, retry] = useSite(), site = state.status === "ready" ? state.site : null;
  const [zones, setNeed] = useNeeds();
  const [today] = useState(() => new Date());
  const rowsNow = useMemo(() => {
    if (!site) return [];
    const surveyed = daysSince(site.data.meta.survey.sea, today);
    return zones.map((zone) => ({ zone, stats: zoneStats(site.field, zone), fresh: freshness(zone, surveyed) })).sort(byUrgency);
  }, [site, zones, today]);
  const urgent = rowsNow[0]?.zone ?? null;
  // 3Dか港のデータを読めず、見せるものが無いか。このときは、展示会モードを始めさせない
  const broken = !!failed || state.status === "error";

  // 携帯の画面では、一覧と詳細を1枚の板にまとめ、3Dを見ながら操作できる高さで止める
  // はじめて開いたときは、入口と3Dを広く見せるため、下に置く板はたたんで始める
  const compact = useCompact(), side = useSide(), coarse = useCoarse();
  const [board, setBoard] = useState<BoardSize>(introOpen && !kiosk && !side ? "peek" : "half");
  // 広い画面では、左右の板を1枚ずつたためる。「広く見る」では、板と操作をまとめて隠す
  const [fold, setFold] = useState({ left: false, right: false }), [wide, setWide] = useWide(!!failed || showcase, !!cutting);
  // 記録を書くときと、引いた断面を見せるときは、板をたたんだままにしない。断面を引く間は、海を広く見せる
  useEffect(() => {
    if (sel?.type !== "new" && sel?.type !== "record" && sel?.type !== "section") return;
    setBoard((b) => (b === "peek" ? "half" : b));
    setFold((f) => (f.right ? { ...f, right: false } : f));
    setWide(false);
    setCutting(null); // 断面を引く途中のまま記録を書くと、3Dを押したときに入力が消える
  }, [sel, setWide]);
  useEffect(() => { if (cutting) setBoard("peek"); }, [!!cutting]); // eslint-disable-line react-hooks/exhaustive-deps

  const canvasRef = useRef<HTMLCanvasElement>(null), labelRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<HTMLElement>(null), stageRef = useRef<HTMLDivElement>(null);

  // ---- 展示会モード。業務の画面の状態には触れず、見せるものだけを上から重ねる ----
  // 何場面・何分かを入口に書くのと、読み込みを待つ間も「終わる」を押せるようにするため、区画の判定が出る前から場面を用意しておく
  const scenes = useMemo(() => showScenes(urgent ?? zones[0]), [urgent, zones]);
  const [showState, setShowState] = useState(SHOW_START);
  const show = showcase ? shownAt(scenes, showState) : null, on = show?.shown;

  const year = on ? on.years : years;
  const rows: ZoneRow[] = useMemo(() => {
    if (!site || !year) return rowsNow;
    return rowsNow.map((r) => ({ ...r, stats: zoneStats(site.field, r.zone, year) })).sort(byUrgency);
  }, [site, rowsNow, year]);
  const rowOf = (id: string) => rows.find((r) => r.zone.id === id);
  const zoneName = (id: string) => zones.find((z) => z.id === id)?.name ?? "—";

  // 大きい入口は、全体を見ている間だけ出す。区画を選ぶ・板を広げる・断面を引く・ツアーの間は、小さいボタンに譲る
  const entry = introOpen && !kiosk && !broken && !sel && !cutting && !tourRole && (!compact || side || board === "peek");

  // ---- 記録（モックAPI） ----
  const store = useRecords(), { records } = store;

  // ---- 3D ----
  const options: PortOptions = {
    dark: on?.dusk ?? theme.dark, color: on ? on.look : look, years: year, exag: on ? DEFAULT_LAYERS.exag : layers.exag, contours: on ? DEFAULT_LAYERS.contours : layers.contours,
    zones: on ? on.zones : layers.zones, tracks: on ? on.tracks : layers.tracks, places: on ? on.places : layers.places,
    base: on ? "photo" : layers.base, soundings: on ? false : layers.soundings,
  };
  /** 書いている途中で、3Dや一覧の別の物を選んでも、入力を消さない。止めたらtrueを返す */
  const guard = () => {
    if (dirty.current) setNotice(`${DRAFT}。保存するか、${compact ? "「一覧」" : "右上の×"}で閉じてください`);
    return dirty.current;
  };
  const cuttingRef = useRef(cutting);
  cuttingRef.current = cutting;
  const port = usePortScene(canvasRef, labelRef, failed ? null : site, options, HOME, {
    onHover: (p, moved) => {
      hover.set(p);
      const a = cuttingRef.current?.a;
      if (a && p && moved) port.ref.current?.setSection(a, [p.x, p.z]);
    },
    onPick: (p) => {
      if (!p || showcase) return; // 展示会モードの間は、裏の業務の画面を動かさない
      const at: Pt = [p.x, p.z], c = cuttingRef.current;
      if (!c) { if (guard()) return; const z = zoneAt(p.x, p.z, zones); setSel(z ? { type: "zone", id: z.id } : null); return; }
      if (!c.a) { setCutting({ a: at }); return; }
      if (Math.hypot(at[0] - c.a[0], at[1] - c.a[1]) < 5) return; // 同じ所を2度押したとき
      setCutting(null);
      setSel({ type: "section", a: c.a, b: at });
    },
    onSelectZone: (id) => { if (cuttingRef.current || guard()) return false; setSel({ type: "zone", id }); },
    onTrack: track.set, onHeading: heading.set, onScale: scale.set,
    onPing: (d, short, pan) => sound.ping(d, short, pan),
    onNotice: setNotice,
    onError: (e, why) => { console.warn("3Dを表示できません", e); setFailed(why); },
  });
  const { ref: sceneRef, ready } = port;
  const { go, pause } = useShowcase({
    on: !!show, loop: kiosk, ready, scenes, scene: sceneRef, urgent, setState: setShowState, onEnd: () => setShowcase(false), onScene: (s) => sound.setScene(s),
  });

  const record = sel?.type === "record" ? records.find((r) => r.id === sel.id) : undefined;
  const ownZoneId = sel?.type === "zone" ? sel.id : sel?.type === "new" ? sel.zoneId : record?.zoneId ?? null;
  const zoneId = on ? on.zone : ownZoneId, zone = zones.find((z) => z.id === zoneId) ?? null;
  const boat = !on && sel?.type === "boat" ? BOATS.find((b) => b.id === sel.id) ?? null : null;
  const digging = on ? on.dug : dug && sel?.type === "zone";

  useEffect(() => {
    sceneRef.current?.setZones(rows.map(({ zone: z, stats }) => ({ id: z.id, name: z.name, polygon: z.poly, need: z.need, status: stats.status })), zoneId);
  }, [ready, rows, zoneId, sceneRef]);
  useEffect(() => { sceneRef.current?.setTracks(BOATS, boat?.id ?? null); }, [ready, boat, sceneRef]);
  useEffect(() => { sceneRef.current?.setDig(digging && zoneId ? [zoneId] : []); }, [ready, digging, zoneId, sceneRef]);
  useEffect(() => { sceneRef.current?.setPlan(plan && !showcase); }, [ready, plan, showcase, sceneRef]);
  // 隆起を重ねている間は、下の港の3Dが隠れるので、ほとんど描かずに計算を譲る
  useEffect(() => {
    if (!on?.uplift) return;
    const sc = sceneRef.current;
    sc?.setMaxFps(0.1);
    return () => sc?.setMaxFps(Number(new URLSearchParams(window.location.search).get("fps")) || 0);
  }, [on?.uplift, sceneRef]);

  // 能登の場面の地形は、1つ前の日の入りの場面のうちに読んでおく
  useEffect(() => { if (on?.dusk) void loadUplift().catch(() => {}); }, [on?.dusk]);

  // 板に隠れていない所の真ん中に、見ている所が来るようにする
  useEffect(() => {
    const view = viewRef.current, stage = stageRef.current;
    if (!view || !stage) return;
    let caption = 0, width = 0;
    const tell = () => {
      const v = view.getBoundingClientRect(), s = stage.getBoundingClientRect();
      if (!v.width) return;
      // 携帯の画面では、3Dの上の操作の列が占める割合も大きいので、その間を空いている所とみなす
      const [above, below, tools] = [".stage-top", entry ? ".show-entry" : ".dock", ".tools"].map((q) => (compact ? stage.querySelector(q)?.getBoundingClientRect() : undefined));
      const top = above?.height ? above.bottom : s.top;
      let right = s.right, bottom = below?.height ? below.top : s.bottom;
      // 低い画面で操作が横に広がったときは、その左か上を空いている所とみなす
      if (tools && tools.width > s.width * 0.2) { if (tools.width > s.width * 0.5) bottom = tools.top; else right = tools.left; }
      // 展示会モードの携帯の画面では、説明の板の上を空いている所とみなす。説明の行数で板の高さが変わっても、眺めが跳ねないように、いちばん高いときに合わせる
      const panel = showcase && compact ? view.querySelector(".showcase")?.getBoundingClientRect() : undefined;
      // 携帯を縦と横で持ち替えたら、測り直す。住所の欄の出し入れでは高さだけが変わるので、測り直さない
      if (v.width !== width) { width = v.width; caption = 0; }
      caption = showcase ? Math.max(caption, panel ? v.bottom - panel.top : 0) : 0;
      sceneRef.current?.setInsets(showcase ? { left: 0, right: 0, top: 0, bottom: caption } : { left: s.left - v.left, right: v.right - right, top: top - v.top, bottom: v.bottom - bottom });
      sceneRef.current?.setCovers(panels().map((el) => el.getBoundingClientRect()).filter((r) => r.width).map((r) => [r.left - v.left, r.top - v.top, r.right - v.left, r.bottom - v.top]));
    };
    const panels = () => [...(view.closest(".app")?.querySelectorAll(PANELS) ?? [])];
    tell();
    const watch = new ResizeObserver(tell);
    for (const el of [view, stage, ...panels(), ...stage.querySelectorAll(".stage-top, .stage-read"), ...view.querySelectorAll(".showcase")]) watch.observe(el);
    return () => watch.disconnect();
  }, [ready, showcase, compact, entry, sceneRef]);

  // 選んだ区画・漁船へ寄る。何も選んでいなければ動かさない（自分で動かした視点を戻さない）
  const flat = plan ? { tilt: 89.99 } : null;
  useEffect(() => {
    if (on || !ready) return;
    if (zone) sceneRef.current?.frameTo((lens) => (flat ? viewOfTrack(zone.poly, { ...lens, ...flat }) : viewOfZone(zone, lens)));
    else if (boat) sceneRef.current?.frameTo((lens) => viewOfTrack(boat.track, { ...lens, ...flat }));
    // 区画の必要水深を変えても、視点は動かさない（zone ではなく zoneId を見る）
  }, [ready, !!on, zoneId, boat?.id]);

  // ---- 断面 ----
  const line: [Pt, Pt] | null = useMemo(() => (sel?.type === "section" && !on ? [sel.a, sel.b] : zone ? zoneAxis(zone) : null), [sel, zone, on]);
  const profile = useMemo(() => (site && line ? sampleProfile(site.field, ...line, year) : []), [site, line, year]);
  const compare = useMemo(() => {
    if (!site || !line) return null;
    if (digging && zone) return { points: dredged(profile, zone), label: "掘ったあと" };
    return year ? { points: sampleProfile(site.field, ...line, 0), label: "いまの海底" } : null;
  }, [site, line, profile, digging, zone, year]);
  useEffect(() => {
    if (cutting) { if (!cutting.a) sceneRef.current?.setSection(null, null); return; }
    const [a, b] = on ? [null, null] : line ?? [null, null];
    sceneRef.current?.setSection(a, b);
    // 線は海底に沿わせるので、時期が変わったら引き直す
  }, [ready, line, cutting, on, year, sceneRef]);
  const probe = useCallback((p: ProfilePoint | null) => sceneRef.current?.setProbe(p ? [p.x, p.z] : null), [sceneRef]);
  useEffect(() => {
    if (!cutting) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setCutting(null); };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [cutting]);

  // ブース用の画面では、しばらく触られなかったら展示会モードに戻る
  useEffect(() => {
    if (!kiosk || showcase || broken) return;
    const begin = () => setShowcase(true), events = ["pointerdown", "pointermove", "keydown", "wheel"] as const;
    let timer = window.setTimeout(begin, KIOSK_IDLE_MS);
    const reset = () => { window.clearTimeout(timer); timer = window.setTimeout(begin, KIOSK_IDLE_MS); };
    events.forEach((e) => window.addEventListener(e, reset));
    return () => { window.clearTimeout(timer); events.forEach((e) => window.removeEventListener(e, reset)); };
  }, [kiosk, showcase, broken]);
  // 展示会モードを抜けたら、音を止めて、全体の表示から操作を始められるようにする
  const wasShow = useRef(false);
  useEffect(() => {
    if (wasShow.current && !showcase) {
      turnSound(false);
      if (!ownZoneId) { setPlan(false); sceneRef.current?.go(HOME); }
      // 始めたときに押したボタンは隠れていたので、キーボードの位置を入口に戻す
      if (document.activeElement === document.body) document.querySelector<HTMLElement>(".show-entry .go, .show-btn")?.focus({ preventScroll: true });
    }
    wasShow.current = showcase;
  }, [showcase, ownZoneId, turnSound, sceneRef]);

  // 途中まで見れば十分とみなす。1つ目や2つ目の場面で3Dに触れてしまった人には、入口を残す
  useEffect(() => { if (showcase && ready && showState.step >= SEEN_STEP) finishIntro(); }, [showcase, ready, showState.step, finishIntro]);
  // 入口が済んだら、携帯の画面では板を開いて、次に見る一覧を出す。読み込めなかったときも、板の中の説明と読み直しのボタンを見せる
  useEffect(() => { if (!introOpen || broken) setBoard((b) => (b === "peek" ? "half" : b)); }, [introOpen, broken]);
  useEffect(() => { if (broken) setShowcase(false); }, [broken, showcase]);
  // 閉じるボタンは入口ごと消えるので、キーボードと読み上げの位置を、代わりに出る小さいボタンへ移す
  const closeEntry = () => { flushSync(finishIntro); document.querySelector<HTMLElement>(".show-btn")?.focus({ preventScroll: true }); };

  // ---- 操作 ----
  const goHome = () => { if (!dirty.current) setSel(null); setCutting(null); if (plan) setPlan(false); sceneRef.current?.go(HOME); };
  /** 断面を引き始める。キーボードで始めたときは、そのまま3Dの真ん中の印で選べるよう、3Dへ移す */
  const startCut = () => {
    if (document.activeElement?.matches(":focus-visible")) canvasRef.current?.focus();
    setSel(null); setCutting({ a: null });
  };
  const pickZone = (id: string) => { if (guard()) return; setTab("zones"); setSel({ type: "zone", id }); };
  const roleDef = ROLES.find((r) => r.id === role)!;
  const jump = useRef(false);
  const onFlow = (i: number) => {
    if (guard()) return;
    const id = ownZoneId ?? urgent?.id;
    if (i === 0) { setTab(roleDef.tab); goHome(); }
    if (id && i === 1) pickZone(id);
    // 漁場には見積もりが無いので、管理者のときは、いちばん急ぐ区画の見積もりを開く
    const third = role === "admin" && zones.find((z) => z.id === id)?.need === null ? urgent?.id : id;
    if (third && i === 2 && role !== "collect") { jump.current = true; setTab("zones"); setSel({ type: "zone", id: third, step: 2 }); }
    if (i === 2 && role === "collect") { setTab("boats"); setSel({ type: "boat", id: BOATS[0].id }); }
    if (id && i === 3) setSel({ type: "new", kind: roleDef.kind, zoneId: id });
    if (i === 4) { setTab("records"); setSel(null); }
  };
  // 漁業者は漁場の水深を見ることが多いので、はじめから水を透かして深さの色を出す
  const changeRole = (r: Role) => { setRole(r); setTab(ROLES.find((x) => x.id === r)!.tab); setSel(null); setDug(false); setLook(r === "fisher" ? "depth" : "real"); };
  const startTour = (r: Role) => {
    setWelcome(false); setHelp(false); setFold({ left: false, right: false });
    changeRole(r); setYears(0); setPlan(false); setLayers(DEFAULT_LAYERS);
    setTourRole(r);
  };
  const stalest = rowsNow.reduce<ZoneRow | null>((a, b) => (!a || b.fresh.days > a.fresh.days ? b : a), null);
  const zoneNameAt = useCallback((x: number, z: number) => zoneAt(x, z, zones)?.name ?? null, [zones]);
  const row = ownZoneId ? rowOf(ownZoneId) : undefined;
  /** 板の中身の名前。保存して作成から編集に切り替わったときは、同じフォームとして扱い、見ている所を動かさない */
  const boardView = !sel ? "list" : sel.type === "new" ? `form-${sel.zoneId}` : sel.type === "record" && sel.notice && record ? `form-${record.zoneId}` : sel.type === "zone" ? `zone-${sel.id}` : JSON.stringify(sel);
  // 広い画面の詳細は、別の物を選んでも前に送った所が残るので、先頭へ戻す（携帯の板は Board が戻す）
  const step = sel?.type === "zone" ? sel.step : undefined;
  useEffect(() => { if (!jump.current) viewRef.current?.closest(".app")?.querySelector(".detail")?.scrollTo(0, 0); }, [boardView, step]);
  // 「見積もる」「断面を読む」を押したときに1回だけ、その節が見える所まで送る。たたんでいる板は、先に開く
  useEffect(() => {
    if (!jump.current || !rows.length) return;
    if (sel?.type !== "zone" || !sel.step) { jump.current = false; return; }
    if (compact && board === "peek") { setBoard("half"); return; }
    if (!compact && fold.right) { setFold((f) => ({ ...f, right: false })); return; }
    jump.current = false;
    viewRef.current?.closest(".app")?.querySelector(`.detail [data-tour="${role === "admin" ? "estimate" : "profile"}"]`)?.scrollIntoView({ block: "start" });
  }, [sel, board, compact, fold.right, role, rows.length]);
  const close = () => { if (sel?.type === "zone" || sel?.type === "boat") goHome(); else setSel(null); };

  // 詳細をたたんでいる間も、何を選んでいるかと、その判定が分かるようにする
  const foldNote = row ? { text: row.zone.name, status: row.stats.status, statusText: STATUS_LABEL[row.stats.status] }
    : boat ? { text: boat.name } : undefined;

  return (
    <div className={`app ops${showcase ? " is-showcase" : ""}${wide ? " is-wide" : ""}${!compact && fold.left ? " fold-left" : ""}${!compact && fold.right ? " fold-right" : ""}`}>
      <AppHeader page="ops" choice={theme.choice} setChoice={theme.setChoice} onHelp={() => setHelp(true)} onWide={failed ? undefined : () => setWide(true)} quiet={introOpen && !kiosk}>
        <div className="seg roles" role="group" aria-label="使う人の立場" data-tour="roles">
          {ROLES.map((r) => (
            <button key={r.id} type="button" aria-pressed={role === r.id} onClick={() => { if (!guard()) changeRole(r.id); }} title={r.label}><Icon name={r.icon} /><span>{r.label}</span></button>
          ))}
        </div>
      </AppHeader>

      <main className="ops-layout">
        <Board size={board} onSize={setBoard} view={boardView} peek={PEEK[sel?.type ?? "list"]} onBack={sel ? close : undefined}>
          <Browser
            role={role} tab={tab} setTab={setTab} sel={sel} setSel={(s) => { if (!guard()) setSel(s); }} rows={rows} records={records} zoneName={zoneName} onFlow={onFlow}
            loading={state.status === "loading"} place={site?.data.meta ?? null}
            action={compact && !entry && !broken ? <ShowcaseButton scenes={scenes} onStart={() => setShowcase(true)} className="btn small" /> : undefined}
          />
          <aside className="detail float" aria-label="詳細" data-tour="detail">
            {state.status === "error" ? (
              <div className="dcard" role="alert">
                <h2>港のデータを読めませんでした</h2>
                <p>{state.message}</p>
                <div className="actions"><button type="button" className="btn primary" onClick={retry}><Icon name="refresh" />もう一度読み込む</button></div>
              </div>
            ) : sel === null || (sel.type !== "section" && !rows.length) ? (
              <Overview rows={rows} records={records} role={role} years={year} geo={site?.data.meta.geo ?? null} lead={!entry} onZone={pickZone} onTour={() => setWelcome(true)} />
            ) : null}
            {sel?.type === "zone" && row && (
              <ZoneDetail
                row={row} role={role} years={years} profile={profile} compare={compare} dug={dug} onDig={setDug} unitPrice={unitPrice} setUnitPrice={setUnitPrice}
                onNeed={(need) => setNeed(sel.id, need)}
                records={records.filter((r) => r.zoneId === sel.id)}
                onRecord={(id) => setSel({ type: "record", id })} onBoat={(id) => { setTab("boats"); setSel({ type: "boat", id }); }}
                onCreate={(kind) => setSel({ type: "new", kind, zoneId: sel.id })} onProbe={probe} onClose={goHome} diveHref={diveHrefOfZone(sel.id)}
              />
            )}
            {sel?.type === "section" && site && (
              <SectionDetail a={sel.a} b={sel.b} years={years} profile={profile} compare={compare} geo={site.data.meta.geo} onProbe={probe} onAgain={startCut} onClose={() => setSel(null)} />
            )}
            {boat && rows.length > 0 && (
              <BoatDetail boat={boat} rows={rows} onZone={pickZone} track={track} onPlay={(p) => sceneRef.current?.playTracks(p)} onClose={goHome} />
            )}
            {(sel?.type === "record" || (sel?.type === "new" && row)) && (
              <RecordPanel
                key={sel.type === "record" ? sel.id : `new-${sel.kind}-${sel.zoneId}`}
                target={sel.type === "record" ? sel : { type: "new", draft: makeDraft(sel.kind, row!, unitPrice, years) }}
                store={store}
                onSaved={(r, later) => {
                  // 作成のあとは編集のフォームに切り替わるので、知らせを引き継ぐ
                  if (sel.type === "new") { setTab("records"); setSel({ type: "record", id: r.id, notice: "保存しました", later }); }
                }}
                onDeleted={() => setSel(null)} onZone={pickZone} onClose={() => setSel(sel.type === "new" ? { type: "zone", id: sel.zoneId } : null)} onDirty={onDirty}
              />
            )}
          </aside>
        </Board>
        {!compact && !showcase && <>
          <Fold side="left" name="一覧" folded={fold.left} onFold={(left) => setFold({ ...fold, left })} />
          <Fold side="right" name="詳細" folded={fold.right} onFold={(right) => setFold({ ...fold, right })} note={foldNote} />
        </>}

        <section className={`view${cutting ? " is-cutting" : ""}`} aria-label="3D表示" ref={viewRef}>
          {failed ? (
            <div className="fallback">
              <p><Icon name="alert" size={20} />{failed === "webgl" ? "この環境ではWebGLが使えないため、3Dを表示できません。" : "3Dのデータを読み込めませんでした。通信の状態を確かめてください。"}一覧と詳細はそのまま使えます。</p>
              {failed === "data" && <button type="button" className="btn" onClick={() => { track.set({ t: 1, playing: false }); setFailed(""); }}><Icon name="refresh" />もう一度読み込む</button>}
            </div>
          ) : (
            <canvas ref={canvasRef} tabIndex={showcase ? -1 : 0} aria-label="福田漁港の3D表示。ドラッグで回転、ホイールか2本指で拡大、区画を押して選択、矢印キーで移動、Enterで真ん中の印の所を選択" />
          )}
          <div ref={labelRef} className="label-host" />
          {on?.uplift && !failed && <ShowcaseUplift dark={theme.dark} />}
          {showcase && <div className={`showcase-fade${showState.fade ? " on" : ""}`} aria-hidden="true" />}
          {!failed && !ready && state.status !== "error" && <div className="veil" role="status"><span>港を読み込んでいます</span><i style={{ width: `${Math.round((site ? 0.2 + port.progress * 0.8 : 0.1) * 100)}%` }} /></div>}

          <div className="stage" ref={stageRef} data-tour="view">
            <div className="stage-top">
              <div className="stage-row">
                <div data-tour="looks"><LookSwitch look={look} setLook={setLook} /></div>
                <LayersMenu layers={layers} setLayers={setLayers} />
                {!compact && !entry && !broken && <ShowcaseButton scenes={scenes} onStart={() => setShowcase(true)} className="float ctl" />}
              </div>
              <Legend look={look} zones={layers.zones} tracks={layers.tracks} short={compact} />
              {cutting && <p className="float hint" role="status">{cutting.a ? "断面の終わりの点を押してください" : "断面の初めの点を、海の上で押してください"}{!coarse && "（キーボードでは、矢印で動かしてEnter）"}<button type="button" onClick={() => setCutting(null)}>やめる</button></p>}
              {notice && <p className="float hint" role="status">{notice}<button type="button" onClick={() => setNotice("")} aria-label="知らせを閉じる"><Icon name="x" size={14} /></button></p>}
            </div>
            {!failed && (
              <ViewTools
                heading={heading} plan={plan} onPlan={setPlan} onNorth={() => sceneRef.current?.faceNorth()} onZoom={(k) => sceneRef.current?.zoomBy(k)} onHome={goHome}
                cutting={!!cutting} onCut={() => {
                  if (guard()) return;
                  if (cutting) setCutting(null); else startCut();
                }}
              />
            )}
            {compact && (
              <div className="stage-read">
                <Readout hover={hover} geo={site?.data.meta.geo ?? null} zoneNameAt={zoneNameAt} quiet />
                {!failed && <ScaleBar scale={scale} />}
              </div>
            )}
            {entry && <ShowcaseEntry scenes={scenes} onStart={() => setShowcase(true)} onClose={closeEntry} />}
            <div className="float dock" data-tour="when">
              <YearSlider years={years} setYears={setYears} />
              {layers.tracks && !failed && <TrackPlayer track={track} onPlay={(p) => sceneRef.current?.playTracks(p)} onSeek={(t) => sceneRef.current?.setTrackProgress(t)} />}
            </div>
          </div>
          {show && (
            <ShowcasePanel
              scenes={scenes} state={showState} caption={show.caption} sub={show.sub} go={go} pause={pause}
              sound={soundOn} onSound={() => turnSound(!soundOn)} onEnd={() => setShowcase(false)} waiting={!ready}
            />
          )}
        </section>
      </main>

      {/* 能登の場面では、福田漁港の縮尺と「地形と水深は実測」の断りを出さない */}
      {on?.uplift && !failed ? <StatusBar items={[]} note="研究・検証用の暫定モデル。防災の判断には使わない" /> : <StatusStrip meta={site?.data.meta ?? null} hover={hover} scale={scale} zoneNameAt={zoneNameAt} years={year} exag={layers.exag} onSources={() => setSources(true)} />}

      {wide && <WideExit onClick={() => setWide(false)} />}
      {welcome && <Welcome onStart={startTour} onSkip={() => setWelcome(false)} />}
      {help && <HelpDrawer page="ops" onClose={() => setHelp(false)} onTour={startTour} />}
      {sources && <SourcesDialog meta={site?.data.meta ?? null} onClose={() => setSources(false)} />}
      {tourRole && urgent && stalest && (
        <Tour
          key={tourRole} onClose={() => setTourRole(null)}
          steps={tourSteps(tourRole, { setTab, setSel, home: goHome, look: setLook, compact, touch: coarse, board: setBoard, urgent, stalest: { ...stalest.zone, days: stalest.fresh.days } })}
        />
      )}
    </div>
  );
}
