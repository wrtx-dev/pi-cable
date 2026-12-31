/**
 * 主进程 Vite 配置（由 `@electron-forge/plugin-vite` 调用）。
 *
 * 插件已经处理了：产物格式（CJS）、外部化 Electron 与 Node 内置模块、开发态
 * 的 `MAIN_WINDOW_VITE_*` 常量注入、主进程重建后自动重启。
 * 这里只补本项目特有的两点：路径别名与固定输出文件名。
 */

import { builtinModules } from "node:module";
import { resolve } from "node:path";
import { defineConfig } from "vite";

/**
 * 主进程需要保持为运行时 `require` 的模块。
 *
 * `node-pty` 是原生模块（NAPI + prebuilds + spawn-helper），必须由 Node 在运行时
 * 从 `node_modules/node-pty` 加载：Rollup 打进 bundle 后其内部动态 `require`
 * 会被替换成抛错桩（`Could not dynamically require "..."`），终端无法启动。
 */
const external = [
  "electron",
  "electron/main",
  ...builtinModules.flatMap((name) => [name, `node:${name}`]),
  "node-pty",
];

export default defineConfig({
  resolve: {
    alias: {
      // 共享代码（类型 + IPC 通道名）必须能被 Node 侧与浏览器侧同时引用。
      "@shared": resolve("src/shared"),
    },
  },
  build: {
    rollupOptions: {
      external,
    },
    // main.ts / preload.ts 这类入口名取决于文件名；固定成 main.cjs / preload.cjs
    // 才能让 package.json 的 "main" 与主进程里的 preload 路径稳定。
    lib: {
      entry: "src/main/index.ts",
      formats: ["cjs"],
      fileName: () => "main.cjs",
    },
  },
});
