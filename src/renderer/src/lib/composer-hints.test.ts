/** 输入框下方发送提示选择（AGENTS.md §7.1）。 */

import { describe, expect, it } from "vitest";
import { translate } from "@shared/i18n";
import { composerSendHint } from "./composer-hints";

/** 渲染中文 / 英文提示，便于直接核对用户可见文本。 */
function text(
  input: Parameters<typeof composerSendHint>[0],
  language: "zh-CN" | "en-US" = "zh-CN",
): string {
  const hint = composerSendHint(input);
  return translate(language, hint.key, hint.params);
}

describe("composerSendHint", () => {
  it("空闲：Enter 发送 · Shift+Enter 换行", () => {
    for (const isMac of [true, false]) {
      expect(
        text({ streaming: false, mode: "steer", sendKey: "enter", isMac }),
      ).toBe("Enter 发送 · Shift+Enter 换行");
    }
    expect(
      text({ streaming: false, mode: "steer", sendKey: "ctrlEnter", isMac: true }),
    ).toBe("Cmd/Ctrl+Enter 发送 · Shift+Enter 换行");
  });

  it("生成中模式=跟进：macOS Cmd+Enter 引导，非 macOS Ctrl+Enter 引导", () => {
    expect(
      text({ streaming: true, mode: "followUp", sendKey: "enter", isMac: true }),
    ).toBe("Enter 发送 · Shift+Enter 换行 · Cmd+Enter 引导");
    expect(
      text({ streaming: true, mode: "followUp", sendKey: "enter", isMac: false }),
    ).toBe("Enter 发送 · Shift+Enter 换行 · Ctrl+Enter 引导");
  });

  it("生成中模式=引导：macOS Cmd+Enter 跟进，非 macOS Ctrl+Enter 跟进", () => {
    expect(
      text({ streaming: true, mode: "steer", sendKey: "enter", isMac: true }),
    ).toBe("Enter 发送 · Shift+Enter 换行 · Cmd+Enter 跟进");
    expect(
      text({ streaming: true, mode: "steer", sendKey: "ctrlEnter", isMac: false }),
    ).toBe("Enter 发送 · Shift+Enter 换行 · Ctrl+Enter 跟进");
  });

  it("英文文案同样包含平台修饰键", () => {
    expect(
      text({ streaming: true, mode: "followUp", sendKey: "enter", isMac: true }, "en-US"),
    ).toBe("Enter to send · Shift+Enter for newline · Cmd+Enter to steer");
  });
});
