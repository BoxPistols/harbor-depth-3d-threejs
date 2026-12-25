import { describe, expect, it } from "vitest";
import { densityOf, tierFrom, tierOf } from "./quality";

const device = { name: "ANGLE (NVIDIA GeForce RTX 3060)", touch: false, floats: true, maxTexture: 16384 };

describe("描き込みの段", () => {
  it("CPU で描く環境は low", () => {
    for (const name of [
      "ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)",
      "llvmpipe (LLVM 15.0.7, 256 bits)", "ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11 vs_5_0 ps_5_0)",
    ]) expect(tierOf({ ...device, name })).toBe("low");
  });

  it("小数の画像に描けない端末と、画像の上限が小さい端末は low", () => {
    expect(tierOf({ ...device, floats: false })).toBe("low");
    expect(tierOf({ ...device, maxTexture: 2048 })).toBe("low");
  });

  it("指で操作する端末・携帯の GPU・古い内蔵 GPU は medium、ほかは high", () => {
    expect(tierOf({ ...device, touch: true })).toBe("medium");
    expect(tierOf({ ...device, name: "Adreno (TM) 640" })).toBe("medium");
    expect(tierOf({ ...device, name: "ANGLE (Intel, Intel(R) HD Graphics 4000 Direct3D11)" })).toBe("medium");
    expect(tierOf({ ...device, name: "ANGLE (Intel, Intel(R) UHD Graphics 770 Direct3D11)" })).toBe("high");
    expect(tierOf({ ...device, name: "ANGLE (Apple, ANGLE Metal Renderer: Apple M1, Unspecified Version)" })).toBe("high");
    expect(tierOf(device)).toBe("high");
  });

  it("?q= で上書きできる。知らない名前は無視する", () => {
    expect(tierFrom("medium", "low")).toBe("medium");
    expect(tierFrom("ultra", "low")).toBe("low");
    expect(tierFrom(null, "high")).toBe("high");
    expect(tierFrom("toString", "high")).toBe("high");
  });
});

describe("描き始めの画素の密度", () => {
  it("モニターの密度に合わせ、段ごとの上限で止める", () => {
    expect([1, 1.25, 2, 3].map((s) => densityOf("high", s))).toEqual([1, 1.25, 2, 2]);
    expect([1, 1.25, 2, 3].map((s) => densityOf("medium", s))).toEqual([1, 1.25, 1.5, 1.5]);
  });
  it("lowは、モニターによらず1にする", () => { expect([1, 2].map((s) => densityOf("low", s))).toEqual([1, 1]); });
});
