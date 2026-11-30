/**
 * preload 桥接层。
 *
 * 这是渲染进程访问主进程能力的唯一通道（AGENTS.md §10）：
 * 只通过 `contextBridge` 暴露 `window.piApi` 上的白名单方法，
 * 绝不暴露裸的 `ipcRenderer`、`fs` 或 `shell`。
 *
 * 由于开启了 `sandbox: true`，这里只能使用 Electron 提供的受限模块，
 * 不能 `require` 任意 Node 内置模块。
 */

import { contextBridge, ipcRenderer } from "electron";
import {
  IPC,
  IPC_CONFIG,
  IPC_EXT_UI,
  IPC_EVENT,
  IPC_INSPECT,
  IPC_MCP,
  IPC_PI_SETTINGS,
  IPC_SKILLS,
  IPC_PUSH,
  IPC_SYSTEM,
  IPC_WINDOW,
  IPC_WORKSPACE,
} from "../shared/ipc-channels";
import type {
  AgentMessage,
  AppSettingsPatch,
  ConfigApi,
  ConfigSnapshot,
  HealthReport,
  ModelInfo,
  PiApi,
  PiSessionEvent,
  PromptDisposition,
  QueuedDisposition,
  SessionState,
  ExtensionUiDialogRequest,
  ExtensionUiRequest,
  ExtensionUiResponse,
  CompactSummary,
  PiCommandInfo,
  SessionStats,
  WorkspaceFileEntry,
  SessionSummary,
  SettingsSection,
  StartResult,
  SystemPromptView,
  PiAgentSettingsView,
  PiProviderEntry,
  PiProviderInput,
  PiProviderProbeResult,
  McpApi,
  PiMcpProbeResult,
  PiMcpServerInput,
  PiMcpView,
  PiRuntimeSettings,
  PiSettingsApi,
  PiSkillsView,
  SkillsApi,
  TransportStatus,
  WindowApi,
  WindowState,
  WorkspaceApi,
  WorkspaceResolveResult,
} from "../shared/types";

/**
 * 订阅一个推送通道。
 *
 * 包装一层再返回取消订阅函数：既避免把 `event` 对象泄漏给渲染进程，
 * 也让渲染层无需知道 `ipcRenderer.removeListener` 的细节。
 *
 * @param channel 推送通道名。
 * @param listener 收到载荷时的回调。
 * @returns 取消订阅函数。
 */
function subscribe<T>(channel: string, listener: (payload: T) => void): () => void {
  // 只把载荷传给调用方；`event` 携带的 sender 信息不应跨越边界。
  const handler = (_event: unknown, payload: T): void => listener(payload);
  ipcRenderer.on(channel, handler as never);
  return () => {
    ipcRenderer.removeListener(channel, handler as never);
  };
}

/**
 * 具体的 `PiApi` 实现。
 *
 * 每个方法对应 `ipc-channels.ts` 中的一个请求通道；
 * 参数与返回值类型全部来自 `src/shared/types.ts`，保证三端一致。
 */
