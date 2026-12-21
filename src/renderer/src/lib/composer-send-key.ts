/**
 * 输入框发送快捷键判定（AGENTS.md §7.1、§7.6）。
 *
 * 规则：
 * - `Cmd/Ctrl+Enter` **始终**发送：空闲时发普通消息；生成中按输入框当前选择的
 *   引导（steer）/ 跟进（follow-up）语义路由；
 * - 设置里的「发送键」只决定单独 `Enter` 的行为：
 *   - `enter`：Enter 与 Cmd/Ctrl+Enter 都发送；
 *   - `ctrlEnter`：只有 Cmd/Ctrl+Enter 发送，Enter 用于换行；
 * - `Shift+Enter` 始终换行（含带修饰键的组合），`Alt+Enter` 不发送。
 */

import type { SendKey } from "@shared/types";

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
