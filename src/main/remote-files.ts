/**
 * 远程 workspace 的文件列表与文件复制（AGENTS.md §4.2、§7.1）。
 *
 * 为什么必须单独一套：`@` 补全与 `.jsonl` 导出都建立在「workspace 是本机目录」
 * 这个假设上 —— 前者用 `fs` 遍历、后者用 `copyFile`。对远程运行时这两个假设都
 * 不成立（路径在远端），表现为「`@` 永远空列表」「导出 jsonl 必失败」。
 *
 * 这里只做两件最小的事：一条 `find` 拿文件列表、`cat` 取回文件内容。
 * 不做增量同步、不做文件系统抽象（本轮不需要，也更难保证正确）。
 */

import { createWriteStream } from "node:fs";
import { spawn } from "node:child_process";
import { isTerminating, killChildProcessTree, trackChild } from "./child-registry";
import {
  IGNORED_EXTENSIONS,
  looksBinary,
  MAX_FILE_BYTES,
  MAX_TOTAL_BYTES,
  MENTION_PATTERN,
  type ExpandResult,
} from "./file-mentions";
import { buildPowerShellCommand, isWindowsRemotePath, psUtf8Expression } from "./remote-platform";
import { quoteRemotePath } from "./remote-workspace";
import { runSsh, summarizeSshError } from "./ssh-exec";
import { buildSshInvocation } from "./ssh-targets";
import { tm } from "./i18n";

/**
 * 单条消息里最多展开几个远程 `@` 引用。
 *
 * 每个引用是一条独立 ssh（无法在保持越界校验的前提下合并成一条简单脚本），
 * 20 个引用就是 20 次往返，`prompt` 会卡在那里、用户按停止也没有取消路径。
 * 超出部分原样保留并记 `tooMany`（stderr 诊断里有说明）。
 */
const MAX_REMOTE_MENTIONS = 8;

/** 列表条数上限（与本地补全一致，避免远端返回上万行）。 */
const LIST_LIMIT = 4000;

/** `find` 的最大深度：再深通常是构建产物或依赖内部，补全里没意义。 */
const MAX_DEPTH = 6;

/** 列表缓存时间：与本地 `listWorkspaceFilesCached` 对齐（5s）。 */
const CACHE_TTL_MS = 5000;

/** 远端目录不存在时脚本的退出码（与列会话保持一致）。 */
const EXIT_NO_DIR = 3;

/**
 * 构造远端列文件的脚本。
 *
 * 用 `find` 的 `-prune` 跳过依赖 / 构建目录，而不是把结果全拿回来再过滤：
 * 远端遍历本身有成本，剪枝比过滤便宜得多。
 *
 * @param workspace 远端 workspace 绝对路径（支持 `~/…`）。
 * @param limit 条数上限。
 * @returns 可直接交给 `ssh <host> <script>` 的字符串。
 */
export function buildRemoteFileListScript(workspace: string, limit = LIST_LIMIT): string {
  const dir = quoteRemotePath(workspace);
  return [
    `cd ${dir} 2>/dev/null || exit ${EXIT_NO_DIR}`,
    `find . -xdev -maxdepth ${MAX_DEPTH} \\( -name node_modules -o -name .git -o -name .hg -o -name .svn ` +
      `-o -name dist -o -name out -o -name build -o -name .next -o -name .venv -o -name venv ` +
      // `.pnpm-store` 这类内容寻址仓库会在几千个哈希文件上吃满 4000 条上限，
      // 补全里一条都用不上。
      `-o -name target -o -name vendor -o -name __pycache__ -o -name .pnpm-store -o -name .turbo ` +
      `-o -name .cache \\) -prune -o -type f -print 2>/dev/null ` +
      `| head -n ${limit}`,
  ].join("\n");
}

