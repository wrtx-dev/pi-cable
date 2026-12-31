/**
 * 终端探测的单测（AGENTS.md §7.6、§7.8）。
 *
 * 探测逻辑是「路径存在性 + 平台差异」，用注入的 `exists` 覆盖安装布局，
 * 不依赖本机真的装了什么。
 */

import { describe, expect, it } from "vitest";
import { pickTerminalCandidates } from "./terminal";

describe("pickTerminalCandidates", () => {
  it("macOS 从 /Applications 与 ~/Applications 找 .app", () => {
    const installed = new Set(["/Applications/iTerm.app", "/Users/u/Applications/Ghostty.app"]);
    const found = pickTerminalCandidates("darwin", (path) => installed.has(path), {
      appDirs: ["/Applications", "/Users/u/Applications"],
      pathDirs: [],
    });
    expect(found.map((item) => item.id)).toEqual(["iTerm", "Ghostty"]);
    expect(found[0]?.value).toBe("/Applications/iTerm.app");
  });

  it("非 macOS 从 PATH 目录找可执行文件，同一程序只保留第一个", () => {
    const installed = new Set(["/usr/bin/ghostty", "/usr/local/bin/ghostty", "/usr/bin/kitty"]);
    const found = pickTerminalCandidates("linux", (path) => installed.has(path), {
      pathDirs: ["/usr/local/bin", "/usr/bin"],
    });
    expect(found).toEqual([
      { id: "ghostty", name: "ghostty", value: "/usr/local/bin/ghostty" },
      { id: "kitty", name: "kitty", value: "/usr/bin/kitty" },
    ]);
  });

  it("一个都没装时返回空数组（界面只留自动探测）", () => {
    expect(pickTerminalCandidates("linux", () => false, { pathDirs: ["/usr/bin"] })).toEqual([]);
  });

  it("Windows 从 PATH 目录找 Windows Terminal（wt.exe）", () => {
    const installed = new Set(["C:\\WindowsApps\\wt.exe"]);
    const found = pickTerminalCandidates("win32", (path) => installed.has(path), {
      pathDirs: ["C:\\WindowsApps"],
    });
    expect(found).toEqual([
      { id: "wt", name: "Windows Terminal", value: "C:\\WindowsApps\\wt.exe" },
    ]);
  });

  it("保持声明顺序，不受文件系统顺序影响", () => {
    const installed = new Set(["/usr/bin/xterm", "/usr/bin/gnome-terminal"]);
    const found = pickTerminalCandidates("linux", (path) => installed.has(path), {
      pathDirs: ["/usr/bin"],
    });
    expect(found.map((item) => item.id)).toEqual(["gnome-terminal", "xterm"]);
  });
});
