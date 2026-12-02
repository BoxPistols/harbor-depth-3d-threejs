import { beforeEach, describe, expect, it } from "vitest";
import { ConflictError, ValidationError, recordsApi } from "./records";

describe("記録のモックAPI", () => {
  beforeEach(() => recordsApi.reset());
  it("作成すると先頭に入り、版は1", async () => {
    const r = await recordsApi.create({ kind: "memo", zoneId: "z-ground", title: "反応あり", value: 18, status: "draft", memo: "" });
    expect(r.version).toBe(1);
    expect((await recordsApi.list())[0].id).toBe(r.id);
  });
  it("件名が空なら422相当のエラー", async () => {
    await expect(recordsApi.create({ kind: "memo", zoneId: "z-ground", title: " ", value: null, status: "draft", memo: "" })).rejects.toBeInstanceOf(ValidationError);
  });
  it("版が古ければ409相当のエラーで、最新を返す", async () => {
    const [first] = await recordsApi.list();
    recordsApi.touch(first.id);
    const err = await recordsApi.update(first.id, { status: "done" }, first.version).catch((e) => e);
    expect(err).toBeInstanceOf(ConflictError);
    expect((err as ConflictError).latest.version).toBe(first.version + 1);
  });
  it("更新すると版が1増える", async () => {
    const [first] = await recordsApi.list();
    const r = await recordsApi.update(first.id, { status: "done" }, first.version);
    expect(r.version).toBe(first.version + 1);
  });
});
