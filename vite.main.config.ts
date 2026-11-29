/**
 * 主进程 Vite 配置（由 `@electron-forge/plugin-vite` 调用）。
 *
 * 插件已经处理了：产物格式（CJS）、外部化 Electron 与 Node 内置模块、开发态
 * 的 `MAIN_WINDOW_VITE_*` 常量注入、主进程重建后自动重启。
 * 这里只补本项目特有的两点：路径别名与固定输出文件名。
 */

import { resolve } from "node:path";
import { defineConfig } from "vite";

export default defineConfig({
  resolve: {
    alias: {
      // 共享代码（类型 + IPC 通道名）必须能被 Node 侧与浏览器侧同时引用。
      "@shared": resolve("src/shared"),
    },
  },
  build: {
    // main.ts / preload.ts 这类入口名取决于文件名；固定成 main.cjs / preload.cjs
    // 才能让 package.json 的 "main" 与主进程里的 preload 路径稳定。
    lib: {
      entry: "src/main/index.ts",
      formats: ["cjs"],
      fileName: () => "main.cjs",
    },
  },
});
