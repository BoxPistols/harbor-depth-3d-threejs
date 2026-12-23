// 港の部品のデータと写真の読み込み
import * as THREE from "three";

/** 縮めた .bin（deflate-raw）を読んで戻す。長さが違えば使わない */
export async function readBin(base: string, file: string, bytes?: number): Promise<ArrayBuffer> {
  const res = await fetch(base + file);
  if (!res.ok || !res.body) throw new Error(`${file} ${res.status}`);
  const raw = await new Response(res.body.pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer();
  if (bytes !== undefined && raw.byteLength !== bytes) throw new Error(`${file} の長さが ${raw.byteLength}（期待は ${bytes}）`);
  return raw;
}

export async function readJson<T>(base: string, file: string): Promise<T> {
  const res = await fetch(base + file);
  if (!res.ok) throw new Error(`${file} ${res.status}`);
  return await res.json() as T;
}

/** 写真を、画面の描画を止めずに開いて、テクスチャにする。v は南から北へ増える（TextureLoader と同じ向き） */
export async function loadPhoto(url: string, anisotropy = 4): Promise<THREE.Texture> {
  const loader = new THREE.ImageBitmapLoader();
  loader.setOptions({ imageOrientation: "flipY", premultiplyAlpha: "none" });
  const t = new THREE.Texture(await loader.loadAsync(url));
  t.flipY = false;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = anisotropy;
  t.needsUpdate = true;
  return t;
}
