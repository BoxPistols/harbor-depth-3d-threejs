// 岩・砂・サンゴの表面を描く、シェーダーの部品。模様は、画像（skins.ts）を3方向から貼って付ける。
// 画像にしておくと、遠くでは縮小した画像が使われるので、式で模様を描くより速く、ちらつかない

/** 白い砂。粒の明暗と、流れの作った細かい砂漣（波長およそ23cm）。nは、砂漣の傾きに合わせて傾ける */
export const WHITE_SAND = /* glsl */ `
uniform vec3 uSand, uSandShade;
vec3 whiteSand(vec2 p, float grain, inout vec3 n) {
  float phase = dot(p, vec2(0.45, 0.89)) * 27.0 + (vnoise(p * 0.9) - 0.5) * 9.0 + (vnoise(p * 0.23) - 0.5) * 21.0, seen = 1.0 - smoothstep(0.5, 1.5, fwidth(phase));
  n = normalize(n + vec3(0.45, 0.0, 0.89) * cos(phase) * 0.22 * seen);
  vec3 c = mix(uSandShade, uSand, 0.4 + 0.6 * grain) * (1.0 + 0.16 * sin(phase) * seen);
  // 近くでは、粒と、サンゴや貝のかけらが見える
  float close = 1.0 - smoothstep(0.004, 0.02, fwidth(p.x) + fwidth(p.y));
  c *= 1.0 + ((vnoise(p * 150.0) - 0.5) * 0.42 + (vnoise(p * 47.0) - 0.5) * 0.24) * close;
  return mix(c, uSandShade * 0.45, smoothstep(0.8, 0.88, vnoise(p * 31.0 + 9.0)) * close * 0.5);
}
`;

/** 3方向から貼って混ぜる。法線の傾きをbumpに入れ、xに高さ、yに色のむらを返す */
export const TRIPLANAR = /* glsl */ `
vec2 triplanar(sampler2D map, vec3 p, vec3 n, out vec3 bump) {
  // 斜めの面で模様が引き伸ばされて見えないよう、いちばん正面に近い向きをほとんどそのまま使う
  vec3 w = pow(abs(n), vec3(9.0));
  w /= w.x + w.y + w.z;
  vec4 a = texture2D(map, p.zy), b = texture2D(map, p.xz + 0.31), c = texture2D(map, p.xy + 0.67);
  bump = w.x * vec3(0.0, a.y - 0.5, a.x - 0.5) + w.y * vec3(b.x - 0.5, 0.0, b.y - 0.5) + w.z * vec3(c.x - 0.5, c.y - 0.5, 0.0);
  return w.x * a.zw + w.y * b.zw + w.z * c.zw;
}
// 高さの傾きで、法線を傾ける
vec3 bumped(vec3 n, vec3 bump, float strength) { return normalize(n - strength * (bump - n * dot(bump, n))); }
`;

/**
 * 海の中の岩。死んだサンゴや石灰岩の地に、短い藻と石灰藻、薄く広がるサンゴがまだらに付く。TRIPLANARの後に入れる。
 * broadは細かい凹凸を除いた面の向き、lifeは薄いサンゴの付く割合、nearは近さ（1が目の前）。rnに凹凸のある法線、grainに岩のむら（xが大きい、yが細かい）を返す
 */
export const REEF_ROCK = /* glsl */ `
uniform sampler2D uRockMap, uPolypMap;
uniform vec3 uRock, uAlgaeCoralline, uAlgaeBrown;
vec3 reefRock(vec3 wp, vec3 n, vec3 broad, float near, float life, out vec3 rn, out vec3 fine, out vec2 grain) {
  vec3 coarse, dots, unused;
  vec2 a = triplanar(uRockMap, wp / 2.9, broad, coarse), b = triplanar(uRockMap, wp / 0.7, broad, fine), d = triplanar(uPolypMap, wp / 0.35, broad, dots), wide = triplanar(uRockMap, wp / 5.3 + 0.4, broad, unused);
  grain = vec2(a.x, b.x);
  // くぼみと細かい穴は暗い。離れると、くり返しの柄に見えないよう、大きなむらだけを残す
  vec3 rock = uRock * mix(0.3, 1.1, mix(wide.x, a.x, 0.4 + 0.6 * near)) * mix(0.8, mix(0.25, 1.3, smoothstep(0.2, 0.75, b.x)), near);
  rock = mix(rock, uAlgaeBrown, smoothstep(0.4, 0.62, mix(wide.y, b.y, near)) * 0.55);
  rock = mix(rock, uAlgaeCoralline * (0.6 + 0.7 * b.x), smoothstep(0.5, 0.66, a.y) * mix(0.35, 0.75, near));
  vec3 crust = mix(mix(vec3(0.38, 0.25, 0.29), vec3(0.42, 0.37, 0.16), smoothstep(0.42, 0.47, wide.y)), vec3(0.48, 0.32, 0.18), smoothstep(0.55, 0.6, wide.y));
  float grown = smoothstep(0.5, 0.56, wide.x * 0.55 + a.y * 0.55) * life;
  rn = bumped(n, mix(coarse * 1.5 + fine * 0.6 * near, coarse + dots * near, grown), 1.8);
  return mix(rock, crust * (0.55 + 0.7 * d.x), grown * 0.85);
}
`;
