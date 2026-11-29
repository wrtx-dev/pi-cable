import { describe, expect, it } from "vitest";
import { flattenQueue, hasQueued, mergeClearedIntoDraft } from "./queue";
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

  it("清空后回填到草稿末尾，保留用户正在写的内容", () => {
    expect(mergeClearedIntoDraft("", { steering: ["a"], followUp: ["b"] })).toBe("a\nb");
    expect(mergeClearedIntoDraft("草稿", { steering: ["a"], followUp: [] })).toBe("草稿\na");
    expect(mergeClearedIntoDraft("草稿", { steering: [], followUp: [] })).toBe("草稿");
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
