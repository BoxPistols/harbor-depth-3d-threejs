// 3D の部品：海底の地形・水面・区画と航跡・名札・断面線。
// Controls で表示の設定を変えると、SeabedScene を作り直さずに値だけを渡す（useSeabedScene と同じ分担）
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSeabedScene } from "../react/useSeabedScene";
import type { SeabedOptions, SeabedStats } from "../scene/SeabedScene";
import { applySediment, ZONES, zoneStats } from "../domain/zones";
import { BOATS } from "../domain/boats";
import { makeHarborDepth, sampleProfile } from "../scene/depth";
import { ProfileChart } from "../ui/ProfileChart";

type Args = Omit<SeabedOptions, "dark"> & {
  overlays: boolean;
  selectedZone: "なし" | (typeof ZONES)[number]["id"];
  section: boolean;
  height: number;
};

function Viewer(a: Args) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const labelRef = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const [stats, setStats] = useState<SeabedStats | null>(null);
  const dark = typeof document !== "undefined" && document.documentElement.getAttribute("data-theme") === "dark";
  const { overlays, selectedZone, section, height, ...rest } = a;
  const sceneRef = useSeabedScene(canvasRef, { ...rest, dark }, { onStats: setStats, onError: () => setFailed(true) }, labelRef);

  const views = useMemo(() => {
    const d = applySediment(makeHarborDepth(128), 128, a.years ?? 0);
    return ZONES.map((zone) => ({ zone, status: zoneStats(zone, d, 128).status }));
  }, [a.years]);
  useEffect(() => {
    sceneRef.current?.setOverlays(views, BOATS, selectedZone === "なし" ? null : selectedZone, null, overlays);
  }, [views, selectedZone, overlays, a.resolution, a.exag, sceneRef]);
  useEffect(() => {
    sceneRef.current?.setSection(section ? { x: -3.2, z: -2.6 } : null, section ? { x: 3.4, z: 2.2 } : null);
  }, [section, a.resolution, a.exag, sceneRef]);

  return (
    <section className="view" style={{ position: "relative", height }} aria-label="3D表示">
      {failed
        ? <div className="fallback">この環境ではWebGLが使えないため、3Dを表示できません。</div>
        : <canvas ref={canvasRef} style={{ width: "100%", height: "100%", display: "block" }} />}
      <div ref={labelRef} className="label-host" />
      {stats && <p className="glass readout">三角形 {stats.triangles.toLocaleString("ja-JP")}・ドローコール {stats.calls}・{stats.fps}fps</p>}
    </section>
  );
}

const meta: Meta<Args> = {
  title: "3D/海底の表示",
  component: Viewer,
  parameters: { layout: "fullscreen" },
  args: {
    resolution: 256, exag: 6, shadows: true, wireframe: false, water: true, caustics: false, dim: true, colored: true, snow: false, rays: false,
    colorMode: "depth", years: 0, overlays: true, selectedZone: "なし", section: false, height: 560,
  },
  argTypes: {
    resolution: { control: "inline-radio", options: [128, 256, 512], description: "格子の一辺の点の数" },
    exag: { control: { type: "range", min: 2, max: 12, step: 1 }, description: "高さの強調" },
    colorMode: { control: "inline-radio", options: ["depth", "need"], description: "色の意味（水深／必要水深との差）" },
    years: { control: "inline-radio", options: [0, 1, 3], description: "何年後の見込みか" },
    selectedZone: { control: "select", options: ["なし", ...ZONES.map((z) => z.id)] },
    height: { control: { type: "range", min: 320, max: 900, step: 20 } },
  },
};
export default meta;
type Story = StoryObj<typeof meta>;

export const 水深の色: Story = {};
export const 必要水深との差: Story = { args: { colorMode: "need" } };
export const 三年後の見込み: Story = { args: { colorMode: "need", years: 3 } };
export const 区画を選んだところ: Story = { args: { colorMode: "need", selectedZone: "z-east" } };
export const 断面線: Story = { args: { section: true, overlays: false } };
/** 網目は格子が細かいと線が潰れて読めないので、128にして影も切る（描画も軽くなる） */
export const 形だけ: Story = { name: "形だけ（色なし・網目）", args: { resolution: 128, shadows: false, colored: false, wireframe: true, water: false, overlays: false } };
export const 水中の表現: Story = { args: { caustics: true, dim: true, water: true } };
/** 漂う粒（マリンスノー）と差し込む光の筋を足した、展示会モードの水中の見え方 */
export const 水中の質感: Story = { args: { caustics: true, dim: true, water: true, snow: true, rays: true, overlays: false } };

/** 断面図（3Dの外の部品）。3Dの断面線と同じデータから描く */
export const 断面図: StoryObj = {
  render: () => {
    const n = 128;
    const d = makeHarborDepth(n);
    const z = ZONES.find((x) => x.id === "z-east")!;
    const profile = sampleProfile(d, n, { x: (z.x0 - 0.5) * 10, z: (z.z0 - 0.5) * 10 }, { x: (z.x1 - 0.5) * 10, z: (z.z1 - 0.5) * 10 });
    return <div style={{ width: 360, padding: 16 }}><ProfileChart profile={profile} need={z.need} /></div>;
  },
  parameters: { layout: "centered" },
};
