/**
 * 外观设置（AGENTS.md §7.6）：主题与字号。
 *
 * 全部即时生效并写回配置；状态栏的主题快捷键与这里写的是同一份 `config.theme`。
 */

import {
  NumberStepper,
  SettingRow,
  SettingsGroup,
  SegmentedControl,
} from "@renderer/components/settings/SettingRow";
import { useSettings } from "@renderer/hooks/useSettings";
import type { ThemeMode } from "@shared/types";

/**
 * 外观设置表单。
 */
export function AppearanceSettings(): JSX.Element {
  const { settings, update } = useSettings();

  // 首次加载完成前不渲染控件，避免出现「空表单闪一下」。
  if (!settings) {
    return <p className="text-xs text-muted-foreground">正在读取配置…</p>;
  }

  const { theme, fontSize, codeFontSize } = settings.appearance;

  return (
    <div>
      <SettingsGroup title="主题" description="默认跟随系统；状态栏也提供同一开关。" />
      <SettingRow label="配色" description="深色适合长时间阅读，浅色适合明亮环境。">
        <SegmentedControl<ThemeMode>
          value={theme}
          onChange={(next) => void update({ appearance: { theme: next } })}
          options={[
            { value: "light", label: "浅色" },
            { value: "dark", label: "深色" },
            { value: "system", label: "跟随系统" },
          ]}
        />
      </SettingRow>

      <SettingsGroup title="字号" description="只影响阅读区，不改变界面控件大小。" />
      <SettingRow label="消息正文" description="Markdown 正文与列表的行内字号。">
        <NumberStepper
          value={fontSize}
          min={12}
          max={18}
          onChange={(next) => void update({ appearance: { fontSize: next } })}
        />
      </SettingRow>

      <SettingRow label="代码块" description="代码块与工具输出的等宽字号。">
        <NumberStepper
          value={codeFontSize}
          min={11}
          max={16}
          onChange={(next) => void update({ appearance: { codeFontSize: next } })}
        />
      </SettingRow>
    </div>
  );
}
