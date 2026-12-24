// Three.js の標準の材質のシェーダに、あとから順に手を入れるための小さな道具
import type * as THREE from "three";

type Shader = Parameters<THREE.Material["onBeforeCompile"]>[0];

/**
 * 材質のシェーダに手を入れる。前に入れた変更は消さずに、その後ろに足す。
 * key は変更の中身を表す名前。同じ名前の並びを持つ材質どうしで、コンパイル済みのシェーダを使い回す
 */
export function patch<M extends THREE.Material>(material: M, key: string, change: (shader: Shader) => void): M {
  const before = material.onBeforeCompile.bind(material);
  const keys = [...((material.userData.patches as string[] | undefined) ?? []), key];
  material.userData.patches = keys;
  material.onBeforeCompile = (shader, gl) => { before(shader, gl); change(shader); };
  material.customProgramCacheKey = () => keys.join("|");
  material.needsUpdate = true;
  return material;
}
