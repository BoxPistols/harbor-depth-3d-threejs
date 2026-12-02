// 第4章 陰影、第7章 操作、第9章 性能：3Dの側の持ち物をまとめたクラス。
// Reactからは「作る（constructor）・値を渡す（update）・捨てる（dispose）」と、
// 断面の始点・終点を渡す（setSection）だけを呼ぶ
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { MAX_DEPTH, depthAt, gridToWorld, heightOf, makeHarborDepth, sampleProfile, worldToGrid, type ProfilePoint } from "./depth";
import { buildTerrainGeometry } from "./terrain";
import { makeWaterSurface, makeWaterUniforms, patchUnderwater, type WaterUniforms } from "./water";

export interface SeabedOptions {
  /** 格子の一辺の点の数 */
  resolution: number;
  /** 高さの強調（%）。水深1mを何単位の高さにするかの100倍 */
  exag: number;
  shadows: boolean;
  wireframe: boolean;
  water: boolean;
  caustics: boolean;
  dim: boolean;
  dark: boolean;
  /** 水深で色を付けるか。false なら灰色の地形（形と陰影だけを見る） */
  colored: boolean;
}

export interface SeabedStats {
  /** 計測した条件。画面の選択ではなく、この値で記録する */
  resolution: number;
  shadows: boolean;
  water: boolean;
  fps: number;
  frameMs: number;
  calls: number;
  triangles: number;
  geometries: number;
  textures: number;
}

export interface PickResult {
  x: number;
  z: number;
  /** 水深（m）。陸はNaN */
  depth: number;
}

const BG = { light: 0xdfe4e6, dark: 0x2b2c27 };
const HOME = new THREE.Vector3(6, 7, -9);
const TARGET = new THREE.Vector3(0, -0.8, 0);

