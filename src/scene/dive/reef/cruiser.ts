// 決めた道をゆっくり回る、大きな生き物（ウミガメ・マンタ）の描画と動き。形と色は、生き物ごとの定義（Swimmer）から受け取る
import * as THREE from "three";
import { pointOnDrift } from "../drift";
import { diveMaterial, type Optics } from "../optics";
import type { Vec3 } from "../terrain";

export interface Swimmer {
  /** 長さの基準を1、頭の向きを+x、背を+yとした形 */
  geometry: THREE.BufferGeometry;
  /** uBeatは羽ばたきの位相（ラジアン）、uSkinは肌の模様 */
  vertex: string;
  fragment: string;
  /** 回る道。最後の点から最初の点へつながる */
  path: readonly Vec3[];
  /** 形の1にあたる長さ（m） */
  length: number;
  /** 泳ぐ速さ（m/秒）と、羽ばたきの速さ（ラジアン/秒） */
  speed: number;
  beat: number;
  /** 曲がるときに体を傾ける強さ */
  lean: number;
}

export class Cruiser {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private beat: THREE.IUniform<number> = { value: 0 };
  private at = 0;

  constructor(o: Optics, private kind: Swimmer, skin: THREE.Texture) {
    this.mesh = new THREE.Mesh(kind.geometry, diveMaterial(o, { vertexShader: kind.vertex, fragmentShader: kind.fragment, side: THREE.DoubleSide, uniforms: { uSkin: { value: skin }, uBeat: this.beat } }));
    this.mesh.scale.setScalar(kind.length);
    this.mesh.frustumCulled = false;
    this.reset();
  }

  /** 道の初めへ戻す。潜り始めに、いつも見える所を泳いでいるようにする */
  reset() { this.at = 0; this.update(0); }

  update(dt: number) {
    const { path, speed, beat, lean } = this.kind, p = pointOnDrift(path, this.at), q = pointOnDrift(path, this.at + 0.05), r = pointOnDrift(path, this.at + 0.4);
    const reach = Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z) / 0.05;
    // 打ち下ろすときに少し速く、戻すときに遅くなる
    this.at = (this.at + (dt * speed * (1 + 0.3 * Math.cos(this.beat.value))) / reach) % path.length;
    this.beat.value += dt * beat;
    const yaw = Math.atan2(-(q.z - p.z), q.x - p.x), ahead = Math.atan2(-(r.z - p.z), r.x - p.x) - yaw, turn = Math.atan2(Math.sin(ahead), Math.cos(ahead));
    this.mesh.position.set(p.x, p.y + 0.03 * Math.sin(this.beat.value - 1.2), p.z);
    // 曲がる方へ体を傾ける
    this.mesh.rotation.set(-turn * lean, yaw, Math.atan2(q.y - p.y, Math.hypot(q.x - p.x, q.z - p.z)), "YZX");
  }

  dispose() { this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
}
