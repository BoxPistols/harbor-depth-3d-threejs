// 漁港の防波堤の外側と、砂浜の沖の消波ブロック。形と材質は福田漁港と同じ部品で、地面と一緒に隆起させる。
// 範囲は写真から読み、1つずつの位置・向き・山の高さは、見た目のための推定（tools/noto/terrain.py の PILES）
import * as THREE from "three";
import { GRID } from "../../domain/uplift/noto";
import type { Engine, Tier } from "../engine";
import { patch } from "../engine/patch";
import { blockMesh, type Blocks } from "../port/blocks";
import { glsl, HEIGHT } from "./ground";

export function upliftBlocks(at: Blocks, tier: Tier, air: Engine["air"], height: Record<string, THREE.IUniform>, tShade: THREE.IUniform<THREE.Texture>) {
  const blocks = blockMesh(at, tier);
  patch(air(blocks.object.material), "uplift-blocks", (s) => {
    Object.assign(s.uniforms, height, { tShade });
    s.vertexShader = s.vertexShader
      .replace("#include <common>", `#include <common>\n${HEIGHT}\nvarying vec3 vAt;`)
      .replace("#include <project_vertex>", `
        vec4 placed = instanceMatrix * vec4(transformed, 1.0); vec3 foot = instanceMatrix[3].xyz;
        vAt = vec3(foot.xz, (placed.y - foot.y) / length(instanceMatrix[0].xyz));
        placed.y = drawn(vec2(foot.y, rawAt(foot.xz, 0.0).y)) + (placed.y - foot.y) * uExag;
        vec4 mvPosition = modelViewMatrix * placed; gl_Position = projectionMatrix * mvPosition;`);
    // 影の画像は使わないので、日陰は地面と同じ画像から、ブロックどうしの陰は低い所ほど暗くして表す
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vAt; uniform sampler2D tShade; float blockLit = 1.0, blockOpen = 1.0;")
      .replace("#include <map_fragment>", `#include <map_fragment>
  vec2 seen = texture2D(tShade, vAt.xy / vec2(${glsl([GRID.widthM, GRID.heightM])}) + 0.5).rg; float high = smoothstep(-1.1, 0.7, vAt.z);
  blockLit = seen.r * mix(0.15, 1.0, high); blockOpen = seen.g * mix(0.3, 1.0, high);`)
      .replace("#include <lights_fragment_begin>", THREE.ShaderChunk.lights_fragment_begin.replace("getDirectionalLightInfo( directionalLight, directLight );", "getDirectionalLightInfo( directionalLight, directLight );\ndirectLight.color *= blockLit;"))
      .replace("#include <aomap_fragment>", "reflectedLight.indirectDiffuse *= blockOpen; reflectedLight.indirectSpecular *= blockOpen;");
  });
  return blocks;
}
