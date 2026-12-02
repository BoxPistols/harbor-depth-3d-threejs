import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./styles.css";

// StrictModeでは開発時にeffectが2回走る（作る→捨てる→作る）。破棄の処理が正しいかの確認になる
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
