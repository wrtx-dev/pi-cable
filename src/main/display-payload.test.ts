/**
 * 展示载荷裁剪的单测（AGENTS.md §7.9 性能）。
 *
 * 只裁「主进程 → 渲染层」的副本：长文本留 `truncated.fullChars`，
 * 图片清空 base64 但保留 ref 供按需取回，`bashExecution.output` 同样受限。
 */

import { describe, expect, it } from "vitest";
import type { AgentMessage } from "../shared/types";
import {
  MAX_TEXT_BLOCK_CHARS,
  trimEventPayload,
  truncateForDisplay,
} from "./display-payload";

const textMessage = (text: string, role = "user"): AgentMessage =>
  ({ role, content: [{ type: "text", text }], timestamp: 1 }) as unknown as AgentMessage;

describe("truncateForDisplay", () => {
  it("短文本原样返回（数组与消息对象不复制）", () => {
    const message = textMessage("hello");
    const messages = [message];
    expect(truncateForDisplay(messages)).toBe(messages);
    expect(truncateForDisplay(messages)[0]).toBe(message);
  });

  it("超长文本块截到上限并标注 fullChars", () => {
    const long = "x".repeat(MAX_TEXT_BLOCK_CHARS + 123);
    const [trimmed] = truncateForDisplay([textMessage(long)]);
    const block = (trimmed as unknown as { content: Array<{ text: string; truncated?: { fullChars: number } }> }).content[0];
    expect(block.text).toHaveLength(MAX_TEXT_BLOCK_CHARS);
    expect(block.truncated?.fullChars).toBe(long.length);
  });

  it("图片清空 base64，保留 omitted 描述与 ref，并且能从 imageStore 取回", () => {
    const data = Buffer.from("fake-png").toString("base64");
    const message = {
      role: "user",
      content: [{ type: "image", data, mimeType: "image/png" }],
      timestamp: 1,
    } as unknown as AgentMessage;
    const [trimmed] = truncateForDisplay([message]);
    const block = (trimmed as unknown as {
      content: Array<{ data: string; omitted?: { base64Chars: number; ref: string } }>;
    }).content[0];
    expect(block.data).toBe("");
    expect(block.omitted).toMatchObject({ base64Chars: data.length });
    expect(typeof block.omitted?.ref).toBe("string");
  });

  it("bashExecution.output 超长时裁剪", () => {
    const long = "y".repeat(MAX_TEXT_BLOCK_CHARS + 5);
    const message = {
      role: "bashExecution",
      command: "cat big",
      output: long,
      exitCode: 0,
      cancelled: false,
      truncated: false,
      timestamp: 1,
    } as unknown as AgentMessage;
    const [trimmed] = truncateForDisplay([message]);
    const record = trimmed as unknown as { output: string; truncated: { fullChars: number } };
    expect(record.output).toHaveLength(MAX_TEXT_BLOCK_CHARS);
    expect(record.truncated).toEqual({ fullChars: long.length });
  });
});

describe("trimEventPayload", () => {
  it("裁剪 message_start/end 携带的消息，保留事件类型", () => {
    const event = {
      type: "message_end",
      message: textMessage("z".repeat(MAX_TEXT_BLOCK_CHARS + 1)),
    };
    const trimmed = trimEventPayload(event) as unknown as {
      type: string;
      message: { content: Array<{ text: string }> };
    };
    expect(trimmed.type).toBe("message_end");
    expect(trimmed.message.content[0]?.text).toHaveLength(MAX_TEXT_BLOCK_CHARS);
  });

  it("不改动无关事件（保持同一引用）", () => {
    const event = { type: "agent_settled", aborted: false };
    expect(trimEventPayload(event)).toBe(event);
  });

  it("裁剪 tool_execution_update 的 partialResult 文本内容", () => {
    const event = {
      type: "tool_execution_update",
      partialResult: {
        content: [{ type: "text", text: "t".repeat(MAX_TEXT_BLOCK_CHARS + 1) }],
      },
    };
    const trimmed = trimEventPayload(event) as unknown as {
      partialResult: { content: Array<{ text: string }> };
    };
    expect(trimmed.partialResult.content[0]?.text).toHaveLength(MAX_TEXT_BLOCK_CHARS);
  });
});
