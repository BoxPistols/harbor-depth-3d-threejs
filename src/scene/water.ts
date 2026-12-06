// 第5章 GLSL：水面をShaderMaterialで描く。
// 第6章 水中：標準のマテリアルにonBeforeCompileで処理を差し込み、光の揺らぎと深さによる色の吸収を足す。
// 水中の質感として、漂う粒（マリンスノー）と差し込む光の筋も、ここで作る
import * as THREE from "three";
import { MAX_DEPTH, SIZE } from "./depth";

/** 海底と水面で共有するuniform。値を書き換えると、シェーダーを作り直さずに表示が変わる */
export interface WaterUniforms {
  uTime: THREE.IUniform<number>;
  uCaustics: THREE.IUniform<number>;
  uDim: THREE.IUniform<number>;
  uMaxY: THREE.IUniform<number>;
}

export function makeWaterUniforms(): WaterUniforms {
  return { uTime: { value: 0 }, uCaustics: { value: 1 }, uDim: { value: 1 }, uMaxY: { value: -1.56 } };
}

/**
 * MeshStandardMaterialの計算が終わった後に、水中の表現を足す。
 * 光や影の計算は標準のものをそのまま使えるのが、ShaderMaterialで全部書くより良い点。
 * contoursをfalseにすると等深線を引かない（測っていない、周りの地形に使う）
 */
export function patchUnderwater(material: THREE.MeshStandardMaterial, u: WaterUniforms, contours = true) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWorld;")
      .replace("#include <project_vertex>", "#include <project_vertex>\nvWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWorld;\nuniform float uTime, uCaustics, uDim, uMaxY;")
      .replace(
        "#include <dithering_fragment>",
        `#include <dithering_fragment>
        if (vWorld.y < 0.0) {
          float d = clamp(vWorld.y / uMaxY, 0.0, 1.0);
          // 等深線：2mごとに細い線、10mごとに太い線（海図の表し方）。画面上の太さを一定にするためfwidthで幅を決める
          float dm = vWorld.y / uMaxY * ${MAX_DEPTH.toFixed(1)};
          float minor = 1.0 - smoothstep(0.0, fwidth(dm / 2.0) * 1.2, abs(fract(dm / 2.0 - 0.5) - 0.5));
          float major = 1.0 - smoothstep(0.0, fwidth(dm / 10.0) * 1.8, abs(fract(dm / 10.0 - 0.5) - 0.5));
          ${contours ? "gl_FragColor.rgb = mix(gl_FragColor.rgb, gl_FragColor.rgb * 0.45, max(minor * 0.35, major * 0.7));" : ""}
          vec2 p = vWorld.xz * 4.5; float c = 0.0;
          for (int i = 0; i < 3; i++) {
            p += vec2(sin(p.y * 1.7 + uTime * 0.7), cos(p.x * 1.3 - uTime * 0.6)) * 0.55;
            c += abs(sin(p.x) * cos(p.y));
          }
          c = pow(1.0 - clamp(c / 3.0, 0.0, 1.0), 5.0) * 0.45 * (1.0 - d * 0.8);
          gl_FragColor.rgb += vec3(0.8, 0.95, 1.0) * c * uCaustics;
          // 水は赤い光ほど早く吸う。深いほど赤→緑→青の順に色が抜け、青緑に沈む
          gl_FragColor.rgb *= exp(-vec3(2.2, 0.9, 0.55) * d * uDim);
          gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.03, 0.2, 0.27), d * 0.35 * uDim);
        }`,
      );
  };
  // 同じ差し込みをしたマテリアルどうしで、作ったシェーダーを使い回す目印
  material.customProgramCacheKey = () => (contours ? "underwater-v3" : "underwater-v3-plain");
}

/** 水面を広げるときの範囲（3Dの単位）。中心、薄くならない範囲の半分の大きさ、端を消していく幅、全体の大きさ */
export interface WaterExtent { center: THREE.Vector2; half: THREE.Vector2; fade: number; size: THREE.Vector2 }

/**
 * 波打つ水面。法線は画素ごとに座標の傾き（dFdx・dFdy）から作る。
 * extentを渡すと、その範囲まで広げ、端を背景へ薄く消す（周りの地形を描くとき）
 */