export class SeabedScene {
  onStats: (s: SeabedStats) => void = () => {};
  onPick: (p: PickResult | null) => void = () => {};
  onHover: (p: PickResult | null) => void = () => {};

  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(45, 1, 0.05, 200);
  private controls: OrbitControls;
  private sun = new THREE.DirectionalLight(0xffffff, 2.4);
  private uniforms: WaterUniforms = makeWaterUniforms();
  private floorMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 });
  private terrain: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial> | null = null;
  private water = makeWaterSurface(this.uniforms);
  private fog = new THREE.FogExp2(0x0b4f5f, 0.3);
  private section = new THREE.Group();
  private depth: Float32Array = new Float32Array(0);
  private opts: SeabedOptions;
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private resizeObserver: ResizeObserver;
  private clock = new THREE.Clock();
  private frames = 0;
  private acc = 0;
  private last = performance.now();
  private down = { x: 0, y: 0 };
  private disposed = false;

  constructor(private canvas: HTMLCanvasElement, opts: SeabedOptions) {
    this.opts = opts;
    // WebGLが使えない環境では、ここで例外になる。呼ぶ側（hook）で受けて代わりの表示にする
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.camera.position.copy(HOME);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.target.copy(TARGET);
    this.controls.enableDamping = true;
    this.controls.maxPolarAngle = Math.PI * 0.49 + 0.4; // 水中へ少し潜れる
    this.controls.minDistance = 1.5;
    this.controls.maxDistance = 30;

    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x334455, 1.3));
    this.sun.position.set(-6, 7, 3);
    // 影を描く範囲を地形に合わせて絞る。広すぎると影がぼやけ、狭すぎると欠ける
    Object.assign(this.sun.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 1, far: 24 });
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.02;
    this.scene.add(this.sun);

    patchUnderwater(this.floorMat, this.uniforms);
    this.scene.add(this.water, this.section);

    this.buildTerrain();
    this.applyAll();

    canvas.addEventListener("pointerdown", this.handleDown);
    canvas.addEventListener("pointerup", this.handleUp);
    canvas.addEventListener("pointermove", this.handleMove);
    canvas.addEventListener("pointerleave", this.handleLeave);
    canvas.addEventListener("webglcontextlost", this.handleLost);
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas);
    this.resize();
    this.renderer.setAnimationLoop(() => this.frame());
  }

  /** Reactの状態が変わったときに呼ぶ。形が変わる値だけ作り直し、それ以外は値を差し替える */
  update(next: SeabedOptions) {
    const prev = this.opts;
    this.opts = next;
    if (next.resolution !== prev.resolution || next.exag !== prev.exag) {
      this.buildTerrain();
      this.section.clear(); // 古い高さの断面線は捨てる（形は呼ぶ側が渡し直す）
    }
    this.applyAll(prev);
    this.resetCounters(); // 前の条件の数値を混ぜない
  }

  /** カメラを最初の位置へ戻す */
  resetCamera() {
    this.setView(HOME.toArray(), TARGET.toArray());
  }

  /** カメラを指定の位置と注視点に置く（ガイドの各段階で見せたい角度に合わせる） */
  setView(position: [number, number, number], target: [number, number, number]) {
    this.camera.position.set(...position);
    this.controls.target.set(...target);
    this.controls.update();
  }

  /** 断面の2点を描き、断面の値を返す。nullを渡すと消す */
  setSection(a: { x: number; z: number } | null, b: { x: number; z: number } | null): ProfilePoint[] {
    this.disposeGroup(this.section);
    if (!a) return [];
    const marker = (p: { x: number; z: number }, color: number) => {
      const { gx, gz } = worldToGrid(p.x, p.z, this.opts.resolution);
      const y = heightOf(depthAt(this.depth, this.opts.resolution, gx, gz), this.opts.exag);
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.08, 16, 12), new THREE.MeshBasicMaterial({ color }));
      m.position.set(p.x, y + 0.08, p.z);
      this.section.add(m);
    };
    marker(a, 0xf2a03d);
    if (!b) return [];
    marker(b, 0xe8577e);
    const profile = sampleProfile(this.depth, this.opts.resolution, a, b, 160);
    const pts = profile.map((p) => new THREE.Vector3(p.x, heightOf(p.depth, this.opts.exag) + 0.03, p.z));
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0xf2a03d }));
    line.renderOrder = 2;
    this.section.add(line);
    return profile;
  }

  /** 使い終わったら必ず呼ぶ。描画ループ・イベント・GPUのメモリを片付ける */
  dispose() {
    this.disposed = true;
    this.renderer.setAnimationLoop(null);
    this.resizeObserver.disconnect();
    this.controls.dispose();
    const c = this.canvas;
    c.removeEventListener("pointerdown", this.handleDown);
    c.removeEventListener("pointerup", this.handleUp);
    c.removeEventListener("pointermove", this.handleMove);
    c.removeEventListener("pointerleave", this.handleLeave);
    c.removeEventListener("webglcontextlost", this.handleLost);
    this.disposeGroup(this.scene);
    this.renderer.dispose();
  }

  // ---- ここから内部の処理 ----

  private buildTerrain() {
    if (this.terrain) {
      this.scene.remove(this.terrain);
      this.terrain.geometry.dispose(); // 古い形はGPUから消す。忘れると解像度を変えるたびにメモリが増える
    }
    const n = this.opts.resolution;
    this.depth = makeHarborDepth(n);
    this.terrain = new THREE.Mesh(buildTerrainGeometry(this.depth, n, this.opts.exag), this.floorMat);
    this.terrain.castShadow = this.terrain.receiveShadow = true;
    this.scene.add(this.terrain);
    this.uniforms.uMaxY.value = heightOf(MAX_DEPTH, this.opts.exag);
  }

  private applyAll(prev?: SeabedOptions) {
    const o = this.opts;
    this.floorMat.wireframe = o.wireframe;
    if (!prev || prev.colored !== o.colored) {
      // 頂点色はマテリアルの色に掛け算されるので、色を付けるときは白、付けないときは灰色にする
      this.floorMat.vertexColors = o.colored;
      this.floorMat.color.set(o.colored ? 0xffffff : 0xc9cdd0);
      this.floorMat.needsUpdate = true;
    }
    this.water.visible = o.water;
    this.uniforms.uCaustics.value = o.caustics ? 1 : 0; // uniformの書き換えだけ。シェーダーは作り直さない
    this.uniforms.uDim.value = o.dim ? 1 : 0;
    this.scene.background = new THREE.Color(o.dark ? BG.dark : BG.light);
    if (!prev || prev.shadows !== o.shadows) {
      this.renderer.shadowMap.enabled = o.shadows;
      this.sun.castShadow = o.shadows;
      // 影の有無はシェーダーの中身が変わるので、作り直す印を付ける（ここだけは重い）
      this.floorMat.needsUpdate = true;
    }
  }

  private resize() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private resetCounters() {
    this.frames = 0;
    this.acc = 0;
    this.last = performance.now();
  }

  private pick(e: PointerEvent): PickResult | null {
    if (!this.terrain) return null;
    const r = this.canvas.getBoundingClientRect();
    this.pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hit = this.raycaster.intersectObject(this.terrain, false)[0];
    if (!hit) return null;
    const n = this.opts.resolution;
    const { gx, gz } = worldToGrid(hit.point.x, hit.point.z, n);
    const snapped = gridToWorld(gx, gz, n);
    return { x: snapped.x, z: snapped.z, depth: depthAt(this.depth, n, gx, gz) };
  }

  private handleDown = (e: PointerEvent) => { this.down = { x: e.clientX, y: e.clientY }; };
  // ドラッグ（カメラ操作）とクリックを分ける。動きが小さいときだけ地点の指定にする
  private handleUp = (e: PointerEvent) => {
    if (Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) > 4) return;
    this.onPick(this.pick(e));
  };
  private handleMove = (e: PointerEvent) => { if (e.buttons === 0) this.onHover(this.pick(e)); };
  private handleLeave = () => this.onHover(null);
  private handleLost = (e: Event) => { e.preventDefault(); }; // 復帰を許す。復帰後はThree.jsが資源を作り直す

  /** rootの下にある形とマテリアルをGPUから消す */
  private disposeGroup(root: THREE.Object3D) {
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
      else mat?.dispose();
    });
    if (root !== this.scene) root.clear();
  }

  private frame() {
    if (this.disposed) return;
    const t0 = performance.now();
    this.uniforms.uTime.value = this.clock.getElapsedTime();
    this.controls.update();
    // カメラが水中に入ったら霧で霞ませる
    const under = this.camera.position.y < 0 && this.opts.water;
    this.scene.fog = under ? this.fog : null;
    this.renderer.render(this.scene, this.camera);
    this.acc += performance.now() - t0;
    this.frames++;
    const now = performance.now();
    if (now - this.last > 500) {
      const info = this.renderer.info;
      this.onStats({
        resolution: this.opts.resolution,
        shadows: this.opts.shadows,
        water: this.opts.water,
        fps: Math.round((this.frames * 1000) / (now - this.last)),
        frameMs: this.acc / this.frames,
        calls: info.render.calls,
        triangles: info.render.triangles,
        geometries: info.memory.geometries,
        textures: info.memory.textures,
      });
      this.resetCounters();
    }
  }
}
