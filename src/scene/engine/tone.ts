// 明るさの最後の変換：リニアの HDR を画面の 0〜1 に収める（Khronos PBR Neutral）と、その逆。
// 式の出典：https://github.com/KhronosGroup/ToneMapping/tree/main/PBR_Neutral
// 逆を使うのは、水深や区画の色のように「凡例と同じ色で見えること」が要件の面。塗る色に先に逆をかけておくと、
// 画面全体の変換を通ったあとで、もとの色に戻る。
import * as THREE from "three";

const START = 0.8 - 0.04;      // ここまでは色を変えない。超えた分だけ、なだらかに 1 へ寄せる
const DESATURATE = 0.15;       // 明るい色ほど白へ寄せる強さ
const TOP = 0.995;             // 逆の計算で受け取る明るさの上限。1 の逆は無限大になる

export type Rgb = [number, number, number];

/** リニアの HDR の色 → 画面に出すリニアの色（0〜1） */
export function toneMap([r, g, b]: Rgb): Rgb {
  const low = Math.min(r, g, b), offset = low < 0.08 ? low - 6.25 * low * low : 0.04;
  const c = [r - offset, g - offset, b - offset], peak = Math.max(...c);
  if (peak < START) return c as Rgb;
  const d = 1 - START, next = 1 - d * d / (peak + d - START), white = 1 - 1 / (DESATURATE * (peak - next) + 1);
  return c.map((v) => v * next / peak * (1 - white) + next * white) as Rgb;
}

/**
 * 画面で見せたいリニアの色（0〜1）→ トーンマップの前に塗っておく HDR の色。
 * いちばん大きい成分が 0.76 までなら、ぴったり戻る。それより明るくて鮮やかな色は、変換が白へ寄せるので、出せる色のうち近いものになる
 */
export function toneInverse(display: Rgb): Rgb {
  let c = display.map((v) => Math.min(Math.max(v, 0), TOP));
  const peak = Math.max(...c);
  if (peak > START) {
    const d = 1 - START, from = d * d / (1 - peak) - d + START, keep = 1 / (DESATURATE * (from - peak) + 1);
    c = c.map((v) => Math.max((v - peak * (1 - keep)) / keep * from / peak, 0));   // 白へ寄せた分を戻してから、明るさを戻す
  }
  const low = Math.min(...c), offset = low < 0.04 ? Math.sqrt(low / 6.25) - low : 0.04;
  return c.map((v) => v + offset) as Rgb;
}

/** 画面で color と同じ色に見えるように、塗る色を求める（光を当てない材質で使う） */
export const paintFor = (color: THREE.Color) => new THREE.Color(...toneInverse([color.r, color.g, color.b]));

/** 上の2つと同じ計算の GLSL。toneMapNeutral と toneInverse（どちらもリニアの色を渡す） */
export const TONE_GLSL = /* glsl */ `
  vec3 toneMapNeutral(vec3 c) {
    float low = min(c.r, min(c.g, c.b));
    c -= low < 0.08 ? low - 6.25 * low * low : 0.04;
    float peak = max(c.r, max(c.g, c.b));
    if (peak < ${START}) return c;
    const float d = ${1 - START};
    float next = 1.0 - d * d / (peak + d - ${START});
    return mix(c * next / peak, vec3(next), 1.0 - 1.0 / (${DESATURATE} * (peak - next) + 1.0));
  }
  vec3 toneInverse(vec3 c) {
    c = clamp(c, 0.0, ${TOP});
    float peak = max(c.r, max(c.g, c.b));
    if (peak > ${START}) {
      const float d = ${1 - START};
      float from = d * d / (1.0 - peak) - d + ${START}, keep = 1.0 / (${DESATURATE} * (from - peak) + 1.0);
      c = max((c - peak * (1.0 - keep)) / keep * from / peak, 0.0);
    }
    float low = min(c.r, min(c.g, c.b));
    return c + (low < 0.04 ? sqrt(low / 6.25) - low : 0.04);
  }
`;
