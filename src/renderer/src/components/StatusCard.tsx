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

import { ArrowUpRight, Database, Monitor, Moon, Sun } from "lucide-react";
import { useMemo } from "react";
import { ContextUsage, UsagePopover } from "@renderer/components/UsagePopover";
import { formatCompact } from "@renderer/lib/format";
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
  dotClass: string;
} {
  switch (status.phase) {
    case "starting":
      return { labelKey: "status.starting", dotClass: "bg-amber-500 animate-pulse-dot" };
    case "ready":
      return { labelKey: "status.ready", dotClass: "bg-emerald-500" };
    case "exited":
      return { labelKey: "status.exited", dotClass: "bg-destructive" };
    case "error":
      return { labelKey: "status.error", dotClass: "bg-destructive" };
    default:
      return { labelKey: "status.disconnected", dotClass: "bg-muted-foreground" };
  }
}

/** 主题循环顺序：浅色 → 深色 → 跟随系统（点击一次前进一格）。 */
const THEME_CYCLE: ThemeMode[] = ["light", "dark", "system"];

/**
 * 单键主题循环按钮。
 *
 * 与设置页「外观 › 主题」写同一份配置（`config.theme`），不存在两套真源（§7.2）。
 *
 * @param props.mode 当前主题模式。
 * @param props.onChange 切换回调。
 */
function ThemeCycleButton({
  mode,
  onChange,
}: {
  mode: ThemeMode;
  onChange: (mode: ThemeMode) => void;
}): JSX.Element {
  const { t } = useSettings();
  const icon = mode === "light" ? Sun : mode === "dark" ? Moon : Monitor;
  const Icon = icon;
  const label =
    mode === "light"
      ? t("status.themeLight")
      : mode === "dark"
        ? t("status.themeDark")
        : t("status.themeSystem");
  const next = THEME_CYCLE[(THEME_CYCLE.indexOf(mode) + 1) % THEME_CYCLE.length];

  return (
    <Tooltip label={label}>
      <button
        type="button"
        onClick={() => onChange(next)}
        // 不要 aria-pressed：它是「循环到下一档」的动作按钮，
        // 不是开关；读屏会把「跟随系统」说成「未按下的切换按钮」（评审发现）。
        aria-label={label}
        className="no-drag flex items-center gap-1.5 rounded px-1 py-0.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
      >
        <Icon className="size-3.5" />
      </button>
    </Tooltip>
  );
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
    <div className="flex min-w-0 items-center gap-1" title={label}>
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
  const { settings, update, t } = useSettings();
  const meta = statusMeta(status);
  const theme = settings?.appearance.theme ?? "system";

  // 会话累计命中率：与上下文占用同源（`get_session_stats`）。
  // 没有缓存活动时显示 `—`（不是 0%），避免把「提供方不支持缓存」说成「全 miss」。
  const sessionHit = usageCacheHit(stats?.tokens);
  const sessionHitText = sessionHit.reported ? (formatCacheHit(sessionHit) ?? "—") : "—";

  // 本轮命中率：取最后一条带用量的助手消息，流式中随 `message_update` 更新。
  const turnHit = useMemo(
    () => lastTurnCacheHit(entries.map((entry) => entry.message)),
    [entries],
  );

  // 连接态一行优先反映「有事情在跑」：生成中 / 压缩中比「就绪」更能解释当前状态。
  const headLabel = compacting
    ? t("status.compacting")
    : streaming
      ? t("status.generating")
      : t(meta.labelKey);
  const headDot = compacting || streaming
    ? "bg-foreground animate-pulse-dot"
    : meta.dotClass;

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
    // 紧凑两行：连接态 + 主题同占第一行，三项指标并排第二行。
    // 原先四行 + 分隔线 + 独立主题行高 ~130px，在 820px 高的窗口里显得又高又空。
    <div className="mx-2.5 mb-2.5 shrink-0 rounded-lg bg-canvas-sunken px-2.5 py-2">
      {/* 1. 连接态（或生成中 / 压缩中）+ 单键主题循环 */}
      <div className="flex items-center gap-1.5">
        <span className={cn("size-1.5 shrink-0 rounded-full", headDot)} />
        <span className="text-2xs">{headLabel}</span>
        <div className="ml-auto -mr-1 flex items-center">
          <ThemeCycleButton
            mode={theme}
            onChange={(mode) => void update({ appearance: { theme: mode } })}
          />
        </div>
      </div>

      {/* 2. 三项指标一行，三栏等宽。
          上下文只显示**占比**（`◔ 53%`）：`531.7k/1M` 这类文本比另外两项长一截，
          三格并排时显得很重、比例失衡（用户实图反馈）。完整 tokens/window 与
          绝对值都在悬停提示与点击后的浮层里。 */}
      <div className="mt-1.5 grid grid-cols-3 items-center gap-x-1.5">
        <Metric
          icon={<ArrowUpRight className="size-3 text-muted-foreground" />}
          label={streaming ? t("status.throughputTitleLive") : t("status.throughputTitleFinal")}
          value={tokensPerSecond === null ? "—" : `${streaming ? "" : "~"}${tokensPerSecond}`}
          dim={tokensPerSecond === null}
        />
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
        {/* 上下文占用：只显示占比，整格可点开明细浮层。 */}
        <div className="min-w-0">
          <UsagePopover
            stats={stats}
            turnHit={turnHit}
            trigger={
              <button
                type="button"
                className="-mx-1 flex w-[calc(100%+0.5rem)] min-w-0 items-center gap-1 rounded px-1 py-0.5 text-left transition-colors hover:bg-background/70"
                title={contextTitle}
              >
                <ContextUsage stats={stats} variant="percent" />
              </button>
            }
          />
        </div>
      </div>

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
