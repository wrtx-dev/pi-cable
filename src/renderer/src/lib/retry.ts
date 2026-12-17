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

/**
 * 这次重试能否用 `abort_retry` 取消。
 *
 * **只有助手回合的重试可以**：实测 Pi 1.7.0 的 `abort_retry` 只中止回合重试的
 * sleep 控制器，压缩 / 分支摘要的重试（`summarization_retry_*`）走另一条通路。
 * 对后者显示按钮会给出「假装取消成功」的假象：Pi 仍在重试，卡片随后又冒回来。
 *
 * @param retry 当前重试状态。
 * @returns 可以显示「取消重试」时为 true。
 */
export function canCancelRetry(retry: RetryState): boolean {
  return retry.kind === "turn";
}
