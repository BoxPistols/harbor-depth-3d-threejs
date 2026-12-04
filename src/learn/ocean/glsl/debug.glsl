// ---- 確かめるための表示 ----
// シェーダーの途中の値は console.log できないので、色にして見る
// uDebug: 0 通常 / 1 法線（n * 0.5 + 0.5：真上を向くと黄緑 (0.5, 1, 0.5)。x向きに傾くと赤、z向きに傾くと青が強くなる）/ 2 高さ（白いほど高い）
uniform float uDebug;
vec4 debugView(vec3 col, vec3 n, float h, float hRange) {
  if (uDebug > 1.5) return vec4(vec3(clamp(h / hRange * 0.5 + 0.5, 0.0, 1.0)), 1.0);
  if (uDebug > 0.5) return vec4(n * 0.5 + 0.5, 1.0);
  return vec4(col, 1.0);
}
