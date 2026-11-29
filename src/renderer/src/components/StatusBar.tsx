/**
 * 状态栏（AGENTS.md §7.9）。
 *
 * 从左到右：连接态 · workspace 路径 · 吞吐 · 缓存命中率 · 上下文占用 · 模型 · 思考等级 · 主题。
 *
 * 两条设计约束：
 * - 数字一律等宽 + 取整，避免宽度跳动导致整条状态栏抖动；
 * - 窄窗口按固定顺序降级（先隐藏路径，再隐藏思考文字，最后隐藏吞吐），
 *   但上下文占用、模型、连接态永不被隐藏。
 */

import { Check, ChevronDown, Cpu, Monitor, Moon, Sun } from "lucide-react";
import { useMemo } from "react";
import { ContextUsage, UsagePopover, formatCompact } from "@renderer/components/UsagePopover";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@renderer/components/ui/dropdown-menu";
import { Tooltip } from "@renderer/components/ui/tooltip";
import { useSettings } from "@renderer/hooks/useSettings";
import { formatCacheHit, lastTurnCacheHit, usageCacheHit } from "@renderer/lib/cache-stats";
import type { ChatEntry } from "@renderer/lib/chat-state";
import { cn, tilde } from "@renderer/lib/utils";
import type {
  ModelInfo,
  SessionState,
  SessionStats,
  ThemeMode,
  TransportStatus,
  WindowState,
} from "@shared/types";

/**
 * 思考等级的中文标签。
 *
 * @param level 协议中的等级标识。
 * @returns 中文标签；未知值原样返回。
 */
function thinkingLabel(level: string, t: (key: import("@shared/i18n").MessageKey) => string): string {
  const known = ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const;
  return (known as readonly string[]).includes(level)
    ? t(`thinking.${level}` as import("@shared/i18n").MessageKey)
    : level;
}

/**
 * 连接状态对应的文案与圆点配色。
 *
 * @param status 传输状态。
 * @returns 文案与类名。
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

/**
 * 主题三态快捷切换（设置页是完整控制台，这里是手边入口，共用同一配置源）。
 *
 * @param props.mode 当前主题模式。
 * @param props.onChange 切换回调。
 */
function ThemeToggle({
  mode,
  onChange,
}: {
  mode: ThemeMode;
  onChange: (mode: ThemeMode) => void;
}): JSX.Element {
  const { t } = useSettings();
  const options: Array<{ value: ThemeMode; icon: typeof Sun; label: string }> = [
    { value: "light", icon: Sun, label: t("status.themeLight") },
    { value: "dark", icon: Moon, label: t("status.themeDark") },
    { value: "system", icon: Monitor, label: t("status.themeSystem") },
  ];

  return (
    <div className="flex items-center gap-0.5">
      {options.map(({ value, icon: Icon, label }) => (
        <Tooltip key={value} label={label} side="top">
          <button
            type="button"
            onClick={() => onChange(value)}
            className={cn(
              "rounded p-1 transition-colors hover:bg-accent hover:text-foreground",
              mode === value && "bg-accent text-foreground",
            )}
            aria-label={label}
            aria-pressed={mode === value}
          >
            <Icon className="size-3.5" />
          </button>
        </Tooltip>
      ))}
    </div>
  );
}

/**
 * 取路径的父目录部分（含结尾斜杠），用于「压缩父目录、保留末段」的展示。
 *
 * @param path 已做家目录缩写的路径。
 * @returns 父目录前缀；无父目录时返回空字符串。
 */
function parentPart(path: string): string {
  const index = path.lastIndexOf("/");
  return index <= 0 ? "" : path.slice(0, index + 1);
}

/**
 * 取路径的末段名称。
 *
 * @param path 已做家目录缩写的路径。
 * @returns 末段；无斜杠时返回原串。
 */
function basePart(path: string): string {
  const index = path.lastIndexOf("/");
  return index === -1 ? path : path.slice(index + 1);
}

/**
 * 状态栏。
 *
 * @param props.session 当前会话状态。
 * @param props.stats 会话统计。
 * @param props.workspace 当前 workspace 绝对路径。
 * @param props.models 可用模型。
 * @param props.thinkingLevels 当前模型支持的思考等级。
 * @param props.status 传输状态。
 * @param props.streaming 是否正在生成。
 * @param props.compacting 是否正在压缩上下文。
 * @param props.tokensPerSecond 实时/最终吞吐量。
 * @param props.entries 当前会话消息列表，用于取「本轮」缓存命中率（点击上下文占用可见）。
 * @param props.extensionStatuses 扩展通过 `setStatus` 投放的状态条目。
 * @param props.windowState 窗口状态，用于按宽度降级。
 * @param props.onSelectModel 选择模型。
 * @param props.onSelectThinking 选择思考等级。
 * @param props.homeDir 家目录，用于路径缩写。
 */
