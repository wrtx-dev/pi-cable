/**
 * 左栏底部状态卡（AGENTS.md §7.9）。
 *
 * 取代原来的 36px 状态栏：指标住在侧栏底部的一块下沉面板里，
 * 因此**宽度固定**（侧栏 240 − 两侧 10），不再需要「窄窗口隐藏某项」那套断点。
 * 侧栏折叠时整卡隐藏。
 *
 * 结构（两行，见 §7.9）：
 * 1. 连接态（生成中 / 压缩中时替换） + 右侧单键主题循环；
 * 2. 吞吐 · 缓存命中率 · 上下文占用 三格并排（上下文那格可点开明细浮层）；
 * 扩展 `setStatus` 文本有则追加一行。
 */

import { Database, Gauge, Loader2, Server, ServerOff } from "lucide-react";
import { useMemo } from "react";
import { ContextUsage, UsagePopover } from "@renderer/components/UsagePopover";
import { formatCompact, formatCompactShort } from "@renderer/lib/format";
import { Tooltip } from "@renderer/components/ui/tooltip";
import { useSettings } from "@renderer/hooks/useSettings";
import { formatCacheHit, lastTurnCacheHit, usageCacheHit } from "@renderer/lib/cache-stats";
import type { ChatEntry } from "@renderer/lib/chat-state";
import { cn } from "@renderer/lib/utils";
import type { SessionStats, ThemeMode, TransportStatus } from "@shared/types";

/**
 * 连接状态对应的文案与圆点配色。
 *
 * @param status 传输状态。
 * @returns 文案键与类名。
 */
function statusMeta(status: TransportStatus): {
  labelKey: import("@shared/i18n").MessageKey;
  /** 图标颜色（同时用于图标本身，不再放文字）。 */
  iconClass: string;
} {
  switch (status.phase) {
    case "starting":
      return { labelKey: "status.starting", iconClass: "text-amber-500 animate-pulse" };
    case "ready":
      return { labelKey: "status.ready", iconClass: "text-emerald-600 dark:text-emerald-400" };
    case "exited":
      return { labelKey: "status.exited", iconClass: "text-destructive" };
    case "error":
      return { labelKey: "status.error", iconClass: "text-destructive" };
    default:
      return { labelKey: "status.disconnected", iconClass: "text-muted-foreground/50" };
  }
}

/**
 * 从消息列表末尾回溯「本轮缓存命中率」，不复制数组。
 *
 * @param entries 当前会话条目。
 * @returns 命中结果；没有可用样本时为 null。
 */
function lastTurnCacheHitFromTail(entries: ChatEntry[]): ReturnType<typeof lastTurnCacheHit> {
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    const entry = entries[index];
    if (!entry) continue;
    const hit = lastTurnCacheHit([entry.message]);
    if (hit) return hit;
  }
  return null;
}

/**
 * 状态卡中的一格指标：图标 + 数值，整格作为悬停说明的命中区。
 *
 * @param props.icon 行首图标（固定 12px，不抢数值的注意力）。
 * @param props.label 悬停说明。
 * @param props.value 主要数值文本。
 * @param props.dim 无数据时整行退成弱色。
 */
function Metric({
  icon,
  label,
  value,
  dim,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  dim?: boolean;
}): JSX.Element {
  return (
    <div className="flex min-w-0 items-center justify-center gap-1" title={label}>
      <span className={cn("flex size-3 shrink-0 items-center justify-center", dim && "opacity-50")}>
        {icon}
      </span>
      <span
        className={cn(
          "min-w-0 truncate font-mono text-2xs tabular-nums",
          dim ? "text-muted-foreground/60" : "text-muted-foreground",
        )}
      >
        {value}
      </span>
    </div>
  );
}

/**
 * 左栏底部状态卡。
 *
 * @param props.stats 会话统计。
 * @param props.status 传输状态。
 * @param props.streaming 是否正在生成。
 * @param props.compacting 是否正在压缩上下文。
 * @param props.tokensPerSecond 实时/最终吞吐量。
 * @param props.entries 当前会话消息列表，用于取「本轮」缓存命中率。
 * @param props.extensionStatuses 扩展通过 `setStatus` 投放的状态条目。
 */
