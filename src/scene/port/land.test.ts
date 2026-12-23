import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { decodeLand, PHOTO_HALF, SHADOW_CALL } from "./land";

describe("陸の面", () => {
  it("Three.js の影の計算が、差しかえる書き方のまま残っている（版を上げたときに気づくため）", () => {
    expect(THREE.ShaderChunk.lights_fragment_begin).toMatch(SHADOW_CALL);
  });

  it("差分で縮めた頂点と三角形の番号を、もとの値に戻す", () => {
    // 頂点は x と z が 5cm、y が 1cm の単位。2つ目は1つ目との差
    const vertices = new Int16Array([20, 40, 100, 50, -20, 10]), triangles = new Int32Array([0, 1, -1]);
    const buffer = new Uint8Array(vertices.byteLength + triangles.byteLength);
    buffer.set(new Uint8Array(vertices.buffer), 0);
    buffer.set(new Uint8Array(triangles.buffer), vertices.byteLength);
    const land = decodeLand(buffer.buffer, { file: "", vertices: 2, triangles: 1 });
    expect([...land.position]).toEqual([1, 1, -1, 3, 1.5, -0.5]);
    expect([...land.index]).toEqual([0, 1, 0]);
    expect(land.uv[0]).toBeCloseTo(0.5 + 1 / (2 * PHOTO_HALF), 6);
    expect(land.uv[1]).toBeCloseTo(0.5 + 1 / (2 * PHOTO_HALF), 6); // 北（z が負）ほど画像の上
  });
});
