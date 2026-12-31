/**
 * Electron 主进程、preload 桥接层与 React 渲染进程之间的共享类型契约。
 *
 * 下面的 Pi 相关结构对应 Pi 发行包中的协议文档（`docs/rpc.md`、
 * `docs/rpc-commands.md`、`docs/json.md`、`docs/message-types.md`）。
 * 这里选择重新声明而不是从 `@earendil-works/pi-coding-agent` 导入，原因有二：
 * 渲染进程绝不能依赖该包；GUI 也只需要协议的一个子集。
 */

import type { Language, LanguageSetting } from "./i18n";

export type { Language, LanguageSetting, MessageKey, MessageParams } from "./i18n";

// ---------------------------------------------------------------------------
// 传输目标
// ---------------------------------------------------------------------------

/**
 * Pi 子进程的运行位置。
 *
 * 目前只实现 `local`。`ssh` 变体存在的意义是：让 `PiTransport` 与
 * `PiService` 从一开始就面向一个与传输方式无关的 `Target` 编写（AGENTS.md §4.2）。
 * 将来接入远程支持时，无须改动 RPC 帧解析、事件归并逻辑或渲染进程。
 */
export type Target =
  | {
      /** 在本 Electron 应用下以子进程方式启动 `pi --mode rpc`。 */
      kind: "local";
      /** agent 的工作目录，默认使用应用当前目录。 */
      cwd?: string;
    }
  | {
      /**
       * 启动 `ssh <host> 'cd … && exec pi --mode rpc …'`，通过 SSH 通道透传 JSONL。
       * 帧协议与服务层不区分本地 / 远程（§4.2）。
       */
      kind: "ssh";
      /** 主机名或 SSH 配置别名。 */
      host: string;
      /** 可选的 SSH 用户名，省略时使用 SSH 配置的默认值。 */
      user?: string;
      /** agent 在远端的工作目录。 */
      cwd?: string;
    };

// ---------------------------------------------------------------------------
// 内容块（docs/message-types.md）
// ---------------------------------------------------------------------------

/** 消息中的纯文本块。 */
export interface TextContent {
  type: "text";
  /** 可见文本内容。 */
  text: string;
  /**
   * 界面侧截断标记（只在「主进程 → 渲染层」这一跳出现）。
   *
   * 会话文件与 Pi 的上下文里都是完整内容；这里截断的只是**展示用**载荷，
   * 否则一个 80MB 的历史会话要先把整包 JSON 传过来才能渲染（实测 4.7s）。
   */
  truncated?: {
    /** 原始字符数，用于提示「共 N 字符」。 */
    fullChars: number;
  };
}

/** base64 编码的图片块。会出现在历史记录中，但目前不内联渲染。 */
export interface ImageContent {
  type: "image";
  /**
   * 不含 data-URL 前缀的 base64 数据。
   *
   * **展示载荷里会被清空**（见 `omitted`）：界面不渲染历史图片，
   * 而一张截图就有几 MB —— 实测一个会话 50MB 里 50MB 全是图片 base64，
   * 导致切换会话要 4 秒以上。
   */
  data: string;
  /** 媒体类型，例如 `image/png`。 */
  mimeType: string;
  /** 主进程裁剪图片数据时写入，渲染层据此显示占位或按需取图。 */
  omitted?: {
    /** base64 原始长度（约等于字节数 × 4/3）。 */
    base64Chars: number;
    /**
     * 主进程图片缓存里的引用；用 `piApi.getImage(ref)` 取回 data URL。
     * 缓存淘汰后取不到，界面应显示「图片已省略」。
     */
    ref?: string;
  };
}

/** 具备思考能力的模型产出的推理块。 */
export interface ThinkingContent {
  type: "thinking";
  /** 推理文本。提供方（provider）脱敏时可能为空字符串。 */
  thinking: string;
  /** 为 true 表示提供方隐藏了推理正文。 */
  redacted?: boolean;
}

/** 助手发出的工具调用。 */
export interface ToolCall {
  type: "toolCall";
  /** 稳定 id，用于关联 `tool_execution_*` 事件。 */
  id: string;
  /** 工具名，例如 `bash`、`read`、`edit`、`write`。 */
  name: string;
  /** 已解析的 JSON 参数，具体结构由工具决定。 */
  arguments: Record<string, unknown>;
}

/** 助手消息正文中可能出现的所有内容块。 */
export type ContentBlock = TextContent | ImageContent | ThinkingContent | ToolCall;

// ---------------------------------------------------------------------------
// 消息（docs/message-types.md）
// ---------------------------------------------------------------------------

/** 单次助手响应的 token 用量与费用。 */
export interface Usage {
  /** 正常计费的输入 token。 */
  input: number;
  /** 输出 token。 */
  output: number;
  /** 命中提供方缓存的输入 token。 */
  cacheRead: number;
  /** 写入提供方缓存的输入 token。 */
  cacheWrite: number;
  /** 所有分项之和。 */
  totalTokens: number;
  /** 以美元计的费用明细。 */
  cost: {
    input: number;
    output: number;
    cacheRead: number;
    cacheWrite: number;
    total: number;
  };
}

/** 助手响应结束的原因。`pending` 仅出现在流式过程中。 */
export type StopReason =
  | "pending"
  | "stop"
  | "length"
  | "toolUse"
  | "error"
  | "aborted"
  | "deferred";

/** 用户侧的一轮消息。 */
export interface UserMessage {
  role: "user";
  /** 纯字符串，或文本/图片块的数组。 */
  content: string | (TextContent | ImageContent)[];
  /** Unix 纪元毫秒时间戳。 */
  timestamp: number;
}

/** 助手侧的一轮消息；`stopReason` 为 `pending` 时表示仍在流式输出。 */
export interface AssistantMessage {
  role: "assistant";
  /** 有序内容块：思考、文本与工具调用。 */
  content: ContentBlock[];
  /** 提供方 id，例如 `anthropic`。 */
  provider: string;
  /** 本次响应请求的模型 id。 */
  model: string;
  /** 实际产出该响应的模型 id，仅在提供方回报时存在。 */
  responseModel?: string;
  /** token 用量；响应完成前可能全为 0。 */
  usage: Usage;
  /** 终态停止原因，或流式过程中的 `pending`。 */
  stopReason: StopReason;
  /** `stopReason` 为 `error` 时的可读错误信息。 */
  errorMessage?: string;
  /** Unix 纪元毫秒时间戳。 */
  timestamp: number;
}

/** 单次工具调用的结果。 */
export interface ToolResultMessage {
  role: "toolResult";
  /** 该结果所属 `ToolCall` 的 id。 */
  toolCallId: string;
  /** 工具名，为方便使用而重复出现。 */
  toolName: string;
  /** 结果载荷，通常是单个文本块。 */
  content: (TextContent | ImageContent)[];
  /**
   * 工具特定的结构化详情。对 `edit` 而言，这里携带预渲染好的
   * 差异文本与 unified patch，正是差异视图消费的数据。
   */
  details?: unknown;
  /** 为 true 表示工具执行失败。 */
  isError: boolean;
  /** Unix 纪元毫秒时间戳。 */
  timestamp: number;
}

/** 通过 RPC `bash` 命令直接执行的 shell 命令。 */
export interface BashExecutionMessage {
  role: "bashExecution";
  /** 实际执行的命令行。 */
  command: string;
  /** 捕获的 stdout/stderr。 */
  output: string;
  /** 进程退出码；进程未正常退出时为 `undefined`。 */
  exitCode: number | undefined;
  /** 为 true 表示用户中止了该命令。 */
  cancelled: boolean;
  /** 为 true 表示 `output` 被裁剪过。 */
  truncated: boolean;
  /** 被裁剪时完整输出的落盘路径。 */
  fullOutputPath?: string;
  /** Unix 纪元毫秒时间戳。 */
  timestamp: number;
}

/** 会话中可能存放的任意消息。 */
/**
 * 压缩摘要消息（Pi 的 `createCompactionSummaryMessage`）。
 *
 * 历史会话里由主进程按 `get_entries` 活动分支的 `compaction` entry 还原（§7.9）；
 * 实时压缩结束后界面自己拼一条同样的结构，二者渲染一致。
 */
export interface CompactionSummaryMessage {
  role: "compactionSummary";
  /** 摘要正文（Markdown）。 */
  summary: string;
  /** 压缩前的 token 数。 */
  tokensBefore: number;
  /** Unix 纪元毫秒时间戳。 */
  timestamp: number;
}

export type AgentMessage =
  | UserMessage
  | AssistantMessage
  | ToolResultMessage
  | BashExecutionMessage
  | CompactionSummaryMessage;

