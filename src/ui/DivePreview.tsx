// 見出しの「潜る」に重ねる小窓。潜る画面の3Dを小さく動かして、押す前にどんな画面かを見せる
import { useEffect, useRef, useState } from "react";
import { DiveScene } from "../scene/dive/DiveScene";
import { openSea } from "../scene/dive/seas";
import { SITES, startAt } from "../scene/dive/sites";

/** 小窓で見せる場所。消波ブロックの山が見える */
const PREVIEW_SITE = SITES.find((s) => s.id === "breakwater") ?? SITES[0];

export function DivePreview({ id }: { id: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const stop = new AbortController();
    let scene: DiveScene;
    try {
      scene = new DiveScene(canvas, true);
    } catch {
      setFailed(true);
      return;
    }
    openSea("harbor", scene.tier, () => {}, stop.signal).then((sea) => {
      if (stop.signal.aborted) { sea.dispose(); return; }
      scene.setSea(sea);
      scene.goTo(startAt(PREVIEW_SITE));
    }, () => { if (!stop.signal.aborted) setFailed(true); });
    return () => { stop.abort(); scene.dispose(); };
  }, []);
  return (
    <div className="dive-preview" id={id} role="tooltip">
      {!failed && <canvas ref={ref} aria-hidden="true" />}
      <b>港の海に潜る</b>
      <p>福田漁港の実測の海底を、泳ぐ人の目の高さから実際の大きさで見られます。青の洞窟や南国の海（どちらも架空の海）でも泳げます。業務とは別の、遊びの画面です。</p>
    </div>
  );
}
