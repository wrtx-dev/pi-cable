/**
 * 重试倒计时的纯函数（AGENTS.md §7.9）。
 *
 * 协议里的 `auto_retry_start` / `summarization_retry_scheduled` 只给 `delayMs`，
 * 没有「什么时候开始等」的时间戳；界面要显示「还有几秒」必须自己起算，
 * 因此 `chat-state` 在收到事件时记下 `startedAt`，这里只负责换算与夹取。
 */

import type { RetryState } from "@renderer/lib/chat-state";

/** 倒计时下限：到点后停在 0，不显示负数（真实的下一轮由 Pi 决定）。 */
export function retryRemainingMs(retry: RetryState, now: number): number {
  if (retry.delayMs <= 0) return 0;
  return Math.max(0, retry.delayMs - Math.max(0, now - retry.startedAt));
}

/**
 * 剩余时间取整到「秒」，向上取整。
 *
 * 向上取整是为了让 0.4s 显示成 1s 而不是 0s —— 显示 0 会让人以为已经开始了。
 *
 * @param remainingMs 剩余毫秒。
 * @returns 秒数（≥0）。
 */
export function retryRemainingSeconds(remainingMs: number): number {
  return Math.max(0, Math.ceil(remainingMs / 1000));
}
