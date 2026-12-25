// 画面の切り替え。静的なホスティングでもそのまま動くよう、URLの#以降で分ける
import { useEffect, useState } from "react";
import { OpsPage } from "./pages/OpsPage";
import { GuidePage } from "./pages/GuidePage";
import { NotoPage } from "./pages/NotoPage";
import { DivePage } from "./pages/DivePage";
import { useTheme } from "./ui/useTheme";
import type { Page } from "./ui/AppHeader";

/** 潜る画面（#/dive）は、共通の見出しを出さない別の画面なので、見出しのPageには入れない */
type Route = Page | "dive";
const TITLES: Record<Page, string> = { ops: "港の水深管理", guide: "技術ガイド｜港の水深管理", noto: "地震の隆起｜港の水深管理" };
const readPage = (): Route => {
  const h = location.hash;
  return h.startsWith("#/guide") ? "guide" : h.startsWith("#/noto") ? "noto" : h.startsWith("#/dive") ? "dive" : "ops";
};
/** 展示会のブース用（#/showcase）。業務の画面を、展示会モードで開く */
const readKiosk = () => location.hash.startsWith("#/showcase");

export default function App() {
  const [page, setPage] = useState<Route>(readPage);
  const [kiosk, setKiosk] = useState(readKiosk);
  const theme = useTheme();

  useEffect(() => {
    const on = () => { setPage(readPage()); setKiosk(readKiosk()); };
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);

  useEffect(() => {
    if (page !== "dive") document.title = kiosk ? `展示会モード｜${TITLES.ops}` : TITLES[page]; // 潜る画面は、選んだ海の名前を入れる（DivePage）
  }, [page, kiosk]);

  // ページごとに3Dの場面を作り直す（keyで別のコンポーネントとして扱う）
  if (page === "noto") return <NotoPage key="noto" theme={theme} />;
  if (page === "dive") return <DivePage key="dive" />;
  return page === "guide" ? <GuidePage key="guide" theme={theme} /> : <OpsPage key={kiosk ? "showcase" : "ops"} theme={theme} kiosk={kiosk} />;
}
