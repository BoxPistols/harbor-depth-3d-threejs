// 立場ごとの案内（ツアー）。画面の部品を1つずつ照らして説明する。before で、その説明に合う画面の状態にそろえる
import type { BoardSize } from "../../ui/board/heights";
import type { TourStep } from "../../ui/help/Tour";
import type { Role, Selection, Tab } from "./model";

export interface TourTools {
  setTab: (t: Tab) => void;
  setSel: (s: Selection) => void;
  /** 何も選んでいない、全体の表示に戻す */
  home: () => void;
  look: (l: "real" | "depth" | "need") => void;
  /** 携帯の画面か。一覧と詳細が1枚の板になり、見出しの中身が「メニュー」に入る */
  compact: boolean;
  /** 指で操作する端末か */
  touch: boolean;
  /** 携帯の画面での、板の高さ */
  board: (s: BoardSize) => void;
  /** いちばん急ぐ区画と、データがいちばん古い区画 */
  urgent: { id: string; name: string };
  stalest: { id: string; name: string; days: number };
}

/** 対象が、一覧と詳細の板の中にあるもの */
const ON_BOARD = ["browser", "detail", "estimate", "actions", "flow"];
/** 対象が、3Dか、その上の操作であるもの */
const ON_VIEW = ["view", "looks", "when", "cut"];

export function tourSteps(role: Role, tools: TourTools): TourStep[] {
  const { compact, board, setSel } = tools, steps = stepsOf(role, tools);
  if (!compact) return steps;
  // 携帯の画面：見出しの中身はメニューに入っているので、メニューのボタンを照らす。一覧と詳細は、板を開いてから照らす
  return steps.map((s, i) => ({
    ...s, target: s.target === "roles" || s.target === "dive-tab" ? "menu" : s.target,
    before: () => {
      // 流れは一覧の側にある。そこから戻ってきたときは、詳細を選び直す
      if (s.target === "flow") setSel(null);
      else if (s.target === "estimate" || s.target === "actions") steps.slice(0, i).filter((d) => d.target === "detail").at(-1)?.before?.();
      s.before?.();
      // 3Dの上の操作は、小さい画面では板を開いたままだと隠れるので、板をたたんでから照らす
      if (ON_BOARD.includes(s.target)) board("half");
      else if (ON_VIEW.includes(s.target)) board("peek");
    },
  }));
}

function stepsOf(role: Role, { setTab, setSel, home, look, compact, touch, urgent, stalest }: TourTools): TourStep[] {
  const move = touch ? "1本指で回し、2本指で寄せたり、ずらしたりできます。" : "ドラッグで回し、ホイールで寄ります。";
  const dive: TourStep = { target: "dive-tab", title: "潜る画面", body: `${compact ? "「メニュー」" : "上"}の「潜る」から、この港の海底を、泳ぐ人の目の高さで見られます。青の洞窟と南国の海（どちらも架空の海）でも泳げます。業務とは別の遊びの画面です。区画の詳細の「ここから潜る」からも入れます。` };
  const flow: TourStep = { target: "flow", title: "業務の流れ", body: "いま、どの段階にいるかを示します。線を押すと、その段階の画面に移れます。" };
  const view: TourStep = { target: "view", title: "実際の港の3D", body: `福田漁港の地形と水深を、公開されている測量から作っています。${move}区画の名札か、その場所を押すと選べます。${compact ? "一覧の板は、上の端を引くと高さが変わります。" : ""}` };
  if (role === "admin") return [
    { target: "browser", title: "区画の一覧", body: "港を、管理の単位（区画）に分けています。急ぐ判定の組から順に並び、棒で、浅い所と必要水深の差を示します。", before: () => { setTab("zones"); home(); look("real"); } },
    view,
    { target: "looks", title: "水を透かして見る", body: "「必要水深との差」にすると、水が透けて、足りない所が赤、1年以内に足りなくなる所が橙で見えます。「実際の見た目」で元に戻ります。", before: () => look("need") },
    { target: "when", title: "何年後かの海底", body: "つまみを動かすと、砂がたまって浅くなった海底に変わります。たまる速さは仮の値です。" },
    { target: "detail", title: "区画の詳細", body: `いちばん急ぐ「${urgent.name}」を選びました。浅い所・下回る面積・下回る時期と、区画を通る断面を確かめます。「？」で言葉の意味が出ます。`, before: () => setSel({ type: "zone", id: urgent.id }) },
    { target: "estimate", title: "見積もり", body: "必要水深より0.5m深く掘るときの砂の量（土量）と、概算の費用です。必要水深と単価は仮の値で、ここで変えられます。「掘ったあとの海底を3Dで見る」も押してみてください。" },
    { target: "actions", title: "次にできること", body: "選んだ区画でできる操作が、ここに出ます。「しゅんせつ要望を作る」を押すと、数値の入った下書きができます。" },
    flow,
    { target: "roles", title: "立場の切り替え", body: `${compact ? "「メニュー」で" : ""}立場を変えると、最初に開く一覧と、出てくる操作が変わります。使い方は、いつでも${compact ? "ここ" : "右上"}から開けます。` },
    dive,
  ];
  if (role === "collect") return [
    { target: "browser", title: "協力漁船の一覧", body: "漁の行き帰りに、魚群探知機で水深を測ってくれる船です（船と航跡は架空）。最後の航海が古い船は橙で示します。", before: () => { setTab("boats"); home(); look("real"); } },
    { target: "view", title: "航跡と区画", body: "緑の線が、各船の航跡です。航跡の通らない区画は、県が測ったときのデータのままになります。" },
    { target: "detail", title: "漁船の詳細", body: "「大漁丸」を選びました。通った区画と、次の航海で通ってほしい区画が分かります。連絡文は、コピーしてそのまま使えます。", before: () => setSel({ type: "boat", id: "b-3" }) },
    { target: "detail", title: "データが古い区画", body: `「${stalest.name}」は、${stalest.days}日前のデータです。「データの新しさ」が橙なら、30日より古い印です。`, before: () => { setTab("zones"); setSel({ type: "zone", id: stalest.id }); } },
    { target: "actions", title: "再測深を頼む", body: "押すと依頼の下書きができ、記録の一覧で進み具合を追えます。" },
    flow,
    dive,
  ];
  return [
    { target: "browser", title: "区画と漁場", body: "船の通る区画と、港の南の漁場が並びます。漁業者の立場では、水を透かして、深さの色で見せます。", before: () => { setTab("zones"); home(); look("depth"); } },
    { ...view, body: `${move}海の上を${touch ? "押す" : "指す"}と、${compact ? "時期のつまみの上" : "左下"}に、その地点の水深と緯度・経度が出ます。` },
    { target: "detail", title: "漁場の断面", body: "「港の南の漁場」を選びました。漁場を横切る断面で、急に深くなる所などを確かめられます。", before: () => setSel({ type: "zone", id: "z-ground" }) },
    { target: "cut", title: "断面を引く", body: "このボタンを押してから海の上を2か所押すと、その間の断面が出ます。" },
    { target: "actions", title: "操業メモを残す", body: "気づいたことを、区画にひも付けてメモに残せます。記録の一覧から、あとで見返せます。" },
    dive,
  ];
}
