/**
 * 聊天与流式状态归并逻辑（纯函数部分）。
 *
 * 这些函数不触碰 React，便于单独推理与测试：给定旧状态与一个事件，
 * 返回新状态。所有流式重建规则都集中在此处，
 * 对应 AGENTS.md §6.4 的「事件 → UI 映射」与 docs/json.md
 * 的「Reconstruct streaming messages」。
 */

import { buildImageMarker } from "@renderer/lib/image-marker";
import type {
  AgentMessage,
  AssistantMessage,
  BashExecutionMessage,
  BashResult,
  AssistantStreamEvent,
  ContentBlock,
  ImageContent,
  PiSessionEvent,
  TextContent,
  ThinkingContent,
  ToolCall,
  ToolResultMessage,
  Usage,
} from "@shared/types";

/** 一次工具执行的渲染状态。 */
export interface ToolRun {
  /** 关联的工具调用 id。 */
  toolCallId: string;
  /** 工具名。 */
  toolName: string;
  /** 调用参数。 */
  args: Record<string, unknown>;
  /** 执行阶段：进行中、成功、失败。 */
  status: "running" | "done" | "error";
  /** 合并后的文本输出。 */
  output: string;
  /**
   * 输出被界面侧截断时的原始字符数（主进程裁剪载荷时写入）。
   *
   * 只影响展示：会话文件与模型上下文里都是完整内容。
   */
  outputFullChars?: number;
  /** 结果里的图片（载荷已裁剪，渲染层凭 ref 按需取回）。 */
  images?: Array<{ ref: string; mimeType: string; chars: number }>;
  /** 工具特有详情；`edit` 的差异信息就在其中。 */
  details?: unknown;
  /** 执行耗时（毫秒）。 */
  durationMs?: number;
}

/** 消息流中的一条记录。 */
export interface ChatEntry {
  /** 稳定的列表 key；插入时分配，之后不变。 */
  key: string;
  /** 消息本体。 */
  message: AgentMessage;
  /** 为 true 表示该助手消息仍在流式输出。 */
  streaming: boolean;
}

/**
 * 正在进行的重试。
 *
 * 两个来源共用一套结构（`docs/json.md` 是两条独立通道）：
 * - `turn`：助手回合失败后的自动重试（`auto_retry_*`）；
 * - `summarization`：压缩 / 分支摘要的重试（`summarization_retry_*`）。
 *
 * `startedAt` 是**客户端**收到事件的时间：协议只给 `delayMs`，
 * 界面要显示「还有几秒」就得自己起算。
 */
export interface RetryState {
  kind: "turn" | "summarization";
  /** 仅 `summarization` 有意义：是压缩还是分支摘要。 */
  source?: "compaction" | "branchSummary";
  attempt: number;
  maxAttempts: number;
  delayMs: number;
  startedAt: number;
  errorMessage: string;
}

/** 聊天区域的全部状态。 */
export interface ChatState {
  /** 按时间顺序排列的消息。 */
  entries: ChatEntry[];
  /** 工具执行状态，按工具调用 id 索引。 */
  toolRuns: Record<string, ToolRun>;
  /** 排队中的引导与跟进消息（docs/json.md "queue_update"）。 */
  queue: { steering: string[]; followUp: string[] };
  /** 是否有 agent 运行在进行中。 */
  streaming: boolean;
  /** 是否正在压缩上下文。 */
  compacting: boolean;
  /** 自动重试信息；无重试时为 null（见 `RetryState`）。 */
  retry: RetryState | null;
  /**
   * 用户是否刚主动取消了重试（`abort_retry`）。
   *
   * Pi 取消后会发 `auto_retry_end {success:false, finalError:"Retry cancelled"}`。
   * 那是**预期的结果**，不能变成一条红色错误横幅；用这个标记吸收它，
   * 然后在下一次重试 / 新一轮 / 重置时清掉。
   */
  retryCancelled: boolean;
  /** 最近一次错误提示，展示后可清除。 */
  lastError: string | null;
  /** 下一个可用的 entry key 序号。 */
  nextKey: number;
}

