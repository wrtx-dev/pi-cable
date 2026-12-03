/**
 * 设置页外层（AGENTS.md §7.6）。
 *
 * 整页覆盖式：左侧分类导航 + 右侧表单。不引入路由库，
 * 由 `App` 用视图状态切换；对话区以 `display:none` 保留，不卸载。
 *
 * 表单组件只负责渲染与收集值，写配置一律通过 `useSettings().update`。
 */

import { Wrench, Palette, Plug, Puzzle, Sparkles, MousePointerClick } from "lucide-react";
import { useState } from "react";
import { AppearanceSettings } from "@renderer/components/settings/AppearanceSettings";
import { McpSettings } from "@renderer/components/settings/McpSettings";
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
 * `tools` / `skills` / `mcp` 只展示 Pi 的运行时值或只读清单 ——
 * 按 §0 红线，应用**不写** Pi 的配置文件。
 */
export type SettingsPane = SettingsSection | "tools" | "skills" | "mcp";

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
 */
export function SettingsView({
  models,
  thinkingLevels,
  session,
  onRestartPi,
}: {
  models: ModelInfo[];
  thinkingLevels: string[];
  session: SessionState | null;
  onRestartPi: () => Promise<void>;
}): JSX.Element {
  const { t } = useSettings();
  const [active, setActive] = useState<SettingsPane>("appearance");

  return (
    <div className="flex min-h-0 flex-1">
      {/* 左侧分类导航 */}
      <nav className="w-[200px] shrink-0 bg-canvas p-2">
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
                  <span className="block truncate text-2xs text-muted-foreground">
                    {t(hintKey)}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </nav>

      {/* 右侧表单：内容区最宽 640，窄窗口下弹性收缩到 520。 */}
      <div className="min-h-0 flex-1 overflow-y-auto bg-background px-6 py-5">
        <div className="mx-auto w-full max-w-[640px]">
          {active === "appearance" ? <AppearanceSettings /> : null}
          {active === "backend" ? (
            <BackendSettings onRestartPi={onRestartPi} />
          ) : null}
          {active === "model" ? (
            <ModelSettings
              models={models}
              thinkingLevels={thinkingLevels}
              session={session}
            />
          ) : null}
          {active === "interaction" ? <InteractionSettings /> : null}
          {active === "tools" ? <ToolsSettings /> : null}
          {active === "skills" ? <SkillsSettings /> : null}
          {active === "mcp" ? <McpSettings /> : null}
        </div>
      </div>
    </div>
  );
}
