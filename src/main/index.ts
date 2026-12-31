/**
 * Electron 主进程入口。
 *
 * 职责：
 * - 创建**无边框**主窗口（平台自适应标题栏，见 AGENTS.md §7.5），并移除默认菜单栏；
 * - 把 `PiService` / `ConfigStore` / 快捷操作通过 IPC 白名单暴露给渲染层；
 * - 把 Pi 的会话事件、传输状态与 stderr 广播给渲染层；
 * - 在应用退出时干净地关闭 Pi 子进程。
 *
 * 安全约定见 AGENTS.md §10：`contextIsolation: true`、`nodeIntegration: false`、
 * `sandbox: true`，渲染层只能通过 preload 暴露的三个命名空间访问主进程能力。
 */

import { watch } from "node:fs";
import type { FSWatcher } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import {
  BrowserWindow,
  app,
  dialog,
  ipcMain,
  type IpcMainInvokeEvent,
} from "electron";
import {
  IPC,
  IPC_CONFIG,
  IPC_INSPECT,
  IPC_MCP,
  IPC_PI_SETTINGS,
  IPC_PUSH,
  IPC_SKILLS,
  IPC_SSH,
  IPC_SYSTEM,
  IPC_TERMINAL,
  IPC_RUNTIME,
  IPC_RUNTIME_EVENT,
  IPC_WINDOW,
  IPC_WORKSPACE,
} from "../shared/ipc-channels";
import type {
  AppSettingsPatch,
  ExtensionUiResponse,
  RemoteHostSessions,
  RuntimeTarget,
  SessionState,
} from "../shared/types";
import { checkWritableTargetReal } from "./pi-agent-config";
import { killTrackedChildrenSync, terminateTrackedChildren } from "./child-registry";
import { ConfigStore, resolveBackend } from "./config-store";
import { defaultExportName } from "./export-path";
import { performExport } from "./export-session";
import { createEventCoalescer, type EventCoalescer } from "./event-coalescer";
import { installApplicationMenu } from "./menu";
import { PiService } from "./pi-service";
import { SessionIndex } from "./session-index";
import { isSessionDirPending, resolveSessionDir } from "./session-dir";
import { resolveInitialWorkspace } from "./workspace";
import { sanitizeSessionName } from "./session-name";
import {
  appendPromptPath,
  readAppendPrompt,
  writeAppendPrompt,
} from "./system-prompt";
import { expandFileMentions, listWorkspaceFilesCached } from "./file-mentions";
import { imageStore } from "./image-store";
import { RuntimeManager } from "./runtime-manager";
import { probeRemote, type RemoteProbeResult } from "./ssh-probe";
import { isValidSshAlias, listSshHosts } from "./ssh-config";
import { listRemoteSessions } from "./remote-sessions";
import {
  copyRemoteFile,
  expandRemoteFileMentions,
  invalidateRemoteFileList,
  listRemoteWorkspaceFiles,
} from "./remote-files";
import { ensureSshAgent, ensureToolPath } from "./path-env";
import { detectTerminals } from "./terminal";
import { buildPowerShellCommand } from "./remote-platform";
import { prepareRemoteWorkspace } from "./remote-workspace";
import { cleanupRemoteTerminalTempDirs, openFolder, openRemoteTerminal, openTerminal } from "./system-actions";
import { EmbeddedTerminalManager, MAX_TERMINAL_WRITE_BYTES } from "./embedded-terminal";
import { tm } from "./i18n";
import { loginMcp, logoutMcp, probeMcp, readMcp } from "./pi-mcp";
import { installSkill, readSkills, removeSkill } from "./pi-skills";
import { readGitBranch, readRemoteGitBranch } from "./git-branch";
import { createGitBranchRequestCoordinator } from "./git-branch-request";
import { prepareWorkspace } from "./workspace";
import { validateCustomSshHost } from "./ssh-connections";
import { SshCredentialStore, ensureSshAskpassHelper } from "./ssh-credentials";
import { configureSshTargets, resolveSshTargetFrom } from "./ssh-targets";
import { runSshTarget, summarizeSshError } from "./ssh-exec";
import { attachWindowState, readState } from "./window-controls";

/**
 * 窗口最小尺寸（AGENTS.md §7.5 有推导表）。
 *
 * 宽度：设置页理想宽 240 + 640 + 48 = 928，表单弹性下限 520（即 240+520+48 = 808），
 * 故 880 时表单可用 592，仍高于下限 → 880 成立。
 * 高度：主区顶行 44 + 输入区 110 + 三条可读消息（状态栏已移除）。
 */
const MIN_WINDOW_SIZE = { width: 880, height: 600 } as const;

/** 主窗口引用；窗口关闭后置为 null，避免向已销毁的窗口发送消息。 */
let mainWindow: BrowserWindow | null = null;

/** 配置存储；需要在创建窗口之前就绪，因为窗口底色取决于主题。 */
let configStore: ConfigStore | null = null;

/** 会话目录扫描器，`PiService` 与会话列表 IPC 共用。 */
let sessionIndex: SessionIndex | null = null;

/** 探测用的服务实例：不做会话操作，只跑 `pi --version` 与健康检查。 */
let probeService: PiService | null = null;

/** 自定义 SSH 主机的加密密码存储（userData/ssh-credentials.json）。 */
let sshCredentials: SshCredentialStore | null = null;

/** 多运行时管理器：每个并行会话一个 Pi 子进程（§7.12）。 */
let runtimeManager: RuntimeManager | null = null;

/** 内嵌终端管理器：每个终端面板一个 node-pty 进程（§7.15）。 */
let embeddedTerminals: EmbeddedTerminalManager | null = null;

/** 当前活动运行时 id；主进程据此决定「当前 workspace」（终端 / 技能 / MCP 用）。 */
let activeRuntimeId: string | null = null;

/** 会话目录的文件监控句柄（§9.1）；平台不支持或目录缺失时为 null。 */
let sessionsWatcher: FSWatcher | null = null;

/** 会话目录变化的防抖定时器：`fs.watch` 一次写入会触发多次事件。 */
let sessionsBroadcastTimer: NodeJS.Timeout | null = null;

/**
 * 创建无边框主窗口。
 *
 * 平台差异体现在标题栏策略上：
 * - macOS 保留原生红绿灯（`hiddenInset`），只隐藏标题文字；
 * - Windows / Linux 完全自绘（`frame: false`），按钮由渲染层绘制。
 */
