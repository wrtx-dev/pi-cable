/**
 * 生成中「追加指令」的纯逻辑（AGENTS.md §7.1、§8）。
 *
 * 两种语义（docs/rpc-commands.md `streamingBehavior`）：
 * - `steer`   —— 当前这轮的工具调用跑完就插进去，能立刻改方向；
 * - `followUp` —— 等 agent 自己停下来之后再投递，适合补充后续任务。
 *
 * 这里只放不依赖 React 的部分：队列文本的可读化、清空后回填草稿。
 */

import type { StreamingSendMode } from "@shared/types";

/** 排队中的两类消息。 */
export interface QueuedMessages {
  /** 引导队列（会被尽快插入）。 */
  steering: string[];
  /** 跟进队列（等本轮结束）。 */
  followUp: string[];
}

/** 空队列常量（避免每帧新建对象）。 */
export const emptyQueue: QueuedMessages = { steering: [], followUp: [] };

/**
 * 队列里是否还有消息。
 *
 * @param queue 队列状态。
 * @returns 任一队列非空时返回 true。
 */
export function hasQueued(queue: QueuedMessages | undefined): boolean {
  if (!queue) return false;
  return queue.steering.length > 0 || queue.followUp.length > 0;
}

/**
 * 把队列摊平成「按投递先后」的条目，供界面渲染。
 *
 * 顺序约定：引导在前、跟进在后 —— 这与 Pi 的投递顺序一致，
 * 用户看到的就是「先发生什么」。
 *
 * @param queue 队列状态。
 * @returns 带类型的条目数组。
 */
export function flattenQueue(
  queue: QueuedMessages | undefined,
): Array<{ text: string; mode: StreamingSendMode }> {
  if (!queue) return [];
  return [
    ...queue.steering.map((text) => ({ text, mode: "steer" as const })),
    ...queue.followUp.map((text) => ({ text, mode: "followUp" as const })),
  ];
}

/**
 * 把「清空队列」拿回来的文本并回草稿。
 *
 * 为什么回填：`clear_queue` 会一次性清掉两条队列（协议没有单条删除），
 * 若只是丢弃，用户辛苦打的内容就没了。回填到输入框让他改一改再发。
 * 已有草稿保留在最前面，避免覆盖用户正在写的东西。
 *
 * @param draft 当前草稿。
 * @param cleared 被清掉的队列。
 * @returns 合并后的草稿。
 */
export function mergeClearedIntoDraft(draft: string, cleared: QueuedMessages | undefined): string {
  const restored = flattenQueue(cleared).map((item) => item.text);
  if (restored.length === 0) return draft;
  const existing = draft.trim() === "" ? "" : draft.replace(/\s+$/u, "");
  return existing === "" ? restored.join("\n") : [existing, ...restored].join("\n");
}
