// 水の中の日陰。日差しの進む向きから見て、いちばん手前の物までの奥行きを画像に描いておき、
// 水の中のどの点についても、日が当たっているか、岩やサンゴの陰かを調べられるようにする。
// 画像は「この奥行きより手前に物があるか」を画素の間で補間して返す（影の比較の機能）ので、影の縁に段が出ない
import * as THREE from "three";

export class SunMap {
  private target: THREE.WebGLRenderTarget;
  private camera: THREE.OrthographicCamera;
  private material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  readonly uniforms: { uSunMap: THREE.IUniform<THREE.Texture>; uSunMatrix: THREE.IUniform<THREE.Matrix4> };

  /** sizeは画像の一辺、halfは写す範囲の半分の幅（m） */
  constructor(size: number, private half: number, private sun: THREE.Vector3) {
    const depth = new THREE.DepthTexture(size, size);
    depth.compareFunction = THREE.LessEqualCompare;
    depth.minFilter = depth.magFilter = THREE.LinearFilter;
    this.target = new THREE.WebGLRenderTarget(size, size, { depthTexture: depth, generateMipmaps: false });
    this.camera = new THREE.OrthographicCamera(-half, half, half, -half, 1, half * 4);
    this.uniforms = { uSunMap: { value: this.target.depthTexture! }, uSunMatrix: { value: new THREE.Matrix4() } };
  }

  /** centerのまわりを描き直す。objectsの形だけを使い、材質は使わない */
  render(gl: THREE.WebGLRenderer, objects: THREE.Object3D, center: THREE.Vector3) {
    const { camera, half } = this;
    camera.position.copy(center).addScaledVector(this.sun, -half * 2);
    camera.up.set(0, 0, 1);
    camera.lookAt(center);
    camera.updateMatrixWorld();
    const scene = new THREE.Scene(), parent = objects.parent;
    scene.overrideMaterial = this.material;
    scene.add(objects);
    const before = gl.getRenderTarget();
    gl.setRenderTarget(this.target);
    gl.clear();
    gl.render(scene, camera);
    gl.setRenderTarget(before);
    parent?.add(objects);
    // 世界の位置 → 画像の位置と奥行き（どちらも0〜1）
    this.uniforms.uSunMatrix.value.makeScale(0.5, 0.5, 0.5).setPosition(0.5, 0.5, 0.5).multiply(camera.projectionMatrix).multiply(camera.matrixWorldInverse);
  }

  dispose() {
    this.target.depthTexture?.dispose();
    this.target.dispose();
    this.material.dispose();
  }
}

/**
 * 日の当たる割合（0〜1）。sunOpenは1点だけ、sunSoftは少し広く調べて、影の縁をぼかす。
 * spreadはぼかす広さ（画像の画素の数）。点の間隔が1画素ほどなら、補間がつながって、なめらかな縁になる
 */
export const SUNMAP_GLSL = /* glsl */ `
uniform highp sampler2DShadow uSunMap;
uniform mat4 uSunMatrix;
float sunOpen(vec3 p) {
  vec3 q = (uSunMatrix * vec4(p, 1.0)).xyz;
  if (any(lessThan(q, vec3(0.0))) || any(greaterThan(q, vec3(1.0)))) return 1.0;
  return texture(uSunMap, vec3(q.xy, q.z - 0.0008));
}
float sunSoft(vec3 p, vec3 n, float spread) {
  vec3 q = (uSunMatrix * vec4(p + n * 0.15, 1.0)).xyz;
  if (any(lessThan(q, vec3(0.0))) || any(greaterThan(q, vec3(1.0)))) return 1.0;
  float sum = 0.0, reach = spread / float(textureSize(uSunMap, 0).x);
  for (int i = 0; i < SUN_TAPS; i++) {
    float r = sqrt((float(i) + 0.5) / float(SUN_TAPS)) * reach, a = float(i) * 2.399963;
    sum += texture(uSunMap, vec3(q.xy + vec2(cos(a), sin(a)) * r, q.z - 0.0008));
  }
  return sum / float(SUN_TAPS);
}
`;
