// 展示会モードの「能登半島地震の隆起」の場面。業務の3Dの上に重ねて、地震前から地震後への動きを見せる。
// 地形と隆起の計算は #/notoと同じもの（公開データと暫定モデル）を使う
import { useEffect, useRef, useState } from "react";
import { NOTO_FAULTS, decodeTerrain, upliftGrid, type Terrain, type TerrainJson } from "../domain/uplift/noto";
import { UpliftScene } from "../scene/UpliftScene";

/** 地震前のまま止める時間と、地震後まで動かす時間（ミリ秒） */
const HOLD_MS = 1800;
const RISE_MS = 6500;

// 展示会モードは同じ場面を何度も巡るので、地形は1回だけ読む
let cache: Promise<Terrain> | null = null;
const loadTerrain = () => {
  cache ??= fetch(`${import.meta.env.BASE_URL}data/noto/kaiso.json`)
    .then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json() as Promise<TerrainJson>; })
    .then(decodeTerrain)
    .catch((e: unknown) => { cache = null; throw e; });
  return cache;
};

export function ShowcaseUplift({ dark }: { dark: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const labelRef = useRef<HTMLDivElement>(null);
  const [terrain, setTerrain] = useState<Terrain | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    loadTerrain().then((t) => { if (alive) setTerrain(t); }, () => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !terrain) return;
    const base = { t: 0, exag: 2, upExag: 5, color: "terrain" as const, water: true, coast: true, dark };
    let scene: UpliftScene;
    try {
      scene = new UpliftScene(canvas, terrain, upliftGrid(terrain, NOTO_FAULTS), base, labelRef.current ?? undefined);
    } catch {
      setFailed(true);
      return;
    }
    // 動きを減らす設定なら、地震後の姿だけを出す
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      scene.update({ ...base, t: 1 });
      return () => scene.dispose();
    }
    let id = 0;
    const start = performance.now();
    const step = (now: number) => {
      const k = Math.min(1, Math.max(0, (now - start - HOLD_MS) / RISE_MS));
      scene.update({ ...base, t: k * k * (3 - 2 * k) });
      if (k < 1) id = requestAnimationFrame(step);
    };
    id = requestAnimationFrame(step);
    return () => { cancelAnimationFrame(id); scene.dispose(); };
  }, [terrain, dark]);

  // 読めなかったときは何も重ねず、下の港の表示をそのまま見せる
  if (failed) return null;
  return (
    <div className="showcase-uplift" aria-hidden="true">
      <canvas ref={canvasRef} />
      <div ref={labelRef} className="label-host" />
    </div>
  );
}
