// 色の文字列（16進・oklch）を、リニアな sRGB の値（0〜1）に直す。
// Three.js の Color.setStyle は oklch を読めない（r187 時点で rgb・hsl・16進・色名のみ）ので、ここで直す

export interface LinearRgb { r: number; g: number; b: number }

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** "#rgb" / "#rrggbb" */
function fromHex(hex: string): LinearRgb {
  const h = hex.length === 4 ? hex.slice(1).split("").map((c) => c + c).join("") : hex.slice(1, 7);
  const [r, g, b] = [0, 2, 4].map((i) => toLinear(parseInt(h.slice(i, i + 2), 16) / 255));
  return { r, g, b };
}

/**
 * "oklch(L C H)" / "oklch(L% C H / A)"。透明度は 3D では使わないので読み捨てる。
 * OKLab → LMS → リニア sRGB（Björn Ottosson の式）。sRGB の範囲外は 0〜1 に切り詰める
 */
function fromOklch(s: string): LinearRgb {
  const m = s.match(/oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)/);
  if (!m) throw new Error(`oklch を読めない: ${s}`);
  const L = Number(m[1]) / (m[2] ? 100 : 1), C = Number(m[3]), h = (Number(m[4]) * Math.PI) / 180;
  const a = C * Math.cos(h), b = C * Math.sin(h);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const mm = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s3 = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return {
    r: clamp01(4.0767416621 * l - 3.3077115913 * mm + 0.2309699292 * s3),
    g: clamp01(-1.2684380046 * l + 2.6097574011 * mm - 0.3413193965 * s3),
    b: clamp01(-0.0041960863 * l - 0.7034186147 * mm + 1.707614701 * s3),
  };
}

export function toLinearRgb(value: string): LinearRgb {
  const v = value.trim();
  if (/^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(v)) return fromHex(v);
  if (v.startsWith("oklch(")) return fromOklch(v);
  throw new Error(`この色の書き方には対応していない: ${value}`);
}