export function makeWaterSurface(u: WaterUniforms, extent?: WaterExtent): THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial> {
  // 広げたときも、波の形が出る細かさ（1マス0.25前後）を保つ
  const geo = extent
    ? new THREE.PlaneGeometry(extent.size.x, extent.size.y, Math.round(extent.size.x / 0.25), Math.round(extent.size.y / 0.25))
      .rotateX(-Math.PI / 2).translate(extent.center.x, 0, extent.center.y)
    : new THREE.PlaneGeometry(SIZE, SIZE, 120, 120).rotateX(-Math.PI / 2);
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: u.uTime, uSun: { value: new THREE.Vector3(-0.5, 0.8, 0.3).normalize() },
      // 端を消す範囲。uFadeが0なら消さない
      uBox: { value: new THREE.Vector4(extent?.center.x ?? 0, extent?.center.y ?? 0, extent?.half.x ?? 0, extent?.half.y ?? 0) },
      uFade: { value: extent?.fade ?? 0 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime, uFade;
      varying vec3 vW;
      void main() {
        vec3 p = position;
        p.y += sin(p.x * 3.1 + uTime * 1.1) * 0.012 + sin(p.z * 4.3 - uTime * 0.8) * 0.01;
        // 広い水面では、向きの違う波を足す（2つの波だけだと、遠くまでまっすぐな縞に見える）
        if (uFade > 0.0) p.y += sin(dot(p.xz, vec2(1.7, 2.3)) + uTime * 0.9) * 0.009 + sin(dot(p.xz, vec2(-2.9, 1.1)) - uTime * 0.7) * 0.008;
        vec4 w = modelMatrix * vec4(p, 1.0);
        vW = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uSun;
      uniform vec4 uBox;
      uniform float uFade;
      varying vec3 vW;
      void main() {
        vec3 n = normalize(cross(dFdx(vW), dFdy(vW)));
        if (n.y < 0.0) n = -n;
        vec3 v = normalize(cameraPosition - vW);
        float fresnel = pow(1.0 - abs(dot(n, v)), 3.0);
        float spec = pow(max(dot(n, normalize(uSun + v)), 0.0), 160.0);
        vec3 col = mix(vec3(0.07, 0.4, 0.5), vec3(0.85, 0.93, 0.95), fresnel) + spec;
        float alpha = cameraPosition.y < 0.0 ? 0.5 : mix(0.08, 0.6, fresnel);
        // 角を丸めた四角の外側へ向けて薄くする（周りの地形と同じ形）
        float edge = uFade > 0.0 ? 1.0 - smoothstep(0.0, 1.0, length(max(abs(vW.xz - uBox.xy) - uBox.zw, 0.0)) / uFade) : 1.0;
        gl_FragColor = vec4(col, alpha * edge);
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 1; // 透明な物は、不透明な海底の後に描く
  return mesh;
}

/** 再現できる乱数（毎回同じ配置にして、見た目の比較やテストをしやすくする） */
function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 粒と光の筋の濃さ。カメラが水中に入ったら濃くする（SeabedSceneが毎フレーム書き換える） */
export interface FxUniforms { uAlpha: THREE.IUniform<number> }

/**
 * 漂う粒（マリンスノー）。位置はGPUで時間から計算するので、CPUで毎フレーム動かさない。
 * position.y には「水柱のどこにいるか」の位相（0〜1）を入れ、シェーダーで深さに直す
 */
export function makeMarineSnow(u: WaterUniforms, count = 1600): THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial> & { userData: FxUniforms } {
  const rand = seeded(7);
  const pos = new Float32Array(count * 3), seed = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    pos[i * 3] = (rand() - 0.5) * SIZE;
    pos[i * 3 + 1] = rand();
    pos[i * 3 + 2] = (rand() - 0.5) * SIZE;
    seed[i] = rand();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("aSeed", new THREE.BufferAttribute(seed, 1));
  const fx: FxUniforms = { uAlpha: { value: 0.35 } };
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uTime: u.uTime, uMaxY: u.uMaxY, uAlpha: fx.uAlpha, uPixel: { value: 1 } },
    vertexShader: /* glsl */ `
      uniform float uTime, uMaxY, uPixel;
      attribute float aSeed;
      varying float vA;
      void main() {
        vec3 p = position;
        // ゆっくり沈み、底まで行ったら水面近くへ戻る（fractで繰り返す）
        float fall = fract(p.y + uTime * (0.006 + aSeed * 0.01));
        p.y = mix(-0.03, uMaxY, fall);
        p.x += sin(uTime * 0.3 + aSeed * 40.0) * 0.06;
        p.z += cos(uTime * 0.25 + aSeed * 30.0) * 0.06;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = uPixel * (0.6 + aSeed) * 5.0 / max(0.5, -mv.z);
        vA = smoothstep(0.0, 0.08, fall) * (1.0 - smoothstep(0.85, 1.0, fall));
      }`,
    fragmentShader: /* glsl */ `
      uniform float uAlpha;
      varying float vA;
      void main() {
        float r = length(gl_PointCoord - 0.5);
        if (r > 0.5) discard;
        gl_FragColor = vec4(0.86, 0.95, 1.0, (1.0 - r * 2.0) * vA * uAlpha);
      }`,
  });
  const points = new THREE.Points(geo, mat) as THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial> & { userData: FxUniforms };
  points.userData = fx;
  // 位置はシェーダーで動かすので、CPU側の範囲で画面外と判定させない
  points.frustumCulled = false;
  points.renderOrder = 2;
  return points;
}

