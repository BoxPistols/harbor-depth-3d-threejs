// 描画エンジン（空・海・光・仕上げ）に共通の型
import type * as THREE from "three";

/** 描き込みの段。low はソフトウェア描画やごく弱い端末、medium はスマートフォン、high はそれ以外 */
export type Tier = "high" | "medium" | "low";

/** 空の様子。角度は度 */
export interface Weather {
  /** 太陽の高さ */
  sun: number;
  /** 太陽の方角。北が 0、東が 90 */
  azimuth: number;
  /** 雲の量（0〜1） */
  cover: number;
  /** 霞の濃さ（0〜1） */
  haze: number;
  /** 風の速さ（m/s）。沖の波の高さと、白波の量に効く */
  wind: number;
}

type Rgb = readonly [number, number, number];
/** 海の土地柄：風とうねりの向き、水の色と濁り */
export interface SeaPlace {
  /** 風下の向き（x＝東、z＝南。長さ1） */
  downwind: readonly [number, number];
  /** うねりの、進む向き（長さ1）と山が来る間隔（秒）。2組を重ねる */
  swells: readonly [{ dir: readonly [number, number]; period: number }, { dir: readonly [number, number]; period: number }];
  /** 濁り。水 1m あたりに失われる光の強さ */
  murk: number;
  /** 水がはね返す光の割合（リニアの RGB）。岸の沖・はるか沖・岸の近く・砂を巻き上げた所 */
  offshore: Rgb;
  deep: Rgb;
  coast: Rgb;
  sand: Rgb;
  /** 港の中の水の色（深い所と浅い所）と、さざ波の強さ（外海を1とする） */
  harbor: { water: Rgb; shoal: Rgb; ripple: number };
}

/** 海が港の形を知るための入力。どれも省ける（省けば外海として描く） */
export interface SeaSite {
  /** sea.bin。RGBA8・2m 格子・±820m。岸までの距離・外海への開き・測った範囲・砕波（v は北から南へ増える） */
  field: THREE.DataTexture;
  /** sea-far.bin。RG8・32m 格子・±8192m。岸までの距離・外海への開き */
  far: THREE.DataTexture;
  /** 海底の高さ。1つ目の成分が m で、負が海の下 */
  depth: THREE.DataTexture;
  /** depth が覆う範囲：x0・z0・幅・奥行（m） */
  depthRect: [number, number, number, number];
  /** field が覆う範囲の半分（m）。省けば 820 */
  half?: number;
  /**
   * 地面が動く場所か。depth の2つ目の成分（動く量、m）に setSea の rise を掛けて、高さに足す。
   * 岸までの距離と波の砕ける所は、field の代わりに、その時の深さと傾きから求める
   */
  moving?: boolean;
}

/** 海の見せ方 */
export interface SeaLook {
  visible: boolean;
  /** 0 で本物の濁り、1 で測った範囲だけ水を澄ませて、海底の色が凡例と見比べられるようにする */
  clarity: number;
  /** 濁りの少ない水にする割合（0〜1）。clarity と違い、映り込みやきらめきは控えず、本物の澄んだ水として見せる */
  clean: number;
  /** 海底の縦の強調（描いてある海底の高さ ÷ 本当の高さ） */
  exag: number;
  /** 波と泡の強さ（0〜1）。0 で、港の中と同じさざ波だけの海 */
  waves: number;
  /** 地面が動いた割合（SeaSite の moving のときだけ使う） */
  rise: number;
}

/** ほかの材質からも使える値。どれも setWeather と update が書き換える */
export interface EngineUniforms {
  [name: string]: THREE.IUniform;
  /** 場面の時刻（秒） */
  uTime: THREE.IUniform<number>;
  /** 太陽への向き（長さ1。x＝東、y＝上、z＝南） */
  uSunDir: THREE.IUniform<THREE.Vector3>;
  /** 太陽に正対した面が受ける光（露出込み）。sun の color × intensity と同じ */
  uSunColor: THREE.IUniform<THREE.Color>;
  /** 空全体の平均の明るさ（露出込み）。空だけに照らされた水平な面の明るさは、反射率 × この値 */
  uSkyColor: THREE.IUniform<THREE.Color>;
  /** 灯りをともす割合。昼は 0、日が沈むころに 1 */
  uDusk: THREE.IUniform<number>;
  /** 海面の近くの空気が 1m あたりに失わせる光の割合 */
  uAirLoss: THREE.IUniform<THREE.Vector3>;
  /** 雲の無い空の色の表（SKY_GLSL の airSky が引く） */
  tAir: THREE.IUniform<THREE.Texture>;
}

export interface Engine {
  readonly tier: Tier;
  /** 日差し。芯の範囲（±820m）を覆う影つき（low は影なし） */
  readonly sun: THREE.DirectionalLight;
  /** 空からの光。環境マップで照らす段（high・medium）では visible が false */
  readonly ambient: THREE.Light;
  /** scene.environment に入れる。low は null で、代わりに ambient が照らす。setWeather の後も同じ物を使い続けられる */
  readonly environment: THREE.Texture | null;
  readonly backdrop: THREE.Object3D;
  /** 海面。半透明で、不透明な物のあとに描く（renderOrder は -10） */
  readonly sea: THREE.Object3D;
  readonly uniforms: EngineUniforms;
  /** 天気を変える。同じ値なら何もしない */
  setWeather(weather: Weather): void;
  /** 描画の環境（WebGL のコンテキスト）が失われて戻ったあとに、描いてためた画像（雲・光・泡）を作り直す */
  restore(): void;
  setSea(look: Partial<SeaLook>): void;
  /** 写真らしい締まりを足す強さ（0〜1）。画面全体の色が変わるので、凡例と色を見比べる表示では 0 にする。low では効かない */
  setGrade(v: number): void;
  /** 物と海にかかる霞の強さ（0〜1）。1 で、天気から計算した濃さ */
  setAir(v: number): void;
  /** 強い光のにじみ（0〜1）。凡例と色をぴったり合わせる表示では 0 にする */
  setBloom(v: number): void;
  /** 港の形を渡す。null なら外海 */
  setSite(site: SeaSite | null): void;
  /** 霞（遠くほど空の色へ近づく）を材質に足す */
  air<M extends THREE.Material>(material: M): M;
  /** 動かない物の影を、次の描画で1回だけ描き直す */
  refreshShadow(): void;
  /** 波と空を進める。time と dt は秒。dt が 0 なら、動きを止めたまま描ける */
  update(time: number, dt: number, camera: THREE.PerspectiveCamera): void;
  /** 描かずに、いまの場面に要るシェーダーだけを組み立てる。次に使うときに、まとめて組み立てて止まらないようにする */
  compile(scene: THREE.Scene, camera: THREE.PerspectiveCamera): void;
  /** 場面を描いて、画面に出す */
  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera): void;
  /** 画面の大きさ（CSS の画素）と、画素の密度 */
  setSize(width: number, height: number, pixelRatio: number): void;
  dispose(): void;
}
