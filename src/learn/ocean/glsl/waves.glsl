// ---- 波（段階4〜7） ----
// uWaves[i] = (向きx, 向きz, 波長, 振幅)。同じ値を TS の waves.ts でも使い、Vitest で式を確かめる
#define WAVE_COUNT 4
uniform vec4 uWaves[WAVE_COUNT];
uniform float uAmpScale;

const float TAU = 6.28318530718;
const float GRAVITY = 9.8;

// 深い海の分散の関係：波長が長い波ほど速く進む（ω = √(g k)）
float waveOmega(float k) { return sqrt(GRAVITY * k); }

// sin波の高さ h(x, z) = Σ A sin(k (D・xz) - ω t)
float sineHeight(vec2 xz, float t) {
  float h = 0.0;
  for (int i = 0; i < WAVE_COUNT; i++) {
    vec2 D = normalize(uWaves[i].xy);
    float k = TAU / uWaves[i].z;
    float A = uWaves[i].w * uAmpScale;
    h += A * sin(k * dot(D, xz) - waveOmega(k) * t);
  }
  return h;
}

// 解析的微分：sin を微分すると cos。傾き (∂h/∂x, ∂h/∂z) をそのまま書く
vec2 sineSlope(vec2 xz, float t) {
  vec2 s = vec2(0.0);
  for (int i = 0; i < WAVE_COUNT; i++) {
    vec2 D = normalize(uWaves[i].xy);
    float k = TAU / uWaves[i].z;
    float A = uWaves[i].w * uAmpScale;
    s += A * k * D * cos(k * dot(D, xz) - waveOmega(k) * t);
  }
  return s;
}

// Gerstner波：点を上下だけでなく、波の進む向きにも動かす。steep(0〜1)で頂の尖り具合を決める。
// Q = steep / (k A N) にすると、Q k A N = steep ≦ 1 になり、波が裏返らない（GPU Gems 1 第1章）
// pos は元の位置から、nrm は (0, 1, 0) から積み上げる
void gerstnerWaves(vec2 xz, float t, float steep, out vec3 pos, out vec3 nrm) {
  pos = vec3(xz.x, 0.0, xz.y);
  nrm = vec3(0.0, 1.0, 0.0);
  for (int i = 0; i < WAVE_COUNT; i++) {
    vec2 D = normalize(uWaves[i].xy);
    float k = TAU / uWaves[i].z;
    float A = uWaves[i].w * uAmpScale;
    float Q = steep / (k * A * float(WAVE_COUNT));
    float f = k * dot(D, xz) - waveOmega(k) * t;
    float c = cos(f), s = sin(f);
    pos.x += Q * A * D.x * c;
    pos.y += A * s;
    pos.z += Q * A * D.y * c;
    nrm.x -= D.x * k * A * c;
    nrm.y -= Q * k * A * s;
    nrm.z -= D.y * k * A * c;
  }
  nrm = normalize(nrm);
}