// ---------------------------------------------------------------------------
// 会话状态（docs/rpc-commands.md#get_state）
// ---------------------------------------------------------------------------

/** 一个已配置的模型，对应 `get_available_models` 的返回项。 */
export interface ModelInfo {
  /** 提供方 id，例如 `anthropic`。 */
  provider: string;
  /** 在 `set_model` 中使用的模型 id。 */
  id: string;
  /** 状态栏展示的名称。 */
  name: string;
  /** 上下文窗口大小（token）。 */
  contextWindow: number;
  /** 是否接受推理/思考预算。 */
  reasoning: boolean;
}

/**
 * 一条可执行的斜杠命令（对应 RPC 的 `get_commands`，§6.3）。
 *
 * 只包含**能通过 `prompt` 执行**的命令：扩展命令、prompt 模板、技能。
 * Pi 的内置 TUI 命令（`/settings`、`/hotkeys` …）不在其中，也不会被执行，
 * 因此界面里另有「应用动作」一项来覆盖我们能自己实现的操作。
 */
export interface PiCommandInfo {
  /** 命令名，不带斜杠。 */
  name: string;
  /** 说明，可能缺失。 */
  description?: string;
  /** 来源类型：扩展 / prompt 模板 / 技能。 */
  source: "extension" | "prompt" | "skill";
  /** 参数提示文案，若 Pi 返回。 */
  argumentHint?: string;
}

/** 补全列表里的一个 workspace 条目。 */
export interface WorkspaceFileEntry {
  /** 相对 workspace 的路径（`/` 分隔）。 */
  path: string;
  /** 目录只用于继续下钻，不能被 `@` 引用。 */
  isDirectory: boolean;
}

/** 一次手动压缩的结果摘要（`compact` 的返回，§7.9）。 */
export interface CompactSummary {
  /** 压缩前后的 token 估算，供界面提示。 */
  tokensBefore?: number;
  estimatedTokensAfter?: number;
}

/** `get_state` 返回的当前会话快照。 */
export interface SessionState {
  /** 当前模型；未选择模型时不存在。 */
  model?: ModelInfo;
  /** 当前思考等级。 */
  thinkingLevel: string;
  /** 为 true 表示 agent 正在产出响应。 */
  isStreaming: boolean;
  /** 为 true 表示正在进行上下文压缩。 */
  isCompacting: boolean;
  /** 会话 JSONL 文件的绝对路径；内存会话不存在该字段。 */
  sessionFile?: string;
  /** 会话头（header）中的会话 id。 */
  sessionId?: string;
  /** 用户设置的会话显示名，若已设置。 */
  sessionName?: string;
  /** 当前分支上的消息数量。 */
  messageCount: number;
  /** 排队中的引导 + 跟进消息数量。 */
  pendingMessageCount: number;
}

/** 磁盘上一个已持久化会话文件的元数据。 */
export interface SessionSummary {
  /** `.jsonl` 文件的绝对路径，也是 `switch_session` 使用的键。 */
  path: string;
  /** 首行 header 中的会话 id。 */
  id: string;
  /** 该会话所属的工作目录。 */
  cwd: string;
  /** 首行 header 中的 ISO 时间戳（会话创建时间）。 */
  timestamp: string;
  /**
   * 会话文件最后一次被写入的时间（ISO）。
   *
   * 侧边栏用它排序：**只有真的写入了内容**（用户发消息、Pi 追加记录）才算「有新活动」。
   * 用创建时间排会导致「切到旧会话时列表不动、发完消息也不动」（实测），
   * 而用「当前会话」置顶又会让每次切换都跳一下 —— 两者都不对。
   */
  updatedAt?: string;
  /** 用户设置的显示名，当会话文件中存在时。 */
  name?: string;
  /** 首条用户消息，用作无名称时的回退标签。 */
  preview?: string;
  /** 文件字节数，用于对同一时间戳的会话排序。 */
  size: number;
}

// ---------------------------------------------------------------------------
// 流式与生命周期事件（docs/json.md）
// ---------------------------------------------------------------------------

/**
 * `message_update` 中嵌套的助手流式更新。
 *
 * `text_delta` / `thinking_delta` 是增量；`text_end` / `thinking_end` /
 * `toolcall_end` 携带权威内容，必须覆盖该内容块此前累积的增量文本。
 */
export type AssistantStreamEvent =
  | { type: "start" }
  | { type: "text_start"; contentIndex: number }
  | { type: "text_delta"; contentIndex: number; delta: string }
  | { type: "text_end"; contentIndex: number; content: string }
  | { type: "thinking_start"; contentIndex: number }
  | { type: "thinking_delta"; contentIndex: number; delta: string }
  | { type: "thinking_end"; contentIndex: number; content: string }
  | { type: "toolcall_start"; contentIndex: number; id: string; toolName: string }
  | { type: "toolcall_delta"; contentIndex: number; delta: string }
  | { type: "toolcall_end"; contentIndex: number; toolCall: ToolCall };

/** 一次工具执行的生命周期事件，通过 `toolCallId` 关联。 */
export type ToolExecutionEvent =
  | {
      type: "tool_execution_start";
      toolCallId: string;
      toolName: string;
      args: Record<string, unknown>;
    }
  | {
      type: "tool_execution_update";
      toolCallId: string;
      toolName: string;
      args: Record<string, unknown>;
      /** 最新的部分结果；会替换同一 id 的上一份更新。 */
      partialResult: { content: (TextContent | ImageContent)[]; details?: unknown };
    }
  | {
      type: "tool_execution_end";
      toolCallId: string;
      toolName: string;
      result: { content: (TextContent | ImageContent)[]; details?: unknown };
      isError: boolean;
      /** `execute()` 的墙钟耗时；工具未真正执行时不存在。 */
      durationMs?: number;
    };

/** 一次成功压缩的结果，由 `compaction_end` 携带。 */
export interface CompactionResult {
  /** 模型撰写的摘要，用于替换被压缩的历史。 */
  summary: string;
  /** 压缩后原样保留的第一条 entry 的 id。 */
  firstKeptEntryId: string;
  /** 压缩前的近似上下文规模。 */
  tokensBefore: number;
  /** 压缩后的近似上下文规模。 */
  estimatedTokensAfter: number;
}

/**
 * 渲染进程需要响应的全部事件。
 *
 * 仅终端可见的事件（`entry_appended`、`extension_error` 等）被省略，
 * 因为 GUI 没有对应的展示面。
 */
export type PiSessionEvent =
  // ---- agent / 轮次生命周期 ----
  | { type: "agent_start" }
  | { type: "agent_end"; willRetry: boolean }
  | { type: "agent_settled"; aborted: boolean }
  | { type: "turn_start" }
  | {
      type: "turn_end";
      message: AssistantMessage;
      toolResults: ToolResultMessage[];
    }
  // ---- 消息生命周期 ----
  | { type: "message_start"; message: AgentMessage }
  | {
      type: "message_update";
      /** 提供方累计回报的 token 用量。 */
      usage?: Usage;
      assistantMessageEvent: AssistantStreamEvent;
    }
  | { type: "message_end"; message: AgentMessage }
  // ---- 工具执行 ----
  | ToolExecutionEvent
  // ---- 队列 ----
  | { type: "queue_update"; steering: string[]; followUp: string[] }
  // ---- 上下文压缩 ----
  | { type: "compaction_start"; reason: "manual" | "threshold" | "overflow" }
  | {
      type: "compaction_end";
      reason: "manual" | "threshold" | "overflow";
      /** 仅在成功时存在。 */
      result?: CompactionResult;
      aborted: boolean;
      /**
       * 失败原因（Pi 的 `compaction_end.errorMessage`）。
       *
       * 带上它才能把「会话太短，没什么可压缩」这类无害结果与真正的故障区分开。
       */
      errorMessage?: string;
    }
  // ---- 自动重试 ----
  | {
      type: "auto_retry_start";
      attempt: number;
      maxAttempts: number;
      delayMs: number;
      errorMessage: string;
    }
  | { type: "auto_retry_end"; success: boolean; attempt: number; finalError?: string }
  // ---- 压缩 / 分支摘要的重试（docs/json.md "Retry events" 后半段）----
  | {
      type: "summarization_retry_scheduled";
      attempt: number;
      maxAttempts: number;
      delayMs: number;
      errorMessage: string;
    }
  | { type: "summarization_retry_attempt_start"; source: "compaction" | "branchSummary" }
  | { type: "summarization_retry_finished" }
  // ---- 其他状态 ----
  | { type: "session_info_changed"; name?: string }
  | { type: "thinking_level_changed"; level: string }
  // ---- RPC-only 事件（docs/json.md "RPC-only events"）----
  /**
   * `bash` 命令的流式输出增量（每条 chunk 一个事件）。
   *
   * `commandId` 对应发起命令的请求 id；界面目前按「一次只跑一条 `!command`」
   * 归并到当前卡片，保留字段便于未来区分并发命令。
   */
  | { type: "bash_execution_update"; commandId?: string; delta: string };

