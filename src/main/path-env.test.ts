/**
 * `path-env.ts` 的单测（AGENTS.md §6.1）。
 *
 * 背景：从 Finder 启动的 macOS 应用只有 `/usr/bin:…`，打包版因此报「找不到 pi」，
 * 而终端里 `npm start` 正常。这里覆盖两个纯函数（PATH 合并与登录 shell 输出解析）。
 */

import { describe, expect, it } from "vitest";
import { mergePathValues, parseLoginShellPath } from "./path-env";

describe("mergePathValues", () => {
  it("按顺序合并并去重", () => {
    expect(mergePathValues(["/a:/b", "/b:/c", "/d"])).toBe("/a:/b:/c:/d");
  });

  it("忽略空段与空值", () => {
    expect(mergePathValues([undefined, "", ":/a::/b:"])).toBe("/a:/b");
  });
});

describe("parseLoginShellPath", () => {
  it("rc 打印横幅时取最后一段像 PATH 的行", () => {
    const output = ["Welcome to zsh!", "nvm: node v22 active", "/opt/homebrew/bin:/usr/bin:/bin"].join("\n");
    expect(parseLoginShellPath(output)).toBe("/opt/homebrew/bin:/usr/bin:/bin");
  });

  it("没有像 PATH 的行时返回 null", () => {
    expect(parseLoginShellPath("hello\nworld")).toBeNull();
    expect(parseLoginShellPath("")).toBeNull();
  });
});
