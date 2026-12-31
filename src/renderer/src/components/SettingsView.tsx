/**
 * 设置页外层（AGENTS.md §7.6）。
 *
 * 只负责**右列表单**：分类导航已搬到左栏（`SettingsNav`，§7.6），
 * 选中分类由 `App` 持有并通过 props 传入。不引入路由库；
 * 对话区以 `display:none` 保留，不卸载。
 *
 * 表单组件只负责渲染与收集值，写配置一律通过 `useSettings().update`。
 */

import { Suspense, lazy } from "react";
import { useSettings } from "@renderer/hooks/useSettings";
import type { SettingsPane } from "@renderer/lib/settings-sections";
import type { ModelInfo, RemoteHostSummary, SessionState } from "@shared/types";

// 每个设置分类单独按需加载：打开设置页只解析当前面板，SSH / MCP / 技能等不进首屏 chunk。
const AppearanceSettings = lazy(() =>
  import("@renderer/components/settings/AppearanceSettings").then((m) => ({
    default: m.AppearanceSettings,
  })),
);
const BackendSettings = lazy(() =>
  import("@renderer/components/settings/BackendSettings").then((m) => ({
    default: m.BackendSettings,
  })),
);
const SshSettings = lazy(() =>
  import("@renderer/components/settings/SshSettings").then((m) => ({
    default: m.SshSettings,
  })),
);
const ModelSettings = lazy(() =>
  import("@renderer/components/settings/ModelSettings").then((m) => ({
    default: m.ModelSettings,
  })),
);
const InteractionSettings = lazy(() =>
  import("@renderer/components/settings/InteractionSettings").then((m) => ({
    default: m.InteractionSettings,
  })),
);
const ToolsSettings = lazy(() =>
  import("@renderer/components/settings/ToolsSettings").then((m) => ({
    default: m.ToolsSettings,
  })),
);
const SkillsSettings = lazy(() =>
  import("@renderer/components/settings/SkillsSettings").then((m) => ({
    default: m.SkillsSettings,
  })),
);
const McpSettings = lazy(() =>
  import("@renderer/components/settings/McpSettings").then((m) => ({
    default: m.McpSettings,
  })),
);
const AboutSettings = lazy(() =>
  import("@renderer/components/settings/AboutSettings").then((m) => ({
    default: m.AboutSettings,
  })),
);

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
          <Suspense
            fallback={<p className="text-2xs text-muted-foreground">{t("common.loading")}</p>}
          >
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
            {active === "about" ? <AboutSettings /> : null}
          </Suspense>
        </div>
      </div>
    </div>
  );
}