const piApi: PiApi = {
  // ---- 生命周期 ----
  start: (): Promise<StartResult> => ipcRenderer.invoke(IPC.START),
  stop: (): Promise<void> => ipcRenderer.invoke(IPC.STOP),
  restart: (): Promise<StartResult> => ipcRenderer.invoke(IPC.RESTART),
  startInWorkspace: (cwd: string): Promise<StartResult> =>
    ipcRenderer.invoke(IPC.START_IN_WORKSPACE, cwd),

  // ---- 消息发送 ----
  prompt: (message: string): Promise<PromptDisposition> =>
    ipcRenderer.invoke(IPC.PROMPT, message),
  steer: (message: string): Promise<QueuedDisposition> => ipcRenderer.invoke(IPC.STEER, message),
  followUp: (message: string): Promise<QueuedDisposition> =>
    ipcRenderer.invoke(IPC.FOLLOW_UP, message),
  abort: (): Promise<void> => ipcRenderer.invoke(IPC.ABORT),
  clearQueue: (): Promise<{ steering: string[]; followUp: string[] }> =>
    ipcRenderer.invoke(IPC.CLEAR_QUEUE),

  // ---- 状态与历史 ----
  getState: (): Promise<SessionState> => ipcRenderer.invoke(IPC.GET_STATE),
  getMessages: (): Promise<AgentMessage[]> => ipcRenderer.invoke(IPC.GET_MESSAGES),

  // ---- 会话 ----
  newSession: (): Promise<{ cancelled: boolean }> => ipcRenderer.invoke(IPC.NEW_SESSION),
  switchSession: (sessionPath: string): Promise<{ cancelled: boolean }> =>
    ipcRenderer.invoke(IPC.SWITCH_SESSION, sessionPath),
  setSessionName: (name: string): Promise<void> =>
    ipcRenderer.invoke(IPC.SET_SESSION_NAME, name),
  listSessions: (): Promise<SessionSummary[]> => ipcRenderer.invoke(IPC.LIST_SESSIONS),

  // ---- 模型与思考等级 ----
  getModels: (): Promise<ModelInfo[]> => ipcRenderer.invoke(IPC.GET_MODELS),
  setModel: (provider: string, modelId: string): Promise<void> =>
    ipcRenderer.invoke(IPC.SET_MODEL, provider, modelId),
  getThinkingLevels: (): Promise<string[]> => ipcRenderer.invoke(IPC.GET_THINKING_LEVELS),
  setThinkingLevel: (level: string): Promise<void> =>
    ipcRenderer.invoke(IPC.SET_THINKING_LEVEL, level),

  // ---- 健康检查 ----
  health: (): Promise<HealthReport> => ipcRenderer.invoke(IPC.HEALTH),
  probePi: (piPath: string): Promise<HealthReport> => ipcRenderer.invoke(IPC.PROBE_PATH, piPath),

  // ---- 统计与 System Prompt ----
  getSessionStats: (): Promise<SessionStats> => ipcRenderer.invoke(IPC_INSPECT.SESSION_STATS),
  getCommands: (): Promise<PiCommandInfo[]> => ipcRenderer.invoke(IPC_INSPECT.COMMANDS),
  compact: (): Promise<CompactSummary | null> => ipcRenderer.invoke(IPC_INSPECT.COMPACT),
  getImage: (ref: string): Promise<{ dataUrl: string; mimeType: string; bytes: number } | null> =>
    ipcRenderer.invoke(IPC_INSPECT.IMAGE, ref),
  listWorkspaceFiles: (): Promise<WorkspaceFileEntry[]> =>
    ipcRenderer.invoke(IPC_WORKSPACE.LIST_FILES),
  getSystemPrompt: (): Promise<SystemPromptView | null> =>
    ipcRenderer.invoke(IPC_INSPECT.SYSTEM_PROMPT),
  getAppendPrompt: (): Promise<string> => ipcRenderer.invoke(IPC_INSPECT.APPEND_PROMPT_GET),
  saveAppendPrompt: (text: string): Promise<void> =>
    ipcRenderer.invoke(IPC_INSPECT.APPEND_PROMPT_SET, text),
  getAppendPromptPath: (): Promise<string> =>
    ipcRenderer.invoke(IPC_INSPECT.APPEND_PROMPT_PATH),

  // ---- 扩展 UI（docs/rpc-extension-ui.md）----
  onExtensionUi: (listener: (request: ExtensionUiRequest) => void): (() => void) =>
    subscribe<ExtensionUiRequest>(IPC_EVENT.EXTENSION_UI, listener),
  respondExtensionUi: (response: ExtensionUiResponse): Promise<void> =>
    ipcRenderer.invoke(IPC_EXT_UI.RESPOND, response),
  getPendingExtensionUi: (): Promise<ExtensionUiDialogRequest[]> =>
    ipcRenderer.invoke(IPC_EXT_UI.PENDING),

  // ---- 订阅 ----
  onSessionEvent: (listener: (event: PiSessionEvent) => void): (() => void) =>
    subscribe<PiSessionEvent>(IPC_EVENT.SESSION_EVENT, listener),
  onStatus: (listener: (status: TransportStatus) => void): (() => void) =>
    subscribe<TransportStatus>(IPC_EVENT.STATUS, listener),
  onStderr: (listener: (chunk: string) => void): (() => void) =>
    subscribe<string>(IPC_EVENT.STDERR, listener),
};



