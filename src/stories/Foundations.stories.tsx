// Foundations：色（意味の色・水深の段階）とアイコン。
// 画面（CSS 変数）と 3D（Three.js の直書きの色）を並べ、意味が同じ色の食い違いを見えるようにする
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useEffect, useState } from "react";
import { ICON_NAMES, Icon } from "../ui/Icon";
import { LEGEND } from "../scene/terrain";
import { STATUS_COLOR } from "../scene/overlays";
import { MAX_DEPTH } from "../scene/depth";

const meta: Meta = { title: "Foundations/色とアイコン", parameters: { layout: "padded" } };
export default meta;

const TOKENS = [
  ["地と面", ["--bg", "--surface", "--sunken", "--line", "--glass"]],
  ["文字", ["--fg", "--muted", "--on-accent"]],
  ["操作", ["--accent", "--accent-soft", "--focus"]],
  ["業務の意味", ["--danger", "--danger-soft", "--caution", "--caution-soft", "--ok", "--ok-soft", "--boat", "--boat-soft", "--done", "--done-soft"]],
  ["図", ["--chart", "--chart-area", "--start"]],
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

const PAIRS: { label: string; css: string; three: string }[] = [
  { label: "下回る", css: "--danger", three: STATUS_COLOR.danger },
  { label: "注意", css: "--caution", three: STATUS_COLOR.caution },
  { label: "問題なし", css: "--ok", three: STATUS_COLOR.ok },
  { label: "漁船の航跡", css: "--boat", three: "#7cc35a" },
  { label: "選んでいるもの", css: "--accent", three: "#37c2e3" },
];

export const 画面と3Dの意味の色: StoryObj = {
  name: "画面と3Dの意味の色（並べ比べ）",
  parameters: { docs: { description: { story: "左が画面の CSS 変数、右が 3D の直書きの色。トークンを1か所にまとめると、左右は同じ値から作られる（docs/design-system.md の 2.1）。" } } },
  render: () => {
    const v = useComputed(PAIRS.map((p) => p.css));
    return (
      <table style={{ borderCollapse: "collapse" }}>
        <thead><tr><th style={{ textAlign: "left", padding: 6 }}>意味</th><th style={{ padding: 6 }}>画面（CSS）</th><th style={{ padding: 6 }}>3D（Three.js）</th></tr></thead>
        <tbody>
          {PAIRS.map((p) => (
            <tr key={p.label}>
              <td style={{ padding: 6 }}>{p.label}</td>
              <td style={{ padding: 6 }}><Swatch color={`var(${p.css})`} label={p.css} sub={v[p.css]} /></td>
              <td style={{ padding: 6 }}><Swatch color={p.three} label="3D" sub={p.three} /></td>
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
