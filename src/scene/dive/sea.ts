// 潜る海ひとつ分のまとまり：形（当たり判定）・水と光・描く物。DiveScene は、どの海も同じように泳がせて描く
import type * as THREE from "three";
import type { DiverState } from "./diver";
import type { Optics } from "./optics";
import type { Confine, Vec3 } from "./terrain";

export interface Sea {
  readonly optics: Optics;
  readonly objects: THREE.Object3D;
  /** 泳ぐ人を、岩や底に入らないように直す */
  readonly confine: Confine;
  /** その点の真下の底の高さ（m） */
  floorBelow(p: Vec3): number;
  /** 今いる場所の呼び名（計器に出す） */
  placeAt(p: Vec3): string;
  /** 目が慣れたときの、画面の明るさ。見ている向きで変わる海もある */
  exposureAt(diver: DiverState): number;
  /** 強い光のにじみ（0〜1） */
  readonly glow: number;
  /** 「流れに乗る」で進む、輪になった道（m）。無ければ出さない */
  readonly drift?: readonly Vec3[];
  /** 泳ぐ人を置き直したとき（潜り始め） */
  reset(diver: DiverState): void;
  /** dt秒だけ進める */
  update(dt: number, diver: DiverState): void;
  /** 描く直前に、画像の下ごしらえをする */
  prepare?(gl: THREE.WebGLRenderer, diver: DiverState): void;
  /** WebGLが失われて戻ったとき。1度だけ描いておいた画像は消えているので、描き直すようにする */
  restore?(): void;
  dispose(): void;
}