function createWindow(): void {
  const isMac = process.platform === "darwin";

  mainWindow = new BrowserWindow({
    width: 1180,
    height: 820,
    minWidth: MIN_WINDOW_SIZE.width,
    minHeight: MIN_WINDOW_SIZE.height,
    // 等首帧渲染完成再显示，避免无边框窗口出现白闪。
    show: false,
    resizable: true,
    // 无边框：两个平台走不同策略，但都不显示系统标题文字。
    frame: isMac ? undefined : false,
    ...(isMac
      ? {
          titleBarStyle: "hiddenInset" as const,
          // 红绿灯位置与标题栏高度（40px）对齐，垂直居中。
          trafficLightPosition: { x: 14, y: 13 },
        }
      : {}),
    title: "Pi Cable",
    // 深色兜底：即使配置是浅色主题，启动瞬间也是深底，不会刺眼。
    backgroundColor: "#0b0b0c",
    // Linux 下窗口管理器读这个图标；macOS/Windows 由打包配置接管。
    // 开发态从仓库的 resources/ 取，打包后由 `extraResource` 放到资源目录（§17.7）。
    icon: app.isPackaged
      ? join(process.resourcesPath, "icons", "icon-256.png")
      : join(__dirname, "../../resources/icons/icon-256.png"),
    webPreferences: {
      // Forge 的 Vite 插件把 preload 产物固定成同目录下的 preload.cjs。
      preload: join(__dirname, "preload.cjs"),
      // 三项安全开关缺一不可（AGENTS.md §10）。
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.once("ready-to-show", () => {
    mainWindow?.show();
  });

  /**
   * 释放该窗口拥有的内嵌终端。
   *
   * 整页 reload / 渲染进程崩溃时 React 卸载清理不会执行（preload 重建会触发
   * `reload-renderers` 整页刷新），必须由主进程在导航 / 崩溃 / 窗口销毁时回收，
   * 否则旧 shell 会一直留到应用退出。
   */
  const releaseTerminals = (): void => {
    void embeddedTerminals?.disposeAll();
  };
  mainWindow.webContents.on(
    "did-start-navigation",
    (_event, _url, isInPlace, isMainFrame) => {
      if (isMainFrame && !isInPlace) releaseTerminals();
    },
  );
  mainWindow.webContents.on("render-process-gone", releaseTerminals);
  mainWindow.webContents.on("destroyed", releaseTerminals);

  mainWindow.on("closed", () => {
    mainWindow = null;
    // 窗口关闭后终端没有承载界面了：结束后台 PTY，避免 macOS 留在 Dock 时还挂着 shell。
    releaseTerminals();
  });

  // 挂上窗口状态推送，供标题栏切换最大化图标。
  attachWindowState(mainWindow);

  // 站内链接在应用内处理，外部链接交给系统浏览器打开。
  // 只放行 http(s)：消息内容来自模型，`file:` / 自定义 scheme 可能唤起本机应用。
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      void import("electron").then(({ shell }) => shell.openExternal(url));
    }
    return { action: "deny" };
  });

  // 禁止窗口自身导航：导航后 preload 仍会注入，远程页面就能拿到 IPC 桥。
  mainWindow.webContents.on("will-navigate", (event, url) => {
    const current = mainWindow?.webContents.getURL() ?? "";
    // 放行同一文档的 hash 变化与 dev server 的 HMR 刷新。
    if (url === current || url.startsWith(`${current}#`)) return;
    event.preventDefault();
    if (/^https?:\/\//i.test(url)) void import("electron").then(({ shell }) => shell.openExternal(url));
  });

  // 开发模式加载 dev server（支持 HMR），生产模式加载打包后的 HTML。
  // 地址由 Forge 的 Vite 插件以编译期常量注入（见 src/forge-env.d.ts）。
  if (MAIN_WINDOW_VITE_DEV_SERVER_URL) {
    void mainWindow.loadURL(MAIN_WINDOW_VITE_DEV_SERVER_URL);
  } else {
    void mainWindow.loadFile(
      join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`),
    );
  }
}

/** 是否已进入退出流程（退出时不再推送，见 `broadcast`）。 */
let isQuitting = false;

/** 每个运行时的流式合帧器（运行时关闭时要 dispose，避免定时器残留）。 */
const eventCoalescers = new Map<string, EventCoalescer>();

/**
 * 本轮生效的会话目录（bootstrap 时解析一次）。
 *
 * 用于判断「配置已改、但还没重启应用」，见 `HEALTH` 的 `sessionDirPending`。
 */
let pinnedSessionDir: string | null = null;

/**
 * 启动时用于解析相对会话目录的 workspace。
 *
 * `resolveInitialWorkspace` 会跟随 `lastWorkspace` 变化；判定「待生效」必须用
 * 启动时的基准，否则切换项目就会误报。
 */
let pinnedSessionBase: string | undefined;

/**
 * 释放某个运行时的合帧器，并把缓存的最后一段增量发出去。
 *
 * 由 `RuntimeManager` 在**所有**摘除路径上回调（显式关闭、空闲回收、进程退出）：
 * 早先只有两条路径清了它，其余路径漏掉后，合帧器、它的 33ms 定时器与闭包里的
 * 事件对象会一直留在主进程，开过的会话越多积累越多。
 *
 * @param runtimeId 运行时 id。
 */
function releaseCoalescer(runtimeId: string): void {
  const coalescer = eventCoalescers.get(runtimeId);
  if (!coalescer) return;
  eventCoalescers.delete(runtimeId);
  coalescer.flush();
  coalescer.dispose();
}

/**
 * 向所有存活窗口广播一条推送消息。
 *
 * @param channel 推送通道名。
 * @param payload 任意可结构化克隆的载荷。
 */
function broadcast(channel: string, payload: unknown): void {
  // 退出过程中渲染帧已经销毁，而 Electron 是**自己**去打那条
  // "Error sending from webFrameMain: Render frame was disposed" 日志的，
  // try/catch 拦不住。这里直接短路：退出时没人会读这些推送。
  if (isQuitting) return;

  for (const window of BrowserWindow.getAllWindows()) {
    if (window.isDestroyed() || window.webContents.isDestroyed()) continue;

    // 正在重载的页面没有可用的渲染帧：此时 send 会在 Electron 内部打印
    // "Error sending from webFrameMain: Render frame was disposed..."（dev 热更新时刷屏）。
    // 判据用 webContents 的 loading 状态，比「try/catch」更早一步 —— 那条日志是 Electron
    // 自己打的，catch 拦不住。
    if (window.webContents.isLoading()) continue;

    try {
      window.webContents.send(channel, payload);
    } catch {
      // 广播是尽力而为：某个窗口正在重建时丢掉这一条，不影响其它窗口。
    }
  }
}

/**
 * 解析渲染层请求对应的当前 workspace 路径。
 *
 * 快捷操作（打开终端 / 文件夹）只允许操作当前 workspace，
 * 因此这里由主进程自己算，**不接受渲染层传路径**（§7.8、§10）。
 *
 * @returns 绝对路径；配置为空时回退到进程 cwd。
 */
function currentWorkspace(): string {
  // 多运行时下「当前 workspace」= 活动运行时的目录；没有运行时才回退配置与进程 cwd。
  // 必须与界面展示、Pi 实际运行目录同一套决议（§7.8、§7.10）。
  const active = activeRuntimeId ? runtimeManager?.get(activeRuntimeId) : undefined;
  if (active) return active.workspace;
  const configured = configStore?.current().backend.lastWorkspace.trim();
  return configured || process.cwd();
}

/**
 * 「结束运行」时等待 `abort` 响应的上限。
 *
 * 超过就当作 Pi 已经卡住，直接停进程：用户点「结束运行」的意图是立刻释放，
 * 不是再等两分钟。
 */
const DISPOSE_ABORT_TIMEOUT_MS = 1_500;

/**
 * 自定义压缩指令的长度上限（字符）。
 *
 * 这段文本会被拼进模型请求，误粘贴一整份文件会把上下文挤满；
 * 超长时截断而不是报错 —— 用户的意图（自定义摘要要求）仍然成立。
 */
const COMPACT_INSTRUCTIONS_LIMIT = 8_000;

/** `!command` 的命令长度上限（字符）：误粘贴整份文件会变成一条超长命令行。 */
const BASH_COMMAND_LIMIT = 8_000;

/**
 * 按 id 取运行时，取不到时抛出可读错误。
 *
 * @param runtimeId 运行时 id。
 * @returns 运行时条目。
 * @throws 运行时不存在（已被关闭或进程退出）时抛出。
 */
function requireRuntime(runtimeId: string) {
  const entry = runtimeManager?.get(runtimeId);
  if (!entry) throw new Error(tm("main.runtimeGone"));
  return entry;
}

/**
 * 注册全部 IPC 处理函数。
 *
 * 每个处理函数都是一层薄封装：真正的逻辑属于各服务模块。
 */
function registerIpcHandlers(): void {
  const store = configStore;
  const probe = probeService;
  if (!store || !probe) throw new Error(tm("main.serviceNotReady"));

  // ---- 配置（§9.2）----
  ipcMain.handle(IPC_CONFIG.GET, () => store.snapshot());
  ipcMain.handle(IPC_CONFIG.SET, (_event, patch: AppSettingsPatch) => store.update(patch));

  // ---- 应用信息（设置 › 关于，§7.6）----
  ipcMain.handle(IPC.APP_INFO, () => ({
    name: "Pi Cable",
    version: app.getVersion(),
    electron: process.versions.electron ?? "",
    chrome: process.versions.chrome ?? "",
    node: process.versions.node ?? "",
    platform: process.platform,
    arch: process.arch,
  }));

  // ---- 窗口控制（§7.5）----
  /**
   * 窗口操作统一走「消息来源所属窗口」，不接受窗口标识参数。
   *
   * @param event IPC 事件。
   * @returns 目标窗口；不可用时为 null。
   */
  const targetWindow = (event: IpcMainInvokeEvent): BrowserWindow | null => {
    const window = BrowserWindow.fromWebContents(event.sender);
    return window && !window.isDestroyed() ? window : null;
  };

  ipcMain.handle(IPC_WINDOW.MINIMIZE, (event) => {
    targetWindow(event)?.minimize();
  });

  ipcMain.handle(IPC_WINDOW.TOGGLE_MAXIMIZE, (event) => {
    const window = targetWindow(event);
    if (!window) return;
    if (window.isMaximized()) window.unmaximize();
    else window.maximize();
  });

  ipcMain.handle(IPC_WINDOW.CLOSE, (event) => {
    targetWindow(event)?.close();
  });

  // 首帧补齐：`did-finish-load` 的 push 发生在 React effect 订阅之前，会被丢掉
  // （macOS 上表现为「折叠后按钮压在红绿灯上」）。渲染层挂载时主动拉一次。
  ipcMain.handle(IPC_WINDOW.GET_STATE, (event) => {
    const window = targetWindow(event);
    return window ? readState(window) : null;
  });

  // ---- 工作区选择与校验（§7.10）----
  ipcMain.handle(IPC_WORKSPACE.PICK, async (event) => {
    const window = BrowserWindow.fromWebContents(event.sender);
    // createDirectory 让用户能在对话框里直接新建项目文件夹；
    // 部分桌面环境（尤其 Wayland）不提供，因此界面另有手输路径的逃生口。
    // 窗口可能已销毁（请求到达与执行之间）—— 用双参重载显式允许 undefined，
    // 不要用 `window!` 把这条分支掩盖掉。
    const options: Electron.OpenDialogOptions = {
      title: tm("main.dialogPickFolder"),
      properties: ["openDirectory", "createDirectory"],
      buttonLabel: tm("main.dialogPickButton"),
    };
    const result = window ? await dialog.showOpenDialog(window, options) : await dialog.showOpenDialog(options);
    return result.canceled || result.filePaths.length === 0 ? null : result.filePaths[0];
  });

  /**
   * 当前 workspace 的 Git 分支（只读，§7.5）。
   *
   * 分支读取是增强信息：非 git 目录 / 读取失败 / 远程探测失败都返回 null，
   * 不把错误横幅打扰到界面。本地直接读 `.git/HEAD`（不 spawn git）；
   * 远程经只读 ssh（短 TTL 缓存，避免切会话 / 聚焦时重复建连）。
   */
  const gitBranchRequests = createGitBranchRequestCoordinator();
  ipcMain.handle(IPC_WORKSPACE.BRANCH, async (_event, runtimeId?: unknown, force?: unknown) => {
    // 渲染层传的 id 只用于查已有运行时；不存在时返回 null（不创建任何运行时）。
    const requested =
      typeof runtimeId === "string" && runtimeId !== "" ? runtimeId : activeRuntimeId;
    const entry = requested ? runtimeManager?.get(requested) : undefined;
    if (!entry) return null;
    const key = `${entry.host ?? ""}\u0000${entry.workspace}`;
    // 只有远程走短 TTL；且只缓存成功结果（失败 / 无仓库下次立即重试）。
    // force 刷新会绕过旧 in-flight 与缓存，避免 agent 刚切分支却拿到旧探测结果。
    return gitBranchRequests.request(
      key,
      () =>
        entry.host
          ? readRemoteGitBranch(entry.host, entry.workspace)
          : readGitBranch(entry.workspace),
      { ttlMs: entry.host ? 5_000 : 0, force: force === true },
    );
  });

  // ---- 会话列表（全局扫描，与运行时无关）----
  ipcMain.handle(IPC.LIST_SESSIONS, () => sessionIndex!.list());

  // ---- 快捷操作（§7.8）----
  ipcMain.handle(IPC_SYSTEM.DETECT_TERMINALS, () => detectTerminals());

  ipcMain.handle(IPC_SYSTEM.OPEN_TERMINAL, () => {
    // 设置页的「打开终端时使用」原样传给 system-actions（不接受渲染层传参）。
    // 远程活动运行时：终端里 `ssh -t <host>` 进入远端 workspace（§7.8）；
    // host / workspace 都从主进程活动运行时取，同样不接受渲染层传参。
    const active = activeRuntimeId ? runtimeManager?.get(activeRuntimeId) : undefined;
    if (active?.host) {
      return openRemoteTerminal(active.host, active.workspace, store.current().backend.terminal);
    }
    return openTerminal(currentWorkspace(), store.current().backend.terminal);
  });
  // ---- 内嵌终端（§7.15）----
  ipcMain.handle(IPC_TERMINAL.CREATE, async (_event, options: unknown) => {
    if (isQuitting) throw new Error(tm("terminal.appQuitting"));
    if (!embeddedTerminals) throw new Error(tm("terminal.notReady"));
    // 只接受对象形状；尺寸由管理器夹紧，路径 / 主机一律不来自渲染层。
    const input =
      options && typeof options === "object" ? (options as Record<string, unknown>) : {};
    return embeddedTerminals.create({
      cols: typeof input.cols === "number" ? input.cols : undefined,
      rows: typeof input.rows === "number" ? input.rows : undefined,
    });
  });
  ipcMain.on(IPC_TERMINAL.WRITE, (_event, id: unknown, data: unknown) => {
    if (typeof id !== "string" || typeof data !== "string") return;
    const bytes = Buffer.byteLength(data, "utf8");
    if (bytes > MAX_TERMINAL_WRITE_BYTES) {
      // 渲染层已按 64K 分片；走到这里说明调用方绕过桥接直接塞超长输入，
      // 明确拒绝并留诊断，而不是无声吞掉。
      process.stderr.write(
        `[terminal] 忽略超长输入（${bytes} 字节 > ${MAX_TERMINAL_WRITE_BYTES}）\n`,
      );
      return;
    }
    embeddedTerminals?.write(id, data);
  });
  ipcMain.on(
    IPC_TERMINAL.RESIZE,
    (_event, id: unknown, cols: unknown, rows: unknown) => {
      if (typeof id !== "string") return;
      if (typeof cols !== "number" || typeof rows !== "number") return;
      embeddedTerminals?.resize(id, cols, rows);
    },
  );
  ipcMain.on(IPC_TERMINAL.ACK, (_event, id: unknown) => {
    if (typeof id === "string") embeddedTerminals?.ack(id);
  });
  ipcMain.handle(IPC_TERMINAL.DISPOSE, async (_event, id: unknown) => {
    if (typeof id === "string") await embeddedTerminals?.dispose(id);
  });

  ipcMain.handle(IPC_SYSTEM.OPEN_FOLDER, () => openFolder(currentWorkspace()));

  // ---- 图片：按引用取回被裁剪的 base64（§7.9 性能）----
  ipcMain.handle(IPC_INSPECT.IMAGE, (_event, ref: string) =>
    typeof ref === "string" ? imageStore.get(ref) : null,
  );
  // System Prompt：重放 system entry，得到「现在真正生效的 prompt」（§7.8）。
  ipcMain.handle(IPC_INSPECT.SYSTEM_PROMPT, () =>
    requireRuntime(activeRuntimeId ?? "").service.getSystemPrompt(),
  );
  ipcMain.handle(IPC_INSPECT.APPEND_PROMPT_GET, () => readAppendPrompt(app.getPath("userData")));
  ipcMain.handle(IPC_INSPECT.APPEND_PROMPT_SET, async (_event, text: string) => {
    await writeAppendPrompt(app.getPath("userData"), text);
  });
  // 让设置页能显示附加指令文件的实际位置（只读展示）。
  ipcMain.handle(IPC_INSPECT.APPEND_PROMPT_PATH, () =>
    appendPromptPath(app.getPath("userData")),
  );

  registerRuntimeHandlers();

  // ---- Pi 运行时设置（§19.2 第一层：只走 RPC，不写配置文件）----
  ipcMain.handle(IPC_PI_SETTINGS.RUNTIME_GET, () =>
    requireRuntime(activeRuntimeId ?? "").service.getRuntimeSettings(),
  );
  ipcMain.handle(
    IPC_PI_SETTINGS.RUNTIME_UPDATE,
    (_event, patch: Parameters<PiService["updateRuntimeSettings"]>[0]) =>
      requireRuntime(activeRuntimeId ?? "").service.updateRuntimeSettings(patch),
  );

  // ---- Skills（§20.1）----
  // 技能发现需要知道当前 workspace（项目级技能在 <workspace>/.pi|.agents/skills）。
  const workspaceOf = (): string | undefined => currentWorkspace();

  ipcMain.handle(IPC_SKILLS.GET, () => readSkills(workspaceOf()));
  ipcMain.handle(IPC_SKILLS.INSTALL, (_event, source: unknown) => {
    // 渲染层不可信：非字符串 / 空串 / 以 `-` 开头（会被 Pi 当成选项）一律拒绝。
    if (typeof source !== "string" || source.trim() === "" || source.startsWith("-")) {
      throw new Error(tm("main.invalidArgument"));
    }
    return installSkill(source, workspaceOf(), resolveBackend(store.current()).piPath);
  });
  ipcMain.handle(IPC_SKILLS.REMOVE, (_event, source: unknown) => {
    if (typeof source !== "string" || source.trim() === "" || source.startsWith("-")) {
      throw new Error(tm("main.invalidArgument"));
    }
    return removeSkill(source, workspaceOf(), resolveBackend(store.current()).piPath);
  });

  // ---- MCP（§20.2）----
  /**
   * 当前登录任务的中止器。
   *
   * 同一时刻只允许一个登录：浏览器回调是独占资源，
   * 并发登录既无意义也会让「取消」指向不明。
   */
  let loginAbort: AbortController | null = null;
  /** 探测 / 登出是否在途（与登录互斥，避免并发拉起多份 CLI）。 */
  let mcpBusy = false;

  ipcMain.handle(IPC_MCP.GET, () => readMcp(workspaceOf()));
  // 探测会真的连接服务器：只由用户点击触发，带 30s 超时。
  ipcMain.handle(IPC_MCP.PROBE, () => {
    // 探测会真的起进程 / 发请求：登录进行中或并发探测都拒绝，避免拉起多份 npx。
    if (loginAbort || mcpBusy) throw new Error(tm("main.mcpLoginBusy"));
    mcpBusy = true;
    try {
      const piPath = resolveBackend(store.current()).piPath.trim();
      // 同步求值也放在 try 内：任一处抛出都不会把忙态永久占住。
      return probeMcp(workspaceOf(), piPath, 30_000).finally(() => {
        mcpBusy = false;
      });
    } catch (error) {
      mcpBusy = false;
      throw error;
    }
  });

  ipcMain.handle(IPC_MCP.LOGIN, async (_event, name: unknown) => {
    // server 名会作为 CLI 参数传给 Pi：非字符串 / 以 `-` 开头一律拒绝（不信任渲染层）。
    if (typeof name !== "string" || name.trim() === "" || name.startsWith("-")) {
      throw new Error(tm("main.invalidArgument"));
    }
    if (loginAbort || mcpBusy) throw new Error(tm("main.mcpLoginBusy"));
    loginAbort = new AbortController();
    try {
      return await loginMcp(
        workspaceOf(),
        resolveBackend(store.current()).piPath.trim(),
        name,
        loginAbort.signal,
      );
    } finally {
      loginAbort = null;
    }
  });

  ipcMain.handle(IPC_MCP.CANCEL_LOGIN, () => {
    loginAbort?.abort();
  });

  ipcMain.handle(IPC_MCP.LOGOUT, async (_event, name: unknown) => {
    if (typeof name !== "string" || name.trim() === "" || name.startsWith("-")) {
      throw new Error(tm("main.invalidArgument"));
    }
    // 登出与登录/探测互斥：并发会让凭据状态与界面都说不清。
    if (loginAbort || mcpBusy) throw new Error(tm("main.mcpLoginBusy"));
    mcpBusy = true;
    try {
      return await logoutMcp(workspaceOf(), resolveBackend(store.current()).piPath.trim(), name);
    } finally {
      mcpBusy = false;
    }
  });

  // ---- 健康检查 ----
  ipcMain.handle(IPC.HEALTH, async () => {
    const report = await probe.health();
    // 用**启动时的**基准解析配置值再与钉住值比较：不同说明用户改了会话目录，
    // 但本轮仍用旧目录（保存并重启 Pi 也不会改变这一点）。基准必须固定，
    // 否则切换项目（`lastWorkspace` 变化）会让相对路径误报。
    const pending = isSessionDirPending(
      resolveBackend(configStore!.current()).sessionDir,
      pinnedSessionDir,
      pinnedSessionBase,
    );
    return { ...report, sessionDirPending: pending };
  });
  // 「检测」用草稿值：直接用传入的路径探测，不读已保存配置（§7.6）。
  ipcMain.handle(IPC.PROBE_PATH, (_event, piPath: string) => probe.probePath(piPath));
}

/**
 * 把一个 `PiService` 的事件接到渲染进程，并带上运行时 id。
 *
 * 每个运行时创建时都会调用一次 —— 因此后台会话的事件也能到达界面，
 * 只是渲染层按 runtimeId 归并到各自的会话状态里（§7.12）。
 *
 * @param runtimeId 运行时 id。
 * @param service 该运行时的服务实例。
 */
function wireRuntimeEvents(runtimeId: string, service: PiService): void {
  // 流式增量按帧合并后再广播（§6.2、§7.9）：一条长回答会推上千条 text_delta，
  // 逐条 IPC + 渲染层 dispatch 成本虽小，但量级上完全是浪费。
  const coalescer = createEventCoalescer((event) => {
    // §7.12：只有**当前显示**的运行时的事件需要过 IPC。
    // 渲染层只为活动运行时的会话状态服务（其余事件在渲染层被 `id !== runtimeId` 丢掉），
    // 所以后台运行时的增量广播过去只是一次白白的结构化克隆 —— 一次工具输出
    // 最多 64KB，几个后台会话同时跑就是数倍的 IPC 流量。
    // 切回后台会话时读取的是快照（`getMessages()` 的历史重建 / `get_state`），不依赖这些增量。
    if (runtimeId !== activeRuntimeId) return;
    broadcast(IPC_RUNTIME_EVENT.EVENT, { runtimeId, event });
  });
  eventCoalescers.set(runtimeId, coalescer);

  service.onEvent((event) => {
    // 只有**活动**运行时的事件需要送出去（§7.12）：
    // 渲染层只归并活动运行时的会话状态，其余事件到了那边也按 runtimeId 丢弃。
    // 因此在主进程就拦住 —— 否则后台会话的每条增量仍要进合帧器（拼字符串、
    // 开 33ms 定时器）、再做一次结构化克隆。切回后台会话读的是快照，不依赖增量。
    if (runtimeId === activeRuntimeId) {
      // 增量交给合帧器；其它事件（含 message_start/end、工具、生命周期）直接送，
      // 合帧器会先把缓冲的增量冲刷出去，因此顺序不变。
      coalescer.push(
        event,
        event.type === "message_update" ? event.usage : undefined,
      );
    }
    // 侧边栏的「运行中」标记只依赖这些事件，不必轮询状态。
    if (event.type === "agent_start") {
      runtimeManager?.update(runtimeId, { streaming: true, busy: true });
      // 新建会话在**第一次生成时**才落盘，而 `new_session` 之后运行时手里没有文件路径。
      // 不补这一步，侧边栏永远找不到这个会话（打不上圆点），会话键也停在 `#new` 上。
      if (!runtimeManager?.get(runtimeId)?.sessionFile) {
        void service.getState().then((state) => {
          if (state.sessionFile) {
            runtimeManager?.update(runtimeId, {
              sessionFile: state.sessionFile,
              title: state.sessionName,
            });
            const info = runtimeManager?.info(runtimeId);
            if (info) broadcast(IPC_RUNTIME_EVENT.INFO, info);
          }
        }).catch(() => undefined);
      }
    } else if (event.type === "agent_settled") {
      // 生成结束，但可能仍在等扩展 UI 回答（`ask_user_question` 这类）：
      // 那种情况也算「有任务」，不能回收进程。
      runtimeManager?.update(runtimeId, {
        streaming: false,
        busy:
          service.getPendingExtensionUi().length > 0 ||
          service.isBashRunning?.() === true,
      });
      // 后台会话跑完即回收：不把空闲子进程留在内存里（§7.12）。
      // 但「跑完」不等于「可以回收」：若还在等扩展提问的回答（busy），回收会连带
      // 杀掉那条扩展命令；刚被点开（保护窗口内）或正在启动的也不能动，
      // 否则界面会拿到一个已经被停掉的 runtimeId。判据统一收在 `canRecycle`。
      if (runtimeId !== activeRuntimeId && runtimeManager?.canRecycle(runtimeId)) {
        void runtimeManager.dispose(runtimeId).then(() => {
          broadcast(IPC_RUNTIME_EVENT.INFO, { id: runtimeId, closed: true as const });
        });
      }
    }
  });
  service.onStatus((status) => {
    // 状态同理：后台运行时的「退出了 / 报错了」由下面的收回逻辑转化为
    // `runtime:info` 的 closed 广播，渲染层不需要逐条收其它运行时的状态。
    if (runtimeId === activeRuntimeId) {
      broadcast(IPC_RUNTIME_EVENT.STATUS, { runtimeId, status });
    }
    // 生成中状态同时更新侧边栏标记。
    if (status.phase === "exited" || status.phase === "error") {
      // 进程没了：生成态与任务态一起清掉，否则侧边栏会留一个永远亮着的圆点；
      // 表项也要摘掉 —— 否则侧边栏里那条会话还能点，点了只会得到「进程已结束」。
      runtimeManager?.update(runtimeId, { streaming: false, busy: false });
      // 活动运行时先同步清掉（`dispose` 是异步的，中间这几微秒里仍有 IPC 会打进来，
      // 那时 `currentWorkspace()` / 广播应该已经当作「没有活动运行时」处理）。
      if (activeRuntimeId === runtimeId) activeRuntimeId = null;
      if (runtimeManager?.get(runtimeId)) {
        void runtimeManager.dispose(runtimeId).then((closed) => {
          if (closed) broadcast(IPC_RUNTIME_EVENT.INFO, { id: runtimeId, closed: true as const });
        });
      }
    }
  });
  // stderr 只是诊断：非活动运行时的 stderr 不该占 IPC（后台进程刷屏时尤其明显）。
  service.onStderr((chunk) => {
    if (runtimeId !== activeRuntimeId) return;
    broadcast(IPC_RUNTIME_EVENT.STDERR, { runtimeId, chunk });
  });
  service.onExtensionUi((request) => {
    broadcast(IPC_RUNTIME_EVENT.EXT_UI, { runtimeId, request });
    // 只有**需要回答**的请求才算「有任务」（圆点亮着、切走不回收）。
    // notify / setStatus 这类一次性通知不阻塞扩展命令，不能拿它们点圆点 ——
    // 否则 notify 之后没有对应的回答事件，圆点会一直亮着（实测踩到过）。
    runtimeManager?.update(runtimeId, {
      busy:
        service.getPendingExtensionUi().length > 0 ||
        service.isBashRunning?.() === true,
    });
  });
}

