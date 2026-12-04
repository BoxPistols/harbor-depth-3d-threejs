// ガイドの各段階。段階を開くと、表示の設定とカメラがその段階の状態に切り替わる
import type { SeabedOptions } from "../scene/SeabedScene";

type Display = Omit<SeabedOptions, "dark">;
type Vec3 = [number, number, number];

export interface GuideStep {
  id: string;
  title: string;
  /** 何をしているか（2文まで） */
  body: string;
  /** 押さえどころ（2〜3点） */
  points: string[];
  /** 業務の画面のどこで使っているか */
  where: string;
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
  caustics: false, dim: false, colored: false, snow: false, rays: false,
};
const HIGH: Vec3 = [6, 7, -9];
const CENTER: Vec3 = [0, -0.8, 0];

export const STEPS: GuideStep[] = [
  {
    id: "grid", title: "格子の水深データ",
    body: "水深は128×128などの格子に並んだ数値です。点を頂点にし、隣り合う4点を三角形2つで結んで面にします。",
    points: ["128×128なら頂点は16,384個、三角形は（128−1）²×2＝32,258個", "頂点の番号を並べた配列（index）で面を作るので、同じ頂点を何度も持たない", "頂点が65,535個を超えたら、番号を32bitの配列にする"],
    where: "海底の地形そのもの。実データに差し替えるときも、この格子に並べ直せばそのまま使えます。",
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
    points: ["横は1単位＝120m、高さは水深1mを強調倍率/100単位にしている", "倍率は見た目だけ。数値（水深・土量）は元の値で計算する", "強調していることは画面に常に表示する（誤読を防ぐ）"],
    where: "業務の画面は6倍で固定。判定や見積もりの数値には影響しません。",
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
    points: ["色の補間はリニアの色空間で行い、表示のときにsRGBへ戻す", "頂点色はマテリアルの色に掛け算されるので、マテリアルは白にする", "色だけに頼らず、凡例・数値・文字を併せて出す"],
    where: "「水深」の色と、区画の必要水深との差で塗る「必要水深との差」の色を、同じ仕組みで切り替えています。",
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
    points: ["影を描く範囲（shadow.camera）を地形に合わせて絞ると、影がくっきりする", "bias・normalBiasで、面に出る縞模様（シャドウアクネ）を防ぐ", "影の有無はシェーダーの中身が変わるので、切り替えのときだけ作り直す"],
    where: "起伏を読みやすくするため、業務の画面でも影を付けています。",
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
    points: ["ShaderMaterialでは、頂点の位置と画素の色を自分で書く", "時間などの値はuniformで渡す。値の書き換えだけなら作り直しは起きない", "フレネル：真上から見ると透け、斜めから見ると空を映す"],
    where: "港の水面。航跡はこの水面の高さに描いています。",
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
    body: "標準の材質の計算の最後に処理を差し込み、水中の光の揺らぎと、深いほど色が抜ける効果を足します。さらに、漂う粒（マリンスノー）と差し込む光の筋で、水の中にいる感じを出します。物理的に正確な再現ではなく、深さを読みやすくするための演出です。",
    points: ["onBeforeCompileで標準マテリアルに差し込む。水は赤い光ほど早く吸うので、深いほど赤→緑→青の順に抜く", "粒の位置は時間からGPUで計算する（CPUで1,600個を毎フレーム動かさない）", "光の筋はカメラの方へ向ける縦長の四角を加算合成で重ねる。計測の章で負荷を確かめられる"],
    where: "業務の画面の「展示会モード」で、水中から航路を見せる場面に使っています。",
    tryIt: "「光の揺らぎ」「深さで暗く」「漂う粒」「光の筋」を切り替えてください。カメラを水面の下に入れると、霧がかかり、粒と筋が濃くなります。",
    file: "src/scene/water.ts",
    code: `material.onBeforeCompile = (shader) => {
  shader.fragmentShader = shader.fragmentShader.replace(
    "#include <dithering_fragment>",
    \`#include <dithering_fragment>
     float d = clamp(vWorld.y / uMaxY, 0.0, 1.0); // 深さ 0〜1
     gl_FragColor.rgb += caustics * (1.0 - d);
     gl_FragColor.rgb *= exp(-vec3(2.2, 0.9, 0.55) * d); // 赤から先に吸う
     gl_FragColor.rgb = mix(gl_FragColor.rgb, deepColor, d * 0.35);\`);
};
// 漂う粒：位相（0〜1）を時間で進め、水面〜底の高さに直す
float fall = fract(phase + uTime * speed);
p.y = mix(-0.03, uMaxY, fall);`,
    display: { ...BASE, colored: true, shadows: true, water: true, caustics: true, dim: true, snow: true, rays: true }, view: { position: [2.5, 0.5, -4.5], target: [0, -1.3, 0.5] },
  },
  {
    id: "pick", title: "地点の水深と断面",
    body: "画面上の位置から3D空間へ線を飛ばし、地形と交わる点を求めます。その点を格子の位置に直して水深を読みます。",
    points: ["Raycasterで、画面の位置から3Dの地形との交点を求める", "ドラッグ（カメラ操作）とクリックを、動いた距離で見分ける", "断面は2点の間を等間隔に区切り、各点の水深を補間で読む"],
    where: "区画をクリックで選ぶ操作と、区画を選んだときの断面図に使っています。",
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
    points: ["renderer.infoで、ドローコール・三角形・GPU上の形とテクスチャの数を読む", "設定を変えた直後は前の条件の数値が届くので、条件を付けて記録する", "形やテクスチャの数が増え続けたら、dispose()の漏れを疑う"],
    where: "業務の画面は256×256で描いています。古い端末で重いときは、ここで測った値をもとに細かさを決めます。",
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
    id: "overlay", title: "業務の対象物を重ねる",
    body: "区画は、地形の高さに沿わせた半透明の面と枠で描きます。名札はCSS2DRendererでHTMLとして重ね、押すとその区画を選べるようにしています。",
    points: ["区画の面は細かい格子を地形の高さに合わせて作る（平らな板だと地形に埋もれる）", "透明な面はdepthWriteを切り、描く順（renderOrder）を決める", "名札はHTMLなので、キーボード操作と読み上げがそのまま効く"],
    where: "区画の色は判定（下回る・注意・問題なし）、航跡は協力漁船。選んだ対象物だけを強調します。",
    tryIt: "「必要水深との差」をオンにすると、区画の中が判定の色で塗られます。",
    file: "src/scene/overlays.ts",
    code: `const el = document.createElement("button");
el.textContent = zone.name;
el.addEventListener("click", () => onSelectZone(zone.id));
const label = new CSS2DObject(el);       // 3Dの位置に合わせてHTMLを動かす
label.position.set(c.x, y + 0.2, c.z);

new THREE.MeshBasicMaterial({
  color, transparent: true, opacity: 0.22,
  depthWrite: false,                     // 透明な面どうしの描く順の問題を避ける
});`,
    display: { ...BASE, colored: true, shadows: true, water: true, colorMode: "need" }, view: { position: [3, 6, -7], target: CENTER },
  },
  {
    id: "domain", title: "業務の計算とデータの持ち方",
    body: "判定・見積もり・データの新しさは、Three.jsに依存しない関数で計算します。記録の保存はPromiseを返す関数にまとめ、今はlocalStorageのモックで動かしています。",
    points: ["「浅いところ」は浅い方から5%の値。1点だけの外れ値で判定が変わらないようにする", "土量＝Σ（必要水深＋余掘り−水深）×格子1マスの面積", "保存は版の番号を見て、別の端末の更新とぶつかったら409として扱う"],
    where: "区画の判定、しゅんせつの見積もり、記録の作成・更新・削除。「モックAPIの動き」で呼び出しを確かめられます。",
    tryIt: "業務の画面で記録を開き、「別の端末で更新されたことにする」を押してから保存してください。",
    file: "src/domain/zones.ts / records.ts",
    code: `const shallow = sorted[Math.floor(sorted.length * 0.05)];
const yearsLeft = shallow < need ? 0 : (shallow - need) / sedimentPerYear;
const status = shallow < need ? "danger" : yearsLeft < 1 ? "caution" : "ok";

async update(id, patch, version) {
  const cur = rows.find((r) => r.id === id);
  if (cur.version !== version) throw new ConflictError(cur); // 409
  ...
}`,
    display: { ...BASE, colored: true, shadows: true, water: true, colorMode: "need" }, view: { position: [6, 4, -4], target: [2.6, -0.8, -1.7] },
  },
  {
    id: "react", title: "ReactとThree.jsの分担",
    body: "Reactは操作の状態だけを持ち、3Dの物は1つのクラスに閉じます。表示の切り替えでは値を渡すだけで、形が変わるときだけ作り直します。",
    points: ["レンダラー・シーン・形はReactの状態に入れず、refで1つだけ持つ", "作成のeffectは依存を最小にし、値の変更は別のeffectで渡す", "StrictModeの2回実行（作る→捨てる→作る）で、破棄の漏れが分かる"],
    where: "業務の画面と技術ガイドは、同じhookと同じ3Dのクラスを使っています。",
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
