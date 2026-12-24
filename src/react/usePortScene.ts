// 港の3D（PortScene）とReactの境目。3Dの物はReactの状態に入れず、refで1つだけ持つ。
// - 作る・捨てる：港のデータがそろい、canvasが画面に出たとき。設定が変わっても作り直さない
// - 値を渡す：表示の設定が変わるたびに、差分だけを3Dへ渡す
import { useEffect, useRef, useState, type RefObject } from "react";
import { PortScene, type PickResult, type PortOptions, type TrackState, type View } from "../scene/port/PortScene";
import type { Tier } from "../scene/engine/types";
import type { Site } from "./useSite";

export interface PortCallbacks {
  onPick?: (p: PickResult | null) => void;
  onHover?: (p: PickResult | null, moved: boolean) => void;
  onSelectZone?: (id: string) => boolean | void;
  onTrack?: (s: TrackState) => void;
  /** 画面の奥の方角（度。北が 0、時計回り） */
  onHeading?: (deg: number) => void;
  /** 注視点のあたりの縮尺（画面の1画素が何 m か） */
  onScale?: (metersPerPixel: number) => void;
  /** 航跡の再生中に魚群探知機が底を測るたびに。水深（m）・必要水深より浅いか・画面の左右の位置（−1〜1） */
  onPing?: (depth: number, short: boolean, pan: number) => void;
  /** 一部の部品を読めなかったときの知らせ */
  onNotice?: (message: string) => void;
  /** 3Dを出せないとき。webgl はこの環境で描けない、data は港のデータを読めない */
  onError?: (error: unknown, why: "webgl" | "data") => void;
}

export interface PortHandle {
  ref: RefObject<PortScene | null>;
  /** 3Dの用意ができたか。できたあとに、区画や航跡を渡す */
  ready: boolean;
  /** 読み込みの進み（0〜1） */
  progress: number;
  /** 描き込みの段を変えて作り直している間に、代わりに見せておく直前の絵（画像の URL）。ふだんは空 */
  still: string;
}

export function usePortScene(
  canvas: RefObject<HTMLCanvasElement | null>, labels: RefObject<HTMLElement | null>,
  site: Site | null, options: PortOptions, home: View, callbacks: PortCallbacks,
  /** 描き込みの段。渡さなければ端末に合わせる。変えると、見ている所はそのままで、3Dを作り直す */
  tier?: Tier,
): PortHandle {
  const ref = useRef<PortScene | null>(null);
  const [ready, setReady] = useState(false);
  const [progress, setProgress] = useState(0);
  const [still, setStill] = useState("");
  /** 段を変えて作り直すときに引き継ぐ視点 */
  const kept = useRef<View | null>(null);
  // 作る effect の依存を増やさず、いつも最新の値を読む
  const latest = useRef({ options, callbacks, home, tier });
  latest.current = { options, callbacks, home, tier };

  useEffect(() => {
    if (!site || !canvas.current) return;
    let scene: PortScene;
    try {
      scene = new PortScene(canvas.current, site.data, site.field, latest.current.options, latest.current.home, labels.current ?? undefined, tier);
    } catch (error) {
      latest.current.callbacks.onError?.(error, "webgl");
      return;
    }
    const to = () => latest.current.callbacks;
    scene.onReady = () => { setReady(true); setStill(""); };
    scene.onProgress = setProgress;
    scene.onError = (e) => to().onError?.(e, "data");
    scene.onNotice = (m) => to().onNotice?.(m);
    scene.onPick = (p) => to().onPick?.(p);
    scene.onHover = (p, moved) => to().onHover?.(p, moved);
    scene.onTrack = (s) => to().onTrack?.(s);
    scene.onPing = (d, short, pan) => to().onPing?.(d, short, pan);
    scene.onSelectZone = (id) => to().onSelectZone?.(id);
    scene.onHeading = (d) => to().onHeading?.(d);
    scene.onScale = (m) => to().onScale?.(m);
    // ?fps=2 のように付けると、1秒に描く回数を抑える（e2e で3Dを見ないテスト用。普段は付けない）
    const fps = Number(new URLSearchParams(window.location.search).get("fps"));
    if (fps > 0) scene.setMaxFps(fps);
    ref.current = scene;
    const view = kept.current;
    if (view) { kept.current = null; scene.frameTo(() => view, 0); }
    return () => {
      if (latest.current.tier !== tier) { kept.current = scene.view; setStill(scene.picture()); }
      scene.dispose(); ref.current = null; setReady(false); setProgress(0);
    };
  }, [canvas, labels, site, tier]);

  // options は毎回新しいオブジェクトになるので、中身が変わったときだけ渡す
  const key = JSON.stringify(options);
  useEffect(() => { ref.current?.update(latest.current.options); }, [key]);

  return { ref, ready, progress, still };
}