// ---------------------------------------------------------------------------
// 扩展 UI 子协议（docs/rpc-extension-ui.md）
//
// Pi 在 stdout 上发 `extension_ui_request`，客户端在 stdin 上回
// `extension_ui_response`。两类方法：
// - 对话框（select / confirm / input / editor）：必须回响应，扩展会阻塞等待；
// - 通知类（notify / setStatus / setWidget / setTitle / set_editor_text）：
//   只发不收，客户端可以不实现。
// 我们的实现覆盖全部对话框 + notify / setStatus / setWidget / set_editor_text，
// setTitle 有意忽略（窗口标题是产品标识的一部分，见 §7.5）。
// ---------------------------------------------------------------------------

/** 扩展 UI 请求的公共字段。 */
interface ExtensionUiBase {
  /** 关联 id，回答时必须原样带回。 */
  id: string;
}

/** 单选列表。 */
export interface ExtensionUiSelectRequest extends ExtensionUiBase {
  method: "select";
  /** 标题（由扩展提供，按纯文本渲染）。 */
  title: string;
  /** 候选项文案，按顺序展示。 */
  options: string[];
  /** 可选超时（毫秒）；Pi 侧到点自动 resolve，界面据此收起。 */
  timeout?: number;
}

/** 是 / 否确认。 */
export interface ExtensionUiConfirmRequest extends ExtensionUiBase {
  method: "confirm";
  title: string;
  /** 追加说明，可能不存在。 */
  message?: string;
  timeout?: number;
}

/** 单行文本输入。 */
export interface ExtensionUiInputRequest extends ExtensionUiBase {
  method: "input";
  title: string;
  /** 输入框占位提示。 */
  placeholder?: string;
  timeout?: number;
}

/** 多行文本编辑。 */
export interface ExtensionUiEditorRequest extends ExtensionUiBase {
  method: "editor";
  title: string;
  /** 预填内容。 */
  prefill?: string;
  timeout?: number;
}

/** 需要用户回答的四类对话框请求。 */
export type ExtensionUiDialogRequest =
  | ExtensionUiSelectRequest
  | ExtensionUiConfirmRequest
  | ExtensionUiInputRequest
  | ExtensionUiEditorRequest;

/** 通知（fire-and-forget）。 */
export interface ExtensionUiNotifyRequest extends ExtensionUiBase {
  method: "notify";
  message: string;
  /** 未提供时按 `info` 处理。 */
  notifyType?: "info" | "warning" | "error";
}

/** 状态栏条目（fire-and-forget）；`statusText` 缺省表示清除该键。 */
export interface ExtensionUiStatusRequest extends ExtensionUiBase {
  method: "setStatus";
  statusKey: string;
  statusText?: string;
}

/** 编辑器上方 / 下方的文本块（fire-and-forget）；`widgetLines` 缺省表示清除。 */
export interface ExtensionUiWidgetRequest extends ExtensionUiBase {
  method: "setWidget";
  widgetKey: string;
  widgetLines?: string[];
  widgetPlacement?: "aboveEditor" | "belowEditor";
}

/** 窗口标题（fire-and-forget）。本应用有意忽略：标题属产品标识（§7.5）。 */
export interface ExtensionUiTitleRequest extends ExtensionUiBase {
  method: "setTitle";
  title: string;
}

/** 预填输入框（fire-and-forget）。 */
export interface ExtensionUiEditorTextRequest extends ExtensionUiBase {
  method: "set_editor_text";
  text: string;
}

/** Pi 发来的全部扩展 UI 请求。 */
export type ExtensionUiRequest =
  | ExtensionUiDialogRequest
  | ExtensionUiNotifyRequest
  | ExtensionUiStatusRequest
  | ExtensionUiWidgetRequest
  | ExtensionUiTitleRequest
  | ExtensionUiEditorTextRequest;

/** 给出值（select / input / editor）的响应。 */
export interface ExtensionUiValueResponse {
  type: "extension_ui_response";
  id: string;
  value: string;
}

/** confirm 的响应。 */
export interface ExtensionUiConfirmedResponse {
  type: "extension_ui_response";
  id: string;
  confirmed: boolean;
}

/** 任意对话框的取消。 */
export interface ExtensionUiCancelledResponse {
  type: "extension_ui_response";
  id: string;
  cancelled: true;
}

/** 回给 Pi 的响应联合。 */
export type ExtensionUiResponse =
  | ExtensionUiValueResponse
  | ExtensionUiConfirmedResponse
  | ExtensionUiCancelledResponse;

// ---------------------------------------------------------------------------
// 传输状态
// ---------------------------------------------------------------------------

/** Pi 子进程的生命周期阶段，同步映射到状态栏展示。 */
export type TransportStatus =
  | { phase: "idle" }
  | { phase: "starting" }
  | { phase: "ready" }
  | { phase: "exited"; code: number | null; signal: string | null }
  | { phase: "error"; message: string };

/** 在聊天界面可用之前展示的预检结果。 */
export interface HealthReport {
  /**
   * 子进程当前是否已在运行。
   *
   * 渲染层在页面重载/热更新后会重新 boot；拿到 `running: true` 说明主进程里的
   * Pi 还活着，应当直接复用而不是重启（重启会丢掉当前会话，§11）。
   */
  running?: boolean;
  /** `pi` 可执行文件是否可解析并运行。 */
  ok: boolean;
  /** 解析到的可执行文件路径，找到时存在。 */
  piPath?: string;
  /** `pi --version` 返回的版本号。 */
  version?: string;
  /** 将用于扫描历史记录的默认会话目录。 */
  sessionDir: string;
  /**
   * 配置里的会话目录与**本轮生效的**会话目录不一致。
   *
   * 会话目录在应用启动时解析一次（列表扫描器与 `--session-dir` 同源），
   * 「重启 Pi」不会让它生效 —— 界面据此提示「需退出并重新打开应用」。
   */
  sessionDirPending?: boolean;
  /**
   * 实际生效的工作目录（配置的 cwd，为空时为主进程启动目录）。
   * 新会话尚未落盘、`sessions` 里查不到 cwd 时，界面用它兜底。
   */
  cwd: string;
  /**
   * 用户家目录，用于把绝对路径缩写为 `~`。
   * 渲染进程运行在 sandbox 中，拿不到 `process.env`，必须由主进程提供。
   */
  homeDir: string;
  /**
   * workspace 决议结果（§7.10）：配置 / 上次使用 / 进程目录里第一个像工作目录的值。
   *
   * 只作为**候选**（状态栏路径兜底、终端/folder 动作的兜底）；启动**不**据此自动开会话，
   * 而是显示欢迎页让用户自己选（§7.10.1）。`path` 为 null 表示没有可信候选。
   */
  workspace: WorkspaceResolution;
  /** `ok` 为 false 时的原因说明。 */
  message?: string;
}

// ---------------------------------------------------------------------------
// 消息处置结果（docs/rpc-commands.md#prompt）
// ---------------------------------------------------------------------------

/**
 * 提交的消息最终发生了什么。
 * `handled` 表示没有启动任何运行，客户端不应等待 settled 事件。
 */
export type PromptDisposition = "started" | "queued" | "handled";

/** 排队的引导或跟进消息最终发生了什么。 */
export type QueuedDisposition = "queued" | "handled";

// ---------------------------------------------------------------------------
// preload 暴露的 API 表面
// ---------------------------------------------------------------------------

/**
 * 渲染进程访问主进程的唯一桥接层。
 *
 * 由 `src/preload/index.ts` 暴露为 `window.piApi`。
 * 每个方法对应 `ipc-channels.ts` 中的一个 IPC 通道。
 */
// ---------------------------------------------------------------------------
// 多运行时（AGENTS.md §7.12）
// ---------------------------------------------------------------------------

/**
 * 一个正在运行的 Pi 子进程。
 *
 * Pi 的一个进程只持有一个会话，因此「多个 workspace / 会话并行」= 多个子进程。
 * 运行的粒度是**会话文件**（同一 workspace 下的两个会话也各占一个进程）。
 */
