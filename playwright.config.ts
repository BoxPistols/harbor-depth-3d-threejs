import { defineConfig, devices } from "@playwright/test";

// 本番と同じビルドを vite preview で配信して、全画面・全ユースケースを確かめる。
// 3D は WebGL が要るので、ヘッドレスでもソフトウェア描画（SwiftShader）で動かす
const PORT = 4173;
const STORYBOOK = !!process.env.STORYBOOK;
const gl = ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"];
// 手元に入っているブラウザを使いたいときは PW_CHROMIUM_PATH を指定する
const executablePath = process.env.PW_CHROMIUM_PATH || undefined;

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  timeout: 45_000,
  expect: { timeout: 10_000 },
  use: {
    baseURL: `http://localhost:${PORT}/`,
    locale: "ja-JP",
    trace: "off",
    launchOptions: { args: gl, executablePath },
  },
  projects: STORYBOOK ? [
    { name: "storybook", testMatch: /storybook\.spec\.ts/, use: { ...devices["Desktop Chrome"], launchOptions: { args: gl, executablePath } } },
  ] : [
    { name: "desktop", testIgnore: /(responsive|storybook)\.spec\.ts/, use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 }, launchOptions: { args: gl, executablePath } } },
    {
      name: "mobile", testMatch: /responsive\.spec\.ts/,
      use: { ...devices["Pixel 7"], launchOptions: { args: gl, executablePath } },
    },
  ],
  // 動かすテストに要るサーバーだけを立てる（Storybook のテストは STORYBOOK=1 で動かす）
  webServer: STORYBOOK
    ? {
      // 先に npm run build-storybook しておく（npm run e2e:storybook がまとめて行う）
      command: "python3 -m http.server 6007 --bind 127.0.0.1 --directory storybook-static",
      url: "http://127.0.0.1:6007/index.json",
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    }
    : {
      command: `npm run build && npx vite preview --port ${PORT} --strictPort`,
      url: `http://localhost:${PORT}/`,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
});
