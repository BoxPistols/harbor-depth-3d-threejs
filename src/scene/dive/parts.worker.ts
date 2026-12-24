// 架空の海の部品（表面の模様の画像と、サンゴの形）を作る働き手。画面を描く流れとは別の所で動かす
import { LEVELS, VARIETIES, coralForm, formKey, type Shape } from "./reef/forms";
import { KINDS } from "./reef/plant";
import { mazeSkin, polypSkin, rockSkin } from "./skins";
import type { WorkReply } from "./work";

export interface Parts {
  /** 岩・サンゴの粒・脳サンゴの溝の、模様の画像 */
  rock: Uint8Array<ArrayBuffer>; polyp: Uint8Array<ArrayBuffer>; maze: Uint8Array<ArrayBuffer>;
  /** サンゴの形。formKeyで引く */
  forms: Record<string, Shape>;
}

self.onmessage = () => {
  const done: Parts = { rock: rockSkin(), polyp: polypSkin(), maze: mazeSkin(), forms: {} };
  for (const kind of KINDS) for (let v = 0; v < VARIETIES; v++) for (const level of LEVELS) done.forms[formKey(kind, v, level)] = coralForm(kind, v, level);
  const buffers = [done.rock, done.polyp, done.maze, ...Object.values(done.forms).flatMap((f) => [f.position, f.normal, f.grow, f.index])].map((a) => a.buffer as ArrayBuffer);
  (self as unknown as Worker).postMessage({ done } satisfies WorkReply<Parts>, buffers);
};
