// 技術ガイドの章。業務の画面と同じ福田漁港の3Dを、測った格子だけの状態から始めて、章ごとに1つずつ描き方を足していく。
// 数はなるべく実際の設定から取り、書いてある値と抜き出したコードが本物と合っていることは guide.test.ts で確かめる
import { scene as SCENE } from "../design/tokens";
import { DETAIL } from "../scene/engine/quality";
import type { PortOptions } from "../scene/port/PortScene";
import { SPACING } from "../scene/port/seabed";
import type { Pt } from "../site/types";
import { VIEWS, type Eye } from "../site/views";

/** 3Dに出すもの。「自由に触る」では、1つずつ切り替えられる */
export interface Show extends Pick<PortOptions, "color" | "years" | "exag" | "contours" | "zones" | "tracks"> {
  /** 海底に網の目の線を重ねる */
  mesh: boolean;
  /** 海底に色を付ける。false なら、形だけの粘土 */
  bed: boolean;
  /** 陸の写真と、壁や木の色。false なら、陸も粘土 */
  photo: boolean;
  /** 計算した空と海。false なら、無地の背景に置いた模型 */
  sky: boolean;
  shadows: boolean;
  /** 波と泡。false なら、さざ波だけ */
  waves: boolean;
  /** 水の濁り。false なら、濁りの少ない水 */
  murk: boolean;
  /** 霞と仕上げ */
  finish: boolean;
  /** 章で決めた2点の断面 */
  cut: boolean;
  /** HTML の札（区画の名前と地名） */
  labels: boolean;
  /** いちばん軽い描き込みの段で描く */
  light: boolean;
}

/** 「自由に触る」の切り替え */
export const SWITCHES = [
  ["bed", "海底の色"], ["mesh", "格子の線"], ["contours", "等深線"], ["photo", "陸の写真"], ["sky", "空と海"], ["shadows", "影"], ["waves", "波"], ["murk", "水の濁り"], ["finish", "霞と仕上げ"], ["zones", "区画"], ["labels", "名札"], ["light", "低の段で描く"],
] as const satisfies [keyof Show, string][];
type SwitchKey = (typeof SWITCHES)[number][0] | "exag";

/** いまの組み合わせでは、切り替えても絵が変わらない項目と、その理由。low は、低の段で描いているか */
export function idleOf(s: Show, low: boolean): { keys: SwitchKey[]; why: string }[] {
  const hidden = s.sky && s.color === "real" && s.murk;
  return ([
    [hidden, ["bed", "mesh", "exag"], "濁った水の下で、見えません"],
    [!s.bed || s.color === "real", ["contours"], "「水深」か「必要水深との差」のときに引きます"],
    [!s.sky, ["waves", "murk"], "「空と海」を入れると変わります"],
    [s.sky && s.color !== "real", ["murk"], "水深を読む表示では、いつも水を澄ませています"],
    [low, ["shadows"], "低の段では描きません"],
    [low && !s.light, ["light"], "この端末は、もとから低の段です"],
  ] as [boolean, SwitchKey[], string][]).filter(([on]) => on).map(([, keys, why]) => ({ keys, why }));
}

export interface Chapter {
  id: string;
  title: string;
  /** 章の並びに出す短い名前 */
  short: string;
  /** 何をしているか（2文まで） */
  body: string;
  /** 押さえどころ（2〜3点） */
  points: string[];
  /** 業務の画面のどこで使っているか */
  where: string;
  /** 画面で試すこと */
  tryIt: string;
  /** 実際のコードからの抜粋。… の行は省いた所 */
  code: string;
  file: string;
  show: Show;
  /** 見比べる：この章の描き方だけを抜いた状態と、入れた状態 */
  compare: { off: string; on: string; without: Partial<Show> };
  /** GPU の無い環境（low の段）での断り。usable が false なら、その環境では見比べられない */
  low?: { text: string; usable: boolean };
  view: Eye;
}

/** 断面の章で、初めから引いておく2点。東の岸壁の前から、東防波堤の内側の砂のたまった所まで */
export const CUT: [Pt, Pt] = [[205, -60], [395, 150]];

