/**
 * 「主进程 → 渲染层」的展示载荷裁剪（AGENTS.md §7.9、§12）。
 *
 * 为什么需要：`get_messages` 返回的是**完整**历史，包含每个工具调用的全部输出。
 * 实测一个 80MB 的会话光是这一跳就要 4.7 秒（JSON 序列化 + 结构化克隆 + 解析），
 * 而界面一次也只显示一屏。
 *
 * 纪律：
 * - **只裁剪展示载荷**，会话文件与 Pi 的上下文完全不受影响；
 * - 块级上限固定，裁剪后统一附加 `truncated.fullChars`，界面据此提示「共 N 字符」；
 * - 不做文本改写（不插入省略号），渲染层自己决定怎么表达，避免污染原文。
 */

import type { AgentMessage } from "../shared/types";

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
  const record = message as unknown as { content?: unknown };
  if (!Array.isArray(record.content)) return message;

  let changed = false;
  const content = record.content.map((block) => {
    if (!block || typeof block !== "object") return block;
    const item = block as { type?: string; text?: unknown; data?: unknown; mimeType?: string };

    // 图片：清空 base64，只留媒体类型与原始大小（界面不渲染历史图片）。
    if (OMIT_IMAGE_DATA && item.type === "image" && typeof item.data === "string" && item.data !== "") {
      changed = true;
      return { ...item, data: "", omitted: { base64Chars: item.data.length } };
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
