// @vitest-environment jsdom
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { recordsApi, type RecordInput } from "../domain/records";
import { useRecords } from "../react/useRecords";
import { RecordPanel, type RecordTarget } from "./RecordEditor";

// OpsPage と同じつなぎ方：保存したらその記録を選び直し、削除したら選択を外す
function Harness({ start, onDirty }: { start: RecordTarget; onDirty?: (dirty: boolean) => void }) {
  const store = useRecords();
  const [sel, setSel] = useState<RecordTarget | null>(start);
  return (
    <>
      <ul aria-label="記録の一覧">{store.records.map((r) => <li key={r.id}>{r.title}</li>)}</ul>
      {sel ? (
        <RecordPanel
          key={sel.type === "record" ? sel.id : "new"}
          target={sel} store={store}
          onSaved={(r, later) => { if (sel.type === "new") setSel({ type: "record", id: r.id, notice: "保存しました", later }); }}
          onDeleted={() => setSel(null)}
          onZone={() => undefined}
          onClose={() => setSel(null)} onDirty={onDirty}
        />
      ) : <p>選択なし</p>}
    </>
  );
}

const draft: RecordInput = {
  kind: "dredge", zoneId: "z-east", title: "東側の通り道の掘り下げ", value: 2733, status: "draft",
  memo: "浅いところ 6.9m／必要 7.5m／土量 4,555m³（余掘り0.5m込み）",
};
const titleInput = () => screen.getByRole("textbox", { name: /件名/ });
const saveButton = () => screen.getByRole("button", { name: /保存/ });
const list = () => screen.getByRole("list", { name: "記録の一覧" });

let errors: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  // jsdomには画面の条件（指で操作する端末か）を調べる仕組みが無い
  window.matchMedia = () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }) as unknown as MediaQueryList;
  recordsApi.reset();
  errors = vi.spyOn(console, "error");
});
afterEach(() => {
  cleanup();
  // 落ちたり、Reactが警告を出したりしていないこと
  expect(errors).not.toHaveBeenCalled();
  errors.mockRestore();
});