/**
 * 构造 Windows workspace 的远程列文件脚本（PowerShell）。
 *
 * 语义与 POSIX `find -xdev -maxdepth 6 -prune` 对齐：广度/深度受限、跳过常见依赖目录、
 * 跳过符号链接 / 联接点（ReparsePoint），输出 `/` 分隔的相对路径（复用 `parseRemoteFileList`）。
 * 用 .NET 枚举而不是 `Get-ChildItem -Recurse`，避免先遍历 node_modules 再过滤。
 *
 * @param workspace 远端 Windows workspace 路径。
 * @param limit 条数上限。
 * @returns PowerShell 脚本正文。
 */
export function buildWindowsRemoteFileListScript(
  workspace: string,
  limit = LIST_LIMIT,
): string {
  const skipped = [
    "node_modules",
    ".git", ".hg", ".svn", "dist", "out", "build", ".next", ".venv", "venv",
    "target", "vendor", "__pycache__", ".pnpm-store", ".turbo", ".cache",
  ]
    .map((name) => JSON.stringify(name))
    .join(",");
  const skippedExt = [...IGNORED_EXTENSIONS].map((ext) => JSON.stringify(ext)).join(",");
  return [
    "$ErrorActionPreference = 'SilentlyContinue'",
    `$root = ${psUtf8Expression(workspace)}`,
    `if (-not (Test-Path -LiteralPath $root -PathType Container)) { exit ${EXIT_NO_DIR} }`,
    '$rootFull = [IO.Path]::GetFullPath($root).TrimEnd("\\")',
    `$skipDirs = @(${skipped})`,
    `$skipExt = @(${skippedExt})`,
    '$results = New-Object System.Collections.Generic.List[string]',
    '$queue = New-Object System.Collections.Generic.Queue[object]',
    '$queue.Enqueue(@($rootFull, 0))',
    `while ($queue.Count -gt 0 -and $results.Count -lt ${limit}) {`,
    '  $item = $queue.Dequeue(); $dir = $item[0]; $depth = [int]$item[1]',
    '  try { $entries = [IO.Directory]::EnumerateFileSystemEntries($dir) } catch { continue }',
    '  foreach ($path in $entries) {',
    `    if ($results.Count -ge ${limit}) { break }`,
    '    try { $attr = [IO.File]::GetAttributes($path) } catch { continue }',
    '    if (($attr -band [IO.FileAttributes]::ReparsePoint) -ne 0) { continue }',
    '    $name = [IO.Path]::GetFileName($path)',
    '    if (($attr -band [IO.FileAttributes]::Directory) -ne 0) {',
    '      if ($skipDirs -contains $name) { continue }',
    `      if ($depth -lt ${MAX_DEPTH}) { $queue.Enqueue(@($path, $depth + 1)) }`,
    '      continue',
    '    }',
    '    $rel = $path.Substring($rootFull.Length + 1).Replace("\\", "/")',
    '    $ext = [IO.Path]::GetExtension($rel).ToLowerInvariant()',
    '    if ($skipExt -contains $ext) { continue }',
    '    $results.Add($rel)',
    '  }',
    '}',
    '$results | ForEach-Object { Write-Output $_ }',
  ].join("\n");
}

/**
 * 解析 `find . -print` 的输出。
 *
 * 纯函数，便于单测：远端输出可能含空行、`./` 前缀、二进制扩展名。
 *
 * @param stdout 脚本的标准输出。
 * @param limit 条数上限。
 * @returns 相对路径（`/` 分隔、已排序、去重）。
 */
export function parseRemoteFileList(stdout: string, limit = LIST_LIMIT): string[] {
  const seen = new Set<string>();
  for (const raw of stdout.split(/\r?\n/u)) {
    const line = raw.trim();
    if (line === "") continue;
    // `find .` 会给所有结果加 `./` 前缀；补全里统一用不带前缀的相对路径。
    const path = line.startsWith("./") ? line.slice(2) : line;
    if (path === "" || path.startsWith("../")) continue;
    const dot = path.lastIndexOf(".");
    const ext = dot === -1 ? "" : path.slice(dot).toLowerCase();
    // 二进制 / 媒体文件读进上下文没有意义，与本地补全同一套规则。
    if (IGNORED_EXTENSIONS.has(ext)) continue;
    seen.add(path);
    if (seen.size >= limit) break;
  }
  return [...seen].sort((a, b) => a.localeCompare(b));
}

