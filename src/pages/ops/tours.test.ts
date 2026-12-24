// 案内（ツアー）の説明が指す部品が、どれも画面のどこかにあること
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { tourSteps, type TourTools } from "./tours";

const nothing = () => {};
const TOOLS: TourTools = { setTab: nothing, setSel: nothing, home: nothing, look: nothing, compact: false, touch: false, board: nothing, urgent: { id: "a", name: "甲" }, stalest: { id: "b", name: "乙", days: 40 } };
const source = readdirSync("src", { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".tsx")).map((f) => readFileSync(`src/${f}`, "utf8")).join("\n");

describe("立場ごとの案内", () => {
  describe.each([["広い画面", false], ["携帯の画面", true]] as const)("%s", (_, compact) => {
    it.each(["admin", "collect", "fisher"] as const)("%s：説明の対象が画面にある", (role) => {
      for (const { target } of tourSteps(role, { ...TOOLS, compact })) expect(source, target).toMatch(new RegExp(`(?:data-tour|tour)="${target}"`));
    });
  });

  it("携帯の画面では、見出しにある操作の説明は、それを入れたメニューのボタンを照らす", () => {
    const targets = tourSteps("admin", { ...TOOLS, compact: true }).map((s) => s.target);
    expect(targets).toContain("menu");
    expect(targets).not.toContain("roles");
    expect(targets).not.toContain("dive-tab");
  });

  it("携帯の画面では、流れの説明から前へ戻ると、区画を選び直して詳細を出す", () => {
    const picked: unknown[] = [], steps = tourSteps("admin", { ...TOOLS, compact: true, setSel: (s) => picked.push(s) });
    const run = (target: string) => { picked.length = 0; steps.find((s) => s.target === target)!.before!(); return picked.at(-1); };
    expect(run("flow")).toBeNull();
    expect(run("actions")).toEqual({ type: "zone", id: "a" });
  });
});
