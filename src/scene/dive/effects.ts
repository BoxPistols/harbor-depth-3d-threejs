// 潜る画面の水そのもの：物の無い向きに見える水の色と、下から見上げた海面、漂う粒、吐く息の泡
import * as THREE from "three";
import { dive as COLOR } from "../../design/tokens";
import { OUTPUT, SHAFT_STEPS, colorUniform as c, diveMaterial, type DiveUniforms } from "./optics";

const BACKDROP_VERTEX = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  // 球はいつも目のまわりに置く（どれだけ泳いでも、水の果てには着かない）
  gl_Position = projectionMatrix * viewMatrix * vec4(position + cameraPosition, 1.0);
}`;

const BACKDROP_FRAGMENT = /* glsl */ `
varying vec3 vDir;

// 海面の高さ（大きなうねりと、小さなさざ波の重ね合わせ）
float swell(vec2 p) {
  float h = vnoise(p * 0.33 + vec2(uTime * 0.21, uTime * 0.13)) + 0.45 * vnoise(p * 0.87 - vec2(uTime * 0.31, uTime * 0.36));
  h += 0.2 * vnoise(p * 2.3 + vec2(uTime * 0.55, -uTime * 0.6));
#ifndef DIVE_LOW
  h += 0.085 * vnoise(p * 5.9 - vec2(uTime * 0.9, uTime * 0.7)) + 0.035 * vnoise(p * 13.0 + vec2(uTime * 1.3, -uTime * 1.1));
#endif
  return h;
}

