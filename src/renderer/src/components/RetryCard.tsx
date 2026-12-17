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
 *
 * 卡片上有一个「取消重试」按钮（`abort_retry`）：只想放弃这次重试、
 * 不想中止整轮对话时用它，比让用户去按 Esc（= abort 整轮）更准确。
 */

import { RotateCcw, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useSettings } from "@renderer/hooks/useSettings";
import { retryRemainingMs, retryRemainingSeconds } from "@renderer/lib/retry";
import type { RetryState } from "@renderer/lib/chat-state";
import { cn } from "@renderer/lib/utils";

/**
 * 重试进行中的卡片。
 *
 * @param props.retry 当前重试状态。
 * @param props.onCancel 取消这次重试（`abort_retry`）；不传则不显示按钮。
 */
export function RetryCard({
  retry,
  onCancel,
}: {
  retry: RetryState;
  onCancel?: () => void;
}): JSX.Element {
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
        // 黑白主色：用「深色描边 + 淡底 + 等宽数字」表达「这一轮在等你」，不引入彩色。
        // 无边框；用左侧 2px 琥珀色竖条传达「正在等待重试」这个状态。
        "my-1.5 rounded-lg border-l-2 border-l-amber-500 bg-muted/60 px-3 py-1.5",
        "text-foreground",
      )}
      // 外层**不是** live region：卡片里有按钮，而倒计时每秒都在变；
      // 整块标 `role="status"` 会让读屏器每秒把「标题 + 倒计时 + 原因 + 按钮」重读一遍。
      // 只让纯文本部分（标题 / 倒计时 / 原因）参与播报。
      data-retry-card=""
    >
      <div className="flex items-center gap-2" role="status" aria-live="polite">
        <RotateCcw className="size-3.5 shrink-0 animate-spin [animation-duration:2.5s]" />
        <span className="t-label text-xs">{title}</span>
        <span className="t-meta ml-auto shrink-0 font-mono">
          {t("retry.countdown", {
            seconds,
            attempt: retry.attempt,
            maxAttempts: retry.maxAttempts,
          })}
        </span>
      </div>

      {retry.errorMessage ? (
        <p
          className="mt-1 break-words font-mono text-2xs leading-relaxed opacity-90"
          title={retry.errorMessage}
          // 原因属于纯文本信息：与标题 / 倒计时一起播报，但仍不含按钮。
          aria-live="polite"
        >
          {t("retry.reason", { message: retry.errorMessage })}
        </p>
      ) : null}

      <div className="mt-1 flex items-center gap-2">
        <p className="min-w-0 flex-1 text-2xs opacity-70">{t("retry.hint")}</p>
        {onCancel ? (
          <button
            type="button"
            onClick={onCancel}
            className="flex shrink-0 items-center gap-1 rounded bg-foreground/5 px-1.5 py-0.5 text-2xs text-foreground/80 transition-colors hover:bg-accent"
            title={t("retry.cancelHint")}
            // 语言无关锚点：CDP 回归脚本靠它定位（按文案点击在切语言后就失效了）。
            data-retry-cancel=""
          >
            <X className="size-3" />
            {t("retry.cancel")}
          </button>
        ) : null}
      </div>
    </div>
  );
}
