/**
 * `!command` 的解析（AGENTS.md §7.13）。
 *
 * 这里的边界都很实际：`!` 后面只有空格时不能执行空命令、`!` 前有空格时仍算
 * bash 模式（用户先敲了空格再敲叹号很常见）、`!!` 不是「转义」。
 */

import { describe, expect, it } from "vitest";
import { parseComposerInput } from "./bash-input";

describe("parseComposerInput", () => {
  it("普通文本走 prompt，原文一字不改", () => {
    expect(parseComposerInput("帮我看看这个 bug")).toEqual({
      kind: "prompt",
      text: "帮我看看这个 bug",
    });
    expect(parseComposerInput("多行\n文本")).toEqual({ kind: "prompt", text: "多行\n文本" });
  });

  it("`!` 开头是命令，去掉前缀并 trim", () => {
    expect(parseComposerInput("!ls -la")).toEqual({ kind: "bash", command: "ls -la" });
    expect(parseComposerInput("!  echo hi  ")).toEqual({ kind: "bash", command: "echo hi" });
  });

  it("`!` 必须从第 0 列开始（前导空白视为普通文本）", () => {
    // Composer 提交前已 trim 过整段输入，这里再放宽会把「以 ! 开头的提问」
    // 误当成命令执行，而且没有别的办法发送以 `!` 开头的普通消息。
    expect(parseComposerInput("   !pwd")).toEqual({ kind: "prompt", text: "   !pwd" });
    expect(parseComposerInput("\t!pwd")).toEqual({ kind: "prompt", text: "\t!pwd" });
  });

  it("`!` 后面为空时不执行、也不当作消息", () => {
    expect(parseComposerInput("!")).toEqual({ kind: "empty-bash" });
    expect(parseComposerInput("!   ")).toEqual({ kind: "empty-bash" });
    expect(parseComposerInput("!\n")).toEqual({ kind: "empty-bash" });
  });

  it("非 ASCII 命令原样保留", () => {
    expect(parseComposerInput("!echo 你好")).toEqual({ kind: "bash", command: "echo 你好" });
  });

  it("`!!` 也是命令（执行 `!` 开头的命令），不做转义", () => {
    expect(parseComposerInput("!! history")).toEqual({ kind: "bash", command: "! history" });
  });

  it("多行命令保留换行（shell 里合法）", () => {
    expect(parseComposerInput("!echo a\necho b")).toEqual({
      kind: "bash",
      command: "echo a\necho b",
    });
  });
});
