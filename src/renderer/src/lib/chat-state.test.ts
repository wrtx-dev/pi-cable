import { describe, expect, it } from "vitest";
import { chatReducer, initialChatState } from "./chat-state";
import type { AssistantMessage, UserMessage } from "@shared/types";

const userMessage = (text: string, timestamp: number): UserMessage => ({
  role: "user",
  content: [{ type: "text", text }],
  timestamp,
});

describe("chatReducer", () => {
  it("message_start 插入骨架，message_end 用权威消息替换而不是新增", () => {
    const skeleton = userMessage("hi", 1);
    let state = chatReducer(initialChatState, {
      type: "event",
      event: { type: "message_start", message: skeleton },
    });
    expect(state.entries).toHaveLength(1);

    state = chatReducer(state, {
      type: "event",
      event: { type: "message_end", message: { ...skeleton, content: [{ type: "text", text: "hi" }] } },
    });
    expect(state.entries).toHaveLength(1);
    expect(state.entries[0].streaming).toBe(false);
  });

  it("助手消息的 message_end 结束流式态", () => {
    const assistant: AssistantMessage = {
      role: "assistant",
      content: [],
      provider: "p",
      model: "m",
      usage: {
        input: 1,
        output: 1,
        cacheRead: 0,
        cacheWrite: 0,
        totalTokens: 2,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
      },
      stopReason: "pending",
      timestamp: 2,
    };
    let state = chatReducer(initialChatState, {
      type: "event",
      event: { type: "message_start", message: assistant },
    });
    expect(state.entries[0].streaming).toBe(true);

    state = chatReducer(state, {
      type: "event",
      event: { type: "message_end", message: { ...assistant, stopReason: "stop" } },
    });
    expect(state.entries).toHaveLength(1);
    expect(state.entries[0].streaming).toBe(false);
  });

  it("reset 清空消息并重建工具状态", () => {
    const state = chatReducer(initialChatState, { type: "reset", entries: [] });
    expect(state.entries).toHaveLength(0);
    expect(state.toolRuns).toEqual({});
  });
});

describe("工具结果的图片与截断元信息", () => {
  it("contentImages 只收集带 ref 的图片", async () => {
    const { contentImages, contentTruncatedChars } = await import("./chat-state");
    const images = contentImages([
      { type: "text", text: "Read image file [image/png]" },
      { type: "image", data: "", mimeType: "image/png", omitted: { base64Chars: 1000, ref: "img-1" } },
      { type: "image", data: "", mimeType: "image/png", omitted: { base64Chars: 2000 } },
    ]);
    expect(images).toEqual([{ ref: "img-1", mimeType: "image/png", chars: 1000 }]);
    expect(contentImages([{ type: "text", text: "no image" }])).toBeUndefined();
  });

  it("contentTruncatedChars 取最大原始长度", async () => {
    const { contentTruncatedChars } = await import("./chat-state");
    expect(
      contentTruncatedChars([
        { type: "text", text: "a", truncated: { fullChars: 100 } },
        { type: "text", text: "b", truncated: { fullChars: 900 } },
      ]),
    ).toBe(900);
    expect(contentTruncatedChars(undefined)).toBeUndefined();
  });
});
