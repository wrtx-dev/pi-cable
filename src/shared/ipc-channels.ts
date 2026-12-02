/**
 * 主进程、preload 桥接层与渲染进程共用的 IPC 通道名称。
 *
 * 所有通道集中在此定义，使得某一层的拼写错误变成编译错误，
 * 而不是一条被静默丢弃的消息（见 AGENTS.md §13）。
 */

/**
 * 请求 / 响应型通道。
 *
 * 每个通道对应主进程中注册的一个处理函数，
 * 以及 `window.piApi` 上一个带类型的包装方法。
 */
export const IPC = {
  /** 启动 Pi 子进程（或绑定到已有进程），返回首屏快照。 */
  START: "pi:start",
  /** 停止子进程并释放所有监听。 */
  STOP: "pi:stop",
  /** 重启子进程（让后端类配置生效）。 */
  RESTART: "pi:restart",
  /** 在指定 workspace 重启子进程并新建会话（§7.10）。 */
  START_IN_WORKSPACE: "pi:start-in-workspace",
  /** 发送用户消息，返回该消息的处置结果（disposition）。 */
  PROMPT: "pi:prompt",
  /** 在当前运行中插入一条引导（steering）消息。 */
  STEER: "pi:steer",
  /** 在当前运行结束后追加一条跟进（follow-up）消息。 */
  FOLLOW_UP: "pi:follow-up",
  /** 中止当前运行。 */
  ABORT: "pi:abort",
  /** 清空排队中的引导/跟进消息并返回其文本。 */
  CLEAR_QUEUE: "pi:clear-queue",
  /** 读取当前会话状态（模型、思考等级、流式标志等）。 */
  GET_STATE: "pi:get-state",
  /** 读取当前分支上的全部消息。 */
  GET_MESSAGES: "pi:get-messages",
  /** 开始一个全新会话。 */
  NEW_SESSION: "pi:new-session",
  /** 切换到另一个已持久化的会话文件。 */
  SWITCH_SESSION: "pi:switch-session",
  /** 重命名当前会话。 */
  SET_SESSION_NAME: "pi:set-session-name",
  /** 列出已配置的模型。 */
  GET_MODELS: "pi:get-models",
  /** 按 provider 与 id 选择模型。 */
  SET_MODEL: "pi:set-model",
  /** 列出当前模型支持的思考等级。 */
  GET_THINKING_LEVELS: "pi:get-thinking-levels",
  /** 设置当前思考等级。 */
  SET_THINKING_LEVEL: "pi:set-thinking-level",
  /** 列出磁盘上已持久化的会话。 */
  LIST_SESSIONS: "pi:list-sessions",
  /** 在展示界面之前探测 `pi` 可执行文件是否可用。 */
  HEALTH: "pi:health",
  /** 用指定路径探测 pi 版本（设置页「检测」用草稿值，不依赖已保存配置）。 */
  PROBE_PATH: "pi:probe-path",
} as const;

/**
 * 多运行时通道（AGENTS.md §7.12）。
 *
 * 会话级命令一律带 runtimeId；后台会话因此可以继续运行，不被前台切换打断。
 */
export const IPC_RUNTIME = {
  /** 确保某个会话有进程在跑（复用或新建）。 */
  ENSURE: "runtime:ensure",
  /** 列出全部运行时。 */
  LIST: "runtime:list",
  /** 结束一个运行时。 */
  DISPOSE: "runtime:dispose",
  /** 重载运行时：重启子进程（重新读取扩展 / 技能 / 模板 / 设置），会话内容保留。 */
  RELOAD: "runtime:reload",
  /** 标记当前活动运行时。 */
  SET_ACTIVE: "runtime:set-active",
  /** 读取某个运行时的当前传输状态（首次订阅时补齐）。 */
  GET_STATUS: "runtime:get-status",
  /** 按运行时发送消息。 */
  PROMPT: "runtime:prompt",
  STEER: "runtime:steer",
  FOLLOW_UP: "runtime:follow-up",
  ABORT: "runtime:abort",
  /** 取消正在进行的自动重试（§7.9.1、§7.13）。 */
  ABORT_RETRY: "runtime:abort-retry",
  /** 直接执行 shell 命令（TUI 的 `!command`）。 */
  BASH: "runtime:bash",
  /** 中止正在运行的 bash。 */
  ABORT_BASH: "runtime:abort-bash",
  CLEAR_QUEUE: "runtime:clear-queue",
  GET_STATE: "runtime:get-state",
  GET_MESSAGES: "runtime:get-messages",
  /** 读取最后一条助手消息的纯文本（斜杠动作「复制最后回复」用）。 */
  LAST_ASSISTANT_TEXT: "runtime:last-assistant-text",
  NEW_SESSION: "runtime:new-session",
  SWITCH_SESSION: "runtime:switch-session",
  /** 列出可分叉的用户消息（TUI `/fork` 的选择列表）。 */
  FORK_MESSAGES: "runtime:fork-messages",
  /** 读取会话树（只读，TUI `/tree`）。 */
  TREE: "runtime:tree",
  /** 从某条用户消息分叉（新会话 + 返回原文）。 */
  FORK: "runtime:fork",
  /** 复制当前分支为新会话（TUI `/clone`）。 */
  CLONE: "runtime:clone",
  SET_SESSION_NAME: "runtime:set-session-name",
  GET_MODELS: "runtime:get-models",
  SET_MODEL: "runtime:set-model",
  /** 切到下一个模型（TUI Ctrl+P）。 */
  CYCLE_MODEL: "runtime:cycle-model",
  GET_THINKING_LEVELS: "runtime:get-thinking-levels",
  SET_THINKING_LEVEL: "runtime:set-thinking-level",
  /** 切到下一个思考等级（TUI Shift+Tab）。 */
  CYCLE_THINKING_LEVEL: "runtime:cycle-thinking-level",
  SESSION_STATS: "runtime:session-stats",
  COMMANDS: "runtime:commands",
  LIST_FILES: "runtime:list-files",
  /** 手动压缩上下文（可带自定义指令，§7.9、§7.13）。 */
  COMPACT: "runtime:compact",
  SYSTEM_PROMPT: "runtime:system-prompt",
  /** 导出会话（保存对话框 + `export_html` / JSONL 复制，§7.13）。 */
  EXPORT: "runtime:export",
  /** 导入外部会话文件（TUI `/import`）：复制进会话目录后 switch_session。 */
  IMPORT: "runtime:import",
  RESPOND_EXT_UI: "runtime:respond-ext-ui",
  PENDING_EXT_UI: "runtime:pending-ext-ui",
} as const;