/** 缓存条目上限：上限放宽到 16 个 workspace，但条目按 LRU 淘汰（见 `store`）。 */
const MAX_CACHED_WORKSPACES = 16;

/** 失败结果的缓存时间：够挡住「每敲一个字符就重连一次」，又不至于长期误报。 */
const FAILURE_TTL_MS = 5000;

/** 缓存：`host\u0000workspace` → 列表（或失败标记）与时间戳。 */
const listCache = new Map<string, { at: number; files: string[]; failed: boolean }>();

/** 并发合并：同一个 workspace 的并发请求只跑一次 `find`。 */
const listInflight = new Map<string, Promise<string[]>>();

/**
 * 主机配置版本：编辑 / 删除自定义主机时递增，阻止旧的在飞请求把旧结果写回缓存。
 */
const hostGenerations = new Map<string, number>();
/** 单个 host+workspace 的作废版本：force 一个 workspace 不误伤同主机其它 workspace。 */
const workspaceGenerations = new Map<string, number>();
/** 全局配置版本（清空全部缓存时递增，覆盖未登记主机的旧请求）。 */
let globalGeneration = 0;

/**
 * 写入缓存，超过上限时按最近最少使用淘汰（Map 插入顺序即 LRU 顺序）。
 *
 * @param key 缓存键。
 * @param files 文件列表（失败时为空数组）。
 * @param failed 是否是一次失败。
 */
function store(key: string, files: string[], failed: boolean): void {
  listCache.delete(key);
  while (listCache.size >= MAX_CACHED_WORKSPACES) {
    const oldest = listCache.keys().next().value;
    if (oldest === undefined) break;
    listCache.delete(oldest);
  }
  listCache.set(key, { at: Date.now(), files, failed });
}

/**
 * 命中缓存时更新 LRU 顺序（不延长 TTL）。
 *
 * @param key 缓存键。
 * @param entry 命中的缓存条目。
 */
function touch(key: string, entry: { at: number; files: string[]; failed: boolean }): void {
  listCache.delete(key);
  listCache.set(key, entry);
}

/**
 * 作废某台主机的远程文件列表缓存（自定义主机编辑 / 删除时调用）。
 *
 * 同时删掉该主机的在飞 Promise，让新的请求立刻用新配置重扫；旧请求的结果
 * 因 generation 不匹配不会写回缓存。
 *
 * @param host 主机键；省略时清空全部缓存。
 */
export function invalidateRemoteFileList(host?: string): void {
  if (host === undefined) {
    listCache.clear();
    listInflight.clear();
    hostGenerations.clear();
    workspaceGenerations.clear();
    globalGeneration += 1;
    return;
  }
  const prefix = `${host}\u0000`;
  for (const key of [...listCache.keys()]) {
    if (key.startsWith(prefix)) listCache.delete(key);
  }
  for (const key of [...listInflight.keys()]) {
    if (key.startsWith(prefix)) listInflight.delete(key);
  }
  hostGenerations.set(host, (hostGenerations.get(host) ?? 0) + 1);
}

/**
 * 作废同一主机下单个 workspace 的远程文件缓存（force 刷新用，不影响其它 workspace）。
 *
 * @param key `host\0workspace` 缓存键。
 */
function invalidateRemoteWorkspaceKey(key: string): void {
  workspaceGenerations.set(key, (workspaceGenerations.get(key) ?? 0) + 1);
  listCache.delete(key);
  listInflight.delete(key);
}

