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
       * 预留：启动 `ssh <host> pi --mode rpc`，并通过 SSH 通道透传 JSONL。
       * 本阶段不实现。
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
 * 历史会话里它由 `get_messages` 直接给出（role 为 `compactionSummary`）；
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
  | { type: "thinking_level_changed"; level: string };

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
   * 启动时的 workspace 决议结果（§7.10）。
   * `path` 为 null 表示没有任何可信的工作目录，界面应进入选择项目引导页。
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

/** 创建运行时的目标。 */
export interface RuntimeTarget {
  /** 目标 workspace 绝对路径。 */
  workspace: string;
  /** 要载入的会话文件；省略表示在该 workspace 新建会话。 */
  sessionFile?: string;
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
  reload(runtimeId: string): Promise<{ info: RuntimeInfo; state: SessionState }>;
  /** 标记当前活动运行时（主进程据此决定「当前 workspace」，供终端/技能/MCP 使用）。 */
  setActive(runtimeId: string | null): Promise<void>;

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
  listWorkspaceFiles(runtimeId: string): Promise<WorkspaceFileEntry[]>;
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
  /**
   * 导入外部会话文件（TUI `/import <path>`）。
   *
   * 文件选择在主进程弹出；选中的会话会被**复制**进会话目录（不就地打开，
   * 以免之后的对话写回原文件）。
   */
  importSession(runtimeId: string): Promise<ImportResult>;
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

export interface PiApi {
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
   * 订阅窗口状态变化。订阅时立即回放当前状态，避免首帧图标错误。
   * @returns 取消订阅函数。
   */
  onState(listener: (state: WindowState) => void): () => void;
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

/** workspace 路径校验结果。 */
export type WorkspaceResolveResult =
  | { ok: true; /** 规范化后的绝对路径 */ path: string }
  | { ok: false; /** 可直接展示给用户的中文原因 */ error: string };

/**
 * 工作区桥（`window.workspaceApi`）。
 *
 * 路径选择与校验全部在主进程完成：渲染层既不能凭空构造工作目录，
 * 也不能绕过「必须是绝对路径且可写」的约束（§7.10、§10）。
 */
export interface WorkspaceApi {
  /** 打开系统目录选择器（含「新建文件夹」），用户取消时返回 null。 */
  pick(): Promise<string | null>;
  /**
   * 校验并准备一个目录：必须绝对路径；不存在则创建；必须可写。
   * @param path 用户输入的路径。
   */
  resolve(path: string): Promise<WorkspaceResolveResult>;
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

/** 导入会话的结果。 */
export type ImportResult =
  | { ok: true; path: string }
  | { ok: false; cancelled: true }
  | { ok: false; cancelled?: false; error: string };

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
 * 两种都能用，设置项只决定「点发送时默认发哪一种」，输入区仍可临时切换。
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
}

/** 配置补丁：允许只更新任意深度的部分字段。 */
export interface AppSettingsPatch {
  appearance?: Partial<AppearanceSettings>;
  backend?: Partial<BackendSettings>;
  model?: Partial<ModelSettings>;
  interaction?: Partial<InteractionSettings>;
}

/** 配置的分类名，用于「重置本页」。 */
export type SettingsSection = keyof AppSettings;

/** 被环境变量覆盖的字段说明，用于设置页显示只读状态。 */
export interface SettingsOverride {
  /** 被覆盖的字段路径，例如 `backend.piPath`。 */
  field: string;
  /** 覆盖它的环境变量名。 */
  envVar: string;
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
  /** 把某一分类重置为默认值，返回更新后的完整快照。 */
  reset(section: SettingsSection): Promise<ConfigSnapshot>;
  /** 订阅配置变化（可能来自其它窗口或外部编辑文件）。 */
  onChanged(listener: (snapshot: ConfigSnapshot) => void): () => void;
}

// ---------------------------------------------------------------------------
// Pi 自身设置（AGENTS.md §19）
// ---------------------------------------------------------------------------

/** Pi 运行时设置（第一层）：走 RPC，立即生效、不落盘。 */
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

/** 工具集配置（第二层）。 */
export interface PiToolsSettings {
  /** settings.json 里显式配置的 `defaultTools`；空数组表示未配置。 */
  configured: string[];
  /** Pi 内置默认工具集，用于界面对比「未配置时会发生什么」。 */
  builtinDefaults: string[];
}

/** 压缩相关设置（第二层）。 */
export interface PiCompactionSettings {
  /** 是否启用自动压缩；undefined 表示未显式配置。 */
  enabled?: boolean;
  /** 触发压缩的剩余 token 阈值。 */
  reserveTokens?: number;
  /** 压缩时原样保留的近期 token 数。 */
  keepRecentTokens?: number;
}

/** 成本提示开关（第二层）。 */
export interface PiNoticesSettings {
  /** 缓存未命中导致重计费时提示。 */
  cacheMisses?: boolean;
  /** 缓存预热开销提示。 */
  cacheWarming?: boolean;
  /** 压缩与分支摘要开销提示。 */
  compactionCosts?: boolean;
}

/** Pi 设置页的完整视图（第二层 + 只读信息）。 */
export interface PiAgentSettingsView {
  /** 工具集。 */
  tools: PiToolsSettings;
  /** 压缩设置。 */
  compaction: PiCompactionSettings;
  /** 模型范围（`enabledModels`）；空数组表示未限制。 */
  enabledModels: string[];
  /** 成本提示。 */
  notices: PiNoticesSettings;
  /**
   * Pi 的启动默认值，只读展示（§19.6）。
   * 应用自身配置会随后覆盖，因此这里不允许编辑。
   */
  startupDefaults: {
    provider: string | null;
    model: string | null;
    thinkingLevel: string | null;
  };
  /** settings.json 的绝对路径，供界面展示与排障。 */
  settingsPath: string;
  /** Pi 的 agent 目录。 */
  agentDir: string;
  /** 文件损坏信息；存在时禁止写入。 */
  corrupt?: { path: string; error: string };
}

/** 一个自定义 provider（第三层）。 */
export interface PiProviderEntry {
  /** provider 键名，例如 `ollama`。 */
  name: string;
  /** API 基地址。 */
  baseUrl: string;
  /** API 协议标识，例如 `openai-completions`。 */
  api: string;
  /** 该 provider 下的模型 id 列表。 */
  models: string[];
  /**
   * 可回显的 apiKey：仅当它是 `$VAR` / `!command` 这类间接引用时才有值。
   * 明文永远不会回传到渲染层（§19.5）。
   */
  apiKey?: string;
  /** 是否已设置密钥（明文或间接引用）。 */
  hasSecret: boolean;
  /**
   * 本界面不认识、但会在写入时原样保留的字段名（§19.5）。
   * 用于在编辑表单里提示「这些字段不会被删」，避免用户以为编辑会清空它们。
   */
  unknownKeys: string[];
}

/** 新增 / 编辑 provider 的表单输入。 */
export interface PiProviderInput {
  /** provider 键名。 */
  name: string;
  /** API 基地址。 */
  baseUrl: string;
  /** API 协议；空字符串表示沿用已有值。 */
  api: string;
  /** 模型 id 列表。 */
  models: string[];
  /**
   * 新密钥。
   * `undefined` 表示「保持原样」，空字符串表示「清除」。
   */
  apiKey?: string;
}

/** 一次 provider endpoint 探测的结果。 */
export interface PiProviderProbeResult {
  /** 是否可达（HTTP 2xx/3xx/401/403 都算「服务在」）。 */
  reachable: boolean;
  /** HTTP 状态码；连接失败时不存在。 */
  status?: number;
  /** 耗时（毫秒）。 */
  elapsedMs: number;
  /** 失败原因或响应摘要。 */
  detail?: string;
}

/** Pi 设置与 Provider 的桥（`window.piSettingsApi`）。 */
export interface PiSettingsApi {
  /** 读取第二层设置视图。 */
  get(): Promise<PiAgentSettingsView>;
  /** 写入第二层设置（settings.json）。 */
  update(patch: {
    tools?: string[];
    compaction?: { enabled?: boolean; reserveTokens?: number; keepRecentTokens?: number };
    enabledModels?: string[];
    notices?: { cacheMisses?: boolean; cacheWarming?: boolean; compactionCosts?: boolean };
  }): Promise<PiAgentSettingsView>;

