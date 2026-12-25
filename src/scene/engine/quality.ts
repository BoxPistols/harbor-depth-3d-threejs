// 描き込みの段：端末の種類から、high・medium・low のどれで描くかを決める。
// 段ごとの細かさは DETAIL に集め、ほかのファイルは Tier の名前ではなくこの値を見る
import type * as THREE from "three";
import type { Tier } from "./types";

/** 段ごとの細かさ */
export interface Detail {
  /** 波の画像（逆FFT）の一辺。0 なら使わず、式の波の法線だけで描く */
  waves: number;
  /** 空の画像の横幅。0 なら雲を描かず、大気の色だけにする */
  sky: number;
  /** 雲の地図の一辺 */
  clouds: number;
  /** 泡の模様の一辺 */
  foam: number;
  /** 海の格子の輪の数と、1周の分割数 */
  rings: number;
  sectors: number;
  /** 影の画像の一辺。0 なら影なし */
  shadow: number;
  /** HDR のバッファの輪郭をならす数。0 なら HDR のバッファを使わず、画面へ直接描く */
  samples: number;
  /** にじみを作るときに半分へ縮める回数 */
  bloom: number;
}

export const DETAIL: Record<Tier, Detail> = {
  high: { waves: 256, sky: 3072, clouds: 768, foam: 1024, rings: 384, sectors: 288, shadow: 4096, samples: 4, bloom: 6 },
  medium: { waves: 128, sky: 1536, clouds: 512, foam: 512, rings: 224, sectors: 144, shadow: 2048, samples: 4, bloom: 5 },
  low: { waves: 0, sky: 0, clouds: 0, foam: 256, rings: 40, sectors: 48, shadow: 0, samples: 0, bloom: 0 },
};

/** 港と能登の描き始めの、画素の密度。screen は、窓が今あるモニターの密度 */
export const densityOf = (tier: Tier, screen: number) => tier === "low" ? 1 : Math.min(tier === "high" ? 2 : 1.5, screen);

const TIERS: readonly string[] = Object.keys(DETAIL);
/** ?q= で指定した段。書き方が違うときは fallback */
export const tierFrom = (asked: string | null | undefined, fallback: Tier): Tier =>
  asked && TIERS.includes(asked) ? asked as Tier : fallback;

export interface Device {
  /** GPU の名前 */
  name: string;
  /** 指で操作する端末か */
  touch: boolean;
  /** 小数の画像に描けるか（HDR と逆FFTに要る） */
  floats: boolean;
  /** 画像の一辺の上限 */
  maxTexture: number;
}

/** 端末の種類 → 段 */
export function tierOf({ name, touch, floats, maxTexture }: Device): Tier {
  if (/SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(name)) return "low";   // GPU の代わりに CPU で描く環境
  if (!floats || maxTexture < 4096) return "low";
  if (touch || maxTexture < 8192) return "medium";
  if (/Mali|Adreno|PowerVR|HD Graphics (?:[2-5]\d{3}\b|\D|$)/i.test(name)) return "medium";   // 携帯の GPU と、2015年ごろまでの内蔵 GPU
  return "high";
}

/** 今の描画先に合う段 */
export function detectTier(gl: THREE.WebGLRenderer): Tier {
  const context = gl.getContext();
  let name = String(context.getParameter(context.RENDERER));
  // 名前を伏せるブラウザだけ、拡張で調べる（Firefox は拡張を頼むだけで警告を出すので、先に名前を見る）
  if (/^WebKit WebGL$|^Mozilla$|^$/.test(name)) {
    const info = context.getExtension("WEBGL_debug_renderer_info");
    if (info) name = String(context.getParameter(info.UNMASKED_RENDERER_WEBGL));
  }
  return tierOf({
    name,
    touch: typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches,
    floats: gl.extensions.has("EXT_color_buffer_float") || gl.extensions.has("EXT_color_buffer_half_float"),
    maxTexture: gl.capabilities.maxTextureSize,
  });
}