/**
 * 列出远程 workspace 里的文件（带 5s 缓存与并发合并）。
 *
 * 失败时返回空数组：`@` 补全只是辅助，弹一个错误横幅打断输入更糟
 * （原因写进主进程 stderr 便于排查）。
 *
 * @param host ssh 别名。
 * @param workspace 远端 workspace 路径。
 * @param options.force 为 true 时作废该主机缓存并强制重扫（`@` 面板打开时用）。
 * @returns 相对路径列表。
 */
export function listRemoteWorkspaceFiles(
  host: string,
  workspace: string,
  options: { force?: boolean } = {},
): Promise<string[]> {
  const key = `${host}\u0000${workspace}`;
  if (options.force === true) invalidateRemoteWorkspaceKey(key);
  const cached = listCache.get(key);
  const ttl = cached?.failed ? FAILURE_TTL_MS : CACHE_TTL_MS;
  if (cached && Date.now() - cached.at < ttl) {
    touch(key, cached);
    return Promise.resolve(cached.files);
  }

  const inflight = listInflight.get(key);
  if (inflight) return inflight;

  const generation = hostGenerations.get(host) ?? 0;
  const keyGeneration = workspaceGenerations.get(key) ?? 0;
  const currentGlobal = globalGeneration;
  const listScript = isWindowsRemotePath(workspace)
    ? buildPowerShellCommand(buildWindowsRemoteFileListScript(workspace))
    : buildRemoteFileListScript(workspace);
  const task = runSsh(host, listScript, { timeoutMs: 20_000 })
    .then((result) => {
      const generationCurrent =
        (hostGenerations.get(host) ?? 0) === generation &&
        (workspaceGenerations.get(key) ?? 0) === keyGeneration &&
        globalGeneration === currentGlobal;
      if (result.spawnError !== undefined || result.timedOut || result.code !== 0) {
        const detail =
          result.spawnError ??
          (result.timedOut ? "timeout" : summarizeSshError(result.stderr) || `exit ${result.code}`);
        // 目录不存在只是「这个 workspace 没有文件」，不算异常。
        if (result.code !== EXIT_NO_DIR) {
          process.stderr.write(`[remote-files] ${host}: ${detail}\n`);
        }
        // 失败也进缓存（短 TTL）：否则补全面板每敲一个字符都会重连一次。
        if (generationCurrent) store(key, [], result.code !== EXIT_NO_DIR);
        return [];
      }
      const files = parseRemoteFileList(result.stdout);
      if (generationCurrent) store(key, files, false);
      return files;
    })
    .finally(() => {
      if (listInflight.get(key) === task) listInflight.delete(key);
    });

  listInflight.set(key, task);
  return task;
}

/**
 * 把远端会话文件取回本地（`.jsonl` 导出用）。
 *
 * 为什么不是 `scp`：`scp` 需要额外的参数拼装与版本差异处理，而会话文件是
 * UTF-8 的 JSONL，直接 `cat` 到 stdout 再写盘足够；也避免了路径里的空格问题
 * （仍然对远端路径做单引号转义）。
 *
 * @param host ssh 别名。
 * @param remotePath 远端文件路径。
 * @param localPath 本地目标路径。
 * @throws 远端读取失败时抛出（由导出流程映射成可读错误）。
 */
