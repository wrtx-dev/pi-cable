/**
 * 当前 workspace 的 Git 分支探测（只读）。
 *
 * 只用文件读取解析 `.git/HEAD`：不 spawn `git`、不写任何仓库文件，
 * 符合 §0 的只读边界，也不会因为宿主机没装 git 或仓库处于锁状态而失败。
 * 远程 workspace 则经已有 `runSsh`（只读 `git symbolic-ref` / `rev-parse`）取回。
 *
 * 支持的形态：
 * - 普通仓库（`.git` 目录）；
 * - 从 workspace 子目录向上找到仓库根；
 * - worktree / submodule（`.git` 文件里的 `gitdir: …`，相对路径按 `.git` 所在目录解析）；
 * - bare 仓库（当前目录有 `HEAD` 与 `objects/`）；
 * - 游离 HEAD（返回 7 位短 commit，`detached: true`）。
 */

import { open, stat } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";
import type { GitBranchInfo } from "../shared/types";
import { buildPowerShellCommand, isWindowsRemotePath, psUtf8Expression } from "./remote-platform";
import { quoteRemotePath } from "./remote-workspace";
import { runSsh } from "./ssh-exec";

/** 读取 `.git/HEAD` / `.git` 指针文件的大小上限，避免损坏仓库读爆内存。 */
const MAX_META_FILE_BYTES = 4 * 1024;

/** 向上查找仓库根的最大层数：防止异常路径循环或过深遍历。 */
const MAX_UP_LEVELS = 64;

/**
 * 读取一个小文本文件（带大小上限）。
 *
 * @param filePath 文件路径。
 * @param maxBytes 允许的最大字节数。
 * @returns 文本；不存在 / 非文件 / 超限时返回 null。
 */
async function readSmallFile(filePath: string, maxBytes = MAX_META_FILE_BYTES): Promise<string | null> {
  let handle: Awaited<ReturnType<typeof open>>;
  try {
    handle = await open(filePath, "r");
  } catch {
    return null;
  }
  try {
    // 用句柄 stat + 有界循环读：stat 后再 readFile 整体读存在 TOCTOU，
    // 声明 4KB 上限却可能把 procfs / 被替换成大文件的内容整段读进内存。
    const info = await handle.stat();
    if (!info.isFile() || info.size > maxBytes) return null;
    const buffer = Buffer.alloc(maxBytes + 1);
    let offset = 0;
    while (offset < buffer.length) {
      const { bytesRead } = await handle.read(buffer, offset, buffer.length - offset, null);
      if (bytesRead === 0) break;
      offset += bytesRead;
    }
    if (offset > maxBytes) return null;
    return buffer.subarray(0, offset).toString("utf8");
  } catch {
    return null;
  } finally {
    await handle.close().catch(() => undefined);
  }
}

/**
 * 把 `.git` 目录或 worktree 的 `.git` 指针文件解析成真实 git 目录。
 *
 * @param dotGit workspace 下的 `.git` 路径。
 * @returns git 目录绝对路径；不是 git 标记时返回 null。
 */
type GitDirResolution =
  | { kind: "none" }
  | { kind: "invalid" }
  | { kind: "dir"; path: string };

async function resolveGitDir(dotGit: string): Promise<GitDirResolution> {
  let info: Awaited<ReturnType<typeof stat>>;
  try {
    info = await stat(dotGit);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    // 只有「确实不存在」才继续向上找父仓库；权限不足等异常按无效处理。
    return code === "ENOENT" || code === "ENOTDIR" ? { kind: "none" } : { kind: "invalid" };
  }
  if (info.isDirectory()) return { kind: "dir", path: dotGit };
  if (!info.isFile()) return { kind: "invalid" };

  const text = await readSmallFile(dotGit);
  if (text === null) return { kind: "invalid" };
  const match = /^gitdir:[ \t]*(.+)$/mu.exec(text);
  if (!match) return { kind: "invalid" };
  const raw = (match[1] ?? "").replace(/\r$/u, "").trim();
  if (raw === "") return { kind: "invalid" };
  // relative gitdir 相对于 `.git` 文件所在目录（即 workspace 根）。
  return {
    kind: "dir",
    path: isAbsolute(raw) ? raw : resolve(dirname(dotGit), raw),
  };
}

/**
 * 清理分支名中的控制字符并按上限截断。
 *
 * @param value 原始分支名。
 * @returns 可展示的分支名；为空时 null。
 */
function cleanBranchName(value: string): string | null {
  // 分支名是仓库内不受信任的文本：去掉控制字符并限制长度，避免撑爆布局 / 日志。
  // eslint-disable-next-line no-control-regex -- 正在过滤控制字符
  const cleaned = value.replace(/[\u0000-\u001f\u007f]/gu, "").trim().slice(0, 256);
  return cleaned === "" ? null : cleaned;
}

/**
 * 解析 `HEAD` 文件内容。
 *
 * @param headText `HEAD` 文本（可能为 null）。
 * @returns 分支 / 游离 commit 信息；无法识别返回 null。
 */
