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
  IPC_RUNTIME,
  IPC_RUNTIME_EVENT,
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
  RuntimeApi,
  RuntimeInfo,
  RuntimeTarget,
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
  health: (): Promise<HealthReport> => ipcRenderer.invoke(IPC.HEALTH),
  probePi: (piPath: string): Promise<HealthReport> =>
    ipcRenderer.invoke(IPC.PROBE_PATH, piPath),
  listSessions: (): Promise<SessionSummary[]> => ipcRenderer.invoke(IPC.LIST_SESSIONS),
  getSystemPrompt: (): Promise<SystemPromptView | null> =>
    ipcRenderer.invoke(IPC_INSPECT.SYSTEM_PROMPT),
  getImage: (ref: string): Promise<{ dataUrl: string; mimeType: string; bytes: number } | null> =>
    ipcRenderer.invoke(IPC_INSPECT.IMAGE, ref),
  getAppendPrompt: (): Promise<string> => ipcRenderer.invoke(IPC_INSPECT.APPEND_PROMPT_GET),
  saveAppendPrompt: (text: string): Promise<void> =>
    ipcRenderer.invoke(IPC_INSPECT.APPEND_PROMPT_SET, text),
  getAppendPromptPath: (): Promise<string> =>
    ipcRenderer.invoke(IPC_INSPECT.APPEND_PROMPT_PATH),
};

/**
 * 多运行时桥：`window.runtimeApi`（AGENTS.md §7.12）。
 *
 * 所有会话级命令都带 runtimeId；推送通道的载荷也是 `{ runtimeId, … }`，
 * 这里拆开再交给调用方，渲染层因此不需要知道 IPC 的包裹格式。
 */