export function copyRemoteFile(
  host: string,
  remotePath: string,
  localPath: string,
): Promise<void> {
  /*
   * **流式**写盘：会话文件可能几十 MB，`cat` 到内存里再写会同时压三份
   * （chunks 数组 + concat 的 Buffer + utf8 字符串），主进程可能被撑爆。
   * 这里直接把 ssh 的 stdout 接到文件流。
   */
  return new Promise((resolve, reject) => {
    // 应用已在退出清理：不再 spawn 新的 ssh。
    if (isTerminating()) {
      reject(new Error(tm("main.transportNotRunning")));
      return;
    }
    // 与 runSsh 共用 ssh-targets：自定义主机的端口 / 用户 / 证书 / 密码 askpass 都生效。
    const copyCommand = isWindowsRemotePath(remotePath)
      ? buildPowerShellCommand(
          `$bytes=[IO.File]::ReadAllBytes(${psUtf8Expression(remotePath)}); ` +
            "$out=[Console]::OpenStandardOutput(); $out.Write($bytes,0,$bytes.Length); $out.Flush()",
        )
      : `cat -- ${quoteRemotePath(remotePath)}`;
    const invocation = buildSshInvocation(host, copyCommand, {
      connectTimeoutSec: 8,
      keepalive: true,
    });
    const child = spawn(invocation.file, invocation.args, {
      stdio: ["ignore", "pipe", "pipe"],
      env: invocation.env,
      // 独立进程组：退出清理时整组终止，不留 ssh / 远端 cat 的本地端进程。
      detached: process.platform !== "win32",
    });
    // 登记到退出清理表：远程导出 / `@` 读取的 ssh 最长可挂 120s。
    trackChild(child, { group: true });
    const out = createWriteStream(localPath);
    let stderr = "";
    let settled = false;
    const done = (error?: Error): void => {
      if (settled) return;
      settled = true;
      if (error) {
        out.destroy();
        reject(error);
      } else {
        resolve();
      }
    };

    // 两端都要挂 error：写入失败（磁盘满 / 权限）与 ssh 断开都会触发，不挂会崩主进程。
    out.on("error", (error) => done(error));
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf-8");
    });
    child.stdout.pipe(out);

    const timer = setTimeout(() => {
      killChildProcessTree(child, "SIGKILL");
      done(new Error(`读取远端会话文件超时：${host}`));
    }, 120_000);

    child.on("error", (error) => {
      clearTimeout(timer);
      done(new Error(error.message));
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) {
        out.end(() => done());
        return;
      }
      done(new Error(summarizeSshError(stderr) || `${host}: exit ${code}`));
    });
  });
}

/** 批量读取远程 `@` 引用时单个文件的状态。 */
export type RemoteMentionStatus = "ok" | "missing" | "outside" | "tooLarge";

/** 批量读取后一个引用的结果。 */
export interface RemoteMentionOutcome {
  /** 读取结果类别。 */
  status: RemoteMentionStatus;
  /** `ok` 时的 base64 内容（不含换行）。 */
  data?: string;
}

/**
 * 构造一次性读取多个远程 `@` 引用的 shell 脚本。
 *
 * 为什么合并：每个引用一条 ssh 时，8 个引用就是 8 次握手（秒级）；
 * 合并成一条 ssh，输出用 `R\t<index>\t<status>\t<base64>` 逐行区分，
 * 单个文件失败只影响它自己（不会让整批退出）。
 * 安全边界与单文件版一致：先 `readlink -f` 规范化 root 与目标，必须落在 root 内；
 * 只读前 `MAX_FILE_BYTES + 1` 字节判断体积，超限不传内容。
 *
 * @param workspace 远端 workspace 绝对路径。
 * @param remotePaths 要读取的远端绝对路径（按索引与结果对应）。
 * @returns 可直接交给 `ssh <host> <script>` 的字符串。
 */
export function buildRemoteMentionBatchScript(workspace: string, remotePaths: string[]): string {
  const lines = [
    `root=$(readlink -f -- ${quoteRemotePath(workspace)} 2>/dev/null) || exit 4`,
  ];
  remotePaths.forEach((remotePath, index) => {
    lines.push(
      `real=$(readlink -f -- ${quoteRemotePath(remotePath)} 2>/dev/null)`,
      'if [ -z "$real" ]; then',
      `  printf 'R\\t${index}\\tmissing\\t\\n'`,
      'else',
      '  case "$real" in "$root"/*)',
      `    n=$(head -c ${MAX_FILE_BYTES + 1} -- "$real" 2>/dev/null | wc -c | tr -d '[:space:]')`,
      '    if [ -z "$n" ] || [ "$n" -eq 0 ]; then',
      `      printf 'R\\t${index}\\tmissing\\t\\n'`,
      `    elif [ "$n" -gt ${MAX_FILE_BYTES} ]; then`,
      `      printf 'R\\t${index}\\ttooLarge\\t\\n'`,
      '    else',
      '      data=$(base64 < "$real" 2>/dev/null | tr -d \'\\r\\n\')',
      '      if [ -z "$data" ]; then',
      `        printf 'R\\t${index}\\tmissing\\t\\n'`,
      '      else',
      `        printf 'R\\t${index}\\tok\\t%s\\n' "$data"`,
      '      fi',
      '    fi',
      '    ;;',
      '  *)',
      `    printf 'R\\t${index}\\toutside\\t\\n'`,
      '    ;;',
      '  esac',
      'fi',
    );
  });
  lines.push("exit 0");
  return lines.join("\n");
}

