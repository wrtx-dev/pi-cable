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

import { isAbsolute, join } from "node:path";
import { BrowserWindow, Menu, app, dialog, ipcMain, type IpcMainInvokeEvent } from "electron";
import {
  IPC,
  IPC_CONFIG,
  IPC_EVENT,
  IPC_EXT_UI,
  IPC_INSPECT,
  IPC_MCP,
  IPC_PI_SETTINGS,
  IPC_PUSH,
  IPC_SKILLS,
  IPC_SYSTEM,
  IPC_WINDOW,
  IPC_WORKSPACE,
} from "../shared/ipc-channels";
import type { AppSettingsPatch, ExtensionUiResponse, SettingsSection } from "../shared/types";
import { ConfigStore, resolveBackend } from "./config-store";
import { PiService } from "./pi-service";
import { SessionIndex } from "./session-index";
import {
  appendPromptPath,
  readAppendPrompt,
  writeAppendPrompt,
} from "./system-prompt";
import { expandFileMentions, listWorkspaceFiles } from "./file-mentions";
import { imageStore } from "./image-store";
import { openFolder, openTerminal } from "./system-actions";
import { tm } from "./i18n";
import {
  probeProviderEndpoint,
  readAgentSettings,
  readProviders,
  removeProvider,
  saveProvider,
  writeAgentSettings,
} from "./pi-settings";
import {
  loginMcp,
  logoutMcp,
  probeMcp,
  readMcp,
  readMcpLogTail,
  removeMcpServer,
  saveMcpServer,
  updateMcpServer,
} from "./pi-mcp";
import {
  installSkill,
  readSkills,
  removeSkill,
  setSkillCommandsEnabled,
  setSkillEnabled,
} from "./pi-skills";
import { prepareWorkspace } from "./workspace";
import { attachWindowState } from "./window-controls";

/**
 * 窗口最小尺寸（AGENTS.md §7.5 有推导表）。
 *
 * 宽度由设置页（导航 180 + 表单 640 + 两侧 24）撑起，
 * 高度由标题栏 + 状态栏 + 输入区 + 三条可读消息决定。
 */
const MIN_WINDOW_SIZE = { width: 880, height: 600 } as const;

/** 主窗口引用；窗口关闭后置为 null，避免向已销毁的窗口发送消息。 */
let mainWindow: BrowserWindow | null = null;

/** 配置存储；需要在创建窗口之前就绪，因为窗口底色取决于主题。 */
let configStore: ConfigStore | null = null;

/** 会话目录扫描器，`PiService` 与会话列表 IPC 共用。 */
let sessionIndex: SessionIndex | null = null;