/** 聊天状态支持的 action。 */
export type ChatAction =
  /**
   * 整体重置（切换 / 新建会话、重新载入快照）。
   *
   * `streaming` / `compacting` 必须由 `get_state` 传入：切回一个**还在跑**的会话时，
   * 若一律置为 false，界面会以为空闲，于是发送走 `prompt` —— Pi 直接报
   * 「Agent is already processing」，消息发不出去（实测）。
   */
  | { type: "reset"; entries: AgentMessage[]; streaming?: boolean; compacting?: boolean }
  /** 只改运行态（用于纠正过期的本地判断，例如 `prompt` 被拒后）。 */
  | { type: "setRunState"; streaming?: boolean; compacting?: boolean }
  /** `at` 为事件到达时间（毫秒），用于「还剩几秒」的倒计时；省略时按 0 处理。 */
  | { type: "event"; event: PiSessionEvent; at?: number }
  | { type: "clearError" }
  | { type: "markStopped" }
  /** 用户主动取消重试（`abort_retry`）：只摘掉重试卡片，不改变流式标志。 */
  | { type: "clearRetry" }
  /**
   * 把一条已完成的 `!command` 结果追加为真正的消息条目（`bashExecution`）。
   *
   * 完成后不能再以页尾临时卡片（`BashCard`）常驻：它会一直钉在输入框上方，
   * 新消息还只能插到它前面，并让 ChatView 在空态 / 非空两棵根节点间切换闪烁。
   * 追加成与 Pi 历史落盘同构的 `bashExecution` 条目后，卡片按时间顺序进入消息流，
   * 后续消息自然排在它后面。
   */
  | { type: "appendBashExecution"; command: string; result: BashResult; timestamp?: number };

/** 初始状态：空会话、无工具、空闲。 */
export const initialChatState: ChatState = {
  entries: [],
  toolRuns: {},
  queue: { steering: [], followUp: [] },
  streaming: false,
  compacting: false,
  retry: null,
  retryCancelled: false,
  lastError: null,
  nextKey: 1,
};

/**
 * 从工具结果载荷中提取纯文本。
 *
 * 工具结果通常是单个文本块，但也可能是多个块或包含图片。
 * 图片块在此阶段忽略：界面只展示文本。
 *
 * @param content 工具结果的 content 数组。
 * @returns 以换行连接的文本。
 */
/**
 * 收集内容块里的图片引用。
 *
 * @param content 工具结果内容。
 * @returns 图片描述数组；没有图片时返回 undefined（避免无谓分配）。
 */
export function contentImages(
  content: (TextContent | ImageContent)[] | undefined,
): ToolRun["images"] {
  if (!content) return undefined;
  const images = content.flatMap((block) => {
    if (block.type !== "image") return [];
    const ref = block.omitted?.ref;
    // 没有 ref（缓存淘汰或旧版本载荷）就不给缩略图，界面只显示占位。
    return ref ? [{ ref, mimeType: block.mimeType, chars: block.omitted?.base64Chars ?? 0 }] : [];
  });
  return images.length > 0 ? images : undefined;
}

export function contentTruncatedChars(
  content: (TextContent | ImageContent)[] | undefined,
): number | undefined {
  if (!content) return undefined;
  let max: number | undefined;
  for (const block of content) {
    if (block.type !== "text") continue;
    const full = (block as TextContent).truncated?.fullChars;
    if (typeof full === "number" && (max === undefined || full > max)) max = full;
  }
  return max;
}

export function contentToText(content: (TextContent | ImageContent)[] | undefined): string {
  if (!content) return "";
  return content
    .map((block) => {
      if (block.type === "text") return block.text;
      // 图片本体不渲染，只留一行**语言无关**的标记；文案由渲染层按当前语言生成。
      return buildImageMarker(block.mimeType, block.omitted?.base64Chars ?? 0);
    })
    .filter((text) => text.trim() !== "")
    .join("\n");
}

/**
 * 从历史消息推导工具执行状态。
 *
 * `get_messages` 返回的是「调用 + 结果」两条消息，而界面希望以工具卡片呈现，
 * 因此这里把 `toolResult` 归并到对应 `toolCallId` 上，
 * 使历史会话与实时流式会话的渲染路径完全一致。
 *
 * @param messages 当前分支上的全部消息。
 * @returns 按工具调用 id 索引的执行状态。
 */
