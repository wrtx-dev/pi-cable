/**
 * 渲染层 Vite 配置（由 `@electron-forge/plugin-vite` 调用）。
 *
 * 插件已经补上：`base: './'`（生产环境用 file:// 加载）、dev server 与 HMR 注入、
 * 以及 `<NAME>_VITE_DEV_SERVER_URL` 常量。
 * 这里负责三件事：root、别名、手工分包 —— 外加把 outDir 指回项目根（见下）。
 */

import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  // 渲染层的 index.html 与源码都在 src/renderer 下。
  root: resolve("src/renderer"),
  plugins: [react()],
  resolve: {
    alias: {
      "@shared": resolve("src/shared"),
      "@renderer": resolve("src/renderer/src"),
    },
  },
  build: {
    /**
     * 必须显式指回项目根。
     *
     * 插件默认把 outDir 写成相对 **root** 的 `.vite/renderer/<name>`；我们改了
     * root 之后它会落到 `src/renderer/.vite/...`，`electron-forge package`
     * 不会把这个目录放进 app（实测启动报 ERR_FILE_NOT_FOUND）。
     * 目录名要与 forge.config.ts 里的 renderer name 保持一致（main_window）。
     */
    outDir: resolve(".vite/renderer/main_window"),
    emptyOutDir: true,
    rollupOptions: {
      output: {
        /**
         * 手工分包：把体积最大、变动最小的两组依赖拆出去。
         *
         * markdown 栈（react-markdown + remark + rehype + lowlight + highlight.js）
         * 占了产物的一半以上，而它只在渲染消息时才用到 —— 拆成独立 chunk 后
         * 首屏只需要解析主 chunk（AGENTS §12 的「分包」待办）。
         */
        manualChunks: {
          markdown: ["react-markdown", "remark-gfm", "rehype-highlight"],
          react: ["react", "react-dom"],
        },
      },
    },
  },
});