/**
 * 构造 Windows 远程批量读取 `@` 引用的 PowerShell 脚本。
 *
 * 输出与 POSIX 版本相同的 `R\t<index>\t<status>\t<base64>` 行；
 * 边界与限额：目标必须位于 workspace 根内（忽略大小写比较）、拒绝 ReparsePoint（符号链接 / 联接点）、
 * 单文件不超过 `MAX_FILE_BYTES`，空文件按 missing。
 *
 * @param workspace Windows workspace 绝对路径。
 * @param remotePaths 要读取的 Windows 绝对路径列表。
 * @returns PowerShell 脚本正文。
 */
export function buildWindowsRemoteMentionBatchScript(
  workspace: string,
  remotePaths: string[],
): string {
  const targets = remotePaths
    .map((remotePath, index) => `  @{ i = ${index}; p = ${psUtf8Expression(remotePath)} }`)
    .join(",\n");
  return [
    "$ErrorActionPreference = 'SilentlyContinue'",
    `$root = [IO.Path]::GetFullPath(${psUtf8Expression(workspace)}).TrimEnd("\\")`,
    `$targets = @(\n${targets}\n)`,
    'function Test-NoReparse($p) {',
    '  $rootPath = [IO.Path]::GetPathRoot($p)',
    '  $cur = $rootPath',
    '  $rest = $p.Substring($rootPath.Length).TrimStart("\\", "/")',
    '  foreach ($seg in ($rest -split "[\\\\/]")) {',
    '    if ($seg -eq "") { continue }',
    '    $cur = Join-Path $cur $seg',
    '    if (-not (Test-Path -LiteralPath $cur)) { break }',
    '    try { $it = Get-Item -LiteralPath $cur -Force } catch { return $false }',
    '    if (($it.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) { return $false }',
    '  }',
    '  return $true',
    '}',
    '$rootSafe = Test-NoReparse $root',
    'foreach ($t in $targets) {',
    '  $p = $t.p; $i = $t.i',
    '  if (-not (Test-Path -LiteralPath $p -PathType Leaf)) {',
    '    Write-Output ("R`t{0}`tmissing`t" -f $i); continue',
    '  }',
    '  $full = [IO.Path]::GetFullPath($p)',
    '  if (-not $rootSafe -or -not (Test-NoReparse $full)) {',
    '    Write-Output ("R`t{0}`toutside`t" -f $i); continue',
    '  }',
    '  $item = Get-Item -LiteralPath $full -Force',
    '  if (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) {',
    '    Write-Output ("R`t{0}`toutside`t" -f $i); continue',
    '  }',
    '  $prefix = $root + "\\"',
    '  if (-not $full.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase)) {',
    '    Write-Output ("R`t{0}`toutside`t" -f $i); continue',
    '  }',
    '  if ($item.Length -le 0) {',
    '    Write-Output ("R`t{0}`tmissing`t" -f $i); continue',
    '  }',
    `  if ($item.Length -gt ${MAX_FILE_BYTES}) {`,
    '    Write-Output ("R`t{0}`ttooLarge`t" -f $i); continue',
    '  }',
    '  try { $bytes = [IO.File]::ReadAllBytes($full) } catch {',
    '    Write-Output ("R`t{0}`tmissing`t" -f $i); continue',
    '  }',
    `  if ($bytes.Length -gt ${MAX_FILE_BYTES}) {`,
    '    Write-Output ("R`t{0}`ttooLarge`t" -f $i); continue',
    '  }',
    '  $data = [Convert]::ToBase64String($bytes)',
    '  Write-Output ("R`t{0}`tok`t{1}" -f $i, $data)',
    '}',
  ].join("\n");
}