export function deriveToolRuns(messages: AgentMessage[]): Record<string, ToolRun> {
  const runs: Record<string, ToolRun> = {};

  for (const message of messages) {
    // 先登记调用本身，这样即便结果缺席也能显示「调用过」。
    if (message.role === "assistant") {
      for (const block of message.content) {
        if (block.type === "toolCall") {
          runs[block.id] = {
            toolCallId: block.id,
            toolName: block.name,
            args: block.arguments ?? {},
            // 还没有 toolResult：历史会话里这种调用可能是被中断的，标成 `running`
            // 会被当成「正在执行」；标 `done` 又谎称成功。这里用 `running`，
            // 由 UI 结合「会话是否流式」决定提示（评审第 5 轮 #3）。
            status: "running",
            output: "",
          };
        }
      }
      continue;
    }

    // 结果覆盖对应调用的输出与状态。
    if (message.role === "toolResult") {
      const existing = runs[message.toolCallId];
      runs[message.toolCallId] = {
        toolCallId: message.toolCallId,
        toolName: message.toolName,
        args: existing?.args ?? {},
        status: message.isError ? "error" : "done",
        output: contentToText(message.content),
        outputFullChars: contentTruncatedChars(message.content),
        images: contentImages(message.content),
        details: message.details,
      };
    }
  }

  return runs;
}

/**
 * 把历史消息包装成带 key 的 entry 列表。
 *
 * @param messages 会话消息。
 * @param startKey 起始 key 序号，保证与已有 entry 不冲突。
 * @returns entry 列表与下一个可用 key。
 */
function toEntries(
  messages: AgentMessage[],
  startKey: number,
): { entries: ChatEntry[]; nextKey: number } {
  let key = startKey;
  const entries = messages.map<ChatEntry>((message) => ({
    key: `entry-${key++}`,
    message,
    streaming: false,
  }));
  return { entries, nextKey: key };
}

/**
 * 判断一条历史 `bashExecution` 消息是否就是本次已完成的 `!command` 结果。
 *
 * 后台完成时 UI 仍保留着本地完成的卡片、而切回该运行时后 `get_messages`
 * 又带回同一条历史；两侧比对命令、退出码与输出即可避免重复显示。
 * `truncated` 在主进程展示裁剪后可能是 `{ fullChars }` 对象，按真值比较。
 *
 * @param message 历史消息。
 * @param command 命令文本。
 * @param result 本次结果。
 * @returns 同一条结果时 true。
 */
export function bashExecutionMatchesResult(
  message: BashExecutionMessage,
  command: string,
  result: BashResult,
): boolean {
  if (message.command !== command) return false;
  if (message.exitCode !== result.exitCode) return false;
  if (message.cancelled !== result.cancelled) return false;
  const truncated =
    typeof message.truncated === "object" ? true : message.truncated === true;
  if (truncated !== result.truncated) return false;
  if (message.output === result.output) return true;
  // 历史载荷可能被 display-payload 截到 64KB：本地结果以前缀开头也视为同一条。
  return (
    message.output !== "" &&
    result.output.startsWith(message.output) &&
    (typeof message.truncated === "object" ||
      message.output.length >= 64 * 1024)
  );
}

/**
 * 聊天状态归并器。
 *
 * @param state 旧状态。
 * @param action 要应用的 action。
 * @returns 新状态（始终返回新对象，不修改入参）。
 */
