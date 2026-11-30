/**
 * 自动重试卡片（AGENTS.md §7.9）。
 *
 * 请求失败后 Pi 会自己等一段时间再试，期间**什么都不会出现** —— 界面看起来像卡住了。
 * 这张卡片放在消息流末尾（和压缩卡片同一位置），说明：
 * - 是哪一类重试（助手回合 / 压缩 / 分支摘要）；
 * - 第几次、总共几次、还有几秒；
 * - 失败原因（提供方原文，例如 `529 overloaded`）；
 * - 不想等可以按 Esc 中止。
 *
 * 倒计时是客户端算的：协议只给 `delayMs`，`chat-state` 收到事件时记下 `startedAt`，
 * 这里每 250ms 重算一次（一次性 setTimeout 链会让「到点」与真实下一轮错位）。
 */

import { RotateCcw } from "lucide-react";
import { useEffect, useState } from "react";
import { useSettings } from "@renderer/hooks/useSettings";
import { retryRemainingMs, retryRemainingSeconds } from "@renderer/lib/retry";
import type { RetryState } from "@renderer/lib/chat-state";
import { cn } from "@renderer/lib/utils";

/**
 * 重试进行中的卡片。
 *
 * @param props.retry 当前重试状态。
 */
export function RetryCard({ retry }: { retry: RetryState }): JSX.Element {
  const { t } = useSettings();
  /** 用于驱动倒计时的当前时间；只在挂载期间走表。 */
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    // 250ms 足够让「1s / 2s」看起来连续，又不至于每帧重渲染。
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, []);

  const seconds = retryRemainingSeconds(retryRemainingMs(retry, now));
  const title =
    retry.kind === "turn"
      ? t("retry.turnTitle")
      : retry.source === "branchSummary"
        ? t("retry.branchSummaryTitle")
        : t("retry.summarizationTitle");

  return (
    <div
      className={cn(
        "my-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2",
        "text-amber-700 dark:text-amber-400",
      )}
      role="status"
      aria-live="polite"
      data-retry-card=""
    >
      <div className="flex items-center gap-2">
        <RotateCcw className="size-3.5 shrink-0" />
        <span className="text-xs font-medium">{title}</span>
        <span className="ml-auto shrink-0 font-mono text-[0.6875rem]">
          {t("retry.countdown", {
            seconds,
            attempt: retry.attempt,
            maxAttempts: retry.maxAttempts,
          })}
        </span>
      </div>

      {retry.errorMessage ? (
        <p
          className="mt-1 break-words font-mono text-[0.6875rem] leading-relaxed opacity-90"
          title={retry.errorMessage}
        >
          {t("retry.reason", { message: retry.errorMessage })}
        </p>
      ) : null}

      <p className="mt-1 text-[0.625rem] opacity-70">{t("retry.hint")}</p>
    </div>
  );
}
