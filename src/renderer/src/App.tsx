/**
 * 应用外壳（AGENTS.md §7.1）。
 *
 * 结构：TitleBar / （Sidebar + 主区域）/ StatusBar。
 * 视图在 `chat` 与 `settings` 之间切换，对话区用 `display:none` 隐藏而不卸载，
 * 这样切回时滚动位置、流式状态、输入框内容都还在（§7.6）。
 */

import { AlertTriangle, Terminal, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { ChatView } from "@renderer/components/ChatView";
import { Composer } from "@renderer/components/Composer";
import { CompactDialog } from "@renderer/components/CompactDialog";
import { ComposerSelectors } from "@renderer/components/ComposerSelectors";
import { ExtensionUiDialog } from "@renderer/components/ExtensionUiDialog";
import { ExtensionUiDrawer } from "@renderer/components/ExtensionUiDrawer";
import { ExtensionUiToasts, ExtensionUiWidgets } from "@renderer/components/ExtensionUiToasts";
import { RenameSessionDialog } from "@renderer/components/RenameSessionDialog";
import { SettingsView } from "@renderer/components/SettingsView";
import { Sidebar } from "@renderer/components/Sidebar";
import { StatusBar } from "@renderer/components/StatusBar";
import { SystemPromptDialog } from "@renderer/components/SystemPromptDialog";
import { WorkspacePicker } from "@renderer/components/WorkspacePicker";
import { TitleBar } from "@renderer/components/TitleBar";
import { useExtensionUi } from "@renderer/hooks/useExtensionUi";
import { usePiAgent } from "@renderer/hooks/usePiAgent";
import { useSettings } from "@renderer/hooks/useSettings";
import { cn, tilde } from "@renderer/lib/utils";

/** 视图类型：对话或设置。 */
type View = "chat" | "settings";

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
        <p className="max-w-md text-xs leading-relaxed text-muted-foreground">
          {message ?? t("health.fallback")}
        </p>
      </div>

      <div className="w-full max-w-md space-y-2 text-left">
        <div className="rounded-lg border border-border bg-muted/40 px-3 py-2">
          <div className="mb-1 text-[0.6875rem] uppercase tracking-wide text-muted-foreground">
            {t("health.install")}
          </div>
          <code className="font-mono text-xs">npm i -g @earendil-works/pi-coding-agent</code>
        </div>
        <div className="rounded-lg border border-border bg-muted/40 px-3 py-2">
          <div className="mb-1 text-[0.6875rem] uppercase tracking-wide text-muted-foreground">
            {t("health.pathHint")}
          </div>
          <code className="font-mono text-xs">{t("health.pathHintValue")}</code>
        </div>
        <div className="flex items-center gap-1.5 px-1 text-[0.6875rem] text-muted-foreground">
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
  const controller = usePiAgent();
  // 扩展 UI（docs/rpc-extension-ui.md）：对话框、通知、状态、预填。
  const extUi = useExtensionUi();
  const { settings, update, t } = useSettings();
  const { chat, session, status, health, booting, needsWorkspace, switching } = controller;

  // 新会话尚未落盘时 `sessions` 里还找不到它，此时用配置的工作目录兜底，
  // 保证标题栏 chip 与状态栏路径不会在「刚开一个新会话」时消失。
  const workspace =
    controller.workspace ?? health?.cwd ?? (settings?.backend.cwd.trim() || undefined);

  const [view, setView] = useState<View>("chat");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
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
      if (event.key === "Escape") setView("chat");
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
   * 在 workspace 打开终端，失败时用错误横幅提示。
   */
  const openTerminal = useCallback(async () => {
    const error = await window.systemApi.openTerminal();
    setActionError(error);
  }, []);

  /**
   * 在文件管理器打开 workspace。
   */
  const openFolder = useCallback(async () => {
    const error = await window.systemApi.openFolder();
    setActionError(error);
  }, []);

  /**
   * 重启 Pi 并刷新模型列表（设置页「保存并重启」）。
   */
  const restartPi = useCallback(async () => {
    await controller.restart();
  }, [controller]);

  /** 选择项目时的错误文本（路径非法、不可写等）。 */
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);

  /** 重命名会话弹窗（斜杠面板的「重命名会话」动作也走这里）。 */
  const [renaming, setRenaming] = useState(false);
  /** 压缩上下文确认框（状态栏按钮与斜杠面板动作都走这里）。 */
  const [compactingOpen, setCompactingOpen] = useState(false);

  /**
   * 处理斜杠面板里的「应用动作」。
   *
   * Pi 的内置 TUI 命令在 RPC 下不可执行，但其中几个我们本来就有对应能力，
   * 于是以「应用动作」的形式提供，用户不必记两条完全不同的入口。
   *
   * @param id 动作标识。
   */
  const runAppAction = useCallback(
    (id: "compact" | "newSession" | "renameSession") => {
      if (id === "compact") setCompactingOpen(true);
      else if (id === "newSession") void controller.newSession();
      else setRenaming(true);
    },
    [controller],
  );

  /**
   * 在用户选定的路径上建会话（手输或历史项目）。
   *
   * 校验在主进程完成：这里只负责把错误显示出来，不自行判断路径合法性。
   *
   * @param path 用户给定或选择的路径。
   */
  const chooseWorkspace = useCallback(
    async (path: string) => {
      setWorkspaceError(null);
      const resolved = await window.workspaceApi.resolve(path);
      if (!resolved.ok) {
        setWorkspaceError(resolved.error);
        return;
      }
      await controller.newSessionIn(resolved.path);
    },
    [controller],
  );

  /**
   * 打开目录选择器并进入所选项目。
   */
  const pickWorkspace = useCallback(async () => {
    setWorkspaceError(null);
    const picked = await window.workspaceApi.pick();
    if (!picked) return;
    await chooseWorkspace(picked);
  }, [chooseWorkspace]);

  /**
   * 重新拉取模型列表。
   */
  const refreshModels = useCallback(async () => {
    // 模型列表来自 Pi，重启后需要重新读取；这里复用 restart 的结果。
  }, []);

  // 启动中：给出明确反馈，避免用户误以为界面卡死。
  // 注意标题栏仍然渲染，保证窗口可拖拽、可关闭（§7.5）。
  if (booting) {
    return (
      <div className="flex h-full flex-col bg-background text-foreground">
        <TitleBar
          view="chat"
          sessionName={undefined}
          workspace={undefined}
          sidebarCollapsed={false}
          streaming={false}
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
  if (health && !health.ok) {
    return (
      <div className="flex h-full flex-col bg-background text-foreground">
        <TitleBar
          view="chat"
          sessionName={undefined}
          workspace={undefined}
          sidebarCollapsed={false}
          streaming={false}
          onToggleSidebar={() => undefined}
          onOpenSettings={() => setView("settings")}
          onBackToChat={() => setView("chat")}
          onInspectPrompt={() => undefined}
          onOpenTerminal={() => undefined}
          onOpenFolder={() => undefined}
        />
        <div className="flex-1">
          <HealthError message={health.message} sessionDir={health.sessionDir} />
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
        : actionError
          ? actionError
          : status.phase === "exited"
            ? t("error.exitedBanner")
            : null;

  const titleName = session?.sessionName;

  return (
    <div className="flex h-full flex-col bg-background text-foreground">
      <TitleBar
        view={view}
        sessionName={titleName}
        workspace={needsWorkspace ? undefined : workspace}
        sidebarCollapsed={sidebarCollapsed}
        streaming={chat.streaming}
        onToggleSidebar={() => setSidebarCollapsed((value) => !value)}
        onOpenSettings={() => setView("settings")}
        onBackToChat={() => setView("chat")}
        onInspectPrompt={() => setPromptOpen(true)}
        onOpenTerminal={() => void openTerminal()}
        onOpenFolder={() => void openFolder()}
      />

      <div className="flex min-h-0 flex-1">
        {/* 侧边栏：设置页也保留，用户可边看会话边改设置。 */}
        {sidebarCollapsed || view === "settings" ? null : (
          <Sidebar
            sessions={controller.sessions}
            session={session}
            workspace={workspace}
            homeDir={settings?.backend.cwd ? undefined : undefined}
            onNew={controller.newSession}
            onSwitch={controller.switchSession}
            onRename={controller.renameSession}
            onPickWorkspace={pickWorkspace}
            onNewInWorkspace={chooseWorkspace}
            busy={switching}
          />
        )}

        {/* 对话区：设置页时隐藏而不卸载，保住滚动位置与输入内容。 */}
        <main
          className={cn(
            "flex min-w-0 flex-1 flex-col",
            view === "settings" && "hidden",
          )}
        >
          {errorBanner ? (
            <div
              className={cn(
                "flex items-start gap-2 border-b border-destructive/30 bg-destructive/5",
                "px-4 py-2 text-xs text-destructive",
              )}
            >
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
              <span className="min-w-0 flex-1 whitespace-pre-wrap break-words">{errorBanner}</span>
              <button
                type="button"
                onClick={() => {
                  // 横幅可能来自聊天错误、传输状态或快捷动作，三者一起清掉。
                  setActionError(null);
                  controller.clearError();
                }}
                className="shrink-0 rounded p-0.5 transition-colors hover:bg-destructive/10"
                aria-label={t("error.close")}
              >
                <X className="size-3.5" />
              </button>
            </div>
          ) : null}

          {needsWorkspace ? (
            <WorkspacePicker
              sessions={controller.sessions}
              homeDir={health?.homeDir}
              busy={switching}
              error={workspaceError}
              onPick={pickWorkspace}
              onChoose={chooseWorkspace}
            />
          ) : switching ? (
            <div className="flex flex-1 items-center justify-center">
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <span className="size-1.5 animate-pulse-dot rounded-full bg-foreground" />
                {t("chat.switchingWorkspace")}
              </div>
            </div>
          ) : (
            /* 对话区与输入区作为一个整体参与三元表达式，避免多根节点。 */
            <div className="flex min-h-0 flex-1 flex-col">
              <ChatView
                entries={chat.entries}
                compacting={chat.compacting}
                loading={controller.loadingSession}
                getToolRun={controller.getToolRun}
                session={session}
                workspace={workspace}
                streaming={chat.streaming}
              />

              {/* 扩展用 setWidget 投放的文本块：贴在输入框上方 / 下方。 */}
              <div className="shrink-0 px-6">
                <ExtensionUiWidgets widget={extUi.widget} label={t("extUi.widgetLabel")} />
              </div>

              {/* 扩展提问抽屉：紧贴输入框上方展开，不遮挡对话（§7.11）。 */}
              {extUi.drawer ? (
                <div className="shrink-0 px-6">
                  <ExtensionUiDrawer controller={extUi} />
                </div>
              ) : null}

              <Composer
                onSend={controller.send}
                onSteer={controller.steer}
                onFollowUp={controller.followUp}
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
                prefill={extUi.editorText}
                commands={controller.commands}
                files={controller.files}
                onAppAction={runAppAction}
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
            </div>
          )}
        </main>

        {/* 设置页：整页覆盖右侧区域。 */}
        {view === "settings" ? (
          <SettingsView
            models={controller.models}
            thinkingLevels={controller.thinkingLevels}
            session={session}
            onRestartPi={restartPi}
            onRefreshModels={refreshModels}
          />
        ) : null}
      </div>

      <StatusBar
        stats={controller.stats}
        workspace={workspace}
        status={status}
        streaming={chat.streaming}
        compacting={chat.compacting}
        tokensPerSecond={controller.tokensPerSecond}
        entries={chat.entries}
        extensionStatuses={extUi.statuses}
        onCompactRequest={() => setCompactingOpen(true)}
        homeDir={health?.homeDir}
      />

      <SystemPromptDialog
        open={promptOpen}
        onOpenChange={setPromptOpen}
        appendPromptPath={appendPromptPath}
      />

      <CompactDialog
        open={compactingOpen}
        stats={controller.stats}
        compacting={chat.compacting}
        onOpenChange={setCompactingOpen}
        onConfirm={() => void controller.compact()}
      />

      <RenameSessionDialog
        open={renaming}
        initial={session?.sessionName ?? ""}
        onOpenChange={setRenaming}
        onSubmit={controller.renameSession}
      />

      {/* 扩展通知与对话框：挂在根节点，Portal 到 body，因此不受视图切换影响。 */}
      <ExtensionUiToasts
        toasts={extUi.toasts}
        onDismiss={extUi.dismissToast}
        closeLabel={t("common.close")}
      />
      <ExtensionUiDialog controller={extUi} />
    </div>
  );
}

/** 供其它模块复用的路径缩写（避免各处重复实现）。 */
export { tilde };