void main() {
  vec3 v = normalize(vDir);
  float camDepth = max(-cameraPosition.y, 0.0);
  vec3 col;
  if (v.y > 0.002) {
    // 見上げた向き：視線が海面に当たる所まで進む
    float s = camDepth / v.y;
    vec2 p = cameraPosition.xz + v.xz * s;
    // 遠くの波は画素より細かくなるので、傾きを弱める
    float e = 0.06, calm = 1.0 / (1.0 + s * 0.05);
    float h0 = swell(p);
    vec2 slope = vec2(swell(p + vec2(e, 0.0)) - h0, swell(p + vec2(0.0, e)) - h0) / e * 0.4 * calm;
    // 水の側（下）を向いた、海面の法線
    vec3 n = normalize(vec3(slope.x, -1.0, slope.y));
    // 海面で下へ返る光。海面のすぐ下の水の色が映る
    vec3 mirror = inscatter(0.0, reflect(v, n), 60.0);
    // 水から空気へ出る光の向き。真上から約48度より外では出られず、全部が下へ返る（全反射）
    vec3 r = refract(v, n, 1.333);
    vec3 surf = mirror;
    if (dot(r, r) > 0.5) {
      vec3 sky = mix(uSkyHorizon, uSkyZenith, pow(max(r.y, 0.0), 0.6));
      float toSun = max(dot(r, uSunDir), 0.0);
      vec3 above = sky * 1.15 + uSunColor * (pow(toSun, 900.0) * 30.0 + pow(toSun, 40.0) * 1.1);
      // 境目に近いほど、空気の側から入る光は減る
      float fresnel = 0.02 + 0.98 * pow(1.0 - max(r.y, 0.0), 5.0);
      surf = mix(above, mirror, fresnel);
    }
    col = surf * exp(-uC * s) + inscatter(camDepth, v, s) + shafts(v, s);
  } else {
    // 水平より下：どこまでも水が続く
    col = inscatter(camDepth, v, 200.0) + shafts(v, 200.0);
  }
  gl_FragColor = vec4(max(col, 0.0), 1.0);
  ${OUTPUT}
}`;

/** 物の無い向きに見える水。目のまわりの球の内側に、水の色と、見上げた海面を描く */
export function makeBackdrop(u: DiveUniforms, low: boolean): THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> {
  const material = diveMaterial(u, {
    low,
    shafts: low ? SHAFT_STEPS.backdropLow : SHAFT_STEPS.backdrop,
    vertexShader: BACKDROP_VERTEX,
    fragmentShader: BACKDROP_FRAGMENT,
    defines: { DIVE_SHAFT_JITTER: 1 },
    side: THREE.BackSide,
    depthTest: false,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(60, 24, 16), material);
  mesh.frustumCulled = false;
  // いちばん先に描いて、後から描く物を上に重ねる
  mesh.renderOrder = -10;
  return mesh;
}

/** 漂う粒を置く箱の一辺（m）。目のまわりで繰り返す */
const SNOW_BOX = 16;

/** 頂点シェーダーで光を求めるときに使うuniform（共通の式はフラグメントシェーダーにだけ入る） */
const VERTEX_LIGHT = /* glsl */ `
uniform float uTime, uPixels;
uniform vec3 uSunColor, uSkyHorizon, uSkyZenith, uKd, uC;`;

const SNOW_VERTEX = /* glsl */ `
attribute float aSize;
${VERTEX_LIGHT}
varying float vAlpha;
varying vec3 vLight;
void main() {
  // 粒はゆっくり流れ、沈む。箱の外へ出たら反対側から入り直すので、目のまわりにいつも同じ数がある
  vec3 drift = vec3(0.045, -0.012, 0.03) * uTime + 0.12 * sin(uTime * 0.31 + position.yzx * 47.0);
  vec3 p = mod(position * ${SNOW_BOX.toFixed(1)} + drift - cameraPosition, ${SNOW_BOX.toFixed(1)}) - ${(SNOW_BOX / 2).toFixed(1)} + cameraPosition;
  vec4 mv = viewMatrix * vec4(p, 1.0);
  float dist = max(-mv.z, 0.05);
  gl_Position = projectionMatrix * mv;
  float px = aSize * uPixels / dist;
  gl_PointSize = max(px, 1.5);
  // 1画素より小さい粒は、大きさの代わりに薄さで表す。目のすぐ前と、箱の端では消す
  vAlpha = min(px / 1.5, 1.0) * smoothstep(0.3, 1.1, dist) * (1.0 - smoothstep(${(SNOW_BOX * 0.32).toFixed(1)}, ${(SNOW_BOX * 0.5).toFixed(1)}, dist)) * step(p.y, -0.05);
  float depth = max(-p.y, 0.0);
  vLight = (uSunColor * 1.6 + mix(uSkyHorizon, uSkyZenith, 0.5) * 0.5) * exp(-uKd * depth - uC * dist);
}`;

const SNOW_FRAGMENT = /* glsl */ `
uniform vec3 uParticle;
varying float vAlpha;
varying vec3 vLight;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  float a = (1.0 - smoothstep(0.35, 1.0, r)) * vAlpha;
  if (a < 0.004) discard;
  gl_FragColor = vec4(uParticle * vLight * 0.5, a);
  ${OUTPUT}
}`;

/** 漂う粒（プランクトンや、沈んでいく有機物）。奥行きと水の流れが分かる */
export class Snow {
  readonly points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;

  constructor(u: DiveUniforms, low: boolean) {
    const count = low ? 500 : 1500;
    const pos = new Float32Array(count * 3), size = new Float32Array(count);
    // 位置は箱の中の割合（0〜1）。同じ並びになるよう、決まった乱数の列を使う
    let seed = 20261206;
    const next = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) | 0) >>> 0) / 4294967296;
    for (let i = 0; i < count; i++) {
      pos[i * 3] = next(); pos[i * 3 + 1] = next(); pos[i * 3 + 2] = next();
      // 細かい粒が大半で、大きな粒はまれ（m）
      size[i] = 0.004 + 0.02 * next() ** 3;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("aSize", new THREE.BufferAttribute(size, 1));
    const material = diveMaterial(u, {
      low,
      shafts: 0,
      vertexShader: SNOW_VERTEX,
      fragmentShader: SNOW_FRAGMENT,
      uniforms: { uParticle: c(COLOR.particle), uPixels: { value: 600 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(geo, material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
  }

  /** 1mの物が、距離1mで何画素に見えるか（画面の高さと画角で決まる） */
  setPixels(v: number) { this.points.material.uniforms.uPixels.value = v; }

  dispose() {
    this.points.geometry.dispose();
    this.points.material.dispose();
  }
}

const BUBBLE_MAX = 96;
/** 息を吐く間隔（秒）と、吐いている時間（秒） */
const BREATH_EVERY = 4.6;
const BREATH_OUT = 1.3;
/** 泡が上る速さ（m/秒）。大きい泡ほど速い */
const BUBBLE_RISE = 0.42;

const BUBBLE_VERTEX = /* glsl */ `
attribute float aSize;
${VERTEX_LIGHT}
varying float vAlpha;
varying vec3 vLight;
void main() {
  vec4 mv = viewMatrix * vec4(position, 1.0);
  float dist = max(-mv.z, 0.05);
  gl_Position = projectionMatrix * mv;
  float px = aSize * uPixels / dist;
  gl_PointSize = clamp(px, 0.0, 90.0);
  // 目のすぐ前で大きく見える泡は、視野をふさがないよう薄くする
  vAlpha = step(0.0005, aSize) * smoothstep(0.12, 0.35, dist) * (1.0 - smoothstep(36.0, 90.0, px)) * step(position.y, -0.02);
  vLight = (uSunColor * 1.2 + mix(uSkyHorizon, uSkyZenith, 0.5)) * exp(-uKd * max(-position.y, 0.0) - uC * dist);
}`;

const BUBBLE_FRAGMENT = /* glsl */ `
uniform vec3 uBubble;
varying float vAlpha;
varying vec3 vLight;
void main() {
  vec2 q = (gl_PointCoord - 0.5) * 2.0;
  float r = length(q);
  if (r > 1.0) discard;
  // 泡は空気の球。上の面に海面の明るさが映り、下は暗く、縁は細く光る。中は向こうが透ける
  float ball = sqrt(max(1.0 - r * r, 0.0));
  float top = smoothstep(-0.1, 0.9, -q.y) * (1.0 - ball * 0.75);
  float rim = smoothstep(0.8, 0.97, r) * (1.0 - smoothstep(0.97, 1.0, r));
  float a = (0.03 + 0.5 * top + 0.22 * rim) * vAlpha;
  gl_FragColor = vec4(uBubble * vLight, a);
  ${OUTPUT}
}`;

/** 吐く息の泡。数秒おきに口元から出て、揺れながら海面へ上る */
export class Bubbles {
  readonly points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private pos = new Float32Array(BUBBLE_MAX * 3);
  private size = new Float32Array(BUBBLE_MAX);
  private vel = new Float32Array(BUBBLE_MAX * 3);
  private phase = new Float32Array(BUBBLE_MAX);
  private next = 0;
  private breath = BREATH_EVERY - 1.2;
  private owed = 0;
  private seed = 7;

  constructor(u: DiveUniforms, low: boolean) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute("aSize", new THREE.BufferAttribute(this.size, 1));
    const material = diveMaterial(u, {
      low,
      shafts: 0,
      vertexShader: BUBBLE_VERTEX,
      fragmentShader: BUBBLE_FRAGMENT,
      uniforms: { uBubble: c(COLOR.bubble), uPixels: { value: 600 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(geo, material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 6;
  }

  private rand() { return ((this.seed = (Math.imul(this.seed, 1664525) + 1013904223) | 0) >>> 0) / 4294967296; }

  setPixels(v: number) { this.points.material.uniforms.uPixels.value = v; }

  /** 泡をすべて消し、次の息までの時間を戻す（潜るポイントを変えたとき） */
  reset() {
    this.size.fill(0);
    this.breath = BREATH_EVERY - 1.2;
    this.owed = 0;
  }

  /** dt秒だけ進める。mouthは口元の位置、rightは右を向く単位ベクトル、tは経った時間（揺れに使う） */
  update(dt: number, t: number, mouth: THREE.Vector3, right: { x: number; z: number }) {
    this.breath += dt;
    if (this.breath > BREATH_EVERY) this.breath -= BREATH_EVERY;
    if (this.breath < BREATH_OUT) {
      // 吐いている間は、1秒に26個ほど出す
      this.owed += dt * 26;
      while (this.owed >= 1) {
        this.owed -= 1;
        const i = this.next;
        this.next = (this.next + 1) % BUBBLE_MAX;
        // 排気は口の左右から出るので、泡は視野の両端を上っていく
        const side = (this.rand() < 0.5 ? -1 : 1) * (0.17 + 0.06 * this.rand());
        this.pos[i * 3] = mouth.x + right.x * side + (this.rand() - 0.5) * 0.05;
        this.pos[i * 3 + 1] = mouth.y + (this.rand() - 0.5) * 0.08;
        this.pos[i * 3 + 2] = mouth.z + right.z * side + (this.rand() - 0.5) * 0.05;
        // 細かい泡が大半で、大きな泡はまれ（直径、m）
        const big = this.rand() ** 4;
        this.size[i] = 0.005 + 0.03 * big;
        this.vel[i * 3] = right.x * side * 0.5 + (this.rand() - 0.5) * 0.1;
        this.vel[i * 3 + 1] = BUBBLE_RISE * (0.7 + 0.9 * big);
        this.vel[i * 3 + 2] = right.z * side * 0.5 + (this.rand() - 0.5) * 0.1;
        this.phase[i] = this.rand() * 6.283;
      }
    }
    for (let i = 0; i < BUBBLE_MAX; i++) {
      if (this.size[i] === 0) continue;
      const wobble = 0.1 * Math.sin(t * 5.3 + this.phase[i]);
      this.pos[i * 3] += (this.vel[i * 3] + wobble) * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += (this.vel[i * 3 + 2] + 0.1 * Math.cos(t * 4.7 + this.phase[i])) * dt;
      // 横への勢いは水の抵抗ですぐ無くなる。浅くなるほど水圧が下がり、泡は少しずつふくらむ
      const drag = Math.exp(-dt * 1.8);
      this.vel[i * 3] *= drag;
      this.vel[i * 3 + 2] *= drag;
      this.size[i] *= 1 + dt * 0.04;
      if (this.pos[i * 3 + 1] > -0.02) this.size[i] = 0;
    }
    const geo = this.points.geometry;
    geo.attributes.position.needsUpdate = true;
    geo.attributes.aSize.needsUpdate = true;
  }

  dispose() {
    this.points.geometry.dispose();
    this.points.material.dispose();
  }
}
