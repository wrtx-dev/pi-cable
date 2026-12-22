/** 输入框发送快捷键判定（AGENTS.md §7.1、§7.6）。 */

import { describe, expect, it } from "vitest";
import {
  isComposerSubmitEnter,
  streamingEnterMode,
  isQueueDequeueKey,
  type ComposerSubmitKeyEvent,
} from "./composer-send-key";

/**
 * 构造按键事件。
 *
 * @param key 键名。
 * @param modifiers 修饰键。
 */
function key(
  key: string,
  modifiers: Partial<Omit<ComposerSubmitKeyEvent, "key">> = {},
): ComposerSubmitKeyEvent {
  return {
    key,
    shiftKey: false,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    ...modifiers,
  };
}

describe("isComposerSubmitEnter", () => {
  it("Enter 模式：Enter 与 Cmd/Ctrl+Enter 都发送，Alt+Enter 不发送", () => {
    expect(isComposerSubmitEnter(key("Enter"), "enter")).toBe(true);
    expect(isComposerSubmitEnter(key("Enter", { ctrlKey: true }), "enter")).toBe(true);
    expect(isComposerSubmitEnter(key("Enter", { metaKey: true }), "enter")).toBe(true);
    expect(isComposerSubmitEnter(key("Enter", { altKey: true }), "enter")).toBe(false);
  });

  it("Ctrl+Enter 模式：只有 Cmd/Ctrl+Enter 发送，单独 Enter 只换行", () => {
    expect(isComposerSubmitEnter(key("Enter"), "ctrlEnter")).toBe(false);
    expect(isComposerSubmitEnter(key("Enter", { ctrlKey: true }), "ctrlEnter")).toBe(true);
    expect(isComposerSubmitEnter(key("Enter", { metaKey: true }), "ctrlEnter")).toBe(true);
  });

  it("Shift+Enter / Alt 组合始终不发送，其它按键不发送", () => {
    expect(isComposerSubmitEnter(key("Enter", { shiftKey: true }), "enter")).toBe(false);
    expect(isComposerSubmitEnter(key("Enter", { shiftKey: true, metaKey: true }), "enter")).toBe(
      false,
    );
    expect(isComposerSubmitEnter(key("Enter", { shiftKey: true, ctrlKey: true }), "ctrlEnter")).toBe(
      false,
    );
    expect(isComposerSubmitEnter(key("Enter", { altKey: true, ctrlKey: true }), "enter")).toBe(false);
    expect(isComposerSubmitEnter(key("Enter", { altKey: true, metaKey: true }), "ctrlEnter")).toBe(
      false,
    );
    expect(isComposerSubmitEnter(key("a", { metaKey: true }), "enter")).toBe(false);
  });
});

describe("streamingEnterMode", () => {
  it("生成中 Enter 发当前语义，Cmd/Ctrl+Enter 发相反语义", () => {
    expect(streamingEnterMode(key("Enter"), "steer")).toBe("steer");
    expect(streamingEnterMode(key("Enter"), "followUp")).toBe("followUp");
    expect(streamingEnterMode(key("Enter", { metaKey: true }), "steer")).toBe("followUp");
    expect(streamingEnterMode(key("Enter", { ctrlKey: true }), "followUp")).toBe("steer");
  });

  it("Shift / Alt / 其它按键不提交", () => {
    expect(streamingEnterMode(key("Enter", { shiftKey: true }), "steer")).toBeNull();
    expect(streamingEnterMode(key("Enter", { altKey: true }), "steer")).toBeNull();
    expect(streamingEnterMode(key("Enter", { altKey: true, metaKey: true }), "followUp")).toBeNull();
    expect(streamingEnterMode(key("a", { metaKey: true }), "steer")).toBeNull();
  });
});

describe("isQueueDequeueKey", () => {
  it("只识别单独的 Alt+Up", () => {
    expect(isQueueDequeueKey(key("ArrowUp", { altKey: true }))).toBe(true);
    expect(isQueueDequeueKey(key("ArrowUp"))).toBe(false);
    expect(isQueueDequeueKey(key("ArrowUp", { altKey: true, shiftKey: true }))).toBe(false);
    expect(isQueueDequeueKey(key("ArrowUp", { altKey: true, ctrlKey: true }))).toBe(false);
    expect(isQueueDequeueKey(key("ArrowUp", { altKey: true, metaKey: true }))).toBe(false);
    expect(isQueueDequeueKey(key("ArrowDown", { altKey: true }))).toBe(false);
  });
});