export interface RuntimeInfo {
  /** 运行时 id（`rt-1`），后续所有会话级命令都用它路由。 */
  id: string;
  /** 工作目录绝对路径。 */
  workspace: string;
  /** 当前加载的会话文件；新建尚未落盘时不存在。 */
  sessionFile?: string;
  /** 会话显示名（侧边栏标记用）。 */
  title?: string;
  /**
   * 远程主机别名（来自系统 ssh config）；本机运行时为 undefined。
   *
   * 运行时的键、会话文件路径、会话目录都会以它区分：同一路径在
   * 本机与远端是两回事（§4.2）。
   */
  host?: string;
  /** 是否正在生成。 */
  streaming: boolean;
  /**
   * 是否**有任务**：正在生成，或正在等用户回答扩展 UI（`ask_user_question` 这类）。
   *
   * 侧边栏的圆点与「空闲回收」都以它为准 —— 等待回答也是占用进程的任务，
   * 不能因为 `isStreaming` 为 false 就把进程杀掉（否则弹窗和扩展命令一起消失）。
   */
  busy: boolean;
}

/** 一台远程主机的会话列表（§4.2）。 */
export interface RemoteHostSessions {
  /** ssh 别名。 */
  host: string;
  /** 是否成功取得列表（连不上 / 远端没有 pi 时为 false）。 */
  ok: boolean;
  /** 会话列表（按活动时间倒序由渲染层处理）。 */
  sessions: SessionSummary[];
  /** 失败原因（可直接展示）。 */
  error?: string;
}

/**
 * 侧栏展示用的远程主机摘要（§4.2）。
 *
 * 与 `RemoteHostSessions` 的区别：这是**懒加载**的视图模型 ——
 * `sessions` 未载入时为 undefined，`loading` 表示正在读取。
 */
export interface RemoteHostSummary {
  /** ssh 别名。 */
  host: string;
  /** 已载入的会话；未载入时为 undefined。 */
  sessions?: SessionSummary[];
  /** 是否成功载入（未载入时省略）。 */
  ok?: boolean;
  /** 是否正在载入。 */
  loading?: boolean;
  /** 失败原因。 */
  error?: string;
}

/** 创建运行时的目标。 */
export interface RuntimeTarget {
  /**
   * 目标 workspace 绝对路径。
   *
   * 有 `host` 时它是**远端**的路径（POSIX），主进程不做本地校验与 realpath。
   */
  workspace: string;
  /**
   * 远程主机别名（`~/.ssh/config` 里的 Host）；省略表示本机。
   *
   * 传了就等价于「在这个主机上跑 pi」：不做本机路径校验、不创建本地目录、
   * 不写 `lastWorkspace`（那是本机的启动决议输入）。
   */
  host?: string;
  /** 要载入的会话文件；省略表示在该 workspace 新建会话。 */
  sessionFile?: string;
  /**
   * 目录不存在时是否创建（默认 true）。
   *
   * 「在历史工作区新建会话」传 false：项目被删除/改名时应给可读错误，
   * 而不是静默重建一个空目录（§7.10）。
   */
  createDirectory?: boolean;
  /**
   * 「再开一个新会话」的去重令牌（可选）。
   *
   * 同一 workspace 的多个新会话需要各自唯一：否则会复用还没落盘的那个运行时，
   * 表现为「点了新建但什么都没发生」。
   */
  freshKey?: string;
}

/**
 * `window.runtimeApi`：按运行时 id 路由的会话能力。
 *
 * 与 `piApi` 的分工：`piApi` 只留「全局 / 无会话」的操作（健康检查、会话列表扫描、
 * 应用配置、窗口、目录选择、Pi 自身设置）；凡是作用在某个会话上的命令都在这里，
 * 并且**必须**带 runtimeId —— 这样后台会话可以继续跑而不影响前台。
 */
export interface RuntimeApi {
  /** 确保某个会话有进程在跑（已有则复用），返回运行时描述与当前状态。 */
  ensure(target: RuntimeTarget): Promise<{ info: RuntimeInfo; state: SessionState }>;
  /** 列出全部运行时。 */
  list(): Promise<RuntimeInfo[]>;
  /** 结束一个运行时（停止子进程）。 */
  dispose(runtimeId: string): Promise<void>;
  /**
   * 重载运行时（对齐 TUI 的 `/reload`）。
   *
   * RPC 没有「重载资源」的命令，因此实现方式是**重启子进程**并切回原会话：
   * Pi 启动时会重新读取扩展、技能、prompt 模板、AGENTS.md 与设置。
   * 运行时 id 会变（新的进程），调用方需要切到返回的新 id。
   */
  reload(
    runtimeId: string,
    options?: { approve?: boolean },
  ): Promise<{ info: RuntimeInfo; state: SessionState }>;
  /** 标记当前活动运行时（主进程据此决定「当前 workspace」，供终端/技能/MCP 使用）。 */
  setActive(runtimeId: string | null): Promise<void>;
  /**
   * 标记需要保活的运行时（打开的会话 tab）。
   *
   * 主进程对列表内的运行时不做空闲回收（§7.16）；关闭 tab / 结束运行时释放。
   * 渲染层每次 tabs 绑定变化时发送完整列表，主进程只接受当前真实存在的 id。
   */
  setPinned(runtimeIds: string[]): Promise<void>;

  /** 读取传输状态（首次绑定运行时补齐，避免界面显示「未连接」）。 */
  getStatus(runtimeId: string): Promise<TransportStatus>;
  getState(runtimeId: string): Promise<SessionState>;
  getMessages(runtimeId: string): Promise<AgentMessage[]>;
  /**
   * 读取最后一条助手消息的纯文本（`get_last_assistant_text`）。
   *
   * 供斜杠动作「复制最后回复」用：只取文本，工具调用与思考块不算。
   *
   * @returns 文本；没有可用文本时为 null。
   */
  getLastAssistantText(runtimeId: string): Promise<string | null>;
  prompt(runtimeId: string, message: string): Promise<PromptDisposition>;
  steer(runtimeId: string, message: string): Promise<QueuedDisposition>;
  followUp(runtimeId: string, message: string): Promise<QueuedDisposition>;
  abort(runtimeId: string): Promise<void>;
  /**
   * 取消正在进行的自动重试（对应 TUI 里「不想等这次重试」）。
   *
   * 只影响重试等待，不中止整轮运行；没有重试时调用是安全的。
   */
  abortRetry(runtimeId: string): Promise<void>;
  /**
   * 直接执行一条 shell 命令（RPC `bash`，对齐 TUI 输入框里的 `!command`）。
   *
   * 输出会进入会话上下文（与 TUI 一致），界面把它展示成一张卡片。
   */
  runBash(runtimeId: string, command: string): Promise<BashResult>;
  /** 中止正在运行的 `bash`（TUI 的 Esc / `abort_bash`）。 */
  abortBash(runtimeId: string): Promise<void>;
  clearQueue(runtimeId: string): Promise<{ steering: string[]; followUp: string[] }>;
  newSession(runtimeId: string): Promise<{ cancelled: boolean }>;
  switchSession(runtimeId: string, sessionPath: string): Promise<{ cancelled: boolean }>;
  /** 列出可用来分叉的用户消息（`get_fork_messages`）。 */
  getForkMessages(runtimeId: string): Promise<ForkTarget[]>;
  /** 读取会话树（`get_tree`，只读：协议没有移动 leaf 的能力）。 */
  getTree(runtimeId: string): Promise<SessionTreeView>;
  /**
   * 从某条用户消息分叉出新会话（`fork`）。
   *
   * 分叉后运行时的会话文件会变；主进程负责同步运行时描述。
   *
   * @returns 被分叉的消息文本（界面据此预填输入框）与是否被扩展否决。
   */
  fork(runtimeId: string, entryId: string): Promise<{ text: string; cancelled: boolean }>;
  /** 复制当前分支为新会话（`clone`）。 */
  clone(runtimeId: string): Promise<{ cancelled: boolean }>;
  setSessionName(runtimeId: string, name: string): Promise<void>;
  getModels(runtimeId: string): Promise<ModelInfo[]>;
  setModel(runtimeId: string, provider: string, modelId: string): Promise<void>;
  /**
   * 切到下一个可用模型（RPC `cycle_model`）。
   *
   * @returns 新模型与（可能被 Pi 调整过的）思考等级；只有一个模型时为 null。
   */
  cycleModel(runtimeId: string): Promise<{ provider: string; id: string; thinkingLevel?: string } | null>;
  getThinkingLevels(runtimeId: string): Promise<string[]>;
  setThinkingLevel(runtimeId: string, level: string): Promise<void>;
  /**
   * 循环到下一个思考等级（RPC `cycle_thinking_level`）。
   *
   * @returns 新等级；模型不支持思考时为 null。
   */
  cycleThinkingLevel(runtimeId: string): Promise<string | null>;
  getSessionStats(runtimeId: string): Promise<SessionStats>;
  getCommands(runtimeId: string): Promise<PiCommandInfo[]>;
  /**
   * 列出当前 workspace 文件（`@` 补全数据源）。
   *
   * @param force 为 true 时跳过 5s 缓存强制重扫（打开 `@` 面板时保证看到新文件）。
   */
  listWorkspaceFiles(runtimeId: string, force?: boolean): Promise<WorkspaceFileEntry[]>;
  /**
   * 手动压缩上下文。
   *
   * @param customInstructions 自定义压缩指令（可空，对应 TUI `/compact <instructions>`）。
   */
  compact(runtimeId: string, customInstructions?: string): Promise<CompactSummary | null>;
  getSystemPrompt(runtimeId: string): Promise<SystemPromptView | null>;
  /**
   * 导出当前会话（保存对话框在主进程弹出）。
   *
   * `.html` 走 RPC `export_html`；`.jsonl` 直接复制会话文件（TUI 同样按扩展名区分）。
   *
   * @returns 成功（写入路径）/ 用户取消 / 失败（可读原因）。
   */
  exportSession(runtimeId: string): Promise<ExportResult>;
  respondExtensionUi(runtimeId: string, response: ExtensionUiResponse): Promise<void>;
  getPendingExtensionUi(runtimeId: string): Promise<ExtensionUiDialogRequest[]>;