export function chatReducer(state: ChatState, action: ChatAction): ChatState {
  switch (action.type) {
    case "reset": {
      // 切换/新建会话时整体重置，工具状态从历史重新推导。
      const { entries, nextKey } = toEntries(action.entries, 1);
      return {
        ...initialChatState,
        entries,
        nextKey,
        toolRuns: deriveToolRuns(action.entries),
        // 运行态来自 `get_state`：会话可能在后台还在生成（§7.12）。
        streaming: action.streaming === true,
        compacting: action.compacting === true,
      };
    }

    case "setRunState":
      return {
        ...state,
        streaming: action.streaming ?? state.streaming,
        compacting: action.compacting ?? state.compacting,
      };

    case "clearError":
      return state.lastError === null ? state : { ...state, lastError: null };

    case "clearRetry":
      // 只影响重试：`abort_retry` 不中止整轮，因此 streaming 保持原样
      // （Pi 之后会自己发 `auto_retry_end` / `agent_settled` 收尾）。
      // 标记「用户主动取消」：随后那条 `finalError: "Retry cancelled"` 不当作故障。
      return state.retry === null
        ? state
        : { ...state, retry: null, retryCancelled: true };

    case "markStopped":
      // 中止后没有任何 agent_settled 时兜底清除流式标志；重试同样要停，
      // 否则「已中止」的界面上还挂着一张「N 秒后重试」的卡片。
      // `compacting` 也要清：中止时压缩事件可能不会再来，
      // 否则状态卡的「压缩中」永久挂着（评审第 5 轮 #2）。
      return state.streaming || state.retry !== null || state.compacting
        ? {
            ...state,
            streaming: false,
            compacting: false,
            retry: null,
            retryCancelled: false,
            entries: state.entries.map((entry) =>
              entry.streaming ? { ...entry, streaming: false } : entry,
            ),
          }
        : state;

    case "appendBashExecution": {
      // 失败结果（IPC 错误 / 运行时已结束）没有对应的 Pi 历史消息，不伪造
      // bashExecution（它要求合法退出码）；由调用方保留可关闭的错误卡片。
      if (action.result.error !== undefined) return state;
      const message: BashExecutionMessage = {
        role: "bashExecution",
        command: action.command,
        output: action.result.output,
        exitCode: action.result.exitCode,
        cancelled: action.result.cancelled,
        truncated: action.result.truncated,
        ...(action.result.fullOutputPath === undefined
          ? {}
          : { fullOutputPath: action.result.fullOutputPath }),
        timestamp: action.timestamp ?? Date.now(),
      };
      return {
        ...state,
        entries: [
          ...state.entries,
          { key: `entry-${state.nextKey}`, message, streaming: false },
        ],
        nextKey: state.nextKey + 1,
      };
    }

    case "event":
      return applyEvent(state, action.event, action.at ?? 0);

    default:
      return state;
  }
}

/**
 * 应用一个 Pi 会话事件到聊天状态。
 *
 * @param state 旧状态。
 * @param event 归一化后的事件。
 * @param at 事件到达时间（毫秒），重试倒计时用它起算。
 * @returns 新状态。
 */
