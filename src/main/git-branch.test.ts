/**
 * Git 分支只读探测的单元测试（AGENTS.md §7.5、§16）。
 *
 * 用临时目录构造 `.git/HEAD`、worktree 指针、bare 仓库与游离 HEAD；
 * 不依赖本机安装 git，也不触碰任何真实仓库。
 */

import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  parseGitHead,
  parseRemoteGitBranchOutput,
  readGitBranch,
} from "./git-branch";

const root = await mkdtemp(join(tmpdir(), "pi-cable-git-branch-"));

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

/** 建一个带 .git/HEAD 的仓库目录。 */
async function makeRepo(name: string, head: string): Promise<string> {
  const dir = join(root, name);
  await mkdir(join(dir, ".git"), { recursive: true });
  await writeFile(join(dir, ".git", "HEAD"), head, "utf8");
  return dir;
}

describe("parseGitHead", () => {
  it("解析普通分支、remotes 分支与游离 commit", () => {
    expect(parseGitHead("ref: refs/heads/feat/ui-git-branch\n")).toEqual({
      name: "feat/ui-git-branch",
      detached: false,
    });
    expect(parseGitHead("ref: refs/remotes/origin/main\n")).toEqual({
      name: "origin/main",
      detached: false,
    });
    expect(parseGitHead("1234567890abcdef1234567890abcdef12345678\n")).toEqual({
      name: "1234567",
      detached: true,
    });
  });

  it("空值、损坏内容、控制字符处理", () => {
    expect(parseGitHead(null)).toBeNull();
    expect(parseGitHead("")).toBeNull();
    expect(parseGitHead("not a head\n")).toBeNull();
    expect(parseGitHead("ref: refs/heads/a\u0000b\n")).toEqual({
      name: "ab",
      detached: false,
    });
  });
});

describe("readGitBranch", () => {
  it("读取仓库及子目录当前分支", async () => {
    const repo = await makeRepo("repo", "ref: refs/heads/main\n");
    const nested = join(repo, "src", "deep");
    await mkdir(nested, { recursive: true });
    expect(await readGitBranch(repo)).toEqual({ name: "main", detached: false });
    expect(await readGitBranch(nested)).toEqual({ name: "main", detached: false });
  });

  it("支持 worktree 的 .git 指针文件（相对路径）", async () => {
    const worktree = join(root, "wt");
    await mkdir(worktree, { recursive: true });
    const realGitDir = join(root, "repo-main", ".git", "worktrees", "wt");
    await mkdir(realGitDir, { recursive: true });
    await writeFile(join(realGitDir, "HEAD"), "ref: refs/heads/wt-branch\n", "utf8");
    await writeFile(join(worktree, ".git"), "gitdir: ../repo-main/.git/worktrees/wt\n", "utf8");
    expect(await readGitBranch(worktree)).toEqual({ name: "wt-branch", detached: false });
  });

  it("嵌套仓库的 .git 指针损坏时不回退到父仓库分支", async () => {
    const parent = await makeRepo("parent-broken", "ref: refs/heads/parent-main\n");
    const child = join(parent, "nested");
    await mkdir(child, { recursive: true });
    await writeFile(join(child, ".git"), "not a gitdir pointer\n", "utf8");
    expect(await readGitBranch(child)).toBeNull();

    // 绝对路径的 worktree 指针也能解析。
    const absWorktree = join(root, "abs-wt");
    await mkdir(absWorktree, { recursive: true });
    const realDir = join(root, "abs-real", ".git", "worktrees", "x");
    await mkdir(realDir, { recursive: true });
    await writeFile(join(realDir, "HEAD"), "ref: refs/heads/abs-branch\n", "utf8");
    await writeFile(join(absWorktree, ".git"), `gitdir: ${realDir}\n`, "utf8");
    expect(await readGitBranch(absWorktree)).toEqual({ name: "abs-branch", detached: false });
  });

  it("HEAD 缺失 / 超过 4KB 上限时不读取并返回 null", async () => {
    const missing = join(root, "missing-head");
    await mkdir(join(missing, ".git"), { recursive: true });
    expect(await readGitBranch(missing)).toBeNull();

    const huge = await makeRepo("huge-head", "ref: refs/heads/main\n" + "x".repeat(5000));
    expect(await readGitBranch(huge)).toBeNull();
  });

  it("支持 bare 仓库与游离 HEAD；普通目录返回 null", async () => {
    const bare = join(root, "bare.git");
    await mkdir(join(bare, "objects"), { recursive: true });
    await writeFile(join(bare, "HEAD"), "ref: refs/heads/bare-main\n", "utf8");
    expect(await readGitBranch(bare)).toEqual({ name: "bare-main", detached: false });

    const detached = await makeRepo("detached", "abcdef1234567890abcdef1234567890abcdef12\n");
    expect(await readGitBranch(detached)).toEqual({ name: "abcdef1", detached: true });

    const plain = join(root, "plain");
    await mkdir(plain, { recursive: true });
    await writeFile(join(plain, "HEAD"), "hello", "utf8");
    expect(await readGitBranch(plain)).toBeNull();
  });
});

describe("parseRemoteGitBranchOutput", () => {
  it("解析远程脚本输出，忽略噪声与无效行", () => {
    expect(parseRemoteGitBranchOutput("branch:feature/x\n")).toEqual({
      name: "feature/x",
      detached: false,
    });
    expect(parseRemoteGitBranchOutput("warning\ndetached:abcdef1234\n")).toEqual({
      name: "abcdef1",
      detached: true,
    });
    expect(parseRemoteGitBranchOutput("branch:\n")).toBeNull();
    expect(parseRemoteGitBranchOutput("")).toBeNull();
  });
});