/**
 * 运行时相关 IPC（§7.12）。
 *
 * 所有会话级命令都通过 runtimeId 路由：主进程用它找到对应子进程，
 * 因此切到别的会话不会打断后台运行。
 */
function registerRuntimeHandlers(): void {
  const manager = runtimeManager;
  const store = configStore;
  if (!manager || !store) throw new Error(tm("main.serviceNotReady"));

  /**
   * 启动参数：会话目录、附加指令、可选会话文件。
   *
   * `@` 引用的展开与新建会话的 cwd 决议都沿用单运行时时代的逻辑，
   * 只是现在每个运行时各自算一遍。
   */
  const startRuntime = async (
    service: PiService,
    target: {
      workspace: string;
      sessionFile?: string;
      host?: string;
      remotePiPath?: string;
      remotePathPrefix?: string;
      extraCliArgs?: string[];
    },
  ): Promise<SessionState> => {
    // host 决定传输层：有它就走 `ssh <host> …`，否则本地子进程（§4.2）。
    const result = await service.start({
      cwd: target.workspace,
      host: target.host,
      remotePiPath: target.remotePiPath,
      remotePathPrefix: target.remotePathPrefix,
      extraCliArgs: target.extraCliArgs,
    });
    if (target.sessionFile) {
      const switched = await service.switchSession(target.sessionFile);
      if (!switched.cancelled) {
        const state = await service.getState();
        return state;
      }
    }
    return result.state;
  };

  ipcMain.handle(IPC_RUNTIME.LIST, () => manager.list());

  /**
   * 回收一个「空闲」运行时。
   *
   * 只有**有任务在跑**的会话才算运行态（§7.12）：其余的子进程切走后立即停掉，
   * 下次打开该会话时再 `ensure` 重新起（会重新载入会话文件，内容不丢）。
   *
   * @param runtimeId 运行时 id。
   * @returns 真的回收了返回 true。
   */
  const recycleIfIdle = async (runtimeId: string): Promise<boolean> => {
    // 有任务（生成中 / 等用户回答扩展 UI）、正在启动、刚被点开的都不回收（`canRecycle`）。
    if (!manager.canRecycle(runtimeId)) return false;
    // 附属资源（合帧器等）由 manager.dispose 统一清理，这里不再单独处理。
    await manager.dispose(runtimeId);
    broadcast(IPC_RUNTIME_EVENT.INFO, { id: runtimeId, closed: true as const });
    return true;
  };

  /**
   * 回收除 `keepId` 之外所有**空闲**的运行时。
   *
   * 「运行态」只属于有任务的会话；空闲的子进程没有保留价值，切走即回收，
   * 下次打开该会话时再 `ensure` 重新起（重新载入会话文件，内容不丢）。
   *
   * 并行而不是逐个 await：每次停在 `STOP_GRACE_MS`（2s）上限以内的等待串起来，
   * 会直接拖慢一次切会话的 IPC 返回（用户看到的是输入框一直被禁用）。
   *
   * @param keepId 要保留的运行时（当前活动 / 刚创建的）。
   */
  const recycleIdleExcept = async (keepId: string | null): Promise<void> => {
    const targets = manager.list().filter((info) => info.id !== keepId);
    await Promise.all(targets.map((info) => recycleIfIdle(info.id)));
  };

  ipcMain.handle(IPC_RUNTIME.SET_PINNED, (_event, runtimeIds: unknown) => {
    // 渲染层传来的列表不可信：只接受字符串数组，且 manager 内只保留真实存在的 id。
    if (!Array.isArray(runtimeIds)) return;
    manager.setPinnedRuntimeIds(
      runtimeIds.slice(0, 1000).filter((id): id is string => typeof id === "string"),
    );
  });

  ipcMain.handle(IPC_RUNTIME.SET_ACTIVE, async (_event, runtimeId: string | null) => {
    // 渲染层传来的 id 不可信：不存在的 id **直接忽略**，不能当成「没有活动运行时」——
    // 那样会顺手把当前空闲的运行时全部回收，界面于是显示「未连接」（实测踩到过）。
    const entry = runtimeId ? manager.get(runtimeId) : undefined;
    if (runtimeId && !entry) return;
    activeRuntimeId = runtimeId;
    // 活动会话面板直接 activate 已有运行时不经过 ensure；本机切 workspace 时
    // 同步 lastWorkspace，否则下次启动仍回到旧 workspace（评审发现）。
    if (entry && !entry.host) await store.setLastWorkspace(entry.workspace);
    // 认领即解除保护窗口：之后由「活动运行时」这层身份保护它（回收永远跳过活动项）。
    if (runtimeId) manager.acknowledge(runtimeId);
    await recycleIdleExcept(activeRuntimeId);
  });

  /**
   * 远端探测缓存（§4.2）。
   *
   * 探测本身是一次 ssh 往返（建连就要几百毫秒），而 `ensure` 在切换会话时
   * 可能连着触发多次；这里按主机缓存结果，避免每开一个会话都重新探测。
   * 失败同样缓存但只存 30s：用户去配好密钥后不必重启应用。
   */
  /**
   * ssh 别名白名单：只允许安全字符，且不得以 `-` 开头。
   *
   * `spawn("ssh", [host, …])` 里 host 是一个独立参数，但 ssh 会把**以 `-` 开头**
   * 的参数当作选项（`-oProxyCommand=…` 就能在本机执行命令）。因此渲染层传来的
   * 主机名必须既在 ssh config 里、又符合这个字符集。
   *
   * @param host 候选别名。
   * @returns 合法时 true。
   */

  /**
   * 校验并返回 host；不合法时抛出可读错误。
   *
   * @param host 渲染层传来的主机名。
   * @returns 通过校验的别名。
   */
  const assertKnownHost = async (host: string): Promise<string> => {
    if (!isValidSshAlias(host)) throw new Error(tm("main.sshHostInvalid", { host }));
    // 自定义主机（§4.2）：来自应用自己的 config.json，不走 ~/.ssh/config。
    if (store.current().remote.customHosts.some((item) => item.name === host)) return host;
    const known = (await listSshHosts()).hosts;
    if (!known.includes(host)) throw new Error(tm("main.sshHostUnknown", { host }));
    return host;
  };

  const probeCache = new Map<string, { at: number; result: RemoteProbeResult }>();
  const PROBE_TTL_MS = 5 * 60_000;
  const PROBE_FAIL_TTL_MS = 30_000;
  const PROBE_FAIL_MAX_TTL_MS = 5 * 60_000;

  /** 失败主机探测次数：失败时按 30s→60s→…→5min 退避，避免大量离线主机每 30s 都重连。 */
  const probeFailures = new Map<string, number>();

  /** 同一主机的探测进行中的 Promise：并发 `ensure` 只起一条 ssh。 */
  const probeInflight = new Map<string, Promise<RemoteProbeResult>>();

  /**
   * 取得一台远端主机的探测结果（带缓存与失败退避）。
   *
   * @param host ssh 别名。
   * @param force 用户显式重试时绕过缓存（失败退避也绕过）。
   * @returns 探测结果（失败时 `ok:false`）。
   */
  const probeHost = async (host: string, force = false): Promise<RemoteProbeResult> => {
    const cached = probeCache.get(host);
    const failures = probeFailures.get(host) ?? 0;
    const failTtl = Math.min(
      PROBE_FAIL_TTL_MS * 2 ** Math.min(failures, 4),
      PROBE_FAIL_MAX_TTL_MS,
    );
    const ttl = cached?.result.ok ? PROBE_TTL_MS : failTtl;
    if (!force && cached && Date.now() - cached.at < ttl) return cached.result;

    // 并发合并：连点两个远端会话时不该起两条 ssh（一路探测要 1–3s）。
    const inflight = probeInflight.get(host);
    if (inflight) return inflight;

    const task = probeRemote(host)
      .then((result) => {
        probeCache.set(host, { at: Date.now(), result });
        if (result.ok) probeFailures.delete(host);
        else probeFailures.set(host, Math.min(failures + 1, 4));
        return result;
      })
      .finally(() => {
        probeInflight.delete(host);
      });
    probeInflight.set(host, task);
    return task;
  };

  /**
   * 作废某台主机的探测缓存。
   *
   * 远端 `pi update` / 换安装路径后，缓存里的旧 `remotePiPath` 会让启动直接失败；
   * 主进程在「远端启动失败」时调用它，下一次 `ensure` 就会重新探测。
   *
   * @param host ssh 别名。
   */
  const invalidateProbe = (host: string): void => {
    probeCache.delete(host);
    probeFailures.delete(host);
  };

  // ---- 远程主机（§4.2）：只读发现 + 列表，不提供任何写操作 ----
  ipcMain.handle(IPC.SSH_HOSTS, async () => (await listSshHosts()).hosts);

  /** 远程会话列表的短 TTL 缓存：30s 轮询不该每次都付一遍扫描代价。 */
  const remoteSessionsCache = new Map<string, { at: number; payload: RemoteHostSessions }>();
  const REMOTE_SESSIONS_TTL_MS = 10_000;
  /**
   * 同一主机的会话列表请求并发合并：启动批量加载 / 轮询 / 手动刷新不各自起 ssh。
   *
   * `force` 任务不与非 force 轮询共用；`generation` 保证主机配置变化后不会拼到旧任务。
   */
  const remoteSessionsInflight = new Map<
    string,
    { generation: number; force: boolean; task: Promise<RemoteHostSessions> }
  >();
  /** 自定义主机配置版本：编辑 / 删除后在飞旧请求不能把旧结果写回缓存。 */
  const remoteSessionsGeneration = new Map<string, number>();
  /** 每台主机最近启动的请求序号：多个并存任务中只有最新请求可以写缓存。 */
  const remoteSessionsEpoch = new Map<string, number>();

  /**
   * 自定义 SSH 主机管理（§4.2）。
   *
   * 只写应用自己的 config.json 与加密凭据文件；不触碰 ~/.ssh/config 或 Pi 配置。
   * 保存/删除后清掉该主机的探测与会话缓存，让下一次连接立刻用新参数。
   *
   * @param host 主机键。
   */
  const invalidateHostCaches = (host: string): void => {
    probeCache.delete(host);
    probeFailures.delete(host);
    probeInflight.delete(host);
    remoteSessionsCache.delete(host);
    remoteSessionsInflight.delete(host);
    remoteSessionsGeneration.set(host, (remoteSessionsGeneration.get(host) ?? 0) + 1);
    // 自定义主机换了地址 / 端口 / 凭据时，旧主机的远程文件列表也要作废。
    invalidateRemoteFileList(host);
  };

  /**
   * 把字段校验错误映射成可读主进程文案。
   *
   * @param field 失败字段。
   * @returns 已翻译文案。
   */
  const customHostErrorFor = (field: string): string => {
    switch (field) {
      case "name":
        return tm("main.sshHostNameInvalid");
      case "hostname":
        return tm("main.sshHostnameInvalid");
      case "port":
        return tm("main.sshPortInvalid");
      case "username":
        return tm("main.sshUsernameInvalid");
      case "identityFile":
        return tm("main.sshIdentityInvalid");
      case "proxyJump":
        return tm("main.sshProxyJumpInvalid");
      case "hostKeyPolicy":
        return tm("main.sshHostKeyPolicyInvalid");
      default:
        return tm("main.sshConnectionInvalid");
    }
  };

  /**
   * 解析密码 / 口令字段：字符串非空=设置/替换、null=清除、undefined/空串=保持。
   * 超长、换行或 NUL 一律拒绝（askpass 逐行输出，含换行会把口令截断）。
   */
  const parseSecretInput = (
    raw: unknown,
    invalidKey: "main.sshPasswordInvalid" | "main.sshPassphraseInvalid",
  ):
    | { ok: true; change: string | null | undefined }
    | { ok: false; error: string } => {
    if (raw === undefined) return { ok: true, change: undefined };
    if (raw === null) return { ok: true, change: null };
    if (typeof raw !== "string") return { ok: false, error: tm("main.sshConnectionInvalid") };
    if (raw.length > 4096) return { ok: false, error: tm(invalidKey) };
    if (/[\r\n\0]/u.test(raw)) return { ok: false, error: tm(invalidKey) };
    return { ok: true, change: raw === "" ? undefined : raw };
  };

  /** 把安全存储的失败映射成可读文案。 */
  const secretErrorText = (error: unknown): string => {
    const detail = error instanceof Error ? error.message : String(error);
    return detail === "SSH_SECRET_UNAVAILABLE" ? tm("main.sshSecretUnavailable") : detail;
  };

  ipcMain.handle(IPC_SSH.LIST, () =>
    store.current().remote.customHosts.map((profile) => ({
      ...profile,
      hasPassword: sshCredentials?.has(profile.name) === true,
      hasPassphrase: sshCredentials?.hasPassphrase(profile.name) === true,
    })),
  );

  ipcMain.handle(IPC_SSH.PICK_IDENTITY, async (event) => {
    const window = BrowserWindow.fromWebContents(event.sender);
    const options: Electron.OpenDialogOptions = {
      title: tm("main.dialogPickIdentity"),
      properties: ["openFile", "showHiddenFiles"],
    };
    const result = window
      ? await dialog.showOpenDialog(window, options)
      : await dialog.showOpenDialog(options);
    return result.canceled || result.filePaths.length === 0 ? null : result.filePaths[0];
  });

  ipcMain.handle(IPC_SSH.SAVE, async (_event, rawInput: unknown) => {
    try {
      if (!rawInput || typeof rawInput !== "object" || Array.isArray(rawInput)) {
        return { ok: false as const, error: tm("main.sshConnectionInvalid") };
      }
      const input = rawInput as {
        profile?: unknown;
        password?: unknown;
        passphrase?: unknown;
        editing?: unknown;
      };
      const validation = validateCustomSshHost(input.profile);
      if (!validation.ok) {
        return { ok: false as const, error: customHostErrorFor(validation.field) };
      }
      const profile = validation.profile;
      const editing = input.editing === true;
      const existing = store.current().remote.customHosts;
      const exists = existing.some((item) => item.name === profile.name);
      if (editing && !exists) {
        return { ok: false as const, error: tm("main.sshHostNotFound", { name: profile.name }) };
      }
      if (!editing && exists) {
        return { ok: false as const, error: tm("main.sshHostNameTaken", { name: profile.name }) };
      }
      if (!editing) {
        const known = (await listSshHosts()).hosts;
        if (known.includes(profile.name)) {
          return { ok: false as const, error: tm("main.sshHostNameTaken", { name: profile.name }) };
        }
      }

      const passwordParsed = parseSecretInput(input.password, "main.sshPasswordInvalid");
      if (!passwordParsed.ok) return { ok: false as const, error: passwordParsed.error };
      const passphraseParsed = parseSecretInput(input.passphrase, "main.sshPassphraseInvalid");
      if (!passphraseParsed.ok) return { ok: false as const, error: passphraseParsed.error };
      const passwordChange = passwordParsed.change;
      const passphraseChange = passphraseParsed.change;

      const previousPassword = sshCredentials?.get(profile.name);
      const previousPassphrase = sshCredentials?.getPassphrase(profile.name);
      const restoreSecrets = async (): Promise<void> => {
        if (!sshCredentials) return;
        try {
          if (previousPassword === undefined) await sshCredentials.delete(profile.name);
          else await sshCredentials.set(profile.name, previousPassword);
          if (previousPassphrase === undefined) await sshCredentials.deletePassphrase(profile.name);
          else await sshCredentials.setPassphrase(profile.name, previousPassphrase);
        } catch {
          // 回滚失败不覆盖原始错误。
        }
      };

      if (passwordChange !== undefined || passphraseChange !== undefined) {
        if (!sshCredentials) {
          return { ok: false as const, error: tm("main.sshSecretUnavailable") };
        }
        try {
          if (passwordChange === null) await sshCredentials.delete(profile.name);
          else if (typeof passwordChange === "string") {
            await sshCredentials.set(profile.name, passwordChange);
          }
          if (passphraseChange === null) await sshCredentials.deletePassphrase(profile.name);
          else if (typeof passphraseChange === "string") {
            await sshCredentials.setPassphrase(profile.name, passphraseChange);
          }
        } catch (error) {
          await restoreSecrets();
          return { ok: false as const, error: secretErrorText(error) };
        }
      }

      const next = exists
        ? existing.map((item) => (item.name === profile.name ? profile : item))
        : [...existing, profile];
      try {
        await store.update({ remote: { customHosts: next } });
      } catch (error) {
        // 配置写入失败时回滚刚改的密码 / 口令，避免两者不一致。
        if (passwordChange !== undefined || passphraseChange !== undefined) {
          await restoreSecrets();
        }
        throw error;
      }
      invalidateHostCaches(profile.name);
      return { ok: true as const, name: profile.name };
    } catch (error) {
      return {
        ok: false as const,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  });

  ipcMain.handle(IPC_SSH.TEST, async (_event, rawInput: unknown) => {
    try {
      if (!rawInput || typeof rawInput !== "object" || Array.isArray(rawInput)) {
        return { ok: false as const, error: tm("main.sshConnectionInvalid") };
      }
      const input = rawInput as {
        profile?: unknown;
        password?: unknown;
        passphrase?: unknown;
        editing?: unknown;
      };
      const validation = validateCustomSshHost(input.profile);
      if (!validation.ok) {
        return { ok: false as const, error: customHostErrorFor(validation.field) };
      }
      const profile = validation.profile;
      const editing = input.editing === true;

      /**
       * 测试连接时的凭据决议：
       * - 填了非空字符串：用本次输入；
       * - 显式 null：按「清除」测试，不回退到已保存值；
       * - 留空 / 未传且正在编辑：沿用已保存值；新建则无。
       */
      const resolveTestSecret = (
        raw: unknown,
        saved: string | undefined,
        invalidKey: "main.sshPasswordInvalid" | "main.sshPassphraseInvalid",
      ):
        | { ok: true; value: string | undefined }
        | { ok: false; error: string } => {
        if (raw === null) return { ok: true, value: undefined };
        if (raw === undefined || raw === "") {
          return { ok: true, value: editing ? saved : undefined };
        }
        const parsed = parseSecretInput(raw, invalidKey);
        if (!parsed.ok) return parsed;
        return { ok: true, value: typeof parsed.change === "string" ? parsed.change : undefined };
      };

      const password = resolveTestSecret(
        input.password,
        editing ? sshCredentials?.get(profile.name) : undefined,
        "main.sshPasswordInvalid",
      );
      if (!password.ok) return { ok: false as const, error: password.error };
      const passphrase = resolveTestSecret(
        input.passphrase,
        editing ? sshCredentials?.getPassphrase(profile.name) : undefined,
        "main.sshPassphraseInvalid",
      );
      if (!passphrase.ok) return { ok: false as const, error: passphrase.error };

      const target = resolveSshTargetFrom(
        profile.name,
        [profile],
        () => password.value,
        () => passphrase.value,
      );
      const result = await runSshTarget(target, "uname -s 2>/dev/null || printf ok", {
        timeoutMs: 8000,
        connectTimeoutSec: 8,
      });
      if (result.timedOut) {
        return { ok: false as const, error: tm("main.sshTestTimeout", { seconds: 8 }) };
      }
      if (result.spawnError) {
        return {
          ok: false as const,
          error: tm("main.sshTestFailed", { detail: result.spawnError }),
        };
      }
      if (result.code !== 0) {
        // Windows OpenSSH 的默认 shell 不支持 POSIX 测试命令（uname / printf），
        // 但 SSH 连接本身可能已经成功：非 255（ssh 连接失败）时用 PowerShell 复测。
        if (result.code !== 255) {
          const windows = await runSshTarget(
            target,
            buildPowerShellCommand('Write-Output "Windows"'),
            { timeoutMs: 8000, connectTimeoutSec: 8 },
          );
          if (windows.timedOut) {
            return {
              ok: false as const,
              error: tm("main.sshTestTimeout", { seconds: 8 }),
            };
          }
          if (windows.spawnError) {
            return {
              ok: false as const,
              error: tm("main.sshTestFailed", { detail: windows.spawnError }),
            };
          }
          const windowsInfo = windows.stdout
            .split(/\r?\n/u)
            .map((line) => line.trim())
            .filter((line) => line !== "")
            .pop();
          if (windows.code === 0 && windowsInfo === "Windows") {
            return { ok: true as const, info: windowsInfo };
          }
        }
        const detail =
          summarizeSshError(result.stderr) ||
          summarizeSshError(result.stdout) ||
          `exit ${result.code ?? "?"}`;
        return { ok: false as const, error: tm("main.sshTestFailed", { detail }) };
      }
      const info = result.stdout
        .split(/\r?\n/u)
        .map((line) => line.trim())
        .filter((line) => line !== "")
        .pop();
      return { ok: true as const, info: info ?? "ok" };
    } catch (error) {
      return {
        ok: false as const,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  });

  ipcMain.handle(IPC_SSH.REMOVE, async (_event, rawName: unknown) => {
    try {
      if (typeof rawName !== "string" || !isValidSshAlias(rawName)) {
        return { ok: false as const, error: tm("main.sshHostNameInvalid") };
      }
      const existing = store.current().remote.customHosts;
      if (!existing.some((item) => item.name === rawName)) {
        return { ok: false as const, error: tm("main.sshHostNotFound", { name: rawName }) };
      }
      const previousPassword = sshCredentials?.get(rawName);
      const previousPassphrase = sshCredentials?.getPassphrase(rawName);

      // 先删凭据：失败时保留主机配置，避免「主机已删但加密凭据残留」且无法重试清理。
      if (sshCredentials) {
        try {
          await sshCredentials.deleteAll(rawName);
        } catch (error) {
          return { ok: false as const, error: secretErrorText(error) };
        }
      }

      try {
        await store.update({
          remote: { customHosts: existing.filter((item) => item.name !== rawName) },
        });
      } catch (error) {
        // 配置写入失败时尽力恢复刚才删除的凭据，避免两者不一致。
        if (sshCredentials) {
          try {
            if (previousPassword !== undefined) {
              await sshCredentials.set(rawName, previousPassword);
            }
            if (previousPassphrase !== undefined) {
              await sshCredentials.setPassphrase(rawName, previousPassphrase);
            }
          } catch {
            // 回滚失败不覆盖原始错误。
          }
        }
        throw error;
      }
      invalidateHostCaches(rawName);
      return { ok: true as const, name: rawName };
    } catch (error) {
      return {
        ok: false as const,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  });

  ipcMain.handle(
    IPC.SSH_SESSIONS,
    async (_event, host: string, force?: boolean): Promise<RemoteHostSessions> => {
      const cached = remoteSessionsCache.get(host);
      if (force !== true && cached && Date.now() - cached.at < REMOTE_SESSIONS_TTL_MS) {
        return cached.payload;
      }

      const generation = remoteSessionsGeneration.get(host) ?? 0;
      const forceScan = force === true;
      const existing = remoteSessionsInflight.get(host);
      if (existing && existing.generation === generation && (!forceScan || existing.force)) {
        return existing.task;
      }

      const epoch = (remoteSessionsEpoch.get(host) ?? 0) + 1;
      remoteSessionsEpoch.set(host, epoch);
      let task: Promise<RemoteHostSessions>;
      task = (async (): Promise<RemoteHostSessions> => {
        // 渲染层传来的 host 不可信：只允许 ssh config 里真实存在、且字符集合法的别名。
        try {
          await assertKnownHost(host);
        } catch (error) {
          return {
            host,
            ok: false,
            sessions: [],
            error: error instanceof Error ? error.message : String(error),
          };
        }

        // 用户显式刷新（force）可绕过失败探测退避；30s 轮询走缓存。
        const probe = await probeHost(host, forceScan);
        if (!probe.ok) {
          return { host, ok: false, sessions: [], error: probe.error ?? tm("main.sshUnreachable") };
        }

        const listed = await listRemoteSessions(host, probe.os);
        if (!listed.ok) {
          return { host, ok: false, sessions: [], error: listed.error ?? tm("main.sshUnreachable") };
        }

        // 远端行 → 会话摘要。缺 metadata 时由渲染层退回「按时间显示」（§7.7）。
        const sessions = listed.rows.map((row) => ({
          path: row.path,
          id: row.path.replace(/^.*[\\/]/u, "").replace(/\.jsonl$/u, ""),
          cwd: row.cwd ?? "",
          timestamp: new Date(row.updatedAt).toISOString(),
          updatedAt: new Date(row.updatedAt).toISOString(),
          name: row.name,
          // 远端绝大多数会话没有 session_info，靠首条用户消息预览作为标签（§7.7）。
          preview: row.preview,
          size: row.size,
        }));

        const payload: RemoteHostSessions = { host, ok: true, sessions };
        if (
          (remoteSessionsGeneration.get(host) ?? 0) === generation &&
          remoteSessionsEpoch.get(host) === epoch
        ) {
          remoteSessionsCache.set(host, { at: Date.now(), payload });
        }
        return payload;
      })().finally(() => {
        if (remoteSessionsInflight.get(host)?.task === task) remoteSessionsInflight.delete(host);
      });

      remoteSessionsInflight.set(host, { generation, force: forceScan, task });
      return task;
    },
  );

  ipcMain.handle(
    IPC.SSH_PREPARE,
    async (_event, host: string, path: string, create?: boolean) => {
      // host 必须在 ssh config 里（与 SSH_SESSIONS 同一套白名单）。
      try {
        await assertKnownHost(host);
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) };
      }
      return prepareRemoteWorkspace(host, path, create !== false);
    },
  );

  /**
   * 最近一次 ensure 的序号。
   *
   * 用户快速点 A 再点 B 时，先发的 A 可能最后才完成（远端探测 1–3s）；
   * 若按「谁最后返回谁写」，活动运行时会变成 A、`lastWorkspace` 也回写成 A。
   * 只有序号仍是最新的那次才允许写这两个状态。
   */
  let ensureSeq = 0;

  ipcMain.handle(IPC_RUNTIME.ENSURE, async (_event, target: RuntimeTarget) => {
    const seq = ++ensureSeq;
    // 远程目标不做本机的路径校验 / realpath / 建目录：那些都是「在本机」的规则，
    // 远端目录是否存在由 ssh 与远端 pi 自己决定（失败信息会从 stderr 回来）。
    // 但 **host 必须来自 ssh config 且是合法别名**：`ssh <host> …` 里以 `-` 开头的值
    // 会被当成 ssh 选项（`-oProxyCommand=…`），等于本机任意命令执行（§10）。
    const host = target.host?.trim() || undefined;
    if (host !== undefined) await assertKnownHost(host);

    let prepared: { ok: true; path: string } | { ok: false; error: string };
    if (host === undefined) {
      prepared = await prepareWorkspace(target.workspace, {
        create: target.createDirectory !== false,
      });
    } else {
      // 远端同样过一遍 prepare：拒绝相对路径、拦截 Pi 配置目录（含 `.pi` 的符号链接
      // 会在 `pwd -P` 后暴露），并把路径规范化 —— 否则 `~/proj` 与 `/home/u/proj`
      // 会被算成两个运行时键（§7.12）。
      prepared = await prepareRemoteWorkspace(host, target.workspace, target.createDirectory !== false);
    }
    if (!prepared.ok) throw new Error(prepared.error);

    // 远程先探测：拿远端 OS（供会话列表选 stat 方言）与可用的 pi 绝对路径。
    // 连不上 / 远端没有 pi 时**当场报错**，而不是让用户等一个必然失败的启动。
    let remotePiPath: string | undefined;
    let remotePathPrefix: string | undefined;
    if (host) {
      const probe = await probeHost(host);
      if (!probe.ok) throw new Error(`${host}: ${probe.error ?? "无法连接"}`);
      if (!probe.piPath) throw new Error(`${host}: 远端找不到可运行的 pi（已检查 ~/.pi/agent/bin、PATH、nvm）`);
      remotePiPath = probe.piPath;
      remotePathPrefix = probe.pathPrefix;
    }

    /** 启动（或复用）目标会话；并发同名启动已由 `ensure` 合并。 */
    const boot = () =>
      manager.ensure(
        {
          workspace: prepared.path,
          sessionFile: target.sessionFile,
          freshKey: target.freshKey,
          host,
          remotePiPath,
          remotePathPrefix,
        },
        startRuntime,
      );

    let result = await boot().catch((error: unknown) => {
      // 远端启动失败多半是探测缓存里的路径过期了：作废它，下次重探。
      if (host) invalidateProbe(host);
      throw error;
    });
    // 兜底：启动期间进程可能已经退出（带 `--session` 的会话文件被删、pi 崩掉），
    // 那种情况下 `ensure` 内部已经摘除了条目，这里用同一参数再试一次 ——
    // 否则界面会拿到一个不存在的 runtimeId，之后每条命令都报「运行时已结束」。
    if (!manager.get(result.info.id)) result = await boot();

    const { info, state } = result;
    // 路径没变时 `setLastWorkspace` 直接返回，不会每次都写盘（§9.2）。
    // 远端路径**不写**：`lastWorkspace` 是本机启动的决议输入（§7.10）。
    // 只有最新一次 ensure 才能写活动状态（见 `ensureSeq`）。
    if (seq === ensureSeq) {
      if (!host) await store.setLastWorkspace(prepared.path);
      activeRuntimeId = info.id;
    }
    // 这里**不做** `acknowledge`：要等渲染层真的切过去（`set_active`）再解保护，
    // 否则一条迟到的 `set_active(旧)` 会把这个刚建好的运行时当成空闲回收掉。
    broadcast(IPC_RUNTIME_EVENT.INFO, info);
    // 新建/切到某个会话后，其它空闲会话的进程立即回收。
    await recycleIdleExcept(info.id);
    return { info, state };
  });

  ipcMain.handle(
    IPC_RUNTIME.RELOAD,
    async (_event, runtimeId: string, options?: { approve?: boolean }) => {
    const entry = requireRuntime(runtimeId);
    const workspace = entry.workspace;
    const sessionFile = entry.sessionFile;
    // 未落盘的会话靠 `freshKey` 与同 workspace 的其它新会话区分；
    // 重载时丢了它，键会塌回 `<ws>#new`，可能复用到另一个会话的进程。
    const freshKey = entry.freshKey;
    // 远程运行时重载时不能走本机的路径校验/realpath（§4.2）。
    const host = entry.host;
    // 远端 pi 的绝对路径必须带上：非交互 ssh 的 PATH 里没有它，
    // 不带就会在「重载资源」后再起不来，会话从侧栏掉线（评审发现）。
    const reloadProbe = host ? await probeHost(host) : undefined;
    const remotePiPath = host ? entry.remotePiPath ?? reloadProbe?.piPath : undefined;
    const remotePathPrefix = host ? entry.remotePathPrefix ?? reloadProbe?.pathPrefix : undefined;
    if (host && remotePiPath === undefined) throw new Error(`${host}: ${tm("main.sshUnreachable")}`);

    // RPC 没有「重载资源」的命令：重启子进程是最接近的等价物（Pi 启动时会重新
    // 读取扩展 / 技能 / 模板 / AGENTS.md / 设置）。会话文件保留，因此消息不丢。
    await manager.dispose(runtimeId);
    if (activeRuntimeId === runtimeId) activeRuntimeId = null;
    // 与 DISPOSE 对齐：旧进程已经不在了，必须告诉渲染层，否则它会继续用
    // 一个「看起来正常但每条命令都失败」的 id（reload 失败时尤其明显）。
    broadcast(IPC_RUNTIME_EVENT.INFO, { id: runtimeId, closed: true });

    const prepared: { ok: true; path: string } | { ok: false; error: string } = host
      ? await prepareRemoteWorkspace(host, workspace, false)
      : await prepareWorkspace(workspace);
    if (!prepared.ok) throw new Error(prepared.error);

    const { info, state } = await manager.ensure(
      {
        workspace: prepared.path,
        sessionFile,
        freshKey,
        host,
        remotePiPath,
        remotePathPrefix,
        // `/trust`：用 `--approve` 重启，本次运行信任项目本地文件（不写任何配置）。
        extraCliArgs: options?.approve === true ? ["--approve"] : undefined,
      },
      startRuntime,
    );
    activeRuntimeId = info.id;
    // `lastWorkspace` 只记录**本机**目录：它是下次启动的决议输入，
    // 写入远端路径会让本地启动去校验一个不存在的目录（§7.10）。
    if (!host) await store.setLastWorkspace(prepared.path);
    broadcast(IPC_RUNTIME_EVENT.INFO, info);
    await recycleIdleExcept(info.id);
    return { info, state };
  });
  ipcMain.handle(IPC_RUNTIME.DISPOSE, async (_event, runtimeId: string) => {
    const entry = manager.get(runtimeId);
    if (entry) {
      // 先尝试有序中止：避免留下正在跑的工具进程（合帧器的收尾在 dispose 里做）。
      //
      // 必须给 abort 设上限：`abort` 走的是普通请求通道（超时 120s），
      // 一个卡死的后台会话会让「结束运行」按钮转两分钟，用户只能强退应用。
      // 到点就直接停进程 —— 会话已经落盘，剩下的收尾由 Pi 自己处理。
      await Promise.race([
        entry.service.abort().catch(() => undefined),
        new Promise<void>((resolve) => setTimeout(resolve, DISPOSE_ABORT_TIMEOUT_MS)),
      ]);
    }
    await manager.dispose(runtimeId);
    if (activeRuntimeId === runtimeId) activeRuntimeId = null;
    broadcast(IPC_RUNTIME_EVENT.INFO, { id: runtimeId, closed: true as const });
  });

  /**
   * 发送前展开 `@路径`（§7.1）。
   *
   * @param runtimeId 运行时 id。
   * @param text 原始文本。
   * @returns 展开后的文本。
   */
  const withMentions = async (runtimeId: string, text: string): Promise<string> => {
    const entry = requireRuntime(runtimeId);
    // 远程 workspace 是本机看不到的 POSIX 路径：本机的 stat/readFile 必然失败，
    // `@file` 会被原样发给模型（等于静默失效）。改成走 ssh 读取（§4.2）。
    const result = entry.host
      ? await expandRemoteFileMentions(text, entry.host, entry.workspace)
      : await expandFileMentions(text, entry.workspace);
    if (result.skipped.length > 0) {
      const detail = result.skipped.map((item) => `${item.token}(${item.reason})`).join(", ");
      entry.service.emitStderrMessage(`[mention] 未能展开：${detail}\n`);
    }
    return result.text;
  };

  ipcMain.handle(IPC_RUNTIME.PROMPT, async (_event, runtimeId: string, message: string) =>
    requireRuntime(runtimeId).service.prompt(await withMentions(runtimeId, message)),
  );
  ipcMain.handle(IPC_RUNTIME.STEER, async (_event, runtimeId: string, message: string) =>
    requireRuntime(runtimeId).service.steer(await withMentions(runtimeId, message)),
  );
  ipcMain.handle(IPC_RUNTIME.FOLLOW_UP, async (_event, runtimeId: string, message: string) =>
    requireRuntime(runtimeId).service.followUp(await withMentions(runtimeId, message)),
  );
  ipcMain.handle(IPC_RUNTIME.ABORT, (_event, runtimeId: string) =>
    requireRuntime(runtimeId).service.abort(),
  );
  ipcMain.handle(IPC_RUNTIME.ABORT_RETRY, (_event, runtimeId: string) =>
    requireRuntime(runtimeId).service.abortRetry(),
  );
  ipcMain.handle(IPC_RUNTIME.BASH, async (_event, runtimeId: string, command: unknown) => {
    // 渲染层不可信（§10）：命令必须是字符串，且给个长度上限
    // （误粘贴整份文件会变成一条超长命令行）。
    if (typeof command !== "string" || command.trim() === "") {
      throw new Error(tm("main.invalidArgument"));
    }
    // 超长**拒绝**而不是截断：截断会执行一条与用户输入不同的命令
    // （`rm -rf …/build` 被切在中间就变成 `rm -rf …/bu`），而且卡片显示的仍是原文。
    if (command.length > BASH_COMMAND_LIMIT) {
      throw new Error(tm("main.commandTooLong", { limit: BASH_COMMAND_LIMIT }));
    }
    const entry = requireRuntime(runtimeId);
    const task = entry.service.runBash(command);
    // 运行中标记为有任务：切到别的会话时 `canRecycle` 不能把这条 `!command` 回收杀掉。
    manager.refreshBusy(runtimeId);
    try {
      return await task;
    } finally {
      manager.refreshBusy(runtimeId);
    }
  });
  ipcMain.handle(IPC_RUNTIME.ABORT_BASH, (_event, runtimeId: string) =>
    requireRuntime(runtimeId).service.abortBash(),
  );
  ipcMain.handle(IPC_RUNTIME.CLEAR_QUEUE, (_event, runtimeId: string) =>
    requireRuntime(runtimeId).service.clearQueue(),
  );
  ipcMain.handle(IPC_RUNTIME.GET_STATUS, (_event, runtimeId: string) => {
    const entry = manager.get(runtimeId);
    return entry ? entry.service.getStatus() : ({ phase: "idle" } as const);
  });
  ipcMain.handle(IPC_RUNTIME.GET_STATE, async (_event, runtimeId: string) => {
    const state = await requireRuntime(runtimeId).service.getState();
    // 会话文件 / 名称 / 生成态随时可能变，这里顺手同步到运行时描述（侧边栏标记用）。
    manager.update(runtimeId, {
      sessionFile: state.sessionFile,
      title: state.sessionName,
      streaming: state.isStreaming,
    });
    return state;
  });
  ipcMain.handle(IPC_RUNTIME.GET_MESSAGES, (_event, runtimeId: string) =>
    requireRuntime(runtimeId).service.getMessages(),
  );
  ipcMain.handle(IPC_RUNTIME.LAST_ASSISTANT_TEXT, (_event, runtimeId: string) =>
    requireRuntime(runtimeId).service.getLastAssistantText(),
  );
  ipcMain.handle(IPC_RUNTIME.NEW_SESSION, async (_event, runtimeId: string) => {
    const result = await requireRuntime(runtimeId).service.newSession();
    // `null` 才是「清空」：传 `undefined` 在 update 里表示「不改这个字段」，
    // 早期就是这么写的，结果新会话仍挂着上一个会话文件（侧边栏会指错）。
    if (!result.cancelled) {
      manager.update(runtimeId, { sessionFile: null, title: undefined });
      // 会话文件变了就要告诉渲染层：侧边栏的圆点按 `sessionFile` 的文件名匹配，
      // 不推这一条，圆点会留在上一个会话上（或干脆消失）。
      const info = manager.info(runtimeId);
      if (info) broadcast(IPC_RUNTIME_EVENT.INFO, info);
    }
    return result;
  });
  ipcMain.handle(IPC_RUNTIME.SWITCH_SESSION, async (_event, runtimeId: string, path: string) => {
    const entry = requireRuntime(runtimeId);
    const result = await entry.service.switchSession(path);
    if (!result.cancelled) {
      manager.update(runtimeId, { sessionFile: path });
      // 会话的 cwd 决定该运行时的工作目录（§6.1）。
      // 远程会话的 cwd 来自远端 session header，本机 sessionIndex 里没有它；
      // 即便拿到了（`cwdForPath` 按文件名匹配本机索引），也不该写进 lastWorkspace（§7.10）。
      const cwd = entry.host ? null : await sessionIndex!.cwdForPath(path);
      if (cwd !== null) {
        if (cwd) {
          manager.moveTo(runtimeId, cwd);
          // §7.10：切换会话也会改 workspace，`lastWorkspace` 必须同步，
          // 否则下次启动仍回到旧项目（这条不经过重启路径，最容易漏）。
          await store.setLastWorkspace(cwd);
        }
      }
      // 会话文件与 workspace 都换了：推一次运行时描述，侧边栏按文件名匹配的
      // 「运行中」圆点才跟着搬过去（否则它还挂在切换前的那个会话上）。
      const info = manager.info(runtimeId);
      if (info) broadcast(IPC_RUNTIME_EVENT.INFO, info);
    }
    return result;
  });
  ipcMain.handle(IPC_RUNTIME.FORK_MESSAGES, (_event, runtimeId: string) =>
    requireRuntime(runtimeId).service.getForkMessages(),
  );
  // 分叉 / 复制为新会话：Pi 切到新的 sessionFile，运行时描述必须同步并广播，
  // 否则侧边栏会话键、运行中圆点与会话 tab 都会继续指着旧会话（§7.12、§7.16）。
  ipcMain.handle(IPC_RUNTIME.FORK, async (_event, runtimeId: string, entryId: unknown) => {
    // 渲染层不可信（§10）：entryId 必须是字符串，否则当作非法请求。
    if (typeof entryId !== "string" || entryId === "") {
      throw new Error(tm("main.invalidArgument"));
    }
    const entry = requireRuntime(runtimeId);
    const result = await entry.service.fork(entryId);
    if (!result.cancelled) {
      const state = await entry.service.getState();
      // fork 出来的是无名新会话：标题必须一起清掉，否则会挂着父会话名。
      manager.update(runtimeId, { sessionFile: state.sessionFile ?? null, title: null });
      const info = manager.info(runtimeId);
      if (info) broadcast(IPC_RUNTIME_EVENT.INFO, info);
    }
    return result;
  });
  ipcMain.handle(IPC_RUNTIME.CLONE, async (_event, runtimeId: string) => {
    const entry = requireRuntime(runtimeId);
    const result = await entry.service.clone();
    if (!result.cancelled) {
      const state = await entry.service.getState();
      manager.update(runtimeId, { sessionFile: state.sessionFile ?? null });
      const info = manager.info(runtimeId);
      if (info) broadcast(IPC_RUNTIME_EVENT.INFO, info);
    }
    return result;
  });
  ipcMain.handle(IPC_RUNTIME.TREE, (_event, runtimeId: string) =>
    requireRuntime(runtimeId).service.getTree(),
  );
  ipcMain.handle(
    IPC_RUNTIME.SET_SESSION_NAME,
    async (_event, runtimeId: string, name: string) => {
      // 名字会原样写进会话文件、再被侧边栏单行渲染：清洗与限长都在主进程做（§10）。
      const clean = sanitizeSessionName(name);
      if (clean === null) throw new Error(tm("main.sessionNameEmpty"));
      await requireRuntime(runtimeId).service.setSessionName(clean);
      manager.update(runtimeId, { title: clean });
    },
  );
  ipcMain.handle(IPC_RUNTIME.GET_MODELS, (_event, runtimeId: string) =>
    requireRuntime(runtimeId).service.getModels(),
  );
  ipcMain.handle(IPC_RUNTIME.CYCLE_MODEL, (_event, runtimeId: string) =>
    requireRuntime(runtimeId).service.cycleModel(),
  );
  ipcMain.handle(IPC_RUNTIME.CYCLE_THINKING_LEVEL, (_event, runtimeId: string) =>
    requireRuntime(runtimeId).service.cycleThinkingLevel(),
  );
  ipcMain.handle(
    IPC_RUNTIME.SET_MODEL,
    (_event, runtimeId: string, provider: string, modelId: string) =>
      requireRuntime(runtimeId).service.setModel(provider, modelId),
  );
  ipcMain.handle(IPC_RUNTIME.GET_THINKING_LEVELS, (_event, runtimeId: string) =>
    requireRuntime(runtimeId).service.getThinkingLevels(),
  );
  ipcMain.handle(IPC_RUNTIME.SET_THINKING_LEVEL, (_event, runtimeId: string, level: string) =>
    requireRuntime(runtimeId).service.setThinkingLevel(level),
  );
  ipcMain.handle(IPC_RUNTIME.SESSION_STATS, (_event, runtimeId: string) => {
    const entry = manager.get(runtimeId);
    return entry ? entry.service.getSessionStats() : null;
  });
  ipcMain.handle(IPC_RUNTIME.COMMANDS, (_event, runtimeId: string) => {
    const entry = manager.get(runtimeId);
    return entry ? entry.service.getCommands() : [];
  });
  // `@` 补全的文件列表：走带 TTL 的缓存。多会话并行下用户在会话之间来回切时，
  // 每次载入都会拉一次，而这个列表只在「目录真的变了」时才需要重扫。
  ipcMain.handle(IPC_RUNTIME.LIST_FILES, async (_event, runtimeId: string, force?: unknown) => {
    const entry = manager.get(runtimeId);
    if (!entry) return [];
    const refresh = force === true;
    // 远程 workspace 走 ssh 列文件：本机 `fs` 对远端路径只会返回空（§4.2）。
    if (entry.host) {
      const files = await listRemoteWorkspaceFiles(entry.host, entry.workspace, {
        force: refresh,
      });
      return files.map((path) => ({ path, isDirectory: false }));
    }
    return listWorkspaceFilesCached(entry.workspace, undefined, refresh);
  });
  ipcMain.handle(
    IPC_RUNTIME.COMPACT,
    (_event, runtimeId: string, customInstructions?: unknown) => {
      // 渲染层不可信（§10）：非字符串一律当作「没给指令」，
      // 否则 `.trim()` 会抛 TypeError，界面只会看到一句英文堆栈。
      const raw = typeof customInstructions === "string" ? customInstructions : undefined;
      // 这段文本会被拼进模型请求：给一个上限，避免误粘贴整份文件把上下文挤满。
      // 超长时截断而不是报错 —— 用户的意图（自定义摘要要求）仍然成立。
      const capped = raw && raw.length > COMPACT_INSTRUCTIONS_LIMIT
        ? raw.slice(0, COMPACT_INSTRUCTIONS_LIMIT)
        : raw;
      return requireRuntime(runtimeId).service.compact(capped);
    },
  );
  ipcMain.handle(IPC_RUNTIME.SYSTEM_PROMPT, (_event, runtimeId: string) =>
    requireRuntime(runtimeId).service.getSystemPrompt(),
  );
  ipcMain.handle(IPC_RUNTIME.EXPORT, async (event, runtimeId: string) => {
    const entry = requireRuntime(runtimeId);
    // 读状态与弹对话框都可能失败（进程刚好退出 / 没有显示服务）：给出可读文案，
    // 不要把 `Error invoking remote method …` 这类包装直接甩给用户。
    let state: Awaited<ReturnType<typeof entry.service.getState>>;
    try {
      state = await entry.service.getState();
    } catch {
      return { ok: false, error: tm("main.exportDialogFailed") };
    }
    const parent = BrowserWindow.fromWebContents(event.sender) ?? undefined;
    // 默认路径放到「文稿」目录：直接落在 cwd 里会污染用户的源码仓库。
    const options = {
      title: tm("main.exportTitle"),
      defaultPath: join(
        app.getPath("documents"),
        `${defaultExportName(state.sessionName, new Date())}.html`,
      ),
      filters: [
        { name: "HTML", extensions: ["html"] },
        { name: "JSONL", extensions: ["jsonl"] },
      ],
    };
    // 无父窗口时退回不带父窗口的重载（类型上 `undefined` 不合法）。
    const picked = await (parent
      ? dialog.showSaveDialog(parent, options)
      : dialog.showSaveDialog(options));
    if (picked.canceled || !picked.filePath) return { ok: false, cancelled: true };

    // 部分平台（GTK）不会跟着 filter 改扩展名：名字没带认识的扩展名时按 HTML 补全，
    // 否则用户选了「JSONL」却拿到 HTML，而且毫无提示。
    const target = /\.(html|jsonl)$/iu.test(picked.filePath)
      ? picked.filePath
      : `${picked.filePath}.html`;

    // §0.2 第 1 条：导出目标不能落进 Pi 的配置目录（可能覆盖 settings.json）。
    const guard = await checkWritableTargetReal(target);
    if (guard) return { ok: false, error: guard };

    // 覆盖确认由我们自己弹：`showOverwriteConfirmation` 只在 macOS / Windows 生效。
    const exists = await stat(target).then(
      () => true,
      () => false,
    );
    if (exists) {
      const confirm = await (parent
        ? dialog.showMessageBox(parent, {
            type: "warning",
            buttons: [tm("common.cancel"), tm("main.exportOverwrite")],
            defaultId: 0,
            cancelId: 0,
            message: tm("main.exportOverwriteTitle"),
            detail: target,
          })
        : dialog.showMessageBox({
            type: "warning",
            buttons: [tm("common.cancel"), tm("main.exportOverwrite")],
            defaultId: 0,
            cancelId: 0,
            message: tm("main.exportOverwriteTitle"),
            detail: target,
          }));
      if (confirm.response !== 1) return { ok: false, cancelled: true };
    }

    return performExport(
      {
        exportHtml: (path) => entry.service.exportHtml(path),
        sessionFile: state.sessionFile,
        // 远程会话文件在远端：`.jsonl` 导出的复制必须走 ssh，本地 copyFile 会 ENOENT。
        copy: entry.host
          ? (from, to) => copyRemoteFile(entry.host as string, from, to)
          : undefined,
      },
      target,
    );
  });
  ipcMain.handle(
    IPC_RUNTIME.RESPOND_EXT_UI,
    (_event, runtimeId: string, response: ExtensionUiResponse) => {
      const entry = requireRuntime(runtimeId);
      entry.service.respondExtensionUi(response);
      // 回答完可能还有下一个请求；按剩余数量重算 busy。
      runtimeManager?.update(runtimeId, {
        busy: entry.service.getPendingExtensionUi().length > 0 || entry.streaming,
      });
    },
  );
  // 只读接口在运行时已消失时返回空值：渲染层可能正好在切换/关闭的瞬间问一次，
  // 抛错只会在终端刷一屏堆栈，对用户没有意义。
  ipcMain.handle(IPC_RUNTIME.PENDING_EXT_UI, (_event, runtimeId: string) => {
    const entry = manager.get(runtimeId);
    return entry ? entry.service.getPendingExtensionUi() : [];
  });
}

/**
 * 初始化主进程服务并创建窗口。
 *
 * 顺序很关键：配置必须先于 `SessionIndex` 与 `PiService` 就绪，
 * 因为它们的工作目录与会话目录都来自配置（§9.2）。
 *
 * @returns 无。
 */
async function bootstrap(): Promise<void> {
  // 必须在任何 `pi` / `ssh` 探测之前修好 PATH：从 Finder 启动的 macOS 应用
  // 不继承 shell 的 PATH，dev（终端启动）能跑、dmg 报「找不到 pi」正是这个差异（§6.1）。
  await ensureToolPath();
  // ssh-agent 的 socket 同样不继承（否则「终端能连、应用连不上」，§4.2）。
  await ensureSshAgent();

  const userDataDir = app.getPath("userData");

  // 系统 locale 交给 ConfigStore：语言设置为 system 时用它解析（§18）。
  configStore = new ConfigStore(userDataDir, app.getLocale());
  await configStore.load();

  // 自定义 SSH 主机（§4.2）：加载加密密码与 askpass 辅助脚本，再交给 ssh-targets。
  // 必须在任何 ssh 调用（probe / session list / ensure）之前完成。
  sshCredentials = new SshCredentialStore(userDataDir);
  await sshCredentials.load();
  const askpassPath = await ensureSshAskpassHelper(userDataDir);
  configureSshTargets({
    customHosts: () => configStore?.current().remote.customHosts ?? [],
    passwordFor: (host) => sshCredentials?.get(host),
    passphraseFor: (host) => sshCredentials?.getPassphrase(host),
    askpassPath,
  });

  const resolved = resolveBackend(configStore.current());
  // 会话目录可能是相对路径：Pi 按 workspace 解析，列表扫描必须用**同一个绝对路径**，
  // 否则侧边栏扫的目录与 Pi 实际写的目录不是一处（表现为「列表一直为空」）。
  pinnedSessionBase = resolveInitialWorkspace(configStore.current()).path ?? undefined;
  const absoluteSessionDir = resolveSessionDir(resolved.sessionDir, pinnedSessionBase);
  // 会话目录在启动时钉住一次：列表扫描器与 `--session-dir` 必须同源，
  // 后续改动只能重启应用生效（§7.6）。这里提升到模块级供 health 判定差异。
  pinnedSessionDir = absoluteSessionDir;
  sessionIndex = new SessionIndex(absoluteSessionDir ?? undefined);

  /**
   * 会话目录的文件监控（§9.1）。
   *
   * 目标只有一个：**Pi 一落盘新会话，侧栏就出现它**。因此只在**会话文件集合**
   * 变化（新增 / 删除 / 改名）时广播，而**不**因为内容变化（追加消息）广播 ——
   * 流式输出会不停写同一个文件，`fs.watch` 每次写都触发；若按内容变化刷新，
   * 渲染层会在每 600ms 重扫一遍会话目录（大文件时是真实的 IO 灾难）。
   * 重命名后的名字变化由 `renameSession` 自己刷新，不依赖这里。
   *
   * 失败不致命（目录不存在、平台不支持 recursive）：静默降级，不影响其它功能。
   */
  const startSessionWatcher = (): void => {
    const root = sessionIndex?.getRootDir();
    if (!root) return;

    /** 已知的会话文件集合：只有集合变化才值得通知渲染层。 */
    let knownPaths: Set<string> | null = null;

    /**
     * 读取当前会话文件集合。
     *
     * **只列目录**、不解析内容：这里只需要判断「新增 / 删除 / 改名」，
     * 走 `sessionIndex.list()` 会把整轮解析都付一遍（性能评审 #4）。
     */
    const readPaths = async (): Promise<Set<string>> => {
      const paths = new Set<string>();
      try {
        const buckets = await readdir(root, { withFileTypes: true });
        for (const bucket of buckets) {
          // 目录与**指向目录的符号链接**都要进：`list()` 支持符号链接 bucket，
          // 这里跳过会让这些会话的新增/改动永远不触发刷新（评审发现）。
          const isDir = bucket.isDirectory()
            ? true
            : bucket.isSymbolicLink()
              ? await stat(`${root}/${bucket.name}`).then((info) => info.isDirectory(), () => false)
              : false;
          if (isDir) {
            const inner = await readdir(`${root}/${bucket.name}`).catch(() => [] as string[]);
            for (const name of inner) {
              if (name.endsWith(".jsonl")) paths.add(`${root}/${bucket.name}/${name}`);
            }
          } else if (bucket.name.endsWith(".jsonl")) {
            paths.add(`${root}/${bucket.name}`);
          }
        }
      } catch {
        // 目录被删 / 权限不足：当作空集合，下一轮再说。
      }
      return paths;
    };

    void readPaths().then((paths) => {
      knownPaths = paths;
    });

    // 事件本身很密集（一次写入多次触发），600ms 合并广播。
    const schedule = (): void => {
      if (sessionsBroadcastTimer !== null) clearTimeout(sessionsBroadcastTimer);
      sessionsBroadcastTimer = setTimeout(() => {
        sessionsBroadcastTimer = null;
        void readPaths().then((paths) => {
          const previous = knownPaths;
          knownPaths = paths;
          if (previous === null) return;
          const changed =
            paths.size !== previous.size ||
            [...paths].some((path) => !previous.has(path));
          // 只发信号：渲染层收到就重扫一次，不把整张表推过来。
          if (changed) broadcast(IPC.SESSIONS_CHANGED, null);
        });
      }, 600);
    };

    // 每次原始事件都尽早标脏：即使内容变化不广播（流式写盘很密），
    // 后续 `agent_settled` / 手动刷新调用 `list()` 时也能只重读变化的文件。
    const onWatchEvent = (_eventType: string, filename: string | Buffer | null): void => {
      if (!sessionIndex) return;
      if (filename === null) sessionIndex.markAllChanged();
      else sessionIndex.markFileChanged(join(root, filename.toString()));
      schedule();
    };

    try {
      sessionsWatcher = watch(root, { recursive: true }, onWatchEvent);
      sessionIndex?.setWatched(true);
      sessionsWatcher.on("error", () => {
        sessionsWatcher?.close();
        sessionsWatcher = null;
        sessionIndex?.setWatched(false);
      });
    } catch {
      sessionsWatcher = null;
      sessionIndex?.setWatched(false);
    }
  };
  startSessionWatcher();

  /**
   * 交给 `PiService` 的配置视图。
   *
   * 会话目录**只在这里解析一次**（bootstrap 时按当时的 workspace 绝对化），
   * 之后所有运行时都拿到同一个绝对路径 —— 否则相对路径会被每个子进程按
   * 它自己的 workspace 重新解析，侧边栏扫的目录与 Pi 实际写的目录会分叉。
   */
  const settingsView = () => {
    const current = configStore!.current();
    // **无条件**用启动时解析出的值：空也就是空（不传 --session-dir）。
    // 若在启动后按新配置重新解析，会出现「设置页显示新目录、Pi 与列表各用一个」
    // 的半生效状态；会话目录的改动按 §7.6 需要重启应用才生效。
    return {
      ...current,
      backend: {
        ...current.backend,
        // `piPath` 走统一的 env 解析：否则配置了非空 piPath 时 `PI_GUI_PI_PATH`
        // 会被静默忽略（设置页却显示「已被环境变量覆盖」）。
        piPath: resolveBackend(current).piPath,
        // 会话目录钉住启动时的解析结果（空即空）：改动需重启应用，见 §7.6。
        sessionDir: absoluteSessionDir ?? "",
      },
    };
  };

  // 探测用的实例：不做会话操作，只跑 `pi --version` 与健康检查。
  probeService = new PiService(sessionIndex, settingsView, userDataDir);

  // 每个运行时一个 `PiService`（一个子进程）：工厂只造实例，
  // 事件监听在 onCreate 里挂（那时才有 runtimeId）。
  runtimeManager = new RuntimeManager(
    () => new PiService(sessionIndex!, settingsView, userDataDir),
    (runtimeId) => {
      // 任务状态变化时把最新的运行时描述推给侧边栏（圆点标记）。
      // 注意必须用 info()：直接展开内部条目会把 `service` 也带上，
      // 结构化克隆会失败（"Failed to serialize arguments"）。
      const info = runtimeManager?.info(runtimeId);
      if (info) broadcast(IPC_RUNTIME_EVENT.INFO, info);
    },
    (runtimeId, service) => wireRuntimeEvents(runtimeId, service),
    // 所有摘除路径的收尾：把合帧器与它的定时器一起释放（见 `releaseCoalescer`）。
    releaseCoalescer,
  );

  // 内嵌终端（§7.15）：目标始终从活动运行时解析，渲染层不传路径 / host。
  embeddedTerminals = new EmbeddedTerminalManager(
    // 只使用活动运行时：无运行时绝不回退 process.cwd()（§7.8 / §7.15 安全边界）。
    () => {
      const active = activeRuntimeId ? runtimeManager?.get(activeRuntimeId) : undefined;
      return active ? { host: active.host, workspace: active.workspace } : null;
    },
    {
      onData: (payload) => broadcast(IPC_TERMINAL.DATA, payload),
      onExit: (payload) => broadcast(IPC_TERMINAL.EXIT, payload),
    },
  );

  registerIpcHandlers();

  // 配置变化广播给渲染层（主题/语言等即时生效）。
  configStore.onChange((snapshot) => broadcast(IPC_PUSH.CONFIG_CHANGED, snapshot));

  // 菜单：macOS 装最小应用菜单（关于 / 隐藏 / 退出 + 编辑 + 窗口），
  // Windows / Linux 仍然清空菜单栏（无边框窗口不显示菜单）——见 menu.ts。
  installApplicationMenu();

  createWindow();
}

// 单实例锁：第二个实例直接退出并把已有窗口带到前台，
// 避免两个 GUI 同时操作同一个会话目录。
//
// **dev 下故意不加锁**：开发时几乎总会留着一个旧窗口，加了锁就变成
// 「npm start 起不来、看到的永远是旧构建」——这个坑反复出现过两次。
// 打包版保持加锁（普通用户不该同时开两个实例操作同一批会话）。
const singleInstance = app.isPackaged;
if (singleInstance && !app.requestSingleInstanceLock()) {
  // dev 下这条几乎总是「用户改了代码想重启，但旧窗口没关」：
  // 必须明确告诉他是被单实例锁挡住了，否则看起来像「改动没生效」。
  if (!app.isPackaged) {
    process.stderr.write(
      "[pi-cable] 已有实例在运行：本次启动已退出，旧窗口被带到前台。\n" +
        "           要看新构建请先完全退出（Cmd+Q / 关闭窗口），或继续用 HMR。\n",
    );
  }
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
      // dev 下顺手刷新一次渲染层：用户重跑 `npm start` 的意图就是「用最新代码」，
      // 而旧窗口连的是仍活着的同一台 Vite dev server，reload 就能拿到新模块。
      if (!app.isPackaged) mainWindow.webContents.reload();
    }
  });

  void app
    .whenReady()
    .then(async () => {
    await bootstrap();

    // macOS 下点击 Dock 图标且无窗口时重新创建窗口。
    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
    })
    .catch((error: unknown) => {
      // 启动阶段失败（配置损坏、目录打不开）此前会静默不建窗口 —— 用户只看到白屏。
      const message = error instanceof Error ? error.message : String(error);
      dialog.showErrorBox("Pi Cable 启动失败", message);
      // 启动失败也不留孤儿（例如 PATH 探测的登录 shell 还没退出）。
      killTrackedChildrenSync();
      app.exit(1);
    });

  // 除 macOS 外，关闭所有窗口即退出应用。
  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });

  /**
   * 退出清理状态机。
   *
   * 第一次 `before-quit` 先拦住退出，等全部外部子进程停干净再放行：
   * - Pi 运行时（`runtimeManager.disposeAll`）；
   * - 登记在册的一次性进程（ssh 探测 / 会话扫描、`pi` CLI、`pi --version`），
   *   它们不在运行时管理器里，早先退出后会以 PPID=1 存活，macOS 26/27
   *   会据此弹「Pi Cable 仍在后台运行」；
   * - 远程终端临时目录（可能含短命密码文件）。
   *
   * 反复按 Cmd+Q 时同样拦住并复用同一份清理，不允许绕过清理提前退出。
   * 清理完成后再调一次 `app.quit()`；5s 硬兜底会先同步强杀剩余子进程再退出，
   * 避免 `app.exit(0)` 把它们留成孤儿。
   */
  let quitCleanup: "idle" | "running" | "done" = "idle";
  app.on("before-quit", (event) => {
    isQuitting = true;
    if (quitCleanup === "done") return;
    event.preventDefault();
    if (quitCleanup === "running") return;
    quitCleanup = "running";

    // 退出后不再需要监听会话目录变化；只关一次。
    sessionsWatcher?.close();
    sessionsWatcher = null;
    if (sessionsBroadcastTimer !== null) {
      clearTimeout(sessionsBroadcastTimer);
      sessionsBroadcastTimer = null;
    }

    const hardExitTimer = setTimeout(() => {
      embeddedTerminals?.killAllSync();
      killTrackedChildrenSync();
      app.exit(0);
    }, 5_000);

    void Promise.allSettled([
      runtimeManager?.disposeAll() ?? Promise.resolve(),
      embeddedTerminals?.disposeAll() ?? Promise.resolve(),
      terminateTrackedChildren(),
      cleanupRemoteTerminalTempDirs(),
    ]).then(() => {
      clearTimeout(hardExitTimer);
      quitCleanup = "done";
      app.quit();
    });
  });
}