function applyEvent(state: ChatState, event: PiSessionEvent, at: number): ChatState {
  switch (event.type) {
    // ---- 运行生命周期 -------------------------------------------------
    case "agent_start":
      // 一轮运行开始：清掉上一轮的提示信息（含「用户取消过重试」的标记）。
      return { ...state, streaming: true, retry: null, retryCancelled: false, lastError: null };

    case "agent_end":
      // 低层运行结束，但自动重试、压缩或排队消息仍可能继续，
      // 因此这里不结束「正在生成」状态，等 agent_settled。
      return state;

    case "agent_settled":
      return {
        ...state,
        streaming: false,
        compacting: false,
        // 一轮彻底结束：重试不可能还在进行（中止 / 失败都走到这里），
        // 不清掉会让卡片一直挂着「3s 后重试」（实测中止后残留）。
        retry: null,
        // 收尾时确保没有任何 entry 停留在流式态。
        entries: state.entries.map((entry) =>
          entry.streaming ? { ...entry, streaming: false } : entry,
        ),
      };

    case "turn_start":
    case "turn_end":
      return state;

    // ---- 消息生命周期 -------------------------------------------------
    case "message_start":
      return appendMessage(state, event.message);

    case "message_end": {
      const finished = event.message;

      // `toolResult` 不是独立气泡：它归属于对应工具卡片，因此不新增 entry。
      if (finished.role === "toolResult") {
        return {
          ...state,
          toolRuns: {
            ...state.toolRuns,
            [finished.toolCallId]: mergeToolResult(state.toolRuns[finished.toolCallId], finished),
          },
        };
      }

      return finalizeMessage(state, finished);
    }

    case "message_update":
      return applyStreamEvent(state, event.assistantMessageEvent, event.usage);

    // ---- 工具执行 -----------------------------------------------------
    case "tool_execution_start":
      return {
        ...state,
        toolRuns: {
          ...state.toolRuns,
          [event.toolCallId]: {
            toolCallId: event.toolCallId,
            toolName: event.toolName,
            args: event.args,
            status: "running",
            output: "",
          },
        },
      };

    case "tool_execution_update": {
      const previous = state.toolRuns[event.toolCallId];
      return {
        ...state,
        toolRuns: {
          ...state.toolRuns,
          [event.toolCallId]: {
            toolCallId: event.toolCallId,
            toolName: event.toolName,
            args: event.args,
            status: "running",
            // 部分结果按协议是「最新快照」，因此整体替换而非追加。
            output: contentToText(event.partialResult.content),
            outputFullChars: contentTruncatedChars(event.partialResult.content),
            images: contentImages(event.partialResult.content),
            details: event.partialResult.details ?? previous?.details,
          },
        },
      };
    }

    case "tool_execution_end":
      return {
        ...state,
        toolRuns: {
          ...state.toolRuns,
          [event.toolCallId]: {
            toolCallId: event.toolCallId,
            toolName: event.toolName,
            args: state.toolRuns[event.toolCallId]?.args ?? {},
            status: event.isError ? "error" : "done",
            output: contentToText(event.result.content),
            outputFullChars: contentTruncatedChars(event.result.content),
            images: contentImages(event.result.content),
            details: event.result.details,
            durationMs: event.durationMs,
          },
        },
      };

    // ---- 队列 ---------------------------------------------------------
    case "queue_update":
      return { ...state, queue: { steering: event.steering, followUp: event.followUp } };

    // ---- 压缩 ---------------------------------------------------------
    case "compaction_start":
      return { ...state, compacting: true };

    case "compaction_end": {
      // 成功压缩：把摘要作为一条消息插到末尾，渲染成与历史会话
      // （`get_messages` 给出的 `compactionSummary`）完全一致的卡片。
      const summary = event.result?.summary?.trim();
      const last = state.entries[state.entries.length - 1];
      const alreadyShown =
        last?.message.role === "compactionSummary" && last.message.summary === summary;

      const entries =
        summary && !alreadyShown
          ? [
              ...state.entries,
              {
                key: `entry-${state.nextKey}`,
                message: {
                  role: "compactionSummary" as const,
                  summary,
                  tokensBefore: event.result?.tokensBefore ?? 0,
                  timestamp: Date.now(),
                },
                streaming: false,
              },
            ]
          : state.entries;

      return {
        ...state,
        compacting: false,
        entries,
        nextKey: entries === state.entries ? state.nextKey : state.nextKey + 1,
        lastError: event.result
          ? null
          : event.aborted
            ? null
            // 有具体原因就带上（界面层再决定是否换成友好文案）；
            // 否则放一个稳定的键值，由界面层翻译。
            : (event.errorMessage ?? "error.compactionFailed"),
      };
    }

    // ---- 重试 ---------------------------------------------------------
    case "auto_retry_start":
      return {
        ...state,
        retryCancelled: false,
        retry: {
          kind: "turn",
          attempt: event.attempt,
          maxAttempts: event.maxAttempts,
          delayMs: event.delayMs,
          startedAt: at,
          errorMessage: event.errorMessage,
        },
      };

    case "auto_retry_end":
      return {
        ...state,
        retry: null,
        retryCancelled: false,
        // 重试最终失败时保留错误信息，让用户知道发生了什么；
        // 但「用户自己点了取消」导致的失败不是故障，不写横幅。
        lastError:
          event.success || state.retryCancelled
            ? null
            : (event.finalError ?? "error.retryFailed"),
      };

    case "summarization_retry_scheduled":
      return {
        ...state,
        retry: {
          kind: "summarization",
          source: state.retry?.source,
          attempt: event.attempt,
          maxAttempts: event.maxAttempts,
          delayMs: event.delayMs,
          startedAt: at,
          errorMessage: event.errorMessage,
        },
      };

    case "summarization_retry_attempt_start":
      return {
        ...state,
        // `scheduled` 先到、`attempt_start` 后到（可带来源）：来源只在这里补全。
        retry: state.retry ? { ...state.retry, source: event.source } : state.retry,
      };

    case "summarization_retry_finished":
      return { ...state, retry: null };

    // ---- 其他状态 -----------------------------------------------------
    case "session_info_changed":
    case "thinking_level_changed":
      // 这两类事件由外层同步到会话状态，不影响消息流。
      return state;

    default:
      return state;
  }
}