  /** 订阅会话事件（载荷带 runtimeId）。 */
  onEvent(listener: (event: PiSessionEvent, runtimeId: string) => void): () => void;
  /** 订阅传输状态（载荷带 runtimeId）。 */
  onStatus(listener: (status: TransportStatus, runtimeId: string) => void): () => void;
  /** 订阅运行时列表变化（新建 / 更新 / 关闭）。 */
  onRuntime(listener: (runtime: RuntimeInfo | { id: string; closed: true }) => void): () => void;
  /** 订阅 stderr 诊断（载荷带 runtimeId）。 */
  onStderr(listener: (chunk: string, runtimeId: string) => void): () => void;
  /** 订阅扩展 UI 请求（载荷带 runtimeId）。 */
  onExtensionUi(listener: (request: ExtensionUiRequest, runtimeId: string) => void): () => void;
}

// ---------------------------------------------------------------------------
// 内嵌终端（xterm.js + node-pty）
// ---------------------------------------------------------------------------

/** 创建内嵌终端时的初始尺寸（字符列 / 行）。 */
export interface EmbeddedTerminalCreateOptions {
  /** 列数；主进程会夹到安全范围，缺省 80。 */
  cols?: number;
  /** 行数；主进程会夹到安全范围，缺省 24。 */
  rows?: number;
}

/** 创建成功后返回的终端会话信息。 */
export interface EmbeddedTerminalInfo {
  /** 终端会话 id（PTY 交互的关联键）。 */
  id: string;
  /** 当前工作目录（本地绝对路径或远端 POSIX 路径，只供展示）。 */
  workspace: string;
  /** 远程主机别名 / 自定义主机名；本地终端省略。 */
  host?: string;
  /** 运行的 shell 名（本地为 basename，远程为 `ssh`）。 */
  shell: string;
}

/** 终端输出推送给渲染层的载荷。 */
export interface EmbeddedTerminalData {
  /** 终端会话 id。 */
  id: string;
  /** UTF-8 文本块（已由 node-pty 按 UTF-8 解码）。 */
  data: string;
}

/** 终端进程退出事件。 */
export interface EmbeddedTerminalExit {
  /** 终端会话 id。 */
  id: string;
  /** 退出码。 */
  exitCode: number;
  /** 退出信号（node-pty 数值；0 表示无信号）。 */
  signal: number;
}

/**
 * 内嵌终端桥（`window.terminalApi`）。
 *
 * 所有路径 / shell 由主进程从活动运行时解析，渲染层不传路径与可执行文件；
 * 渲染层只能向已创建的 PTY 写输入、调整尺寸或关闭它（§10）。
 */
export interface TerminalApi {
  /**
   * 在当前 workspace 创建 PTY（本机登录 shell 或远程 `ssh -t`）。
   *
   * @param options 初始列 / 行数（可省略，主进程按缺省 80×24）。
   */
  create(options?: EmbeddedTerminalCreateOptions): Promise<EmbeddedTerminalInfo>;
  /** 向 PTY 写入键盘输入（与 xterm 的 `onData` 对接）。 */
  write(id: string, data: string): void;
  /** 调整 PTY 尺寸（与 xterm `onResize` / FitAddon 对接）。 */
  resize(id: string, cols: number, rows: number): void;
  /**
   * 确认已消费一批输出（xterm `write` 回调后调用）。
   *
   * 用于流控：主进程在输出超过高水位时暂停 PTY，收到 ack 才恢复，
   * 避免 `yes` 这类命令把 IPC 队列和内存撑爆。
   */
  ack(id: string): void;
  /** 结束并回收一个终端（幂等）。 */
  dispose(id: string): Promise<void>;
  /** 订阅终端输出。 */
  onData(listener: (payload: EmbeddedTerminalData) => void): () => void;
  /** 订阅终端进程退出。 */
  onExit(listener: (payload: EmbeddedTerminalExit) => void): () => void;
}

/**
 * 应用与运行环境信息（设置 › 关于，§7.6）。
 *
 * 全部来自主进程，渲染层在 sandbox 中拿不到 `process` 与 `app`。
 */
export interface AppInfo {
  /** 产品名。 */
  name: string;
  /** 应用版本（package.json version）。 */
  version: string;
  /** Electron 版本。 */
  electron: string;
  /** Chromium 版本。 */
  chrome: string;
  /** Node.js 版本。 */
  node: string;
  /** `process.platform`：darwin / win32 / linux … */
  platform: string;
  /** `process.arch`：arm64 / x64 … */
  arch: string;
}

export interface PiApi {
  /** 读取应用与运行环境版本（设置 › 关于）。 */
  appInfo(): Promise<AppInfo>;
  /** 检查 `pi` 是否已安装且可运行（预检；不涉及具体会话）。 */
  health(): Promise<HealthReport>;
  /**
   * 用指定可执行文件探测版本（设置页「检测」用**未保存的草稿值**）。
   * @param piPath 可执行文件路径；空字符串表示走 PATH。
   */
  probePi(piPath: string): Promise<HealthReport>;
  /** 扫描会话目录，列出已持久化会话（与具体运行时无关）。 */
  listSessions(): Promise<SessionSummary[]>;
  /**
   * 订阅「会话目录有变化」（主进程用 `fs.watch` 监控，已防抖）。
   *
   * 本地的会话列表因此能做到「Pi 一落盘就出现」，而不是等某个事件顺带刷新。
   *
   * @param listener 回调，无参数（收到就重扫）。
   * @returns 取消订阅。
   */
  onSessionsChanged(listener: () => void): () => void;
  /**
   * 列出系统 `~/.ssh/config` 里的主机别名（§4.2）。
   *
   * 只读：应用不管理主机，也不存凭据；返回空数组表示没有可用配置。
   */
  sshHosts(): Promise<string[]>;
  /**
   * 在远程主机上准备一个 workspace：必要时建目录，并返回规范化后的绝对路径。
   *
   * 远端目录选择器不可用（目录选择器只认本机），所以界面让用户手输路径，
   * 由主进程 `ssh mkdir -p` + `cd … && pwd -P` 落定真实路径。
   *
   * @param host ssh 别名。
   * @param path 远端路径（支持 `~/…`）。
   * @param create 目录不存在时是否创建（默认 true）。
   */
  sshPrepareWorkspace(
    host: string,
    path: string,
    create?: boolean,
  ): Promise<{ ok: true; path: string } | { ok: false; error: string }>;
  /**
   * 列出一台远程主机上的历史会话。
   *
   * 主进程先用 ssh 探测远端 OS（决定 `stat` 方言），再用一条命令回传列表；
   * 失败时 `ok:false` 并附可读原因，界面按「这台机器连不上」展示。
   *
   * @param host ssh 别名。
   */
  /**
   * 列出一台远程主机的历史会话。
   *
   * @param host ssh 别名。
   * @param force 跳过 10s TTL 缓存（重命名 / 新建会话后的即时刷新用）。
   */
  sshSessions(host: string, force?: boolean): Promise<RemoteHostSessions>;
  /**
   * 读取**当前活动运行时**生效的 System Prompt。
   *
   * 只读展示用途，因此不单独带 runtimeId（活动运行时由主进程记录）。
   */
  getSystemPrompt(): Promise<SystemPromptView | null>;
  /**
   * 按引用取回展示载荷里被裁剪掉的图片。
   *
   * @param ref `ImageContent.omitted.ref`。
   * @returns data URL 与尺寸；缓存已淘汰时返回 null。
   */
  getImage(ref: string): Promise<{ dataUrl: string; mimeType: string; bytes: number } | null>;
  /** 读取「附加系统指令」文件内容。 */
  getAppendPrompt(): Promise<string>;
  /**
   * 写入「附加系统指令」文件。
   * @param text 内容；传空字符串则删除文件（文件存在性即开关，§7.8）。
   */
  saveAppendPrompt(text: string): Promise<void>;
  /** 读取附加指令文件的绝对路径，供设置页只读展示。 */
  getAppendPromptPath(): Promise<string>;
}

