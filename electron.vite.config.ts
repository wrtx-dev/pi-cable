import { resolve } from "node:path";
import { defineConfig, externalizeDepsPlugin } from "electron-vite";
import react from "@vitejs/plugin-react";

/**
 * electron-vite 构建配置。
 *
 * 这里配置三个互相独立的构建目标，且每一个在 `electron-vite dev` 下都支持热更新：
 *
 * 1. `main`     —— Node.js 环境。electron-vite 监听源码变更后重新构建，
 *                  并自动重启 Electron 主进程，使新代码立即生效。
 * 2. `preload`  —— 拥有受限 Electron API 的 Node.js 环境。变更后重新构建
 *                  并重载渲染进程，使新的 `contextBridge` 桥接生效。
 * 3. `renderer` —— 浏览器环境。使用 Vite dev server + React Fast Refresh，
 *                  组件改动即时生效且尽量不丢失状态。
 *
 * 三个进程各自的热更新契约见 AGENTS.md §11。
 */
export default defineConfig({
  main: {
    // 保持 node_modules 外部化：主进程运行在真实 Node 中，
    // 打包原生模块或依赖 Electron 的包会导致它们无法工作。
    plugins: [externalizeDepsPlugin()],
    resolve: {
      alias: {
        // 共享代码（类型 + IPC 通道名）必须能被 Node 侧与浏览器侧同时引用，
        // 且不能引入任何运行时环境假设。
        "@shared": resolve("src/shared"),
      },
    },
    build: {
      rollupOptions: {
        input: { index: resolve("src/main/index.ts") },
      },
    },
  },

  preload: {
    plugins: [externalizeDepsPlugin()],
    resolve: {
      alias: {
        "@shared": resolve("src/shared"),
      },
    },
    build: {
      rollupOptions: {
        input: { index: resolve("src/preload/index.ts") },
      },
    },
  },

  renderer: {
    root: resolve("src/renderer"),
    plugins: [react()],
    resolve: {
      alias: {
        "@shared": resolve("src/shared"),
        "@renderer": resolve("src/renderer/src"),
      },
    },
    build: {
      rollupOptions: {
        input: { index: resolve("src/renderer/index.html") },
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
  },
});
