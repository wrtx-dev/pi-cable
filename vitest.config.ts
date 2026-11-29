/**
 * 单元测试配置（纯函数优先）。
 *
 * 只测不依赖 Electron / React 运行时的模块：协议分帧、diff 解析、命中率、
 * 会话分组、聊天归并、workspace 决议。组件与 IPC 仍靠 §16 的双通道手测。
 */

import { resolve } from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@shared": resolve("src/shared"),
      "@renderer": resolve("src/renderer/src"),
    },
  },
  test: {
    include: ["src/**/*.test.ts"],
    environment: "node",
  },
});
