// 潜る画面の水そのもの：物の無い向きに見える水の色と、下から見上げた海面、漂う粒、吐く息の泡
import * as THREE from "three";
import { dive as COLOR } from "../../design/tokens";
import { randoms } from "./noise";
import { OUTPUT, colorUniform as c, diveMaterial, type Optics } from "./optics";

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
  vec3 v = normalize(vDir), col;
  // 仕上げで、ずらした跡をまわりと平均して消してよいか（0なら消す、1なら残す）。真上に近い海面の細かい波は、ぼかさずに残す
  float keep = 1.0;
#ifndef DIVE_LOW
  keep = smoothstep(0.12, 0.4, v.y);
#endif
  if (v.y > 0.002) {
    // 見上げた向き：視線が海面に当たる所まで進む
    float s = max(-cameraPosition.y, 0.0) / v.y;
    vec3 p = cameraPosition + v * s;
    // 遠くの波は画素より細かくなるので、傾きを弱める
    float e = 0.06, calm = 1.0 / (1.0 + s * 0.05);
    float h0 = swell(p.xz);
    vec2 slope = vec2(swell(p.xz + vec2(e, 0.0)) - h0, swell(p.xz + vec2(0.0, e)) - h0) / e * 0.4 * calm * uChop;
    // 水の側（下）を向いた、海面の法線
    vec3 n = normalize(vec3(slope.x, -1.0, slope.y));
    // 海面で下へ返る光。海面のすぐ下の水の色が映る
    vec3 surf = mirrorLight(p, reflect(v, n));
    // 水から空気へ出る光の向き。真上から約48度より外では出られず、全部が下へ返る（全反射）
    vec3 r = refract(v, n, 1.333);
    // 境目に近いほど、空気の側から入る光は減る
    if (dot(r, r) > 0.5) surf = mix(aboveLight(p, r), surf, 0.02 + 0.98 * pow(1.0 - max(r.y, 0.0), 5.0));
    col = surf * exp(-uC * s) + waterLight(v, s);
  } else {
    // 水平より下：どこまでも水が続く
    col = waterLight(v, 200.0);
  }
  gl_FragColor = vec4(max(col, 0.0), keep);
  ${OUTPUT}
}`;

/** 物の無い向きに見える水。目のまわりの球の内側に、水の色と、見上げた海面を描く */
export function makeBackdrop(o: Optics): THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> {
  const material = diveMaterial(o, {
    backdrop: true,
    vertexShader: BACKDROP_VERTEX,
    fragmentShader: BACKDROP_FRAGMENT,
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

/** 粒と泡は、後ろの色に光を足して描く。仕上げで水と一緒にならすと薄くなるので、その画素には「残す」印（a）も付ける */
const ADD_LIGHT = /* glsl */ `
  gl_FragColor = vec4(gl_FragColor.rgb * a, min(a * 6.0, 1.0));`;
const ADD_BLEND = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor } as const;

/** 漂う粒を置く箱の一辺（m）。目のまわりで繰り返す */
const SNOW_BOX = 16;

const SNOW_VERTEX = /* glsl */ `
attribute float aSize;
uniform float uPixels;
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
  vLight = (uSunColor * 1.6 * sunOpen(p) * downwelling(-p.y) + ambientLight(p, vec3(0.0, 1.0, 0.0))) * exp(-uC * dist);
}`;

const SNOW_FRAGMENT = /* glsl */ `
uniform vec3 uParticle;
varying float vAlpha;
varying vec3 vLight;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  float a = (1.0 - smoothstep(0.35, 1.0, r)) * vAlpha;
  if (a < 0.004) discard;
  gl_FragColor = vec4(uParticle * vLight * 0.5, 1.0);
  ${OUTPUT}
  ${ADD_LIGHT}
}`;

/** 漂う粒（プランクトンや、沈んでいく有機物）。奥行きと水の流れが分かる */
export class Snow {
  readonly points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;

  constructor(o: Optics) {
    const count = o.tier === "low" ? 500 : 1500;
    const pos = new Float32Array(count * 3), size = new Float32Array(count);
    // 位置は箱の中の割合（0〜1）。同じ並びになるよう、決まった乱数の列を使う
    const next = randoms(20261206);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = next(); pos[i * 3 + 1] = next(); pos[i * 3 + 2] = next();
      // 細かい粒が大半で、大きな粒はまれ（m）
      size[i] = 0.004 + 0.02 * next() ** 3;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("aSize", new THREE.BufferAttribute(size, 1));
    const material = diveMaterial(o, {
      vertexShader: SNOW_VERTEX,
      fragmentShader: SNOW_FRAGMENT,
      uniforms: { uParticle: c(COLOR.particle), uPixels: { value: 600 } },
      ...ADD_BLEND,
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
export const BREATH_OUT = 1.3;
/** 泡が上る速さ（m/秒）。大きい泡ほど速い */
const BUBBLE_RISE = 0.42;

const BUBBLE_VERTEX = /* glsl */ `
attribute float aSize;
uniform float uPixels;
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
  vLight = (uSunColor * 1.2 * sunOpen(position) * downwelling(-position.y) + ambientLight(position, vec3(0.0, 1.0, 0.0)) * 1.3) * exp(-uC * dist);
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
  gl_FragColor = vec4(uBubble * vLight, 1.0);
  ${OUTPUT}
  ${ADD_LIGHT}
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
  private rand = randoms(7);

  constructor(o: Optics) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute("aSize", new THREE.BufferAttribute(this.size, 1));
    const material = diveMaterial(o, {
      vertexShader: BUBBLE_VERTEX,
      fragmentShader: BUBBLE_FRAGMENT,
      uniforms: { uBubble: c(COLOR.bubble), uPixels: { value: 600 } },
      ...ADD_BLEND,
    });
    this.points = new THREE.Points(geo, material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 6;
  }

  setPixels(v: number) { this.points.material.uniforms.uPixels.value = v; }

  /** 泡をすべて消し、次の息までの時間を戻す（潜るポイントを変えたとき） */
  reset() {
    this.size.fill(0);
    this.breath = BREATH_EVERY - 1.2;
    this.owed = 0;
  }

  /** dt秒だけ進める。mouthは口元の位置、rightは右を向く単位ベクトル、tは経った時間（揺れに使う）。息を吐き始めたらtrueを返す */
  update(dt: number, t: number, mouth: THREE.Vector3, right: { x: number; z: number }) {
    this.breath += dt;
    const began = this.breath > BREATH_EVERY;
    if (began) this.breath -= BREATH_EVERY;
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
    return began;
  }

  dispose() {
    this.points.geometry.dispose();
    this.points.material.dispose();
  }
}
