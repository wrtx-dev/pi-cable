import { describe, expect, it } from "vitest";
import { bashExecutionMatchesResult, chatReducer, initialChatState } from "./chat-state";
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

  it("appendBashExecution 把完成的 !command 追加为消息尾部的 bashExecution 条目", () => {
    let state = chatReducer(initialChatState, {
      type: "event",
      event: { type: "message_start", message: userMessage("先问一句", 1) },
    });
    state = chatReducer(state, {
      type: "appendBashExecution",
      command: "echo hi",
      timestamp: 123,
      result: { output: "hi\n", exitCode: 0, cancelled: false, truncated: false },
    });
    expect(state.entries).toHaveLength(2);
    expect(state.entries[1]).toMatchObject({
      key: "entry-2",
      streaming: false,
      message: {
        role: "bashExecution",
        command: "echo hi",
        output: "hi\n",
        exitCode: 0,
        cancelled: false,
        truncated: false,
        timestamp: 123,
      },
    });
    // 后续新消息排在 bashExecution 之后，卡片不再钉在输入框上方。
    state = chatReducer(state, {
      type: "event",
      event: { type: "message_start", message: userMessage("后续消息", 2) },
    });
    expect(state.entries.map((entry) => entry.message.role)).toEqual([
      "user",
      "bashExecution",
      "user",
    ]);
    expect(state.nextKey).toBe(4);
  });

  it("appendBashExecution 忽略 IPC 失败结果（不伪造没有退出码的历史消息）", () => {
    const state = chatReducer(initialChatState, {
      type: "appendBashExecution",
      command: "echo hi",
      result: {
        output: "",
        cancelled: false,
        truncated: false,
        error: "runtime gone",
      },
    });
    expect(state.entries).toHaveLength(0);
    expect(state.nextKey).toBe(1);
  });
});

