// 潜る画面が使う港のデータを読む。水深は業務の画面と分け合い、海面の場と消波ブロックだけを足す
import { SITE_BASE, loadHarbor } from "../../react/useSite";
import { decodeBlocks } from "../port/blocks";
import { readBin } from "../port/files";
import { setWorld } from "./world";

let pending: Promise<void> | null = null;
/** 1度だけ読む。失敗したら、次に呼ばれたときにやり直す */
export function loadWorld(): Promise<void> {
  pending ??= Promise.all([loadHarbor(), readBin(SITE_BASE, "blocks.bin")]).then(async ([{ data, field }, blocks]) => {
    const { sea } = data.meta;
    setWorld({ field, sea: new Uint8Array(await readBin(SITE_BASE, sea.file, sea.cols * sea.rows * 4)), seaGrid: sea, blocks: decodeBlocks(blocks) });
  }).catch((e: unknown) => { pending = null; throw e; });
  return pending;
}
