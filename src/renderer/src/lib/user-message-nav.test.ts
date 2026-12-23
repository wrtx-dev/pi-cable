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
  userNavCapsuleReservePx,
  userNavTickCapacity,
  userNavVariant,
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
  it("纵向窄胶囊上下排列数字，预留随总位数加宽（最小 52，4 位以上增长）", () => {
    expect(userNavCapsuleReservePx(2)).toBe(52);
    expect(userNavCapsuleReservePx(8)).toBe(52);
    expect(userNavCapsuleReservePx(24)).toBe(52);
    expect(userNavCapsuleReservePx(99)).toBe(52);
    expect(userNavCapsuleReservePx(100)).toBe(52);
    expect(userNavCapsuleReservePx(999)).toBe(52);
    expect(userNavCapsuleReservePx(1000)).toBe(54);
    expect(userNavCapsuleReservePx(9999)).toBe(54);
    expect(userNavCapsuleReservePx(100000)).toBe(68);
  });

  it("按对话区高度计算指示块容量，并按容量选择形态", () => {
    // 尚未测量（null / 未传）：容量为 0，形态先按指示块（测量后再切换），不闪胶囊。
    expect(userNavTickCapacity(0)).toBe(0);
    expect(userNavTickCapacity(Number.NaN)).toBe(0);
    expect(userNavVariant(-1)).toBe("hidden");
    expect(userNavVariant(0, 600)).toBe("hidden");
    expect(userNavVariant(1, 600)).toBe("hidden");
    expect(userNavVariant(2)).toBe("ticks");
    expect(userNavVariant(100, null)).toBe("ticks");
    // 已测量但高度就是 0（隐藏 / 被压扁）：按容量 0 立即走胶囊，不挂载大量指示块。
    expect(userNavVariant(2, 0)).toBe("capsule");
    expect(userNavVariant(100, 0)).toBe("capsule");

    // 高度 58：可用 58 - 8 - 16 = 34；floor((34 + 2) / 26) = 1。
    expect(userNavTickCapacity(58)).toBe(1);
    expect(userNavVariant(2, 58)).toBe("capsule");
    // 高度 60：可用 36；floor((36 + 2) / 26) = 1；高度 82：可用 58；floor(60/26)=2。
    expect(userNavTickCapacity(82)).toBe(2);
    expect(userNavVariant(2, 82)).toBe("ticks");
    expect(userNavVariant(3, 82)).toBe("capsule");
    // 默认窗口对话区 600：可用 576；floor(578 / 26) = 22；7 条也放得下。
    expect(userNavTickCapacity(600)).toBe(22);
    expect(userNavVariant(7, 600)).toBe("ticks");
    expect(userNavVariant(22, 600)).toBe("ticks");
    expect(userNavVariant(23, 600)).toBe("capsule");
    // 极矮对话区：容量 0，任何 ≥2 条都走胶囊。
    expect(userNavTickCapacity(20)).toBe(0);
    expect(userNavVariant(2, 20)).toBe("capsule");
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
    // 越界 / NaN：上一条钳到末条，下一条无目标，NaN 无效。
    expect(steppingUserOrdinal(3, 3, -1)).toBe(2);
    expect(steppingUserOrdinal(3, 3, 1)).toBeNull();
    expect(steppingUserOrdinal(99, 3, -1)).toBe(2);
    expect(steppingUserOrdinal(99, 3, 1)).toBeNull();
    expect(steppingUserOrdinal(Number.NaN, 3, 1)).toBeNull();
    expect(steppingUserOrdinal(-2, 3, 1)).toBeNull();
  });
});
