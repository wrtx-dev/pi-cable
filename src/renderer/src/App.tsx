/**
 * 应用外壳（AGENTS.md §7.1）。
 *
 * 结构：两列 —— 左栏（Sidebar / SettingsNav）+ 内容列（MainHeader + 对话或设置）。
 * 视图在 `chat` 与 `settings` 之间切换，对话区用 `display:none` 隐藏而不卸载，
 * 这样切回时滚动位置、流式状态、输入框内容都还在（§7.6）。
 */

import { AlertTriangle, Check, Terminal, X } from "lucide-react";
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChatView } from "@renderer/components/ChatView";
import { GitBranchBadge } from "@renderer/components/GitBranchBadge";
import { Composer } from "@renderer/components/Composer";
import type { BashExecution } from "@renderer/components/BashCard";
import { parseComposerInput } from "@renderer/lib/bash-input";
import { bashExecutionMatchesResult } from "@renderer/lib/chat-state";
import type { CreateWorkspaceResult } from "@renderer/components/NewWorkspaceDialog";
import type { AppActionId } from "@renderer/lib/composer-palette";
import { ComposerSelectors } from "@renderer/components/ComposerSelectors";
import {
  ExtensionUiToasts,
  ExtensionUiWidget,
} from "@renderer/components/ExtensionUiToasts";
import { MainHeader } from "@renderer/components/MainHeader";
import { SessionTabs } from "@renderer/components/SessionTabs";
import { ConnectionToast, type ConnectionToastState } from "@renderer/components/ConnectionToast";
import { SettingsNav } from "@renderer/components/SettingsNav";
import { Sidebar } from "@renderer/components/Sidebar";
import { StatusCard } from "@renderer/components/StatusCard";
import { WelcomeView } from "@renderer/components/WelcomeView";
import { WorkIndicator } from "@renderer/components/WorkIndicator";
import { useExtensionUi } from "@renderer/hooks/useExtensionUi";
import { usePiAgent } from "@renderer/hooks/usePiAgent";
import { useRuntimes } from "@renderer/hooks/useRuntimes";
import { useSessionTabs } from "@renderer/hooks/useSessionTabs";
import { useSettings } from "@renderer/hooks/useSettings";
import { useWindowState } from "@renderer/hooks/useWindowState";
import { describeExportResult } from "@renderer/lib/export-feedback";
import { shouldRefreshGitBranchAfterCommand } from "@renderer/lib/git-branch-refresh";
import { readableIpcError } from "@renderer/lib/pi-errors";
import { baseName, cn, tilde } from "@renderer/lib/utils";
import { buildWelcomeWorkspaces, type WelcomeSessionRef } from "@renderer/lib/welcome";
import { computePollStaggerMs } from "@renderer/lib/poll-schedule";
import type { SettingsPane } from "@renderer/lib/settings-sections";
import type { SidebarRevealRequest } from "@renderer/lib/sidebar-activity";
import type { GitBranchInfo, RemoteHostSessions, SessionSummary } from "@shared/types";

/** 视图类型：对话或设置。 */
type View = "chat" | "settings";

/** 侧栏折叠偏好（纯 UI，存 localStorage）。 */
const SIDEBAR_COLLAPSED_KEY = "pi-gui-sidebar-collapsed";

// 对话框 / 设置页按需加载：首屏只需要 App + 对话区 + 输入区，它们不进主 chunk。
const SettingsView = lazy(() =>
  import("@renderer/components/SettingsView").then((m) => ({ default: m.SettingsView })),
);
const EmbeddedTerminal = lazy(() =>
  import("@renderer/components/EmbeddedTerminal").then((m) => ({
    default: m.EmbeddedTerminal,
  })),
);
const ForkDialog = lazy(() =>
  import("@renderer/components/ForkDialog").then((m) => ({ default: m.ForkDialog })),
);
const TreeDialog = lazy(() =>
  import("@renderer/components/TreeDialog").then((m) => ({ default: m.TreeDialog })),
);
const CompactDialog = lazy(() =>
  import("@renderer/components/CompactDialog").then((m) => ({ default: m.CompactDialog })),
);
const ConfirmDialog = lazy(() =>
  import("@renderer/components/ConfirmDialog").then((m) => ({ default: m.ConfirmDialog })),
);
const NewWorkspaceDialog = lazy(() =>
  import("@renderer/components/NewWorkspaceDialog").then((m) => ({
    default: m.NewWorkspaceDialog,
  })),
);
const RemoteHostsDialog = lazy(() =>
  import("@renderer/components/RemoteHostsDialog").then((m) => ({
    default: m.RemoteHostsDialog,
  })),
);
const RemoteWorkspaceDialog = lazy(() =>
  import("@renderer/components/RemoteWorkspaceDialog").then((m) => ({
    default: m.RemoteWorkspaceDialog,
  })),
);
const RenameSessionDialog = lazy(() =>
  import("@renderer/components/RenameSessionDialog").then((m) => ({
    default: m.RenameSessionDialog,
  })),
);
const SessionInfoDialog = lazy(() =>
  import("@renderer/components/SessionInfoDialog").then((m) => ({
    default: m.SessionInfoDialog,
  })),
);
const SystemPromptDialog = lazy(() =>
  import("@renderer/components/SystemPromptDialog").then((m) => ({
    default: m.SystemPromptDialog,
  })),
);
const ExtensionUiDialog = lazy(() =>
  import("@renderer/components/ExtensionUiDialog").then((m) => ({
    default: m.ExtensionUiDialog,
  })),
);
const ExtensionUiDrawer = lazy(() =>
  import("@renderer/components/ExtensionUiDrawer").then((m) => ({
    default: m.ExtensionUiDrawer,
  })),
);

/**
 * 预检失败界面。
 *
 * 直接把修复命令展示出来，避免用户去翻文档。
 *
 * @param props.message 失败原因。
 * @param props.sessionDir 将使用的会话目录。
 */
function HealthError({
  message,
  sessionDir,
}: {
  message?: string;
  sessionDir: string;
}): JSX.Element {
  const { t } = useSettings();
  return (
    <div className="flex h-full flex-col items-center justify-center gap-4 px-8 text-center">
      <div className="flex size-11 items-center justify-center rounded-xl border border-destructive/40 bg-destructive/5">
        <AlertTriangle className="size-5 text-destructive" />
      </div>

      <div className="space-y-1.5">
        <h2 className="text-sm font-medium">{t("health.title")}</h2>
        <p className="selectable max-w-md text-xs leading-relaxed text-muted-foreground">
          {message ?? t("health.fallback")}
        </p>
      </div>

      <div className="w-full max-w-md space-y-2 text-left">
        <div className="rounded-lg border border-border bg-muted/40 px-3 py-2">
          <div className="mb-1 text-2xs uppercase tracking-wide text-muted-foreground">
            {t("health.install")}
          </div>
          <code className="font-mono text-xs">npm i -g @earendil-works/pi-coding-agent</code>
        </div>
        <div className="rounded-lg border border-border bg-muted/40 px-3 py-2">
          <div className="mb-1 text-2xs uppercase tracking-wide text-muted-foreground">
            {t("health.pathHint")}
          </div>
          <code className="font-mono text-xs">{t("health.pathHintValue")}</code>
        </div>
        <div className="flex items-center gap-1.5 px-1 text-2xs text-muted-foreground">
          <Terminal className="size-3" />
          {t("health.sessionDir")}<code className="font-mono">{sessionDir}</code>
        </div>
      </div>
    </div>
  );
}

/**
 * 应用根组件。
 */