export function StatusCard({
  stats,
  status,
  streaming,
  compacting,
  tokensPerSecond,
  entries,
  extensionStatuses,
}: {
  stats: SessionStats | null;
  status: TransportStatus;
  streaming: boolean;
  compacting: boolean;
  tokensPerSecond: number | null;
  entries: ChatEntry[];
  extensionStatuses: Array<{ key: string; text: string }>;
}): JSX.Element {
  const { t } = useSettings();
  const meta = statusMeta(status);

  // 会话累计命中率：与上下文占用同源（`get_session_stats`）。
  // 没有缓存活动时显示 `—`（不是 0%），避免把「提供方不支持缓存」说成「全 miss」。
  const sessionHit = usageCacheHit(stats?.tokens);
  const sessionHitText = sessionHit.reported ? (formatCacheHit(sessionHit) ?? "—") : "—";

  // 本轮命中率：取最后一条带用量的助手消息，流式中随 `message_update` 更新。
  const turnHit = useMemo(
    () =>
      // 只从**最后一条**开始回溯，且不复制数组：流式合帧每 33ms 换一次 entries
      // 引用，`entries.map(...)` 会让 1800 条历史每帧重建一次数组（实测抖动）。
      lastTurnCacheHitFromTail(entries),
    [entries],
  );

  /*
   * 连接态只回答一个问题：**现在能不能连上 Pi**（§7.9）。
   *
   * 「正在生成 / 压缩」本来是这里的文案，但它已经移到输入框左上方的工作指示
   * （`WorkIndicator`）：那是「这一轮干得怎么样」，而状态卡属于「后端通不通」——
   * 两件事混在一行时，用户看到「生成中」就分不清连接是否正常。
   */
  const headLabel = t(meta.labelKey);

  const contextTitle = stats?.contextUsage
    ? t("status.ctxTitleWithUsage", {
        used:
          stats.contextUsage.tokens === null ? "—" : formatCompact(stats.contextUsage.tokens),
        window: formatCompact(stats.contextUsage.contextWindow),
        percent:
          stats.contextUsage.percent === null ? "—" : `${Math.round(stats.contextUsage.percent)}%`,
      })
    : t("status.ctxTitle");

  return (
    // 单行、四格**严格等宽**：连接态（彩色图标）/ 吞吐 / 缓存命中 / 上下文占用。
    // 220px 宽下只放「图标 + 短数值」，长文本（tokens/window、费用）在 tooltip 与浮层里。
    <div className="mx-2.5 mb-2.5 shrink-0 rounded-lg bg-canvas-sunken px-1.5 py-1.5">
      {/* 四格**严格均分**：`grid-cols-4` + 无 gap，每格 `w-full` 并居中；
          内容用 `min-w-0` 截断而不是撑宽列（否则长数值会把均分挤歪）。 */}
      <div className="grid grid-cols-4 items-center">
        {/* 1. 连接态：只用彩色图标（绿=就绪、琥珀=启动中、灰=未连接、红=退出/错误）。 */}
        {/* `side="top"`：状态卡贴着窗口底部，向下弹会被窗口边缘裁掉（用户实测）。 */}
        <Tooltip label={headLabel} side="top">
          <span
            role="img"
            aria-label={headLabel}
            title={headLabel}
            className="flex w-full items-center justify-center"
          >
            {status.phase === "starting" ? (
              <Loader2 className={cn("size-3.5", meta.iconClass)} />
            ) : status.phase === "ready" ? (
              <Server className={cn("size-3.5", meta.iconClass)} />
            ) : (
              <ServerOff className={cn("size-3.5", meta.iconClass)} />
            )}
          </span>
        </Tooltip>

        {/* 2. 吞吐：仪表盘 + `48 t/s`。 */}
        <div className="flex w-full min-w-0 items-center justify-center">
          <Metric
            icon={<Gauge className="size-3 text-muted-foreground" />}
            label={streaming ? t("status.throughputTitleLive") : t("status.throughputTitleFinal")}
            value={
              tokensPerSecond === null
                ? "—"
                : `${streaming ? "" : "~"}${formatCompactShort(tokensPerSecond)} t/s`
            }
            dim={tokensPerSecond === null}
          />
        </div>

        {/* 3. 缓存命中率。 */}
        <div className="flex w-full min-w-0 items-center justify-center">
          <Metric
            icon={<Database className="size-3 text-muted-foreground" />}
            label={
              sessionHit.reported
                ? t("status.cacheTitle", {
                    cached: formatCompact(sessionHit.cachedTokens),
                    prompt: formatCompact(sessionHit.promptTokens),
                  })
                : t("status.cacheEmptyTitle")
            }
            value={sessionHitText}
            dim={!sessionHit.reported}
          />
        </div>

        {/* 4. 上下文占用：只显示占比，点击开明细浮层。 */}
        <div className="flex w-full min-w-0 items-center justify-center">
          <UsagePopover
            stats={stats}
            turnHit={turnHit}
            trigger={
              <button
                type="button"
                className="flex min-w-0 items-center rounded px-0.5 py-0.5 transition-colors hover:bg-background/70"
                title={contextTitle}
              >
                <ContextUsage stats={stats} variant="percent" />
              </button>
            }
          />
        </div>
      </div>

      {/* 压缩中：单行里用一行小字提示（不参与四格布局）。 */}
      {compacting ? (
        <div className="mt-1 flex items-center justify-center gap-1 text-2xs text-muted-foreground">
          <span className="size-1.5 animate-pulse-dot rounded-full bg-foreground" />
          {t("status.compacting")}
        </div>
      ) : null}

      {/* 3. 扩展 setStatus：有才占行（§7.11）。 */}
      {extensionStatuses.length > 0 ? (
        <div className="mt-1 space-y-0.5">
          {extensionStatuses.map((item) => (
            <div
              key={item.key}
              className="truncate font-mono text-2xs text-muted-foreground"
              title={`${item.text} · ${t("extUi.statusHint")}`}
            >
              {item.text}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
