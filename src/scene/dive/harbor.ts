// 福田漁港の海（実測の海底）。海底・消波ブロック・回遊魚をまとめる。先に loadWorld（load.ts）で港のデータを読んでおく
import * as THREE from "three";
import { dive as COLOR } from "../../design/tokens";
import { threeColor } from "../../design/three";
import type { Tier } from "../engine/types";
import { OPEN_SEA, makeDiveUniforms, type Optics, type WaterKind } from "./optics";
import { Fish, roaming } from "./school";
import type { Sea } from "./sea";
import { SeabedPatch } from "./seabed";
import { RUNNER } from "./species";
import { makeBlocks } from "./structures";
import { onGround } from "./terrain";
import { HARBOR, floorY, murkAt, placeAt } from "./world";

/** 外海は澄み、港の中は濁って緑に寄る */
const WATER: Record<"open" | "harbor", WaterKind> = {
  open: { kd: new THREE.Vector3(0.15, 0.072, 0.06), c: new THREE.Vector3(0.2, 0.112, 0.105), tint: threeColor(COLOR.waterOpen) },
  harbor: { kd: new THREE.Vector3(0.2, 0.16, 0.24), c: new THREE.Vector3(0.34, 0.29, 0.38), tint: threeColor(COLOR.waterHarbor) },
};

export function openHarbor(tier: Tier): Sea {
  // 業務の画面と同じ向きから日が差す
  const optics: Optics = { uniforms: makeDiveUniforms(new THREE.Vector3(-6, 7, 3).normalize(), WATER.open), lighting: OPEN_SEA, tier };
  const u = optics.uniforms;
  const seabed = new SeabedPatch(optics), blocks = makeBlocks(optics), fish = new Fish(optics, RUNNER, (tier === "low" ? [70, 50] : [170, 120, 90]).map((n, i) => roaming(HARBOR, n, 101 + i * 37, 9 + i * 6)));
  const objects = new THREE.Group().add(seabed.mesh, blocks.mesh, fish.mesh);
  /** 水の濁り（0＝外海、1＝港の中）。場所が変わっても、ゆっくり移り変わる */
  let murk = 0;
  const cloud = () => {
    u.uKd.value.lerpVectors(WATER.open.kd, WATER.harbor.kd, murk);
    u.uC.value.lerpVectors(WATER.open.c, WATER.harbor.c, murk);
    u.uWater.value.lerpColors(WATER.open.tint, WATER.harbor.tint, murk);
    // 粒の多い沿岸の水では、網模様がぼける。濁った港の中では、ほとんど見えない
    u.uCaustic.value = 0.5 - 0.38 * murk;
  };
  return {
    optics, objects, glow: 0,
    confine: onGround(HARBOR),
    floorBelow: ({ x, z }) => floorY(x, z),
    placeAt: ({ x, z }) => placeAt(x, z),
    // 深い所は暗いので、目が慣れるように明るさを上げる
    exposureAt: ({ y }) => 1 / (0.34 + 0.66 * Math.exp(0.07 * y)),
    reset(diver) {
      murk = murkAt(diver.x, diver.z);
      cloud();
      seabed.follow(diver.x, diver.z);
      blocks.follow(diver.x, diver.z);
      fish.reset(diver);
    },
    update(dt, diver) {
      murk += (murkAt(diver.x, diver.z) - murk) * (1 - Math.exp(-dt / 2.5));
      cloud();
      seabed.follow(diver.x, diver.z);
      blocks.follow(diver.x, diver.z);
      fish.update(dt, diver);
    },
    dispose() { seabed.dispose(); blocks.dispose(); fish.dispose(); },
  };
}
