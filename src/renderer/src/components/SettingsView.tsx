/**
 * 设置页外层（AGENTS.md §7.6）。
 *
 * 整页覆盖式：左侧分类导航 + 右侧表单。不引入路由库，
 * 由 `App` 用视图状态切换；对话区以 `display:none` 保留，不卸载。
 *
 * 表单组件只负责渲染与收集值，写配置一律通过 `useSettings().update`。
 */

import { Wrench, Boxes, Palette, Plug, Puzzle, Sparkles, MousePointerClick } from "lucide-react";
import { useState } from "react";
import { AppearanceSettings } from "@renderer/components/settings/AppearanceSettings";
import { McpSettings } from "@renderer/components/settings/McpSettings";
import { ProviderSettings } from "@renderer/components/settings/ProviderSettings";
import { SkillsSettings } from "@renderer/components/settings/SkillsSettings";
import { ToolsSettings } from "@renderer/components/settings/ToolsSettings";
import { BackendSettings } from "@renderer/components/settings/BackendSettings";
import { InteractionSettings } from "@renderer/components/settings/InteractionSettings";
import { ModelSettings } from "@renderer/components/settings/ModelSettings";
import { useSettings } from "@renderer/hooks/useSettings";
import { cn } from "@renderer/lib/utils";
import type { MessageKey, ModelInfo, SessionState, SettingsSection } from "@shared/types";

/**
 * 设置页的面板标识。
 *
 * 前四类对应应用自身配置（`AppSettings` 的键，可「重置本页」）；
 * `tools` / `providers` 读写的是 Pi 自己的配置文件（§19），
 * 不属于 `AppSettings`，因此单独列出。
 */
export type SettingsPane = SettingsSection | "tools" | "providers" | "skills" | "mcp";

/**
 * Provider 管理面板的显示开关（AGENTS.md §19.5）。
 *
 * 暂时隐藏：Provider（`models.json` 的 `providers` 段）怎么写、写到哪一层
 * 仍在斟酌，先不把它暴露给用户，避免「界面能点但语义没定」。
 *
 * 代码、主进程能力与 IPC 全部保留：
 * 把这个常量改回 `true` 即恢复入口，无需改其它文件。
 */
const SHOW_PROVIDER_SETTINGS = false;

/** 设置页的分类定义。 */
const SECTIONS: Array<{
  /** 面板标识。 */
  key: SettingsPane;
  /** 导航标签的文案键（§18）。 */
  labelKey: MessageKey;
  /** 图标。 */
  icon: typeof Palette;
  /** 一句话说明的文案键。 */
  hintKey: MessageKey;
}> = [
  { key: "appearance", labelKey: "settings.nav.appearance", icon: Palette, hintKey: "settings.nav.appearanceHint" },
  { key: "backend", labelKey: "settings.nav.backend", icon: Plug, hintKey: "settings.nav.backendHint" },
  { key: "model", labelKey: "settings.nav.model", icon: Sparkles, hintKey: "settings.nav.modelHint" },
  { key: "interaction", labelKey: "settings.nav.interaction", icon: MousePointerClick, hintKey: "settings.nav.interactionHint" },
  { key: "tools", labelKey: "settings.nav.tools", icon: Wrench, hintKey: "settings.nav.toolsHint" },
  // Provider 面板暂不展示，见 SHOW_PROVIDER_SETTINGS 的说明。
  ...(SHOW_PROVIDER_SETTINGS
    ? [{ key: "providers" as const, labelKey: "settings.nav.providers" as MessageKey, icon: Boxes, hintKey: "settings.nav.providersHint" as MessageKey }]
    : []),
  { key: "skills", labelKey: "settings.nav.skills", icon: Puzzle, hintKey: "settings.nav.skillsHint" },
  { key: "mcp", labelKey: "settings.nav.mcp", icon: Plug, hintKey: "settings.nav.mcpHint" },
];

/**
 * 设置页。
 *
 * @param props.models 可用模型，供「默认模型」下拉使用。
 * @param props.thinkingLevels 可用思考等级。
 * @param props.session 当前会话状态，用于展示当前实际生效值。
 * @param props.onRestartPi 重启 Pi 子进程（让后端类设置生效）。
 * @param props.onRefreshModels 重新拉取模型列表（后端改动后可能变化）。
 */
export function SettingsView({
  models,
  thinkingLevels,
  session,
  onRestartPi,
  onRefreshModels,
}: {
  models: ModelInfo[];
  thinkingLevels: string[];
  session: SessionState | null;
  onRestartPi: () => Promise<void>;
  onRefreshModels: () => Promise<void>;
}): JSX.Element {
  const { t } = useSettings();
  const [active, setActive] = useState<SettingsPane>("appearance");

  return (
    <div className="flex min-h-0 flex-1">
      {/* 左侧分类导航 */}
      <nav className="w-[180px] shrink-0 border-r border-border p-2">
        <ul className="space-y-0.5">
          {SECTIONS.map(({ key, labelKey, icon: Icon, hintKey }) => (
            <li key={key}>
              <button
                type="button"
                onClick={() => setActive(key)}
                className={cn(
                  "flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left transition-colors",
                  active === key
                    ? "bg-accent text-accent-foreground"
                    : "text-muted-foreground hover:bg-accent/50",
                )}
              >
                <Icon className="mt-0.5 size-3.5 shrink-0" />
                <span className="min-w-0">
                  <span className="block text-xs font-medium">{t(labelKey)}</span>
                  <span className="block truncate text-[0.625rem] text-muted-foreground">
                    {t(hintKey)}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </nav>

      {/* 右侧表单：内容区最宽 640，窄窗口下弹性收缩到 520。 */}
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
        <div className="mx-auto w-full max-w-[640px]">
          {active === "appearance" ? <AppearanceSettings /> : null}
          {active === "backend" ? (
            <BackendSettings onRestartPi={onRestartPi} onRefreshModels={onRefreshModels} />
          ) : null}
          {active === "model" ? (
            <ModelSettings
              models={models}
              thinkingLevels={thinkingLevels}
              session={session}
            />
          ) : null}
          {active === "interaction" ? <InteractionSettings /> : null}
          {active === "tools" ? <ToolsSettings onRestartPi={onRestartPi} /> : null}
          {active === "providers" && SHOW_PROVIDER_SETTINGS ? (
            <ProviderSettings onRestartPi={onRestartPi} />
          ) : null}
          {active === "skills" ? <SkillsSettings /> : null}
          {active === "mcp" ? <McpSettings /> : null}
        </div>
      </div>
    </div>
  );
}
