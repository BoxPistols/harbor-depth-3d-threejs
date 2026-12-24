// 3Dの上に置く操作：見え方・重ねる情報・時期・航跡の再生・視点。
// 板に隠れていない範囲（.stage）の中に並べる。何もない所のドラッグは、下の3Dへ通す
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { depth as DEPTH } from "../../design/tokens";
import { MAX_DEPTH, type SeabedColor } from "../../scene/port/seabed";
import type { TrackState } from "../../scene/port/PortScene";
import { useSignal, type Signal } from "../../react/signal";
import { Icon, type IconName } from "../../ui/Icon";

export type Base = "photo" | "map";
export interface Layers { base: Base; zones: boolean; tracks: boolean; contours: boolean; soundings: boolean; places: boolean; exag: number }
export const DEFAULT_LAYERS: Layers = { base: "photo", zones: true, tracks: true, contours: true, soundings: false, places: true, exag: 5 };

const LOOKS: { id: SeabedColor; label: string; icon: IconName; hint: string }[] = [
  { id: "real", label: "実際の見た目", icon: "waves", hint: "水面の上から見た、いまの港" },
  { id: "depth", label: "水深", icon: "droplet", hint: "水を透かして、海底を深さの色で見る" },
  { id: "need", label: "必要水深との差", icon: "alert", hint: "水を透かして、足りない所を色で見る" },
];

export function LookSwitch({ look, setLook }: { look: SeabedColor; setLook: (l: SeabedColor) => void }) {
  return (
    <div className="float seg looks" role="group" aria-label="海の見え方">
      {LOOKS.map((l) => (
        <button key={l.id} type="button" aria-pressed={look === l.id} onClick={() => setLook(l.id)} title={l.hint}><Icon name={l.icon} /><span className="lbl">{l.label}</span></button>
      ))}
    </div>
  );
}

const RAMP = `linear-gradient(90deg, ${DEPTH.ramp.join(",")})`;
export function Legend({ look, zones, tracks }: { look: SeabedColor; zones: boolean; tracks: boolean }) {
  const kinds: [string, string][] = look === "need"
    ? [["danger", "必要水深より浅い"], ["caution", "1年以内に下回る"], ["safe", "1年後も足りる"]]
    : look === "real" && zones ? [["danger", "必要水深を下回る区画"], ["caution", "1年以内に下回る"], ["ok", "問題なし"]] : [];
  if (!kinds.length && look !== "depth" && !tracks) return null;
  return (
    <div className="float legend" role="group" aria-label="色の凡例" data-tour="legend">
      {look === "depth" && <span className="scale"><span>0m</span><i className="ramp" style={{ background: RAMP }} /><span>{MAX_DEPTH}m</span></span>}
      {kinds.map(([k, label]) => <span key={k}><i className={`m-${k}`} />{label}</span>)}
      {look !== "real" && <span><i className="m-unknown" />測っていない</span>}
      {tracks && <span><i className="m-boat" />漁船の航跡</span>}
    </div>
  );
}

/** 押すと下に開く小さな板。外を押すか Esc で閉じる */
function Popover({ icon, label, children }: { icon: IconName; label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false), ref = useRef<HTMLDivElement>(null), id = useId();
  useEffect(() => {
    if (!open) return;
    const out = (e: Event) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); ref.current?.querySelector("button")?.focus(); } };
    document.addEventListener("pointerdown", out);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", out); document.removeEventListener("keydown", esc); };
  }, [open]);
  return (
    <div className="popover" ref={ref}>
      <button type="button" className="float ctl" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}><Icon name={icon} /><span className="lbl">{label}</span></button>
      {open && <div id={id} className="float sheet" role="group" aria-label={label}>{children}</div>}
    </div>
  );
}

const TOGGLES: [key: "zones" | "tracks" | "contours" | "soundings" | "places", label: string][] = [
  ["zones", "区画"], ["tracks", "漁船の航跡"], ["contours", "等深線"], ["soundings", "水深の数字"], ["places", "地名"],
];
export function LayersMenu({ layers, setLayers }: { layers: Layers; setLayers: (l: Layers) => void }) {
  const set = (part: Partial<Layers>) => setLayers({ ...layers, ...part });
  return (
    <Popover icon="layers" label="重ねる情報">
      <p className="sheet-h">陸の下地</p>
      <div className="seg fill" role="group" aria-label="陸の下地">
        {([["photo", "空中写真"], ["map", "地図"]] as [Base, string][]).map(([v, label]) => <button key={v} type="button" aria-pressed={layers.base === v} onClick={() => set({ base: v })}>{label}</button>)}
      </div>
      <p className="sheet-h">重ねる情報</p>
      {TOGGLES.map(([k, label]) => (
        <label key={k} className="check"><input type="checkbox" checked={layers[k]} onChange={(e) => set({ [k]: e.target.checked })} />{label}</label>
      ))}
      <p className="sheet-h">海底の高さの強調</p>
      <div className="seg fill" role="group" aria-label="海底の高さの強調">
        {[1, 3, 5, 8].map((v) => <button key={v} type="button" aria-pressed={layers.exag === v} onClick={() => set({ exag: v })}>{v === 1 ? "実寸" : `${v}倍`}</button>)}
      </div>
    </Popover>
  );
}

