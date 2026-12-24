import { describe, expect, it } from "vitest";
import { ZONES } from "../../site/zones";
import { showLength, showScenes, type ShowScene } from "./showcase";

const lasting = (...ms: number[]) => ms.map((v) => ({ ms: v }) as ShowScene);

describe("展示会モードの長さ", () => {
  it("入口に書く場面の数と時間が、実際の場面と合う", () => {
    const scenes = showScenes(ZONES[0]);
    expect(scenes).toHaveLength(7);
    expect(showLength(scenes)).toBe("約1分40秒");
  });
  it("10秒単位に丸め、ちょうどの分では秒を書かない", () => {
    expect(showLength(lasting(59_000))).toBe("約1分");
    expect(showLength(lasting(60_000, 60_000, 30_000))).toBe("約2分30秒");
  });
});