/**
 * 窗口控制桥（`window.windowApi`）。
 *
 * 与 `PiApi` 分开命名，因为它们的职责与信任级别不同：
 * 这里只涉及窗口行为，不涉及任何文件或进程能力（§7.5、§10）。
 */
export interface WindowApi {
  /** 最小化当前窗口。 */
  minimize(): Promise<void>;
  /** 最大化 / 还原当前窗口。 */
  toggleMaximize(): Promise<void>;
  /** 关闭当前窗口（macOS 上不退出应用）。 */
  close(): Promise<void>;
  /**
   * 订阅窗口状态**变化**。
   *
   * 注意：订阅本身不回放当前状态（`did-finish-load` 的推送可能早于 React 挂载，
   * 会被丢掉）。首帧请先 `getState()` 补齐，再订阅变化。
   *
   * @returns 取消订阅函数。
   */
  onState(listener: (state: WindowState) => void): () => void;
  /**
   * 读取当前窗口状态（首帧补齐）。
   *
   * @returns 当前状态；窗口不可用时为 null。
   */
  getState(): Promise<WindowState | null>;
}

/** 窗口运行时状态，用于切换最大化图标与平台适配。 */
export interface WindowState {
  /** 当前是否最大化。 */
  maximized: boolean;
  /** 窗口是否获得焦点（用于标题栏弱化显示）。 */
  focused: boolean;
  /** 运行平台，渲染层据此选择窗口按钮布局。 */
  platform: NodePlatform;
}

/** 支持的目标平台（与 `process.platform` 的取值对齐）。 */
export type NodePlatform = "darwin" | "win32" | "linux";

/** `start()` 的结果：渲染进程首屏所需的全部数据。 */
export interface StartResult {
  /** 启动完成后的会话状态。 */
  state: SessionState;
  /** 当前分支上已存在的消息。 */
  messages: AgentMessage[];
  /** 供状态栏模型选择器使用的模型列表。 */
  models: ModelInfo[];
  /** 当前模型支持的思考等级。 */
  thinkingLevels: string[];
}

// ---------------------------------------------------------------------------
// 工作区决议与选择（AGENTS.md §7.10）
// ---------------------------------------------------------------------------

/** workspace 路径的来源，用于在界面上解释「为什么是这里」。 */
export type WorkspaceSource =
  /** 用户在设置页显式固定的 `backend.cwd`。 */
  | "config"
  /** 上次成功使用的 workspace（程序自动记录）。 */
  | "last"
  /** 进程启动目录，仅当它「像个工作目录」时才采用。 */
  | "process"
  /** 没有任何可信来源，需要用户选择。 */
  | "none";

/** 启动时的 workspace 决议结果。 */
export interface WorkspaceResolution {
  /** 绝对路径；`source` 为 `none` 时为 null。 */
  path: string | null;
  /** 该路径的来源。 */
  source: WorkspaceSource;
}

/**
 * 当前 workspace 的 Git 分支信息（只读，§7.5）。
 *
 * 只包含展示所需的最小字段：分支名（游离 HEAD 时为 7 位短 commit）
 * 与是否处于 detached HEAD；读取失败 / 非 git 仓库时接口返回 null。
 */
export interface GitBranchInfo {
  /** 分支名（如 `feat/ui-git-branch`）；游离 HEAD 时为 7 位短 commit。 */
  name: string;
  /** 是否游离 HEAD（没有指向任何本地分支）。 */
  detached: boolean;
}

/**
 * 工作区桥（`window.workspaceApi`）。
 *
 * 路径选择与校验全部在主进程完成：渲染层既不能凭空构造工作目录，
 * 也不能绕过「必须是绝对路径且可写」的约束（§7.10、§10）。
 * `gitBranch` 只读当前运行时 workspace 的 `.git/HEAD`（远程经只读 ssh），
 * 不接受渲染层传入任意路径。
 */
export interface WorkspaceApi {
  /** 打开系统目录选择器（含「新建文件夹」），用户取消时返回 null。 */
  pick(): Promise<string | null>;
  /**
   * 读取当前运行时 workspace 的 Git 分支（只读）。
   *
   * @param runtimeId 要查询的运行时 id；省略时用主进程记录的活动运行时。
   * @param force 跳过远程短 TTL 缓存（窗口聚焦 / 回合结束 / `!command` 完成后强制刷新）。
   * @returns 分支信息；无记录 / 非 git 仓库 / 探测失败时 null。
   */
  gitBranch(runtimeId?: string | null, force?: boolean): Promise<GitBranchInfo | null>;
}

// ---------------------------------------------------------------------------
// 会话统计（docs/rpc-commands.md#get_session_stats，AGENTS.md §7.9）
// ---------------------------------------------------------------------------

/**
 * 会话级统计，对应 RPC 的 `get_session_stats`。
 *
 * 与 `message.usage` 的区别：`usage` 只描述单次响应，
 * 这里覆盖整个会话（含工具内部的嵌套模型调用与压缩摘要的用量）。
 */
export interface SessionStats {
  /** 会话文件路径；内存会话不存在。 */
  sessionFile?: string;
  /** 会话 id。 */
  sessionId: string;
  /** 用户消息条数。 */
  userMessages: number;
  /** 助手消息条数。 */
  assistantMessages: number;
  /** 工具调用次数。 */
  toolCalls: number;
  /** 工具结果条数。 */
  toolResults: number;
  /** 会话内消息总数。 */
  totalMessages: number;
  /** 全会话累计 token。 */
  tokens: {
    input: number;
    output: number;
    cacheRead: number;
    cacheWrite: number;
    /** 各分项之和。 */
    total: number;
  };
  /** 全会话累计费用（美元）。 */
  cost: number;
  /**
   * 当前上下文窗口占用。
   * 无模型或未知上下文窗口时缺席；刚压缩完时 `tokens` / `percent` 为 null。
   */
  contextUsage?: {
    /** 估算的上下文 token 数，未知时为 null。 */
    tokens: number | null;
    /** 模型上下文窗口大小。 */
    contextWindow: number;
    /** 占用百分比，未知时为 null。 */
    percent: number | null;
  };
}

// ---------------------------------------------------------------------------
// 会话树（`get_tree`，AGENTS.md §7.13）
// ---------------------------------------------------------------------------

/** 会话树的一个节点（`get_tree`）。 */
export interface SessionTreeNode {
  /** entry id（作为 `fork` 的入参）。 */
  entryId: string;
  /** 父节点 id；根为 null。 */
  parentId: string | null;
  /** entry 类型（`message` / `compaction` / …）。 */
  type: string;
  /** 消息角色（仅 `message` 有）。 */
  role?: string;
  /** 文本预览（主进程截断，避免整棵树撑爆 IPC）。 */
  preview: string;
  /** entry 时间戳（ISO 字符串）。 */
  timestamp?: string;
  /** 用户给该节点打的标签（Pi 的分支标签）。 */
  label?: string;
  /** 子节点（按会话顺序）。 */
  children: SessionTreeNode[];
}

/** 会话树视图（`get_tree`）。 */
export interface SessionTreeView {
  /** 全部根节点（会话树可能有多个根）。 */
  nodes: SessionTreeNode[];
  /** 当前叶子节点 id；空会话为 null。 */
  leafId: string | null;
}

// ---------------------------------------------------------------------------
// System Prompt 视图（AGENTS.md §7.8）
// ---------------------------------------------------------------------------

/** System Prompt 的一个段落。 */
export interface SystemPromptSection {
  /** 原始段名，例如 `preamble`。 */
  name: string;
  /** 中文标签；未知段名时等于原名。 */
  label: string;
  /** 段落正文（重放后的生效内容）。 */
  text: string;
}