describe("記録の作成", () => {
  it("下書きを保存すると、落ちずにその記録の編集に切り替わり、一覧にも入る", async () => {
    const user = userEvent.setup();
    render(<Harness start={{ type: "new", draft }} />);
    expect(screen.getByRole("heading", { name: "しゅんせつ要望を作る" })).toBeTruthy();
    await user.click(saveButton());
    expect(await screen.findByRole("heading", { name: "しゅんせつ要望" })).toBeTruthy();
    expect(screen.getByText(/版 1/)).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("保存しました");
    expect((titleInput() as HTMLInputElement).value).toBe(draft.title);
    await waitFor(() => expect(within(list()).getByText(draft.title)).toBeTruthy());
    expect((await recordsApi.list()).filter((r) => r.title === draft.title)).toHaveLength(1);
  });

  it("⌘+Enterでも保存できる", async () => {
    const user = userEvent.setup();
    render(<Harness start={{ type: "new", draft }} />);
    await user.click(titleInput());
    await user.keyboard("{Meta>}{Enter}{/Meta}");
    expect(await screen.findByRole("heading", { name: "しゅんせつ要望" })).toBeTruthy();
  });

  it("Enterだけでは保存しない（変換の確定に使うため）", async () => {
    const user = userEvent.setup();
    render(<Harness start={{ type: "new", draft }} />);
    await user.type(titleInput(), "{Enter}");
    await new Promise((r) => setTimeout(r, 300));
    expect(screen.getByRole("heading", { name: "しゅんせつ要望を作る" })).toBeTruthy();
    expect((await recordsApi.list()).length).toBe(3);
  });

  it("件名が空ならエラーを出し、作らない", async () => {
    const user = userEvent.setup();
    render(<Harness start={{ type: "new", draft }} />);
    await user.clear(titleInput());
    await user.click(saveButton());
    expect(await screen.findByText("件名を入れてください")).toBeTruthy();
    expect(titleInput().getAttribute("aria-invalid")).toBe("true");
    expect((await recordsApi.list()).length).toBe(3);
  });

  it("入力が不正なら、APIに送らずその場で理由を出す（「保存しています」で待たせない）", async () => {
    const user = userEvent.setup();
    const create = vi.spyOn(recordsApi, "create");
    render(<Harness start={{ type: "new", draft }} />);
    await user.clear(titleInput());
    await user.click(saveButton());
    // 送る前に知らせるので、待たずにすぐ出る
    expect(screen.getByText("件名を入れてください")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("入力を確認してください");
    expect(create).not.toHaveBeenCalled();
    create.mockRestore();
  });

  it("値を空にすると値なしで保存できる", async () => {
    const user = userEvent.setup();
    render(<Harness start={{ type: "new", draft }} />);
    await user.clear(screen.getByRole("spinbutton"));
    await user.click(saveButton());
    await screen.findByRole("heading", { name: "しゅんせつ要望" });
    expect((await recordsApi.list())[0].value).toBeNull();
  });
});

describe("記録の更新", () => {
  it("保存すると版が上がり、一覧の件名も変わる", async () => {
    const user = userEvent.setup();
    render(<Harness start={{ type: "record", id: "r-1" }} />);
    await screen.findByText(/版 1/);
    await user.clear(titleInput());
    await user.type(titleInput(), "件名を変えた");
    await user.click(saveButton());
    expect(await screen.findByText(/版 2/)).toBeTruthy();
    await waitFor(() => expect(within(list()).getByText("件名を変えた")).toBeTruthy());
    expect((await recordsApi.get("r-1")).title).toBe("件名を変えた");
  });

  it("作ってから続けて2回保存できる", async () => {
    const user = userEvent.setup();
    render(<Harness start={{ type: "new", draft }} />);
    await user.click(saveButton());
    await screen.findByText(/版 1/);
    await user.selectOptions(screen.getByRole("combobox", { name: /状態/ }), "submitted");
    await user.click(saveButton());
    expect(await screen.findByText(/版 2/)).toBeTruthy();
    expect((await recordsApi.list())[0].status).toBe("submitted");
  });

  it("別の端末で先に更新されていたら、最新を読み込んで知らせる", async () => {
    const user = userEvent.setup();
    render(<Harness start={{ type: "record", id: "r-1" }} />);
    await screen.findByText(/版 1/);
    await user.click(screen.getByText("モックAPIの動き"));
    await user.click(screen.getByRole("button", { name: /別の端末で更新/ }));
    await user.click(saveButton());
    expect(await screen.findByText(/別の端末で先に更新されていました/)).toBeTruthy();
    expect((screen.getByRole("textbox", { name: /申し送り/ }) as HTMLTextAreaElement).value).toContain("別の端末で追記");
    // 読み込んだ版で保存し直せる
    await user.click(saveButton());
    expect(await screen.findByText(/版 3/)).toBeTruthy();
  });

  it("別の端末で消されていたら、落ちずに知らせる", async () => {
    const user = userEvent.setup();
    render(<Harness start={{ type: "record", id: "r-1" }} />);
    await screen.findByText(/版 1/);
    await recordsApi.remove("r-1");
    await user.click(saveButton());
    expect(await screen.findByText("記録が見つかりません")).toBeTruthy();
  });
});

describe("保存を待つ間の操作", () => {
  const memo = () => screen.getByRole("textbox", { name: /申し送り/ }) as HTMLTextAreaElement;

  it("書き足した分は残り、保存していないことを知らせる。もう一度保存すると入る", async () => {
    const user = userEvent.setup(), onDirty = vi.fn();
    render(<Harness start={{ type: "record", id: "r-1" }} onDirty={onDirty} />);
    await screen.findByText(/版 1/);
    await user.click(saveButton());
    await user.type(memo(), "追記");
    expect(await screen.findByText(/あとから書き足した分は、まだ保存していません/)).toBeTruthy();
    expect(onDirty).toHaveBeenLastCalledWith(true);
    expect((await recordsApi.get("r-1")).memo).not.toContain("追記");
    await user.click(saveButton());
    expect(await screen.findByText(/版 3/)).toBeTruthy();
    expect((await recordsApi.get("r-1")).memo).toContain("追記");
    expect(onDirty).toHaveBeenLastCalledWith(false);
  });

  it("新しい記録でも、編集のフォームに替わったあとに書き足した分が残る", async () => {
    const user = userEvent.setup(), onDirty = vi.fn();
    render(<Harness start={{ type: "new", draft }} onDirty={onDirty} />);
    await user.click(saveButton());
    await user.type(memo(), "追記");
    expect(await screen.findByText(/版 1/)).toBeTruthy();
    expect(memo().value).toContain("追記");
    expect(screen.getByRole("status").textContent).toContain("まだ保存していません");
    expect(onDirty).toHaveBeenLastCalledWith(true);
  });

  it("閉じていたら、一覧にだけ入り、フォームは開き直さない", async () => {
    const user = userEvent.setup();
    render(<Harness start={{ type: "new", draft }} />);
    await user.click(saveButton());
    await user.click(screen.getByRole("button", { name: "閉じる" }));
    await waitFor(() => expect(within(list()).getByText(draft.title)).toBeTruthy());
    expect(screen.getByText("選択なし")).toBeTruthy();
  });
});

describe("記録の削除", () => {
  it("2回押すと消え、一覧からも無くなる", async () => {
    const user = userEvent.setup();
    render(<Harness start={{ type: "record", id: "r-2" }} />);
    await screen.findByText(/版 1/);
    await user.click(screen.getByRole("button", { name: "削除" }));
    expect((await recordsApi.list()).length).toBe(3);
    await user.click(screen.getByRole("button", { name: "もう一度押すと削除" }));
    expect(await screen.findByText("選択なし")).toBeTruthy();
    await waitFor(() => expect(within(list()).queryByText("西岸壁の前を測り直したい")).toBeNull());
    await expect(recordsApi.get("r-2")).rejects.toThrow();
  });

  it("作った記録をすぐ消せる", async () => {
    const user = userEvent.setup();
    render(<Harness start={{ type: "new", draft }} />);
    await user.click(saveButton());
    await screen.findByText(/版 1/);
    await user.click(screen.getByRole("button", { name: "削除" }));
    await user.click(screen.getByRole("button", { name: "もう一度押すと削除" }));
    expect(await screen.findByText("選択なし")).toBeTruthy();
    expect((await recordsApi.list()).length).toBe(3);
  });

  it("すでに消されていたら、落ちずに知らせる", async () => {
    const user = userEvent.setup();
    render(<Harness start={{ type: "record", id: "r-2" }} />);
    await screen.findByText(/版 1/);
    await recordsApi.remove("r-2");
    await user.click(screen.getByRole("button", { name: "削除" }));
    await user.click(screen.getByRole("button", { name: "もう一度押すと削除" }));
    expect(await screen.findByText("記録が見つかりません")).toBeTruthy();
  });
});

describe("記録の表示", () => {
  it("読み込み中は案内を出し、読めたら編集に切り替わる", async () => {
    render(<Harness start={{ type: "record", id: "r-3" }} />);
    expect(screen.getByText("記録を読み込んでいます")).toBeTruthy();
    expect(await screen.findByRole("heading", { name: "操業メモ" })).toBeTruthy();
  });

  it("無い記録を選んでも落ちず、全体に戻れる", async () => {
    const user = userEvent.setup();
    render(<Harness start={{ type: "record", id: "nope" }} />);
    expect(await screen.findByText("記録が見つかりません")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: /全体に戻る/ }));
    expect(screen.getByText("選択なし")).toBeTruthy();
  });
});