/** 运行时相关的推送通道（载荷都带 runtimeId）。 */
export const IPC_RUNTIME_EVENT = {
  /** 会话事件。 */
  EVENT: "runtime:event",
  /** 传输状态。 */
  STATUS: "runtime:status",
  /** stderr 诊断。 */
  STDERR: "runtime:stderr",
  /** 扩展 UI 请求。 */
  EXT_UI: "runtime:ext-ui",
  /** 运行时列表变化（新建 / 更新 / 关闭）。 */
  INFO: "runtime:info",
} as const;

/**
 * 推送型通道。主进程发出这些消息，渲染进程只订阅、不回复。
 */
export const IPC_EVENT = {
  /** 一个已归一化的 Pi RPC 会话事件。 */
  SESSION_EVENT: "pi:event",
  /** 传输层状态变化：启动中、就绪、崩溃、退出。 */
  STATUS: "pi:status",
  /** 子进程写入 stderr 的诊断输出。 */
  STDERR: "pi:stderr",
  /** 扩展 UI 请求（docs/rpc-extension-ui.md）。 */
  EXTENSION_UI: "pi:extension-ui",
} as const;

/** 所有请求通道名的联合类型。 */
export type IpcChannel = (typeof IPC)[keyof typeof IPC];

/** 所有推送通道名的联合类型。 */
export type IpcEventChannel = (typeof IPC_EVENT)[keyof typeof IPC_EVENT];

/**
 * 扩展 UI 子协议通道（docs/rpc-extension-ui.md）。
 *
 * 对话框必须回一条响应，否则扩展会一直阻塞；因此这是「请求 / 响应」通道，
 * 而不是单向推送。
 */
export const IPC_EXT_UI = {
  /** 回一条 extension_ui_response。 */
  RESPOND: "pi-ext-ui:respond",
  /** 读取仍未回答的对话框请求（渲染层重载后恢复用）。 */
  PENDING: "pi-ext-ui:pending",
} as const;

/**
 * 应用配置通道（AGENTS.md §9.2）。
 *
 * 配置的唯一真源在主进程的 `config.json`，渲染层只能通过这里读写，
 * 不允许自己用 localStorage 存业务配置。
 */
export const IPC_CONFIG = {
  /** 读取配置快照（含默认值合并与环境变量覆盖信息）。 */
  GET: "config:get",
  /** 按补丁更新配置并持久化。 */
  SET: "config:set",
  /** 把某一分类重置为默认值。 */
  RESET: "config:reset",
} as const;

/**
 * 无边框窗口控制通道（AGENTS.md §7.5）。
 *
 * 全部只作用于消息来源所属窗口，不接受渲染层传入的窗口标识。
 */
export const IPC_WINDOW = {
  /** 最小化。 */
  MINIMIZE: "window:minimize",
  /** 最大化 / 还原。 */
  TOGGLE_MAXIMIZE: "window:toggle-maximize",
  /** 关闭。 */
  CLOSE: "window:close",
} as const;

/**
 * 快捷操作通道（AGENTS.md §7.8）。
 *
 * 路径由主进程自己解析，渲染层**不传路径**，避免变成任意程序执行入口。
 */
