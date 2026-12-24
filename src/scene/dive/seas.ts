// 海を開く。使う海の分だけ、コードとデータを読む（架空の海では、福田漁港のデータを読まない）
import type { Tier } from "../engine/types";
import type { Sea } from "./sea";
import type { SeaId } from "./sites";

/** onProgressは進み具合（0〜1）。signalで途中でもやめられる */
export async function openSea(id: SeaId, tier: Tier, onProgress: (v: number) => void, signal: AbortSignal): Promise<Sea> {
  // コードを待つ間にやめられていたら、働き手を作る前に終える
  if (id === "blue-cave") {
    const { openCave } = await import("./cave/cave");
    signal.throwIfAborted();
    return openCave(tier, onProgress, signal);
  }
  if (id === "tropical") {
    const { openReef } = await import("./reef/reef");
    signal.throwIfAborted();
    return openReef(tier, onProgress, signal);
  }
  const [{ loadWorld }, { openHarbor }] = await Promise.all([import("./load"), import("./harbor")]);
  await loadWorld();
  signal.throwIfAborted();
  return openHarbor(tier);
}