/** 直接执行 shell 命令的结果（RPC `bash`，对齐 TUI 的 `!command`）。 */
export interface BashResult {
  /** 输出（可能被 Pi 截断，见 `truncated`）。 */
  output: string;
  /** 退出码；被中止时为 undefined。 */
  exitCode?: number;
  /** 是否被 `abort_bash` 中止。 */
  cancelled: boolean;
  /** 输出是否被截断（完整内容在 Pi 的临时文件里，界面只提示）。 */
  truncated: boolean;
  /** 截断时完整输出的落盘路径（docs/rpc-commands.md `bash` 响应）。 */
  fullOutputPath?: string;
  /**
   * 执行失败的原因（IPC 失败 / 超时 / 运行时已结束）。
   *
   * 与「命令以非零退出码结束」不同：那属于正常结果（`exitCode` 有值）。
   */
  error?: string;
}

/** 一条可分叉的历史用户消息（`get_fork_messages` 的一项）。 */
export interface ForkTarget {
  /** Pi 的 entry id（`fork` 的入参）。 */
  entryId: string;
  /** 消息文本（可能为空）。 */
  text: string;
}

/** 导出会话的结果（区分成功 / 用户取消 / 失败）。 */
export type ExportResult =
  | { ok: true; path: string }
  | { ok: false; cancelled: true }
  | { ok: false; cancelled?: false; error: string };

/**
 * 重放全部 system 消息后得到的生效 System Prompt。
 *
 * Pi 把 system prompt 拆成多个 section 持久化，后续变更以「按名覆盖」的
 * 方式追加新 system 消息，因此必须按顺序重放才能得到当前真实内容。
 */
/**
 * 重放后的 System Prompt 视图（AGENTS.md §7.8）。
 *
 * system 消息在会话里以「分段覆盖」的方式追加，因此必须按顺序重放才能得到
 * 当前真实内容；这里给的是重放后的结果。
 */
export interface SystemPromptView {
  /** 生效段落，按首次出现顺序排列。 */
  sections: SystemPromptSection[];
  /** 最终生效的工具名列表（toolsAdded 累加、toolsRemoved 移除后的结果）。 */
  tools: string[];
  /** 全部段落正文的字符总数，用于展示规模。 */
  totalChars: number;
}

// ---------------------------------------------------------------------------
// 应用配置（AGENTS.md §7.6、§9.2）
// ---------------------------------------------------------------------------

/** 主题模式。`system` 表示跟随系统。 */
export type ThemeMode = "light" | "dark" | "system";

/** 发送快捷键。 */
export type SendKey = "enter" | "ctrlEnter";

/**
 * 生成中发送的默认语义（docs/rpc-commands.md 的 `streamingBehavior`）。
 *
 * - `steer`：等当前这轮的工具调用跑完就插入，能让 agent 立刻改方向；
 * - `followUp`：等 agent 自己停下来之后才投递，适合补充后续任务。
 *
 * 两种都能用，设置项只决定「点发送时默认发哪一种」，输入区切换会写回配置。
 */
export type StreamingSendMode = "steer" | "followUp";

/** 外观类设置。 */
export interface AppearanceSettings {
  /** 主题模式。 */
  theme: ThemeMode;
  /**
   * 界面语言。`system` 表示跟随系统（§18）。
   * 主进程按 `app.getLocale()` 解析，并把结果放进 `ConfigSnapshot.language`，
   * 保证主进程产生的错误文案与界面语言一致。
   */
  language: LanguageSetting;
  /** 消息正文字号（px），允许 12–18。 */
  fontSize: number;
  /** 代码块字号（px），允许 11–16。 */
  codeFontSize: number;
}

/** 后端（Pi 子进程）类设置。改动需重启子进程生效。 */
export interface BackendSettings {
  /** `pi` 可执行文件路径；空字符串表示走 PATH。 */
  piPath: string;
  /** 会话根目录；空字符串表示 `~/.pi/agent/sessions`。 */
  sessionDir: string;
  /** agent 工作目录；空字符串表示应用启动时的 cwd。设置页可编辑。 */
  cwd: string;
  /**
   * 打开终端时使用的终端程序；空字符串表示自动探测。
   *
   * 支持「命令 + 参数」写法（如 `kitty -1`）与绝对路径；macOS 可填 `.app` 路径。
   * 解析规则见 `main/terminal.ts`（§7.8）。
   */
  terminal: string;
  /**
   * 上次成功使用的 workspace，由主进程自动维护（§7.10）。
   * 设置页不暴露该字段；`config:set` 也会拒绝渲染层直接写入。
   */
  lastWorkspace: string;
}

/** 默认模型与思考等级。仅在新会话或重启后应用，不覆盖用户手动选择。 */
export interface ModelSettings {
  /** 默认模型；null 表示不指定。 */
  defaultModel: { provider: string; id: string } | null;
  /** 默认思考等级；null 表示不指定。 */
  defaultThinkingLevel: string | null;
}

/** 交互类设置，全部立即生效。 */
export interface InteractionSettings {
  /** 发送快捷键。 */
  sendKey: SendKey;
  /** 按 Esc 是否中止当前生成。 */
  escStops: boolean;
  /** 生成中发送的默认语义：立即引导（steer）还是排队跟进（followUp）。 */
  streamingSendMode: StreamingSendMode;
  /** 工具卡片默认展开。 */
  toolsExpanded: boolean;
  /** 思考块默认展开。 */
  thinkingExpanded: boolean;
}

/**
 * 应用配置的完整结构。
 *
 * 持久化在 `userData/config.json`，由主进程 `ConfigStore` 唯一管理（§9.2）。
 * 渲染层拿到的永远是合并了默认值后的完整对象。
 */
export interface AppSettings {
  /** 外观与字号。 */
  appearance: AppearanceSettings;
  /** 后端连接参数。 */
  backend: BackendSettings;
  /** 默认模型与思考等级。 */
  model: ModelSettings;
  /** 交互行为。 */
  interaction: InteractionSettings;
  /** 远程主机（§4.2）。 */
  remote: RemoteSettings;
}

/** 自定义主机的 SSH 主机键校验策略（`StrictHostKeyChecking`）。 */
export type SshHostKeyPolicy = "accept-new" | "strict";

/** 自定义 SSH 主机（不在 ~/.ssh/config 里，密码不落此结构，§4.2）。 */
export interface CustomSshHost {
  /** 连接键 / 显示名：在主机列表里唯一，也是 RuntimeTarget.host 的取值。 */
  name: string;
  /** 实际主机名或 IP（传给 ssh 的 destination，不是别名）。 */
  hostname: string;
  /** SSH 端口；省略用 ssh 默认（22）。 */
  port?: number;
  /** 登录用户名（-l）；省略用 ssh 默认。 */
  username?: string;
  /** 私钥 / 证书文件路径（-i，可写 ~/…）；省略用默认密钥 / agent。 */
  identityFile?: string;
  /** 跳板机（ssh `-J`，如 `bastion` 或 `user@host:22`）；省略直连。 */
  proxyJump?: string;
  /** 主机键校验策略；省略按 `accept-new`（首次连接自动接受新键）。 */
  hostKeyPolicy?: SshHostKeyPolicy;
}

/** 渲染层可见的自定义主机（带凭据是否已保存，不回传密码本体）。 */
export interface CustomSshHostView extends CustomSshHost {
  /** 是否已在应用凭据库（safeStorage 加密）里保存登录密码。 */
  hasPassword: boolean;
  /** 是否已保存私钥口令。 */
  hasPassphrase: boolean;
}

/** 保存 / 测试自定义主机的入参。 */
export interface SshConnectionSaveInput {
  /** 主机资料（name 是稳定键；编辑时不允许改名）。 */
  profile: CustomSshHost;
  /** 登录密码：字符串=设置/替换；null=清除；undefined=保持不变。 */
  password?: string | null;
  /** 私钥口令：字符串=设置/替换；null=清除；undefined=保持不变。 */
  passphrase?: string | null;
  /** 新建或编辑：主进程据此拒绝「新建同名」/「编辑不存在」。 */
  editing: boolean;
}

/** 测试连接结果（成功带远端 OS 一行，失败给可读原因）。 */
export type SshTestResult =
  | { ok: true; info: string }
  | { ok: false; error: string };

/** 保存 / 删除自定义主机的统一结果。 */
export type SshConnectionResult =
  | { ok: true; name: string }
  | { ok: false; error: string };

/** 远程主机（§4.2）：`~/.ssh/config` 导入的别名 + 应用内自定义连接。 */
export interface RemoteSettings {
  /**
   * 用户**主动选择**导入的主机别名（来自 `~/.ssh/config`）。
   *
   * 不自动导入全部 Host：ssh 配置里常有一堆内部地址与跳板机，
   * 全量列出来既吵又会在启动时对每台都发起连接探测。
   */
  hosts: string[];
  /**
   * 用户手动配置的 SSH 主机（主机 / 用户 / 端口 / 私钥证书）。
   * 密码不在这里：加密存放在 `userData/ssh-credentials.json`（§4.2）。
   */
  customHosts: CustomSshHost[];
}

