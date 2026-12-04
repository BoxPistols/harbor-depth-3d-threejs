// ---- 光（段階5〜7） ----
// 空の色：見上げるほど天頂の色、水平に近いほど地平線の色
vec3 skyColor(vec3 dir, vec3 horizon, vec3 zenith) {
  return mix(horizon, zenith, pow(clamp(dir.y, 0.0, 1.0), 0.5));
}

// フレネル（Schlickの近似）：真上から見ると水の中が見え、斜めから見るほど空を映す。水の f0 は約0.02
float fresnelSchlick(float cosTheta, float f0) {
  return f0 + (1.0 - f0) * pow(1.0 - clamp(cosTheta, 0.0, 1.0), 5.0);
}

// ブリン・フォンの照り返し：視線と光のちょうど間の向き（ハーフベクトル）が法線にそろうほど明るい
float blinnPhong(vec3 n, vec3 v, vec3 l, float shininess) {
  return pow(max(dot(n, normalize(l + v)), 0.0), shininess);
}

// 太陽の向き：仰角（度）と方位（度）から
vec3 sunDirection(float elevationDeg, float azimuthDeg) {
  float e = radians(elevationDeg), a = radians(azimuthDeg);
  return normalize(vec3(cos(e) * sin(a), sin(e), cos(e) * cos(a)));
}
