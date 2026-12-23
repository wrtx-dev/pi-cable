/**
 * 会话原始历史重建（AGENTS.md §6.3、§7.9）。
 *
 * 重点是压缩后的完整历史：`get_messages` 只返回模型当前上下文，而
 * `get_entries` 的原始活动分支必须保留压缩前原文并把 `compaction` 还原为摘要卡。
 */

import { describe, expect, it } from "vitest";
import type { AgentMessage } from "../shared/types";
import {
  activeBranchEntries,
  buildDisplayMessagesFromEntries,
} from "./session-history";

/** 构造一条原始 message entry。 */
function msg(
  id: string,
  parentId: string | null,
  role: "user" | "assistant" | "toolResult" | "bashExecution" | "system",
  content: unknown = "hello",
): Record<string, unknown> {
  const message =
    role === "bashExecution"
      ? {
          role,
          command: "echo hi",
          output: "hi",
          exitCode: 0,
          cancelled: false,
          truncated: false,
          timestamp: 10,
        }
      : { role, content, timestamp: 10 };
  return { type: "message", id, parentId, timestamp: "2026-01-01T00:00:00.000Z", message };
}

describe("session-history", () => {
  it("压缩后仍保留压缩前消息，并在原位还原摘要卡片", () => {
    const entries = [
      msg("u1", null, "user", "压缩前提问"),
      msg("a1", "u1", "assistant", [{ type: "text", text: "压缩前回答" }]),
      {
        type: "compaction",
        id: "c1",
        parentId: "a1",
        timestamp: "2026-01-01T00:00:05.000Z",
        summary: "早前对话的摘要",
        firstKeptEntryId: "c1",
        tokensBefore: 1234,
      },
      msg("u2", "c1", "user", "压缩后提问"),
    ];
    const messages = buildDisplayMessagesFromEntries(entries, "u2");
    expect(messages.map((m) => m.role)).toEqual([
      "user",
      "assistant",
      "compactionSummary",
      "user",
    ]);
    const summary = messages[2];
    expect(summary?.role).toBe("compactionSummary");
    if (summary?.role === "compactionSummary") {
      expect(summary.summary).toBe("早前对话的摘要");
      expect(summary.tokensBefore).toBe(1234);
      expect(summary.timestamp).toBe(Date.parse("2026-01-01T00:00:05.000Z"));
    }
    expect(JSON.stringify(messages)).toContain("压缩前提问");
    expect(JSON.stringify(messages)).toContain("压缩后提问");
  });

  it("多次压缩按发生顺序各保留一张摘要卡与所有原文", () => {
    const entries = [
      msg("u1", null, "user", "一"),
      { type: "compaction", id: "c1", parentId: "u1", timestamp: 100, summary: "摘要一", tokensBefore: 10 },
      msg("u2", "c1", "user", "二"),
      { type: "compaction", id: "c2", parentId: "u2", timestamp: 200, summary: "摘要二", tokensBefore: 20 },
      msg("u3", "c2", "user", "三"),
    ];
    const messages = buildDisplayMessagesFromEntries(entries, "u3");
    expect(messages.map((m) => (m.role === "compactionSummary" ? m.summary : m.role))).toEqual([
      "user",
      "摘要一",
      "user",
      "摘要二",
      "user",
    ]);
  });

  it("按 leafId 只取活动分支，忽略废弃分支与追加顺序更晚的条目", () => {
    const entries = [
      msg("root", null, "user", "共同根"),
      msg("a1", "root", "assistant", [{ type: "text", text: "旧分支回答" }]),
      msg("off", "a1", "user", "废弃分支提问"),
      msg("a2", "root", "assistant", [{ type: "text", text: "活动分支回答" }]),
    ];
    const messages = buildDisplayMessagesFromEntries(entries, "a2");
    expect(JSON.stringify(messages)).toContain("共同根");
    expect(JSON.stringify(messages)).toContain("活动分支回答");
    expect(JSON.stringify(messages)).not.toContain("废弃分支提问");
    expect(JSON.stringify(messages)).not.toContain("旧分支回答");
  });

  it("leafId 为 null 表示空会话；缺失 / 找不到时回退最后一条；无 id 时按线性顺序", () => {
    const entries = [msg("u1", null, "user", "a"), msg("u2", "u1", "user", "b")];
    expect(activeBranchEntries(entries, null)).toEqual([]);
    expect(buildDisplayMessagesFromEntries(entries, null)).toEqual([]);
    // 找不到 leafId → 回退追加顺序最后一条（与 Pi buildSessionPath 一致）。
    expect(activeBranchEntries(entries, "missing-id").map((e) => e.id)).toEqual(["u1", "u2"]);
    // 旧版无 id entry：保持线性顺序。
    const legacy = [
      { type: "message", message: { role: "user", content: "旧一" } },
      { type: "message", message: { role: "assistant", content: [] } },
    ];
    expect(buildDisplayMessagesFromEntries(legacy, "whatever").map((m) => m.role)).toEqual([
      "user",
      "assistant",
    ]);
    // 损坏的循环 parent 链不会死循环。
    const cyclic = [msg("a", "b", "user"), msg("b", "a", "user")];
    expect(activeBranchEntries(cyclic, "a")).toHaveLength(2);
  });

  it("跳过 system / 非消息 entry，归一化缺失 content，并过滤损坏项", () => {
    const entries: unknown[] = [
      null,
      "bad",
      { type: "session", id: "h", parentId: null },
      msg("s1", "h", "system", "prompt"),
      { type: "message", id: "bad-msg", parentId: "s1", message: null },
      { type: "model_change", id: "m", parentId: "s1", provider: "p", modelId: "x" },
      { type: "custom_message", id: "cm", parentId: "m", content: "hidden" },
      { type: "branch_summary", id: "bs", parentId: "m", summary: "分支摘要" },
      {
        type: "message",
        id: "u",
        parentId: "bs",
        message: { role: "user", content: null, timestamp: 1 },
      },
      {
        type: "message",
        id: "bash",
        parentId: "u",
        message: {
          role: "bashExecution",
          command: "echo hi",
          output: "hi",
          exitCode: 0,
          cancelled: false,
          truncated: false,
          timestamp: 2,
        },
      },
      { type: "compaction", id: "c-no-summary", parentId: "bash", timestamp: 3, tokensBefore: 5 },
      { type: "label", id: "l", parentId: "bash", targetId: "u", label: "x" },
    ];
    const messages = buildDisplayMessagesFromEntries(entries, "c-no-summary");
    expect(messages.map((m) => m.role)).toEqual(["user", "bashExecution"]);
    expect((messages[0] as Extract<AgentMessage, { role: "user" }>).content).toEqual([]);
  });
});
