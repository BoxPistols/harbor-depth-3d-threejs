// 画面いっぱいの三角形に1回描いて、計算の結果を画像に残す道具。空・波・泡の下ごしらえと仕上げに使う
import * as THREE from "three";

export type Uniforms = Record<string, THREE.IUniform>;

/** 画素ごとの計算を1つ作る。fragmentShader は、`in vec2 vUv` と `out vec4` を自分で書く */
export const makePass = (fragmentShader: string, uniforms: Uniforms = {}, options: THREE.ShaderMaterialParameters = {}) =>
  new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, toneMapped: false, uniforms,
    vertexShader: "out vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
    fragmentShader: `precision highp sampler2D; precision highp sampler3D;${fragmentShader}`,
    ...options,
  });

/** 1を超える明るさも残せる画像（半精度の小数） */
export const hdrTarget = (width: number, height: number, options: THREE.RenderTargetOptions = {}) =>
  new THREE.WebGLRenderTarget(width, height, { type: THREE.HalfFloatType, depthBuffer: false, ...options });

export type Drawer = ReturnType<typeof createDrawer>;

/** 計算を画像に描く人。使い終わったら dispose で、三角形も捨てる */
export function createDrawer(gl: THREE.WebGLRenderer) {
  const shape = new THREE.BufferGeometry();
  shape.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  shape.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
  const board = new THREE.Mesh(shape), table = new THREE.Scene(), eye = new THREE.Camera();
  board.frustumCulled = false;
  table.add(board);
  table.matrixWorldAutoUpdate = eye.matrixWorldAutoUpdate = false;
  return {
    /** pass の結果を target（null なら画面）に描く。描く先と消し方は、終わったら元に戻す */
    draw(pass: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null, layer = 0) {
      const before = gl.getRenderTarget(), { autoClear } = gl;
      gl.autoClear = false;
      board.material = pass;
      gl.setRenderTarget(target, layer);
      gl.render(table, eye);
      gl.setRenderTarget(before);
      gl.autoClear = autoClear;
    },
    dispose: () => shape.dispose(),
  };
}
