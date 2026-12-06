// 第8章 Reactとの分担：Reactと3Dの境目になるhook。
// 3Dの物（レンダラー・シーン）はReactの状態に入れず、refで1つだけ持つ。
// - 1つ目のeffect：画面に出たら作り、消えるときに捨てる（依存はcanvasのrefだけ）
// - 2つ目のeffect：表示の設定が変わったら、作り直さずに値だけを渡す
import { useEffect, useRef, type RefObject } from "react";
import { SeabedScene, type PickResult, type SeabedOptions, type SeabedStats, type TrackState } from "../scene/SeabedScene";

export interface SceneCallbacks {
  onStats?: (s: SeabedStats) => void;
  onPick?: (p: PickResult | null) => void;
  onHover?: (p: PickResult | null) => void;
  /** WebGLが使えないなど、作成に失敗したときに呼ぶ */
  onError?: (error: unknown) => void;
  /** 区画の名札を押したとき */
  onSelectZone?: (id: string) => void;
  /** 航跡の再生位置が変わったとき */
  onTrack?: (s: TrackState) => void;
  /** カメラの向き（度）。方位計に使う */
  onHeading?: (deg: number) => void;
  /** 測深のスキャン中に音波を出したとき（展示会モード）。水深（m）・必要水深より浅いか・左右の位置 */
  onSonar?: (depth: number, short: boolean, pan: number) => void;
}

export function useSeabedScene(
  canvasRef: RefObject<HTMLCanvasElement | null>,
  options: SeabedOptions,
  callbacks: SceneCallbacks,
  labelHostRef?: RefObject<HTMLElement | null>,
): RefObject<SeabedScene | null> {
  const sceneRef = useRef<SeabedScene | null>(null);
  // 最新の値をrefに写しておく。作成のeffectは依存を増やしたくないので、ここから読む
  const latest = useRef({ options, callbacks });
  latest.current = { options, callbacks };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let scene: SeabedScene;
    try {
      scene = new SeabedScene(canvas, latest.current.options, labelHostRef?.current ?? undefined);
    } catch (error) {
      latest.current.callbacks.onError?.(error);
      return;
    }
    // コールバックは「その時点の最新」を呼ぶ。作成時の関数を閉じ込めない
    scene.onStats = (s) => latest.current.callbacks.onStats?.(s);
    scene.onPick = (p) => latest.current.callbacks.onPick?.(p);
    scene.onHover = (p) => latest.current.callbacks.onHover?.(p);
    scene.onSelectZone = (id) => latest.current.callbacks.onSelectZone?.(id);
    scene.onTrack = (s) => latest.current.callbacks.onTrack?.(s);
    scene.onHeading = (d) => latest.current.callbacks.onHeading?.(d);
    scene.onSonar = (d, short, pan) => latest.current.callbacks.onSonar?.(d, short, pan);
    // ?fps=2 のように付けると、1秒に描く回数を抑える（e2eで3Dを見ないテスト用。普段は付けない）
    const fps = Number(new URLSearchParams(window.location.search).get("fps"));
    if (fps > 0) scene.setMaxFps(fps);
    sceneRef.current = scene;
    return () => {
      scene.dispose();
      sceneRef.current = null;
    };
  }, [canvasRef, labelHostRef]);

  const { resolution, exag, shadows, wireframe, water, caustics, dim, dark, colored, colorMode, years, snow, rays, surround } = options;
  useEffect(() => {
    sceneRef.current?.update({ resolution, exag, shadows, wireframe, water, caustics, dim, dark, colored, colorMode, years, snow, rays, surround });
  }, [resolution, exag, shadows, wireframe, water, caustics, dim, dark, colored, colorMode, years, snow, rays, surround]);

  return sceneRef;
}