export const LAST_YEAR = 5;
/** いつの海底を見るか。つまみを動かすと、たまった砂の分だけ海底が浅くなる */
export function YearSlider({ years, setYears }: { years: number; setYears: (y: number) => void }) {
  return (
    <div className="when" role="group" aria-label="いつの見込みか">
      <Icon name="calendar" />
      <output className="when-now">{years ? `${years}年後の見込み` : "現在"}</output>
      <input
        type="range" min={0} max={LAST_YEAR} step={1} value={years} aria-label="何年後の海底を見るか" aria-valuetext={years ? `${years}年後の見込み` : "現在"}
        style={{ "--at": `${(years / LAST_YEAR) * 100}%` } as React.CSSProperties} onChange={(e) => setYears(Number(e.target.value))}
      />
    </div>
  );
}

export function TrackPlayer({ track, onPlay, onSeek }: { track: Signal<TrackState>; onPlay: (on: boolean) => void; onSeek: (t: number) => void }) {
  const { t, playing } = useSignal(track), at = Math.round(t * 100);
  return (
    <div className="player" role="group" aria-label="航跡の再生">
      <button type="button" className="play" aria-pressed={playing} onClick={() => onPlay(!playing)}><Icon name={playing ? "pause" : "play"} /><span className="lbl">{playing ? "一時停止" : "航跡を再生"}</span></button>
      <input
        type="range" min={0} max={100} step={1} value={at} aria-label="航跡の再生位置" aria-valuetext={`航海の${at}%`}
        style={{ "--at": `${at}%` } as React.CSSProperties} onChange={(e) => onSeek(Number(e.target.value) / 100)}
      />
    </div>
  );
}

const DIRS = ["北", "北東", "東", "南東", "南", "南西", "西", "北西"];
/** 方位計。押すと北を上に戻す */
export function CompassButton({ heading, onNorth }: { heading: Signal<number>; onNorth: () => void }) {
  const h = ((Math.round(useSignal(heading)) % 360) + 360) % 360;
  return (
    <button type="button" className="compass-btn" onClick={onNorth} aria-label={`北を上にする（いまは画面の奥が${DIRS[Math.round(h / 45) % 8]}、${h}度）`} title="北を上にする">
      <svg viewBox="-20 -20 40 40" width="36" height="36" aria-hidden="true">
        <g transform={`rotate(${-h})`}>
          {Array.from({ length: 12 }, (_, i) => <line key={i} y1={-18} y2={i % 3 ? -16.5 : -14.5} transform={`rotate(${i * 30})`} />)}
          <path d="M0 -12L4 0H-4z" className="n" /><path d="M0 12L4 0H-4z" className="s" />
        </g>
      </svg>
    </button>
  );
}

export function ViewTools({ heading, plan, onPlan, onNorth, onZoom, onHome, cutting, onCut }: {
  heading: Signal<number>; plan: boolean; onPlan: (on: boolean) => void; onNorth: () => void; onZoom: (scale: number) => void; onHome: () => void;
  cutting: boolean; onCut: () => void;
}) {
  return (
    <div className="float tools" role="group" aria-label="地図の操作">
      <CompassButton heading={heading} onNorth={onNorth} />
      <button type="button" onClick={() => onZoom(0.7)} aria-label="拡大" title="拡大"><Icon name="plus" /></button>
      <button type="button" onClick={() => onZoom(1 / 0.7)} aria-label="縮小" title="縮小"><Icon name="minus" /></button>
      <button type="button" aria-pressed={plan} onClick={() => onPlan(!plan)} aria-label="真上から見る" title={plan ? "斜めから見る" : "真上から見る"}><Icon name={plan ? "cube" : "map"} /></button>
      <button type="button" data-tour="cut" aria-pressed={cutting} onClick={onCut} aria-label="断面を引く" title="海の上を2か所押して、断面を見る"><Icon name="cut" /></button>
      <button type="button" onClick={onHome} aria-label="全体に戻す" title="全体に戻す"><Icon name="expand" /></button>
    </div>
  );
}
