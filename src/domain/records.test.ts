import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ConflictError, NotFoundError, ValidationError, dateOf, dropRecord, recordsApi, upsertRecord, validate,
  type HarborRecord, type RecordInput,
} from "./records";

const input = (over: Partial<RecordInput> = {}): RecordInput =>
  ({ kind: "memo", zoneId: "z-ground", title: "反応あり", value: 18, status: "draft", memo: "", ...over });

describe("記録のモックAPI", () => {
  beforeEach(() => recordsApi.reset());

  describe("一覧・取得", () => {
    it("初期データが返り、返り値を書き換えても中身は変わらない", async () => {
      const list = await recordsApi.list();
      expect(list.length).toBe(3);
      list[0].title = "書き換え";
      expect((await recordsApi.list())[0].title).not.toBe("書き換え");
    });
    it("idで1件取れる。無ければ404相当", async () => {
      const [first] = await recordsApi.list();
      expect((await recordsApi.get(first.id)).title).toBe(first.title);
      await expect(recordsApi.get("nope")).rejects.toBeInstanceOf(NotFoundError);
    });
  });

  describe("作成", () => {
    it("先頭に入り、版は1・更新日は今日", async () => {
      const r = await recordsApi.create(input());
      expect(r.version).toBe(1);
      expect(r.updatedAt).toBe(dateOf(new Date()));
      expect((await recordsApi.list())[0].id).toBe(r.id);
    });
    it("続けて作ってもidが重ならない", async () => {
      const [a, b] = await Promise.all([recordsApi.create(input()), recordsApi.create(input())]);
      expect(a.id).not.toBe(b.id);
      expect((await recordsApi.list()).length).toBe(5);
    });
    it("件名の前後の空白は落とす", async () => {
      expect((await recordsApi.create(input({ title: "  反応あり  " }))).title).toBe("反応あり");
    });
    it("値は空（null）でも作れる", async () => {
      expect((await recordsApi.create(input({ value: null }))).value).toBeNull();
    });
    it.each([
      ["件名が空", { title: " " }, "title"],
      ["件名が61文字", { title: "あ".repeat(61) }, "title"],
      ["値が負", { value: -1 }, "value"],
      ["値が数でない", { value: Number.NaN }, "value"],
    ] as const)("%sなら422相当で、何も増えない", async (_, over, field) => {
      const err = await recordsApi.create(input(over)).catch((e) => e);
      expect(err).toBeInstanceOf(ValidationError);
      expect((err as ValidationError).fields[field]).toBeTruthy();
      expect((await recordsApi.list()).length).toBe(3);
    });
  });

  describe("更新", () => {
    it("版が1増え、変えた項目だけ変わる", async () => {
      const [first] = await recordsApi.list();
      const r = await recordsApi.update(first.id, { status: "done" }, first.version);
      expect(r.version).toBe(first.version + 1);
      expect(r.status).toBe("done");
      expect(r.title).toBe(first.title);
      expect((await recordsApi.get(first.id)).status).toBe("done");
    });
    it("id・種類・版は書き換えられない", async () => {
      const [first] = await recordsApi.list();
      const r = await recordsApi.update(first.id, { id: "x", kind: "memo", version: 99 } as never, first.version);
      expect(r.id).toBe(first.id);
      expect(r.kind).toBe(first.kind);
      expect(r.version).toBe(first.version + 1);
    });
    it("版が古ければ409相当のエラーで、最新を返す", async () => {
      const [first] = await recordsApi.list();
      recordsApi.touch(first.id);
      const err = await recordsApi.update(first.id, { status: "done" }, first.version).catch((e) => e);
      expect(err).toBeInstanceOf(ConflictError);
      expect((err as ConflictError).latest.version).toBe(first.version + 1);
    });
    it("無い記録は404相当", async () => {
      await expect(recordsApi.update("nope", { status: "done" }, 1)).rejects.toBeInstanceOf(NotFoundError);
    });
    it("入力が不正なら422相当で、保存済みの内容は変わらない", async () => {
      const [first] = await recordsApi.list();
      await expect(recordsApi.update(first.id, { title: "" }, first.version)).rejects.toBeInstanceOf(ValidationError);
      const after = await recordsApi.get(first.id);
      expect(after.title).toBe(first.title);
      expect(after.version).toBe(first.version);
    });
    it("作った直後の記録をそのまま更新できる", async () => {
      const r = await recordsApi.create(input());
      const u = await recordsApi.update(r.id, { memo: "追記" }, r.version);
      expect(u.memo).toBe("追記");
      expect(u.version).toBe(2);
    });
  });

  describe("削除", () => {
    it("消すと一覧から無くなり、取得は404相当", async () => {
      const [first] = await recordsApi.list();
      await recordsApi.remove(first.id);
      expect((await recordsApi.list()).some((r) => r.id === first.id)).toBe(false);
      await expect(recordsApi.get(first.id)).rejects.toBeInstanceOf(NotFoundError);
    });
    it("無い記録を消すと404相当で、ほかは消えない", async () => {
      await expect(recordsApi.remove("nope")).rejects.toBeInstanceOf(NotFoundError);
      expect((await recordsApi.list()).length).toBe(3);
    });
  });
});

