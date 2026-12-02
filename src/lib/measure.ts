// 第9章 性能：計測の記録を表とMarkdownにする
import type { SeabedStats } from "../scene/SeabedScene";

export type MeasureRow = Pick<SeabedStats, "resolution" | "shadows" | "water" | "fps" | "frameMs" | "calls" | "triangles">;

export function toRow(s: SeabedStats): MeasureRow {
  const { resolution, shadows, water, fps, frameMs, calls, triangles } = s;
  return { resolution, shadows, water, fps, frameMs, calls, triangles };
}

/** 記録をMarkdownの表にする。READMEや報告にそのまま貼れる形 */
export function rowsToMarkdown(rows: MeasureRow[], env: string): string {
  const head = "| 格子 | 影 | 水面 | 三角形 | ドローコール | fps | 描画の処理(ms) |\n|---|---|---|---:|---:|---:|---:|";
  const body = rows.map((r) =>
    `| ${r.resolution}×${r.resolution} | ${r.shadows ? "あり" : "なし"} | ${r.water ? "あり" : "なし"} | ${r.triangles.toLocaleString("ja-JP")} | ${r.calls} | ${r.fps} | ${r.frameMs.toFixed(2)} |`,
  );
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
