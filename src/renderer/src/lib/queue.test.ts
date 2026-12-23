import { describe, expect, it } from "vitest";
import { flattenQueue, hasQueued, restoreQueuedToDraft } from "./queue";
import { chatReducer, initialChatState } from "./chat-state";

describe("队列纯函数", () => {
  it("引导在前、跟进在后（与投递顺序一致）", () => {
    const items = flattenQueue({ steering: ["s1", "s2"], followUp: ["f1"] });
    expect(items).toEqual([
      { text: "s1", mode: "steer" },
      { text: "s2", mode: "steer" },
      { text: "f1", mode: "followUp" },
    ]);
  });

  it("hasQueued 任一非空即为真", () => {
    expect(hasQueued({ steering: [], followUp: [] })).toBe(false);
    expect(hasQueued({ steering: [], followUp: ["x"] })).toBe(true);
    expect(hasQueued(undefined)).toBe(false);
  });

  it("按 TUI dequeue 逻辑恢复：引导+跟进在前、空行分隔，草稿保留在后", () => {
    expect(restoreQueuedToDraft("", { steering: ["a"], followUp: ["b"] })).toBe("a\n\nb");
    expect(restoreQueuedToDraft("草稿", { steering: ["a"], followUp: ["b"] })).toBe(
      "a\n\nb\n\n草稿",
    );
    expect(restoreQueuedToDraft("草稿", { steering: ["a"], followUp: [] })).toBe("a\n\n草稿");
    expect(restoreQueuedToDraft("草稿", { steering: [], followUp: [] })).toBe("草稿");
    expect(restoreQueuedToDraft("  \n", { steering: ["a"], followUp: [] })).toBe("a");
    expect(restoreQueuedToDraft("  \n", { steering: [], followUp: [] })).toBe("  \n");
    expect(restoreQueuedToDraft("  \n", undefined)).toBe("  \n");
  });
});

describe("chatReducer 的队列事件", () => {
  it("queue_update 同时覆盖两条队列", () => {
    const state = chatReducer(initialChatState, {
      type: "event",
      event: { type: "queue_update", steering: ["s"], followUp: ["f"] },
    });
    expect(state.queue).toEqual({ steering: ["s"], followUp: ["f"] });
  });

  it("reset 清空队列", () => {
    const withQueue = chatReducer(initialChatState, {
      type: "event",
      event: { type: "queue_update", steering: ["s"], followUp: ["f"] },
    });
    const reset = chatReducer(withQueue, { type: "reset", entries: [] });
    expect(reset.queue).toEqual({ steering: [], followUp: [] });
  });
});
