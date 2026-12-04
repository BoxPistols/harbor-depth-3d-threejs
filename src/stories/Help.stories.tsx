// 案内の部品：用語の「？」・初回の案内・使い方・ツアー
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { HelpTip } from "../ui/help/HelpTip";
import { Welcome, type RoleId } from "../ui/help/Welcome";
import { HelpDrawer } from "../ui/help/HelpDrawer";
import { Tour } from "../ui/help/Tour";
import { TERMS } from "../ui/help/glossary";

type Args = { onStart: (r: RoleId) => void; onSkip: () => void; onClose: () => void; onTour: (r: RoleId) => void };
const meta: Meta<Args> = {
  title: "Components/案内",
  parameters: { layout: "padded" },
  args: { onStart: fn(), onSkip: fn(), onClose: fn(), onTour: fn() },
};
export default meta;
type Story = StoryObj<Args>;

export const 用語の説明: Story = {
  render: () => (
    <dl style={{ display: "grid", gap: 8 }}>
      {TERMS.map((t) => <div key={t.id}><dt style={{ display: "inline" }}>{t.word}</dt> <HelpTip id={t.id} /></div>)}
    </dl>
  ),
  play: async ({ canvasElement }) => {
    const c = within(canvasElement);
    await userEvent.click(c.getByRole("button", { name: "必要水深とは" }));
    await expect(c.getByRole("note")).toHaveTextContent("船が底をこすらずに通る");
  },
};

export const 初回の案内: Story = {
  render: (args) => <Welcome onStart={args.onStart} onSkip={args.onSkip} />,
  parameters: { layout: "fullscreen" },
};

export const 使い方_業務の画面: Story = {
  render: (args) => <HelpDrawer page="ops" onClose={args.onClose} onTour={args.onTour} />,
  parameters: { layout: "fullscreen" },
};

export const 使い方_技術ガイド: Story = {
  render: (args) => <HelpDrawer page="guide" onClose={args.onClose} />,
  parameters: { layout: "fullscreen" },
};

export const ツアー: Story = {
  render: (args) => (
    <div style={{ display: "grid", gridTemplateColumns: "200px 1fr", gap: 16, height: 420 }}>
      <div data-tour="a" style={{ border: "1px solid var(--line)", borderRadius: 8, padding: 12 }}>一覧</div>
      <div data-tour="b" style={{ border: "1px solid var(--line)", borderRadius: 8, padding: 12 }}>3Dの地図</div>
      <Tour
        steps={[
          { target: "a", title: "一覧", body: "照らした部品の横に説明が出ます。" },
          { target: "b", title: "3Dの地図", body: "← → で移動、Escで終わります。" },
        ]}
        onClose={args.onClose}
      />
    </div>
  ),
  parameters: { layout: "fullscreen" },
};
