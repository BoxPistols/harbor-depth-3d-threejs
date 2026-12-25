// 青の洞窟の形と光を計算する働き手。数秒かかるので、画面を描く流れとは別の所で動かす
import { awayFromRock, type Vec3 } from "../terrain";
import type { WorkReply } from "../work";
import { lookup, sampleDistance } from "./grid";
import type { Colony } from "../reef/plant";
import { bakeLight, crackMap, type CrackLight } from "./light";
import { surfaceNets } from "./mesh";
import { plantWall } from "./plant";
import { BOX, caveDistance, sandAt } from "./shape";

export interface BakeAsk {
  /** 岩の網と、光の格子の細かさ（m） */
  mesh: number;
  light: number;
  /** 1点から伸ばす光線の数 */
  rays: number;
  /** 岩壁に生き物が付く割合（0〜1） */
  density: number;
  /** 水の中を日差しが進む向き */
  sun: Vec3;
}
export interface Baked {
  position: Float32Array; normal: Float32Array; index: Uint32Array;
  /** 頂点ごとに、まわりの岩に隠れていない割合と、砂の割合 */
  surface: Float32Array;
  /** 細かい凹凸を除いた面の向き。模様の画像を貼る向きを選ぶのに使う */
  broad: Float32Array;
  colonies: Colony[];
  light: Float32Array; lightSize: [number, number, number]; lightStep: number;
  /** 岩までの距離（海面に映る岩を描くのに使う） */
  rock: Float32Array; rockSize: [number, number, number]; rockStep: number;
  crack: CrackLight;
}

const post = (message: WorkReply<Baked>, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(message, transfer);

self.onmessage = ({ data: ask }: MessageEvent<BakeAsk>) => {
  const grid = sampleDistance(caveDistance, BOX, ask.mesh);
  post({ progress: 0.3 });
  const { position, normal, index } = surfaceNets(grid, caveDistance);
  post({ progress: 0.45 });
  const surface = new Float32Array((position.length / 3) * 2), broad = new Float32Array(position.length);
  for (let i = 0, o = 0; i < position.length; i += 3, o += 2) {
    const [x, y, z] = [position[i], position[i + 1], position[i + 2]], [nx, ny, nz] = [normal[i], normal[i + 1], normal[i + 2]];
    // 表面から離れる向きへ進んでも岩との距離が増えない所は、くぼみ。まわりの光が届きにくい
    let hidden = 0;
    for (const h of [0.35, 0.8, 1.6, 3]) hidden += Math.max(0, h - lookup(grid, x + nx * h, y + ny * h, z + nz * h)) / h;
    surface[o] = Math.max(0.12, 1 - hidden * 0.42);
    surface[o + 1] = sandAt(x, y, z);
    const flat = awayFromRock((a, b, c) => lookup(grid, a, b, c), x, y, z, ask.mesh * 1.5);
    broad.set([flat.x, flat.y, flat.z], i);
  }
  const colonies = plantWall(position, normal, surface, ask.density), light = bakeLight(grid, ask.sun, ask.light, ask.rays, (v) => post({ progress: 0.5 + 0.5 * v }));
  const half = (n: number) => (n + 1) >> 1, rockSize: [number, number, number] = [half(grid.nx), half(grid.ny), half(grid.nz)], rock = new Float32Array(rockSize[0] * rockSize[1] * rockSize[2]);
  for (let k = 0, o = 0; k < rockSize[2]; k++) for (let j = 0; j < rockSize[1]; j++) for (let i = 0; i < rockSize[0]; i++, o++) rock[o] = grid.d[(k * 2 * grid.ny + j * 2) * grid.nx + i * 2];
  const done: Baked = { position, normal, index, surface, broad, colonies, light: light.values, lightSize: [light.nx, light.ny, light.nz], lightStep: light.step, rock, rockSize, rockStep: ask.mesh * 2, crack: crackMap(grid, ask.sun) };
  post({ done }, [position.buffer, normal.buffer, index.buffer, surface.buffer, broad.buffer, light.values.buffer, rock.buffer, done.crack.map.buffer]);
};