const runtimeApi: RuntimeApi = {
  ensure: (target: RuntimeTarget) =>
    ipcRenderer.invoke(IPC_RUNTIME.ENSURE, target) as Promise<{
      info: RuntimeInfo;
      state: import("../shared/types").SessionState;
    }>,
  list: (): Promise<RuntimeInfo[]> => ipcRenderer.invoke(IPC_RUNTIME.LIST),
  dispose: (runtimeId: string): Promise<void> =>
    ipcRenderer.invoke(IPC_RUNTIME.DISPOSE, runtimeId),
  reload: (runtimeId: string) => ipcRenderer.invoke(IPC_RUNTIME.RELOAD, runtimeId),
  setActive: (runtimeId: string | null): Promise<void> =>
    ipcRenderer.invoke(IPC_RUNTIME.SET_ACTIVE, runtimeId),

  getStatus: (runtimeId: string) => ipcRenderer.invoke(IPC_RUNTIME.GET_STATUS, runtimeId),
  getState: (runtimeId: string) => ipcRenderer.invoke(IPC_RUNTIME.GET_STATE, runtimeId),
  getMessages: (runtimeId: string) => ipcRenderer.invoke(IPC_RUNTIME.GET_MESSAGES, runtimeId),
  getLastAssistantText: (runtimeId: string) =>
    ipcRenderer.invoke(IPC_RUNTIME.LAST_ASSISTANT_TEXT, runtimeId),
  prompt: (runtimeId: string, message: string) =>
    ipcRenderer.invoke(IPC_RUNTIME.PROMPT, runtimeId, message),
  steer: (runtimeId: string, message: string) =>
    ipcRenderer.invoke(IPC_RUNTIME.STEER, runtimeId, message),
  followUp: (runtimeId: string, message: string) =>
    ipcRenderer.invoke(IPC_RUNTIME.FOLLOW_UP, runtimeId, message),
  abort: (runtimeId: string) => ipcRenderer.invoke(IPC_RUNTIME.ABORT, runtimeId),
  abortRetry: (runtimeId: string) =>
    ipcRenderer.invoke(IPC_RUNTIME.ABORT_RETRY, runtimeId),
  runBash: (runtimeId: string, command: string) =>
    ipcRenderer.invoke(IPC_RUNTIME.BASH, runtimeId, command),
  abortBash: (runtimeId: string) => ipcRenderer.invoke(IPC_RUNTIME.ABORT_BASH, runtimeId),
  clearQueue: (runtimeId: string) => ipcRenderer.invoke(IPC_RUNTIME.CLEAR_QUEUE, runtimeId),
  newSession: (runtimeId: string) => ipcRenderer.invoke(IPC_RUNTIME.NEW_SESSION, runtimeId),
  switchSession: (runtimeId: string, sessionPath: string) =>
    ipcRenderer.invoke(IPC_RUNTIME.SWITCH_SESSION, runtimeId, sessionPath),
  getForkMessages: (runtimeId: string) =>
    ipcRenderer.invoke(IPC_RUNTIME.FORK_MESSAGES, runtimeId),
  getTree: (runtimeId: string) => ipcRenderer.invoke(IPC_RUNTIME.TREE, runtimeId),
  fork: (runtimeId: string, entryId: string) =>
    ipcRenderer.invoke(IPC_RUNTIME.FORK, runtimeId, entryId),
  clone: (runtimeId: string) => ipcRenderer.invoke(IPC_RUNTIME.CLONE, runtimeId),
  setSessionName: (runtimeId: string, name: string) =>
    ipcRenderer.invoke(IPC_RUNTIME.SET_SESSION_NAME, runtimeId, name),
  getModels: (runtimeId: string) => ipcRenderer.invoke(IPC_RUNTIME.GET_MODELS, runtimeId),
  cycleModel: (runtimeId: string) => ipcRenderer.invoke(IPC_RUNTIME.CYCLE_MODEL, runtimeId),
  cycleThinkingLevel: (runtimeId: string) =>
    ipcRenderer.invoke(IPC_RUNTIME.CYCLE_THINKING_LEVEL, runtimeId),
  setModel: (runtimeId: string, provider: string, modelId: string) =>
    ipcRenderer.invoke(IPC_RUNTIME.SET_MODEL, runtimeId, provider, modelId),
  getThinkingLevels: (runtimeId: string) =>
    ipcRenderer.invoke(IPC_RUNTIME.GET_THINKING_LEVELS, runtimeId),
  setThinkingLevel: (runtimeId: string, level: string) =>
    ipcRenderer.invoke(IPC_RUNTIME.SET_THINKING_LEVEL, runtimeId, level),
  getSessionStats: (runtimeId: string) =>
    ipcRenderer.invoke(IPC_RUNTIME.SESSION_STATS, runtimeId),
  getCommands: (runtimeId: string) => ipcRenderer.invoke(IPC_RUNTIME.COMMANDS, runtimeId),
  listWorkspaceFiles: (runtimeId: string) =>
    ipcRenderer.invoke(IPC_RUNTIME.LIST_FILES, runtimeId),
  compact: (runtimeId: string, customInstructions?: string) =>
    ipcRenderer.invoke(IPC_RUNTIME.COMPACT, runtimeId, customInstructions),
  getSystemPrompt: (runtimeId: string) =>
    ipcRenderer.invoke(IPC_RUNTIME.SYSTEM_PROMPT, runtimeId),
  exportSession: (runtimeId: string) => ipcRenderer.invoke(IPC_RUNTIME.EXPORT, runtimeId),
  importSession: (runtimeId: string) => ipcRenderer.invoke(IPC_RUNTIME.IMPORT, runtimeId),
  respondExtensionUi: (runtimeId: string, response) =>
    ipcRenderer.invoke(IPC_RUNTIME.RESPOND_EXT_UI, runtimeId, response),
  getPendingExtensionUi: (runtimeId: string) =>
    ipcRenderer.invoke(IPC_RUNTIME.PENDING_EXT_UI, runtimeId),

  onEvent: (listener) =>
    subscribe<{ runtimeId: string; event: import("../shared/types").PiSessionEvent }>(
      IPC_RUNTIME_EVENT.EVENT,
      (payload) => listener(payload.event, payload.runtimeId),
    ),
  onStatus: (listener) =>
    subscribe<{ runtimeId: string; status: import("../shared/types").TransportStatus }>(
      IPC_RUNTIME_EVENT.STATUS,
      (payload) => listener(payload.status, payload.runtimeId),
    ),
  onRuntime: (listener) =>
    subscribe<RuntimeInfo | { id: string; closed: true }>(
      IPC_RUNTIME_EVENT.INFO,
      (payload) => listener(payload),
    ),
  onStderr: (listener) =>
    subscribe<{ runtimeId: string; chunk: string }>(IPC_RUNTIME_EVENT.STDERR, (payload) =>
      listener(payload.chunk, payload.runtimeId),
    ),
  onExtensionUi: (listener) =>
    subscribe<{ runtimeId: string; request: import("../shared/types").ExtensionUiRequest }>(
      IPC_RUNTIME_EVENT.EXT_UI,
      (payload) => listener(payload.request, payload.runtimeId),
    ),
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
contextBridge.exposeInMainWorld("runtimeApi", runtimeApi);
contextBridge.exposeInMainWorld("configApi", configApi);
contextBridge.exposeInMainWorld("windowApi", windowApi);
contextBridge.exposeInMainWorld("systemApi", systemApi);
contextBridge.exposeInMainWorld("workspaceApi", workspaceApi);
contextBridge.exposeInMainWorld("piSettingsApi", piSettingsApi);
contextBridge.exposeInMainWorld("skillsApi", skillsApi);
contextBridge.exposeInMainWorld("mcpApi", mcpApi);