/**
 * 配置桥：`window.configApi`。
 *
 * 与 `piApi` 分开，因为它只涉及本地配置读写，不触及 Pi 子进程。
 */
const configApi: ConfigApi = {
  get: (): Promise<ConfigSnapshot> => ipcRenderer.invoke(IPC_CONFIG.GET),
  set: (patch: AppSettingsPatch): Promise<ConfigSnapshot> =>
    ipcRenderer.invoke(IPC_CONFIG.SET, patch),
  reset: (section: SettingsSection): Promise<ConfigSnapshot> =>
    ipcRenderer.invoke(IPC_CONFIG.RESET, section),
  onChanged: (listener: (snapshot: ConfigSnapshot) => void): (() => void) =>
    subscribe<ConfigSnapshot>(IPC_PUSH.CONFIG_CHANGED, listener),
};

/**
 * 窗口控制桥：`window.windowApi`。
 *
 * 只暴露三个动作与一个状态订阅，不暴露任何窗口标识参数（§7.5、§10）。
 */
const windowApi: WindowApi = {
  minimize: (): Promise<void> => ipcRenderer.invoke(IPC_WINDOW.MINIMIZE),
  toggleMaximize: (): Promise<void> => ipcRenderer.invoke(IPC_WINDOW.TOGGLE_MAXIMIZE),
  close: (): Promise<void> => ipcRenderer.invoke(IPC_WINDOW.CLOSE),
  onState: (listener: (state: WindowState) => void): (() => void) =>
    subscribe<WindowState>(IPC_PUSH.WINDOW_STATE, listener),
};

/**
 * Pi 设置桥：`window.piSettingsApi`（§19）。
 *
 * 第二、三层的写入会改 Pi 的配置文件，纪律由主进程保证（§19.3）；
 * 渲染层只负责收集表单值。
 */
const piSettingsApi: PiSettingsApi = {
  get: (): Promise<PiAgentSettingsView> => ipcRenderer.invoke(IPC_PI_SETTINGS.GET),
  update: (patch): Promise<PiAgentSettingsView> =>
    ipcRenderer.invoke(IPC_PI_SETTINGS.UPDATE, patch),
  getRuntime: (): Promise<PiRuntimeSettings> => ipcRenderer.invoke(IPC_PI_SETTINGS.RUNTIME_GET),
  updateRuntime: (patch: Partial<PiRuntimeSettings>): Promise<PiRuntimeSettings> =>
    ipcRenderer.invoke(IPC_PI_SETTINGS.RUNTIME_UPDATE, patch),
  getProviders: (): Promise<{
    providers: PiProviderEntry[];
    modelsPath: string;
    corrupt?: { path: string; error: string };
  }> => ipcRenderer.invoke(IPC_PI_SETTINGS.PROVIDERS_GET),
  saveProvider: (input: PiProviderInput): Promise<PiProviderEntry[]> =>
    ipcRenderer.invoke(IPC_PI_SETTINGS.PROVIDER_SAVE, input),
  removeProvider: (name: string): Promise<PiProviderEntry[]> =>
    ipcRenderer.invoke(IPC_PI_SETTINGS.PROVIDER_REMOVE, name),
  probeProvider: (baseUrl: string): Promise<PiProviderProbeResult> =>
    ipcRenderer.invoke(IPC_PI_SETTINGS.PROVIDER_PROBE, baseUrl),
};

/**
 * 技能桥：`window.skillsApi`（§20.1）。
 *
 * 安装/卸载走官方 CLI（主进程执行），渲染层只传来源字符串。
 */