export function StatusBar({
  session,
  stats,
  workspace,
  models,
  thinkingLevels,
  status,
  streaming,
  compacting,
  tokensPerSecond,
  entries,
  extensionStatuses,
  windowState,
  onSelectModel,
  onSelectThinking,
  homeDir,
}: {
  session: SessionState | null;
  stats: SessionStats | null;
  workspace: string | undefined;
  models: ModelInfo[];
  thinkingLevels: string[];
  status: TransportStatus;
  streaming: boolean;
  compacting: boolean;
  tokensPerSecond: number | null;
  entries: ChatEntry[];
  extensionStatuses: Array<{ key: string; text: string }>;
  windowState: WindowState | null;
  onSelectModel: (provider: string, modelId: string) => Promise<void>;
  onSelectThinking: (level: string) => Promise<void>;
  homeDir: string | undefined;
}): JSX.Element {
  const { settings, update, t } = useSettings();
  const meta = statusMeta(status);
  const theme = settings?.appearance.theme ?? "system";

  // 会话累计命中率：与上下文占用同源（`get_session_stats`），在 agent_settled 后刷新。
  // 只有提供方报告过缓存活动才展示，避免不支持 prompt 缓存的后端长期显示「0%」。
  const sessionHit = usageCacheHit(stats?.tokens);
  const sessionHitText = sessionHit.reported ? formatCacheHit(sessionHit) : null;

  // 本轮命中率：取最后一条带用量的助手消息，流式中会随 `message_update` 自动更新。
  const turnHit = useMemo(
    () => lastTurnCacheHit(entries.map((entry) => entry.message)),
    [entries],
  );

  const currentModelKey = session?.model ? `${session.model.provider}/${session.model.id}` : null;

  return (
    <footer className="flex h-9 shrink-0 items-center gap-3 overflow-hidden border-t border-border px-3 text-[0.6875rem] text-muted-foreground">
      {/* 连接态：永不隐藏。 */}
      <span className="flex shrink-0 items-center gap-1.5">
        <span className={cn("size-1.5 rounded-full", meta.dotClass)} />
        {t(meta.labelKey)}
      </span>

      {/* workspace 路径：**永不隐藏**。窄窗口时压缩父目录、保留末段项目名，
          这样"我在哪个项目"这个最关键的信息不会消失（§7.9）。 */}
      {workspace ? (
        <span className="flex min-w-0 items-center font-mono" title={workspace}>
          <span className="min-w-0 truncate">{parentPart(tilde(workspace, homeDir))}</span>
          <span className="shrink-0">{basePart(tilde(workspace, homeDir))}</span>
        </span>
      ) : null}

      {/* 运行状态。 */}
      {streaming ? (
        <span className="flex shrink-0 items-center gap-1.5 text-foreground">
          <span className="size-1.5 animate-pulse-dot rounded-full bg-foreground" />
          {t("status.generating")}
        </span>
      ) : null}
      {compacting ? (
        <span className="flex shrink-0 items-center gap-1.5 text-foreground">
          <span className="size-1.5 animate-pulse-dot rounded-full bg-foreground" />
          {t("status.compacting")}
        </span>
      ) : null}

      {/* 吞吐：样本不足时不占位，避免「0 tok/s」这种噪声。极窄时让步给路径。 */}
      {tokensPerSecond !== null ? (
        <span
          className="hidden shrink-0 items-center gap-1 font-mono min-[900px]:flex"
          title={
            streaming ? t("status.throughputTitleLive") : t("status.throughputTitleFinal")
          }
        >
          {/* 结束后加 ~ 标记，提示这是估算值而非当前速度。 */}
          {streaming ? "" : "~"}
          {tokensPerSecond} tok/s
        </span>
      ) : null}

      {/* 缓存命中率（会话累计）：与吞吐同处「token 效率」一档，< 1000px 时让步。 */}
      {sessionHitText ? (
        <span
          className="hidden shrink-0 items-center gap-1 font-mono min-[1000px]:flex"
          title={t("status.cacheTitle", {
            cached: formatCompact(sessionHit.cachedTokens),
            prompt: formatCompact(sessionHit.promptTokens),
          })}
        >
          <span>{t("status.cache")}</span>
          <span>{sessionHitText}</span>
        </span>
      ) : null}

      {/* 扩展状态：由 extension 自己维护的短文本，多了就让位给核心指标。 */}
      {extensionStatuses.length > 0 ? (
        <span className="hidden min-w-0 shrink items-center gap-2 min-[1000px]:flex">
          {extensionStatuses.map((item) => (
            <span
              key={item.key}
              className="max-w-[12rem] truncate rounded bg-muted px-1.5 py-0.5 font-mono text-[0.625rem]"
              title={`${item.text} · ${t("extUi.statusHint")}`}
            >
              {item.text}
            </span>
          ))}
        </span>
      ) : null}

      {/* 上下文占用：点击展开明细。永不隐藏。 */}
      <UsagePopover
        stats={stats}
        turnHit={turnHit}
        trigger={
          <button
            type="button"
            className="flex shrink-0 items-center gap-1 rounded px-1 py-0.5 font-mono transition-colors hover:bg-accent hover:text-foreground"
            title={t("status.ctxTitle")}
          >
            <ContextUsage stats={stats} />
          </button>
        }
      />

      {/* 模型选择。永不隐藏。 */}
      <DropdownMenu>
        <DropdownMenuTrigger
          className="flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 transition-colors hover:bg-accent hover:text-foreground"
          disabled={models.length === 0}
        >
          <Cpu className="size-3" />
          <span className="max-w-[12rem] truncate font-mono">
            {session?.model?.name ?? t("status.noModel")}
          </span>
          <ChevronDown className="size-3 opacity-60" />
        </DropdownMenuTrigger>

        <DropdownMenuContent align="start" side="top" className="max-h-80 w-72 overflow-y-auto">
          <DropdownMenuLabel>{t("status.model")}</DropdownMenuLabel>
          {models.map((model) => {
            const key = `${model.provider}/${model.id}`;
            return (
              <DropdownMenuItem
                key={key}
                onSelect={() => void onSelectModel(model.provider, model.id)}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs">{model.name}</span>
                  <span className="block truncate text-[0.625rem] text-muted-foreground">
                    {model.provider} ·{" "}
                    {t("status.contextWindow", { size: formatCompact(model.contextWindow) })}
                    {model.reasoning ? t("status.reasoningSupported") : ""}
                  </span>
                </span>
                {key === currentModelKey ? <Check className="size-3.5 shrink-0" /> : null}
              </DropdownMenuItem>
            );
          })}
        </DropdownMenuContent>
      </DropdownMenu>

      {/* 思考等级：窄窗口只留图标 + 等级，去掉「思考」二字。 */}
      {thinkingLevels.length > 1 ? (
        <DropdownMenu>
          <DropdownMenuTrigger className="flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 transition-colors hover:bg-accent hover:text-foreground">
            <span className="hidden lg:inline">{t("status.thinking")}</span>
            <span className="font-mono">{thinkingLabel(session?.thinkingLevel ?? "off", t)}</span>
            <ChevronDown className="size-3 opacity-60" />
          </DropdownMenuTrigger>

          <DropdownMenuContent align="start" side="top">
            <DropdownMenuLabel>{t("status.thinkingLevels")}</DropdownMenuLabel>
            {thinkingLevels.map((level) => (
              <DropdownMenuItem key={level} onSelect={() => void onSelectThinking(level)}>
                <span className="flex-1 text-xs">{thinkingLabel(level, t)}</span>
                {session?.thinkingLevel === level ? <Check className="size-3.5" /> : null}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}

      {/* 主题快捷切换 + 明细入口。 */}
      <div className="ml-auto flex shrink-0 items-center gap-1">
        <span className="hidden font-mono min-[1100px]:inline">
          {formatCompact(stats?.tokens.total ?? 0)} tokens
        </span>
        <ThemeToggle mode={theme} onChange={(mode) => void update({ appearance: { theme: mode } })} />
        {/* windowState 仅用于将来放宽阈值，保留引用避免 lint 报警。 */}
        <span className="hidden" data-maximized={String(windowState?.maximized ?? false)} />
        <DropdownMenuSeparator className="hidden" />
      </div>
    </footer>
  );
}