/** 唯一的 Pi 服务实例，对应一个活动的 Pi 子进程。 */
let piService: PiService | null = null;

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

  mainWindow.on("closed", () => {
    mainWindow = null;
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

/**
 * 向所有存活窗口广播一条推送消息。
 *
 * @param channel 推送通道名。
 * @param payload 任意可结构化克隆的载荷。
 */
function broadcast(channel: string, payload: unknown): void {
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
  // 必须与界面展示、Pi 实际运行目录同一套决议（§7.8、§7.10）：
  // 用 `config.cwd || process.cwd()` 会让「打开终端 / 文件夹」落到应用启动目录，
  // 而界面上写着另一个项目 —— 用户点下去会打开错的地方。
  return piService?.resolveWorkspace().path ?? process.cwd();
}

/**
 * 注册全部 IPC 处理函数。
 *
 * 每个处理函数都是一层薄封装：真正的逻辑属于各服务模块。
 */
function registerIpcHandlers(): void {
  const store = configStore;
  const service = piService;
  if (!store || !service) throw new Error(tm("main.serviceNotReady"));

  // ---- 配置（§9.2）----
  ipcMain.handle(IPC_CONFIG.GET, () => store.snapshot());
  ipcMain.handle(IPC_CONFIG.SET, (_event, patch: AppSettingsPatch) => store.update(patch));
  ipcMain.handle(IPC_CONFIG.RESET, (_event, section: SettingsSection) => store.reset(section));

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

  // ---- 工作区选择与校验（§7.10）----
  ipcMain.handle(IPC_WORKSPACE.PICK, async (event) => {
    const window = BrowserWindow.fromWebContents(event.sender) ?? undefined;
    // createDirectory 让用户能在对话框里直接新建项目文件夹；
    // 部分桌面环境（尤其 Wayland）不提供，因此界面另有手输路径的逃生口。
    const result = await dialog.showOpenDialog(window!, {
      title: tm("main.dialogPickFolder"),
      properties: ["openDirectory", "createDirectory"],
      buttonLabel: tm("main.dialogPickButton"),
    });
    return result.canceled || result.filePaths.length === 0 ? null : result.filePaths[0];
  });

  ipcMain.handle(IPC_WORKSPACE.RESOLVE, (_event, path: string) => prepareWorkspace(path));

  // 切换 workspace：重启子进程到新目录并建会话，成功后记录为「上次使用」。
  ipcMain.handle(IPC.START_IN_WORKSPACE, async (_event, cwd: string) => {
    const prepared = await prepareWorkspace(cwd);
    if (!prepared.ok) throw new Error(prepared.error);

    const result = await service.startInWorkspace(prepared.path);
    await store.setLastWorkspace(prepared.path);
    return result;
  });

  // ---- 快捷操作（§7.8）----
  ipcMain.handle(IPC_SYSTEM.OPEN_TERMINAL, () => openTerminal(currentWorkspace()));
  ipcMain.handle(IPC_SYSTEM.OPEN_FOLDER, () => openFolder(currentWorkspace()));

  // ---- 生命周期 ----
  ipcMain.handle(IPC.START, () => service.start());
  ipcMain.handle(IPC.STOP, () => service.stop());
  // 重启：让后端类配置（路径/目录/附加指令）在不退出应用的前提下生效。
  ipcMain.handle(IPC.RESTART, () => service.restart());

  // ---- 消息发送 ----
  /**
   * 把文本里的 `@路径` 展开成文件内容（§7.1）。
   *
   * 放在主进程是必然的：渲染层拿不到文件系统（§10），
   * 而且越界校验、大小上限都必须由可信方执行。
   * 展开失败时保留原 token，只把原因写进 stderr。
   */
  const withMentions = async (text: string): Promise<string> => {
    const result = await expandFileMentions(text, currentWorkspace());
    if (result.skipped.length > 0) {
      const detail = result.skipped.map((item) => `${item.token}(${item.reason})`).join(", ");
      service.emitStderrMessage(`[mention] 未能展开：${detail}\n`);
    }
    return result.text;
  };

  ipcMain.handle(IPC.PROMPT, async (_event, message: string) =>
    service.prompt(await withMentions(message)),
  );
  ipcMain.handle(IPC.STEER, async (_event, message: string) =>
    service.steer(await withMentions(message)),
  );
  ipcMain.handle(IPC.FOLLOW_UP, async (_event, message: string) =>
    service.followUp(await withMentions(message)),
  );
  ipcMain.handle(IPC.ABORT, () => service.abort());
  ipcMain.handle(IPC.CLEAR_QUEUE, () => service.clearQueue());

  // ---- 状态与历史 ----
  ipcMain.handle(IPC.GET_STATE, () => service.getState());
  ipcMain.handle(IPC.GET_MESSAGES, () => service.getMessages());

  // ---- 会话 ----
  ipcMain.handle(IPC.NEW_SESSION, () => service.newSession());
  ipcMain.handle(IPC.SWITCH_SESSION, async (_event, sessionPath: string) => {
    const result = await service.switchSession(sessionPath);
    if (result.cancelled) return result;

    // 切到其他项目的会话时，Pi 已把 cwd 换成该会话的目录（§6.1）。
    // 这里同步运行态与「上次使用」，保证重启后回到同一个项目。
    const cwd = await sessionIndex!.cwdForPath(sessionPath);
    if (cwd) {
      service.noteWorkspace(cwd);
      await store.setLastWorkspace(cwd);
    }
    return result;
  });
  ipcMain.handle(IPC.SET_SESSION_NAME, (_event, name: string) => service.setSessionName(name));
  ipcMain.handle(IPC.LIST_SESSIONS, () => service.listSessions());

  // ---- 模型与思考等级 ----
  ipcMain.handle(IPC.GET_MODELS, () => service.getModels());
  ipcMain.handle(IPC.SET_MODEL, (_event, provider: string, modelId: string) =>
    service.setModel(provider, modelId),
  );
  ipcMain.handle(IPC.GET_THINKING_LEVELS, () => service.getThinkingLevels());
  ipcMain.handle(IPC.SET_THINKING_LEVEL, (_event, level: string) =>
    service.setThinkingLevel(level),
  );

  // ---- 统计与 System Prompt（§7.9、§7.8）----
  // ---- 扩展 UI 子协议（docs/rpc-extension-ui.md）----
  ipcMain.handle(IPC_EXT_UI.RESPOND, (_event, response: ExtensionUiResponse) =>
    service.respondExtensionUi(response),
  );
  ipcMain.handle(IPC_EXT_UI.PENDING, () => service.getPendingExtensionUi());

  ipcMain.handle(IPC_INSPECT.SESSION_STATS, () => service.getSessionStats());
  ipcMain.handle(IPC_INSPECT.COMMANDS, () => service.getCommands());
  ipcMain.handle(IPC_INSPECT.COMPACT, () => service.compact());
  // 按引用取图：只认主进程自己发出的 ref，渲染层无法借此读任意文件（§10）。
  ipcMain.handle(IPC_INSPECT.IMAGE, (_event, ref: string) =>
    typeof ref === "string" ? imageStore.get(ref) : null,
  );
  // `@` 补全：只列当前 workspace 内的文件，路径由主进程解析（§10）。
  ipcMain.handle(IPC_WORKSPACE.LIST_FILES, () => listWorkspaceFiles(currentWorkspace()));
  ipcMain.handle(IPC_INSPECT.SYSTEM_PROMPT, () => service.getSystemPrompt());
  ipcMain.handle(IPC_INSPECT.APPEND_PROMPT_GET, () => readAppendPrompt(app.getPath("userData")));
  ipcMain.handle(IPC_INSPECT.APPEND_PROMPT_SET, async (_event, text: string) => {
    await writeAppendPrompt(app.getPath("userData"), text);
  });
  // 让设置页能显示附加指令文件的实际位置（只读展示）。
  ipcMain.handle(IPC_INSPECT.APPEND_PROMPT_PATH, () =>
    appendPromptPath(app.getPath("userData")),
  );

  // ---- Pi 自身设置与 Provider（§19）----
  ipcMain.handle(IPC_PI_SETTINGS.GET, () => readAgentSettings());
  ipcMain.handle(IPC_PI_SETTINGS.UPDATE, (_event, patch: Parameters<typeof writeAgentSettings>[0]) =>
    writeAgentSettings(patch),
  );
  ipcMain.handle(IPC_PI_SETTINGS.RUNTIME_GET, () => service.getRuntimeSettings());
  ipcMain.handle(
    IPC_PI_SETTINGS.RUNTIME_UPDATE,
    (_event, patch: Parameters<typeof service.updateRuntimeSettings>[0]) =>
      service.updateRuntimeSettings(patch),
  );
  ipcMain.handle(IPC_PI_SETTINGS.PROVIDERS_GET, () => readProviders());
  ipcMain.handle(IPC_PI_SETTINGS.PROVIDER_SAVE, (_event, input: Parameters<typeof saveProvider>[0]) =>
    saveProvider(input),
  );
  ipcMain.handle(IPC_PI_SETTINGS.PROVIDER_REMOVE, (_event, name: string) => removeProvider(name));
  // 联网探测：只在用户点「检测」时执行，不随页面加载。
  ipcMain.handle(IPC_PI_SETTINGS.PROVIDER_PROBE, (_event, url: string) =>
    probeProviderEndpoint(url),
  );

  // ---- Skills（§20.1）----
  // 技能发现需要知道当前 workspace（项目级技能在 <workspace>/.pi|.agents/skills）。
  const workspaceOf = (): string | undefined => currentWorkspace();

  ipcMain.handle(IPC_SKILLS.GET, () => readSkills(workspaceOf()));
  ipcMain.handle(IPC_SKILLS.SET_COMMANDS, (_event, enabled: boolean) =>
    setSkillCommandsEnabled(enabled, workspaceOf()),
  );
  ipcMain.handle(IPC_SKILLS.SET_ENABLED, (_event, path: string, enabled: boolean) => {
    // 这个值会原样写进 settings.json 的 skills 数组，必须按「不信任渲染层」校验（§10）。
    if (typeof path !== "string" || !isAbsolute(path) || /[\u0000-\u001f]/.test(path)) {
      throw new Error(tm("main.skillPathInvalid"));
    }
    return setSkillEnabled(path, enabled, workspaceOf());
  });
  ipcMain.handle(IPC_SKILLS.INSTALL, (_event, source: string) =>
    installSkill(source, workspaceOf()),
  );
  ipcMain.handle(IPC_SKILLS.REMOVE, (_event, source: string) =>
    removeSkill(source, workspaceOf()),
  );

  // ---- MCP（§20.2）----
  /**
   * 当前登录任务的中止器。
   *
   * 同一时刻只允许一个登录：浏览器回调是独占资源，
   * 并发登录既无意义也会让「取消」指向不明。
   */
  let loginAbort: AbortController | null = null;

  ipcMain.handle(IPC_MCP.GET, () => readMcp(workspaceOf()));
  ipcMain.handle(IPC_MCP.SAVE, (_event, input: Parameters<typeof saveMcpServer>[0]) =>
    saveMcpServer(input, workspaceOf()),
  );
  ipcMain.handle(
    IPC_MCP.UPDATE,
    (_event, name: string, patch: { enabled?: boolean; exposure?: string }) =>
      updateMcpServer(workspaceOf(), name, patch),
  );
  ipcMain.handle(IPC_MCP.REMOVE, (_event, name: string) => removeMcpServer(workspaceOf(), name));

  // 探测会真的连接服务器：只由用户点击触发，带 30s 超时。
  ipcMain.handle(IPC_MCP.PROBE, () => {
    const piPath = store.current().backend.piPath.trim();
    return probeMcp(workspaceOf(), piPath, 30_000);
  });

  ipcMain.handle(IPC_MCP.LOGIN, async (_event, name: string) => {
    if (loginAbort) throw new Error(tm("main.mcpLoginBusy"));
    loginAbort = new AbortController();
    try {
      return await loginMcp(
        workspaceOf(),
        store.current().backend.piPath.trim(),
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

  ipcMain.handle(IPC_MCP.LOGOUT, (_event, name: string) =>
    logoutMcp(workspaceOf(), store.current().backend.piPath.trim(), name),
  );
  ipcMain.handle(IPC_MCP.LOG_TAIL, () => readMcpLogTail());

  // ---- 健康检查 ----
  ipcMain.handle(IPC.HEALTH, () => service.health());
  // 「检测」用草稿值：直接用传入的路径探测，不读已保存配置（§7.6）。
  ipcMain.handle(IPC.PROBE_PATH, (_event, piPath: string) => service.probePath(piPath));
}

/**
 * 订阅服务层事件并广播给渲染进程。
 *
 * 订阅在此处一次性建立，因此服务层不需要知道 Electron 的存在。
 */
function wireServiceEvents(): void {
  const service = piService;
  const store = configStore;
  if (!service || !store) return;

  service.onEvent((event) => broadcast(IPC_EVENT.SESSION_EVENT, event));
  service.onStatus((status) => broadcast(IPC_EVENT.STATUS, status));
  service.onStderr((chunk) => broadcast(IPC_EVENT.STDERR, chunk));
  service.onExtensionUi((request) => broadcast(IPC_EVENT.EXTENSION_UI, request));
  store.onChange((snapshot) => broadcast(IPC_PUSH.CONFIG_CHANGED, snapshot));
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
  const userDataDir = app.getPath("userData");

  // 系统 locale 交给 ConfigStore：语言设置为 system 时用它解析（§18）。
  configStore = new ConfigStore(userDataDir, app.getLocale());
  await configStore.load();

  const resolved = resolveBackend(configStore.current());
  sessionIndex = new SessionIndex(resolved.sessionDir || undefined);
  piService = new PiService(sessionIndex, () => configStore!.current(), userDataDir);

  registerIpcHandlers();
  wireServiceEvents();

  // 无边框窗口必须移除默认菜单（否则 macOS 顶部会残留一个 Pi Cable 菜单）。
  Menu.setApplicationMenu(null);

  createWindow();
}

// 单实例锁：第二个实例直接退出并把已有窗口带到前台，
// 避免两个 GUI 同时操作同一个会话目录。
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  void app.whenReady().then(async () => {
    await bootstrap();

    // macOS 下点击 Dock 图标且无窗口时重新创建窗口。
    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  // 除 macOS 外，关闭所有窗口即退出应用。
  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });

  // 退出前先停掉 Pi 子进程，避免留下一批孤儿进程。
  app.on("before-quit", () => {
    void piService?.stop();
  });
}
