/**
 * 主区顶行（AGENTS.md §7.5）。
 *
 * 44px 高，取代原来的整窗标题栏。默认分工严格：
 * - 左侧**只**放侧栏收起 / 展开按钮（设置页时换成「返回」）；
 * - 右侧依次是 `打开文件夹` / `打开终端` / `System Prompt` / `设置`，
 *   Windows/Linux 再追加自绘的 `─ □ ✕`（macOS 用左栏顶部的原生红绿灯）。
 *
 * 这一行**不显示会话名，也不显示 workspace 名**：workspace 只体现在侧栏分组标题上，
 * 会话名只在侧栏条目里；中间只放一个只读的**当前 Git 分支胶囊**（有仓库且能探测到
 * 分支时才出现，游离 HEAD 显示 7 位短 commit 并用 commit 图标区分）。
 *
 * `minimal` 是欢迎页专用形态：不画分割线，只保留右上角「设置」入口与
 * 窗口按钮（§7.10.1）——设置页要能从欢迎页进入（后端路径 / 主题 / 语言都靠它），
 * Windows/Linux 是无边框窗口，没有系统按钮，缺了就无法关窗。
 */

import {
  ArrowLeft,
  Braces,
  Check,
  FolderOpen,
  GitBranch as GitBranchIcon,
  GitCommitHorizontal,
  Languages,
  Monitor,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  Sun,
  Terminal,
} from "lucide-react";
import type { GitBranchInfo } from "@shared/types";
import { useCallback } from "react";
import { Tooltip } from "@renderer/components/ui/tooltip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@renderer/components/ui/dropdown-menu";
import { useWindowState } from "@renderer/hooks/useWindowState";
import { useSettings } from "@renderer/hooks/useSettings";
import { nextWindowControlIndex } from "@renderer/lib/window-controls-nav";
import { cn } from "@renderer/lib/utils";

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
    <Tooltip label={label} align={variant === "close" ? "end" : "center"}>
      <button
        type="button"
        onClick={onClick}
        aria-label={label}
        // no-drag 必须显式声明，否则点击会被拖拽区吞掉（§7.5）。
        className={cn(
          "window-control no-drag flex h-11 w-11 items-center justify-center text-muted-foreground",
          "transition-[background-color,color,transform] duration-150 ease-out active:scale-95",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
          variant === "close"
            ? "hover:bg-destructive hover:text-destructive-foreground"
            : "hover:bg-accent hover:text-foreground",
        )}
      >
        {children}
      </button>
    </Tooltip>
  );
}

/**
 * 窗口按钮组（仅 Windows / Linux 渲染）。
 *
 * @param props.maximized 当前是否最大化，决定第二个按钮的图标与行为。
 */