const skillsApi: SkillsApi = {
  get: (): Promise<PiSkillsView> => ipcRenderer.invoke(IPC_SKILLS.GET),
  setCommandsEnabled: (enabled: boolean): Promise<PiSkillsView> =>
    ipcRenderer.invoke(IPC_SKILLS.SET_COMMANDS, enabled),
  setEnabled: (path: string, enabled: boolean): Promise<PiSkillsView> =>
    ipcRenderer.invoke(IPC_SKILLS.SET_ENABLED, path, enabled),
  install: (source: string): Promise<{ output: string; view: PiSkillsView }> =>
    ipcRenderer.invoke(IPC_SKILLS.INSTALL, source),
  remove: (source: string): Promise<{ output: string; view: PiSkillsView }> =>
    ipcRenderer.invoke(IPC_SKILLS.REMOVE, source),
};

/**
 * MCP 桥：`window.mcpApi`（§20.2）。
 *
 * `probe` / `login` 有真实副作用（起进程、开浏览器），因此都由用户显式触发。
 */
const mcpApi: McpApi = {
  get: (): Promise<PiMcpView> => ipcRenderer.invoke(IPC_MCP.GET),
  save: (input: PiMcpServerInput): Promise<PiMcpView> =>
    ipcRenderer.invoke(IPC_MCP.SAVE, input),
  update: (name: string, patch: { enabled?: boolean; exposure?: string }): Promise<PiMcpView> =>
    ipcRenderer.invoke(IPC_MCP.UPDATE, name, patch),
  remove: (name: string): Promise<PiMcpView> => ipcRenderer.invoke(IPC_MCP.REMOVE, name),
  probe: (): Promise<PiMcpProbeResult> => ipcRenderer.invoke(IPC_MCP.PROBE),
  login: (name: string): Promise<{ ok: boolean; output: string }> =>
    ipcRenderer.invoke(IPC_MCP.LOGIN, name),
  logout: (name: string): Promise<{ ok: boolean; output: string }> =>
    ipcRenderer.invoke(IPC_MCP.LOGOUT, name),
  cancelLogin: (): Promise<void> => ipcRenderer.invoke(IPC_MCP.CANCEL_LOGIN),
  logTail: (): Promise<string> => ipcRenderer.invoke(IPC_MCP.LOG_TAIL),
};

/**
 * 工作区桥：`window.workspaceApi`（§7.10）。
 *
 * 只暴露「让用户选」与「校验这个路径」两个动作：
 * 校验逻辑与目录创建都在主进程，渲染层拿不到任意文件系统能力。
 */
const workspaceApi: WorkspaceApi = {
  pick: (): Promise<string | null> => ipcRenderer.invoke(IPC_WORKSPACE.PICK),
  resolve: (path: string): Promise<WorkspaceResolveResult> =>
    ipcRenderer.invoke(IPC_WORKSPACE.RESOLVE, path),
};

/**
 * 快捷操作桥：`window.systemApi`。
 *
 * 收在一个独立命名空间里，明确它不接收任何参数 ——
 * 路径由主进程自己解析（§7.8、§10）。
 */
const systemApi = {
  openTerminal: (): Promise<string | null> => ipcRenderer.invoke(IPC_SYSTEM.OPEN_TERMINAL),
  openFolder: (): Promise<string | null> => ipcRenderer.invoke(IPC_SYSTEM.OPEN_FOLDER),
};

// 以隔离上下文方式挂到 window 上；`exposeInMainWorld` 只在隔离上下文中可用。
contextBridge.exposeInMainWorld("piApi", piApi);
contextBridge.exposeInMainWorld("configApi", configApi);
contextBridge.exposeInMainWorld("windowApi", windowApi);
contextBridge.exposeInMainWorld("systemApi", systemApi);
contextBridge.exposeInMainWorld("workspaceApi", workspaceApi);
contextBridge.exposeInMainWorld("piSettingsApi", piSettingsApi);
contextBridge.exposeInMainWorld("skillsApi", skillsApi);
contextBridge.exposeInMainWorld("mcpApi", mcpApi);
