/**
 * Electron Forge 配置（AGENTS.md §3、§11）。
 *
 * 取代原来的 electron-vite：
 * - 构建与打包统一由 Forge 驱动（`npm start` / `npm run package` / `npm run make`）；
 * - 三个进程的编译仍由 Vite 完成，但走 Forge 自己的 `@electron-forge/plugin-vite`，
 *   不再依赖 `electron-vite` 这个包装层；
 * - `hotRestart: true` 让主进程重建后自动重启应用（§11 要求的三个进程热更新）。
 *
 * 产物布局（plugin-vite 约定，不要手改）：
 * - 主进程：`.vite/build/main.cjs`
 * - preload：`.vite/build/preload.cjs`
 * - 渲染层：`.vite/renderer/main_window/index.html`
 */

import { resolve } from "node:path";
import { MakerZIP } from "@electron-forge/maker-zip";
import { VitePlugin } from "@electron-forge/plugin-vite";
import type { ForgeConfig } from "@electron-forge/shared-types";

const config: ForgeConfig = {
  packagerConfig: {
    // 打包后的目录名与应用名。`productName` 也写在这里，避免两者漂移（§17.1）。
    name: "Pi Cable",
    // 应用图标：darwin 取 icon.icns、win32 取 icon.ico、linux 取 icon.png（由 npm run icons 生成）。
    // 不配它的话，Dock 与「关于」面板都会显示 Electron 的默认图标。
    icon: resolve("resources/icons/icon"),
    // 运行时需要的静态资源（Linux 窗口图标走 BrowserWindow.icon，见 §7.5）。
    extraResource: [resolve("resources/icons")],
  },
  rebuildConfig: {},
  // 只做 zip：dmg / 安装包属于发行范畴，本轮仍不做（§12）。
  makers: [new MakerZIP({}, ["darwin", "linux", "win32"])],
  plugins: [
    new VitePlugin({
      // 主进程重建后自动重启，替代 electron-vite 的 watch + 重启行为（§11）。
      hotRestart: true,
      build: [
        {
          entry: "src/main/index.ts",
          config: "vite.main.config.ts",
          target: "main",
        },
        {
          entry: "src/preload/index.ts",
          config: "vite.preload.config.ts",
          target: "preload",
        },
      ],
      renderer: [{ name: "main_window", config: "vite.renderer.config.ts" }],
    }),
  ],
};

export default config;
