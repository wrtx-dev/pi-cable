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
    expect(activeBranchEntries([], null)).toEqual([]);
    // 非空 entries 却给 leafId null（数据不一致）：不静默丢历史，回退全部并诊断。
    const nullWithEntries: string[] = [];
    expect(
      activeBranchEntries(entries, null, (message) => nullWithEntries.push(message)),
    ).toEqual(entries);
    expect(nullWithEntries[0]).toContain("leafId 为 null");
    expect(buildDisplayMessagesFromEntries(entries, null)).toHaveLength(2);
    // 找不到 leafId → 回退追加顺序最后一条（与 Pi buildSessionPath 一致）并给出诊断。
    const warnings: string[] = [];
    expect(
      activeBranchEntries(entries, "missing-id", (message) => warnings.push(message)).map(
        (e) => e.id,
      ),
    ).toEqual(["u1", "u2"]);
    expect(warnings[0]).toContain('leafId "missing-id"');
    // 旧版无 id entry：保持线性顺序。
    const legacy = [
      { type: "message", message: { role: "user", content: "旧一" } },
      { type: "message", message: { role: "assistant", content: [] } },
    ];
    expect(buildDisplayMessagesFromEntries(legacy, "whatever").map((m) => m.role)).toEqual([
      "user",
      "assistant",
    ]);
    // 损坏的循环 parent 链不会死循环，并给出诊断。
    const cyclic = [msg("a", "b", "user"), msg("b", "a", "user")];
    const cycleWarnings: string[] = [];
    expect(
      activeBranchEntries(cyclic, "a", (message) => cycleWarnings.push(message)),
    ).toHaveLength(2);
    expect(cycleWarnings[0]).toContain("循环");
    // parentId 指向缺失节点：不静默截断，回退追加顺序并诊断。
    const broken = [
      msg("root", null, "user", "根"),
      msg("orphan", "gone", "user", "断链消息"),
      msg("leaf", "orphan", "assistant", [{ type: "text", text: "尾" }]),
    ];
    const brokenWarnings: string[] = [];
    expect(
      activeBranchEntries(broken, "leaf", (message) => brokenWarnings.push(message)).map(
        (e) => e.id,
      ),
    ).toEqual(["root", "orphan", "leaf"]);
    expect(brokenWarnings[0]).toContain('parentId "gone" 缺失');
    // leafId 不是合法字符串、parentId 类型异常也必须诊断并回退。
    const invalidLeafWarnings: string[] = [];
    expect(
      activeBranchEntries(entries, "", (message) => invalidLeafWarnings.push(message)).map(
        (e) => e.id,
      ),
    ).toEqual(["u1", "u2"]);
    expect(invalidLeafWarnings[0]).toContain("leafId 缺失");
    const invalidParent = [msg("a", null, "user"), { ...msg("b", 123 as never, "user"), parentId: 123 }];
    const invalidParentWarnings: string[] = [];
    expect(
      activeBranchEntries(invalidParent, "b", (message) =>
        invalidParentWarnings.push(message),
      ).map((e) => e.id),
    ).toEqual(["a", "b"]);
    expect(invalidParentWarnings[0]).toContain("parentId 类型异常");
    const malformedWarnings: string[] = [];
    const malformed = [
      null,
      "bad",
      msg("dup", null, "user", "一"),
      msg("dup", "dup", "user", "二"),
    ];
    expect(
      buildDisplayMessagesFromEntries(malformed, "dup", (message) =>
        malformedWarnings.push(message),
      ).length,
    ).toBe(1);
    expect(malformedWarnings.some((message) => message.includes("非对象"))).toBe(true);
    expect(malformedWarnings.some((message) => message.includes("重复 id"))).toBe(true);
    const noIdWarnings: string[] = [];
    buildDisplayMessagesFromEntries([{ type: "message", message: { role: "user" } }], "x", (message) =>
      noIdWarnings.push(message),
    );
    expect(noIdWarnings.some((message) => message.includes("id 缺失或非法"))).toBe(true);
    const badIdWarnings: string[] = [];
    expect(
      buildDisplayMessagesFromEntries(
        [
          msg("ok", null, "user", "正常"),
          { type: "message", id: 42, parentId: "ok", message: { role: "user", content: "坏 id" } },
        ],
        "ok",
        (message) => badIdWarnings.push(message),
      ),
    ).toHaveLength(2);
    expect(badIdWarnings.some((message) => message.includes("id 缺失或非法"))).toBe(true);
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
