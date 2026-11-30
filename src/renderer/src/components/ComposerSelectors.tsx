/**
 * 输入框内的模型 / 思考等级选择器（AGENTS.md §7.1、§7.9）。
 *
 * 为什么从状态栏搬进来：
 * - 这两项是「发消息前要确认的东西」，跟输入框属于同一件事，放一起符合直觉；
 * - 状态栏让位给运行态指标（吞吐 / 缓存命中率 / 上下文占用）。
 *
 * 模型名前面固定带**提供商徽标**：多 provider 并存时，光看模型名无法判断
 * 走的是哪家的额度与计费。
 */

import { Check, ChevronDown, Cpu, Zap } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@renderer/components/ui/dropdown-menu";
import { formatCompact } from "@renderer/components/UsagePopover";
import { useSettings } from "@renderer/hooks/useSettings";
import { cn } from "@renderer/lib/utils";
import type { MessageKey } from "@shared/i18n";
import type { ModelInfo, SessionState } from "@shared/types";

/** 协议里的思考等级取值；未知值原样展示（§18.3 不翻译协议标识）。 */
const KNOWN_LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const;

/**
 * 思考等级的本地化标签。
 *
 * @param level 协议标识。
 * @param t 翻译函数。
 * @returns 本地化文案；未知取值原样返回。
 */
function thinkingLabel(level: string, t: (key: MessageKey) => string): string {
  return (KNOWN_LEVELS as readonly string[]).includes(level)
    ? t(`thinking.${level}` as MessageKey)
    : level;
}

/** 选择器按钮的公共样式：小、克制、与输入框同一容器。 */
const TRIGGER_CLASS = cn(
  "flex min-w-0 items-center gap-1 rounded-md px-1.5 py-0.5",
  "text-[0.6875rem] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground",
  "disabled:pointer-events-none disabled:opacity-50",
);

/**
 * 提供商徽标：等宽小字 + 弱背景，让「哪家」一眼可辨。
 *
 * @param props.provider 提供商 id（如 `deepseek`）。
 */
function ProviderBadge({ provider }: { provider: string }): JSX.Element {
  return (
    <span className="shrink-0 rounded bg-muted px-1 py-px font-mono text-[0.5625rem] uppercase tracking-wide text-muted-foreground">
      {provider}
    </span>
  );
}

/**
 * 模型选择器。
 *
 * @param props.models 可用模型。
 * @param props.current 当前会话的模型。
 * @param props.onSelect 选择回调。
 */
function ModelSelector({
  models,
  current,
  onSelect,
}: {
  models: ModelInfo[];
  current: SessionState["model"];
  onSelect: (provider: string, modelId: string) => Promise<void>;
}): JSX.Element {
  const { t } = useSettings();
  const currentKey = current ? `${current.provider}/${current.id}` : null;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={cn(TRIGGER_CLASS, "max-w-[16rem]")}
        disabled={models.length === 0}
        title={t("composer.modelTooltip")}
      >
        <Cpu className="size-3 shrink-0 opacity-70" />
        {/* 提供商徽标始终可见：模型名相同但 provider 不同的情况真实存在。 */}
        {current ? <ProviderBadge provider={current.provider} /> : null}
        <span className="truncate font-mono">{current?.name ?? t("status.noModel")}</span>
        <ChevronDown className="size-3 shrink-0 opacity-60" />
      </DropdownMenuTrigger>

      <DropdownMenuContent align="start" side="top" className="max-h-80 w-80 overflow-y-auto">
        <DropdownMenuLabel>{t("status.model")}</DropdownMenuLabel>
        {models.map((model) => {
          const key = `${model.provider}/${model.id}`;
          return (
            <DropdownMenuItem
              key={key}
              onSelect={() => void onSelect(model.provider, model.id)}
            >
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5">
                  <ProviderBadge provider={model.provider} />
                  <span className="truncate text-xs">{model.name}</span>
                </span>
                <span className="mt-0.5 block truncate text-[0.625rem] text-muted-foreground">
                  {t("status.contextWindow", { size: formatCompact(model.contextWindow) })}
                  {model.reasoning ? t("status.reasoningSupported") : ""}
                </span>
              </span>
              {key === currentKey ? <Check className="size-3.5 shrink-0" /> : null}
            </DropdownMenuItem>
          );
        })}
        <DropdownMenuSeparator />
        <p className="px-2 py-1 text-[0.625rem] leading-relaxed text-muted-foreground">
          {t("composer.modelHint")}
        </p>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * 思考等级选择器。
 *
 * @param props.levels 当前模型支持的等级。
 * @param props.current 当前等级。
 * @param props.onSelect 选择回调。
 */
function ThinkingSelector({
  levels,
  current,
  onSelect,
}: {
  levels: string[];
  current: string | undefined;
  onSelect: (level: string) => Promise<void>;
}): JSX.Element | null {
  const { t } = useSettings();
  // 只有一个等级时没有可选项，直接不渲染，省掉一个点不动的控件。
  if (levels.length <= 1) return null;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={TRIGGER_CLASS}
        title={t("composer.thinkingTooltip")}
      >
        {/* 闪电表示「思考强度」：与模型图标（芯片）区分开，一眼可辨。 */}
        <Zap className="size-3 shrink-0 opacity-70" />
        <span className="font-mono">{thinkingLabel(current ?? "off", t)}</span>
        <ChevronDown className="size-3 shrink-0 opacity-60" />
      </DropdownMenuTrigger>

      <DropdownMenuContent align="start" side="top">
        <DropdownMenuLabel>{t("status.thinkingLevels")}</DropdownMenuLabel>
        {levels.map((level) => (
          <DropdownMenuItem key={level} onSelect={() => void onSelect(level)}>
            <span className="flex-1 text-xs">{thinkingLabel(level, t)}</span>
            {current === level ? <Check className="size-3.5" /> : null}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * 输入框内的选择器行。
 *
 * @param props.models 可用模型。
 * @param props.thinkingLevels 当前模型支持的思考等级。
 * @param props.session 当前会话状态（取模型与思考等级）。
 * @param props.onSelectModel 选择模型。
 * @param props.onSelectThinking 选择思考等级。
 */
export function ComposerSelectors({
  models,
  thinkingLevels,
  session,
  onSelectModel,
  onSelectThinking,
}: {
  models: ModelInfo[];
  thinkingLevels: string[];
  session: SessionState | null;
  onSelectModel: (provider: string, modelId: string) => Promise<void>;
  onSelectThinking: (level: string) => Promise<void>;
}): JSX.Element {
  return (
    <div className="flex min-w-0 items-center gap-1">
      <ModelSelector models={models} current={session?.model} onSelect={onSelectModel} />
      <ThinkingSelector
        levels={thinkingLevels}
        current={session?.thinkingLevel}
        onSelect={onSelectThinking}
      />
    </div>
  );
}
