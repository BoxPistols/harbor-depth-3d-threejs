// 画面の切り替え。静的なホスティングでもそのまま動くよう、URLの#以降で分ける
import { useEffect, useState } from "react";
import { OpsPage } from "./pages/OpsPage";
import { GuidePage } from "./pages/GuidePage";
import { NotoPage } from "./pages/NotoPage";
import { useTheme } from "./ui/useTheme";
import type { Page } from "./ui/AppHeader";

const readPage = (): Page => (location.hash.startsWith("#/guide") ? "guide" : location.hash.startsWith("#/noto") ? "noto" : "ops");
/** 展示会のブース用（#/showcase）。業務の画面を、展示会モードで開く */
const readKiosk = () => location.hash.startsWith("#/showcase");

export default function App() {
  const [page, setPage] = useState<Page>(readPage);
  const [kiosk, setKiosk] = useState(readKiosk);
  const theme = useTheme();

  useEffect(() => {
    const on = () => { setPage(readPage()); setKiosk(readKiosk()); };
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);

  useEffect(() => {
    document.title = page === "guide" ? "技術ガイド｜港の水深管理" : page === "noto" ? "地震の隆起｜港の水深管理" : "港の水深管理";
  }, [page]);

  // ページごとに3Dの場面を作り直す（keyで別のコンポーネントとして扱う）
  if (page === "noto") return <NotoPage key="noto" theme={theme} />;
  return page === "guide" ? <GuidePage key="guide" theme={theme} /> : <OpsPage key={kiosk ? "showcase" : "ops"} theme={theme} kiosk={kiosk} />;
}
