// ---- ノイズ（段階3） ----
// 1) hash21：格子の点の座標から、0〜1の乱数を1つ作る（同じ座標なら毎回同じ値）
float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

// 2) value noise：格子の4隅の乱数を、なめらかな曲線（3t^2-2t^3）で補間する。値は0〜1
float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

// 3) simplex noise：格子の点に「勾配（向き）」を持たせる。value noiseより格子の筋が目立たない。値はおよそ-1〜1
// Ian McEwan, Ashima Arts の webgl-noise（MIT License）
// https://github.com/ashima/webgl-noise
vec3 permute(vec3 x) { return mod(((x * 34.0) + 1.0) * x, 289.0); }
float snoise(vec2 v) {
  const vec4 C = vec4(0.211324865405187, 0.366025403784439, -0.577350269189626, 0.024390243902439);
  vec2 i = floor(v + dot(v, C.yy));
  vec2 x0 = v - i + dot(i, C.xx);
  vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
  vec4 x12 = x0.xyxy + C.xxzz;
  x12.xy -= i1;
  i = mod(i, 289.0);
  vec3 p = permute(permute(i.y + vec3(0.0, i1.y, 1.0)) + i.x + vec3(0.0, i1.x, 1.0));
  vec3 m = max(0.5 - vec3(dot(x0, x0), dot(x12.xy, x12.xy), dot(x12.zw, x12.zw)), 0.0);
  m = m * m;
  m = m * m;
  vec3 x = 2.0 * fract(p * C.www) - 1.0;
  vec3 h = abs(x) - 0.5;
  vec3 ox = floor(x + 0.5);
  vec3 a0 = x - ox;
  m *= 1.79284291400159 - 0.85373472095314 * (a0 * a0 + h * h);
  vec3 g;
  g.x = a0.x * x0.x + h.x * x0.y;
  g.yz = a0.yz * x12.xz + h.yz * x12.yw;
  return 130.0 * dot(m, g);
}

// 4) fBm：周波数を2倍、振幅を半分にしながら simplex noise を重ねる。細かいさざ波はこれで作る
float fbm(vec2 p, float octaves) {
  float sum = 0.0;
  float amp = 0.5;
  // 回して重ねると、同じ向きの筋がそろって見えるのを防げる
  mat2 rot = mat2(0.8, -0.6, 0.6, 0.8);
  for (int i = 0; i < 8; i++) {
    if (float(i) >= octaves) break;
    sum += amp * snoise(p);
    p = rot * p * 2.0 + vec2(17.0, 9.0);
    amp *= 0.5;
  }
  return sum;
}
