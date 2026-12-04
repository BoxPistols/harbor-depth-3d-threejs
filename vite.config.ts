import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

// GitHub Pagesのサブパスでも動くよう、相対パスで出力する
export default defineConfig({
  base: "./",
  plugins: [react()],
  // 単体テストは src のみ。e2e/ は Playwright で動かす
  test: { include: ["src/**/*.test.{ts,tsx}"] },
});
