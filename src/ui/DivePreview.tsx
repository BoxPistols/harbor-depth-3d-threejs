// 見出しの「潜る」に重ねる小窓。潜る画面の3Dを小さく動かして、押す前にどんな画面かを見せる
import { useEffect, useRef, useState } from "react";
import { DiveScene } from "../scene/dive/DiveScene";
import { loadWorld } from "../scene/dive/load";
import { SITES } from "../scene/dive/sites";

/** 小窓で見せる場所。消波ブロックの山が見える */
const PREVIEW_SITE = SITES.find((s) => s.id === "breakwater") ?? SITES[0];

export function DivePreview({ id }: { id: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    let scene: DiveScene | null = null, live = true;
    loadWorld().then(() => {
      if (!live) return;
      scene = new DiveScene(canvas, true, true);
      scene.goTo(PREVIEW_SITE);
    }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; scene?.dispose(); };
  }, []);
  return (
    <div className="dive-preview" id={id} role="tooltip">
      {!failed && <canvas ref={ref} aria-hidden="true" />}
      <b>港の海に潜る</b>
      <p>福田漁港の実測の海底を、泳ぐ人の目の高さから実際の大きさで見られます。業務とは別の、遊びの画面です。</p>
    </div>
  );
}
