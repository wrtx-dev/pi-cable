/**
 * 设置页的分类定义（AGENTS.md §7.6）。
 *
 * 抽到独立模块的原因：分类导航住在**左栏**（与侧栏同一列、同一宽度），
 * 而表单住在主区。两者是并列的两个组件，必须共用同一份 `SECTIONS`，
 * 否则「点了导航没反应」这类错位迟早出现。
 *
 * 前四类对应应用自身配置（`AppSettings` 的键）；
 * `tools` / `skills` / `mcp` 只展示 Pi 的运行时值或只读清单 ——
 * 按 §0 红线，应用**不写** Pi 的配置文件。
 */

import { MousePointerClick, Palette, Plug, Puzzle, Sparkles, Wrench } from "lucide-react";
import type { MessageKey, SettingsSection } from "@shared/types";

/** 设置页的面板标识。 */
export type SettingsPane = SettingsSection | "tools" | "skills" | "mcp";

/** 设置页的分类定义（顺序即导航顺序）。 */
export const SETTINGS_SECTIONS: Array<{
  /** 面板标识。 */
  key: SettingsPane;
  /** 导航标签的文案键（§18）。 */
  labelKey: MessageKey;
  /** 图标。 */
  icon: typeof Palette;
  /** 一句话说明的文案键。 */
  hintKey: MessageKey;
}> = [
  {
    key: "appearance",
    labelKey: "settings.nav.appearance",
    icon: Palette,
    hintKey: "settings.nav.appearanceHint",
  },
  { key: "backend", labelKey: "settings.nav.backend", icon: Plug, hintKey: "settings.nav.backendHint" },
  { key: "model", labelKey: "settings.nav.model", icon: Sparkles, hintKey: "settings.nav.modelHint" },
  {
    key: "interaction",
    labelKey: "settings.nav.interaction",
    icon: MousePointerClick,
    hintKey: "settings.nav.interactionHint",
  },
  { key: "tools", labelKey: "settings.nav.tools", icon: Wrench, hintKey: "settings.nav.toolsHint" },
  { key: "skills", labelKey: "settings.nav.skills", icon: Puzzle, hintKey: "settings.nav.skillsHint" },
  { key: "mcp", labelKey: "settings.nav.mcp", icon: Plug, hintKey: "settings.nav.mcpHint" },
];