function WindowControls({ maximized }: { maximized: boolean }): JSX.Element {
  const { t } = useSettings();

  /**
   * 窗口按钮组的键盘遍历：Tab 可逐颗进入，左右 / 上下方向键在组内循环，
   * Home / End 跳到首尾（自绘按钮在 Windows / Linux 上就是系统菜单的高度替代）。
   */
  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    const buttons = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>("button.window-control"),
    );
    const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next = nextWindowControlIndex(event.key, current, buttons.length);
    if (next === null) return;
    event.preventDefault();
    buttons[next]?.focus();
  };

  return (
    <div
      className="flex shrink-0 items-stretch"
      role="group"
      aria-label={t("window.controls")}
      onKeyDown={handleKeyDown}
    >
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
 * 顶行的图标动作按钮：统一 44×40 命中区，与窗口按钮同一高度。
 *
 * @param props.label tooltip 文案，同时作为 `aria-label`（两处同源，避免漂移）。
 * @param props.active 当前是否处于激活态（例如设置页里的齿轮）。
 * @param props.onClick 点击回调。
 * @param props.disabled 无 workspace 时禁用终到 / 文件夹两个动作。
 */
function IconAction({
  label,
  active,
  disabled,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}): JSX.Element {
  return (
    <Tooltip label={label}>
      <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        aria-label={label}
        className={cn(
          "no-drag flex h-11 w-10 items-center justify-center transition-colors",
          "hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-40",
          active ? "text-foreground" : "text-muted-foreground",
        )}
      >
        {children}
      </button>
    </Tooltip>
  );
}

/**
 * 主区顶行。
 *
 * @param props.minimal 欢迎页形态：不画分割线，只保留设置入口与窗口按钮。
 * @param props.view 当前视图，决定左侧按钮是「折叠侧栏」还是「返回对话」。
 * @param props.sidebarCollapsed 侧栏是否已折叠（决定折叠按钮图标与 tooltip 文案）。
 * @param props.hasLeftColumn 左侧是否存在栏内容；macOS 无左栏时要给红绿灯让位。
 * @param props.hasWorkspace 当前是否有生效的 workspace：决定两个快捷动作是否可用。
 * @param props.gitBranch 当前 workspace 的 Git 分支（只读展示；无仓库 / 欢迎页为 null）。
 * @param props.onToggleSidebar 切换侧栏折叠。
 * @param props.onBackToChat 从设置页返回对话。
 * @param props.onOpenSettings 打开设置页。
 * @param props.onInspectPrompt 打开 System Prompt 弹窗。
 * @param props.onOpenTerminal 在当前 workspace 打开终端。
 * @param props.onOpenFolder 在文件管理器中打开当前 workspace。
 */
export function MainHeader({
  minimal = false,
  view,
  sidebarCollapsed,
  hasLeftColumn,
  hasWorkspace,
  remote = false,
  gitBranch = null,
  onToggleSidebar,
  onBackToChat,
  onOpenSettings,
  onInspectPrompt,
  onOpenTerminal,
  onOpenFolder,
}: {
  /** 欢迎页形态：无分割线，只留设置入口与窗口按钮。 */
  minimal?: boolean;
  view: "chat" | "settings";
  sidebarCollapsed: boolean;
  /** 左侧是否有栏内容（侧栏或设置导航）。macOS 折叠后需要给红绿灯留位。 */
  hasLeftColumn: boolean;
  hasWorkspace: boolean;
  /**
   * 当前运行时是否在远程主机上（§4.2）。
   *
   * 远程时只隐藏「打开文件夹」：本机文件管理器打不开远端目录。
   * 「打开终端」保留（主进程自动以 `ssh -t <host>` 进入远端当前 workspace，§7.8），
   * System Prompt 也保留（`get_entries` 走当前远程运行时，本来就可用）。
   */
  remote?: boolean;
  /** 当前 workspace 的 Git 分支信息（只读）；无仓库 / 未探测到时为 null。 */
  gitBranch?: GitBranchInfo | null;
  onToggleSidebar: () => void;
  onBackToChat: () => void;
  onOpenSettings: () => void;
  onInspectPrompt: () => void;
  onOpenTerminal: () => void;
  onOpenFolder: () => void;
}): JSX.Element {
  const { t, settings, update } = useSettings();
  const theme = settings?.appearance.theme ?? "system";
  const language = settings?.appearance.language ?? "system";
  const windowState = useWindowState();

  // `windowState` 到位前不猜平台：未知时两边都不画，否则 macOS 首帧会闪出一排 `─ □ ✕`。
  const platform = windowState?.platform;
  const isMac = platform === "darwin";
  const maximized = windowState?.maximized ?? false;
  const branchTitle = gitBranch
    ? gitBranch.detached
      ? t("titlebar.detachedHead", { name: gitBranch.name })
      : t("titlebar.gitBranch", { name: gitBranch.name })
    : "";

  /**
   * 双击空白处切换最大化。
   *
   * macOS 由系统处理（hiddenInset 保留原生行为），Windows/Linux 必须自己实现。
   */
  const handleDoubleClick = useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => {
      if (isMac) return;
      // 用 `closest('.no-drag')` 判定空白：顶行的中间是一块 flex 占位 div，
      // 要求「target 就是 header 本身」会让双击中缝失效（评审发现）。
      const target = event.target as HTMLElement | null;
      if (target?.closest(".no-drag")) return;
      void window.windowApi.toggleMaximize();
    },
    [isMac],
  );

  return (
    <header
      // drag 只作用于这一层；子元素默认继承，因此交互控件必须显式 no-drag。
      className={cn(
        "drag-region relative z-20 flex h-11 shrink-0 select-none items-center bg-background px-2",
        // 让位量也走过渡：否则侧栏收起时按钮会瞬移到 0，点击目标在动画期间跑掉。
        "transition-[padding] duration-200 ease-out",
        // 欢迎页不画分割线（§7.10.1）；其余情况这行必须有，它是唯一的结构线。
        !minimal && "border-b border-border",
        // macOS 上没有左栏时（折叠 / 启动中 / 错误页），主区顶行会顶到窗口左缘，
        // 第一个按钮正好压在系统红绿灯上 —— 这里让出 92px（灯组右缘 ≈ 67px）。
        isMac && !hasLeftColumn && "pl-[92px]",
      )}
      onDoubleClick={handleDoubleClick}
    >
      {/* ---- 左侧：只放收起 / 展开（设置页换成返回）；欢迎页什么都不放 ---- */}
      <div className="flex shrink-0 items-center">
        {minimal ? null : view === "settings" ? (
          <button
            type="button"
            onClick={onBackToChat}
            className="no-drag flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            aria-label={t("titlebar.back")}
            title={t("titlebar.backTooltip")}
          >
            <ArrowLeft className="size-3.5" />
            {t("titlebar.back")}
          </button>
        ) : (
          <IconAction
            label={sidebarCollapsed ? t("titlebar.expandSidebar") : t("titlebar.collapseSidebar")}
            onClick={onToggleSidebar}
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen className="size-4" />
            ) : (
              <PanelLeftClose className="size-4" />
            )}
          </IconAction>
        )}
      </div>

      {/* 中间只放当前 Git 分支胶囊：会话名与 workspace 仍不进顶行（§7.5）。
          非交互只读元素，保留在拖拽区内；超长分支名截断，完整名走 title。 */}
      <div className="flex min-w-0 flex-1 items-center justify-center overflow-hidden px-2">
        {!minimal && gitBranch ? (
          <span
            role="img"
            aria-label={branchTitle}
            title={branchTitle}
            data-git-branch=""
            data-git-detached={gitBranch.detached ? "" : undefined}
            className="flex h-6 min-w-0 max-w-full items-center gap-1.5 rounded-full bg-muted/60 px-2.5 text-2xs text-muted-foreground"
          >
            {gitBranch.detached ? (
              <GitCommitHorizontal className="size-3 shrink-0 opacity-70" aria-hidden />
            ) : (
              <GitBranchIcon className="size-3 shrink-0 opacity-70" aria-hidden />
            )}
            <span className="min-w-0 truncate font-mono">{gitBranch.name}</span>
          </span>
        ) : null}
      </div>

      {/* ---- 右侧：文件夹 / 终端 / System Prompt / 设置 / 窗口按钮 ---- */}
      <div className="no-drag flex shrink-0 items-center">
        {minimal ? (
          // 欢迎页只保留设置入口：后端路径、主题、语言都在设置页里，
          // 没有入口的话没有运行时的时候用户无处可去（§7.10.1）。
          <IconAction label={t("titlebar.settings")} onClick={onOpenSettings}>
            <Settings className="size-4" />
          </IconAction>
        ) : (
          <>
            {/* 文件夹操作的是本机路径：远程会话里点了只会打开一个不存在的目录，
                因此不渲染（§4.2、§7.8）。终端在远程保留：主进程自动走 `ssh -t`。 */}
            {remote ? null : (
              <IconAction
                label={t("workspace.openFolder")}
                disabled={!hasWorkspace}
                onClick={onOpenFolder}
              >
                <FolderOpen className="size-4" />
              </IconAction>
            )}

            <IconAction
              label={remote ? t("workspace.openRemoteTerminal") : t("workspace.openTerminal")}
              disabled={!hasWorkspace}
              onClick={onOpenTerminal}
            >
              <Terminal className="size-4" />
            </IconAction>

            {/* System Prompt 读的是**当前运行时**的 entry（RPC `get_entries`），
                远端同样有，因此远程也保留。 */}
            <IconAction label={t("titlebar.inspectPrompt")} onClick={onInspectPrompt}>
              <Braces className="size-4" />
            </IconAction>

            <IconAction
              label={t("titlebar.settings")}
              active={view === "settings"}
              onClick={onOpenSettings}
            >
              <Settings className="size-4" />
            </IconAction>

            {/* 主题：从状态卡移到顶行（§7.5），以菜单形式给出三个明确的选项。 */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label={t("titlebar.theme")}
                  className={cn(
                    "flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors",
                    "hover:bg-accent hover:text-foreground",
                  )}
                >
                  {theme === "dark" ? (
                    <Moon className="size-4" />
                  ) : theme === "light" ? (
                    <Sun className="size-4" />
                  ) : (
                    <Monitor className="size-4" />
                  )}
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-40">
                {(
                  [
                    ["light", t("settings.appearance.themeLight"), Sun],
                    ["dark", t("settings.appearance.themeDark"), Moon],
                    ["system", t("settings.appearance.themeSystem"), Monitor],
                  ] as const
                ).map(([value, label, Icon]) => (
                  <DropdownMenuItem
                    key={value}
                    onSelect={() => void update({ appearance: { theme: value } })}
                  >
                    <Icon className="size-3.5" />
                    <span className="flex-1">{label}</span>
                    {theme === value ? <Check className="size-3.5" /> : null}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>

            {/* 语言：与主题同样的菜单形态（§18）。 */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label={t("titlebar.language")}
                  className={cn(
                    "flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors",
                    "hover:bg-accent hover:text-foreground",
                  )}
                >
                  <Languages className="size-4" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-44">
                {(
                  [
                    ["system", t("settings.appearance.languageSystem")],
                    ["zh-CN", t("settings.appearance.languageZh")],
                    ["en-US", t("settings.appearance.languageEn")],
                  ] as const
                ).map(([value, label]) => (
                  <DropdownMenuItem
                    key={value}
                    onSelect={() => void update({ appearance: { language: value } })}
                  >
                    <span className="flex-1">{label}</span>
                    {language === value ? <Check className="size-3.5" /> : null}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        )}

        {platform && !isMac ? <WindowControls maximized={maximized} /> : null}
      </div>
    </header>
  );
}
