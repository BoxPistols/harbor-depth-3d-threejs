// 架空の海の部品を用意する。どの海でも同じ物なので、海の形の計算と並べて、別の働き手（parts.worker.ts）に作らせる
import * as THREE from "three";
import type { Parts } from "./parts.worker";
import { SIZE } from "./skins";
import { runWorker } from "./work";

/** 模様の画像を、繰り返して貼れるテクスチャにする */
function texture(pixels: Uint8Array<ArrayBuffer>): THREE.DataTexture {
  const t = new THREE.DataTexture(pixels, SIZE, SIZE, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = 8;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

export async function makeParts(signal: AbortSignal) {
  const worker = new Worker(new URL("./parts.worker.ts", import.meta.url), { type: "module" });
  const { rock, polyp, maze, forms } = await runWorker<null, Parts>(worker, null, () => {}, signal);
  return { forms, skins: { rock: texture(rock), polyp: texture(polyp), maze: texture(maze) } };
}
