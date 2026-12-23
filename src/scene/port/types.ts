// 港の場面の部品（建物・木・消波ブロック・船・周りの地形）に共通の形
import type * as THREE from "three";
import type { Tier } from "../engine/types";

/** 場面に足す部品。作る側は光・霞・色調に触らず、標準の材質（MeshStandardMaterial）で組む */
export interface ScenePart {
  object: THREE.Object3D;
  /** 毎コマ動くもの（船の揺れなど）だけが持つ。time は秒 */
  update?(time: number, camera: THREE.Camera): void;
  dispose(): void;
}

/** 部品を作る関数の約束。base はデータの置き場所（末尾に / が付く） */
export type PartBuilder<O = object> = (base: string, tier: Tier, options?: O) => Promise<ScenePart>;
