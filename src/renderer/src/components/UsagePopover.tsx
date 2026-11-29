/**
 * token / 费用的明细浮层（AGENTS.md §7.9）。
 *
 * 状态栏只放上下文占用，点击后在这里给出完整统计，
 * 避免把状态栏塞成仪表盘。
 */

import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@renderer/components/ui/dropdown-menu";
import { useSettings } from "@renderer/hooks/useSettings";
import {
  type CacheHit,
  formatCacheHit,
  usageCacheHit,
} from "@renderer/lib/cache-stats";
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
 * @param props.turnHit 本轮（最后一条助手消息）的缓存命中率；无数据时传 null。
 * @param props.trigger 触发元素（状态栏里的上下文占用区域）。
 */
export function UsagePopover({
  stats,
  turnHit,
  trigger,
}: {
  stats: SessionStats | null;
  turnHit: CacheHit | null;
  trigger: React.ReactNode;
}): JSX.Element {
  const { t } = useSettings();
  const context = stats?.contextUsage;
  // 会话累计命中率与状态栏同源，分母含缓存写入（见 lib/cache-stats.ts）。
  const sessionHit = usageCacheHit(stats?.tokens);
  const sessionHitText = sessionHit.reported ? formatCacheHit(sessionHit) : null;
  const turnHitText = turnHit?.reported ? formatCacheHit(turnHit) : null;

  /**
   * 生成命中率的补充说明（命中数 / 提示 token 数）。
   *
   * @param hit 命中率结果。
   * @returns 本地化文本；无数据时为 undefined。
   */
  const hitHint = (hit: CacheHit | null): string | undefined =>
    hit && hit.promptTokens > 0
      ? t("usage.cacheHitDetail", {
          cached: formatCompact(hit.cachedTokens),
          prompt: formatCompact(hit.promptTokens),
        })
      : undefined;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>

      <DropdownMenuContent align="start" side="top" className="w-64 p-3">
        <div className="mb-2 text-[0.6875rem] font-medium uppercase tracking-wide text-muted-foreground">
          {t("usage.title")}
        </div>

        {stats ? (
          <>
            <StatRow label={t("usage.input")} value={formatCompact(stats.tokens.input)} />
            <StatRow label={t("usage.output")} value={formatCompact(stats.tokens.output)} />
            {/* 缓存命中能显著降低成本，单独列出更有参考价值。 */}
            <StatRow label={t("usage.cacheRead")} value={formatCompact(stats.tokens.cacheRead)} />
            <StatRow label={t("usage.cacheWrite")} value={formatCompact(stats.tokens.cacheWrite)} />
            {/* 命中率放末尾：先给出绝对值，再给比例，符合「先因后果」。 */}
            <StatRow
              label={t("usage.cacheHit")}
              value={sessionHitText ?? t("usage.cacheHitNoData")}
              hint={hitHint(sessionHit)}
            />
            {turnHitText ? (
              <StatRow
                label={t("usage.cacheHitTurn")}
                value={turnHitText}
                hint={hitHint(turnHit)}
              />
            ) : null}

            <div className="my-2 border-t border-border" />
            <StatRow label={t("usage.total")} value={formatCompact(stats.tokens.total)} />
            <StatRow label={t("usage.cost")} value={formatCost(stats.cost)} />

            <div className="my-2 border-t border-border" />
            <StatRow
              label={t("usage.messages")}
              value={String(stats.totalMessages)}
              hint={t("usage.asks", { n: stats.userMessages })}
            />
            <StatRow
              label={t("usage.toolCalls")}
              value={String(stats.toolCalls)}
              hint={t("usage.results", { n: stats.toolResults })}
            />

            {context ? (
              <>
                <div className="my-2 border-t border-border" />
                {/* tokens / percent 为 null 时说明刚压缩完，尚无有效用量。 */}
                <StatRow
                  label={t("usage.context")}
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
          <p className="py-2 text-[0.6875rem] text-muted-foreground">{t("usage.notReady")}</p>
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
  const { t } = useSettings();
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
      <span>{t("status.ctx")}</span>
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
