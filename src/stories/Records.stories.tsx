// 記録の作成・編集。モックAPIにつないだまま、play で操作を再生して振る舞いを確かめる
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, userEvent, within } from "storybook/test";
import { recordsApi, type RecordInput } from "../domain/records";
import { useRecords } from "../react/useRecords";
import { RecordPanel, type RecordTarget } from "../ui/RecordEditor";

function Panel({ start }: { start: RecordTarget }) {
  const store = useRecords();
  const [sel, setSel] = useState<RecordTarget | null>(start);
  return (
    <div className="detail" style={{ width: 380, border: "1px solid var(--line)", borderRadius: 8 }}>
      {sel ? (
        <RecordPanel
          key={sel.type === "record" ? sel.id : "new"}
          target={sel} store={store}
          onSaved={(r) => { if (sel.type === "new") setSel({ type: "record", id: r.id, notice: "保存しました" }); }}
          onDeleted={() => setSel(null)} onZone={() => undefined} onClose={() => setSel(null)}
        />
      ) : <p className="muted pad">選択なし</p>}
    </div>
  );
}

const meta: Meta<typeof Panel> = {
  title: "Components/記録の編集",
  component: Panel,
  // ストーリーごとにモックの記録を初期値に戻す
  beforeEach: () => { recordsApi.reset(); },
  parameters: { layout: "centered" },
};
export default meta;
type Story = StoryObj<typeof meta>;

const drafts: Record<string, RecordInput> = {
  dredge: { kind: "dredge", zoneId: "z-east", title: "東側の通り道の掘り下げ", value: 2733, status: "draft", memo: "浅いところ 6.9m／必要 7.5m／土量 4,555m³（余掘り0.5m込み）" },
  resurvey: { kind: "resurvey", zoneId: "z-berth", title: "西岸壁の前を測り直したい", value: 30, status: "draft", memo: "現在のデータは240日前" },
  memo: { kind: "memo", zoneId: "z-ground", title: "沖の漁場のメモ", value: 18.2, status: "draft", memo: "" },
};

export const しゅんせつ要望を作る: Story = { args: { start: { type: "new", draft: drafts.dredge } } };
export const 再測深を頼む: Story = { args: { start: { type: "new", draft: drafts.resurvey } } };
export const 操業メモを残す: Story = { args: { start: { type: "new", draft: drafts.memo } } };
export const 既存の記録: Story = { args: { start: { type: "record", id: "r-1" } } };
export const 見つからない記録: Story = { args: { start: { type: "record", id: "nope" } } };

export const 保存すると編集に切り替わる: Story = {
  args: { start: { type: "new", draft: drafts.dredge } },
  play: async ({ canvasElement }) => {
    const c = within(canvasElement);
    await userEvent.click(c.getByRole("button", { name: /保存/ }));
    await expect(await c.findByRole("heading", { name: "しゅんせつ要望" })).toBeInTheDocument();
    await expect(c.getByRole("status")).toHaveTextContent("保存しました");
  },
};

export const 入力エラー: Story = {
  args: { start: { type: "new", draft: { ...drafts.dredge, title: "" } } },
  play: async ({ canvasElement }) => {
    const c = within(canvasElement);
    await userEvent.click(c.getByRole("button", { name: /保存/ }));
    await expect(await c.findByText("件名を入れてください")).toBeInTheDocument();
  },
};

export const 別の端末で更新されていた: Story = {
  args: { start: { type: "record", id: "r-1" } },
  play: async ({ canvasElement }) => {
    const c = within(canvasElement);
    await c.findByText(/版 1/);
    recordsApi.touch("r-1");
    await userEvent.click(c.getByRole("button", { name: /保存/ }));
    await expect(await c.findByText(/別の端末で先に更新されていました/)).toBeInTheDocument();
  },
};