const view = (id: string): Eye => VIEWS.find((v) => v.id === id)!;
const count = (n: number) => n.toLocaleString("ja-JP");

/** 測った格子だけを、無地の背景に置いた状態。章を進めるごとに、ここへ足していく */
const BARE: Show = {
  color: "real", years: 0, exag: 1, contours: false, zones: false, tracks: false,
  mesh: true, bed: false, photo: false, sky: false, shadows: false, waves: false, murk: true, finish: false, cut: false, labels: false, light: false,
};
const DEPTHS: Show = { ...BARE, mesh: false, bed: true, color: "depth", exag: 5, contours: true };
const SKY: Show = { ...DEPTHS, color: "real", exag: 1, contours: false, sky: true };
const SHADED: Show = { ...SKY, shadows: true };
const PHOTO: Show = { ...SHADED, photo: true };
const WAVES: Show = { ...PHOTO, waves: true };
/** 業務の画面の「実際の見た目」と同じ、すべて入った状態 */
const WHOLE: Show = { ...WAVES, finish: true };

export const CHAPTERS: Chapter[] = [
  {
    id: "grid", title: "水深を格子にする", short: "格子",
    body: "測量の点群から作った、1mおきの海底の高さの表（1,640×1,080升）を面にします。平らな板の頂点を、その場所の高さまで動かしています。",
    points: [
      `描く網の目は、端末に合わせて${SPACING.high}m・${SPACING.medium}m・${SPACING.low}mのどれか。1mのまま描くと、三角形は約354万枚になる`,
      "高さは画像として1回だけGPUへ渡し、頂点シェーダーで読む。年数や掘る量を変えても、形のデータは作り直さない",
      "測れていない所は、周りからなめらかに延ばして面をつなぐ。水深の計算には使わない",
    ],
    where: "海底の面そのもの。水深の色も断面も、この格子から作っています。",
    tryIt: "ホイールで近づくと、四角が斜めの線で三角形2枚に分かれているのが見えます。",
    file: "src/scene/port/seabed.ts",
    code: `const nx = Math.round(W / spacing), nz = Math.round(D / spacing);
const geometry = new THREE.PlaneGeometry(W, D, nx, nz)…
…
.replace("#include <begin_vertex>", "vec3 transformed =
  vec3(position.x, bedY(bh) - .02, position.z); …`,
    show: BARE, compare: { off: "格子の線なし", on: "格子の線あり", without: { mesh: false } },
    view: { position: [150, 170, 400], target: [70, 0, 90] },
  },
  {
    id: "exag", title: "高さを強調する", short: "高さ",
    body: "測った所の深さは平均3.8mなのに、東西は1.6kmあります。そのままではほぼ平らなので、海面より下の高さだけを5倍に伸ばします。",
    points: [
      "海面を境に、下だけを伸ばす。陸・岸壁・建物は実寸のまま",
      "水深・土量・断面の数は、伸ばす前の値で計算する",
      "伸ばした倍率は、画面にいつも出して読み違いを防ぐ",
    ],
    where: "「水深」と「必要水深との差」の表示。「重ねる情報」で、実寸・3倍・5倍・8倍から選べます。",
    tryIt: "実寸と5倍を切り替えると、港口から沖へ続く、船の通り道の深みが見えてきます。",
    file: "src/scene/port/seabed.ts",
    code: "float bedY(float h) { return h < 0. ? h * uExag : h; }",
    show: { ...BARE, exag: 5 }, compare: { off: "実寸", on: "5倍", without: { exag: 1 } },
    view: { position: [150, 170, 400], target: [70, 0, 90] },
  },
  {
    id: "color", title: "水深を色にする", short: "色",
    body: "0mから10mまでを、明るい砂の色から濃い紺まで6色でつなぎます。1mごとの等深線は、細かいばらつきをならした高さから引いています。",
    points: [
      "浅い・深いを、色の違いだけでなく明るさの違いでも読めるようにする",
      "光は起伏の陰影にだけ使い、色は凡例と同じに見えるよう、画面の明るさの変換をあらかじめ打ち消しておく",
      "測れていない所は、色を付けずに灰色の斜線にする",
    ],
    where: "「水深」の表示と、その凡例。",
    tryIt: "凡例の色と見比べて、浅い所を探してください。海の上を指すと、左下に水深が出ます。",
    file: "src/scene/port/seabed.ts",
    code: `vec3 depthColor(float d) {
  float t = clamp(d / \${MAX_DEPTH.toFixed(1)}, 0., 1.) * 5.; int i = int(min(t, 4.));
  return mix(uRamp[i], uRamp[i + 1], t - float(i));
}`,
    show: DEPTHS, compare: { off: "色なし", on: "水深の色", without: { bed: false, contours: false } },
    view: { position: [330, 330, 560], target: [120, 0, 60] },
  },
  {
    id: "sky", title: "空と日差しを計算する", short: "空",
    body: "太陽の高さと空気の濁りから、空の色・日差しの色・影の中に回り込む光をまとめて計算します。1枚の空の写真を貼るのと違い、時刻を変えても光と空の色が食い違いません。",
    points: [
      "空気の分子は、青い光を赤い光の約5.7倍散らす。昼の空が青く、低い太陽が赤くなるのは、この差から出てくる",
      "昼の太陽は高さ50度、方角は南東の142度。空中写真に写っている影と同じ向きにそろえてある",
      "計算した空は、海面や建物への映り込みにも使う",
    ],
    where: "「実際の見た目」の空と、画面全体の明るさ。",
    tryIt: "表示をダークにすると太陽の高さが6度の夕方に、ライトにすると50度の昼に変わります。",
    file: "src/scene/engine/atmosphere.ts",
    code: `const RAYLEIGH = [5.802e-3, 13.558e-3, 33.1e-3];          // 空気の分子が散らす割合（1km あたり、赤・緑・青）
…
const lossAt = (k: number) => RAYLEIGH[k] * dense.air + DUST * DUST_LOSS * dense.dust + OZONE[k] * dense.ozone;
…
for (let k = 0; k < 3; k++) depth[k] += lossAt(k) * dt;
…
return depth.map((d) => Math.exp(-d)) as Rgb;`,
    show: SKY, compare: { off: "無地の背景", on: "計算した空と海", without: { sky: false } },
    view: { position: [470, 150, 760], target: [80, 0, 60] },
  },
  {
    id: "shadow", title: "影を落とす", short: "影",
    body: "太陽の側から見た奥行きの画像を作り、描く点がその画像より奥にあれば影にします。建物・木・防波堤の高さが、影の長さで読めるようになります。",
    points: [
      `影の画像は一辺${count(DETAIL.high.shadow)}か${count(DETAIL.medium.shadow)}画素。港の中心の約1.6km四方を1枚で覆う`,
      "太陽も建物も動かないので、影の画像は形か日差しが変わったときだけ描き直す",
      "海面の影は、ぼかしの粒がきらめきの中で目立たないよう、別の計算でならしている",
    ],
    where: "「実際の見た目」の、建物・木・防波堤の影。海面にも落としています。",
    tryIt: "右奥の塔の柱と、その影の先を見比べてください。近づくほど、影の縁の細かさも分かります。",
    file: "src/scene/engine/index.ts",
    code: `gl.shadowMap.enabled = detail.shadow > 0;
gl.shadowMap.type = THREE.PCFShadowMap;
gl.shadowMap.autoUpdate = false;                                       // 影は、日差しの向きか物の形が変わったときだけ描き直す
…
refreshShadow() { gl.shadowMap.needsUpdate = true; },`,
    show: SHADED, compare: { off: "影なし", on: "影あり", without: { shadows: false } },
    low: { text: "この環境は、GPUを使わない軽い描き方に切り替わっていて、影を描きません。GPUのある端末で開くと見比べられます。", usable: false },
    view: { position: [322, 40, -176], target: [434, 0, -255] },
  },
  {
    id: "photo", title: "写真を貼る", short: "写真",
    body: "2021年の航空測量から、地面と屋根の高さ、建物180棟、木8,380本、消波ブロック7,763個の位置を取り出しました。地面と屋根には、同じ測量の空中写真を貼っています。",
    points: [
      "写真に写らない壁の色・窓・ひさしは推定。木の種類も、高さと場所からの見立て",
      "写真には撮ったときの影が写っている。もう暗い所では3Dの影を弱め、同じ影が2重に暗くならないようにする",
      "周り4kmの街と平野も公開データから作り、その外は富士山まで続く遠景にする",
    ],
    where: "陸の全体。出典と利用条件は、画面の下の「出典」にまとめています。",
    tryIt: "手前は荷さばき所です。屋根の縁や岸壁の線が、写真と合っているかを見てください。",
    file: "src/scene/port/land.ts",
    code: `landBare = mix(1., smoothstep(.025, .11, dot(c, vec3(.2126, .7152, .0722))), uPhoto);
…
diffuseColor.rgb = c * mix(1., \${ALBEDO.toFixed(2)}, uPhoto);`,
    show: PHOTO, compare: { off: "形だけ", on: "写真を貼る", without: { photo: false } },
    view: { position: [125, 50, -80], target: [26, 0, -182] },
  },
  {
    id: "waves", title: "波を作る", short: "波",
    body: "風速から波の強さの分布を決め、数万本の波を逆FFTでまとめて足し合わせます。沖から来る大きなうねりは別に計算し、浅い所で遅くなって向きを変え、岸の近くで砕けるようにしています。",
    points: [
      `一辺${DETAIL.high.waves}か${DETAIL.medium.waves}の波の画像を、大・中・小の3枚（1枚が397m・71m・13m分）重ねる`,
      "防波堤に囲まれた港の中では、大きい波から順に消し、さざ波だけを残す",
      "波の高さと向きは、昼の海風を想定した値。福田の波を測ったものではない",
    ],
    where: "「実際の見た目」の海面。",
    tryIt: "防波堤の外と内で、波の大きさが違う所を見てください。",
    file: "src/scene/engine/waves.ts",
    code: `float w = sqrt(9.81 * len + 7.4e-5 * len * len * len) * uTime;
vec2 e = vec2(cos(w), -sin(w));
vec2 h = cmul(h0.xy, e) + cmul(h0.zw, vec2(e.x, -e.y)), ih = mulI(h), d = k / len;`,
    show: WAVES, compare: { off: "さざ波だけ", on: "波あり", without: { waves: false } },
    low: { text: "この環境では、逆FFTの代わりに、式で作った波の模様を1枚流しています。", usable: true },
    view: { position: [330, 60, 470], target: [130, 0, 190] },
  },
  {
    id: "murk", title: "水の濁りを加える", short: "濁り",
    body: "視線が水に入ってから海底に当たるまでの深さを求め、深いほど海底の光を弱めます。空中写真の福田の海は濁っていて、海底が見えないので、それに合わせています。",
    points: [
      "いまの濁りでは、深さ1mごとに光が約12%まで減り、海底はほとんど見えない",
      "濁りの少ない水では、赤い光から先に消える。深さ5mの海底から戻るのは赤が約2%、緑が約24%で、深い所ほど青緑に見える",
      "どちらの濁りも測ったものではない。いまの濁りは空中写真の水の色に合わせ、少ない方は澄んだ外海のおよその値にした",
    ],
    where: "「実際の見た目」から「水深」へ切り替えるときに、水が透けていく動き。",
    tryIt: "「濁りの少ない水」にして、防波堤の足もとの浅い所と、船の通る深い所を見比べてください。",
    file: "src/scene/engine/sea.ts",
    code: `float deep = waterDepth(vP, v, mix(6.3 / MURK, 11.0, step(0.01, uClear + uClean)));
float loss = mix(MURK, mix(lucid, 0.12, uClean), max(uClear, uClean));
through = exp(-loss * (deep + 0.3 * (1.0 - max(uClear, uClean)))) * at.seen;`,
    show: WAVES, compare: { off: "濁りの少ない水", on: "いまの濁り", without: { murk: false } },
    view: { position: [130, 70, 200], target: [20, 0, 70] },
  },
  {
    id: "finish", title: "霞と仕上げを加える", short: "霞",
    body: "遠い物ほど、間の空気の色に近づけます。最後に、強い光をわずかににじませ、写真の現像のように暗い所を締めます。",
    points: [
      "霞の濃さは、空の色と同じ計算から出す。空と霞の色が食い違わない",
      "計算は明るさの上限を決めずに行い、画面に収める変換は最後に1回だけ",
      "色で水深を読ませる表示では仕上げを切る。凡例の色とずれるため",
    ],
    where: "「実際の見た目」。ここまでの描き方をすべて重ねると、業務の画面の初めの絵から、区画・航跡・名札を除いたものになります。",
    tryIt: "奥の平野と山を見ながら切り替えると、霞が遠さを伝えていることが分かります。",
    file: "src/scene/engine/air.ts",
    code: `vec3 throughAir(vec3 color, vec3 ray, float eyeY) {
  float far = length(ray);
  vec3 pass = exp(-uAirLoss * far * airThin(eyeY, eyeY + ray.y));
  return color * pass + airSky(vec3(ray.x, 0.0, ray.z) / far) * (1.0 - pass);
}`,
    show: WHOLE, compare: { off: "仕上げなし", on: "仕上げあり", without: { finish: false } },
    low: { text: "この環境では、にじみと現像を省いています。変わるのは霞だけです。", usable: true },
    view: view("sea"),
  },
  {
    id: "section", title: "水深と断面を読む", short: "断面",
    body: "押した点から3Dへ向けて線を伸ばし、海底が見えていれば海底と、濁っていれば海面と交わる所の水深を読みます。2点を選ぶと、その間を2m以下の間隔で調べて断面図にします。",
    points: [
      "周りの4升から、近い升ほど重くして平均する",
      "陸と測れていない所では線を切る。延ばして描いた値は、数としては出さない",
      "2点と図の上の印は3Dにも出し、どこを切っているかを見失わないようにする",
    ],
    where: "区画の詳細の断面図と、「断面を引く」の道具。",
    tryIt: "海の上を2か所押すと、好きな所の断面を引き直せます。",
    file: "src/site/field.ts",
    code: `const length = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(length / spacing));
return Array.from({ length: n + 1 }, (_, i) => {
  const t = i / n, x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t, s = sampleAt(f, x, z, years);
  return { distance: length * t, x, z, kind: s.kind, depth: s.kind === "measured" ? s.depth : NaN };
});`,
    show: { ...WHOLE, color: "depth", exag: 5, contours: true, cut: true, labels: true }, compare: { off: "断面なし", on: "断面あり", without: { cut: false } },
    view: { position: [430, 210, 420], target: [300, 0, 40] },
  },
  {
    id: "zones", title: "区画を重ねる", short: "区画",
    body: "海を航路・泊地・岸壁前などの9つに分け、区画の中を、必要水深と比べた色で塗ります。足りない所ほど濃い赤、1年以内に足りなくなる所は橙、足りる所は青で、区画の外は水深の色のままです。",
    points: [
      "区画の分け方と必要水深（航路5m・泊地3m・岸壁前3m）は、この試作のための仮の値",
      "必要水深は区画の番号の画像から引く。値を変えても、海底の形は作り直さない",
      "色だけに頼らず、名札の印の形でも状態を分ける",
    ],
    where: "「必要水深との差」の表示と、区画の一覧。",
    tryIt: "「水深の色」に切り替えて、赤い所がどのくらいの深さなのかを見比べてください。",
    file: "src/scene/port/seabed.ts",
    code: `float over = deep - need, rate = texture2D(uField, uv).r;
vec3 judged = over < 0. ? mix(uDanger, uDanger * vec3(.62, .5, .56), clamp(-over / 2.5, 0., 1.)) : over < rate ? uCaution : …`,
    show: { ...WHOLE, color: "need", exag: 5, contours: true, zones: true, labels: true }, compare: { off: "水深の色", on: "必要水深との差", without: { color: "depth" } },
    view: { position: [270, 470, 700], target: [80, 0, 100] },
  },
  {
    id: "calc", title: "計算を3Dから分ける", short: "計算",
    body: "何年後かの海底は、いまの高さに「1年にたまる砂の厚さ×年数」を足して求めます。判定と掘る土量の計算は3Dから切り離し、3Dが使えない端末でも同じ答えを出します。",
    points: [
      "海底の測量は1回分だけなので、砂のたまる速さは仮の値",
      "同じ式を、計算する側と描く側（シェーダー）の両方に書き、表の数と3Dの形をそろえる",
      "判定は、浅い方から5%の深さで決める。1点だけの外れた値に引きずられない",
    ],
    where: "時期のつまみ、「あと何年」の見込み、掘る土量と費用の目安。",
    tryIt: "いまと3年後を切り替えて、上の2つの数と、赤い所の広がりを見てください。",
    file: "src/site/field.ts",
    code: `export function futureHeight(h: number, rate: number, years: number): number {
  return h < FILL_TOP ? Math.min(h + rate * years, FILL_TOP) : h;
}`,
    show: { ...WHOLE, color: "need", exag: 5, contours: true, zones: true, labels: true, years: 3 }, compare: { off: "いま", on: "3年後", without: { years: 0 } },
    view: { position: [270, 470, 700], target: [80, 0, 100] },
  },
  {
    id: "tier", title: "端末に合わせる", short: "端末",
    body: "GPUの種類から、高・中・低の3段のどれで描くかを決めます。そのうえで描くのが追いつかなければ画素の細かさを下げ、下げても速くならなければ元に戻します。",
    points: [
      `海底の網の目は高${SPACING.high}m・中${SPACING.medium}m・低${SPACING.low}m。低では影・雲・にじみを省く`,
      "スマートフォンは中、GPUの代わりにCPUで描く環境は低になる",
      "触っていないときは描く回数を減らし、電池と発熱を抑える。低では、変わったときだけ描く",
    ],
    where: "業務の画面と、この技術ガイドの3D。",
    tryIt: "同じ所を見たまま、段だけが変わります。切り替えるたびに「この条件で測る」を押して、三角形の数と速さを比べてください。",
    file: "src/scene/engine/pace.ts",
    code: `const typical = this.frames.sort((a, b) => a - b)[FRAMES >> 1], { before } = this;
…
if (before && typical > before.ms * …) { this.held = before.ms; this.ratio = before.ratio; return true; }
…
if (typical <= Math.max(SLOW, …) || this.ratio <= MIN_RATIO) return false;
this.before = { ratio: this.ratio, ms: typical };
this.ratio = Math.max(…, this.ratio * STEP);`,
    show: WHOLE, compare: { off: "低の段", on: "この端末の段", without: { light: true } },
    low: { text: "この環境は、GPUを使わない低の段で描いています。GPUのある端末で開くと見比べられます。", usable: false },
    view: view("mouth"),
  },
  {
    id: "react", title: "ReactとThree.jsの分担", short: "React",
    body: "Reactは画面の状態と文字を受け持ち、3Dは1つのクラスにまとめて外に置きます。区画の名札は3Dの中の絵ではなくHTMLのボタンなので、キーボードでも選べ、文字もぼけません。",
    points: [
      "3Dを作るのは、港のデータがそろったときの1回。設定が変わったら、変わった値だけを渡す",
      "指している地点の水深のように細かく変わる値は、読む部品だけを描き直す",
      "画面を離れるときは、GPUに置いた形と画像をすべて片付ける",
    ],
    where: "業務の画面の全体。",
    tryIt: "区画の名札を押すと、その区画へ寄ります。名札を消しても、下の3Dは変わりません。",
    file: "src/react/usePortScene.ts",
    code: `scene.dispose(); ref.current = null; setReady(false); setProgress(0);
…
const key = JSON.stringify(options);
useEffect(() => { ref.current?.update(latest.current.options); }, [key]);`,
    show: { ...WHOLE, zones: true, tracks: true, labels: true }, compare: { off: "名札なし", on: "名札あり", without: { labels: false } },
    view: view("sea"),
  },
];

/** 出すものを、3Dの設定に直す */
export function toOptions(s: Show, dark: boolean): PortOptions {
  const { color, years, exag, contours, zones, tracks, mesh, bed, photo, sky, shadows, waves, murk, finish } = s;
  return {
    dark, color, years, exag, contours, zones, tracks, places: true, base: "photo", soundings: false,
    stages: { mesh, bed, photo, studio: sky ? null : SCENE.bg[dark ? "dark" : "light"], shadows, waves, murk, finish },
  };
}
