// ガイドの各段階。段階を開くと、表示の設定とカメラがその段階の状態に切り替わる
import type { SeabedOptions } from "../scene/SeabedScene";

type Display = Omit<SeabedOptions, "dark">;
type Vec3 = [number, number, number];

export interface GuideStep {
  id: string;
  title: string;
  /** 何をしているか（2文まで） */
  body: string;
  /** 画面で試すこと */
  tryIt: string;
  /** 実際のコードからの抜粋 */
  code: string;
  file: string;
  display: Display;
  view: { position: Vec3; target: Vec3 };
  /** 断面を最初から出しておく段階 */
  section?: boolean;
  /** 計測の欄を開いておく段階 */
  measure?: boolean;
}

const BASE: Display = {
  resolution: 128, exag: 6, shadows: false, wireframe: false, water: false,
  caustics: false, dim: false, colored: false,
};
const HIGH: Vec3 = [6, 7, -9];
const CENTER: Vec3 = [0, -0.8, 0];

export const STEPS: GuideStep[] = [
  {
    id: "grid", title: "格子の水深データ",
    body: "水深は128×128などの格子に並んだ数値です。点を頂点にし、隣り合う4点を三角形2つで結んで面にします。",
    tryIt: "網目の線が格子です。マウスで回して、点の並びを確かめてください。",
    file: "src/scene/terrain.ts",
    code: `for (let iz = 0; iz < n - 1; iz++)
  for (let ix = 0; ix < n - 1; ix++) {
    const a = iz * n + ix;
    index.push(a, a + n, a + 1);      // 三角形1
    index.push(a + 1, a + n, a + n + 1); // 三角形2
  }
geo.computeVertexNormals(); // 面の向き（光の当たり方）を計算`,
    display: { ...BASE, wireframe: true }, view: { position: [5, 6, -6], target: CENTER },
  },
  {
    id: "exag", title: "高さを強調する",
    body: "港の水深は数十mでも、横幅は1km以上あります。そのままでは平らに見えるので、高さだけを何倍かに伸ばします。",
    tryIt: "「高さの強調」を2倍と12倍で比べてください。倍率は画面の右上に常に出しています。",
    file: "src/scene/depth.ts",
    code: `// 水深(m)を3Dの高さにする。陸(NaN)は水面より上に置く
export function heightOf(d: number, exag: number) {
  return Number.isNaN(d) ? 0.3 : (-d * exag) / 100;
}`,
    display: { ...BASE }, view: { position: [9, 2.2, -6], target: CENTER },
  },
  {
    id: "color", title: "水深を色にする",
    body: "浅い〜深いを6色の間の補間で表します。頂点ごとに色を持たせ、面の中はGPUがなめらかにつなぎます。",
    tryIt: "左上の凡例と見比べて、浅瀬や船だまりを探してください。",
    file: "src/scene/terrain.ts",
    code: `const t = clamp(d / MAX_DEPTH, 0, 1) * (STOPS.length - 1);
const k = Math.floor(t);
color.copy(STOPS[k]).lerp(STOPS[k + 1], t - k);
// 文字列から作った色は、Three.jsが色空間を自動で直す`,
    display: { ...BASE, colored: true }, view: { position: HIGH, target: CENTER },
  },
  {
    id: "shade", title: "陰影と影",
    body: "斜めからの光で起伏に陰影が付き、影で高低差が読みやすくなります。影は光から見た奥行きの画像（シャドウマップ）で作ります。",
    tryIt: "「影」を切り替えて、浅瀬の盛り上がりの見え方を比べてください。",
    file: "src/scene/SeabedScene.ts",
    code: `sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048); // 影の細かさ
sun.shadow.bias = -0.0005;          // 面に出る縞を防ぐ
Object.assign(sun.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6 });`,
    display: { ...BASE, colored: true, shadows: true }, view: { position: [-7, 5, -6], target: CENTER },
  },
  {
    id: "water", title: "水面（GLSL）",
    body: "水面はGPUで動く小さなプログラム（シェーダー）で描きます。頂点を時間で揺らし、見る角度で反射の強さを変えます。",
    tryIt: "カメラを低くすると、水面の反射が強くなるのを確かめてください。",
    file: "src/scene/water.ts",
    code: `// 頂点シェーダー：時間で上下に揺らす
p.y += sin(p.x * 3.1 + uTime * 1.1) * 0.012;
// フラグメントシェーダー：斜めから見るほど反射を強く
float fresnel = pow(1.0 - abs(dot(n, v)), 3.0);
vec3 col = mix(deep, sky, fresnel);`,
    display: { ...BASE, colored: true, shadows: true, water: true }, view: { position: [6, 1.4, -7], target: [0, -0.4, 0] },
  },
  {
    id: "under", title: "水中の表現",
    body: "標準の材質の計算の最後に処理を差し込み、水中の光の揺らぎと、深いほど暗く青くなる効果を足します。物理的に正確な再現ではなく、深さを読みやすくするための表現です。",
    tryIt: "「光の揺らぎ」「深さで暗く」を切り替えてください。カメラを水面の下に入れると霧がかかります。",
    file: "src/scene/water.ts",
    code: `material.onBeforeCompile = (shader) => {
  shader.fragmentShader = shader.fragmentShader.replace(
    "#include <dithering_fragment>",
    \`#include <dithering_fragment>
     float d = clamp(vWorld.y / uMaxY, 0.0, 1.0); // 深さ 0〜1
     gl_FragColor.rgb += caustics * (1.0 - d);
     gl_FragColor.rgb = mix(gl_FragColor.rgb, deepColor, d * 0.45);\`);
};`,
    display: { ...BASE, colored: true, shadows: true, water: true, caustics: true, dim: true }, view: { position: [2.5, 0.5, -4.5], target: [0, -1.3, 0.5] },
  },
  {
    id: "pick", title: "地点の水深と断面",
    body: "画面上の位置から3D空間へ線を飛ばし、地形と交わる点を求めます。その点を格子の位置に直して水深を読みます。",
    tryIt: "地形の上にマウスを重ねると水深が出ます。2回クリックすると、その間の断面図が出ます。",
    file: "src/scene/SeabedScene.ts",
    code: `raycaster.setFromCamera(pointer, camera);
const hit = raycaster.intersectObject(terrain)[0];
const { gx, gz } = worldToGrid(hit.point.x, hit.point.z, n);
const depth = depthAt(depthGrid, n, gx, gz); // 周りの4点から補間`,
    display: { ...BASE, colored: true, shadows: true, water: true }, view: { position: [0.5, 9, -6.5], target: CENTER }, section: true,
  },
  {
    id: "measure", title: "測って比べる",
    body: "格子を細かくすると三角形は約4倍ずつ増えます。見た目の差と描画の負荷を、同じ条件で測って記録します。",
    tryIt: "格子を128・256・512に切り替え、それぞれ「この条件で記録」を押して表を比べてください。",
    file: "src/scene/SeabedScene.ts",
    code: `const info = renderer.info;
onStats({
  resolution, shadows,              // 測った条件も一緒に渡す
  calls: info.render.calls,         // ドローコール
  triangles: info.render.triangles, // 三角形の数
  geometries: info.memory.geometries, // 増え続けたら解放漏れ
});`,
    display: { ...BASE, colored: true, shadows: true, water: true }, view: { position: HIGH, target: CENTER }, measure: true,
  },
  {
    id: "react", title: "ReactとThree.jsの分担",
    body: "Reactは操作の状態だけを持ち、3Dの物は1つのクラスに閉じます。表示の切り替えでは値を渡すだけで、形が変わるときだけ作り直します。",
    tryIt: "どの操作をしても、画面全体は作り直されていません（GPU上の形の数で確かめられます）。",
    file: "src/react/useSeabedScene.ts",
    code: `useEffect(() => {               // 作る・捨てるのは1回だけ
  const scene = new SeabedScene(canvas, options);
  return () => scene.dispose();   // GPUのメモリも片付ける
}, [canvasRef]);

useEffect(() => {               // 値が変わったら渡すだけ
  sceneRef.current?.update(options);
}, [resolution, exag, shadows /* … */]);`,
    display: { ...BASE, colored: true, shadows: true, water: true, caustics: true, dim: true }, view: { position: HIGH, target: CENTER },
  },
];
