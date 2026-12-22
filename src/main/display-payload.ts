/**
 * 「主进程 → 渲染层」的展示载荷裁剪（AGENTS.md §7.9、§12）。
 *
 * 为什么需要：完整历史快照（主进程由 `get_entries` 重建）包含每个工具调用的全部输出。
 * 实测一个 80MB 的会话光是这一跳就要 4.7 秒（JSON 序列化 + 结构化克隆 + 解析），
 * 而界面一次也只显示一屏。
 *
 * 纪律：
 * - **只裁剪展示载荷**，会话文件与 Pi 的上下文完全不受影响；
 * - 块级上限固定，裁剪后统一附加 `truncated.fullChars`，界面据此提示「共 N 字符」；
 * - 不做文本改写（不插入省略号），渲染层自己决定怎么表达，避免污染原文。
 */

import type { AgentMessage } from "../shared/types";
import { imageStore } from "./image-store";

/** 单个文本块允许通过 IPC 的最大字符数。 */
export const MAX_TEXT_BLOCK_CHARS = 64 * 1024;

/**
 * 展示载荷里是否清空图片数据。
 *
 * 界面目前不渲染历史图片（§12 未做图片输入/查看），而 base64 数据是最容易
 * 撑爆载荷的部分：实测一个 82MB 会话里 50MB 全是图片，单次 `getMessages`
 * 要 4.2 秒。清空后渲染层显示「图片已省略」占位，模型上下文不受影响。
 */
export const OMIT_IMAGE_DATA = true;

/**
 * 裁剪单条消息里的超长文本块。
 *
 * 只处理 `content` 里的 text 块；工具结果的 `details`（例如 edit 的 patch）
 * 通常不大，且裁剪它会破坏差异视图，因此原样保留。
 *
 * @param message 原始消息。
 * @returns 裁剪后的消息（未超限时返回原对象，避免无谓复制）。
 */
function truncateMessage(message: AgentMessage): AgentMessage {
  const record = message as unknown as { content?: unknown; output?: unknown; role?: unknown };

  // `bashExecution` 消息没有 `content`，正文在顶层 `output` 上（§7.13 的 `!command`）：
  // 不裁它的话，一条 `!cat hugefile` 会整段过 IPC 并塞进 DOM。
  if (record.role === "bashExecution" && typeof record.output === "string") {
    if (record.output.length <= MAX_TEXT_BLOCK_CHARS) return message;
    return {
      ...record,
      output: record.output.slice(0, MAX_TEXT_BLOCK_CHARS),
      truncated: { fullChars: record.output.length },
    } as unknown as AgentMessage;
  }

  if (!Array.isArray(record.content)) return message;

  let changed = false;
  const content = record.content.map((block) => {
    if (!block || typeof block !== "object") return block;
    const item = block as { type?: string; text?: unknown; data?: unknown; mimeType?: string };

    // 图片：清空 base64，只留媒体类型与原始大小（界面不渲染历史图片）。
    if (OMIT_IMAGE_DATA && item.type === "image" && typeof item.data === "string" && item.data !== "") {
      changed = true;
      // 数据留在主进程内存里，渲染层凭 ref 按需取（点开看大图时才需要）。
      const ref = imageStore.put(item.data, typeof item.mimeType === "string" ? item.mimeType : "image/png");
      return { ...item, data: "", omitted: { base64Chars: item.data.length, ref } };
    }

    if (item.type !== "text" || typeof item.text !== "string") return block;
    if (item.text.length <= MAX_TEXT_BLOCK_CHARS) return block;

    changed = true;
    return {
      ...item,
      text: item.text.slice(0, MAX_TEXT_BLOCK_CHARS),
      truncated: { fullChars: item.text.length },
    };
  });

  return changed ? ({ ...record, content } as unknown as AgentMessage) : message;
}

/**
 * 裁剪事件载荷里携带的消息 / 内容块。
 *
 * 为什么不能只裁 `getMessages`：实时工具执行（`tool_execution_*`）与
 * `message_start/end` 会直接把内容推给渲染层，图片与超长文本同样会撑大帧。
 * 这里统一走同一套裁剪规则，界面的缩略图也能拿到 `omitted.ref`。
 *
 * @param event 归一化后的会话事件。
 * @returns 裁剪后的事件；不需要裁剪时返回原对象。
 */
export function trimEventPayload<T extends { type: string }>(event: T): T {
  const record = event as unknown as Record<string, unknown>;

  /** 就地替换消息（返回新对象，不修改入参）。 */
  const trimMessage = (value: unknown): unknown =>
    value && typeof value === "object" ? truncateForDisplay([value as AgentMessage])[0] : value;

  const trimResult = (value: unknown): unknown => {
    if (!value || typeof value !== "object") return value;
    const result = value as { content?: unknown };
    if (!Array.isArray(result.content)) return value;
    const trimmed = truncateForDisplay([{ content: result.content } as unknown as AgentMessage])[0] as unknown as {
      content?: unknown;
    };
    return trimmed.content === result.content ? value : { ...result, content: trimmed.content };
  };

  switch (event.type) {
    case "message_start":
    case "message_end": {
      const next = trimMessage(record.message);
      return next === record.message ? event : ({ ...record, message: next } as unknown as T);
    }
    case "tool_execution_update": {
      const next = trimResult(record.partialResult);
      return next === record.partialResult ? event : ({ ...record, partialResult: next } as unknown as T);
    }
    case "tool_execution_end": {
      const next = trimResult(record.result);
      return next === record.result ? event : ({ ...record, result: next } as unknown as T);
    }
    default:
      return event;
  }
}

/**
 * 批量裁剪消息数组。
 *
 * @param messages 原始消息。
 * @returns 裁剪后的消息；没有需要裁剪的内容时返回原数组。
 */
export function truncateForDisplay(messages: AgentMessage[]): AgentMessage[] {
  let changed = false;
  const next = messages.map((message) => {
    const truncated = truncateMessage(message);
    if (truncated !== message) changed = true;
    return truncated;
  });
  return changed ? next : messages;
}
