// 学習用の共通の器：renderer・カメラ・OrbitControls・uTime の更新をまとめ、段階ごとの違いはシェーダーだけにする。
// つまみの値が変わったときは、シェーダーを作り直さずに uniform の値だけを書き換える
import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { OceanStep } from "./types";

type Props = {
  step: OceanStep;
  values: Record<string, number>;
  wireframe?: boolean;
  height?: number;
};

type Live = { material: THREE.ShaderMaterial; scene: THREE.Scene };

export function OceanCanvas({ step, values, wireframe = false, height = 480 }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const liveRef = useRef<Live | null>(null);
  const valuesRef = useRef(values);
  valuesRef.current = values;
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    } catch {
      setFailed(true);
      return;
    }
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 500);
    camera.position.fromArray(step.camera ?? [0, 4, 9]);
    const controls = new OrbitControls(camera, canvas);
    controls.target.fromArray(step.target ?? [0, 0, 0]);
    controls.enableDamping = true;

    const uniforms: Record<string, THREE.IUniform> = { uTime: { value: 0 }, ...step.uniforms?.() };
    for (const [key, p] of Object.entries(step.params)) uniforms[key] = { value: valuesRef.current[key] ?? p.value };
    const material = new THREE.ShaderMaterial({
      uniforms,
      vertexShader: step.vertexShader,
      fragmentShader: step.fragmentShader,
      side: THREE.DoubleSide,
    });
    const size = step.size ?? 10;
    // PlaneGeometry は XY 平面に立っているので、寝かせて XZ 平面にする。シェーダーでは y を高さとして扱える
    const geometry = new THREE.PlaneGeometry(size, size, step.segments ?? 128, step.segments ?? 128).rotateX(-Math.PI / 2);
    scene.add(new THREE.Mesh(geometry, material));
    liveRef.current = { material, scene };

    const resize = () => {
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    resize();

    renderer.setAnimationLoop((ms) => {
      // 秒にして、大きくなりすぎないよう巻き戻す（float の精度が落ちると波がガタつく）
      uniforms.uTime.value = (ms / 1000) % 1000;
      controls.update();
      renderer.render(scene, camera);
    });

    return () => {
      renderer.setAnimationLoop(null);
      ro.disconnect();
      controls.dispose();
      geometry.dispose();
      material.dispose();
      renderer.dispose();
      liveRef.current = null;
    };
  }, [step]);

  // つまみの値を uniform に渡す
  useEffect(() => {
    const live = liveRef.current;
    if (!live) return;
    for (const key of Object.keys(step.params)) {
      const u = live.material.uniforms[key];
      if (u && typeof values[key] === "number") u.value = values[key];
    }
    live.material.wireframe = wireframe;
    const bg = step.background?.(values) ?? 0x0e1a24;
    if (live.scene.background instanceof THREE.Color) live.scene.background.set(bg);
    else live.scene.background = new THREE.Color(bg);
  }, [step, values, wireframe]);

  return (
    <section className="view" style={{ position: "relative", height }} aria-label={`海のシェーダー：${step.name}`}>
      {failed
        ? <div className="fallback">この環境ではWebGLが使えないため、3Dを表示できません。</div>
        : <canvas ref={canvasRef} style={{ width: "100%", height: "100%", display: "block" }} />}
      <p className="glass readout" style={{ position: "absolute", maxWidth: "min(560px, calc(100% - 24px))", flexDirection: "column", alignItems: "flex-start" }}>
        <b>{step.name}</b>
        <span>{step.lookAt}</span>
      </p>
    </section>
  );
}
