// 海のシェーダーを、段階ごとに1つのストーリーで学ぶ。
// つまみ（Controls）の名前はそのまま uniform の名前。値を動かして、見た目の変化で式の意味をつかむ
import type { Meta, StoryObj } from "@storybook/react-vite";
import { OceanCanvas } from "./OceanCanvas";
import type { OceanStep } from "./types";
import { s1, s2, s3, s4, s5, s6, s7 } from "./steps";

type Args = Record<string, number | boolean> & { wireframe: boolean; height: number };

const meta: Meta<Args> = {
  title: "学習/海のシェーダー",
  parameters: { layout: "fullscreen" },
  args: { wireframe: false, height: 520 },
  argTypes: {
    wireframe: { control: "boolean", description: "網目で表示する（頂点の動きを見る）" },
    height: { control: { type: "range", min: 320, max: 900, step: 20 }, description: "表示の高さ" },
  },
};
export default meta;
type Story = StoryObj<Args>;

/** 段階の定義から、つまみの初期値・種類・説明を作る */
// name はストーリーごとに直接書く（Storybook は名前をファイルから静的に読むので、関数の戻り値の name は一覧に出ない）
function storyOf(step: OceanStep, override: { args?: Partial<Args> } = {}): Story {
  const args: Record<string, number> = {};
  const argTypes: Story["argTypes"] = {};
  for (const [key, p] of Object.entries(step.params)) {
    args[key] = p.value;
    argTypes[key] = p.options
      ? {
        control: { type: "inline-radio", labels: Object.fromEntries(Object.entries(p.options).map(([k, v]) => [v, k])) },
        options: Object.values(p.options),
        description: p.label,
      }
      : { control: { type: "range", min: p.min, max: p.max, step: p.step }, description: p.label };
  }
  return {
    args: { ...args, ...override.args },
    argTypes,
    parameters: { docs: { description: { story: step.summary } } },
    render: ({ wireframe, height, ...rest }) => (
      <OceanCanvas step={step} values={rest as Record<string, number>} wireframe={wireframe} height={height} />
    ),
  };
}

export const UVで色を付ける: Story = { ...storyOf(s1), name: "1 UVで色を付けて動かす" };
export const sin波で頂点を動かす: Story = { ...storyOf(s2), name: "2 sin波で頂点を動かす" };
export const ノイズとfBm: Story = { ...storyOf(s3), name: "3 ノイズとfBm" };
export const 法線を3つの方法で出す: Story = { ...storyOf(s4), name: "4 法線を3つの方法で出す" };
/** 見比べ用：dFdx は三角形ごとに平らになる。分割を40に粗くして見やすくしている（解析的微分なら同じ分割でもなめらか） */
export const 法線_dFdx: Story = { ...storyOf({ ...s4, segments: 40 }, { args: { uNormalMode: 2 } }), name: "4b 法線：dFdx（面がカクつく）" };
/** 見比べ用：差分法のずらし幅が波長に近いと、細かい波の傾きが消える */
export const 法線_差分法の幅が大きい: Story = { ...storyOf(s4, { args: { uNormalMode: 0, uEps: 0.8 } }), name: "4c 法線：差分法のずらし幅が大きい" };
export const 光を当てる: Story = { ...storyOf(s5), name: "5 光を当てる" };
export const Gerstner波: Story = { ...storyOf(s6), name: "6 Gerstner波" };
export const 仕上げ: Story = { ...storyOf(s7), name: "7 仕上げ（さざ波・泡・色・霧）" };
export const 仕上げ_夜: Story = { ...storyOf(s7, { args: { uNight: 1 } }), name: "7b 仕上げ：夜" };
