// 学習用サンプルの1段階ぶんの定義。Storybook の Controls と uniform を、この1つの定義からつなぐ
import type * as THREE from "three";

/** Controls に出す数値のつまみ。名前はそのまま uniform の名前にする（例：uAmp） */
export interface OceanParam {
  value: number;
  min: number;
  max: number;
  step: number;
  /** Controls に出す説明 */
  label: string;
  /** 選択肢として出すとき（例：0 差分法 / 1 解析的微分 / 2 dFdx） */
  options?: Record<string, number>;
}

export interface OceanStep {
  /** Storybook に出す名前 */
  name: string;
  /** この段階で増やした1つのこと */
  summary: string;
  /** 画面で見るべき点 */
  lookAt: string;
  vertexShader: string;
  fragmentShader: string;
  params: Record<string, OceanParam>;
  /** つまみ以外の uniform（配列や向きなど）。uTime は共通の器が足す */
  uniforms?: () => Record<string, THREE.IUniform>;
  /** 板の一辺の長さと分割数 */
  size?: number;
  segments?: number;
  camera?: [number, number, number];
  target?: [number, number, number];
  /** 背景色（つまみの値で変えたいとき） */
  background?: (v: Record<string, number>) => number;
}
