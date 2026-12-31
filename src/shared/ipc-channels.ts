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
/**
 * 全局通道（与会话无关）。
 *
 * 会话级命令一律走 `IPC_RUNTIME`（见下）：`piApi` 只保留健康检查、会话列表扫描、
 * 配置、窗口、目录选择这些**没有 runtimeId** 的能力。早期那些「单个子进程」
 * 时代的通道（`pi:start` / `pi:stop` / `pi:new-session` …）已随多运行时（§7.12）
 * 全部删除，不要再加回来。
 */
export const IPC = {
  /** 应用与运行环境版本（设置 › 关于）。 */
  APP_INFO: "app:info",
  /** 列出磁盘上已持久化的会话（全局扫描，与运行时无关）。 */
  LIST_SESSIONS: "pi:list-sessions",
  /** 在展示界面之前探测 `pi` 可执行文件是否可用。 */
  HEALTH: "pi:health",
  /** 用指定路径探测 pi 版本（设置页「检测」用草稿值，不依赖已保存配置）。 */
  PROBE_PATH: "pi:probe-path",
  /**
   * 会话目录有变化（主进程文件监控推送）。
   *
   * 本地会话列表靠它即时刷新：Pi 落盘新会话、重命名、追加消息都会触发；
   * 主进程侧做过防抖，渲染层再调 `refreshSessions`（本身也有合并）。
   */
  SESSIONS_CHANGED: "pi:sessions-changed",
  /** 列出 `~/.ssh/config` 里的主机别名（§4.2，只读）。 */
  SSH_HOSTS: "ssh:hosts",
  /** 列出一台远程主机的历史会话（先探测 OS 再按方言读）。 */
  SSH_SESSIONS: "ssh:sessions",
  /** 在远程主机上建目录并返回规范化绝对路径（远程新建工作区用）。 */
  SSH_PREPARE: "ssh:prepare-workspace",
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
  /** 标记哪些运行时应保活（打开的会话 tab），空闲时也不回收，§7.16。 */
  SET_PINNED: "runtime:set-pinned",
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
  /** 读取当前窗口状态（首帧补齐用，见 §7.5）。 */
  GET_STATE: "window:get-state",
} as const;

/**
 * 内嵌终端通道（xterm.js + node-pty）。
 *
 * `CREATE` / `DISPOSE` 走 invoke（需要回执）；`WRITE` / `RESIZE` 走 send
 * （每次按键都等回执会让输入明显发涩）；`DATA` / `EXIT` 是主进程推送。
 */
export const IPC_TERMINAL = {
  /** 在当前 workspace 创建 PTY。 */
  CREATE: "terminal:create",
  /** 写入键盘输入。 */
  WRITE: "terminal:write",
  /** 调整 PTY 列 / 行。 */
  RESIZE: "terminal:resize",
  /** 渲染层消费完一批输出后的流控确认。 */
  ACK: "terminal:ack",
  /** 结束并回收 PTY。 */
  DISPOSE: "terminal:dispose",
  /** 推送 PTY 输出 `{ id, data }`。 */
  DATA: "terminal:data",
  /** 推送 PTY 退出 `{ id, exitCode, signal }`。 */
  EXIT: "terminal:exit",
} as const;

/**
 * 快捷操作通道（AGENTS.md §7.8）。
 *
 * 路径由主进程自己解析，渲染层**不传路径**，避免变成任意程序执行入口。
 */
export const IPC_SYSTEM = {
  /** 探测本机已安装的终端模拟器（设置页「终端程序」用）。 */
  DETECT_TERMINALS: "system:detect-terminals",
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
 * 路径选择与校验全在主进程：渲染层只能请求「让用户选目录」，
 * 校验与创建发生在 `runtime:ensure` → `prepareWorkspace`，无法绕过绝对路径与可写性检查。
 */
export const IPC_WORKSPACE = {
  /** 打开系统目录选择器。 */
  PICK: "workspace:pick",
  /** 列出当前 workspace 内的文件与目录（`@` 补全）。 */
  LIST_FILES: "workspace:list-files",
  /** 读取当前 workspace 的 Git 分支（只读，§7.5）。 */
  BRANCH: "workspace:git-branch",
} as const;

/**
 * Pi 运行时设置通道（AGENTS.md §19.2 第一层）。
 *
 * 只承载「读 `get_state` 的真值」与「RPC setter」两件事：**不读写 Pi 的配置文件**
 * （§0 红线）。四个开关由 Pi 自己决定是否落盘。
 */
export const IPC_PI_SETTINGS = {
  /** 读取运行时设置。 */
  RUNTIME_GET: "pi-settings:runtime-get",
  /** 修改运行时设置。 */
  RUNTIME_UPDATE: "pi-settings:runtime-update",
} as const;

/**
 * Skills 通道（AGENTS.md §20.1）。
 *
 * 只读列表 + 官方 CLI（`pi install` / `pi remove`）：应用**不写** `settings.json`（§0 红线）。
 */
export const IPC_SKILLS = {
  /** 读取技能总览。 */
  GET: "skills:get",
  /** 安装。 */
  INSTALL: "skills:install",
  /** 卸载。 */
  REMOVE: "skills:remove",
} as const;

/**
 * MCP 通道（AGENTS.md §20.2）。
 *
 * **只读 + 官方 CLI**：不写 `mcp.json`（§0 红线）。探测与登录会真的连接服务器 /
 * 打开浏览器，只能由用户显式触发。
 */
export const IPC_MCP = {
  /** 读取 server 列表。 */
  GET: "mcp:get",
  /** 探测连接（有副作用）。 */
  PROBE: "mcp:probe",
  /** OAuth 登录（有副作用，可取消）。 */
  LOGIN: "mcp:login",
  /** 登出。 */
  LOGOUT: "mcp:logout",
  /** 取消登录。 */
  CANCEL_LOGIN: "mcp:cancel-login",
} as const;

/** SSH 管理通道（§4.2）：应用自有配置与加密凭据，不写 ~/.ssh/config / Pi 配置。 */
export const IPC_SSH = {
  /** 列出自定义主机（带 hasPassword）。 */
  LIST: "ssh:connection-list",
  /** 保存 / 更新自定义主机与可选密码。 */
  SAVE: "ssh:connection-save",
  /** 删除自定义主机与密码。 */
  REMOVE: "ssh:connection-remove",
  /** 测试自定义主机连接（不落盘）。 */
  TEST: "ssh:connection-test",
  /** 选择私钥 / 证书文件。 */
  PICK_IDENTITY: "ssh:pick-identity-file",
} as const;
