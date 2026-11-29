/**
 * 外观设置（AGENTS.md §7.6、§18）：主题、语言、字号。
 *
 * 全部即时生效并写回配置；状态栏的主题快捷键与这里写的是同一份 `config.theme`。
 * 语言切换后 `useSettings().t` 换实现，整棵界面随之重渲染。
 */

import {
  NumberStepper,
  SettingRow,
  SettingsGroup,
  SegmentedControl,
} from "@renderer/components/settings/SettingRow";
import { useSettings } from "@renderer/hooks/useSettings";
import type { LanguageSetting, ThemeMode } from "@shared/types";

/**
 * 外观设置表单。
 */
export function AppearanceSettings(): JSX.Element {
  const { settings, update, t } = useSettings();

  // 首次加载完成前不渲染控件，避免出现「空表单闪一下」。
  if (!settings) {
    return <p className="text-xs text-muted-foreground">{t("common.loading")}</p>;
  }

  const { theme, language, fontSize, codeFontSize } = settings.appearance;

  return (
    <div>
      <SettingsGroup
        title={t("settings.appearance.themeGroup")}
        description={t("settings.appearance.themeGroupDesc")}
      />
      <SettingRow
        label={t("settings.appearance.theme")}
        description={t("settings.appearance.themeDesc")}
      >
        <SegmentedControl<ThemeMode>
          value={theme}
          onChange={(next) => void update({ appearance: { theme: next } })}
          options={[
            { value: "light", label: t("settings.appearance.themeLight") },
            { value: "dark", label: t("settings.appearance.themeDark") },
            { value: "system", label: t("settings.appearance.themeSystem") },
          ]}
        />
      </SettingRow>

      {/* 语言：立即生效，不需要重启（§18）。 */}
      <SettingRow
        label={t("settings.appearance.language")}
        description={t("settings.appearance.languageDesc")}
      >
        <SegmentedControl<LanguageSetting>
          value={language}
          onChange={(next) => void update({ appearance: { language: next } })}
          options={[
            { value: "system", label: t("settings.appearance.languageSystem") },
            { value: "zh-CN", label: t("settings.appearance.languageZh") },
            { value: "en-US", label: t("settings.appearance.languageEn") },
          ]}
        />
      </SettingRow>

      <SettingsGroup
        title={t("settings.appearance.fontGroup")}
        description={t("settings.appearance.fontGroupDesc")}
      />
      <SettingRow
        label={t("settings.appearance.fontMessage")}
        description={t("settings.appearance.fontMessageDesc")}
      >
        <NumberStepper
          value={fontSize}
          min={12}
          max={18}
          onChange={(next) => void update({ appearance: { fontSize: next } })}
        />
      </SettingRow>

      <SettingRow
        label={t("settings.appearance.fontCode")}
        description={t("settings.appearance.fontCodeDesc")}
      >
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
