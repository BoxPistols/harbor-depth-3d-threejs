// 業務の画面の、立場・流れ・選んでいる物の型と、値の書き方。画面の部品はここの決まりだけを共有する
import type { RecordInput, RecordKind } from "../../domain/records";
import type { freshness } from "../../site/boats";
import type { Pt } from "../../site/types";
import { OVERDIG, type Zone, type ZoneStats, type ZoneStatus } from "../../site/zones";
import type { IconName } from "../../ui/Icon";

export type Role = "admin" | "collect" | "fisher";
export type Tab = "zones" | "boats" | "records";
export type Selection =
  /** step：業務の流れの3番目（見積もる・断面を読む）を押して開いたとき。その節を見せる */
  | { type: "zone"; id: string; step?: 2 } | { type: "boat"; id: string } | { type: "record"; id: string; notice?: string; later?: RecordInput }
  | { type: "new"; kind: RecordKind; zoneId: string }
  /** 自分で引いた断面。a から b へ */
  | { type: "section"; a: Pt; b: Pt } | null;
export interface ZoneRow { zone: Zone; stats: ZoneStats; fresh: ReturnType<typeof freshness> }

export const ROLES: { id: Role; label: string; icon: IconName; tab: Tab; kind: RecordKind }[] = [
  { id: "admin", label: "漁港の管理者", icon: "anchor", tab: "zones", kind: "dredge" },
  { id: "collect", label: "データ収集", icon: "ship", tab: "boats", kind: "resurvey" },
  { id: "fisher", label: "漁業者", icon: "fish", tab: "zones", kind: "memo" },
];
export const FLOW: Record<Role, string[]> = {
  admin: ["全体を見る", "区画を確かめる", "見積もる", "要望を作る", "進み具合を追う"],
  collect: ["データの新しさを見る", "区画を確かめる", "漁船を選ぶ", "再測深を頼む", "進み具合を追う"],
  fisher: ["漁場と通り道を見る", "区画を確かめる", "断面を読む", "メモを残す", "メモを見返す"],
};
export const STATUS_ICON: Record<ZoneStatus, IconName> = { danger: "alert", caution: "clock", ok: "check", fishing: "fish" };

/** 選んでいる物から、業務の流れのどこにいるか（0から） */
export function stepOf(sel: Selection, tab: Tab, role: Role): number {
  if (sel?.type === "new") return 3;
  if (sel?.type === "record") return 4;
  if (sel?.type === "boat") return role === "collect" ? 2 : 1;
  if (sel?.type === "section") return role === "fisher" ? 2 : 1;
  if (sel?.type === "zone") return sel.step ?? 1;
  return tab === "records" ? 4 : 0;
}

// ---- 値の書き方 ----
export const num = (v: number, digits = 0) => v.toLocaleString("ja-JP", { minimumFractionDigits: digits, maximumFractionDigits: digits });
export const m = (v: number, digits = 1) => (Number.isFinite(v) ? `${v.toFixed(digits)}m` : "—");
export const m3 = (v: number) => `${num(Math.round(v))}m³`;
/** 万円の値。1億を超えたら、億と万に分ける */
export function yen(v: number) {
  const man = Math.round(v);
  return man >= 10_000 ? `${num(Math.floor(man / 10_000))}億${man % 10_000 ? `${num(man % 10_000)}万` : ""}円` : `${num(man)}万円`;
}
export function yearsText(y: number | null) {
  if (y === null) return "—";
  if (y === 0) return "すでに下回る";
  return y < 1 ? `約${Math.max(1, Math.round(y * 12))}か月後` : `約${y.toFixed(1)}年後`;
}
/** 期間の長さ。1年に満たないときは月で書く */
export const spanText = (y: number) => (y < 1 ? `約${Math.max(1, Math.round(y * 12))}か月` : `約${y.toFixed(1)}年`);

/** 記録の下書き。画面に出ている見積もりや水深を、はじめから書き入れておく。先の時期の値なら、メモにそう書く */
export function makeDraft(kind: RecordKind, row: ZoneRow, unitPrice: number, years = 0): RecordInput {
  const { zone: z, stats: s, fresh } = row, when = years ? `${years}年後の見込み` : "";
  if (kind === "dredge") {
    return {
      kind, zoneId: z.id, title: `${z.name}のしゅんせつ`, value: Math.round((s.volume * unitPrice) / 10000), status: "draft",
      memo: `${when && `${when}：`}浅い所 ${m(s.shallow)}／必要水深 ${z.need}m／土量 ${m3(s.volume)}（余掘り${OVERDIG}m込み）`,
    };
  }
  if (kind === "resurvey") return { kind, zoneId: z.id, title: `${z.name}を測り直したい`, value: 30, status: "draft", memo: `今のデータは${fresh.days}日前` };
  return { kind, zoneId: z.id, title: `${z.name}のメモ`, value: Math.round(s.mean * 10) / 10, status: "draft", memo: when && `水深は${when}の平均` };
}
