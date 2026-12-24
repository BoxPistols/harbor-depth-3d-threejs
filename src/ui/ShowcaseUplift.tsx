// 展示会モードの「能登半島地震の隆起」の場面。業務の3Dの上に重ねて、地震前から地震後への動きを見せる。
// 地形と隆起の計算は #/notoと同じもの（公開データと暫定モデル）を使う
import { useEffect, useRef, useState } from "react";
import { uplift as UPLIFT_COLOR } from "../design/tokens";
import { photoText } from "../domain/uplift/noto";
import { UpliftScene } from "../scene/UpliftScene";
import { loadUplift, type UpliftData } from "../scene/uplift/load";

/** 地震前のまま止める時間と、地震後まで動かす時間（ミリ秒）。写真がそろってから数える */
const HOLD_MS = 1800;
const RISE_MS = 6500;
/** 下に出る説明の板に、漁港が隠れないように空けておく高さ（px） */
const CAPTION = 180;

export function ShowcaseUplift({ dark }: { dark: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const labelRef = useRef<HTMLDivElement>(null);
  const [data, setData] = useState<UpliftData | null>(null);
  const [ready, setReady] = useState(false);
  /** 左上の説明。地震前・途中・地震後で変わる */
  const [note, setNote] = useState("");
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    loadUplift().then((d) => { if (alive) setData(d); }, () => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !data) return;
    // 動きを減らす設定なら、地震後の姿だけを出す
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const base = { t: still ? 1 : 0, slip: 1, exag: 1, upExag: 1, color: "photo" as const, water: true, coast: true, dark };
    let scene: UpliftScene, id = 0;
    try {
      scene = new UpliftScene(canvas, data, base, labelRef.current ?? undefined);
    } catch {
      setFailed(true);
      return;
    }
    scene.onError = () => setFailed(true);
    scene.setInsets({ left: 0, right: 0, top: 0, bottom: CAPTION });
    scene.onReady = () => {
      setReady(true);
      setNote(photoText(base.t));
      if (still) return;
      scene.zoomBy(0.9, HOLD_MS + RISE_MS);
      const start = performance.now();
      const step = (now: number) => {
        const k = Math.min(1, Math.max(0, (now - start - HOLD_MS) / RISE_MS));
        const t = k * k * (3 - 2 * k);
        scene.update({ ...base, t });
        setNote(photoText(t));
        if (k < 1) id = requestAnimationFrame(step);
      };
      id = requestAnimationFrame(step);
    };
    return () => { cancelAnimationFrame(id); scene.dispose(); };
  }, [data, dark]);

  // 読めなかったときは何も重ねず、下の港の表示をそのまま見せる
  if (failed) return null;
  return (
    <div className="showcase-uplift" aria-hidden="true">
      <canvas ref={canvasRef} />
      <div ref={labelRef} className="label-host" />
      {ready ? (
        <div className="noto-notes">
          <div className="glass legend">
            <span>{note}</span>
            <span><i className="line" style={{ background: UPLIFT_COLOR.coastBefore }} />地震前の海岸線</span>
            <span><i className="line" style={{ background: UPLIFT_COLOR.coastAfter }} />この時点の海岸線</span>
          </div>
        </div>
      ) : <p className="glass noto-loading">地形と写真を読み込み中</p>}
    </div>
  );
}
