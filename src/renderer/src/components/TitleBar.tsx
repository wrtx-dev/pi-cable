/**
 * 自绘标题栏（AGENTS.md §7.5）。
 *
 * 无边框窗口下，这一条同时承担三件事：
 * 1. **拖拽区** —— 整条空白处可拖动窗口，双击切换最大化；
 * 2. **导航** —— 侧边栏折叠、返回设置页；
 * 3. **窗口按钮** —— Windows/Linux 自绘最小化/最大化/关闭，macOS 用原生红绿灯。
 *
 * 平台差异通过主进程推送的 `WindowState.platform` 决定，
 * 而不是靠 `navigator.userAgent` 猜测。
 */

import {
  ArrowLeft,
  Braces,
  FolderTree,
  PanelLeftOpen,
  PanelLeftClose,
  Settings,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { WorkspaceMenu } from "@renderer/components/WorkspaceMenu";
import { useSettings } from "@renderer/hooks/useSettings";
import { cn } from "@renderer/lib/utils";
import type { WindowState } from "@shared/types";

/** macOS 红绿灯占用的宽度（含左侧内边距），用于给按钮让位。 */
const MAC_TRAFFIC_LIGHT_WIDTH = 76;

/**
 * 单个窗口按钮。
 *
 * @param props.label 可访问性标签。
 * @param props.onClick 点击回调。
 * @param props.children 图标。
 * @param props.variant 关闭按钮使用危险色高亮。
 */
function WindowButton({
  label,
  onClick,
  children,
  variant = "default",
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
  variant?: "default" | "close";
}): JSX.Element {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      // no-drag 必须显式声明，否则点击会被拖拽区吞掉（§7.5）。
      className={cn(
        "no-drag flex h-10 w-11 items-center justify-center text-muted-foreground transition-colors",
        variant === "close" ? "hover:bg-destructive hover:text-white" : "hover:bg-accent hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}

/**
 * 窗口按钮组（仅 Windows / Linux 渲染）。
 *
 * @param props.maximized 当前是否最大化，决定第二个按钮的图标与行为。
 */
function WindowControls({ maximized }: { maximized: boolean }): JSX.Element {
  const { t } = useSettings();
  return (
    <div className="flex shrink-0 items-stretch">
      <WindowButton label={t("window.minimize")} onClick={() => void window.windowApi.minimize()}>
        {/* 用 SVG 画细线图标：字符 ─ 在不同字体下宽度不一致。 */}
        <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
          <path d="M0 5h10" stroke="currentColor" strokeWidth="1" />
        </svg>
      </WindowButton>

      <WindowButton
        label={maximized ? t("window.restore") : t("window.maximize")}
        onClick={() => void window.windowApi.toggleMaximize()}
      >
        {maximized ? (
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
            <rect x="0.5" y="2.5" width="7" height="7" fill="none" stroke="currentColor" />
            <path d="M2.5 2.5V0.5h7v7h-2" fill="none" stroke="currentColor" />
          </svg>
        ) : (
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
            <rect x="0.5" y="0.5" width="9" height="9" fill="none" stroke="currentColor" />
          </svg>
        )}
      </WindowButton>

      <WindowButton label={t("window.close")} variant="close" onClick={() => void window.windowApi.close()}>
        <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
          <path d="M0 0l10 10M10 0L0 10" stroke="currentColor" strokeWidth="1" />
        </svg>
      </WindowButton>
    </div>
  );
}

/**
 * 标题栏。
 *
 * @param props.sessionName 当前会话名；为空时退化为只显示应用名。
 * @param props.workspace 当前 workspace 绝对路径；用于中部 chip 与快捷菜单。
 * @param props.view 当前视图，决定左侧是「折叠侧边栏」还是「返回对话」。
 * @param props.sidebarCollapsed 侧边栏是否已折叠。
 * @param props.streaming 是否正在生成（中部显示呼吸点）。
 * @param props.onToggleSidebar 切换侧边栏折叠。
 * @param props.onOpenSettings 打开设置页。
 * @param props.onBackToChat 从设置页返回对话。
 * @param props.onInspectPrompt 打开 System Prompt 弹窗。
 * @param props.onOpenTerminal 在 workspace 打开终端。
 * @param props.onOpenFolder 在文件管理器打开 workspace。
 */
export function TitleBar({
  sessionName,
  workspace,
  view,
  sidebarCollapsed,
  streaming,
  onToggleSidebar,
  onOpenSettings,
  onBackToChat,
  onInspectPrompt,
  onOpenTerminal,
  onOpenFolder,
}: {
  sessionName?: string;
  workspace?: string;
  view: "chat" | "settings";
  sidebarCollapsed: boolean;
  streaming: boolean;
  onToggleSidebar: () => void;
  onOpenSettings: () => void;
  onBackToChat: () => void;
  onInspectPrompt: () => void;
  onOpenTerminal: () => void;
  onOpenFolder: () => void;
}): JSX.Element {
  const { t } = useSettings();
  const [windowState, setWindowState] = useState<WindowState | null>(null);

  // 订阅窗口状态：首帧会立即回放，因此不需要额外的初始请求。
  useEffect(() => window.windowApi.onState(setWindowState), []);

  const isMac = windowState?.platform === "darwin";
  const maximized = windowState?.maximized ?? false;

  /**
   * 双击空白处切换最大化。
   *
   * macOS 由系统处理（hiddenInset 保留原生行为），
   * Windows/Linux 必须自己实现，否则用户会发现「双击标题栏没反应」。
   */
  const handleDoubleClick = useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => {
      // 只在真正的空白区域生效：按钮与 chip 自己处理点击。
      if (event.target !== event.currentTarget) return;
      if (isMac) return;
      void window.windowApi.toggleMaximize();
    },
    [isMac],
  );

  return (
    <header
      // drag 只作用于这一层；子元素默认继承，因此交互控件必须显式 no-drag。
      className="drag-region relative z-20 flex h-10 shrink-0 select-none items-center border-b border-border bg-background"
      onDoubleClick={handleDoubleClick}
      // macOS 用 padding 让位给系统红绿灯。
      style={isMac ? { paddingLeft: MAC_TRAFFIC_LIGHT_WIDTH } : undefined}
    >
      {/* ---- 左侧：折叠 / 返回 ---- */}
      <div className="no-drag flex shrink-0 items-center pl-2">
        {view === "settings" ? (
          <button
            type="button"
            onClick={onBackToChat}
            className="flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            aria-label={t("titlebar.back")}
            title={t("titlebar.backTooltip")}
          >
            <ArrowLeft className="size-3.5" />
            {t("titlebar.back")}
          </button>
        ) : (
          <button
            type="button"
            onClick={onToggleSidebar}
            className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            aria-label={sidebarCollapsed ? t("titlebar.expandSidebar") : t("titlebar.collapseSidebar")}
            title={sidebarCollapsed ? t("titlebar.expandSidebar") : t("titlebar.collapseSidebar")}
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen className="size-4" />
            ) : (
              <PanelLeftClose className="size-4" />
            )}
          </button>
        )}
      </div>

      {/* ---- 中部：应用名 · workspace · 会话名 ---- */}
      <div className="flex min-w-0 flex-1 items-center gap-2 px-2">
        <span className="shrink-0 text-xs font-semibold tracking-tight">Pi Cable</span>

        {/* workspace chip：点击展开快捷菜单（终端 / 文件夹 / 复制路径）。 */}
        {workspace ? (
          <WorkspaceMenu
            workspace={workspace}
            onOpenTerminal={onOpenTerminal}
            onOpenFolder={onOpenFolder}
          />
        ) : null}

        <span className="min-w-0 truncate text-xs text-muted-foreground">{sessionName}</span>

        {/* 生成中：在标题栏给一个不占布局的呼吸点。 */}
        {streaming ? (
          <span
            className="size-1.5 shrink-0 animate-pulse-dot rounded-full bg-foreground"
            aria-label={t("titlebar.generating")}
          />
        ) : null}
      </div>

      {/* ---- 右侧：System Prompt / 设置 / 窗口按钮 ---- */}
      <div className="no-drag flex shrink-0 items-stretch">
        <button
          type="button"
          onClick={onInspectPrompt}
          className="flex h-10 w-9 items-center justify-center text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          aria-label={t("titlebar.inspectPrompt")}
          title={t("titlebar.inspectPrompt")}
        >
          <Braces className="size-4" />
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          className={cn(
            "flex h-10 w-9 items-center justify-center transition-colors hover:bg-accent hover:text-foreground",
            view === "settings" ? "text-foreground" : "text-muted-foreground",
          )}
          aria-label={t("titlebar.settings")}
          title={t("titlebar.settings")}
        >
          <Settings className="size-4" />
        </button>

        {/* 文件夹按钮放到标题栏右侧，避免 chip 菜单里塞太多东西。 */}
        {workspace ? (
          <button
            type="button"
            onClick={onOpenFolder}
            className="flex h-10 w-9 items-center justify-center text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            aria-label={t("titlebar.openFolder")}
            title={t("titlebar.openFolderTooltip")}
          >
            <FolderTree className="size-4" />
          </button>
        ) : null}

        {!isMac ? <WindowControls maximized={maximized} /> : null}
      </div>
    </header>
  );
}