describe("保存先（localStorage）からの読み込み", () => {
  const store = new Map<string, string>();
  const fake = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
    removeItem: (k: string) => { store.delete(k); },
    clear: () => store.clear(), key: () => null, length: 0,
  };
  const fresh = async () => { vi.resetModules(); return (await import("./records")).recordsApi; };
  beforeEach(() => { store.clear(); vi.stubGlobal("localStorage", fake); });
  afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

  it("保存した記録を次に開いたときに読める", async () => {
    const a = await fresh();
    a.reset();
    const r = await a.create(input({ title: "残る記録" }));
    const b = await fresh();
    expect((await b.get(r.id)).title).toBe("残る記録");
  });
  it("2つのタブで保存しても、先に保存した記録が消えない", async () => {
    const a = await fresh(), b = await fresh();
    await a.create(input({ title: "タブA" }));
    await b.create(input({ title: "タブB" }));
    for (const tab of [a, b]) expect((await tab.list()).map((r) => r.title).slice(0, 2)).toEqual(["タブB", "タブA"]);
  });
  it("別のタブで先に更新された記録は、上書きせずにぶつかったと知らせる", async () => {
    const a = await fresh(), b = await fresh(), [first] = await b.list();
    await a.update(first.id, { memo: "先に更新" }, first.version);
    await expect(b.update(first.id, { memo: "あとから" }, first.version)).rejects.toMatchObject({ latest: { memo: "先に更新" } });
  });
  it("保存できない環境では、この画面の間だけ持つ", async () => {
    const a = await fresh();
    await a.create(input({ title: "保存できた記録" }));
    vi.stubGlobal("localStorage", { ...fake, setItem: () => { throw new Error("QuotaExceeded"); } });
    await a.create(input({ title: "保存できない記録" }));
    expect((await a.list())[0].title).toBe("保存できない記録");
  });
  it("壊れたJSONなら初期データで始める", async () => {
    store.set("harbor-records-v1", "{壊れ");
    expect((await (await fresh()).list()).length).toBe(3);
  });
  it("配列でなければ初期データ、形の合わない行は捨てる", async () => {
    store.set("harbor-records-v1", JSON.stringify({ a: 1 }));
    expect((await (await fresh()).list()).length).toBe(3);
    const ok: HarborRecord = { id: "r-ok", kind: "memo", zoneId: "z-ground", title: "ok", value: null, status: "draft", memo: "", updatedAt: "2026-12-01", version: 1 };
    store.set("harbor-records-v2", JSON.stringify([ok, null, { id: "r-bad", title: null }]));
    expect((await (await fresh()).list()).map((r) => r.id)).toEqual(["r-ok"]);
  });
});

describe("更新日", () => {
  afterEach(() => { vi.unstubAllEnvs(); });
  it("端末の日付で数える。日本の朝8時は、世界標準時ではまだ前の日", () => {
    vi.stubEnv("TZ", "Asia/Tokyo");
    expect(dateOf(new Date("2026-12-24T23:00:00Z"))).toBe("2026-12-25");
  });
});

describe("一覧の写しを直す関数", () => {
  const rec = (id: string, title = id): HarborRecord =>
    ({ id, kind: "memo", zoneId: "z-ground", title, value: null, status: "draft", memo: "", updatedAt: "2026-12-01", version: 1 });
  it("無ければ先頭に入れ、あれば置き換える", () => {
    const list = [rec("a"), rec("b")];
    expect(upsertRecord(list, rec("c")).map((r) => r.id)).toEqual(["c", "a", "b"]);
    expect(upsertRecord(list, rec("b", "新")).map((r) => r.title)).toEqual(["a", "新"]);
  });
  it("取り除く", () => {
    expect(dropRecord([rec("a"), rec("b")], "a").map((r) => r.id)).toEqual(["b"]);
  });
  it("入力チェックは問題なければ空", () => {
    expect(validate({ kind: "memo", title: "a", value: 0 })).toEqual({});
  });
});
