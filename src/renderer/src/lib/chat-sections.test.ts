/** turn 内消息分块的规则（AGENTS.md §7.3）。 */

import { describe, expect, it } from "vitest";
import { splitIntoSections } from "./chat-sections";
import type { ChatEntry } from "./chat-state";

/** 造一条消息条目。 */
function entry(
  key: string,
  role: "user" | "assistant",
  blocks: Array<Record<string, unknown>>,
): ChatEntry {
  return {
    key,
    streaming: false,
    message: { role, content: blocks } as unknown as ChatEntry["message"],
  };
}

const text = { type: "text", text: "结论" };
const tool = { type: "toolCall", id: "t1", name: "bash", arguments: {} };
const thinking = { type: "thinking", thinking: "想想" };

describe("splitIntoSections", () => {
  it("带文本的助手消息永远可见（即使同时带工具调用）", () => {
    const sections = splitIntoSections([
      entry("u1", "user", [text]),
      entry("a1", "assistant", [thinking, tool]),
      entry("a2", "assistant", [text, tool]), // 文本 + 工具：必须可见
      entry("a3", "assistant", [tool]),
    ]);
    expect(sections.map((s) => s.kind)).toEqual(["visible", "collapsed", "visible", "collapsed"]);
    expect(sections[1]?.entries.map((e) => e.key)).toEqual(["a1"]);
    expect(sections[2]?.entries[0]?.key).toBe("a2");
    expect(sections[3]?.entries.map((e) => e.key)).toEqual(["a3"]);
  });

  it("多条带文本的消息都可见，之间与两侧的过程各自折叠", () => {
    const sections = splitIntoSections([
      entry("u1", "user", [text]),
      entry("a1", "assistant", [tool]),
      entry("a2", "assistant", [text]), // 可见
      entry("a3", "assistant", [tool]),
      entry("a4", "assistant", [text, tool]), // 可见
      entry("a5", "assistant", [tool]),
    ]);
    expect(sections.map((s) => s.kind)).toEqual([
      "visible", // user
      "collapsed", // a1
      "visible", // a2
      "collapsed", // a3
      "visible", // a4
      "collapsed", // a5
    ]);
  });

  it("整轮没有文本：整轮就是一个折叠区", () => {
    const sections = splitIntoSections([
      entry("u1", "user", [text]),
      entry("a1", "assistant", [thinking]),
      entry("a2", "assistant", [tool]),
    ]);
    expect(sections.map((s) => s.kind)).toEqual(["visible", "collapsed"]);
    expect(sections[1]?.entries.map((e) => e.key)).toEqual(["a1", "a2"]);
  });

  it("纯文本的过程消息一律不折叠", () => {
    const sections = splitIntoSections([
      entry("u1", "user", [text]),
      entry("a1", "assistant", [text]),
      entry("a2", "assistant", [text]),
    ]);
    expect(sections.every((s) => s.kind === "visible")).toBe(true);
  });

  it("折叠区统计工具调用与思考块数量", () => {
    const sections = splitIntoSections([
      entry("u1", "user", [text]),
      entry("a1", "assistant", [thinking, tool]),
      entry("a2", "assistant", [tool]),
      entry("a3", "assistant", [text]),
    ]);
    expect(sections[1]?.stats).toEqual({ messages: 2, toolCalls: 2, thinking: 1 });
  });

  it("toolResult 不算「过程消息」条数（它在界面里并进工具卡片）", () => {
    const sections = splitIntoSections([
      entry("u1", "user", [text]),
      entry("a1", "assistant", [tool]),
      // toolResult 以消息形式存在，但不产生节点。
      {
        key: "r1",
        streaming: false,
        message: { role: "toolResult", toolCallId: "t1", content: [text] } as unknown as ChatEntry["message"],
      },
      entry("a2", "assistant", [tool]),
      entry("a3", "assistant", [text]),
    ]);
    expect(sections[1]?.kind).toBe("collapsed");
    expect(sections[1]?.stats).toEqual({ messages: 2, toolCalls: 2, thinking: 0 });
  });

  it("turn 之间互不影响", () => {
    const sections = splitIntoSections([
      entry("u1", "user", [text]),
      entry("a1", "assistant", [tool]),
      entry("u2", "user", [text]),
      entry("a2", "assistant", [thinking]),
    ]);
    expect(sections.map((s) => s.kind)).toEqual([
      "visible", "collapsed", "visible", "collapsed",
    ]);
  });

  it("空输入返回空数组", () => {
    expect(splitIntoSections([])).toEqual([]);
  });
});

describe("内容卡片与 toolResult 的处理（复核补充）", () => {
  it("!command 输出与压缩摘要是内容，不进折叠区", () => {
    const sections = splitIntoSections([
      entry("u1", "user", [text]),
      { key: "b1", streaming: false, message: { role: "bashExecution", command: "ls", output: "a" } as unknown as ChatEntry["message"] },
      entry("a1", "assistant", [tool]),
      entry("a2", "assistant", [text]),
    ]);
    expect(sections.map((s) => s.kind)).toEqual(["visible", "visible", "collapsed", "visible"]);
    expect(sections[1]?.entries[0]?.key).toBe("b1");
  });

  it("只剩 toolResult 的过程段不产生空行", () => {
    const sections = splitIntoSections([
      entry("u1", "user", [text]),
      entry("a1", "assistant", [text]),
      { key: "r1", streaming: false, message: { role: "toolResult", toolCallId: "t1", content: [text] } as unknown as ChatEntry["message"] },
      entry("a2", "assistant", [text]),
    ]);
    expect(sections.map((s) => s.kind)).toEqual(["visible", "visible", "visible"]);
    expect(sections.some((s) => s.entries[0]?.key === "r1")).toBe(false);
  });
});
