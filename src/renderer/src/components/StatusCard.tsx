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

import { Database, Gauge, Monitor, Moon, Sun } from "lucide-react";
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
  const headDot = meta.dotClass;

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
    // 单行紧凑：连接态 + 三项指标 + 主题按钮全在一行。
    // 220px 宽下必须靠「图标 + 短数值」表达，任何带单位的长文本都会把行撑爆
    // （`531.7k/1M` 这类明细放在悬停提示与点击后的浮层里，不进这一行）。
    <div className="mx-2.5 mb-2.5 shrink-0 rounded-lg bg-canvas-sunken px-2.5 py-1.5">
      <div className="flex items-center gap-2">
        {/* 1. 连接态（生成中 / 压缩中优先）+ 单键主题循环 */}
        <span className={cn("size-1.5 shrink-0 rounded-full", headDot)} />
        <span className="min-w-0 shrink truncate text-2xs">{headLabel}</span>

        {/* 2. 三项指标：吞吐 / 缓存命中 / 上下文占用（只显示占比）。 */}
        {/* 压缩中：单行布局里用一个小胶囊追加在指标前（§7.9 要求可见）。 */}
        {compacting ? (
          <span className="flex shrink-0 items-center gap-1 text-2xs text-muted-foreground">
            <span className="size-1.5 animate-pulse-dot rounded-full bg-foreground" />
            {t("status.compacting")}
          </span>
        ) : null}

        <div className="ml-auto flex shrink-0 items-center gap-2">
          <Metric
            // 图标换成仪表盘：↑ 箭头读起来像「上传」，与吞吐量的语义对不上。
            icon={<Gauge className="size-3 text-muted-foreground" />}
            label={streaming ? t("status.throughputTitleLive") : t("status.throughputTitleFinal")}
            // 带单位 `t/s`：`48` 这种裸数字读者无法确认是 token 还是请求数。
            // 结束后的值仍是估算（用 Pi 的 durationMs），保留 `~` 前缀。
            value={
              tokensPerSecond === null
                ? "—"
                : // 大数字压缩到 `1.2k`，否则 220px 里会把另外两项挤出去。
                  `${streaming ? "" : "~"}${formatCompactShort(tokensPerSecond)} t/s`
            }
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
          <UsagePopover
            stats={stats}
            turnHit={turnHit}
            trigger={
              <button
                type="button"
                className="-my-0.5 flex min-w-0 items-center rounded px-0.5 py-0.5 transition-colors hover:bg-background/70"
                title={contextTitle}
              >
                <ContextUsage stats={stats} variant="percent" />
              </button>
            }
          />
        </div>

        <div className="-mr-1 flex shrink-0 items-center">
          <ThemeCycleButton
            mode={theme}
            onChange={(mode) => void update({ appearance: { theme: mode } })}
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
