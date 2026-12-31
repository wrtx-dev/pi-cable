/** 内嵌终端输入分片（AGENTS.md §7.15）。 */

import { describe, expect, it } from "vitest";
import { splitTerminalInput, TERMINAL_INPUT_CHUNK_CHARS } from "./terminal-input";

describe("splitTerminalInput", () => {
  it("短输入保持单块，空串不发送", () => {
    expect(splitTerminalInput("")).toEqual([]);
    expect(splitTerminalInput("echo hi\r")).toEqual(["echo hi\r"]);
    expect(TERMINAL_INPUT_CHUNK_CHARS).toBeLessThan(1_048_576);
  });

  it("超长粘贴按上限分片且内容完全一致", () => {
    const data = "x".repeat(200_000) + "结束";
    const chunks = splitTerminalInput(data, 64 * 1024);
    expect(chunks.length).toBe(4);
    expect(chunks.every((chunk) => chunk.length <= 64 * 1024)).toBe(true);
    expect(chunks.join("")).toBe(data);
  });

  it("不劈开 emoji 代理对与 CRLF", () => {
    const emoji = "a".repeat(3) + "😀" + "b";
    const chunks = splitTerminalInput(emoji, 4);
    expect(chunks.join("")).toBe(emoji);
    expect(chunks.every((chunk) => !/[\uD800-\uDBFF]$/.test(chunk))).toBe(true);

    const crlf = "a".repeat(3) + "\r\nb";
    const parts = splitTerminalInput(crlf, 4);
    expect(parts.join("")).toBe(crlf);
    expect(parts[0]).toBe("aaa");
    expect(parts[1].startsWith("\r\n")).toBe(true);
  });
});
