// 港の構造物の配置。業務の3D（harbor.ts）と潜る画面（dive）が、同じ場所に同じ防波堤を置くために共有する。
// 座標は港の範囲の割合（0〜1）。Three.jsに依存しない

export interface Breakwater {
  /** 防波堤の通り道（港の範囲の割合） */
  path: [number, number][];
  /** 外海の側（進む向きの右=1・左=-1）。消波ブロックはこの側に積む */
  outside: 1 | -1;
  light: "red" | "white";
}

export const BREAKWATERS: Breakwater[] = [
  // 西：岸から南へ延び、東へ折れる。港へ入る船から見て右手なので、灯台は赤
  { path: [[0.07, 0.86], [0.07, 0.52], [0.3, 0.52]], outside: -1, light: "red" },
  // 東：岸から南へ延び、西へ折れる。左手なので白
  { path: [[0.62, 0.88], [0.62, 0.56], [0.55, 0.56]], outside: 1, light: "white" },
];

/** 防波堤の幅（港の範囲の割合。0.02＝24m） */
export const BREAKWATER_WIDTH = 0.02;