/**
 * 追加一条新消息。
 *
 * 助手消息以流式态插入（其 `stopReason` 为 `pending`）；
 * 用户消息直接作为普通 entry。
 *
 * @param state 旧状态。
 * @param message 新消息。
 * @returns 新状态。
 */
function appendMessage(state: ChatState, message: AgentMessage): ChatState {
  const key = `entry-${state.nextKey}`;
  return {
    ...state,
    nextKey: state.nextKey + 1,
    entries: [
      ...state.entries,
      {
        key,
        message,
        streaming: message.role === "assistant" && message.stopReason === "pending",
      },
    ],
  };
}

/**
 * 用权威消息定稿一条已存在的 entry。
 *
 * `message_end` 携带的是完整消息（docs/json.md "Message events"），
 * 因此整体替换、不再叠加增量。替换目标按角色区分：
 * - 助手消息：替换最近一条仍在流式状态的助手 entry；
 * - 其他角色（用户 / shell 执行）：按时间戳找到同一消息并替换。
 *
 * 如果两者都找不到，才作为新 entry 追加 —— 但绝不重复插入同一角色消息，
 * 否则用户会看到内容完全相同的两条气泡。
 *
 * @param state 旧状态。
 * @param message 权威消息。
 * @returns 新状态。
 */
function finalizeMessage(state: ChatState, message: AgentMessage): ChatState {
  // 助手消息：只可能对应尾部那条流式草稿。
  if (message.role === "assistant") {
    for (let index = state.entries.length - 1; index >= 0; index -= 1) {
      const entry = state.entries[index];
      if (entry.message.role === "assistant" && entry.streaming) {
        const entries = [...state.entries];
        entries[index] = { key: entry.key, message, streaming: false };
        return { ...state, entries };
      }
    }
  }

  // 其他角色：按角色 + 时间戳匹配已插入的那条（message_start 已经建好骨架）。
  for (let index = state.entries.length - 1; index >= 0; index -= 1) {
    const entry = state.entries[index];
    if (entry.message.role === message.role && entry.message.timestamp === message.timestamp) {
      const entries = [...state.entries];
      entries[index] = { key: entry.key, message, streaming: false };
      return { ...state, entries };
    }
  }

  // 兜底：确实没有对应 entry（例如历史回填后直接收到 message_end）。
  const appended = appendMessage(state, message);
  return {
    ...appended,
    entries: appended.entries.map((entry, index) =>
      index === appended.entries.length - 1 ? { ...entry, streaming: false } : entry,
    ),
  };
}

/**
 * 应用一次助手流式更新。
 *
 * 规则（docs/json.md "Reconstruct streaming messages"）：
 * - `*_delta` 是增量，追加到对应内容块；
 * - `*_end` 携带权威内容，覆盖该块累积的增量；
 * - 工具调用参数以 `toolcall_end` 的完整对象为准，
 *   `toolcall_delta` 的片段仅用于过渡显示。
 *
 * @param state 旧状态。
 * @param streamEvent 嵌套的助手流式事件。
 * @param usage 可选的累计用量。
 * @returns 新状态。
 */