export const IPC_SYSTEM = {
  /** 在当前 workspace 打开系统终端。 */
  OPEN_TERMINAL: "system:open-terminal",
  /** 在当前 workspace 打开文件管理器。 */
  OPEN_FOLDER: "system:open-folder",
} as const;

/** 推送通道：配置变化。 */
export const IPC_PUSH = {
  /** 窗口状态（最大化 / 焦点 / 平台）。 */
  WINDOW_STATE: "window:state",
  /** 配置变化快照。 */
  CONFIG_CHANGED: "config:changed",
} as const;

/** 统计与 System Prompt 相关通道（§7.8、§7.9）。 */
export const IPC_INSPECT = {
  /** 读取会话统计（上下文占用 / token / 费用）。 */
  SESSION_STATS: "inspect:session-stats",
  /** 列出可执行的斜杠命令。 */
  COMMANDS: "inspect:commands",
  /** 手动压缩上下文。 */
  COMPACT: "inspect:compact",
  /** 按引用取回被裁剪掉的图片（data URL）。 */
  IMAGE: "inspect:image",
  /** 读取重放后的 System Prompt。 */
  SYSTEM_PROMPT: "inspect:system-prompt",
  /** 读取「附加系统指令」文件内容。 */
  APPEND_PROMPT_GET: "inspect:append-prompt-get",
  /** 写入「附加系统指令」文件内容。 */
  APPEND_PROMPT_SET: "inspect:append-prompt-set",
  /** 读取附加指令文件路径（只读展示）。 */
  APPEND_PROMPT_PATH: "inspect:append-prompt-path",
} as const;

/**
 * 工作区相关通道（AGENTS.md §7.10）。
 *
 * 路径选择与校验全在主进程：渲染层只能请求「让用户选」或「校验这个路径」，
 * 不能绕过绝对路径与可写性检查。
 */
export const IPC_WORKSPACE = {
  /** 打开系统目录选择器。 */
  PICK: "workspace:pick",
  /** 校验并准备一个目录（不存在则创建）。 */
  RESOLVE: "workspace:resolve",
  /** 列出当前 workspace 内的文件与目录（`@` 补全）。 */
  LIST_FILES: "workspace:list-files",
} as const;

/**
 * Pi 自身设置与 Provider 通道（AGENTS.md §19）。
 *
 * 第二、三层会改写 Pi 的配置文件，写入纪律见 §19.3（保留未知字段、原子写、备份、600 权限）。
 */
export const IPC_PI_SETTINGS = {
  /** 读取 settings.json 的设置视图。 */
  GET: "pi-settings:get",
  /** 写入 settings.json。 */
  UPDATE: "pi-settings:update",
  /** 读取运行时设置（第一层）。 */
  RUNTIME_GET: "pi-settings:runtime-get",
  /** 修改运行时设置（第一层）。 */
  RUNTIME_UPDATE: "pi-settings:runtime-update",
  /** 读取 provider 列表。 */
  PROVIDERS_GET: "pi-settings:providers-get",
  /** 新增或更新 provider。 */
  PROVIDER_SAVE: "pi-settings:provider-save",
  /** 删除 provider。 */
  PROVIDER_REMOVE: "pi-settings:provider-remove",
  /** 探测 provider endpoint 是否可达（会联网，用户点击才执行）。 */
  PROVIDER_PROBE: "pi-settings:provider-probe",
} as const;

/**
 * Skills 通道（AGENTS.md §20.1）。
 *
 * 安装/卸载走官方 `pi install` / `pi remove`，不自己维护 packages 字段。
 */
export const IPC_SKILLS = {
  /** 读取技能总览。 */
  GET: "skills:get",
  /** 开关「注册为 /skill:name」。 */
  SET_COMMANDS: "skills:set-commands",
  /** 启用 / 禁用单个技能。 */
  SET_ENABLED: "skills:set-enabled",
  /** 安装。 */
  INSTALL: "skills:install",
  /** 卸载。 */
  REMOVE: "skills:remove",
} as const;

/**
 * MCP 通道（AGENTS.md §20.2）。
 *
 * 探测与登录会真的连接服务器 / 打开浏览器，只能由用户显式触发。
 */
export const IPC_MCP = {
  /** 读取 server 列表。 */
  GET: "mcp:get",
  /** 新增或更新 server。 */
  SAVE: "mcp:save",
  /** 切换 enabled / exposure。 */
  UPDATE: "mcp:update",
  /** 删除。 */
  REMOVE: "mcp:remove",
  /** 探测连接（有副作用）。 */
  PROBE: "mcp:probe",
  /** OAuth 登录（有副作用，可取消）。 */
  LOGIN: "mcp:login",
  /** 登出。 */
  LOGOUT: "mcp:logout",
  /** 取消登录。 */
  CANCEL_LOGIN: "mcp:cancel-login",
  /** 读取 mcp.log 尾部。 */
  LOG_TAIL: "mcp:log-tail",
} as const;
