/**
 * 上下文压缩卡片（AGENTS.md §7.9）。
 *
 * 压缩是「改写历史」的动作，用户要看得到它发生在什么时候、结果是什么：
 * - 进行中：消息流末尾出现一张「正在压缩上下文…」的卡片（带呼吸点）；
 * - 完成后：变成一张可折叠的摘要卡片，展示压缩前后的 token 与摘要正文。
 *
 * 历史会话里的同类卡片来自 `get_messages` 的 `compactionSummary` 消息
 * （Pi 自己也会把压缩记录放进消息列表），两者用同一个组件渲染，样子一致。
 */

import { Archive, ChevronRight } from "lucide-react";
import { Suspense, lazy, useState } from "react";
import { useSettings } from "@renderer/hooks/useSettings";
import { cn } from "@renderer/lib/utils";
import type { CompactionSummaryMessage } from "@shared/types";
import { formatCompact } from "@renderer/components/UsagePopover";

/** 摘要用 Markdown 渲染，与助手消息保持一致（懒加载避免拖慢首屏）。 */
const MarkdownContent = lazy(() =>
  import("@renderer/components/Markdown").then((module) => ({ default: module.MarkdownContent })),
);

/**
 * 正在压缩时的占位卡片。
 */
export function CompactionRunningCard(): JSX.Element {
  const { t } = useSettings();
  return (
    <div className="my-2 flex items-center gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2">
      <Archive className="size-3.5 shrink-0 text-muted-foreground" />
      <span className="text-xs font-medium">{t("compact.runningTitle")}</span>
      <span className="ml-auto flex shrink-0 items-center gap-1.5 text-[0.6875rem] text-muted-foreground">
        <span className="size-1.5 animate-pulse-dot rounded-full bg-foreground" />
        {t("status.compacting")}
      </span>
    </div>
  );
}

/**
 * 压缩完成后的摘要卡片。
 *
 * @param props.message 摘要消息（实时生成的与会话历史里的同构）。
 * @param props.defaultOpen 初始是否展开；默认展开，让用户直接看到压缩后的内容。
 */
export function CompactionSummaryCard({
  message,
  defaultOpen = true,
}: {
  message: CompactionSummaryMessage;
  defaultOpen?: boolean;
}): JSX.Element {
  const { t } = useSettings();
  const [open, setOpen] = useState(defaultOpen);

  return (
    <div className="my-2 overflow-hidden rounded-lg border border-border bg-card/50">
      <button
        type="button"
        onClick={() => setOpen((previous) => !previous)}
        className="flex w-full items-center gap-2 px-3 py-2 text-left transition-colors hover:bg-accent/40"
        aria-expanded={open}
      >
        <ChevronRight
          className={cn(
            "size-3.5 shrink-0 text-muted-foreground transition-transform",
            open && "rotate-90",
          )}
        />
        <Archive className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="shrink-0 text-xs font-medium">{t("compact.cardTitle")}</span>
        <span className="min-w-0 flex-1 truncate text-[0.6875rem] text-muted-foreground">
          {t("compact.cardHint", { before: formatCompact(message.tokensBefore) })}
        </span>
      </button>

      {open ? (
        <div className="border-t border-border/60 px-3 py-2">
          <div className="mb-1 text-[0.6875rem] uppercase tracking-wide text-muted-foreground">
            {t("compact.summary")}
          </div>
          <div className="max-h-80 overflow-y-auto text-sm">
            <Suspense
              fallback={
                <pre className="whitespace-pre-wrap break-words font-mono text-[0.75rem] leading-relaxed">
                  {message.summary}
                </pre>
              }
            >
              <MarkdownContent content={message.summary} />
            </Suspense>
          </div>
        </div>
      ) : null}
    </div>
  );
}
