// OrbitControls の補助
import type { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

/**
 * ドラッグのあとに残っている慣性（減衰で少しずつ回り続ける分）を捨てる。
 * これをしないままカメラを置き直すと、置いた直後から残りの回転が効いて向きがずれる。
 * 減衰を切った状態で一度 update() すると、残りがその場で使い切られて0に戻る。
 */
export function stopInertia(controls: OrbitControls) {
  const damping = controls.enableDamping;
  controls.enableDamping = false;
  controls.update();
  controls.enableDamping = damping;
}
