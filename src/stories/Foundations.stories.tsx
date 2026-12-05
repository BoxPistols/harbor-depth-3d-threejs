// Foundations：色（意味の色・水深の段階）とアイコン。
// 色はすべて src/design/tokens.ts から作る。意味ごとに、画面の文字・淡い地・3D の印を並べる
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useEffect, useState } from "react";
import { ICON_NAMES, Icon } from "../ui/Icon";
import { LEGEND } from "../scene/terrain";
import { MAX_DEPTH } from "../scene/depth";

const meta: Meta = { title: "Foundations/色とアイコン", parameters: { layout: "padded" } };
export default meta;

const TOKENS = [
  ["地と面", ["--bg", "--surface", "--sunken", "--line", "--glass"]],
  ["文字", ["--fg", "--muted", "--on-accent"]],
  ["操作", ["--accent", "--accent-soft", "--focus"]],
  ["業務の意味", ["--danger", "--danger-soft", "--caution", "--caution-soft", "--ok", "--ok-soft", "--boat", "--boat-soft", "--done", "--done-soft"]],
  ["図", ["--chart", "--chart-area", "--start"]],
  ["3D の印", ["--danger-mark", "--caution-mark", "--ok-mark", "--safe-mark", "--boat-mark", "--selected-mark"]],
] as const;

/** テーマが切り替わったら、計算済みの値を読み直す */
function useComputed(names: readonly string[]) {
  const [values, setValues] = useState<Record<string, string>>({});
  useEffect(() => {
    const read = () => setValues(Object.fromEntries(names.map((n) => [n, getComputedStyle(document.documentElement).getPropertyValue(n).trim()])));
    read();
    const mo = new MutationObserver(read);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => mo.disconnect();
  }, [names]);
  return values;
}

function Swatch({ color, label, sub }: { color: string; label: string; sub?: string }) {
  return (
    <figure style={{ margin: 0, display: "grid", gap: 4, width: 132 }}>
      <span style={{ height: 48, borderRadius: 8, border: "1px solid var(--line)", background: color }} />
      <figcaption style={{ fontSize: 12 }}><b>{label}</b><br /><span style={{ color: "var(--muted)" }}>{sub ?? color}</span></figcaption>
    </figure>
  );
}

export const 色のトークン: StoryObj = {
  render: () => {
    const all = TOKENS.flatMap(([, names]) => names);
    const v = useComputed(all);
    return (
      <div style={{ display: "grid", gap: 20 }}>
        {TOKENS.map(([group, names]) => (
          <section key={group}>
            <h3 style={{ margin: "0 0 8px" }}>{group}</h3>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
              {names.map((n) => <Swatch key={n} color={`var(${n})`} label={n} sub={v[n]} />)}
            </div>
          </section>
        ))}
      </div>
    );
  },
};

/** 意味ごとの3つの役割：文字（fg）・淡い地（soft）・3D の印（mark）。無い役割は空ける */
const ROLES: { label: string; fg?: string; soft?: string; mark: string }[] = [
  { label: "下回る", fg: "--danger", soft: "--danger-soft", mark: "--danger-mark" },
  { label: "注意", fg: "--caution", soft: "--caution-soft", mark: "--caution-mark" },
  { label: "問題なし・漁場", fg: "--ok", soft: "--ok-soft", mark: "--ok-mark" },
  { label: "余裕あり", mark: "--safe-mark" },
  { label: "漁船の航跡", fg: "--boat", soft: "--boat-soft", mark: "--boat-mark" },
  { label: "選んでいるもの", fg: "--accent", soft: "--accent-soft", mark: "--selected-mark" },
];

export const 画面と3Dの意味の色: StoryObj = {
  name: "画面と3Dの意味の色（役割ごと）",
  parameters: { docs: { description: { story: "どれも src/design/tokens.ts から作った CSS 変数。3D の面と線は mark と同じ値を THREE.Color にして使う（src/design/three.ts）。文字は読める濃さ、3D の印は光が当たる面で見える明るさなので、同じ意味でも値が違う。" } } },
  render: () => {
    const names = ROLES.flatMap((r) => [r.fg, r.soft, r.mark]).filter((n): n is string => !!n);
    const v = useComputed(names);
    const cell = (n?: string) => <td style={{ padding: 6 }}>{n ? <Swatch color={`var(${n})`} label={n} sub={v[n]} /> : null}</td>;
    return (
      <table style={{ borderCollapse: "collapse" }}>
        <thead><tr>{["意味", "文字（fg）", "淡い地（soft）", "3D の印（mark）"].map((h) => <th key={h} style={{ textAlign: "left", padding: 6 }}>{h}</th>)}</tr></thead>
        <tbody>
          {ROLES.map((r) => (
            <tr key={r.label}>
              <td style={{ padding: 6 }}>{r.label}</td>
              {cell(r.fg)}{cell(r.soft)}{cell(r.mark)}
            </tr>
          ))}
        </tbody>
      </table>
    );
  },
};

export const 水深の段階: StoryObj = {
  render: () => (
    <div style={{ display: "grid", gap: 12, maxWidth: 640 }}>
      <div style={{ height: 24, borderRadius: 6, background: `linear-gradient(90deg, ${LEGEND.join(",")})` }} />
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "var(--muted)" }}><span>0m（浅い）</span><span>{MAX_DEPTH}m（深い）</span></div>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
        {LEGEND.map((c, i) => <Swatch key={c} color={c} label={`${Math.round((MAX_DEPTH * i) / (LEGEND.length - 1))}m`} sub={c} />)}
      </div>
    </div>
  ),
};

export const アイコン: StoryObj = {
  render: () => (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(96px, 1fr))", gap: 12 }}>
      {ICON_NAMES.map((n) => (
        <div key={n} style={{ display: "grid", justifyItems: "center", gap: 6, padding: 10, border: "1px solid var(--line)", borderRadius: 8 }}>
          <Icon name={n} size={24} />
          <code style={{ fontSize: 12 }}>{n}</code>
        </div>
      ))}
    </div>
  ),
};