  /** 读取第一层运行时设置（来自 `get_state`）。 */
  getRuntime(): Promise<PiRuntimeSettings>;
  /** 修改第一层运行时设置，立即生效。 */
  updateRuntime(patch: Partial<PiRuntimeSettings>): Promise<PiRuntimeSettings>;

  /** 读取 provider 列表。 */
  getProviders(): Promise<{
    providers: PiProviderEntry[];
    modelsPath: string;
    corrupt?: { path: string; error: string };
  }>;
  /** 新增或更新一个 provider。 */
  saveProvider(input: PiProviderInput): Promise<PiProviderEntry[]>;
  /** 删除一个 provider。 */
  removeProvider(name: string): Promise<PiProviderEntry[]>;
  /**
   * 探测某个 endpoint 是否可达（用户点击才执行，不随页面加载联网）。
   * @param baseUrl 要探测的地址。
   */
  probeProvider(baseUrl: string): Promise<PiProviderProbeResult>;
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
  /** 当前是否启用（未被 `-path` 排除）。 */
  enabled: boolean;
}

/** 技能总览。 */
export interface PiSkillsView {
  /** 发现的技能列表。 */
  skills: PiSkillEntry[];
  /** 是否把技能注册为 `/skill:name` 命令。 */
  enableSkillCommands: boolean;
  /** settings.json 路径。 */
  settingsPath: string;
  /** settings.json 里显式配置的 skills 条目（供排障）。 */
  configured: string[];
  /** 配置文件损坏信息。 */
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

/** 新增 / 编辑 MCP server 的输入。 */
export interface PiMcpServerInput {
  /** server 名；仅字母、数字、下划线与连字符。 */
  name: string;
  /** 传输类型。 */
  transport: "stdio" | "http";
  /** stdio 可执行文件。 */
  command: string;
  /** stdio 参数。 */
  args: string[];
  /** http 地址。 */
  url: string;
  /**
   * stdio 的 env，`KEY=VALUE` 多行文本。
   * `undefined` 表示保持原样（用于编辑时不覆盖已有密钥）。
   */
  env?: string;
  /** http 的 headers，`KEY=VALUE` 多行文本。`undefined` 表示保持原样。 */
  headers?: string;
  /** 描述。 */
  description?: string;
  /** 服务器级暴露方式；空字符串表示不设置。 */
  exposure?: string;
  /** 工具级暴露方式；空字符串表示不设置。 */
  toolExposure?: string;
  /** 单次请求超时（秒）；undefined 表示不设置。 */
  timeout?: number;
  /**
   * 写入哪个文件。新增默认 `user`；编辑时沿用条目原有 scope，
   * 避免把项目级条目复制到用户级（§20.2）。
   */
  scope: "user" | "project";
  /** 是否启用。 */
  enabled: boolean;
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
  /** 读取技能总览。 */
  get(): Promise<PiSkillsView>;
  /** 开关「注册为 /skill:name」。 */
  setCommandsEnabled(enabled: boolean): Promise<PiSkillsView>;
  /** 启用 / 禁用单个技能。 */
  setEnabled(path: string, enabled: boolean): Promise<PiSkillsView>;
  /** 安装（调 `pi install`）。 */
  install(source: string): Promise<{ output: string; view: PiSkillsView }>;
  /** 卸载（调 `pi remove`）。 */
  remove(source: string): Promise<{ output: string; view: PiSkillsView }>;
}

/** MCP 桥。 */
export interface McpApi {
  /** 读取 server 列表。 */
  get(): Promise<PiMcpView>;
  /** 新增或更新 server。 */
  save(input: PiMcpServerInput): Promise<PiMcpView>;
  /** 切换 enabled / exposure。 */
  update(name: string, patch: { enabled?: boolean; exposure?: string }): Promise<PiMcpView>;
  /** 删除 server。 */
  remove(name: string): Promise<PiMcpView>;
  /** 探测连接状态（会真的连接）。 */
  probe(): Promise<PiMcpProbeResult>;
  /** 触发 OAuth 登录；返回取消函数。 */
  login(name: string): Promise<{ ok: boolean; output: string }>;
  /** 登出。 */
  logout(name: string): Promise<{ ok: boolean; output: string }>;
  /** 取消正在进行的登录。 */
  cancelLogin(): Promise<void>;
  /** 读取 mcp.log 尾部。 */
  logTail(): Promise<string>;
}