/** 配置补丁：允许只更新任意深度的部分字段。 */
export interface AppSettingsPatch {
  appearance?: Partial<AppearanceSettings>;
  backend?: Partial<BackendSettings>;
  model?: Partial<ModelSettings>;
  interaction?: Partial<InteractionSettings>;
  remote?: Partial<RemoteSettings>;
}

/** 被环境变量覆盖的字段说明，用于设置页显示只读状态。 */
export interface SettingsOverride {
  /** 被覆盖的字段路径，例如 `backend.piPath`。 */
  field: string;
  /** 覆盖它的环境变量名。 */
  envVar: string;
}

/** 一个可选的终端模拟器（设置页「终端程序」下拉用，§7.6）。 */
export interface TerminalCandidate {
  /** 稳定标识（`iTerm` / `gnome-terminal` …）。 */
  id: string;
  /** 展示名。 */
  name: string;
  /** 写入 `backend.terminal` 的值：`.app` 路径或可执行文件路径。 */
  value: string;
}

/** `config:get` 的返回：配置本体 + 环境变量覆盖信息 + 生效语言。 */
export interface ConfigSnapshot {
  /** 合并默认值后的完整配置。 */
  settings: AppSettings;
  /** 被环境变量强制覆盖的字段列表；这些字段在 UI 中只读。 */
  overrides: SettingsOverride[];
  /**
   * 已解析的生效语言（`system` 已按系统 locale 解析）。
   *
   * 放在快照里而不是让渲染层自己判断：主进程也会产生面向用户的文案
   * （路径校验、找不到 pi 等），两边必须用同一份语言。
   */
  language: Language;
}

/** 暴露给渲染层的配置桥（`window.configApi`）。 */
export interface ConfigApi {
  /** 读取配置与环境变量覆盖信息。 */
  get(): Promise<ConfigSnapshot>;
  /** 按补丁更新配置并持久化，返回更新后的完整快照。 */
  set(patch: AppSettingsPatch): Promise<ConfigSnapshot>;
  /** 订阅配置变化（可能来自其它窗口或外部编辑文件）。 */
  onChanged(listener: (snapshot: ConfigSnapshot) => void): () => void;
}

// ---------------------------------------------------------------------------
// Pi 自身设置（AGENTS.md §19）
// ---------------------------------------------------------------------------

/** Pi 运行时设置（第一层）：只走 RPC，应用不写配置文件（§0）。 */
export interface PiRuntimeSettings {
  /** 引导消息投递方式。 */
  steeringMode: "all" | "one-at-a-time";
  /** 跟进消息投递方式。 */
  followUpMode: "all" | "one-at-a-time";
  /** 是否启用自动压缩。 */
  autoCompaction: boolean;
  /** 是否启用自动重试。 */
  autoRetry: boolean;
}

/** Pi 运行时设置的桥（`window.piSettingsApi`）。 */
export interface PiSettingsApi {
  /** 读取运行时设置（来自 `get_state` 的运行时真值）。 */
  getRuntime(): Promise<PiRuntimeSettings>;
  /** 修改运行时设置，立即生效（RPC setter；是否落盘由 Pi 决定）。 */
  updateRuntime(patch: Partial<PiRuntimeSettings>): Promise<PiRuntimeSettings>;
}

// ---------------------------------------------------------------------------
// Skills 与 MCP（AGENTS.md §20）
// ---------------------------------------------------------------------------

/** 一个被发现的技能。 */
export interface PiSkillEntry {
  /** frontmatter 里的 name，缺失时取目录名。 */
  name: string;
  /** frontmatter 里的 description。 */
  description: string;
  /** 技能目录绝对路径。 */
  path: string;
  /** 用户级还是项目级。 */
  scope: "user" | "project";
  /** 发现来源：Pi 目录 / Agent Skills 约定 / settings.skills 显式列出。 */
  origin: string;
  /** 技能是否声明「只能通过 /skill:name 调用」。 */
  commandOnly: boolean;
  /** 当前是否启用（Pi 的 `settings.skills` 未用 `-path` 排除；只读展示）。 */
  enabled: boolean;
}

/** 技能总览（只读：§0 红线，应用不写 `settings.json`）。 */
export interface PiSkillsView {
  /** 发现的技能列表。 */
  skills: PiSkillEntry[];
  /**
   * Pi 的 `settings.json` 读不出来时的诊断信息（只读展示）。
   *
   * 读不到配置时「排除列表」为空，界面会把所有技能都显示成已启用 ——
   * 必须让用户知道这个状态不可信。
   */
  corrupt?: { path: string; error: string };
}

/** 一个 MCP server（已脱敏）。 */
export interface PiMcpServerEntry {
  /** server 名。 */
  name: string;
  /** 定义所在文件的作用域。 */
  scope: "user" | "project";
  /** 传输类型。 */
  transport: "stdio" | "http";
  /** stdio 的可执行文件。 */
  command?: string;
  /** stdio 的参数。 */
  args: string[];
  /** http 的地址。 */
  url?: string;
  /** env 的键名（值不回显）。 */
  envKeys: string[];
  /** env 中可回显的间接值（`${ENV}` / `!cmd`）。 */
  envShown: Record<string, string>;
  /** headers 的键名（值不回显）。 */
  headerKeys: string[];
  /** headers 中可回显的间接值。 */
  headerShown: Record<string, string>;
  /** 是否启用。 */
  enabled: boolean;
  /** 服务器级暴露方式。 */
  exposure: string;
  /** 工具级暴露方式（留空表示沿用 Pi 默认）。 */
  toolExposure: string;
  /** 一句话描述。 */
  description: string;
  /** 单次请求超时（秒）。 */
  timeout?: number;
  /** 是否存在未回显的明文密钥。 */
  hasSecret: boolean;
}

/** MCP 总览。 */
export interface PiMcpView {
  /** 合并后的 server 列表（项目级优先）。 */
  servers: PiMcpServerEntry[];
  /** 用户级 mcp.json 路径。 */
  userPath: string;
  /** 项目级 mcp.json 路径；无 workspace 时为空。 */
  projectPath: string | null;
  /** 配置文件损坏信息。 */
  corrupt?: { path: string; error: string };
}

/** 一个 server 的探测结果。 */
export interface PiMcpProbeEntry {
  /** server 名。 */
  name: string;
  /** 连接状态（Pi 报告的原文，如 connected / error）。 */
  state: string;
  /** 工具数量。 */
  tools: number;
  /** 错误信息。 */
  error?: string;
}

/** 探测结果。 */
export interface PiMcpProbeResult {
  /** 每个 server 的状态。 */
  servers: PiMcpProbeEntry[];
  /** 整体失败原因（无法解析输出、超时等）。 */
  error?: string;
}

/** Skills 与 MCP 的桥（`window.piPiApi`… 实际命名 `window.skillsApi` / `window.mcpApi`）。 */
export interface SkillsApi {
  /** 读取技能总览（只读）。 */
  get(): Promise<PiSkillsView>;
  /** 安装（调 `pi install`；写方是 Pi，§0.2 第 5 条）。 */
  install(source: string): Promise<{ output: string; view: PiSkillsView }>;
  /** 卸载（调 `pi remove`）。 */
  remove(source: string): Promise<{ output: string; view: PiSkillsView }>;
}

/** SSH 管理桥（`window.sshApi`，§4.2）。 */
export interface SshApi {
  /** 列出自定义主机（附是否已保存密码）。 */
  list(): Promise<CustomSshHostView[]>;
  /** 新增或编辑自定义主机（含可选密码）。 */
  save(input: SshConnectionSaveInput): Promise<SshConnectionResult>;
  /** 删除自定义主机（同时删除其加密密码与口令）。 */
  remove(name: string): Promise<SshConnectionResult>;
  /** 测试连接（可不保存直接试；编辑且对应凭据留空时复用已保存凭据）。 */
  test(input: SshConnectionSaveInput): Promise<SshTestResult>;
  /** 打开文件选择器挑选私钥/证书文件；取消返回 null。 */
  pickIdentityFile(): Promise<string | null>;
}

/** MCP 桥。 */
export interface McpApi {
  /** 读取 server 列表。 */
  get(): Promise<PiMcpView>;
  /** 探测连接状态（会真的连接）。 */
  probe(): Promise<PiMcpProbeResult>;
  /** 触发 OAuth 登录；返回取消函数。 */
  login(name: string): Promise<{ ok: boolean; output: string }>;
  /** 登出。 */
  logout(name: string): Promise<{ ok: boolean; output: string }>;
  /** 取消正在进行的登录。 */
  cancelLogin(): Promise<void>;
}
