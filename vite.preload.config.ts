/**
 * preload Vite 配置（由 `@electron-forge/plugin-vite` 调用）。
 *
 * preload 运行在沙箱化的渲染进程里，只允许引用 `electron` 与共享类型。
 *
 * 和主进程不同，插件的 preload 构建走 `build.rollupOptions.input`（而不是
 * `build.lib`），产物名由 `output.entryFileNames` 决定、默认取入口文件名
 * （这里是 `index.cjs`）。主进程里的 preload 路径是写死的 `preload.cjs`，
 * 所以这里必须把文件名钉住，避免两处各写一半约定。
 */

import { resolve } from "node:path";
import { defineConfig } from "vite";

export default defineConfig({
  resolve: {
    alias: {
      "@shared": resolve("src/shared"),
    },
  },
  build: {
    rollupOptions: {
      output: {
        entryFileNames: "preload.cjs",
      },
    },
  },
});
