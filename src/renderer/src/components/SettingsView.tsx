/**
 * 设置页外层（AGENTS.md §7.6）。
 *
 * 只负责**右列表单**：分类导航已搬到左栏（`SettingsNav`，§7.6），
 * 选中分类由 `App` 持有并通过 props 传入。不引入路由库；
 * 对话区以 `display:none` 保留，不卸载。
 *
 * 表单组件只负责渲染与收集值，写配置一律通过 `useSettings().update`。
 */

import { AppearanceSettings } from "@renderer/components/settings/AppearanceSettings";
import { McpSettings } from "@renderer/components/settings/McpSettings";
import { SshSettings } from "@renderer/components/settings/SshSettings";
import { SkillsSettings } from "@renderer/components/settings/SkillsSettings";
import { ToolsSettings } from "@renderer/components/settings/ToolsSettings";
import { BackendSettings } from "@renderer/components/settings/BackendSettings";
import { InteractionSettings } from "@renderer/components/settings/InteractionSettings";
import { ModelSettings } from "@renderer/components/settings/ModelSettings";
import type { SettingsPane } from "@renderer/lib/settings-sections";
import { useSettings } from "@renderer/hooks/useSettings";
import type { ModelInfo, RemoteHostSummary, SessionState } from "@shared/types";

/**
 * 设置页。
 *
 * @param props.models 可用模型，供「默认模型」下拉使用。
 * @param props.thinkingLevels 可用思考等级。
 * @param props.session 当前会话状态，用于展示当前实际生效值。
 * @param props.remoteHosts 已导入远程主机的连接状态（后端页远程管理区）。
 * @param props.onManageRemoteHosts 打开远程主机选择对话框。
 * @param props.onRetryRemote 重试 / 刷新某台远程主机。
 * @param props.onRestartPi 重启 Pi 子进程（让后端类设置生效）。
 */
export function SettingsView({
  section,
  models,
  thinkingLevels,
  session,
  remoteHosts,
  onManageRemoteHosts,
  onRetryRemote,
  onRestartPi,
}: {
  /** 当前选中的分类（由 App 与左栏导航共享）。 */
  section: SettingsPane;
  models: ModelInfo[];
  thinkingLevels: string[];
  session: SessionState | null;
  remoteHosts: RemoteHostSummary[];
  onManageRemoteHosts: () => void;
  onRetryRemote: (host: string) => void;
  onRestartPi: () => Promise<void>;
}): JSX.Element {
  const { t } = useSettings();
  const active = section;

  return (
    <div className="flex min-h-0 flex-1">
      {/* 表单：分类导航在左栏（`SettingsNav`），这里只渲染选中分类的面板。 */}
      <div className="min-h-0 flex-1 overflow-y-auto bg-background px-6 py-5">
        <div className="mx-auto w-full max-w-[640px]">
          {active === "appearance" ? <AppearanceSettings /> : null}
          {active === "backend" ? <BackendSettings onRestartPi={onRestartPi} /> : null}
          {active === "ssh" ? (
            <SshSettings
              remoteHosts={remoteHosts}
              onRetryRemote={onRetryRemote}
              onOpenHostImport={onManageRemoteHosts}
            />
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