function applyStreamEvent(
  state: ChatState,
  streamEvent: AssistantStreamEvent,
  usage: Usage | undefined,
): ChatState {
  const index = findStreamingAssistantIndex(state.entries);
  if (index === -1) {
    // 极端情况下增量先于 message_start 到达：创建一条草稿承载它。
    return state;
  }

  const entry = state.entries[index];
  const message = entry.message as AssistantMessage;
  const content = [...message.content];

  // 确保目标下标的块存在，类型由事件决定。
  const ensureBlock = (contentIndex: number, factory: () => ContentBlock): ContentBlock => {
    const existing = content[contentIndex];
    return existing ?? factory();
  };

  switch (streamEvent.type) {
    case "start":
      break;

    case "text_start":
      content[streamEvent.contentIndex] = { type: "text", text: "" };
      break;

    case "text_delta": {
      const block = ensureBlock(streamEvent.contentIndex, () => ({ type: "text", text: "" }));
      const textBlock = block.type === "text" ? block : { type: "text" as const, text: "" };
      content[streamEvent.contentIndex] = {
        type: "text",
        text: textBlock.text + streamEvent.delta,
      };
      break;
    }

    case "text_end":
      // 权威内容覆盖增量拼接结果，修正可能的重复或丢字。
      content[streamEvent.contentIndex] = { type: "text", text: streamEvent.content };
      break;

    case "thinking_start":
      content[streamEvent.contentIndex] = { type: "thinking", thinking: "" };
      break;

    case "thinking_delta": {
      const block = ensureBlock(streamEvent.contentIndex, () => ({
        type: "thinking",
        thinking: "",
      }));
      const thinkingBlock =
        block.type === "thinking" ? block : { type: "thinking" as const, thinking: "" };
      content[streamEvent.contentIndex] = {
        type: "thinking",
        thinking: thinkingBlock.thinking + streamEvent.delta,
      };
      break;
    }

    case "thinking_end":
      content[streamEvent.contentIndex] = { type: "thinking", thinking: streamEvent.content };
      break;

    case "toolcall_start":
      // 先放一个占位调用，让界面立刻出现「正在准备工具」的卡片。
      content[streamEvent.contentIndex] = {
        type: "toolCall",
        id: streamEvent.id,
        name: streamEvent.toolName,
        arguments: {},
      };
      break;

    case "toolcall_delta":
      // 参数片段不落地：拼接后的 JSON 无法可靠解析，
      // 完整参数在 toolcall_end 中一次性给出。
      break;

    case "toolcall_end":
      content[streamEvent.contentIndex] = streamEvent.toolCall;
      break;

    default:
      break;
  }

  const entries = [...state.entries];
  entries[index] = {
    ...entry,
    message: {
      ...message,
      content,
      // 用量可能缺席；缺席时保留旧值。
      usage: usage ?? message.usage,
    },
  };

  return { ...state, entries };
}

/**
 * 找到最近一条仍在流式输出的助手消息下标。
 *
 * @param entries 消息列表。
 * @returns 下标；不存在时返回 -1。
 */
function findStreamingAssistantIndex(entries: ChatEntry[]): number {
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    const entry = entries[index];
    if (entry.message.role === "assistant" && entry.streaming) return index;
  }
  return -1;
}

/**
 * 把一条 `toolResult` 消息合并进已有的工具执行状态。
 *
 * @param existing 已有的执行状态，可能不存在。
 * @param message 工具结果消息。
 * @returns 合并后的执行状态。
 */
function mergeToolResult(
  existing: ToolRun | undefined,
  message: ToolResultMessage,
): ToolRun {
  return {
    toolCallId: message.toolCallId,
    toolName: message.toolName,
    args: existing?.args ?? {},
    status: message.isError ? "error" : "done",
    output: contentToText(message.content),
    outputFullChars: contentTruncatedChars(message.content),
    images: contentImages(message.content),
    details: message.details ?? existing?.details,
    durationMs: existing?.durationMs,
  };
}

/**
 * 判断一个内容块是否是工具调用块。
 *
 * @param block 内容块。
 * @returns 是工具调用时返回 true。
 */
export function isToolCall(block: ContentBlock): block is ToolCall {
  return block.type === "toolCall";
}

/**
 * 判断一个内容块是否是思考块。
 *
 * @param block 内容块。
 * @returns 是思考块时返回 true。
 */
export function isThinking(block: ContentBlock): block is ThinkingContent {
  return block.type === "thinking";
}
