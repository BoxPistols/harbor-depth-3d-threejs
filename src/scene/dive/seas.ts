// 海を開く。使う海の分だけ、コードとデータを読む（架空の海では、福田漁港のデータを読まない）
import type { Tier } from "../engine/types";
import type { Sea } from "./sea";
import type { SeaId } from "./sites";

/** onProgressは進み具合（0〜1）。signalで途中でもやめられる */
export async function openSea(id: SeaId, tier: Tier, onProgress: (v: number) => void, signal: AbortSignal): Promise<Sea> {
  if (id === "blue-cave") return (await import("./cave/cave")).openCave(tier, onProgress, signal);
  if (id === "tropical") return (await import("./reef/reef")).openReef(tier, onProgress, signal);
  const [{ loadWorld }, { openHarbor }] = await Promise.all([import("./load"), import("./harbor")]);
  await loadWorld();
  return openHarbor(tier);
}
