// 描く重さの計測：記録を、報告にそのまま貼れる Markdown の表にする
import type { PortStats } from "../scene/port/PortScene";

/** 1回の計測。条件（段・網の目・影・海）と、結果 */
export interface MeasureRow extends PortStats {
  /** 海底の網の目の大きさ（m） */
  spacing: number;
  shadows: boolean;
  sea: boolean;
}

const yes = (v: boolean) => (v ? "あり" : "なし");
const count = (v: number) => v.toLocaleString("ja-JP");

/** 記録をMarkdownの表にする */
export function rowsToMarkdown(rows: MeasureRow[], env: string): string {
  const head = "| 段 | 海底の格子 | 画素の倍率 | 影 | 海 | 三角形 | 描画命令 | GPU上の形 | 画像 | fps | CPUの処理(ms) |\n|---|---|---:|---|---|---:|---:|---:|---:|---:|---:|";
  const body = rows.map((r) => `| ${[
    r.tier, `${r.spacing}m`, r.ratio.toFixed(2), yes(r.shadows), yes(r.sea), count(r.triangles), count(r.calls), count(r.geometries), count(r.textures), r.fps.toFixed(0), r.frameMs.toFixed(2),
  ].join(" | ")} |`);
  return [`測定環境: ${env}`, "", head, ...body].join("\n");
}

/** 測った環境の要約。GPU名は取れる環境だけ出す */
export function describeEnv(): string {
  const parts = [navigator.userAgent.replace(/\s*\(.*?\)\s*/g, " ").trim(), `${window.screen.width}×${window.screen.height}@${window.devicePixelRatio}x`];
  try {
    const gl = document.createElement("canvas").getContext("webgl");
    const ext = gl?.getExtension("WEBGL_debug_renderer_info");
    if (gl && ext) parts.push(String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)));
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
  } catch {
    // 取れなくても記録は続ける
  }
  return parts.join(" / ");
}
