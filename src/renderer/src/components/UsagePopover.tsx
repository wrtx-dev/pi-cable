/**
 * token / 费用的明细浮层（AGENTS.md §7.9）。
 *
 * 状态栏只放上下文占用，点击后在这里给出完整统计，
 * 避免把状态栏塞成仪表盘。
 */

import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@renderer/components/ui/dropdown-menu";
import { cn } from "@renderer/lib/utils";
import type { SessionStats } from "@shared/types";

/**
 * 把数字压缩成便于阅读的形式。
 *
 * @param value 原始数值。
 * @returns 例如 `62.4k`、`1.2M`。
 */
export function formatCompact(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}k`;
  return String(Math.round(value));
}

/**
 * 格式化为美元金额。
 *
 * @param value 美元数。
 * @returns 例如 `$0.0237`；极小时显示 `< $0.0001`。
 */
function formatCost(value: number): string {
  if (value <= 0) return "$0.00";
  if (value < 0.0001) return "< $0.0001";
  return `$${value.toFixed(4)}`;
}

/**
 * 一行统计项。
 *
 * @param props.label 指标名。
 * @param props.value 指标值。
 * @param props.hint 可选的补充说明。
 */
function StatRow({
  label,
  value,
  hint,
}: {
  label: string;
  value: string;
  hint?: string;
}): JSX.Element {
  return (
    <div className="flex items-baseline justify-between gap-4 py-0.5">
      <span className="text-[0.6875rem] text-muted-foreground">{label}</span>
      <span className="font-mono text-[0.6875rem] text-foreground">
        {value}
        {hint ? <span className="ml-1.5 text-muted-foreground">{hint}</span> : null}
      </span>
    </div>
  );
}

/**
 * 统计明细浮层。
 *
 * @param props.stats 会话统计。
 * @param props.trigger 触发元素（状态栏里的上下文占用区域）。
 */
export function UsagePopover({
  stats,
  trigger,
}: {
  stats: SessionStats | null;
  trigger: React.ReactNode;
}): JSX.Element {
  const context = stats?.contextUsage;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>

      <DropdownMenuContent align="start" side="top" className="w-64 p-3">
        <div className="mb-2 text-[0.6875rem] font-medium uppercase tracking-wide text-muted-foreground">
          本会话用量
        </div>

        {stats ? (
          <>
            <StatRow label="输入" value={formatCompact(stats.tokens.input)} />
            <StatRow label="输出" value={formatCompact(stats.tokens.output)} />
            {/* 缓存命中能显著降低成本，单独列出更有参考价值。 */}
            <StatRow label="缓存读取" value={formatCompact(stats.tokens.cacheRead)} />
            <StatRow label="缓存写入" value={formatCompact(stats.tokens.cacheWrite)} />

            <div className="my-2 border-t border-border" />
            <StatRow label="合计 token" value={formatCompact(stats.tokens.total)} />
            <StatRow label="费用" value={formatCost(stats.cost)} />

            <div className="my-2 border-t border-border" />
            <StatRow label="消息" value={String(stats.totalMessages)} hint={`${stats.userMessages} 问`} />
            <StatRow
              label="工具调用"
              value={String(stats.toolCalls)}
              hint={`${stats.toolResults} 结果`}
            />

            {context ? (
              <>
                <div className="my-2 border-t border-border" />
                {/* tokens / percent 为 null 时说明刚压缩完，尚无有效用量。 */}
                <StatRow
                  label="上下文"
                  value={
                    context.tokens === null
                      ? "—"
                      : `${formatCompact(context.tokens)} / ${formatCompact(context.contextWindow)}`
                  }
                  hint={context.percent === null ? undefined : `${Math.round(context.percent)}%`}
                />
              </>
            ) : null}
          </>
        ) : (
          <p className="py-2 text-[0.6875rem] text-muted-foreground">统计尚未就绪</p>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * 上下文占用的进度条 + 数字。
 *
 * 颜色阈值（§7.9）：< 70% 中性，70–89% 预警，≥ 90% 危险。
 *
 * @param props.stats 会话统计。
 * @param props.triggerSlot 由外层决定是否被浮层包裹（这里只返回视觉部分）。
 */
export function ContextUsage({
  stats,
}: {
  stats: SessionStats | null;
}): JSX.Element {
  const context = stats?.contextUsage;
  const percent = context?.percent ?? null;

  /**
   * 依据占用比例选择进度条颜色。
   *
   * @param value 百分比。
   * @returns Tailwind 背景类名。
   */
  const barClass = (value: number): string => {
    if (value >= 90) return "bg-destructive";
    if (value >= 70) return "bg-amber-500";
    return "bg-foreground/40";
  };

  return (
    <span className="flex items-center gap-1.5">
      <span>ctx</span>
      {/* 进度条固定宽度，避免数字变化时抖动。 */}
      <span className="relative block h-[3px] w-14 overflow-hidden rounded-full bg-border">
        <span
          className={cn(
            "absolute inset-y-0 left-0 rounded-full transition-[width]",
            percent === null ? "bg-muted-foreground/40" : barClass(percent),
          )}
          style={{ width: percent === null ? "0%" : `${Math.min(100, Math.max(2, percent))}%` }}
        />
      </span>
      <span className="font-mono">
        {context === undefined
          ? "—"
          : context.tokens === null
            ? `— / ${formatCompact(context.contextWindow)}`
            : `${formatCompact(context.tokens)} / ${formatCompact(context.contextWindow)}`}
      </span>
      <span className="font-mono">
        {percent === null ? "" : `${Math.round(percent)}%`}
      </span>
    </span>
  );
}
