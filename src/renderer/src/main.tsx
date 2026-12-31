/**
 * 渲染进程入口。
 *
 * 挂载 React 根节点并包裹配置提供者（配置里含主题与字号）。
 * 全局样式在此一次性引入，保证 Tailwind 指令与设计令牌进入产物。
 */

import React from "react";
import ReactDOM from "react-dom/client";
import { App } from "@renderer/App";
import { ErrorBoundary } from "@renderer/components/ErrorBoundary";
import { SettingsProvider } from "@renderer/hooks/useSettings";
import "@renderer/styles/globals.css";
// xterm 基础样式很小（约 4KB），直接随主样式加载：懒加载面板时不会出现
// dev / 生产 CSS 路径解析差异；终端 JS 仍由 App 通过 lazy() 按需加载。
import "@xterm/xterm/css/xterm.css";

/**
 * 挂载应用。
 *
 * 使用 `createRoot`（React 18 API）；`StrictMode` 在开发态会重复触发
 * effect 以暴露副作用问题，这正是我们希望在开发时发现的问题。
 */
const container = document.getElementById("root");
if (!container) {
  throw new Error("找不到 #root 挂载点");
}

ReactDOM.createRoot(container).render(
  <React.StrictMode>
    {/* 错误边界放在最外层：任何渲染异常都变成可读面板，而不是白屏。 */}
    <ErrorBoundary>
      <SettingsProvider>
        <App />
      </SettingsProvider>
    </ErrorBoundary>
  </React.StrictMode>,
);
