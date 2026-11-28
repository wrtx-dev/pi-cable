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
import type { SendKey } from "@shared/types";

/**
 * 交互设置表单。
 */
export function InteractionSettings(): JSX.Element {
  const { settings, update } = useSettings();

  if (!settings) {
    return <p className="text-xs text-muted-foreground">正在读取配置…</p>;
  }

  const { sendKey, escStops, toolsExpanded, thinkingExpanded } = settings.interaction;

  return (
    <div>
      <SettingsGroup title="输入" description="输入框中 Shift+Enter 始终是换行。" />

      <SettingRow label="发送键" description="Ctrl+Enter 适合习惯 Markdown 编辑器换行的用户。">
        <SegmentedControl<SendKey>
          value={sendKey}
          onChange={(next) => void update({ interaction: { sendKey: next } })}
          options={[
            { value: "enter", label: "Enter" },
            { value: "ctrlEnter", label: "Ctrl+Enter" },
          ]}
        />
      </SettingRow>

      <SettingRow label="Esc 中止生成" description="关闭后 Esc 不再打断正在进行的回答。">
        <Toggle
          checked={escStops}
          onChange={(next) => void update({ interaction: { escStops: next } })}
        />
      </SettingRow>

      <SettingsGroup title="默认展开" description="只影响新出现的卡片；手动展开/收起始终优先。" />

      <SettingRow label="工具卡片默认展开" description="开启后自动展示参数与输出，信息密度更高。">
        <Toggle
          checked={toolsExpanded}
          onChange={(next) => void update({ interaction: { toolsExpanded: next } })}
        />
      </SettingRow>

      <SettingRow label="思考过程默认展开" description="推理内容较长，默认收起更省空间。">
        <Toggle
          checked={thinkingExpanded}
          onChange={(next) => void update({ interaction: { thinkingExpanded: next } })}
        />
      </SettingRow>
    </div>
  );
}