export function App(): JSX.Element {
  // 多运行时（§7.12）：这里只关心「有哪些会话在跑、当前是哪个」。
  const runtimes = useRuntimes();
  const activeRuntime = runtimes.runtimes.find((item) => item.id === runtimes.activeId);
  // 界面只显示当前运行时；其他运行时的进程继续在主进程里跑。
  const controller = usePiAgent(
    runtimes.activeId ?? "",
    Boolean(activeRuntime?.host),
    activeRuntime,
  );
  const extUi = useExtensionUi(runtimes.activeId ?? "");
  const { settings, update, error: settingsError, clearError: clearSettingsError, t } = useSettings();
  const { chat, session, status, booting } = controller;
  // 预检状态优先取 `useRuntimes` 的那份：它在首屏（还没有任何运行时）就会拉，
  // 而 `usePiAgent` 在没有 runtimeId 时直接跳过 —— 否则欢迎页上 `pi` 未安装时
  // 永远看不到安装引导页（只有点按钮才在按钮下报错）。
  const health = runtimes.health ?? controller.health;
  const { switching, booted, error: runtimesError, clearError: clearRuntimesError } = runtimes;

  // 新会话尚未落盘时 `sessions` 里还找不到它，此时按「当前运行时的实际 workspace」兜底，
  // 再用配置的工作目录兜底 —— 保证侧栏分组高亮与空态说明不会在「刚开一个新会话」时
  // 显示成上一条会话/配置里的旧目录（§7.10：切换 workspace 后必须立刻反映）。
  // 运行时的 workspace 由主进程在 ensure / switch_session 时维护，是最新鲜的真值；
  // `controller.workspace` 靠会话文件反查，切换运行时的那一帧可能还是旧会话的值。
  const workspace =
    activeRuntime?.workspace ??
    controller.workspace ??
    health?.cwd ??
    (settings?.backend.cwd.trim() || undefined);

  const [view, setView] = useState<View>("chat");
  /** 内嵌终端面板开关（§7.15）；默认收起。 */
  const [terminalOpen, setTerminalOpen] = useState(false);
  /**
   * 内嵌终端最近一次有效目标（host + workspace）。
   *
   * 切换会话 / 运行时的瞬间 `workspace` 可能短暂为空；若直接按当前值条件渲染，
   * 终端会被卸载并杀掉 PTY、输出全丢。这里保留上一帧目标，只有真正拿到新目标
   * （key = host|workspace）时才按新目标重挂。
   */
  const terminalTargetRef = useRef<{ host?: string; workspace: string } | null>(null);
  const terminalTarget =
    activeRuntime && workspace
      ? { host: activeRuntime.host, workspace }
      : terminalTargetRef.current;
  if (activeRuntime && workspace) {
    terminalTargetRef.current = { host: activeRuntime.host, workspace };
  }

  /**
   * 设置页选中的分类。
   *
   * 由 App 持有：左栏导航（`SettingsNav`）与右列表单（`SettingsView`）是并列的
   * 两个组件，状态必须提升到共同的父级，否则点导航不会换面板（§7.6）。
   */
  const [settingsSection, setSettingsSection] = useState<SettingsPane>("appearance");

  /**
   * 欢迎页用的会话列表。
   *
   * `controller.sessions` 来自活动运行时（没有运行时就不刷新），而欢迎页
   * 恰恰出现在没有运行时的时候，所以这里单独拉一次；有运行时就不再需要。
   */
  const [welcomeSessions, setWelcomeSessions] = useState<SessionSummary[]>([]);
  const [welcomeError, setWelcomeError] = useState<string | null>(null);
  /** 会话列表本身读取失败（与「确实没有历史会话」分开，否则会得出错误结论）。 */
  const [welcomeSessionsError, setWelcomeSessionsError] = useState<string | null>(null);
  /** 会话列表是否还在读取（扫描整个会话目录可能几百毫秒，期间不能说「没有历史会话」）。 */
  const [welcomeSessionsLoading, setWelcomeSessionsLoading] = useState(true);
  // 没有活动运行时（启动 / 结束运行了最后一个）且不在设置页 → 欢迎页。
  // `booted`：主进程里可能已有活着的运行时（渲染层重载 / dev HMR），
  // 而 boot 要等两次 IPC。不等它落定就渲染，会先闪一帧欢迎页再跳回会话。
  const showWelcome = booted && runtimes.activeId === null && view === "chat";

  /** 当前 workspace 的 Git 分支（只读展示在输入框右上方，§7.1）。 */
  const [gitBranch, setGitBranch] = useState<{ key: string; info: GitBranchInfo | null } | null>(
    null,
  );
  /** 本地 `!command` 完成时递增：`!git switch` 不改 streaming 也要刷新分支胶囊。 */
  const [gitBranchNonce, setGitBranchNonce] = useState(0);
  /** 生成结束（true→false）时递增：脚本 / 别名的切分支在回合结束兜底刷新一次。 */
  const [streamingEndNonce, setStreamingEndNonce] = useState(0);
  const previousStreamingRef = useRef(chat.streaming);
  useEffect(() => {
    const wasStreaming = previousStreamingRef.current;
    previousStreamingRef.current = chat.streaming;
    // 只在 true→false 时刷新：开始生成时刷新没有意义（分支还没被改），
    // 远程下还会白白多一次 ssh 探测。
    if (wasStreaming && !chat.streaming) setStreamingEndNonce((value) => value + 1);
  }, [chat.streaming]);
  const branchKey = `${runtimes.activeId ?? ""}|${workspace ?? ""}`;
  /**
   * 输入框右上方 Git 分支探测。
   *
   * 刷新时机：workspace / 活动运行时变化；窗口重新获得焦点（用户在终端切了分支）；
   * 生成态切换（回合结束兜底）；agent 的 bash 工具完成（`gitBranchRevision`，
   * 回合中途切换分支也会立刻重读）；本地 `!command` 完成（`gitBranchNonce`）。
   * 结果按 `branchKey` 绑定，切 workspace 的那一帧不会显示上一个仓库的分支。
   */
  useEffect(() => {
    if (showWelcome || runtimes.activeId === null || !workspace) return;
    let cancelled = false;
    /** 同一 effect 内（初始 / focus）多次加载按序号取最新响应，旧响应晚到不覆盖新分支。 */
    let requestSeq = 0;
    const key = branchKey;
    const runtimeId = runtimes.activeId;
    /** 拉一次分支；失败静默（分支只是增强信息，不弹错误横幅）。 */
    const load = async (): Promise<void> => {
      const seq = ++requestSeq;
      try {
        // 强制绕过主进程的远程短 TTL 缓存与旧 in-flight：焦点 / 工具完成 /
        // `!command` 完成都要拿最新分支（主进程内部保证旧请求不会覆盖新结果）。
        const info = await window.workspaceApi.gitBranch(runtimeId, true);
        if (!cancelled && seq === requestSeq) setGitBranch({ key, info });
      } catch {
        if (!cancelled && seq === requestSeq) setGitBranch({ key, info: null });
      }
    };
    void load();
    const onFocus = (): void => {
      void load();
    };
    window.addEventListener("focus", onFocus);
    return () => {
      cancelled = true;
      window.removeEventListener("focus", onFocus);
    };
  }, [
    branchKey,
    controller.gitBranchRevision,
    gitBranchNonce,
    runtimes.activeId,
    showWelcome,
    streamingEndNonce,
    workspace,
  ]);
  const visibleGitBranch = gitBranch?.key === branchKey ? gitBranch.info : null;
  // 进入某个运行时后清掉欢迎页的失败原因；**不要**在「跳到设置页」或「重新进入欢迎页」时清：
  // 从欢迎页切到设置页再回来，若把错误清掉、而横幅在欢迎页又被抑制，
  // 那次失败就彻底无声了（评审记录 + 独立评审第 2 条）。
  useEffect(() => {
    if (runtimes.activeId !== null) setWelcomeError(null);
  }, [runtimes.activeId]);
  // 回到欢迎页（没有任何运行时）时收起内嵌终端：没有可路由的 workspace，
  // 同时让组件卸载回收 PTY。
  useEffect(() => {
    if (showWelcome) setTerminalOpen(false);
  }, [showWelcome]);

  useEffect(() => {
    if (!showWelcome) return;
    let cancelled = false;
    setWelcomeSessionsLoading(true);
    void window.piApi
      .listSessions()
      .then((list) => {
        if (cancelled) return;
        setWelcomeSessions(list);
        setWelcomeSessionsError(null);
      })
      .catch((cause: unknown) => {
        if (!cancelled) setWelcomeSessionsError(readableIpcError(cause));
      })
      .finally(() => {
        if (!cancelled) setWelcomeSessionsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [showWelcome]);

  /**
   * 侧栏折叠状态。
   *
   * 持久化到 localStorage（纯 UI 偏好，§9.2 允许）：dev 下每次 HMR / 重载
   * 都会重置组件状态，不持久化时用户会觉得「折叠按钮时好时坏」——
   * 点了收起、我这边一存盘它就自己弹回来了。
   */
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "1";
    } catch {
      return false;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_COLLAPSED_KEY, sidebarCollapsed ? "1" : "0");
    } catch {
      // 存储不可用时静默：折叠偏好丢掉不影响功能。
    }
  }, [sidebarCollapsed]);
  const [promptOpen, setPromptOpen] = useState(false);
  const [appendPromptPath, setAppendPromptPath] = useState<string | null>(null);
  // 附加指令路径只在需要展示时读取一次。
  useEffect(() => {
    void window.piApi.getAppendPromptPath().then(setAppendPromptPath);
  }, []);

  // 设置页下按 Esc 返回对话；用捕获阶段避免与输入框的 Esc 冲突。
  useEffect(() => {
    if (view !== "settings") return;
    /** Esc 返回对话（设置页没有需要 Esc 中断的运行）。 */
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== "Escape") return;
      // 对话框已经消费过 Esc（`defaultPrevented`），或页面上正开着对话框时，
      // 不能再顺手把设置页也关掉 —— 否则「关弹窗」会连带退出设置（实测）。
      if (event.defaultPrevented) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      setView("chat");
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [view]);

  /**
   * 快捷动作（打开终端 / 文件夹）的失败信息。
   *
   * 这两个动作原来把错误显示在 workspace 下拉菜单里，改成标题栏图标后，
   * 错误统一走顶部横幅（与 Pi 的错误同一个入口），否则会静默失败。
   */
  const [actionError, setActionError] = useState<string | null>(null);

  /**
   * 会话 tab 栏与侧边栏定位联动（§7.16）。
   *
   * `sidebarReveal` 每次显式 tab 激活递增 seq；侧边栏据此展开目标机器/分组并滚动到活动行。
   */
  const [sidebarReveal, setSidebarReveal] = useState<SidebarRevealRequest | null>(null);
  const revealSeqRef = useRef(0);
  const requestSidebarReveal = useCallback(
    (target: { host?: string; workspace: string; sessionFile?: string }) => {
      revealSeqRef.current += 1;
      setSidebarReveal({
        seq: revealSeqRef.current,
        ...(target.host !== undefined ? { host: target.host } : {}),
        workspace: target.workspace,
        ...(target.sessionFile !== undefined ? { sessionFile: target.sessionFile } : {}),
      });
    },
    [],
  );

  /** 打开会话 tab 的状态与运行时同步（§7.16，不持久化、不保活进程）。 */
  const sessionTabs = useSessionTabs({
    runtimes: runtimes.runtimes,
    activeRuntimeId: runtimes.activeId,
    ensure: runtimes.ensure,
    dispose: runtimes.dispose,
    activate: runtimes.activate,
    onReveal: requestSidebarReveal,
    onError: setActionError,
    // 回到欢迎页（且非重启 Pi 的切换中）清空 tabs。
    clearWhen: showWelcome && !switching,
  });
  /** tab 栏高度补偿条件（Composer 视口上限）：非欢迎页且打开 tab ≥ 2（§7.16）。 */
  const tabsVisible = !showWelcome && sessionTabs.tabs.length >= 2;
  /** tab 栏实际渲染条件：仅 chat 视图（设置页隐藏，状态保留）。 */
  const showTabs = view === "chat" && tabsVisible;
  /** 正在等待用户确认关闭的 busy tab id（复用结束运行确认框）。 */
  const [closingTabId, setClosingTabId] = useState<string | null>(null);

  /**
   * 关闭 tab 后归还焦点：优先新的活动 tab，其次输入框（tab 栏因只剩 1 个 tab 而收起时）。
   */
  const restoreFocusAfterTabClose = useCallback((): void => {
    requestAnimationFrame(() => {
      if (document.querySelector('[role="dialog"]')) return;
      const active = document.activeElement;
      if (active && active !== document.body) return;
      const tab = document.querySelector<HTMLElement>('[data-session-tab][tabindex="0"]');
      (tab ?? document.querySelector<HTMLElement>("textarea"))?.focus();
    });
  }, []);

  /**
   * 关闭 tab：busy 时弹确认框，其余直接交给 useSessionTabs 处理。
   */
  const handleCloseTab = useCallback(
    (tabId: string): void => {
      void sessionTabs
        .closeTab(tabId)
        .then((result) => {
          if ("needsConfirm" in result) setClosingTabId(tabId);
          else restoreFocusAfterTabClose();
        })
        .catch(() => undefined);
    },
    [restoreFocusAfterTabClose, sessionTabs],
  );

  /** 确认关闭 busy tab（跳过 busy 检查，直接 abort + dispose + 移除）。 */
  const confirmCloseTab = useCallback(async (): Promise<void> => {
    const tabId = closingTabId;
    setClosingTabId(null);
    if (!tabId) return;
    await sessionTabs.closeTab(tabId, { skipBusyCheck: true }).catch(() => undefined);
    restoreFocusAfterTabClose();
  }, [closingTabId, restoreFocusAfterTabClose, sessionTabs]);

  /**
   * 在系统终端打开当前 workspace（顶行终端按钮 / 内嵌终端面板头部共用），
   * 失败时用错误横幅提示。
   */
  const openTerminal = useCallback(async () => {
    try {
      setActionError(await window.systemApi.openTerminal());
    } catch (cause) {
      // IPC 自身失败（通道异常 / 主进程拒绝）也必须走同一错误横幅，不能变未处理 rejection。
      setActionError(readableIpcError(cause));
    }
  }, []);

  /**
   * 输入框下方的内嵌终端按钮：切换主区底部终端面板（§7.15）。
   */
  const toggleEmbeddedTerminal = useCallback(() => {
    setTerminalOpen((open) => !open);
  }, []);

  /**
   * 刷新 `@` 面板的 workspace 文件（force 跳过 5s 缓存；M112：打开 / 查询防抖 / 面板保持打开轮询）。
   *
   * @returns 刷新完成的 Promise（Composer 用于在途去重）。
   */
  const refreshComposerFiles = useCallback(
    () => controller.refreshFiles(true),
    [controller.refreshFiles],
  );

  /**
   * 在文件管理器打开 workspace。
   */
  const openFolder = useCallback(async () => {
    try {
      setActionError(await window.systemApi.openFolder());
    } catch (cause) {
      setActionError(readableIpcError(cause));
    }
  }, []);

  /**
   * 重启 Pi 并刷新模型列表（设置页「保存并重启」）。
   */
  const restartPi = useCallback(async () => {
    // 后端类配置是全局的：全部运行时一起重启。
    await runtimes.restartAll();
  }, [runtimes]);

  /** 「新建工作区」对话框（侧边栏顶部入口 / 欢迎页入口）。 */
  const [newWorkspaceOpen, setNewWorkspaceOpen] = useState(false);

  /**
   * 操作成功的轻提示（复制、导出这类「做完了但没有后续界面」的动作）。
   *
   * **单独用一个右上角浮层，不占据错误横幅的位置**：横幅一次只显示一条，
   * 早先把提示塞进同一个位置，会让「先报错、再成功」的第二次操作看不到任何反馈
   * （旧错误遮住了提示，4 秒后提示静默过期）。
   *
   * `seq` 用于「重复触发同一句提示」：只比较字符串的话 React 认为没变化，
   * effect 不会重跑，倒计时也不会重置（C2 实测会表现为第二次点击没反应）。
   */
  const [notice, setNotice] = useState<{ text: string; seq: number } | null>(null);
  useEffect(() => {
    if (notice === null) return;
    const timer = window.setTimeout(() => setNotice(null), 4000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  /**
   * 显示一条一次性成功提示（4 秒后自动消失）。
   *
   * @param text 已翻译好的文案。
   */
  const showNotice = useCallback((text: string) => {
    setNotice((previous) => ({ text, seq: (previous?.seq ?? 0) + 1 }));
  }, []);

  /** 导出是否在途（原生对话框可能停留很久，避免连点开两个）。 */
  const exportingRef = useRef(false);
  /** 组标题 `+` 的在途标记：连点只开一个新会话。 */
  const newSessionRef = useRef(false);
  /** `freshKey` 的自增序号：同一毫秒内连点也不会撞键。 */
  const newSessionSeqRef = useRef(0);
  /**
   * 各运行时自己的 `!command` 卡片状态（按 runtimeId 索引）。
   *
   * 不能做成全局单例：生成中的运行时会留在后台，用户切到别的会话后它的 bash
   * 仍在执行；若结果写回全局卡片，就会串到新会话，卡片上的「中止」也会打到
   * 当前会话而不是发起命令的那个运行时。切换会话只切换显示的条目，切回原会话
   * 时卡片仍在（实时输出不重放，最终结果仍按所属 runtimeId 落入）。
   */
  const [bashByRuntime, setBashByRuntime] = useState<Record<string, BashExecution | undefined>>({});
  const activeRuntimeId = runtimes.activeId ?? "";
  /** 当前显示会话的 `!command` 状态。 */
  const bash = activeRuntimeId === "" ? null : bashByRuntime[activeRuntimeId] ?? null;
  /** 当前活动运行时的 ref：异步 `!command` 完成时据此判断结果是否属于前台会话。 */
  const activeRuntimeRef = useRef<string | null>(runtimes.activeId);
  activeRuntimeRef.current = runtimes.activeId;

  /**
   * 更新某个运行时的 `!command` 状态；传 null 清除该运行时的卡片。
   *
   * @param runtimeId 所属运行时 id。
   * @param execution 新状态；null 表示关闭卡片。
   */
  const setBashFor = useCallback((runtimeId: string, execution: BashExecution | null): void => {
    setBashByRuntime((previous) => {
      if (execution === null) {
        if (!(runtimeId in previous)) return previous;
        const next = { ...previous };
        delete next[runtimeId];
        return next;
      }
      return { ...previous, [runtimeId]: execution };
    });
  }, []);

  /**
   * 真正显示的 `!command` 卡片。
   *
   * 后台完成的卡片与切回后历史快照带回的 `bashExecution` 历史可能重合：
   * 若历史里已经有同一条结果，就不再显示临时卡片，避免同一命令出现两张。
   */
  const visibleBash = useMemo(() => {
    if (!bash || bash.running || !bash.result || bash.result.error !== undefined) return bash;
    const shown = chat.entries.some(
      (entry) =>
        entry.message.role === "bashExecution" &&
        bashExecutionMatchesResult(entry.message, bash.command, bash.result!),
    );
    return shown ? null : bash;
  }, [bash, chat.entries]);

  // 历史已包含该结果时清掉残留的临时卡片状态，避免之后再次切入又冒出来。
  useEffect(() => {
    if (activeRuntimeId === "" || !bash || bash.running || bash.result?.error !== undefined) return;
    if (visibleBash === null) setBashFor(activeRuntimeId, null);
  }, [activeRuntimeId, bash, setBashFor, visibleBash]);

  // 运行时被关闭后清掉对应卡片，避免 Map 留垃圾；切到后台但仍在列表里的会话保留。
  useEffect(() => {
    const alive = new Set(runtimes.runtimes.map((item) => item.id));
    setBashByRuntime((previous) => {
      const kept: Record<string, BashExecution | undefined> = {};
      let changed = false;
      for (const [id, value] of Object.entries(previous)) {
        if (alive.has(id)) kept[id] = value;
        else changed = true;
      }
      return changed ? kept : previous;
    });
  }, [runtimes.runtimes]);

  /** 分叉选择框。 */
  const [forkOpen, setForkOpen] = useState(false);
  /** 会话树（只读）。 */
  const [treeOpen, setTreeOpen] = useState(false);

  /**
   * 输入框预填（分叉后的原文回填）。
   *
   * 与扩展的 `set_editor_text` 共用一个 prop：两处都只是「把一段文本放进输入框」，
   * 各持一个状态会让后到的那条被另一条覆盖。这里统一成一个来源 + 自增序号。
   */
  const [composerPrefill, setComposerPrefill] = useState<{ text: string; seq: number } | null>(null);
  const prefillSeqRef = useRef(0);

  /** 把一段文本预填进输入框（序号自增，保证同一段文本也能重复触发）。 */
  const prefillComposer = useCallback((text: string) => {
    prefillSeqRef.current += 1;
    setComposerPrefill({ text, seq: prefillSeqRef.current });
  }, []);

  // 扩展的 `set_editor_text` 也走同一个通道。
  useEffect(() => {
    if (!extUi.editorText) return;
    prefillComposer(extUi.editorText.text);
  }, [extUi.editorText, prefillComposer]);

  /**
   * 把绝对路径缩成适合一行展示的形式。
   *
   * 一次性提示是固定宽度浮层：300 字符的无空格路径会撑成十几行。
   *
   * @param path 绝对路径。
   * @returns 缩写后的路径；未定义时原样返回。
   */
  const landscapePath = (path: string | undefined): string | undefined =>
    path === undefined ? undefined : tilde(path, health?.homeDir);

  /** 重命名会话弹窗（斜杠面板的「重命名会话」动作也走这里）。 */
  const [renaming, setRenaming] = useState(false);
  /** 压缩上下文确认框（入口只有 `/` 面板的应用动作与 `/compact` 键盘命令，§7.9）。 */
  const [compactingOpen, setCompactingOpen] = useState(false);
  /** 打开压缩确认框时的预填自定义指令（`/compact <说明>` 用；普通打开为空串）。 */
  const [compactSeed, setCompactSeed] = useState("");
  /** 打开重命名对话框时的名称预填（`/name <名称>` 用；null 表示用当前会话名）。 */
  const [renameSeed, setRenameSeed] = useState<string | null>(null);

  /**
   * 打开压缩确认框，可选预填自定义指令（对齐 TUI `/compact [instructions]`）。
   *
   * @param instructions 预填指令；省略表示空白。
   */
  const openCompact = useCallback((instructions = ""): void => {
    setCompactSeed(instructions);
    setCompactingOpen(true);
  }, []);

  /**
   * 侧栏宽度过渡期间内容仍然挂载，因此折叠时必须 `inert`：
   * 否则 Tab 会进入宽度为 0 的不可见按钮（只写 `aria-hidden` 拦不住焦点）。
   *
   * 用 callback ref 而不是 `ref + useEffect`：侧栏是条件渲染的，
   * 「折叠 → 进设置页 → 返回」会让节点重新挂载，此时 `sidebarCollapsed`
   * 没变、effect 不会重跑，新节点就没有 `inert`（评审第二轮发现）。
   */
  const setSidebarRef = useCallback(
    (node: HTMLDivElement | null) => {
      node?.toggleAttribute("inert", sidebarCollapsed);
    },
    [sidebarCollapsed],
  );

  // 品牌行要给 macOS 红绿灯让位、主区顶行要避开红绿灯并放窗口按钮，
  // 都依赖平台；hook 内部已处理「先订阅 + 拉首帧」（见 useWindowState 的注释）。
  const windowState = useWindowState();
  const platform = windowState?.platform;
  /** 会话信息弹窗（斜杠面板的「会话信息」动作，对齐 TUI `/session`）。 */
  const [sessionInfoOpen, setSessionInfoOpen] = useState(false);
  /** 正在结束运行的会话文件（先确认再中止）。 */
  const [closingSession, setClosingSession] = useState<string | null>(null);

  /**
   * 侧边栏的「运行中」圆点：**只有正在跑任务的会话**才算运行态（§7.12）。
   *
   * 空闲会话的 pi 子进程会在切走后被主进程回收，因此这里不能只看「有没有运行时」。
   * 匹配用文件名（`<timestamp>_<uuid>.jsonl`）而不是完整路径：`/tmp` 与
   * `/private/tmp` 这类符号链接会让同一文件出现两种写法（实测圆点不显示）。
   */
  const runningSessions = useMemo(
    () =>
      new Set(
        runtimes.runtimes.flatMap((item) =>
          item.busy && item.sessionFile
            ? [baseName(item.sessionFile)]
            : [],
        ),
      ),
    [runtimes.runtimes],
  );

  /**
   * 运行时签名：id + 会话文件 + 是否有任务（`busy`）。
   *
   * 只要这三者之一变化就重扫一次会话列表 —— 新会话刚落盘、或某个会话开始生成 /
   * 开始等扩展提问时，侧边栏才有条目可以用来打圆点（只按 length 判断会漏掉这些变化）。
   */
  const runtimeSignature = runtimes.runtimes
    .map((item) => `${item.id}:${item.sessionFile ?? ""}:${item.busy ? 1 : 0}`)
    .join("|");

  useEffect(() => {
    if (runtimes.runtimes.length > 0) void controller.refreshSessions();
  }, [controller.refreshSessions, runtimeSignature, runtimes.runtimes.length]);

  /**
   * 本地会话目录有变化就重扫（§9.1）。
   *
   * 主进程用 `fs.watch` 监控 `<sessionDir>`，写盘 / 重命名 / 追加消息都会触发，
   * 已防抖 600ms；`refreshSessions` 自己还会合并并发请求。
   */
  useEffect(() => window.piApi.onSessionsChanged(() => void controller.refreshSessions()), [
    controller.refreshSessions,
  ]);

  /**
   * 循环切换模型 / 思考等级的快捷键（AGENTS.md §7.13，对齐 TUI）。
   *
   * TUI 的绑定是 `Ctrl+P`（下一个模型）、`Shift+Ctrl+P`（上一个）、`Shift+Tab`（思考等级）。
   * 这里沿用同一套语义：
   * - 有模态（对话框 / 扩展提问抽屉）打开时完全不抢键：那里面 Tab 是焦点导航；
   * - 设置页也不抢；
   * - `Shift+Tab` 只在**输入框内**生效：在侧边栏或选择器上它是标准的反向焦点移动，
   *   抢掉会破坏平台约定（实测这条最容易误伤）。
   */
  const cycleRef = useRef(controller);
  cycleRef.current = controller;

  useEffect(() => {
    /** 键盘处理：只关心这三个组合，其余一律放行。 */
    const onKeyDown = (event: KeyboardEvent): void => {
      if (view !== "chat") return;
      // 已被更内层（补全面板 / 扩展抽屉）处理过的按键不再重复消费。
      if (event.defaultPrevented) return;
      // 任何模态打开时不抢键：对话框里的 Tab 是焦点导航。
      if (document.querySelector('[role="dialog"], [data-modal]')) return;
      // 没有运行中的会话时切换没有意义（也没有可路由的 runtimeId）。
      if (!runtimes.activeId) return;
      // 长按会按系统重复率连发；这里只响应第一次按下。
      if (event.repeat) return;

      const withModifier = event.ctrlKey || event.metaKey;
      const inComposer =
        event.target instanceof HTMLElement && Boolean(event.target.closest("[data-composer-input]"));
      // 内嵌终端聚焦时不抢 Ctrl/Cmd+P / Shift+Tab：这些键属于 shell（例如 Ctrl+P 上一条命令）。
      if (event.target instanceof HTMLElement && event.target.closest("[data-embedded-terminal]")) {
        return;
      }

      /** 把结果翻译成一条轻提示（出错已经由控制器写进错误横幅）。 */
      const notifyModel = (result: Awaited<ReturnType<typeof controller.cycleModel>>): void => {
        if (result.status === "ok") {
          showNotice(t("notice.model", { model: result.model.name ?? result.model.id }));
        } else if (result.status === "unavailable") {
          showNotice(t("notice.noOtherModels"));
        }
      };

      /** 思考等级版本的提示。 */
      const notifyLevel = (result: Awaited<ReturnType<typeof controller.cycleThinkingLevel>>): void => {
        if (result.status === "ok") showNotice(t("notice.thinkingLevel", { level: result.level }));
        else if (result.status === "unavailable") showNotice(t("notice.noThinkingLevels"));
      };

      if (event.key === "Tab" && event.shiftKey && inComposer) {
        // Shift+Tab 是 TUI 的「循环思考等级」；再叠 Ctrl/Cmd 表示反向。
        // 只在输入框内生效：其它位置的 Shift+Tab 属于焦点导航。
        event.preventDefault();
        void cycleRef.current
          .cycleThinkingLevel(withModifier ? "backward" : "forward")
          .then(notifyLevel);
        return;
      }

      if (withModifier && event.key.toLowerCase() === "p") {
        event.preventDefault();
        void cycleRef.current
          .cycleModel(event.shiftKey ? "backward" : "forward")
          .then(notifyModel);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
    // 控制器通过 ref 读取最新值：把它放进依赖会让监听器在流式期间每帧重建。
  }, [runtimes.activeId, showNotice, t, view]);

  /**
   * 发送消息或执行 `!command`。
   *
   * 解析放在纯函数里（`lib/bash-input.ts`）：`!` 前缀是 bash 模式，
   * 其余照常发给模型。`!` 后面为空时不发送、也不清空输入框（由 Composer 回填）。
   * 生成中的 `!command` 由 Composer 分流到本函数（不经过 steer / follow-up），
   * 因此也可以在回合运行期间直接执行。
   */
  /**
   * 历史发送记录（旧 → 新）：↑ / ↓ 在输入框里翻，含 `!command` 直接执行的命令。
   *
   * 只存在内存里（不落盘）：跨重启的历史属于「会话内容」，该由 Pi 的会话文件承载，
   * 而不是应用另存一份（§9.2 不允许把业务数据塞 localStorage）。
   */
  const [promptHistory, setPromptHistory] = useState<string[]>([]);

  /**
   * 记录一条历史（去连续重复、上限 100 条）。
   *
   * @param text 用户提交的原文。
   */
  const recordHistory = useCallback((text: string) => {
    // 只以 trim 判空，但存原文：发送给 Pi 的文本保留前后空白/换行（§7.1），
    // 历史重放必须与当时实际发送的文本完全一致，否则 `" /goal-status"` 取回后
    // 会被 trim 成扩展命令（M110 评审修复）。
    if (text.trim() === "") return;
    setPromptHistory((previous) =>
      previous[previous.length - 1] === text ? previous : [...previous.slice(-99), text],
    );
  }, []);

  const sendMessage = useCallback(
    async (text: string) => {
      const parsed = parseComposerInput(text);
      if (parsed.kind === "prompt") {
        // 先记历史再发送：发送失败也能用 ↑ 取回来重发。
        recordHistory(text);
        await controller.send(parsed.text);
        return;
      }
      if (parsed.kind === "empty-bash") {
        // 抛错让 Composer 回填文本：`!` 后面为空时不该静默清空输入框。
        setActionError(t("bash.emptyCommand"));
        throw new Error(t("bash.emptyCommand"));
      }

      // 卡片按运行时保存：以发起命令时的活动运行时为准，切走也不会串到新会话。
      const runtimeId = runtimes.activeId;
      if (runtimeId === null) throw new Error(t("main.runtimeGone"));
      const currentBash = bashByRuntime[runtimeId];
      if (currentBash?.running) {
        // 同一运行时同时只跑一条 `!command`：多条并发时实时输出无法按卡片归属，
        // 中止按钮也会指错；抛出后 Composer 把文本回填输入框。
        setActionError(t("bash.alreadyRunning"));
        throw new Error(t("bash.alreadyRunning"));
      }

      const command = parsed.command;
      // `!command` 与普通 prompt 共用同一份历史（用户要的就是「刚执行过什么」）。
      recordHistory(text);
      setBashFor(runtimeId, { command, running: true });
      // 不 await：命令可能跑很久，await 会把输入框锁到命令结束
      // （Composer 的 `busy` 在 submit 期间为 true）。结果到了再按所属运行时更新卡片。
      void controller.runBash(command).then((result) => {
        // 命令结束：正常结果转成与 Pi 历史同构的 `bashExecution` 消息条目，
        // 卡片按时间顺序留在消息流里；否则完成后的临时卡片会一直钉在输入框上方，
        // 新消息只能插在它前面，还会让 ChatView 在空态 / 非空两棵根节点间切换闪烁。
        // 只有仍在显示该运行时的前台（且无 IPC 错误）才能安全写入当前 chat reducer。
        if (result.error === undefined && activeRuntimeRef.current === runtimeId) {
          controller.appendBashExecution(command, result);
          setBashFor(runtimeId, null);
        } else {
          // 后台完成或 IPC 失败：保留卡片（失败可手动关闭；后台成功在切回时可见）。
          setBashFor(runtimeId, { command, running: false, result });
        }
        // `!git switch` / `!git checkout` 不会改变 streaming / workspace，单独刷新顶行分支；
        // 远程只在命令文本涉及 git / gh 时刷新（避免 `!ls` 也起一次 ssh）。
        if (shouldRefreshGitBranchAfterCommand(command, Boolean(activeRuntime?.host))) {
          setGitBranchNonce((value) => value + 1);
        }
        // 输出已进入会话上下文（Pi 侧），侧边栏的活动时间会变。
        void controller.refreshSessions();
      });
    },
    [activeRuntime?.host, bashByRuntime, controller, recordHistory, runtimes.activeId, setBashFor, t],
  );

  /**
   * 生成中发送引导 / 跟进。
   *
   * 只收普通文本：`!command` 在 Composer 分流时就走 `sendMessage` 直接执行
   * RPC `bash`，不会进入这里（不会作为引导/跟进发给模型）。
   */
  const sendSteer = useCallback(
    async (text: string) => {
      // 与 sendMessage 一致：发送前记历史（含命令列表过期回退到 prompt 的扩展命令）。
      recordHistory(text);
      await controller.steer(text);
    },
    [controller, recordHistory],
  );

  const sendFollowUp = useCallback(
    async (text: string) => {
      recordHistory(text);
      await controller.followUp(text);
    },
    [controller, recordHistory],
  );

  /**
   * 复制最后一条助手回复（斜杠动作「复制最后回复」，对应 TUI 的 `/copy`）。
   *
   * 文本由 Pi 侧的 `get_last_assistant_text` 给出（它自己跳过无文本的回合），
   * 这里只负责写剪贴板并给一条轻提示；没有可复制内容时走错误横幅。
   */
  const copyLastReply = useCallback(async () => {
    const text = await controller.readLastReply();
    if (!text) {
      setActionError(t("error.noLastReply"));
      return;
    }
    try {
      // 剪贴板写入发生在一次 IPC 往返之后：Electron 会把这里算作「用户手势的延续」，
      // 但被拒时（NotAllowedError）仍然要能看见原因，不能静默。
      await navigator.clipboard.writeText(text);
      setActionError(null);
      showNotice(t("notice.copiedReply"));
    } catch {
      // 浏览器原文是英文且以内部接口名开头（§18.3）：换成可读文案。
      setActionError(t("error.clipboardFailed"));
    }
  }, [controller, showNotice, t]);

  /**
   * 处理斜杠面板里的「应用动作」。
   *
   * Pi 的内置 TUI 命令在 RPC 下不可执行，但其中几个我们本来就有对应能力，
   * 于是以「应用动作」的形式提供，用户不必记两条完全不同的入口。
   *
   * @param id 动作标识。
   */
  const runAppAction = useCallback(
    (id: AppActionId, argument?: string) => {
      // 用 switch 而不是 if/else 链：新增动作时若漏了分支，`default` 里的
      // `satisfies never` 会直接编译失败，而不是默默掉进最后一个分支（曾把
      // 「未实现的动作」变成「弹重命名框」）。
      switch (id) {
        case "compact":
          openCompact(argument?.trim() ? argument.trim() : "");
          return;
        case "copy":
          void copyLastReply();
          return;
        case "export": {
          // 连点会并发弹两个保存对话框并写同一个路径：一次只处理一个。
          if (exportingRef.current) return;
          exportingRef.current = true;
          void (async () => {
            try {
              const result = await controller.exportSession();
              const feedback = describeExportResult(
                result,
                t,
                landscapePath(result.ok ? result.path : undefined),
              );
              if (feedback.kind === "notice") {
                // 成功时清掉旧错误，否则「导出失败…」会和「已导出…」同时显示。
                setActionError(null);
                showNotice(feedback.text);
              } else if (feedback.kind === "error") {
                setActionError(feedback.text);
              }
            } finally {
              exportingRef.current = false;
            }
          })();
          return;
        }
        case "fork":
          if (chat.streaming || bash?.running) {
            setActionError(t("error.branchWhileStreaming"));
            return;
          }
          setForkOpen(true);
          return;
        case "reload": {
          // 重载 = 重启子进程：运行中重启会丢掉这一轮，先让用户停。
          // 重启会 kill 子进程：生成中、压缩中、或正在跑 `!command` 都不该重载。
          if (chat.streaming || chat.compacting || bash?.running || switching) {
            setActionError(t("notice.reloadBlocked"));
            return;
          }
          if (!runtimes.activeId) return;
          void runtimes.reload(runtimes.activeId).then((ok) => {
            // 失败时 useRuntimes 已经写入错误横幅，这里不能再报「已重载」。
            if (ok) showNotice(t("notice.reloaded"));
          });
          return;
        }
        case "trust": {
          // `/trust`：**重启进程并带 `--approve`**，让 Pi 信任项目本地文件
          //（`.pi/` 下的扩展 / 技能 / 模板）。只影响本次运行，不写任何配置（§0）。
          if (chat.streaming || chat.compacting || bash?.running || switching) {
            setActionError(t("notice.reloadBlocked"));
            return;
          }
          if (!runtimes.activeId) return;
          void runtimes.reload(runtimes.activeId, { approve: true }).then((ok) => {
            if (ok) showNotice(t("notice.trusted"));
          });
          return;
        }
        case "tree":
          setTreeOpen(true);
          return;
        case "clone": {
          // 生成中或 `!command` 运行中不做这类操作：它会换掉会话文件并整体回填，
          // 把在途的流 / bash 结果丢进错误的会话。
          if (chat.streaming || bash?.running) {
            setActionError(t("error.branchWhileStreaming"));
            return;
          }
          void (async () => {
            const result = await controller.cloneSession();
            if (result === "ok") showNotice(t("notice.cloned"));
            else if (result === "cancelled") showNotice(t("notice.branchCancelled"));
          })();
          return;
        }
        case "sessionInfo":
          setSessionInfoOpen(true);
          return;
        case "newSession":
          // 新建会话不复用还没落盘的那个运行时（否则点了没反应）；
          // 也必须有在途守卫，否则连按会一次起一个 pi 进程。
          if (workspace && !newSessionRef.current) {
            newSessionRef.current = true;
            newSessionSeqRef.current += 1;
            // `host` 必须带上：活动运行时在远端时，新会话也要在**同一台机器**上，
            // 否则会拿远端路径在本机起一个 pi 进程（评审第 3 轮 #1）。
            void runtimes
              .ensure({
                workspace,
                host: runtimes.runtimes.find((item) => item.id === runtimes.activeId)?.host,
                freshKey: `${Date.now()}-${newSessionSeqRef.current}`,
              })
              .finally(() => {
                newSessionRef.current = false;
              });
          }
          return;
        case "renameSession":
          // `/name <名称>`：打开重命名对话框并预填参数；`/name` 无参数沿用当前名称。
          setRenameSeed(argument?.trim() ? argument.trim() : null);
          setRenaming(true);
          return;
        default: {
          const exhaustive: never = id;
          void exhaustive;
        }
      }
    },
    // `bash` 必须在依赖里：重载 / 信任要判断「`!command` 正在跑」，漏了它判定会过期。
    [bash, chat.streaming, controller, copyLastReply, openCompact, runtimes, showNotice, t, workspace],
  );

  /**
   * 新建工作区：校验/创建目录 → 切过去 → 在它里面开新会话。
   *
   * 「换工作区」必然是新的 pi 子进程（cwd 在启动时确定，§7.10），
   * 因此这里直接 ensure：成功后对话框关闭，失败就地显示原因。
   * 目标主机可以是本机（undefined）或已导入的远程主机（字符串，§4.2）。
   *
   * @param path 用户输入或选择的目录（远端为远端 POSIX 路径）。
   * @param host 远程主机别名；省略表示本机。
   * @returns 成功 / 失败原因。
   */
  const createWorkspace = useCallback(
    async (path: string, host?: string): Promise<CreateWorkspaceResult> => {
      if (host) {
        try {
          // 远端没有本机目录选择器：由主进程 `ssh mkdir -p` + `pwd -P` 规范化路径，
          // 避免 `~/proj` 与绝对路径被算成两个运行时键（§7.12）。
          const prepared = await window.piApi.sshPrepareWorkspace(host, path, true);
          if (!prepared.ok) return { ok: false, error: prepared.error };
          const result = await runtimes.ensure({
            host,
            workspace: prepared.path,
            createDirectory: false,
            freshKey: String(Date.now()),
          });
          return result.ok ? { ok: true } : { ok: false, error: result.error };
        } catch (cause) {
          return { ok: false, error: readableIpcError(cause) };
        }
      }
      // 路径校验只在主进程做一次（`prepareWorkspace`：绝对路径 / 可创建 / 可写，
      // 并支持 `~/` 展开）；`ensure` 把失败原因带回来，直接显示在对话框里。
      const result = await runtimes.ensure({ workspace: path });
      return result.ok ? { ok: true } : { ok: false, error: result.error };
    },
    [runtimes],
  );

  /**
   * 打开（或切到）某个历史会话。
   *
   * 多运行时下这一步是「确保该会话有进程」：已经在跑就复用，否则按它的 cwd
   * 新起一个 —— 因此不同 workspace 的会话可以同时运行（§7.12）。
   *
   * @param path 会话文件路径。
   */
  /**
   * 远程主机会话：按主机懒加载（§4.2）。
   *
   * 用户导入的主机默认折叠，**展开分区时才发起 ssh 探测与列目录**。
   * 启动时对那些主机一台都不连接 —— ssh 配置里常有几十个 Host，
   * 全量探测会让首屏慢上好几秒。
   */
  const [remoteSessions, setRemoteSessions] = useState<
    Record<string, RemoteHostSessions | "loading">
  >({});

  /**
   * 所有已配置的远程主机键：~/.ssh/config 导入别名 + 应用内自定义主机。
   * 去重保持稳定顺序（自定义名称保存时已保证不与 ssh 别名冲突）。
   */
  const configuredRemoteHosts = useMemo(
    () => [
      ...new Set([
        ...(settings?.remote.hosts ?? []),
        ...(settings?.remote.customHosts ?? []).map((item) => item.name),
      ]),
    ],
    [settings?.remote.hosts, settings?.remote.customHosts],
  );

  /** 连接状态提示（主区顶部中间，§4.2）；`loading` 不自动消失。 */
  const [connToast, setConnToast] = useState<ConnectionToastState | null>(null);
  const connToastTimer = useRef<number | null>(null);

  /**
   * 显示一条连接提示；`ok` / `error` 会在几秒后自动收起。
   *
   * @param next 提示内容；传 null 立即清除。
   */
  const showConnToast = useCallback((next: ConnectionToastState | null) => {
    if (connToastTimer.current !== null) {
      window.clearTimeout(connToastTimer.current);
      connToastTimer.current = null;
    }
    setConnToast(next);
    if (next && next.kind !== "loading") {
      connToastTimer.current = window.setTimeout(
        () => setConnToast(null),
        // 失败信息更值得多留一会儿：用户可能要照着它去修密钥 / 网络。
        next.kind === "error" ? 8000 : 2600,
      );
    }
  }, []);

  // 组件卸载时清掉定时器，避免对已卸载组件 setState。
  useEffect(() => () => {
    if (connToastTimer.current !== null) window.clearTimeout(connToastTimer.current);
  }, []);
  const loadingHosts = useRef<Set<string>>(new Set());
  /** 在飞期间收到的强制刷新请求：结束后补跑一次，否则会被静默丢弃（评审发现）。 */
  const pendingForce = useRef<Set<string>>(new Set());

  /**
   * 载入某台主机的会话列表（幂等、并发合并且带缓存）。
   *
   * @param host ssh 别名。
   * @param force 强制重拉（刷新按钮 / 重命名后 / 新会话落盘后）；会绕过成功缓存。
   * @param silent 不弹 toast（定时刷新用，否则每 30s 闪一次提示）。
   */
  const loadHostSessions = useCallback(
    async (host: string, force = false, silent = false, allowCache = false) => {
      if (loadingHosts.current.has(host)) {
        // 同一主机已有请求在飞：强制刷新不能丢，记下来等它结束再跑一轮。
        if (force) pendingForce.current.add(host);
        return;
      }
      const cached = remoteSessions[host];
      // 已有结果时默认不重拉（避免展开 / 折叠反复付 ssh 往返）；
      // `force` 必须**连成功缓存也绕过**，否则重命名后刷新、新会话落盘后的重扫、
      // 以及分区上的刷新按钮全都点了没反应（评审发现）。
      if (!force && cached !== undefined && cached !== "loading") return;
      loadingHosts.current.add(host);
      // 静默刷新不把已有列表打回 `loading`：否则侧栏会闪一下「正在读取会话…」。
      if (!silent) {
        setRemoteSessions((previous) => ({ ...previous, [host]: "loading" }));
        showConnToast({ kind: "loading", message: t("ssh.connecting", { host }) });
      }
      try {
        // `allowCache` 为真时允许主进程 TTL 命中（定时轮询）；
        // 否则（用户刷新 / 重命名 / 新会话落盘）强制重新扫描。
        const result = await window.piApi.sshSessions(host, force && !allowCache);
        setRemoteSessions((previous) => ({ ...previous, [host]: result }));
        if (!silent) {
          showConnToast(
            result.ok
              ? {
                  kind: "ok",
                  message: t("ssh.connected", { host, count: String(result.sessions.length) }),
                }
              : { kind: "error", message: `${host}: ${result.error ?? t("main.sshUnreachable")}` },
          );
        }
      } catch (error: unknown) {
        const message = error instanceof Error ? error.message : String(error);
        // 失败也要落到状态里：只弹 toast 会让该主机永久停在「正在读取会话…」。
        setRemoteSessions((previous) => ({
          ...previous,
          [host]: { host, ok: false, sessions: [], error: message },
        }));
        if (!silent) showConnToast({ kind: "error", message });
      } finally {
        loadingHosts.current.delete(host);
        if (pendingForce.current.delete(host)) void loadHostSessionsRef.current(host, true);
      }
    },
    [remoteSessions, showConnToast, t],
  );

  /**
   * 启动时（以及新增主机后）**主动连接所有已导入的主机**。
   *
   * 用户导入就意味着「我要用这台机器」，再要求展开才连接只是多一步等待；
   * 折叠状态因此只承担 UI 意义，不再决定是否联网。
   * 失败的主机保留错误、不自动重试（避免每次启动都卡在超时上），
   * 用户手动展开分区时可以按 `force` 重试（§4.2）。
   */
  /**
   * 批量连接已导入的主机：只发**一条**聚合提示。
   *
   * 逐台 `sshSessions` 各自弹 toast 会互相覆盖，用户只看到最后一台的名字；
   * 这里并发拉取后汇总成「N 台主机 / M 个会话」，有失败时再补一条错误。
   *
   * @param hosts 要连接的主机（已载入的会被跳过）。
   */
  const loadHostsBatch = useCallback(
    async (hosts: string[]) => {
      const pending = hosts.filter((host) => remoteSessions[host] === undefined);
      if (pending.length === 0) return;

      for (const host of pending) loadingHosts.current.add(host);
      setRemoteSessions((previous) => {
        const next = { ...previous };
        for (const host of pending) next[host] = "loading";
        return next;
      });
      showConnToast({
        kind: "loading",
        message:
          pending.length === 1
            ? t("ssh.connecting", { host: pending[0] as string })
            : t("ssh.connectingMany", { count: String(pending.length) }),
      });

      // 大量自定义主机时限制并发：同时只起 4 条 ssh，避免启动/导入瞬间拉起几十个子进程。
      const results: Array<{ host: string; result: RemoteHostSessions }> = [];
      let cursor = 0;
      const worker = async (): Promise<void> => {
        while (cursor < pending.length) {
          const index = cursor;
          cursor += 1;
          const host = pending[index] as string;
          try {
            const result = await window.piApi.sshSessions(host);
            results[index] = { host, result };
          } catch (error: unknown) {
            results[index] = {
              host,
              result: {
                host,
                ok: false,
                sessions: [],
                error: error instanceof Error ? error.message : String(error),
              },
            };
          }
        }
      };
      await Promise.all(
        Array.from({ length: Math.min(4, pending.length) }, () => worker()),
      );

      setRemoteSessions((previous) => {
        const next = { ...previous };
        for (const { host, result } of results) next[host] = result;
        return next;
      });
      for (const host of pending) {
        loadingHosts.current.delete(host);
        // 在飞期间收到的强制刷新（例如刚保存自定义主机触发的重试）不能丢：
        // 批量加载结束后补跑一次（与 loadHostSessions 的 pendingForce 同一语义）。
        if (pendingForce.current.delete(host)) void loadHostSessions(host, true);
      }

      const ok = results.filter((item) => item.result.ok);
      const failed = results.length - ok.length;
      if (failed > 0) {
        const first = results.find((item) => !item.result.ok);
        showConnToast({
          kind: "error",
          message: `${t("ssh.partialFailure", { failed: String(failed) })} — ${
            first?.host ?? ""
          }: ${first?.result.error ?? t("main.sshUnreachable")}`,
        });
        return;
      }
      const sessions = ok.reduce((sum, item) => sum + item.result.sessions.length, 0);
      showConnToast({
        kind: "ok",
        message:
          ok.length === 1
            ? t("ssh.connected", { host: ok[0]?.host ?? "", count: String(sessions) })
            : t("ssh.connectedMany", { count: String(ok.length), sessions: String(sessions) }),
      });
    },
    [remoteSessions, showConnToast, t, loadHostSessions],
  );

  useEffect(() => {
    if (!settings) return;
    void loadHostsBatch(configuredRemoteHosts);
  }, [loadHostsBatch, settings, configuredRemoteHosts]);

  /**
   * 远程运行时换了会话文件（新建会话落盘、fork / clone）时，刷新该主机列表。
   *
   * 远程没有文件监听，不补这一步的话新会话永远不出现在侧栏。
   */
  /**
   * `host|sessionFile` 的稳定签名：远程运行时换了会话（新建落盘 / fork / clone）就要重扫。
   *
   * 用 `useRef` 拿最新的 loader，effect 只依赖签名 —— 否则 loader 的引用每次
   * 跟随 `remoteSessions` 变化，effect 会自我触发，形成持续的 ssh 请求循环（评审发现）。
   */
  /**
   * 远端「该重扫了」的签名：主机 + 会话文件 + **是否在忙**。
   *
   * 为什么要带 `busy`：新会话是在**第一次生成时**才落盘，而 `agent_start` 那一刻
   * 文件往往还没写出来 —— 只按 `sessionFile` 变化触发，会在文件存在之前扫一次，
   * 于是「聊完一整轮侧栏里还是没有这条会话」（实测缺陷）。
   * 加上 `busy` 后，回合结束（`busy: true → false`）会再扫一次，文件这时一定已落盘。
   */
  const remoteRefreshSignature = runtimes.runtimes
    .filter((item) => item.host)
    .map((item) => `${item.host}\u0000${item.sessionFile ?? ""}\u0000${item.busy ? 1 : 0}`)
    .join("\u0001");

  const loadHostSessionsRef = useRef(loadHostSessions);
  loadHostSessionsRef.current = loadHostSessions;

  useEffect(() => {
    if (remoteRefreshSignature === "") return;
    // 签名是 `host\u0000path\u0000busy`：主机名不含这些分隔符，切分安全。
    const timers: number[] = [];
    for (const entry of remoteRefreshSignature.split("\u0001")) {
      const [host, , busy] = entry.split("\u0000");
      if (host === undefined || host === "" || busy !== "0") continue;
      // 回合结束 ≠ 文件已落盘：Pi 可能还在 flush。等 1.2s 再扫，
      // 否则会「聊完一轮侧栏里仍然没有这条会话」（实测缺陷）。
      timers.push(
        window.setTimeout(() => {
          void loadHostSessionsRef.current(host, true);
        }, 1200),
      );
    }
    return () => {
      for (const timer of timers) window.clearTimeout(timer);
    };
  }, [remoteRefreshSignature]);

  /**
   * 兜底：活动远端会话的 `sessionFile` 不在已缓存的列表里时，补一次强制刷新。
   *
   * `busy` 变化触发的那次刷新可能仍然早于文件落盘；这里按 `host:sessionFile`
   * 去重（每个会话只补一次），避免变成轮询。
   */
  const missingSessionRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    const info = runtimes.runtimes.find((item) => item.id === runtimes.activeId);
    if (!info?.host || !info.sessionFile) return;
    const entry = remoteSessions[info.host];
    if (entry === undefined || entry === "loading") return;
    if (entry.sessions.some((session) => session.path === info.sessionFile)) return;
    const key = `${info.host}:${info.sessionFile}`;
    if (missingSessionRef.current.has(key)) return;
    missingSessionRef.current.add(key);
    void loadHostSessionsRef.current(info.host, true);
  }, [remoteSessions, runtimes.activeId, runtimes.runtimes]);

  /**
   * 远程会话列表定时刷新（§4.2）。
   *
   * 远端没有可用的文件监控（要么另起一条 ssh 长连接，要么轮询），这里用轮询：
   * 30s 一次、串行覆盖所有已导入主机，静默（不弹 toast）；页面不可见时跳过，
   * 避免用户切到别的应用后还在后台反复连 ssh。
   */
  useEffect(() => {
    const hosts = configuredRemoteHosts;
    if (hosts.length === 0) return;
    const POLL_MS = 30_000;
    // 大量主机时把各自的首轮错开在整个 30s 周期里（按主机分组轮询），避免 N 台同时起 ssh。
    const staggerMs = computePollStaggerMs(hosts.length, POLL_MS);
    const cleanups: Array<() => void> = [];
    hosts.forEach((host, index) => {
      let intervalId: number | undefined;
      const run = (): void => {
        if (document.hidden) return;
        // 轮询不 force：允许主进程 10s TTL 命中，否则每 30s 仍要全量 ssh 扫描。
        // 渲染层自己的成功缓存仍要绕过（否则永远不更新），由 silent=true 区分提示。
        void loadHostSessionsRef.current(host, true, true, true);
      };
      const timeoutId = window.setTimeout(() => {
        run();
        intervalId = window.setInterval(run, POLL_MS);
      }, index * staggerMs);
      cleanups.push(() => {
        window.clearTimeout(timeoutId);
        if (intervalId !== undefined) window.clearInterval(intervalId);
      });
    });
    return () => {
      for (const cleanup of cleanups) cleanup();
    };
  }, [configuredRemoteHosts]);

  /** 「导入远程主机」对话框：读取全部 ssh 主机，由用户勾选。 */
  const [hostsDialogOpen, setHostsDialogOpen] = useState(false);
  const [allHosts, setAllHosts] = useState<string[] | null>(null);
  const [hostsError, setHostsError] = useState<string | null>(null);

  useEffect(() => {
    if (!hostsDialogOpen || allHosts !== null) return;
    let cancelled = false;
    void window.piApi
      .sshHosts()
      .then((hosts) => {
        if (!cancelled) setAllHosts(hosts);
      })
      .catch((error: unknown) => {
        if (!cancelled) setHostsError(error instanceof Error ? error.message : String(error));
      });
    return () => {
      cancelled = true;
    };
  }, [allHosts, hostsDialogOpen]);

  /**
   * 保存主机选择：写配置（`remote.hosts`），并丢掉被移除主机的会话缓存。
   *
   * @param hosts 新的主机列表。
   */
  const saveHosts = useCallback(
    async (hosts: string[]) => {
      const customNames = new Set((settings?.remote.customHosts ?? []).map((item) => item.name));
      await update({ remote: { hosts } });
      setRemoteSessions((previous) =>
        Object.fromEntries(
          Object.entries(previous).filter(
            ([host]) => hosts.includes(host) || customNames.has(host),
          ),
        ),
      );
    },
    [update, settings?.remote.customHosts],
  );

  /**
   * 侧栏视图模型：只包含用户导入的主机，未载入的标记为 loading。
   */
  const remoteSummaries = useMemo(
    () =>
      configuredRemoteHosts.map((host) => {
        const entry = remoteSessions[host];
        if (entry === undefined || entry === "loading") return { host, loading: true };
        return { host, sessions: entry.sessions, ok: entry.ok, error: entry.error };
      }),
    [remoteSessions, configuredRemoteHosts],
  );

  /**
   * 欢迎页模型：本机 + 已导入远程主机的最近工作区、全局上次会话与多机标记。
   *
   * 复合键必须带主机（同一路径在不同机器上是两个工作区），排序与截断都收在
   * 纯函数里以便单测（`lib/welcome.ts`）。
   */
  const welcomeModel = useMemo(
    () =>
      buildWelcomeWorkspaces({
        localSessions: welcomeSessions,
        remoteHosts: remoteSummaries,
        homeDir: health?.homeDir,
      }),
    [welcomeSessions, remoteSummaries, health?.homeDir],
  );
  const lastSession = welcomeModel.latest;
  // 欢迎页的所有历史来源（本机会话扫描 / 配置读取 / 已导入远程主机连接）都落定之前，
  // 不能把「暂时只有本机结果」当成全局最近会话，也不能断言「还没有历史会话」（§7.10.1）。
  const welcomeLoading =
    welcomeSessionsLoading || !settings || remoteSummaries.some((item) => item.loading === true);

  /**
   * 重命名当前会话；成功且是远程会话时刷新该主机的列表。
   *
   * 远程列表来自 `sshSessions` 的快照，不刷新就会一直显示旧名字。
   */
  const renameSession = useCallback(
    async (name: string): Promise<boolean> => {
      const ok = await controller.renameSession(name);
      const host = runtimes.runtimes.find((item) => item.id === runtimes.activeId)?.host;
      if (ok && host) void loadHostSessions(host, true);
      return ok;
    },
    [controller, loadHostSessions, runtimes.activeId, runtimes.runtimes],
  );

  /** 远程新建工作区对话框的目标主机（null = 关闭，§4.2）。 */
  const [remoteDialog, setRemoteDialog] = useState<{ host: string; initialPath: string } | null>(
    null,
  );

  /**
   * 在远程主机上准备目录并开一个新会话。
   *
   * 目录由主进程 `ssh mkdir -p` 创建、`pwd -P` 规范化（远端没有目录选择器）；
   * 规范化很重要：`~/proj` 与 `/home/u/proj` 会被算成两个运行时键（§7.12）。
   *
   * @param host ssh 别名。
   * @param path 用户输入的远端路径。
   * @returns 失败时的可读原因；成功返回 null（对话框自行关闭）。
   */
  const createRemoteWorkspace = useCallback(
    async (host: string, path: string): Promise<string | null> => {
      const prepared = await window.piApi.sshPrepareWorkspace(host, path, true);
      if (!prepared.ok) return prepared.error;
      const result = await runtimes.ensure({
        host,
        workspace: prepared.path,
        // 目录刚由主进程建好，这里不再要求创建（远端路径不做本机校验）。
        createDirectory: false,
        freshKey: String(Date.now()),
      });
      return result.ok ? null : result.error;
    },
    [runtimes],
  );

  /**
   * 打开一条远程会话。
   *
   * 与 `openSession` 的唯一区别是带上 `host`：主进程据此走 `ssh <host> …`（§4.2），
   * 并且不做本机的路径校验与建目录（远端目录由远端决定）。
   *
   * @param host ssh 别名。
   * @param path 远端会话文件的绝对路径。
   */
  const openRemoteSession = useCallback(
    async (host: string, path: string) => {
      const entry = remoteSessions[host];
      if (entry === undefined || entry === "loading") {
        // 列表正在刷新（例如刚重命名）：不是连接故障，别误导用户去查网络。
        setActionError(t("main.remoteSessionNotLoaded", { host }));
        return;
      }
      const target = entry.sessions.find((item) => item.path === path);
      if (!target) {
        setActionError(t("main.remoteSessionGone"));
        return;
      }
      if (!target.cwd) {
        // 会话文件 header 损坏 / 缺 cwd：远端无从决定工作目录，只能换一条会话。
        setActionError(t("main.remoteSessionNoCwd"));
        return;
      }
      const workspace = target.cwd;
      const result = await runtimes.ensure({
        host,
        workspace,
        sessionFile: path,
        createDirectory: false,
      });
      if (!result.ok) setActionError(result.error);
    },
    [remoteSessions, runtimes, t],
  );

  const openSession = useCallback(
    async (path: string) => {
      const target = controller.sessions.find((item) => item.path === path);
      const targetWorkspace = target?.cwd ?? workspace ?? health?.cwd;
      if (!targetWorkspace) return;
      await runtimes.ensure({
        workspace: targetWorkspace,
        sessionFile: path,
        // 会话的 cwd 被删掉时给可读错误，而不是在空目录里重新开会话。
        createDirectory: false,
      });
    },
    [controller.sessions, health?.cwd, runtimes, workspace],
  );

  /**
   * 结束某个会话的运行（先确认）。
   *
   * 每个会话一个 pi 子进程（§7.12），关掉标签不会自动释放，因此给一个显式入口。
   *
   * @param path 会话文件路径。
   */
  const closeRuntime = useCallback(
    async (path: string) => {
      const name = baseName(path);
      const target = runtimes.runtimes.find(
        (item) => item.sessionFile && baseName(item.sessionFile) === name,
      );
      setClosingSession(null);
      if (target) await runtimes.dispose(target.id);
    },
    [runtimes],
  );

  /**
   * 载入欢迎页上的一条会话（主入口「继续上次会话」或工作区卡片）。
   *
   * 会话所在目录**不创建**：目录被删掉时应给可读错误，而不是在原地
   * 新建一个空目录、把 agent 的操作范围换到别处（§7.10）。
   * 远程会话必须带上 host，否则主进程会拿远端路径在本机起一个 pi 进程（§7.14）。
   *
   * @param target 会话引用（含主机归属）；undefined 时什么都不做。
   */
  const loadWelcomeSession = useCallback(
    async (target: WelcomeSessionRef | undefined): Promise<void> => {
      if (!target) return;
      setWelcomeError(null);
      const result = await runtimes.ensure({
        workspace: target.session.cwd,
        host: target.host,
        sessionFile: target.session.path,
        createDirectory: false,
      });
      if (!result.ok) setWelcomeError(result.error);
    },
    [runtimes],
  );

  /**
   * 载入上次会话（欢迎页主入口）。
   */
  const loadLastSession = useCallback(
    () => loadWelcomeSession(lastSession),
    [lastSession, loadWelcomeSession],
  );

  // 启动中：给出明确反馈，避免用户误以为界面卡死。
  // 注意顶行仍然渲染，保证窗口可拖拽、可关闭（§7.5）。
  if (booting) {
    return (
      <div className="flex h-full flex-col bg-background text-foreground">
        <MainHeader
          view="chat"
          sidebarCollapsed={false}
          hasLeftColumn={false}
          hasWorkspace={false}
          onToggleSidebar={() => undefined}
          onOpenSettings={() => undefined}
          onBackToChat={() => undefined}
          onInspectPrompt={() => undefined}
          onOpenTerminal={() => undefined}
          onOpenFolder={() => undefined}
        />
        <div className="flex flex-1 items-center justify-center">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <span className="size-1.5 animate-pulse-dot rounded-full bg-foreground" />
            {t("boot.connecting")}
          </div>
        </div>
      </div>
    );
  }

  // 预检失败：不展示聊天界面，因为没有可用的后端。
  // **但设置页必须能进**：用户就是在这里修 `pi` 路径 / 会话目录的 ——
  // 把它一起挡住会让「找不到 pi」变成死局（用户实测：设置页打不开）。
  if (health && !health.ok) {
    return (
      <div className="flex h-full bg-background text-foreground">
        {view === "settings" ? (
          <SettingsNav
            platform={windowState?.platform}
            active={settingsSection}
            onChange={setSettingsSection}
          />
        ) : null}
        <div className="flex min-h-0 flex-1 flex-col">
          <MainHeader
            view={view}
            sidebarCollapsed={view !== "settings"}
            hasLeftColumn={view === "settings"}
            hasWorkspace={false}
            onToggleSidebar={() => setView(view === "settings" ? "chat" : "settings")}
            onOpenSettings={() => setView("settings")}
            onBackToChat={() => setView("chat")}
            onInspectPrompt={() => undefined}
            onOpenTerminal={() => undefined}
            onOpenFolder={() => undefined}
          />
          <div className="flex min-h-0 flex-1 flex-col">
            {view === "settings" ? (
              <Suspense fallback={null}>
                <SettingsView
                  section={settingsSection}
                  models={controller.models}
                  thinkingLevels={controller.thinkingLevels}
                  session={session}
                  remoteHosts={remoteSummaries}
                  onManageRemoteHosts={() => setHostsDialogOpen(true)}
                  onRetryRemote={(host) => void loadHostSessions(host, true)}
                  onRestartPi={restartPi}
                />
              </Suspense>
            ) : (
              <HealthError message={health.message} sessionDir={health.sessionDir} />
            )}
          </div>
        </div>
      </div>
    );
  }

  /**
   * 把 chat-state 中的错误转成可展示文案。
   *
   * 归并器只放稳定标识（`error.*`）或后端原始错误，因此这里区分两类：
   * 有对应文案键的走字典，其余原样显示（多为主进程/提供方的原文）。
   */
  const translateError = (value: string): string => {
    // 「会话太短，没什么可压缩」是正常结果，不该按故障文案展示。
    if (/nothing to compact|session too small/i.test(value)) return t("error.nothingToCompact");
    return value.startsWith("error.") ? t(value as Parameters<typeof t>[0]) : value;
  };

  const errorBanner =
    status.phase === "error"
      ? status.message
      : chat.lastError
        ? translateError(chat.lastError)
        : settingsError
          ? settingsError
          : runtimesError && !showWelcome
            ? runtimesError
            : actionError
            ? actionError
            : status.phase === "exited"
              ? t("error.exitedBanner")
              : null;

  /**
   * 空会话：没有任何消息、不在流式中，**也没有任何临时卡片**。
   *
   * 后三个条件是评审补的：空会话里同样可能出现自动重试卡片、压缩卡片、
   * `!command` 执行卡片（§7.9.1 / §7.13），那些时刻必须让 `ChatView` 正常渲染，
   * 否则「第一轮就失败」时界面完全没有反馈。
   */
  const emptyChat =
    !showWelcome &&
    chat.entries.length === 0 &&
    !chat.streaming &&
    chat.retry === null &&
    !chat.compacting &&
    visibleBash === null;

  /**
   * 空会话居中布局是否生效。
   *
   * 有扩展提问抽屉或 setWidget 时不居中：880×600 + 抽屉下限 150 + 两 widget
   * 会把整组内容顶出窗口，且没有滚动兜底（§7.11）。
   */
  const centeredEmpty =
    emptyChat &&
    !extUi.drawer &&
    extUi.widget.above.length === 0 &&
    extUi.widget.below.length === 0;

  /** 空态说明里的 workspace 短名（取路径末段，不引入额外依赖）。 */
  const workspaceBase = workspace ? (workspace.split(/[\\/]/).filter(Boolean).pop() ?? "") : "";

  return (
    // 根容器是**两列**（AGENTS.md §7.1）：左栏 canvas 灰、主区 background 白，
    // 两列都贯穿窗口顶部到底部，分界只靠底色。
    <div className="flex h-full bg-canvas text-foreground">
      {/* 左栏：设置页换成分类导航，其余情况是侧栏（§7.6）。
          欢迎页不渲染（§7.10.1）；对话态折叠时用宽度过渡收起到 0（§7.2.1）。 */}
      {showWelcome ? null : view === "settings" ? (
        <SettingsNav platform={platform} active={settingsSection} onChange={setSettingsSection} />
      ) : (
        <div
          ref={setSidebarRef}
          className={cn(
            // `flex` 必须写：只加宽度过渡会让 `<aside>` 退回内容高度，
            // 侧栏底部的状态卡就会被顶到列表下面（实图碰到过）。
            // `flex-col` 必须有：状态卡现在是侧栏的**兄弟节点**（同在左栏外层），
            // 少了它两者会左右并排（性能评审 #6 的修复）。
            "flex shrink-0 flex-col overflow-hidden transition-[width] duration-200 ease-out",
            sidebarCollapsed ? "w-0" : "w-60",
          )}
          aria-hidden={sidebarCollapsed}
        >
        <Sidebar
            sessions={controller.sessions}
            session={session}
            workspace={workspace}
            homeDir={health?.homeDir}
            onNewWorkspace={() => setNewWorkspaceOpen(true)}
            onSwitch={openSession}
            remoteHosts={remoteSummaries}
            activeRuntime={activeRuntime}
            runtimes={runtimes.runtimes}
            sidebarCollapsed={sidebarCollapsed}
            revealRequest={sidebarReveal}
            onExpandMachine={(host, force) => void loadHostSessions(host, force)}
            onChooseHosts={() => setHostsDialogOpen(true)}
            onRefreshMachine={(host) => void loadHostSessions(host, true)}
            onSwitchRemote={openRemoteSession}
            onNewRemoteWorkspace={(host, initialPath) => {
              // 预填：显式传入的路径（组标题的 +）优先，否则该主机最近用过的 workspace。
              const entry = remoteSessions[host];
              const latest = [
                ...(entry !== undefined && entry !== "loading" ? entry.sessions : []),
              ].sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""))[0];
              setRemoteDialog({ host, initialPath: initialPath ?? latest?.cwd ?? "~" });
            }}
            onRename={renameSession}
            onNewInWorkspace={async (path) => {
              if (newSessionRef.current) return;
              newSessionRef.current = true;
              try {
                newSessionSeqRef.current += 1;
                // 历史工作区可能已被删除/改名：不重建目录，失败走错误横幅（§7.10）。
                // `freshKey` 保证「再开一个新会话」不会复用还没落盘的那个运行时。
                const result = await runtimes.ensure({
                  workspace: path,
                  createDirectory: false,
                  freshKey: `${Date.now()}-${newSessionSeqRef.current}`,
                });
                if (!result.ok) setActionError(result.error);
              } finally {
                newSessionRef.current = false;
              }
            }}
            running={runningSessions}
            onCloseRuntime={(path) => setClosingSession(path)}
            busy={switching}
            platform={platform}
          />
          {/* 状态卡与侧栏**平级**（都在左栏外层）：放在 Sidebar 内部会让它每帧
              新建的元素通过 props 击穿 memo（性能评审 #6）。 */}
          <StatusCard
            stats={controller.stats}
            status={status}
            streaming={chat.streaming}
            compacting={chat.compacting}
            tokensPerSecond={controller.tokensPerSecond}
            entries={chat.entries}
            extensionStatuses={extUi.statuses}
          />
        </div>
      )}

        {/* 内容列：顶行 + （对话 | 设置）两选一。 */}
        <div className="flex min-w-0 flex-1 flex-col bg-background">
          {/* 主区顶行：左侧只放收起/展开，右侧四个工具图标（§7.5）。
              欢迎页**不画分割线，只保留设置入口与窗口按钮**（§7.10.1）：
              没有运行时可操作，但设置页是改后端路径 / 主题 / 语言的唯一入口。 */}
          {showWelcome ? (
            // 欢迎页：无分割线，只保留设置入口与窗口按钮（Windows/Linux 无边框窗口
            // 没有系统按钮，缺了就无法最小化/关闭 —— 评审发现的硬伤）。
            <MainHeader
              minimal
              view="chat"
              hasLeftColumn={false}
              sidebarCollapsed={false}
              hasWorkspace={false}
              onToggleSidebar={() => undefined}
              onOpenSettings={() => setView("settings")}
              onBackToChat={() => setView("chat")}
              onInspectPrompt={() => undefined}
              onOpenTerminal={() => undefined}
              onOpenFolder={() => undefined}
            />
          ) : (
            <MainHeader
            remote={Boolean(runtimes.runtimes.find((item) => item.id === runtimes.activeId)?.host)}
            view={view}
            borderless={showTabs}
            sidebarCollapsed={sidebarCollapsed}
            hasLeftColumn={view === "settings" || !sidebarCollapsed}
            hasWorkspace={!showWelcome && Boolean(workspace)}
            onToggleSidebar={() => setSidebarCollapsed((value) => !value)}
            onOpenSettings={() => setView("settings")}
            onBackToChat={() => setView("chat")}
            onInspectPrompt={() => setPromptOpen(true)}
            onOpenTerminal={() => void openTerminal()}
            onOpenFolder={() => void openFolder()}
          />
          )}

        {/* 会话 tab 栏（§7.16）：仅 chat 态且打开 tab ≥ 2 时显示，位于顶行与 main 之间，
            与顶行共用一条底部分割线（MainHeader borderless + SessionTabs 底部线）；
            设置页打开时随下方 main 一起隐藏（不渲染）但状态保留。 */}
        {showTabs ? (
          <SessionTabs
            tabs={sessionTabs.tabs}
            activeTabId={sessionTabs.activeTabId}
            openingTabId={sessionTabs.openingTabId}
            runtimes={runtimes.runtimes}
            localSessions={controller.sessions}
            remoteHosts={remoteSummaries}
            homeDir={health?.homeDir}
            multiMachine={remoteSummaries.length > 0}
            onActivate={(tabId) => void sessionTabs.activateTab(tabId)}
            onClose={handleCloseTab}
          />
        ) : null}

        <main
          className={cn("relative flex min-h-0 flex-1 flex-col", view === "settings" && "hidden")}
        >
          <ConnectionToast toast={connToast} />
          {errorBanner ? (
            <div
              className={cn(
                "flex items-start gap-2 border-b border-destructive/30 bg-destructive/5",
                "px-4 py-2 text-xs text-destructive selectable",
              )}
            >
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
              <span className="min-w-0 flex-1 whitespace-pre-wrap break-words">{errorBanner}</span>
              <button
                type="button"
                onClick={() => {
                  // 横幅可能来自聊天错误、传输状态、写配置或快捷动作，统一清掉。
                  setActionError(null);
                  clearSettingsError();
                  clearRuntimesError();
                  controller.clearError();
                }}
                className="shrink-0 rounded p-0.5 transition-colors hover:bg-destructive/10"
                aria-label={t("error.close")}
              >
                <X className="size-3.5" />
              </button>
            </div>
          ) : null}

          {/* 成功提示：右上角浮层，不占横幅位置（否则旧错误会把它遮住）。 */}
          {notice ? (
            <div
              key={notice.seq}
              className={cn(
                "pointer-events-none fixed right-4 top-12 z-40 flex w-72 items-start gap-2",
                "rounded-lg border border-border bg-card px-3 py-2 text-xs text-foreground shadow-lg",
              )}
              role="status"
              aria-live="polite"
              data-app-notice=""
            >
              <Check className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
              {/* 超长路径（无空格）会撑成十几行：最多三行，超出省略。 */}
              <span
                className="selectable line-clamp-3 min-w-0 flex-1 whitespace-pre-wrap break-all"
                title={notice.text}
              >
                {notice.text}
              </span>
            </div>
          ) : null}

          {showWelcome ? (
            <WelcomeView
              lastSession={lastSession}
              workspaces={welcomeModel.workspaces}
              totalWorkspaces={welcomeModel.totalWorkspaces}
              multiMachine={welcomeModel.multiMachine}
              remoteHosts={remoteSummaries}
              sessionsError={welcomeSessionsError}
              sessionsLoading={welcomeLoading}
              homeDir={health?.homeDir}
              busy={switching}
              error={welcomeError}
              onLoadLast={() => void loadLastSession()}
              onLoadSession={(target) => void loadWelcomeSession(target)}
              onNewWorkspace={() => setNewWorkspaceOpen(true)}
              onRetryRemote={(host) => void loadHostSessions(host, true)}
              footer={
                health?.version
                  ? `pi ${health.version} · ${health.sessionDir}`
                  : health?.sessionDir
              }
            />
          ) : (
            /* 对话区与输入区作为一个整体参与三元表达式，避免多根节点。
               切换会话时**不整块替换**成占位：那样窗口会闪一下（实测），
               改为在顶部挂一条轻提示，现有内容保持可见。
               空会话时把整块垂直居中：输入框在上手位置而不是贴在窗口底（§7.1.1）。 */
            <div
              id="session-tabpanel"
              role="tabpanel"
              aria-labelledby={
                sessionTabs.activeTabId ? `session-tab-${sessionTabs.activeTabId}` : undefined
              }
              className="relative flex min-h-0 flex-1 flex-col"
            >
              {switching ? (
                <div className="pointer-events-none absolute left-1/2 top-2 z-10 -translate-x-1/2">
                  <span className="flex items-center gap-1.5 rounded-full border border-border bg-card/95 px-2.5 py-1 text-2xs text-muted-foreground shadow-sm">
                    <span className="size-1.5 animate-pulse-dot rounded-full bg-foreground" />
                    {/* 这句同时覆盖「切会话」与「切项目」：两者都是 ensure + 载入，
                        原先写「正在切换项目…」在点会话时读起来不对。 */}
                    {t("chat.loadingSession")}
                  </span>
                </div>
              ) : null}

              {/* 空会话：标题 + 一行说明居中显示，与居中的输入框成一组。
                  有消息后立刻让位给消息流；底部弹簧（`flex-grow: 1 → 0`）负责
                  把输入框从居中位置平滑过渡到底部停靠（220ms，§7.1.1、§7.2.1）。
                  有抽屉 / widget 时不居中，保持旧布局避免小窗口溢出（§7.11）。 */}
              {emptyChat ? (
                centeredEmpty ? (
                  <div className="flex min-h-0 flex-1 flex-col justify-end px-6 pb-6 text-center">
                    <div>
                      <h2 className="t-display text-base">{t("chat.newSessionTitle")}</h2>
                      <p className="mt-1.5 text-2xs text-muted-foreground">
                        {workspaceBase ? `${workspaceBase} · ` : ""}
                        {t("chat.newSessionHint")}
                      </p>
                    </div>
                  </div>
                ) : (
                  // 有抽屉 / widget 时不居中：标题块用 flex-1 + 底部对齐，
                  // 空间由标题上方让出，抽屉与输入框仍贴窗口底部（M109）。
                  <div className="flex min-h-0 flex-1 flex-col justify-end pb-6 text-center">
                    <div>
                      <h2 className="t-display text-base">{t("chat.newSessionTitle")}</h2>
                      <p className="mt-1.5 text-2xs text-muted-foreground">
                        {workspaceBase ? `${workspaceBase} · ` : ""}
                        {t("chat.newSessionHint")}
                      </p>
                    </div>
                  </div>
                )
              ) : (
                <div className="flex min-h-0 flex-1 flex-col">
                  <ChatView
                    entries={chat.entries}
                    compacting={chat.compacting}
                    loading={controller.loadingSession}
                    bashLive={controller.bashLive}
                    getToolRun={controller.getToolRun}
                    session={session}
                    workspace={workspace}
                    streaming={chat.streaming}
                    retry={chat.retry}
                    bash={visibleBash}
                    onAbortBash={() => void controller.abortBash()}
                    onDismissBash={() => {
                      if (activeRuntimeId !== "") setBashFor(activeRuntimeId, null);
                    }}
                    onCancelRetry={() => {
                      // 卡片会立即卸载：先把焦点还给输入框，避免焦点掉到 body 上
                      // （仓库里所有「操作后消失」的控件都做这件事）。
                      document.querySelector<HTMLTextAreaElement>("textarea")?.focus();
                      void controller.abortRetry();
                    }}
                    compact={Boolean(extUi.drawer)}
                  />
                </div>
              )}

              {/* 输入框上方一行：左侧工作状态，右侧当前 Git 分支胶囊（§7.1）。
                  外层刻意套用与 Composer 完全相同的 `px-6` + `max-w-[46rem]`，
                  否则进度环的左边缘会比输入框偏几像素（用户实测发现）。 */}
              <div className="px-6">
                <div className="mx-auto flex w-full max-w-[46rem] items-end gap-3">
                  <WorkIndicator active={chat.streaming || chat.compacting} />
                  {visibleGitBranch ? (
                    <div className="flex min-w-0 flex-1 justify-end pb-1.5">
                      <GitBranchBadge branch={visibleGitBranch} />
                    </div>
                  ) : null}
                </div>
              </div>

              {/* 扩展用 setWidget 投放的文本块：`aboveEditor` 在输入框上方，`belowEditor` 在下方
                  （协议里两种位置语义不同，不能都堆在上面）。两块都可压缩：窗口矮时先让位。 */}
              <div className="flex min-h-0 px-6">
                <ExtensionUiWidget
                  lines={extUi.widget.above}
                  placement="above"
                  label={t("extUi.widgetLabel")}
                  compact={Boolean(extUi.drawer)}
                />
              </div>

              {/* 扩展提问抽屉：紧贴输入框上方展开，不遮挡对话（§7.11）。
                  这里**不写 shrink-0**：窗口矮 + 选项多时抽屉的题干区要让位并内部滚动，
                  否则它会把下面的输入框顶出窗口（实测 880×600 时溢出 160px；M109 交互区兜底滚动）。 */}
              {extUi.drawer ? (
                // 外层用 `flex`（行方向）：抽屉作为子项会被拉伸到「被压缩后的高度」，
                // 内部再按需滚动。只写 min-h-0 的话抽屉仍按内容撑高，会盖住输入框（实测）。
                <div className="flex min-h-0 px-6">
                  <Suspense fallback={null}><ExtensionUiDrawer controller={extUi} /></Suspense>
                </div>
              ) : null}

              <Composer
                onSend={sendMessage}
                onSteer={sendSteer}
                onFollowUp={sendFollowUp}
                onClearQueue={controller.clearQueue}
                onStop={controller.stop}
                streaming={chat.streaming}
                queue={chat.queue}
                streamingMode={settings?.interaction.streamingSendMode ?? "steer"}
                onStreamingModeChange={(mode) =>
                  void update({ interaction: { streamingSendMode: mode } })
                }
                sendKey={settings?.interaction.sendKey ?? "enter"}
                escStops={settings?.interaction.escStops ?? true}
                prefill={composerPrefill}
                commands={controller.commands}
                files={controller.files}
                onRefreshFiles={refreshComposerFiles}
                onAppAction={runAppAction}
                history={promptHistory}
                dense={Boolean(extUi.drawer)}
                // 没有任何运行中的会话（例如刚「结束运行」了最后一个）：
                // 发送没有可路由的 runtimeId，只能禁用并说明原因。
                disabled={runtimes.activeId === null || switching}
                terminalOpen={terminalOpen}
                terminalAvailable={!showWelcome && runtimes.activeId !== null && Boolean(workspace)}
                tabsVisible={tabsVisible}
                onToggleTerminal={toggleEmbeddedTerminal}
                onNotice={showNotice}
                toolbar={
                  <ComposerSelectors
                    models={controller.models}
                    thinkingLevels={controller.thinkingLevels}
                    session={session}
                    onSelectModel={controller.setModel}
                    onSelectThinking={controller.setThinkingLevel}
                  />
                }
              />

              {/* `setWidget` 的 `belowEditor`：输入框正下方，与上方那块分开渲染。
                  `pb-1.5` 是给窗口底部留的呼吸位，否则文本块会贴着边。 */}
              <div className="flex min-h-0 px-6 pb-1.5">
                <ExtensionUiWidget
                  lines={extUi.widget.below}
                  placement="below"
                  label={t("extUi.widgetLabel")}
                  compact={Boolean(extUi.drawer)}
                />
              </div>

              {/* 空态弹簧：与上方 `flex-1` 平分剩余高度，使标题 + 输入框整组居中；
                  首条消息发出后 `flex-grow: 1 → 0` 过渡 220ms，输入框顺势落到底部。
                  抽屉 / widget 存在的空态不启用（`centeredEmpty=false`）避免小窗口溢出。 */}
              <div
                aria-hidden
                data-empty-dock-spacer=""
                className="min-h-0 shrink basis-0 transition-[flex-grow] [transition-duration:220ms] ease-out"
                style={{ flexGrow: centeredEmpty ? 1 : 0 }}
              />
            </div>
          )}

          {/* 内嵌终端面板（§7.15）：位于主区底部；切到设置页时随 main 一起隐藏
              （display:none，不卸载 PTY / xterm 状态），回到对话仍在。 */}
          {terminalOpen && !showWelcome && terminalTarget ? (
            // 扩展提问抽屉打开时（dense）先让出终端高度：抽屉必须能完整显示，
            // 但组件保持挂载（仅 display:none），PTY 与输出不丢，抽屉关闭后恢复。
            <div className={cn("shrink-0", extUi.drawer && "hidden")}>
              <Suspense fallback={<div className="h-60 shrink-0 border-t border-border" />}>
                <EmbeddedTerminal
                  key={`${terminalTarget.host ?? ""}|${terminalTarget.workspace}`}
                  workspace={terminalTarget.workspace}
                  host={terminalTarget.host}
                  homeDir={health?.homeDir}
                  onClose={() => setTerminalOpen(false)}
                  onOpenExternal={() => void openTerminal()}
                />
              </Suspense>
            </div>
          ) : null}
        </main>

        {/* 设置页：整页覆盖右侧区域。 */}
        {view === "settings" ? (
          <Suspense fallback={null}>
            <SettingsView
              section={settingsSection}
              models={controller.models}
              thinkingLevels={controller.thinkingLevels}
              session={session}
              remoteHosts={remoteSummaries}
              onManageRemoteHosts={() => setHostsDialogOpen(true)}
              onRetryRemote={(host) => void loadHostSessions(host, true)}
              onRestartPi={restartPi}
            />
          </Suspense>
        ) : null}
        </div>

      <Suspense fallback={null}>
      <SystemPromptDialog
        open={promptOpen}
        onOpenChange={setPromptOpen}
        appendPromptPath={appendPromptPath}
      />

      <ConfirmDialog
        open={closingSession !== null || closingTabId !== null}
        title={t("sidebar.closeRuntimeTitle")}
        description={t("sidebar.closeRuntimeDesc")}
        confirmLabel={t("sidebar.closeRuntimeConfirm")}
        onOpenChange={(open) => {
          if (!open) {
            setClosingSession(null);
            setClosingTabId(null);
          }
        }}
        onConfirm={() => {
          if (closingTabId !== null) void confirmCloseTab();
          else if (closingSession !== null) void closeRuntime(closingSession);
        }}
      />

      <CompactDialog
        open={compactingOpen}
        stats={controller.stats}
        compacting={chat.compacting}
        initialInstructions={compactSeed}
        onOpenChange={(open) => {
          setCompactingOpen(open);
          if (!open) setCompactSeed("");
        }}
        onConfirm={(customInstructions) => void controller.compact(customInstructions)}
      />

      <TreeDialog
        open={treeOpen}
        onOpenChange={setTreeOpen}
        forkDisabled={chat.streaming || Boolean(bash?.running)}
        load={controller.getTree}
        onFork={async (entryId) => {
          const outcome = await controller.forkFrom(entryId);
          if (outcome.status === "cancelled") {
            showNotice(t("notice.branchCancelled"));
            return;
          }
          if (outcome.status !== "ok") return;
          if (outcome.text !== "") prefillComposer(outcome.text);
          showNotice(t("notice.forked"));
        }}
      />

      <ForkDialog
        open={forkOpen}
        onOpenChange={setForkOpen}
        load={controller.getForkMessages}
        onPick={async (entryId) => {
          const outcome = await controller.forkFrom(entryId);
          if (outcome.status === "cancelled") {
            showNotice(t("notice.branchCancelled"));
            return;
          }
          if (outcome.status !== "ok") return;
          // 分叉后 Pi 会新建空会话；把原文放回输入框，用户改完即可继续。
          if (outcome.text !== "") prefillComposer(outcome.text);
          showNotice(t("notice.forked"));
        }}
      />

      <NewWorkspaceDialog
        open={newWorkspaceOpen}
        onOpenChange={setNewWorkspaceOpen}
        busy={switching}
        onCreate={createWorkspace}
        hosts={configuredRemoteHosts}
        // 设置页固定的工作目录作为预填值（§7.6）：该设置不再参与启动自动开会话（§7.10.1）。
        initialPath={settings?.backend.cwd.trim() ?? ""}
      />

      <SessionInfoDialog
        open={sessionInfoOpen}
        onOpenChange={setSessionInfoOpen}
        session={session}
        stats={controller.stats}
        workspace={workspace}
        homeDir={health?.homeDir}
        onRefresh={async () => {
          await controller.refreshStats();
        }}
        onCopyError={() => setActionError(t("error.clipboardFailed"))}
      />

      <RemoteHostsDialog
        open={hostsDialogOpen}
        hosts={allHosts}
        selected={settings?.remote.hosts ?? []}
        error={hostsError}
        onOpenChange={(open) => {
          setHostsDialogOpen(open);
          if (!open) setHostsError(null);
        }}
        onSave={saveHosts}
      />

      {remoteDialog ? (
        <RemoteWorkspaceDialog
          host={remoteDialog.host}
          initialPath={remoteDialog.initialPath}
          open
          onOpenChange={(open) => {
            if (!open) setRemoteDialog(null);
          }}
          onSubmit={(path) => createRemoteWorkspace(remoteDialog.host, path)}
        />
      ) : null}

      <RenameSessionDialog
        open={renaming}
        initial={renameSeed ?? session?.sessionName ?? ""}
        onOpenChange={(open) => {
          setRenaming(open);
          if (!open) setRenameSeed(null);
        }}
        onSubmit={renameSession}
      />

      <ExtensionUiDialog controller={extUi} />
      </Suspense>

      {/* 扩展通知与区块：挂在根节点，Portal 到 body，因此不受视图切换影响。 */}
      <ExtensionUiToasts
        toasts={extUi.toasts}
        onDismiss={extUi.dismissToast}
        closeLabel={t("common.close")}
      />
    </div>
  );
}

/** 供其它模块复用的路径缩写（避免各处重复实现）。 */
export { tilde };
