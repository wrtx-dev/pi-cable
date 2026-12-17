/**
 * 流式事件的合帧（AGENTS.md §6.2、§7.9）。
 *
 * Pi 的文本增量是逐 token 推的：一段 2 万字的回答会发两千多条
 * `message_update`。每条都要走「IPC 结构化克隆 → 渲染层 dispatch → React 渲染」，
 * 单条成本很小，但两千条排在一起就把主线程切成了两千个微任务。
 *
 * 这里在主进程按帧合并：同一 `contentIndex` 的连续 `text_delta` / `thinking_delta`
 * 累加成一条再发；遇到其它事件或 33ms 到点立即冲刷，因此：
 * - 界面仍按帧刷新（不会更卡）；
 * - IPC 消息数与渲染层 dispatch 次数下降一个量级；
 * - 事件顺序不变（冲刷在下一条非增量事件之前）。
 */

import type { PiSessionEvent, Usage } from "../shared/types";

/** 合帧的默认间隔：约两帧，肉眼无法察觉延迟。 */
export const COALESCE_INTERVAL_MS = 33;

/** 一段待发送的增量（文本 / 思考 / `!command` 输出）。 */
type PendingDelta =
  | {
      /** `text` 或 `thinking`。 */
      kind: "text" | "thinking";
      /** 内容块下标。 */
      contentIndex: number;
      /** 已累加的文本。 */
      delta: string;
    }
  | {
      /** `bash`：RPC-only 的 `bash_execution_update` 流。 */
      kind: "bash";
      /** 所属 bash 命令的请求 id（协议允许缺省）。 */
      commandId?: string;
      /** 已累加的输出文本。 */
      delta: string;
    };

/**
 * 把一条事件里的增量取出来（不是增量事件时返回 null）。
 *
 * @param event 会话事件。
 * @returns 增量描述；非增量返回 null。
 */
function extractDelta(
  event: PiSessionEvent,
):
  | Extract<PendingDelta, { kind: "text" | "thinking" }>
  | Extract<PendingDelta, { kind: "bash" }>
  | null {
  if (event.type === "bash_execution_update") {
    return { kind: "bash", commandId: event.commandId, delta: event.delta };
  }
  if (event.type !== "message_update") return null;
  const stream = event.assistantMessageEvent;
  if (stream.type === "text_delta") {
    return { kind: "text", contentIndex: stream.contentIndex, delta: stream.delta };
  }
  if (stream.type === "thinking_delta") {
    return { kind: "thinking", contentIndex: stream.contentIndex, delta: stream.delta };
  }
  return null;
}

/** 合帧器。 */
export interface EventCoalescer {
  /**
   * 送入一条事件。
   *
   * @param event 会话事件。
   * @param usage 该事件携带的用量（取最后一条即可）。
   */
  push(event: PiSessionEvent, usage?: Usage): void;
  /** 立刻把缓冲的增量发出去（子进程退出 / 关闭运行时之前调用）。 */
  flush(): void;
  /** 丢弃缓冲并停止定时器。 */
  dispose(): void;
}

/**
 * 创建一个合帧器。
 *
 * @param emit 真正发送事件的回调（通常是 IPC 广播）。
 * @param intervalMs 合帧间隔。
 * @returns 合帧器。
 */
export function createEventCoalescer(
  emit: (event: PiSessionEvent) => void,
  intervalMs = COALESCE_INTERVAL_MS,
): EventCoalescer {
  /** 待发送的增量，按到达顺序；相邻同块会被合并。 */
  const pending: PendingDelta[] = [];
  /** 最近一次的用量：合成事件带上它，状态栏的吞吐与缓存才不中断。 */
  let lastUsage: Usage | undefined;
  let timer: NodeJS.Timeout | null = null;
  let disposed = false;

  /**
   * 冲刷待发送的增量。
   */
  const flush = (): void => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (pending.length === 0) return;

    const queued = pending.splice(0, pending.length);
    for (const segment of queued) {
      if (segment.kind === "bash") {
        emit({
          type: "bash_execution_update",
          ...(segment.commandId === undefined ? {} : { commandId: segment.commandId }),
          delta: segment.delta,
        });
        continue;
      }
      emit({
        type: "message_update",
        assistantMessageEvent:
          segment.kind === "text"
            ? { type: "text_delta", contentIndex: segment.contentIndex, delta: segment.delta }
            : {
                type: "thinking_delta",
                contentIndex: segment.contentIndex,
                delta: segment.delta,
              },
        ...(lastUsage === undefined ? {} : { usage: lastUsage }),
      });
    }
  };

  return {
    push(event, usage) {
      if (disposed) return;
      if (usage !== undefined) lastUsage = usage;

      const delta = extractDelta(event);
      if (!delta) {
        // 非增量事件：先把累积的增量发完，保证顺序。
        flush();
        emit(event);
        return;
      }

      const tail = pending[pending.length - 1];
      // 协议允许 `bash_execution_update` 省略 id；没有 id 时无法确认是同一条命令，
      // 不能把相邻增量合并（否则跨命令的输出会被拼成一条）。
      const sameBash =
        tail?.kind === "bash" &&
        delta.kind === "bash" &&
        tail.commandId !== undefined &&
        tail.commandId === delta.commandId;
      const sameMessage =
        tail !== undefined &&
        tail.kind !== "bash" &&
        delta.kind !== "bash" &&
        tail.kind === delta.kind &&
        tail.contentIndex === delta.contentIndex;
      if (tail && (sameBash || sameMessage)) {
        tail.delta += delta.delta;
      } else {
        pending.push({ ...delta });
      }

      if (!timer) {
        timer = setTimeout(() => {
          timer = null;
          flush();
        }, intervalMs);
      }
    },

    flush,

    dispose() {
      disposed = true;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      pending.length = 0;
    },
  };
}
