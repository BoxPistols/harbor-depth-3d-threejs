// 案内（ツアー）の説明が指す部品が、どれも画面のどこかにあること
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { tourSteps, type TourTools } from "./tours";

const nothing = () => {};
const TOOLS: TourTools = { setTab: nothing, setSel: nothing, home: nothing, look: nothing, urgent: { id: "a", name: "甲" }, stalest: { id: "b", name: "乙", days: 40 } };
const source = readdirSync("src", { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".tsx")).map((f) => readFileSync(`src/${f}`, "utf8")).join("\n");

describe("立場ごとの案内", () => {
  it.each(["admin", "collect", "fisher"] as const)("%s：説明の対象が画面にある", (role) => {
    for (const { target } of tourSteps(role, TOOLS)) expect(source, target).toMatch(new RegExp(`(?:data-tour|tour)="${target}"`));
  });
});
