/**
 * 交互设置（AGENTS.md §7.6）：发送键、Esc 行为、默认展开。
 *
 * 全部即时生效：Composer 与卡片组件直接读配置，不需要重启。
 */

import {
  SettingRow,
  SettingsGroup,
  SegmentedControl,
  Toggle,
} from "@renderer/components/settings/SettingRow";
import { useSettings } from "@renderer/hooks/useSettings";
import type { SendKey, StreamingSendMode } from "@shared/types";

/**
 * 交互设置表单。
 */
export function InteractionSettings(): JSX.Element {
  const { settings, update, t } = useSettings();

  if (!settings) {
    return <p className="text-xs text-muted-foreground">{t("common.loading")}</p>;
  }

  const { sendKey, escStops, streamingSendMode, toolsExpanded, thinkingExpanded } =
    settings.interaction;

  return (
    <div>
      <SettingsGroup
        title={t("settings.interaction.inputGroup")}
        description={t("settings.interaction.inputGroupDesc")}
      />

      <SettingRow
        label={t("settings.interaction.sendKey")}
        description={t("settings.interaction.sendKeyDesc")}
      >
        <SegmentedControl<SendKey>
          value={sendKey}
          onChange={(next) => void update({ interaction: { sendKey: next } })}
          options={[
            { value: "enter", label: t("composer.sendKeyEnter") },
            { value: "ctrlEnter", label: t("composer.sendKeyCtrlEnter") },
          ]}
        />
      </SettingRow>

      <SettingRow
        label={t("settings.interaction.streamingSend")}
        description={t("settings.interaction.streamingSendDesc")}
      >
        <SegmentedControl<StreamingSendMode>
          value={streamingSendMode}
          onChange={(next) => void update({ interaction: { streamingSendMode: next } })}
          options={[
            { value: "steer", label: t("composer.steer") },
            { value: "followUp", label: t("composer.followUp") },
          ]}
        />
      </SettingRow>

      <SettingRow
        label={t("settings.interaction.escStops")}
        description={t("settings.interaction.escStopsDesc")}
      >
        <Toggle
          checked={escStops}
          onChange={(next) => void update({ interaction: { escStops: next } })}
        />
      </SettingRow>

      <SettingsGroup
        title={t("settings.interaction.expandGroup")}
        description={t("settings.interaction.expandGroupDesc")}
      />

      <SettingRow
        label={t("settings.interaction.tools")}
        description={t("settings.interaction.toolsDesc")}
      >
        <Toggle
          checked={toolsExpanded}
          onChange={(next) => void update({ interaction: { toolsExpanded: next } })}
        />
      </SettingRow>

      <SettingRow
        label={t("settings.interaction.thinking")}
        description={t("settings.interaction.thinkingDesc")}
      >
        <Toggle
          checked={thinkingExpanded}
          onChange={(next) => void update({ interaction: { thinkingExpanded: next } })}
        />
      </SettingRow>
    </div>
  );
}
