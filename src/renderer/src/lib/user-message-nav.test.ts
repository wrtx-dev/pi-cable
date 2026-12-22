/** 用户消息快速导航纯逻辑（AGENTS.md §7.1）。 */

import { describe, expect, it } from "vitest";
import { splitIntoSections } from "./chat-sections";
import type { ChatEntry } from "./chat-state";
import type { AssistantMessage, UserMessage } from "@shared/types";
import {
  activeUserOrdinalAtScroll,
  buildUserMessageTargets,
  steppingUserOrdinal,
  userMessageText,
  userNavVariant,
  USER_NAV_TICK_MAX,
} from "./user-message-nav";

const user = (key: string, text: string): ChatEntry => ({
  key,
  streaming: false,
  message: { role: "user", content: text, timestamp: 1 } satisfies UserMessage,
});
const assistant = (key: string, text: string): ChatEntry => ({
  key,
  streaming: false,
  message: {
    role: "assistant",
    content: [{ type: "text", text }],
    provider: "p",
    model: "m",
    usage: {
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 0,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    },
    stopReason: "stop",
    timestamp: 2,
  } satisfies AssistantMessage,
});

describe("user-message-nav", () => {
  it("按用户消息数量选择形态：少量用纵向指示块，大量用胶囊", () => {
    expect(USER_NAV_TICK_MAX).toBe(6);
    expect(userNavVariant(-1)).toBe("hidden");
    expect(userNavVariant(0)).toBe("hidden");
    expect(userNavVariant(1)).toBe("hidden");
    expect(userNavVariant(2)).toBe("ticks");
    expect(userNavVariant(6)).toBe("ticks");
    expect(userNavVariant(7)).toBe("capsule");
    expect(userNavVariant(100)).toBe("capsule");
  });

  it("提取用户消息文本（字符串与文本块数组）", () => {
    expect(
      userMessageText({ role: "user", content: "hello", timestamp: 1 }),
    ).toBe("hello");
    expect(
      userMessageText({
        role: "user",
        content: [
          { type: "text", text: "a" },
          { type: "image", mimeType: "image/png", data: "" },
          { type: "text", text: "b" },
        ],
        timestamp: 1,
      }),
    ).toBe("a\nb");
  });

  it("按顺序只收集 user 消息，并折叠空白生成预览", () => {
    const sections = splitIntoSections([
      user("u1", "first   question"),
      assistant("a1", "answer"),
      user("u2", "second\nquestion"),
    ]);
    const targets = buildUserMessageTargets(sections);
    expect(targets.map((t) => t.preview)).toEqual(["first question", "second question"]);
    expect(targets.map((t) => t.ordinal)).toEqual([0, 1]);
    expect(targets.map((t) => t.sectionIndex)).toEqual([0, 2]);
    expect(targets[1]?.key).toBe("u2");
  });

  it("按滚动偏移确定激活项：取最后一条起点在视口之上的 user 消息", () => {
    const targets = [
      { ordinal: 0, sectionIndex: 0, key: "u1", preview: "a" },
      { ordinal: 1, sectionIndex: 3, key: "u2", preview: "b" },
      { ordinal: 2, sectionIndex: 6, key: "u3", preview: "c" },
    ];
    const rows = [
      { index: 0, start: 0, end: 40 },
      { index: 2, start: 200, end: 600 },
      { index: 3, start: 600, end: 640 },
      { index: 5, start: 800, end: 1200 },
      { index: 6, start: 1200, end: 1240 },
    ];
    expect(activeUserOrdinalAtScroll(targets, rows, 0)).toBe(0);
    expect(activeUserOrdinalAtScroll(targets, rows, 300)).toBe(0);
    expect(activeUserOrdinalAtScroll(targets, rows, 650)).toBe(1);
    expect(activeUserOrdinalAtScroll(targets, rows, 1000)).toBe(1);
    expect(activeUserOrdinalAtScroll(targets, rows, 1200)).toBe(2);
    expect(activeUserOrdinalAtScroll(targets, [], 100)).toBeNull();
  });

  it("视口在第一条提问之前时回退到第一条；忽略未测量项", () => {
    const targets = [
      { ordinal: 0, sectionIndex: 10, key: "u1", preview: "a" },
      { ordinal: 1, sectionIndex: 20, key: "u2", preview: "b" },
    ];
    expect(
      activeUserOrdinalAtScroll(targets, [{ index: 10, start: 300, end: 340 }], 0),
    ).toBe(0);
    expect(
      activeUserOrdinalAtScroll(targets, [{ index: 10, start: 300, end: 340 }], 350),
    ).toBe(0);
  });

  it("长文本预览折叠空白并截断到 120 字符，且缓存复用", () => {
    const long = "   first\n\nsecond   " + "x".repeat(200);
    const entry = user("u-long", long);
    const first = buildUserMessageTargets([{ key: "u-long", kind: "visible", entries: [entry] }]);
    expect(first[0]?.preview.startsWith("first second ")).toBe(true);
    expect(Array.from(first[0]?.preview ?? "")).toHaveLength(120);
    const second = buildUserMessageTargets([{ key: "u-long", kind: "visible", entries: [entry] }]);
    expect(second[0]?.preview).toBe(first[0]?.preview);
  });


  it("上一条 / 下一条在边界处返回 null", () => {
    expect(steppingUserOrdinal(1, 3, -1)).toBe(0);
    expect(steppingUserOrdinal(0, 3, -1)).toBeNull();
    expect(steppingUserOrdinal(1, 3, 1)).toBe(2);
    expect(steppingUserOrdinal(2, 3, 1)).toBeNull();
    expect(steppingUserOrdinal(-1, 1, 1)).toBe(0);
    expect(steppingUserOrdinal(-1, 1, -1)).toBeNull();
    expect(steppingUserOrdinal(0, 0, 1)).toBeNull();
  });
});
