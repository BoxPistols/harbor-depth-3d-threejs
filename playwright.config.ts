import { defineConfig, devices } from "@playwright/test";

// 本番と同じビルドを vite preview で配信して、全画面・全ユースケースを確かめる。
// 3D は WebGL が要るので、ヘッドレスでもソフトウェア描画（SwiftShader）で動かす
// 作業場所を分けて同時に確かめるときは、E2E_PORT で配信のポートを分ける
const PORT = Number(process.env.E2E_PORT ?? 4173);
const gl = ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"];
// 手元に入っているブラウザを使いたいときは PW_CHROMIUM_PATH を指定する
const executablePath = process.env.PW_CHROMIUM_PATH || undefined;

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  timeout: 60_000, // CIの実行機は、遅い回だと2倍以上かかる
  expect: { timeout: 10_000 },
  use: {
    baseURL: `http://localhost:${PORT}/`,
    locale: "ja-JP",
    trace: "off",
    launchOptions: { args: gl, executablePath },
  },
  projects: [
    { name: "desktop", testIgnore: /responsive\.spec\.ts/, use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 }, launchOptions: { args: gl, executablePath } } },
    {
      name: "mobile", testMatch: /responsive\.spec\.ts/,
      use: { ...devices["Pixel 7"], launchOptions: { args: gl, executablePath } },
    },
  ],
  webServer: {
    command: `npm run build && npx vite preview --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