/**
 * 水面から差し込む光の筋（ゴッドレイ）。縦長の四角を何本か置き、いつもカメラの方へ向ける（Y軸まわりのビルボード）。
 * 太陽の向きに合わせて斜めに伸ばし、加算合成で重ねる。物理的な計算ではなく、水中らしさを伝える演出
 */
export function makeLightRays(
  u: WaterUniforms, count = 16, isOpenWater: (x: number, z: number) => boolean = () => true,
): THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> & { userData: FxUniforms } {
  const rand = seeded(11);
  const center: number[] = [], corner: number[] = [], seed: number[] = [], index: number[] = [];
  for (let i = 0; i < count; i++) {
    // 岸壁や陸のそばに置くと、壁に筋が映って不自然なので、開けた水の上だけに置く
    let cx = 0, cz = 0;
    for (let tries = 0; tries < 40; tries++) {
      cx = (rand() - 0.5) * SIZE * 0.8; cz = (rand() - 0.5) * SIZE * 0.8;
      if (isOpenWater(cx, cz)) break;
    }
    const s = rand();
    const base = i * 4;
    for (const [x, y] of [[-0.5, 0], [0.5, 0], [-0.5, 1], [0.5, 1]]) {
      center.push(cx, -0.02, cz);
      corner.push(x, y);
      seed.push(s);
    }
    index.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(center, 3));
  geo.setAttribute("aCorner", new THREE.Float32BufferAttribute(corner, 2));
  geo.setAttribute("aSeed", new THREE.Float32BufferAttribute(seed, 1));
  geo.setIndex(index);
  const fx: FxUniforms = { uAlpha: { value: 0.16 } };
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: { uTime: u.uTime, uMaxY: u.uMaxY, uAlpha: fx.uAlpha, uSlant: { value: new THREE.Vector2(0.45, -0.22) } },
    vertexShader: /* glsl */ `
      uniform float uMaxY;
      uniform vec2 uSlant;
      attribute vec2 aCorner;
      attribute float aSeed;
      varying vec2 vUv;
      varying float vSeed;
      void main() {
        vec3 c = position;
        vec3 toCam = cameraPosition - c; toCam.y = 0.0;
        vec3 side = normalize(cross(vec3(0.0, 1.0, 0.0), normalize(toCam + vec3(1e-4, 0.0, 0.0))));
        float len = -uMaxY * 1.1;
        float down = aCorner.y * len;
        float width = (0.18 + aSeed * 0.3) * (1.0 + aCorner.y * 0.9);
        vec3 p = c + side * aCorner.x * width + vec3(uSlant.x * down, -down, uSlant.y * down);
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        vUv = aCorner;
        vSeed = aSeed;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime, uAlpha;
      varying vec2 vUv;
      varying float vSeed;
      void main() {
        float edge = 1.0 - abs(vUv.x) * 2.0;
        edge *= edge;
        float fade = 1.0 - vUv.y;
        fade *= fade * smoothstep(0.0, 0.06, vUv.y);
        // 水面の揺れで、筋がゆっくり明滅する
        float flick = 0.55 + 0.45 * sin(uTime * (0.5 + vSeed) + vSeed * 20.0);
        gl_FragColor = vec4(vec3(0.75, 0.92, 1.0) * edge * fade * flick * uAlpha, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat) as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> & { userData: FxUniforms };
  mesh.userData = fx;
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  return mesh;
}