/**
 * 解析批量 `@` 脚本输出。
 *
 * @param stdout 脚本标准输出。
 * @param count 期望的引用数量。
 * @returns 与引用索引对齐的结果数组（缺失/无法解析的项按 `missing` 处理）。
 */
export function parseRemoteMentionBatch(
  stdout: string,
  count: number,
): RemoteMentionOutcome[] {
  const results: RemoteMentionOutcome[] = Array.from({ length: count }, () => ({
    status: "missing" as const,
  }));
  const validStatus = new Set<RemoteMentionStatus>(["ok", "missing", "outside", "tooLarge"]);

  for (const rawLine of stdout.split(/\r?\n/u)) {
    if (rawLine === "") continue;
    const parts = rawLine.split("\t");
    if (parts.length < 3 || parts[0] !== "R") continue;
    const index = Number(parts[1]);
    if (!Number.isInteger(index) || index < 0 || index >= count) continue;
    const status = parts[2] as RemoteMentionStatus;
    if (!validStatus.has(status)) continue;
    if (status === "ok") {
      const data = parts.slice(3).join("\t").trim();
      results[index] = data === "" ? { status: "missing" } : { status: "ok", data };
      continue;
    }
    results[index] = { status };
  }
  return results;
}

/**
 * 把 `@路径` 引用换成 `<file name="…">内容</file>`（远端版本）。
 *
 * 为什么必须自己做：RPC 模式不接受 `@file` 命令行参数，展开是本应用的职责；
 * 而本机版本依赖 `stat` / `readFile`，对远端 workspace 必然失败，结果就是
 * `@a.ts` 被原样发给模型、静默失效（评审发现）。
 *
 * 一批引用**只起一条 ssh**（`buildRemoteMentionBatchScript`）：旧实现并发 3 路、
 * 每个引用仍各一次握手，8 个引用在跨城连接上要等好几秒。
 * 安全与限额沿用本机规则：拒绝绝对路径与 `..`（不能借 `@` 读远端任意文件）、
 * 单文件 256KB、合计 512KB、二进制靠 NUL 检测。
 *
 * @param text 用户输入。
 * @param host ssh 别名。
 * @param workspace 远端 workspace 绝对路径。
 * @returns 展开后的文本与跳过原因（与 `expandFileMentions` 同形）。
 */
