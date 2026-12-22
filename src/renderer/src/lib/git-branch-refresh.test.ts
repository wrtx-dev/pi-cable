/** agent 工具触发 Git 分支刷新判定（AGENTS.md §7.1）。 */

import { describe, expect, it } from "vitest";
import {
  shouldRefreshGitBranchAfterCommand,
  shouldRefreshGitBranchAfterTool,
} from "./git-branch-refresh";

describe("shouldRefreshGitBranchAfterTool", () => {
  it("非 bash 工具不触发", () => {
    expect(shouldRefreshGitBranchAfterTool({ toolName: "edit", remote: false })).toBe(false);
    expect(
      shouldRefreshGitBranchAfterTool({
        toolName: "read",
        command: "git switch dev",
        remote: true,
      }),
    ).toBe(false);
  });

  it("本地 bash 每次完成都刷新（含脚本 / 复合命令）", () => {
    expect(shouldRefreshGitBranchAfterTool({ toolName: "bash", command: "npm test", remote: false })).toBe(true);
    expect(
      shouldRefreshGitBranchAfterTool({ toolName: "bash", command: "./switch.sh", remote: false }),
    ).toBe(true);
    expect(shouldRefreshGitBranchAfterTool({ toolName: "bash", remote: false })).toBe(true);
  });

  it("远程 bash 只在出现 git / gh 时刷新，命令未知时刷新", () => {
    expect(
      shouldRefreshGitBranchAfterTool({
        toolName: "bash",
        command: "git switch feature/x",
        remote: true,
      }),
    ).toBe(true);
    expect(
      shouldRefreshGitBranchAfterTool({
        toolName: "bash",
        command: "cd repo && git -C . checkout -b next",
        remote: true,
      }),
    ).toBe(true);
    expect(
      shouldRefreshGitBranchAfterTool({
        toolName: "bash",
        command: "gh pr checkout 42",
        remote: true,
      }),
    ).toBe(true);
    expect(
      shouldRefreshGitBranchAfterTool({ toolName: "bash", command: "npm test", remote: true }),
    ).toBe(false);
    expect(shouldRefreshGitBranchAfterTool({ toolName: "bash", remote: true })).toBe(true);
  });
});

describe("shouldRefreshGitBranchAfterCommand", () => {
  it("本地 !command 总是刷新；远程只在 git / gh 命令时刷新", () => {
    expect(shouldRefreshGitBranchAfterCommand("npm test", false)).toBe(true);
    expect(shouldRefreshGitBranchAfterCommand("./switch.sh", false)).toBe(true);
    expect(shouldRefreshGitBranchAfterCommand("git switch dev", true)).toBe(true);
    expect(shouldRefreshGitBranchAfterCommand("gh pr checkout 1", true)).toBe(true);
    expect(shouldRefreshGitBranchAfterCommand("npm test", true)).toBe(false);
  });
});
