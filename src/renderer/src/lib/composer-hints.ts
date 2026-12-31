/**
 * 输入框下方发送提示的文案选择（AGENTS.md §7.1）。
 *
 * 规则：
 * - 空闲：默认 `Enter 发送 · Shift+Enter 换行`（发送键设为 Cmd/Ctrl+Enter 时保留旧提示）；
 * - 生成中、当前模式=跟进：Enter 发送跟进，Cmd/Ctrl+Enter 引导；
 * - 生成中、当前模式=引导：Enter 发送引导，Cmd/Ctrl+Enter 跟进；
 * - macOS 用 `Cmd+Enter`，其它平台用 `Ctrl+Enter`。
 */

import type { MessageKey } from "@shared/i18n";
import type { SendKey, StreamingSendMode } from "@shared/types";

/** 选择提示所需的输入。 */
export interface ComposerSendHintInput {
  /** 是否正在生成。 */
  streaming: boolean;
  /** 当前生成中发送语义（引导 / 跟进）。 */
  mode: StreamingSendMode;
  /** 设置里的发送键（只影响空闲提示）。 */
  sendKey: SendKey;
  /** 是否 macOS。 */
  isMac: boolean;
}

/** 提示文案键与插值参数。 */
export interface ComposerSendHint {
  /** i18n 文案键。 */
  key: MessageKey;
  /** 插值参数；包含 `mod`（Cmd/Ctrl）等。 */
  params?: Record<string, string>;
}

/**
 * 选择输入框下方的发送提示。
 *
 * @param input 状态、当前模式、发送键设置与平台。
 * @returns 文案键与参数。
 */
export function composerSendHint(input: ComposerSendHintInput): ComposerSendHint {
  if (input.streaming) {
    return input.mode === "steer"
      ? {
          key: "composer.hintStreamingToFollowUp",
          params: { mod: input.isMac ? "Cmd" : "Ctrl" },
        }
      : {
          key: "composer.hintStreamingToSteer",
          params: { mod: input.isMac ? "Cmd" : "Ctrl" },
        };
  }
  if (input.sendKey === "ctrlEnter") {
    return { key: "composer.hintSend", params: { key: "Cmd/Ctrl+Enter" } };
  }
  return { key: "composer.hintIdle" };
}