export async function expandRemoteFileMentions(
  text: string,
  host: string,
  workspace: string,
): Promise<ExpandResult> {
  const skipped: ExpandResult["skipped"] = [];
  if (!text.includes("@")) return { text, expanded: 0, skipped };

  type Segment =
    | { kind: "raw"; text: string }
    | {
        kind: "job";
        token: string;
        reference: string;
        remotePath: string;
        index: number;
      };
  const segments: Segment[] = [];
  const jobs: Array<Extract<Segment, { kind: "job" }>> = [];
  let lastIndex = 0;
  let expanded = 0;
  let total = 0;
  let attempted = 0;
  const deadline = Date.now() + 30_000;

  for (const match of text.matchAll(MENTION_PATTERN)) {
    const [whole, lead, quoted, bare] = match;
    const reference = quoted ?? bare ?? "";
    const start = (match.index ?? 0) + lead.length;

    segments.push({ kind: "raw", text: text.slice(lastIndex, start) });
    lastIndex = start + whole.length - lead.length;

    // 越界判定只看字符串：远端路径不做本机 realpath。
    const normalizedRef = reference.replace(/\\/gu, "/");
    if (
      reference === "" ||
      reference.startsWith("/") ||
      isWindowsRemotePath(reference) ||
      normalizedRef.split("/").includes("..")
    ) {
      skipped.push({ token: `@${reference}`, reason: "outside" });
      segments.push({ kind: "raw", text: `@${reference}` });
      continue;
    }

    if (attempted >= MAX_REMOTE_MENTIONS || Date.now() > deadline) {
      skipped.push({ token: `@${reference}`, reason: "tooMany" });
      segments.push({ kind: "raw", text: `@${reference}` });
      continue;
    }
    attempted += 1;

    const job: Extract<Segment, { kind: "job" }> = {
      kind: "job",
      token: `@${reference}`,
      reference,
      remotePath: isWindowsRemotePath(workspace)
        ? `${workspace.replace(/[\\/]+$/u, "")}\\${normalizedRef.replace(/\//gu, "\\")}`
        : `${workspace.replace(/\/+$/u, "")}/${normalizedRef}`,
      index: jobs.length,
    };
    jobs.push(job);
    segments.push(job);
  }

  segments.push({ kind: "raw", text: text.slice(lastIndex) });

  // 整批一次 ssh；失败时所有引用按 missing 保留原 token（不吞用户输入）。
  const batch: RemoteMentionOutcome[] =
    jobs.length === 0
      ? []
      : await (async () => {
          const paths = jobs.map((job) => job.remotePath);
          const script = isWindowsRemotePath(workspace)
            ? buildPowerShellCommand(buildWindowsRemoteMentionBatchScript(workspace, paths))
            : buildRemoteMentionBatchScript(workspace, paths);
          const result = await runSsh(host, script, { timeoutMs: 30_000 });
          if (result.spawnError !== undefined || result.timedOut || result.code !== 0) {
            return jobs.map(() => ({ status: "missing" as const }));
          }
          return parseRemoteMentionBatch(result.stdout, jobs.length);
        })();

  /** 把索引对应的读取结果转成 markdown 或跳过原因。 */
  const rendered = new Map<number, string>();
  for (const job of jobs) {
    const outcome = batch[job.index];
    if (!outcome || outcome.status !== "ok" || !outcome.data) {
      const reason = outcome?.status === "outside"
        ? "outside"
        : outcome?.status === "tooLarge"
          ? "tooLarge"
          : "missing";
      skipped.push({ token: job.token, reason });
      continue;
    }
    const buffer = Buffer.from(outcome.data, "base64");
    if (buffer.length === 0) {
      skipped.push({ token: job.token, reason: "missing" });
      continue;
    }
    if (buffer.length > MAX_FILE_BYTES) {
      skipped.push({ token: job.token, reason: "tooLarge" });
      continue;
    }
    if (looksBinary(buffer)) {
      skipped.push({ token: job.token, reason: "binary" });
      continue;
    }
    rendered.set(
      job.index,
      `<file name="${job.remotePath}">\n${buffer.toString("utf-8").replace(/^\uFEFF/u, "")}\n</file>`,
    );
  }

  // 按原文顺序拼接：job 用读取结果（失败则保留原 token）。
  const pieces: string[] = [];
  for (const segment of segments) {
    if (segment.kind === "raw") {
      pieces.push(segment.text);
      continue;
    }
    const markdown = rendered.get(segment.index);
    if (!markdown) {
      pieces.push(segment.token);
      continue;
    }
    if (total + Buffer.byteLength(markdown, "utf8") > MAX_TOTAL_BYTES) {
      skipped.push({ token: segment.token, reason: "tooLarge" });
      pieces.push(segment.token);
      continue;
    }
    total += Buffer.byteLength(markdown, "utf8");
    expanded += 1;
    pieces.push(markdown);
  }

  return { text: pieces.join(""), expanded, skipped };
}
