/**
 * token / 费用的明细浮层（AGENTS.md §7.9）。
 *
 * 状态栏只放上下文占用，点击后在这里给出完整统计，
 * 避免把状态栏塞成仪表盘。
 */


import * as React from "react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@renderer/components/ui/dropdown-menu";
import { useSettings } from "@renderer/hooks/useSettings";
import {
  type CacheHit,
  formatCacheHit,
  usageCacheHit,
} from "@renderer/lib/cache-stats";
import {
  CONTEXT_RING_RADIUS,
  contextRingDash,
  contextRingTone,
  ringCircumference,
} from "@renderer/lib/context-ring";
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
 * 紧凑但去掉多余的 `.0`（`200.0k` → `200k`、`1.0M` → `1M`）。
 *
 * 状态栏里 `tokens/window` 会同时出现两个数字，保留 `.0` 既占宽又噪声。
 *
 * @param value 原始数值。
 * @returns 例如 `200k`、`1M`、`5.3k`。
 */
export function formatCompactShort(value: number): string {
  return formatCompact(value).replace(/\.0(?=[kM])/u, "");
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
      <span className="text-2xs text-muted-foreground">{label}</span>
      <span className="font-mono text-2xs text-foreground">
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
        <div className="mb-2 text-2xs font-medium uppercase tracking-wide text-muted-foreground">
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
          <p className="py-2 text-2xs text-muted-foreground">{t("usage.notReady")}</p>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * 上下文占用的圆形进度环。
 *
 * 相比仪表盘图标，圆环本身就能读出「用了多少」：弧长 = 百分比。
 * 颜色沿用阈值（<70 中性 / ≥70 预警 / ≥90 危险），`percent` 为 null（刚压缩完）
 * 时只画底色轨道，与状态栏的 `—` 对应。
 *
 * @param props.percent 占用百分比（0–100）；null 表示暂无有效用量。
 */
function ContextRing({ percent }: { percent: number | null }): JSX.Element {
  const radius = CONTEXT_RING_RADIUS;
  const circumference = ringCircumference(radius);
  const dash = contextRingDash(percent, circumference);

  const tone =
    contextRingTone(percent) === "danger"
      ? "text-destructive"
      : contextRingTone(percent) === "warning"
        ? "text-amber-500"
        : contextRingTone(percent) === "empty"
          ? "text-foreground/30"
          : "text-foreground/70";

  return (
    <svg
      viewBox="0 0 16 16"
      className="size-4 shrink-0"
      aria-hidden
      data-context-ring={
        percent === null || !Number.isFinite(percent)
          ? "empty"
          : Math.round(Math.min(100, Math.max(0, percent)))
      }
    >
      {/* 底色轨道：未占用部分始终可见，空会话时只剩这一圈。 */}
      <circle
        cx="8"
        cy="8"
        r={radius}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        className="text-border"
      />
      {/* 已占用弧：从 12 点方向顺时针。 */}
      <circle
        cx="8"
        cy="8"
        r={radius}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeDasharray={`${dash} ${circumference}`}
        transform="rotate(-90 8 8)"
        className={cn("transition-[stroke-dasharray] duration-300", tone)}
      />
    </svg>
  );
}

/**
 * 上下文占用：**圆形进度环** + `tokens/window`（如 `5.3k/1M`）。
 *
 * 用环而不是横向进度条（用户明确要求）：环只占 14px，却同时表达了「占比」与
 * 「还剩多少」，比一根 3px 的条更省宽度；数字仍然保留，用来读具体值。
 *
 * 颜色阈值（§7.9）：< 70% 中性，70–89% 预警，≥ 90% 危险 —— 环与数字共用同一套。
 *
 * @param props.stats 会话统计。
 */
export function ContextUsage({
  stats,
}: {
  stats: SessionStats | null;
}): JSX.Element {
  const context = stats?.contextUsage;
  const percent = context?.percent ?? null;

  /**
   * 数字的颜色跟随同一套阈值（环用弧长表达「多少」，数字用颜色提示「危不危险」）。
   *
   * @param value 百分比；null 表示刚压缩完、暂无有效用量。
   * @returns Tailwind 文本颜色类名。
   */
  const toneClass = (value: number | null): string => {
    if (value === null) return "text-muted-foreground";
    if (value >= 90) return "text-destructive";
    if (value >= 70) return "text-amber-500";
    return "text-muted-foreground";
  };

  const tone = toneClass(percent);

  return (
    <span className="flex items-center gap-1.5">
      <ContextRing percent={percent} />
      <span className={cn("font-mono tabular-nums", tone)}>
        {context === undefined
          ? "—"
          : context.tokens === null
            ? `—/${formatCompactShort(context.contextWindow)}`
            : `${formatCompactShort(context.tokens)}/${formatCompactShort(context.contextWindow)}`}
      </span>
    </span>
  );
}