describe("工具结果的图片与截断元信息", () => {
  it("contentImages 只收集带 ref 的图片", async () => {
    const { contentImages } = await import("./chat-state");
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

describe("retry 状态", () => {
  it("auto_retry_start 记录尝试次数、总次数与起算时间", () => {
    const state = chatReducer(initialChatState, {
      type: "event",
      at: 5_000,
      event: {
        type: "auto_retry_start",
        attempt: 2,
        maxAttempts: 5,
        delayMs: 4000,
        errorMessage: "529 overloaded",
      },
    });
    expect(state.retry).toEqual({
      kind: "turn",
      attempt: 2,
      maxAttempts: 5,
      delayMs: 4000,
      startedAt: 5_000,
      errorMessage: "529 overloaded",
    });
  });

  it("auto_retry_end 成功时清掉重试且不留错误", () => {
    const started = chatReducer(initialChatState, {
      type: "event",
      at: 1,
      event: {
        type: "auto_retry_start",
        attempt: 1,
        maxAttempts: 3,
        delayMs: 2000,
        errorMessage: "terminated",
      },
    });
    const ended = chatReducer(started, {
      type: "event",
      event: { type: "auto_retry_end", success: true, attempt: 2 },
    });
    expect(ended.retry).toBeNull();
    expect(ended.lastError).toBeNull();
  });

  it("auto_retry_end 最终失败时保留错误文案", () => {
    const ended = chatReducer(initialChatState, {
      type: "event",
      event: {
        type: "auto_retry_end",
        success: false,
        attempt: 3,
        finalError: "529 overloaded",
      },
    });
    expect(ended.retry).toBeNull();
    expect(ended.lastError).toBe("529 overloaded");
  });

  it("摘要重试：scheduled 先到，attempt_start 补来源，finished 收尾", () => {
    let state = chatReducer(initialChatState, {
      type: "event",
      at: 100,
      event: {
        type: "summarization_retry_scheduled",
        attempt: 1,
        maxAttempts: 3,
        delayMs: 2000,
        errorMessage: "terminated",
      },
    });
    expect(state.retry).toMatchObject({ kind: "summarization", source: undefined, startedAt: 100 });

    state = chatReducer(state, {
      type: "event",
      event: { type: "summarization_retry_attempt_start", source: "compaction" },
    });
    expect(state.retry).toMatchObject({ kind: "summarization", source: "compaction" });

    state = chatReducer(state, {
      type: "event",
      event: { type: "summarization_retry_finished" },
    });
    expect(state.retry).toBeNull();
  });

  it("agent_start 会清掉上一轮残留的重试", () => {
    const withRetry = chatReducer(initialChatState, {
      type: "event",
      at: 1,
      event: {
        type: "auto_retry_start",
        attempt: 1,
        maxAttempts: 3,
        delayMs: 1000,
        errorMessage: "x",
      },
    });
    const started = chatReducer(withRetry, {
      type: "event",
      event: { type: "agent_start" },
    });
    expect(started.retry).toBeNull();
  });
});

describe("重试的收尾", () => {
  const startRetry = (state = initialChatState) =>
    chatReducer(state, {
      type: "event",
      at: 1_000,
      event: {
        type: "auto_retry_start",
        attempt: 1,
        maxAttempts: 3,
        delayMs: 5000,
        errorMessage: "529 overloaded",
      },
    });

  it("agent_settled 清掉重试卡片", () => {
    const state = chatReducer(startRetry(), {
      type: "event",
      event: { type: "agent_settled", aborted: false },
    });
    expect(state.retry).toBeNull();
  });

  it("中止（markStopped）也清掉重试卡片", () => {
    const state = chatReducer(startRetry(), { type: "markStopped" });
    expect(state.retry).toBeNull();
    expect(state.streaming).toBe(false);
  });

  it("取消重试（clearRetry）只摘卡片，不改变流式标志", () => {
    const streaming = chatReducer(
      chatReducer(initialChatState, { type: "event", event: { type: "agent_start" } }),
      {
        type: "event",
        at: 1_000,
        event: {
          type: "auto_retry_start",
          attempt: 2,
          maxAttempts: 3,
          delayMs: 5000,
          errorMessage: "rate limited",
        },
      },
    );
    expect(streaming.retry).not.toBeNull();

    const cancelled = chatReducer(streaming, { type: "clearRetry" });
    expect(cancelled.retry).toBeNull();
    // `abort_retry` 不中止整轮：流式标志必须保持（Pi 之后会自己收尾）。
    expect(cancelled.streaming).toBe(true);
  });

  it("没有重试时 clearRetry 是空操作（返回同一对象）", () => {
    const state = chatReducer(initialChatState, { type: "clearRetry" });
    expect(state).toBe(initialChatState);
  });

  it("用户取消后 Pi 的 auto_retry_end 不产生错误提示", () => {
    // Pi 在 `abort_retry` 之后会发 success:false + "Retry cancelled"；
    // 那是预期结果，界面不该把它当成故障横幅。
    const cancelled = chatReducer(startRetry(), { type: "clearRetry" });
    const ended = chatReducer(cancelled, {
      type: "event",
      event: { type: "auto_retry_end", success: false, attempt: 1, finalError: "Retry cancelled" },
    });

    expect(ended.retry).toBeNull();
    expect(ended.lastError).toBeNull();
    expect(ended.retryCancelled).toBe(false);
  });

  it("没人取消时 auto_retry_end 的失败仍然留下错误信息", () => {
    const ended = chatReducer(startRetry(), {
      type: "event",
      event: { type: "auto_retry_end", success: false, attempt: 3, finalError: "529 overloaded" },
    });
    expect(ended.lastError).toBe("529 overloaded");
  });

  it("新一轮开始会清掉「刚取消过」的标记", () => {
    const cancelled = chatReducer(startRetry(), { type: "clearRetry" });
    const started = chatReducer(cancelled, { type: "event", event: { type: "agent_start" } });
    expect(started.retryCancelled).toBe(false);
  });
});

describe("bashExecutionMatchesResult（后台完成卡片与历史去重）", () => {
  it("命令 / 输出 / 退出码一致时命中，display-payload 截断的历史也算命中", () => {
    const base = {
      role: "bashExecution" as const,
      command: "echo hi",
      output: "hi\n",
      exitCode: 0,
      cancelled: false,
      truncated: false,
      timestamp: 1,
    };
    const result = { output: "hi\n", exitCode: 0, cancelled: false, truncated: false };
    expect(bashExecutionMatchesResult(base, "echo hi", result)).toBe(true);
    expect(bashExecutionMatchesResult(base, "echo other", result)).toBe(false);

    // 历史被主进程裁到 64KB（truncated 也被 display-payload 改写成对象）。
    const huge = "x".repeat(64 * 1024);
    const truncatedHistory = {
      ...base,
      output: huge,
      truncated: { fullChars: huge.length + 10 } as unknown as boolean,
    };
    expect(
      bashExecutionMatchesResult(
        truncatedHistory,
        "echo hi",
        { output: huge + "0123456789", exitCode: 0, cancelled: false, truncated: false },
      ),
    ).toBe(false);
    // 截断标记不一致（结果本身未截断）不应视为同一条。
    expect(
      bashExecutionMatchesResult(
        truncatedHistory,
        "echo hi",
        { output: huge + "0123456789", exitCode: 0, cancelled: false, truncated: true },
      ),
    ).toBe(true);
  });
});
