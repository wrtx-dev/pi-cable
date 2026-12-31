/**
 * 输入框发送快捷键判定（AGENTS.md §7.1、§7.6）。
 *
 * 规则：
 * - 空闲时由设置里的「发送键」决定 Enter 是发送还是换行；Cmd/Ctrl+Enter 仍可发送；
 * - 生成中按新约定（§7.1）：`Enter` 发送当前选择的语义，`Cmd/Ctrl+Enter` 发送**相反**
 *   语义（当前「跟进」→ 引导；当前「引导」→ 跟进）；不受发送键设置影响；
 * - `Shift+Enter` 始终换行（含带修饰键的组合），`Alt+Enter` 不发送。
 */

import type { SendKey, StreamingSendMode } from "@shared/types";

/** 键盘事件里判定发送键所需的最小字段集。 */
export interface ComposerSubmitKeyEvent {
  key: string;
  shiftKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
}

/**
 * 判断当前按键是否应触发表单提交（发送 / 引导 / 跟进）。
 *
 * 补全面板打开时由面板先消费 Enter，不走这里（见 Composer.handleKeyDown）。
 *
 * @param event 键盘事件或同形对象。
 * @param sendKey 设置里的发送键模式。
 * @returns 是否提交。
 */
export function isComposerSubmitEnter(
  event: ComposerSubmitKeyEvent,
  sendKey: SendKey,
): boolean {
  if (event.key !== "Enter" || event.shiftKey || event.altKey) return false;
  // Cmd/Ctrl+Enter 两种模式都接受：生成中配合当前引导 / 跟进选择使用。
  if (event.ctrlKey || event.metaKey) return true;
  return sendKey === "enter";
}

/**
 * 生成中的 Enter 路由（AGENTS.md §7.1）。
 *
 * - 无修饰键 Enter：按当前选择（引导 / 跟进）发送；
 * - Cmd/Ctrl+Enter：发送相反语义（当前跟进 → 引导；当前引导 → 跟进）；
 * - Shift+Enter 始终换行；Alt 组合不发送；其它按键返回 null。
 *
 * @param event 键盘事件或同形对象。
 * @param currentMode 当前选中的生成中语义。
 * @returns 要使用的发送语义；不应提交时为 null。
 */
export function streamingEnterMode(
  event: ComposerSubmitKeyEvent,
  currentMode: StreamingSendMode,
): StreamingSendMode | null {
  if (event.key !== "Enter" || event.shiftKey || event.altKey) return null;
  if (event.ctrlKey || event.metaKey) {
    return currentMode === "steer" ? "followUp" : "steer";
  }
  return currentMode;
}

/**
 * 是否为召回排队消息的快捷键（对齐 TUI `app.message.dequeue`：Alt+Up）。
 *
 * 只接受 Alt+Up（不带 Shift/Ctrl/Cmd）；在补全面板与历史浏览之前优先处理。
 *
 * @param event 键盘事件或同形对象。
 * @returns 是 Alt+Up 时 true。
 */
export function isQueueDequeueKey(event: ComposerSubmitKeyEvent): boolean {
  return (
    event.key === "ArrowUp" &&
    event.altKey &&
    !event.shiftKey &&
    !event.ctrlKey &&
    !event.metaKey
  );
}
