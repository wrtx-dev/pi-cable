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

import { writeFile } from "node:fs/promises";
import { IGNORED_EXTENSIONS } from "./file-mentions";
import { quoteRemotePath } from "./remote-workspace";
import { runSsh, summarizeSshError } from "./ssh-exec";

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
    `find . -maxdepth ${MAX_DEPTH} \\( -name node_modules -o -name .git -o -name .hg -o -name .svn ` +
      `-o -name dist -o -name out -o -name build -o -name .next -o -name .venv -o -name venv ` +
      // `.pnpm-store` 这类内容寻址仓库会在几千个哈希文件上吃满 4000 条上限，
      // 补全里一条都用不上。
      `-o -name target -o -name vendor -o -name __pycache__ -o -name .pnpm-store -o -name .turbo ` +
      `-o -name .cache \\) -prune -o -type f -print 2>/dev/null ` +
      `| head -n ${limit}`,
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

/** 缓存：`host\u0000workspace` → 列表与时间戳。 */
const listCache = new Map<string, { at: number; files: string[] }>();

/** 并发合并：同一个 workspace 的并发请求只跑一次 `find`。 */
const listInflight = new Map<string, Promise<string[]>>();

/**
 * 列出远程 workspace 里的文件（带 5s 缓存与并发合并）。
 *
 * 失败时返回空数组：`@` 补全只是辅助，弹一个错误横幅打断输入更糟
 * （原因写进主进程 stderr 便于排查）。
 *
 * @param host ssh 别名。
 * @param workspace 远端 workspace 路径。
 * @returns 相对路径列表。
 */
export function listRemoteWorkspaceFiles(host: string, workspace: string): Promise<string[]> {
  const key = `${host}\u0000${workspace}`;
  const cached = listCache.get(key);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return Promise.resolve(cached.files);

  const inflight = listInflight.get(key);
  if (inflight) return inflight;

  const task = runSsh(host, buildRemoteFileListScript(workspace), { timeoutMs: 20_000 })
    .then((result) => {
      if (result.spawnError !== undefined || result.timedOut || result.code !== 0) {
        const detail =
          result.spawnError ??
          (result.timedOut ? "timeout" : summarizeSshError(result.stderr) || `exit ${result.code}`);
        // 目录不存在只是「这个 workspace 没有文件」，不算异常。
        if (result.code !== EXIT_NO_DIR) {
          process.stderr.write(`[remote-files] ${host}: ${detail}\n`);
        }
        return [];
      }
      const files = parseRemoteFileList(result.stdout);
      listCache.set(key, { at: Date.now(), files });
      return files;
    })
    .finally(() => {
      listInflight.delete(key);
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
export async function copyRemoteFile(
  host: string,
  remotePath: string,
  localPath: string,
): Promise<void> {
  const result = await runSsh(host, `cat -- ${quoteRemotePath(remotePath)}`, {
    // 会话文件可能几 MB，给足时间；超时仍会 SIGKILL，不会挂住界面。
    timeoutMs: 120_000,
  });
  if (result.spawnError !== undefined) throw new Error(result.spawnError);
  if (result.timedOut) throw new Error(`读取远端会话文件超时：${host}`);
  if (result.code !== 0) {
    throw new Error(summarizeSshError(result.stderr) || `${host}: exit ${result.code}`);
  }
  await writeFile(localPath, result.stdout, "utf8");
}

/**
 * 作废远端文件列表缓存。
 *
 * @param host 传了就只清这台主机；省略清空全部。
 */
export function invalidateRemoteFiles(host?: string): void {
  if (host === undefined) {
    listCache.clear();
    return;
  }
  for (const key of listCache.keys()) {
    if (key.startsWith(`${host}\u0000`)) listCache.delete(key);
  }
}
