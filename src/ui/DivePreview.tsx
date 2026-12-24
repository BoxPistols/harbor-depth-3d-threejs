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
    // 3Dは、データがそろってから作る。すぐに閉じたとき（開発中の React は、始めに1度やり直す）に、使わないWebGLの文脈を作らない
    let scene: DiveScene | null = null;
    openSea("harbor", "low", () => {}, stop.signal).then((sea) => {
      scene = new DiveScene(canvas, true);
      return scene.setSea(sea, startAt(PREVIEW_SITE), stop.signal);
    }).catch(() => { if (!stop.signal.aborted) setFailed(true); });
    return () => { stop.abort(); scene?.dispose(); };
  }, []);
  return (
    <div className="dive-preview" id={id} role="tooltip">
      {!failed && <canvas ref={ref} aria-hidden="true" />}
      <b>港の海に潜る</b>
      <p>福田漁港の実測の海底を、泳ぐ人の目の高さから実際の大きさで見られます。青の洞窟や南国の海（どちらも架空の海）でも泳げます。業務とは別の、遊びの画面です。</p>
    </div>
  );
}
