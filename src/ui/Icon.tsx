// 線のアイコンを1種類の描き方（24の枠・線幅1.75・角丸）でそろえる
const PATHS = {
  monitor: "M4 5h16v11H4zM9 20h6M12 16v4",
  // 発表の画面（台に立てた画面に再生の印）。テーマの「自動」のモニターと見分ける
  presentation: "M3 4h18M5 4v11h14V4M12 15v3M8 21l4-3 4 3M10.5 7.5v4.5l3.5-2.25z",
  quake: "M2 13h3l2-5 3 10 3-13 3 10 2-4h4",
  sun: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4",
  moon: "M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z",
  layers: "M12 3l9 5-9 5-9-5 9-5zM3 13l9 5 9-5",
  droplet: "M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z",
  section: "M3 17l5-6 4 3 5-7 4 4M3 21h18",
  gauge: "M12 14l4-4M4.6 18a9 9 0 1 1 14.8 0",
  home: "M3 11l9-7 9 7M5 10v10h14V10",
  copy: "M9 9h11v11H9zM5 15H4V4h11v1",
  trash: "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3",
  plus: "M12 5v14M5 12h14",
  pin: "M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11zM12 8a2 2 0 1 0 0 4 2 2 0 0 0 0-4z",
  x: "M6 6l12 12M18 6L6 18",
  book: "M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2V5zM4 21a2 2 0 0 1 2-2h13",
  hand: "M8 13V5a1.5 1.5 0 0 1 3 0v6M11 11V4a1.5 1.5 0 0 1 3 0v7M14 11V5.5a1.5 1.5 0 0 1 3 0V14a7 7 0 0 1-7 7h-.5A6.5 6.5 0 0 1 4 15.5V12a1.5 1.5 0 0 1 3 0v2",
  code: "M8 8l-4 4 4 4M16 8l4 4-4 4M14 5l-4 14",
  anchor: "M12 7a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM12 7v14M5 13a7 7 0 0 0 14 0M8 11h8",
  fish: "M3 12c3-4.5 8.5-6 12.5-2.5L20 6v12l-4.5-3.5C11.5 18 6 16.5 3 12zM8.5 11h.01",
  ship: "M3 15h18l-2.5 5h-13zM6 15V9h10l2 6M11 9V4M9 4h4",
  alert: "M12 3l10 18H2zM12 10v4M12 17.5h.01",
  clock: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2",
  check: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM8 12l3 3 5-6",
  zone: "M4 4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M10 4h4M20 10v4M10 20h4M4 10v4",
  file: "M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9zM14 3v6h6M8 13h8M8 17h5",
  save: "M5 3h11l3 3v15H5zM8 3v5h7V3M8 21v-7h8v7",
  target: "M12 5a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM12 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM12 2v3M12 19v3M2 12h3M19 12h3",
  menu: "M4 7h16M4 12h16M4 17h16",
  bell: "M6 16v-5a6 6 0 0 1 12 0v5l2 2H4zM10 20a2 2 0 0 0 4 0",
  info: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 11v6M12 7.5h.01",
  arrow: "M5 12h14M13 6l6 6-6 6",
  calc: "M5 3h14v18H5zM8 7h8M8 12h.01M12 12h.01M16 12h.01M8 16h.01M12 16h.01M16 16h.01",
  api: "M8 7l-5 5 5 5M16 7l5 5-5 5M13.5 4l-3 16",
  calendar: "M3 5h18v16H3zM3 10h18M8 3v4M16 3v4",
  db: "M4 5.5C4 4 7.6 3 12 3s8 1 8 2.5S16.4 8 12 8 4 7 4 5.5zM4 5.5v13C4 20 7.6 21 12 21s8-1 8-2.5v-13M4 12c0 1.4 3.6 2.5 8 2.5s8-1.1 8-2.5",
  edit: "M4 20h4L19 9l-4-4L4 16zM14 6l4 4",
  refresh: "M3 12a9 9 0 1 0 3-6.7M3 4v5h5",
  external: "M14 4h6v6M20 4l-9 9M18 14v6H4V6h6",
  play: "M7 4.5l12 7.5-12 7.5z",
  prev: "M15 5l-7 7 7 7",
  next: "M9 5l7 7-7 7",
  pause: "M8 5v14M16 5v14",
  volume: "M4 9h4l5-4v14l-5-4H4zM16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12",
  mute: "M4 9h4l5-4v14l-5-4H4zM17 9l5 6M22 9l-5 6",
  // 潜る（海面の波と、下向きの矢印）
  dive: "M3 6c1.5-1.3 3-1.3 4.5 0s3 1.3 4.5 0 3-1.3 4.5 0 3 1.3 4.5 0M12 10v10M8 16l4 4 4-4",
  back: "M19 12H5M11 6l-6 6 6 6",
  up: "M12 19V5M6 11l6-6 6 6",
  down: "M12 5v14M6 13l6 6 6-6",
  minus: "M5 12h14",
  // 地図の操作：北・立体・平面の地図・全体・断面を引く・見え方
  north: "M12 3l6 17-6-4-6 4z",
  cube: "M12 3l8 4.5v9L12 21l-8-4.5v-9zM12 12l8-4.5M12 12v9M12 12L4 7.5",
  map: "M9 4L3 6.5v13L9 17l6 3 6-2.5v-13L15 7zM9 4v13M15 7v13",
  expand: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5",
  // 広く見る（外へ向かう矢印）・表示を戻す（内へ向かう矢印）
  wide: "M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7",
  narrow: "M20 10h-6V4M14 10l7-7M4 14h6v6M10 14l-7 7",
  cut: "M5 19L19 5M5 16a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM19 2a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
  waves: "M3 7c1.5-1.3 3-1.3 4.5 0s3 1.3 4.5 0 3-1.3 4.5 0 3 1.3 4.5 0M3 12.5c1.5-1.3 3-1.3 4.5 0s3 1.3 4.5 0 3-1.3 4.5 0 3 1.3 4.5 0M3 18c1.5-1.3 3-1.3 4.5 0s3 1.3 4.5 0 3-1.3 4.5 0 3 1.3 4.5 0",
  download: "M12 4v11M7 11l5 5 5-5M4 20h16",
} as const;

export type IconName = keyof typeof PATHS;
export const ICON_NAMES = Object.keys(PATHS) as IconName[];

export function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}
