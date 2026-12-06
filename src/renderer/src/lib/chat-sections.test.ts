/** turn 内消息分块的规则（AGENTS.md §7.3）。 */

import { describe, expect, it } from "vitest";
import { splitIntoSections } from "./chat-sections";
import type { ChatEntry } from "./chat-state";

/** 造一条消息条目。 */
function entry(key: string, role: "user" | "assistant", blocks: Array<Record<string, unknown>>): ChatEntry {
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
  it("整轮没有文本时：最后一条可见，其余过程消息折叠", () => {
    // 真实会话里大量 turn 是「工具→工具→工具」：没有文本就没有天然结论，
    // 此时把最后一条当落点，其余照样收起来（否则一条都不折叠）。
    const sections = splitIntoSections([
      entry("u1", "user", [text]),
      entry("a1", "assistant", [thinking]),
      entry("a2", "assistant", [tool]),
      entry("a3", "assistant", [tool]),
    ]);
    expect(sections.map((s) => s.kind)).toEqual(["visible", "collapsed", "visible"]);
    expect(sections[1]?.entries.map((e) => e.key)).toEqual(["a1", "a2"]);
    expect(sections[2]?.entries[0]?.key).toBe("a3");
  });

  it("文本+工具调用的消息作为分割点：前后各进一个折叠区", () => {
    const sections = splitIntoSections([
      entry("u1", "user", [text]),
      entry("a1", "assistant", [thinking]),
      entry("a2", "assistant", [text, tool]), // 分割点
      entry("a3", "assistant", [tool]),
      entry("a4", "assistant", [text]),
    ]);

    expect(sections.map((s) => s.kind)).toEqual([
      "visible",      // user
      "collapsed",    // before
      "visible",      // splitter
      "collapsed",    // after
    ]);
    expect(sections[1]?.side).toBe("before");
    expect(sections[1]?.entries.map((e) => e.key)).toEqual(["a1"]);
    expect(sections[3]?.side).toBe("after");
    expect(sections[3]?.entries.map((e) => e.key)).toEqual(["a3", "a4"]);
  });

  it("只有一侧有内容时不产生空折叠区", () => {
    const sections = splitIntoSections([
      entry("u1", "user", [text]),
      entry("a1", "assistant", [text, tool]),
    ]);
    expect(sections.map((s) => s.kind)).toEqual(["visible", "visible"]);
  });

  it("折叠区统计工具调用与思考块数量", () => {
    const sections = splitIntoSections([
      entry("u1", "user", [text]),
      entry("a1", "assistant", [thinking, tool]),
      entry("a2", "assistant", [tool]),
      entry("a3", "assistant", [text, tool]),
    ]);
    expect(sections[1]?.stats).toEqual({ messages: 2, toolCalls: 2, thinking: 1 });
  });

  it("turn 之间互不影响（每个 turn 各自找分割点）", () => {
    const sections = splitIntoSections([
      entry("u1", "user", [text]),
      entry("a1", "assistant", [text, tool]),
      entry("u2", "user", [text]),
      entry("a2", "assistant", [thinking]),
    ]);
    expect(sections.map((s) => s.kind)).toEqual([
      "visible", "visible", "visible", "visible",
    ]);
  });

  it("空输入返回空数组", () => {
    expect(splitIntoSections([])).toEqual([]);
  });
});

describe("没有「文本+工具」消息时的回退（真实数据里占多数）", () => {
  it("以最后一条带文本的消息为分割点：工具过程收进前面的折叠区", () => {
    const sections = splitIntoSections([
      entry("u1", "user", [text]),
      entry("a1", "assistant", [thinking]),
      entry("a2", "assistant", [tool]),
      entry("a3", "assistant", [tool]),
      entry("a4", "assistant", [text]), // 结论
    ]);
    expect(sections.map((s) => s.kind)).toEqual(["visible", "collapsed", "visible"]);
    expect(sections[1]?.entries.map((e) => e.key)).toEqual(["a1", "a2", "a3"]);
    expect(sections[1]?.stats).toMatchObject({ toolCalls: 2, thinking: 1 });
    expect(sections[2]?.entries[0]?.key).toBe("a4");
  });

  it("纯文本的过程消息不会被折叠（折叠只针对工具与思考）", () => {
    const sections = splitIntoSections([
      entry("u1", "user", [text]),
      entry("a1", "assistant", [text]),
      entry("a2", "assistant", [text]),
    ]);
    expect(sections.every((s) => s.kind === "visible")).toBe(true);
  });
});
