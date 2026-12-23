// テスト用：本物の港のデータで、潜る画面の世界を用意する。画面からは使わない
import { inflateRawSync } from "node:zlib";
import { readFile } from "node:fs/promises";
import { createField } from "../../site/field";
import { loadFukude } from "../../site/fixtures";
import { decodeBlocks } from "../port/blocks";
import { setWorld } from "./world";

const bin = async (file: string) => new Uint8Array(inflateRawSync(await readFile(`public/data/sites/fukude/${file}`)));

export async function installFukude() {
  const data = await loadFukude();
  setWorld({ field: createField(data, []), sea: await bin("sea.bin"), seaGrid: data.meta.sea, blocks: decodeBlocks((await bin("blocks.bin")).buffer) });
}
