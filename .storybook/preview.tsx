import type { Preview } from "@storybook/react-vite";
import "../src/styles.css";

// ツールバーで表示テーマを切り替える。アプリと同じく <html data-theme> を付け替える
const preview: Preview = {
  globalTypes: {
    theme: {
      description: "表示テーマ",
      toolbar: {
        title: "テーマ",
        icon: "mirror",
        items: [{ value: "auto", title: "自動" }, { value: "light", title: "ライト" }, { value: "dark", title: "ダーク" }],
        dynamicTitle: true,
      },
    },
  },
  initialGlobals: { theme: "auto" },
  decorators: [
    (Story, ctx) => {
      const t = ctx.globals.theme as string;
      if (t === "auto") document.documentElement.removeAttribute("data-theme");
      else document.documentElement.setAttribute("data-theme", t);
      return <Story />;
    },
  ],
  parameters: {
    controls: { expanded: true },
    a11y: { test: "error" },
  },
};
export default preview;
