/**
 * 无边框窗口的控制与状态广播（AGENTS.md §7.5）。
 *
 * 渲染层通过 `window.windowApi` 触发最小化 / 最大化 / 关闭，
 * 主进程把窗口状态推回去，供标题栏切换图标。
 *
 * 安全约束：所有操作都作用于「消息来源所属窗口」，
 * 渲染层无法指定窗口 —— 否则多窗口场景下就等于允许跨窗口操作。
 */

import { BrowserWindow, type IpcMainInvokeEvent } from "electron";
import type { NodePlatform, WindowState } from "../shared/types";
import { IPC_PUSH, IPC_WINDOW } from "../shared/ipc-channels";

/**
 * 把 `process.platform` 收窄为本应用支持的三种平台。
 *
 * 其它平台（如 freebsd）沿用 Linux 的自绘按钮布局。
 *
 * @returns 平台标识。
 */
function resolvePlatform(): NodePlatform {
  const platform = process.platform;
  return platform === "darwin" || platform === "win32" ? platform : "linux";
}

/**
 * 读取某个窗口的当前状态。
 *
 * @param window 目标窗口。
 * @returns 可直接推给渲染层的状态对象。
 */
function readState(window: BrowserWindow): WindowState {
  return {
    maximized: window.isMaximized(),
    focused: window.isFocused(),
    platform: resolvePlatform(),
  };
}

/**
 * 把窗口状态推送给该窗口的渲染进程。
 *
 * @param window 目标窗口。
 */
function pushState(window: BrowserWindow): void {
  if (window.isDestroyed()) return;
  window.webContents.send(IPC_PUSH.WINDOW_STATE, readState(window));
}

/**
 * 从事件来源解析出对应的窗口。
 *
 * @param event IPC 事件。
 * @returns 窗口实例；已销毁或来源不可识别时返回 null。
 */
function windowFrom(event: IpcMainInvokeEvent): BrowserWindow | null {
  const window = BrowserWindow.fromWebContents(event.sender);
  return window && !window.isDestroyed() ? window : null;
}

/**
 * 为一组窗口控制通道注册处理函数，并挂上状态推送。
 *
 * @param invoke 用于一次性注册的 `ipcMain.handle` 风格函数。
 * @returns 无。
 */
export function registerWindowControls(
  invoke: (channel: string, handler: (event: IpcMainInvokeEvent) => void) => void,
): void {
  // 最小化：Linux 上部分合成器会忽略，属于环境行为，不额外兜底。
  invoke(IPC_WINDOW.MINIMIZE, (event) => {
    windowFrom(event)?.minimize();
  });

  // 最大化切换：同时处理「已最大化需还原」与「未最大化需最大化」。
  invoke(IPC_WINDOW.TOGGLE_MAXIMIZE, (event) => {
    const window = windowFrom(event);
    if (!window) return;
    if (window.isMaximized()) window.unmaximize();
    else window.maximize();
  });

  // 关闭：走标准 close 流程，macOS 上表现为隐藏窗口而非退出应用。
  invoke(IPC_WINDOW.CLOSE, (event) => {
    windowFrom(event)?.close();
  });
}

/**
 * 为一个窗口挂上状态变化监听，使其最大化图标能实时更新。
 *
 * @param window 目标窗口。
 */
export function attachWindowState(window: BrowserWindow): void {
  // 三个事件覆盖了所有会影响标题栏表现的状态变化。
  for (const eventName of ["maximize", "unmaximize", "focus", "blur"] as const) {
    window.on(eventName as never, () => pushState(window));
  }

  // 首帧也推一次：渲染层晚挂监听时仍能拿到正确状态。
  // 用 `on` 而不是 `once`：dev 下渲染层会被重载（HMR 全量刷新、手动 Ctrl+R），
  // 重载后渲染层收不到初始 `window:state`，标题栏就会按「未知平台」渲染出
  // Windows 风格的 `─ □ ✕`（实测）。每次加载完都补推一次即可。
  window.webContents.on("did-finish-load", () => pushState(window));
}