export function parseGitHead(headText: string | null): GitBranchInfo | null {
  if (headText === null) return null;
  const line = (headText.split(/\r?\n/u)[0] ?? "").trim();
  if (line === "") return null;

  if (line.startsWith("ref:")) {
    const ref = line.slice(4).trim();
    if (ref.startsWith("refs/heads/")) {
      const name = cleanBranchName(ref.slice("refs/heads/".length));
      return name === null ? null : { name, detached: false };
    }
    if (ref.startsWith("refs/remotes/")) {
      const name = cleanBranchName(ref.slice("refs/remotes/".length));
      return name === null ? null : { name, detached: false };
    }
    // 其它符号 ref（例如指向特殊 ref）：按短名展示，仍不是 detached commit。
    const name = cleanBranchName(ref.replace(/^refs\//u, ""));
    return name === null ? null : { name, detached: false };
  }

  if (/^[0-9a-f]{7,64}$/iu.test(line)) {
    return { name: line.slice(0, 7), detached: true };
  }
  return null;
}

/**
 * 读取本地 workspace 的当前 Git 分支。
 *
 * @param workspace workspace 绝对路径（也可以是仓库子目录）。
 * @returns 分支信息；不是 git 仓库 / 读取失败时 null。
 */
export async function readGitBranch(workspace: string): Promise<GitBranchInfo | null> {
  if (typeof workspace !== "string" || workspace.trim() === "") return null;
  let dir = resolve(workspace);

  for (let level = 0; level < MAX_UP_LEVELS; level += 1) {
    const gitDir = await resolveGitDir(join(dir, ".git"));
    if (gitDir.kind === "dir") {
      return parseGitHead(await readSmallFile(join(gitDir.path, "HEAD")));
    }
    if (gitDir.kind === "invalid") {
      // 明确存在 `.git` 但解析失败：不要继续向上误显示外层仓库的分支。
      return null;
    }

    // bare 仓库：没有 `.git` 目录，当前目录本身就是 git 目录。
    const bareHead = await readSmallFile(join(dir, "HEAD"));
    if (bareHead !== null) {
      const hasObjects = await stat(join(dir, "objects")).then(
        (info) => info.isDirectory(),
        () => false,
      );
      if (hasObjects) return parseGitHead(bareHead);
    }

    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}

/**
 * 解析远程探测脚本的输出。
 *
 * @param stdout 脚本标准输出（`branch:<name>` / `detached:<short sha>`）。
 * @returns 分支信息；无有效行时 null。
 */
export function parseRemoteGitBranchOutput(stdout: string): GitBranchInfo | null {
  for (const rawLine of stdout.split(/\r?\n/u)) {
    const line = rawLine.trim();
    if (line.startsWith("branch:")) {
      const name = cleanBranchName(line.slice("branch:".length));
      if (name !== null) return { name, detached: false };
    }
    if (line.startsWith("detached:")) {
      const hash = cleanBranchName(line.slice("detached:".length));
      if (hash !== null) return { name: hash.slice(0, 7), detached: true };
    }
  }
  return null;
}

/**
 * 读取远程 workspace 的当前 Git 分支。
 *
 * 复用 `runSsh`：超时 / 非零退出 / ssh 不可用都静默返回 null，
 * 分支只是增强信息，不应把网络错误打扰到界面。
 *
 * @param host ssh 别名（已由主进程校验）。
 * @param workspace 远端 workspace 绝对路径（由活动运行时提供）。
 * @returns 分支信息；失败 / 非仓库时 null。
 */
export async function readRemoteGitBranch(
  host: string,
  workspace: string,
): Promise<GitBranchInfo | null> {
  const script = isWindowsRemotePath(workspace)
    ? buildPowerShellCommand(
        [
          "$ErrorActionPreference = 'SilentlyContinue'",
          `try { Set-Location -LiteralPath ${psUtf8Expression(workspace)} -ErrorAction Stop } catch { exit 0 }`,
          '$b = (& git symbolic-ref --short -q HEAD 2>$null | Select-Object -First 1)',
          'if ($LASTEXITCODE -eq 0 -and $b) { Write-Output ("branch:{0}" -f $b); exit 0 }',
          '$c = (& git rev-parse --short HEAD 2>$null | Select-Object -First 1)',
          'if ($LASTEXITCODE -eq 0 -and $c) { Write-Output ("detached:{0}" -f $c) }',
        ].join("\n"),
      )
    : [
        `cd ${quoteRemotePath(workspace)} 2>/dev/null || exit 0`,
        `if b=$(git symbolic-ref --short -q HEAD 2>/dev/null); then printf 'branch:%s\\n' "$b"; exit 0; fi`,
        `if c=$(git rev-parse --short HEAD 2>/dev/null); then printf 'detached:%s\\n' "$c"; fi`,
      ].join("; ");
  const result = await runSsh(host, script, { timeoutMs: 4000 });
  if (result.spawnError !== undefined || result.timedOut || result.code !== 0) return null;
  return parseRemoteGitBranchOutput(result.stdout);
}
