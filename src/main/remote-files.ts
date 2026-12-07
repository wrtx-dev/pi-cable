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
import { writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import {
  IGNORED_EXTENSIONS,
  looksBinary,
  MAX_FILE_BYTES,
  MAX_TOTAL_BYTES,
  MENTION_PATTERN,
  type ExpandResult,
} from "./file-mentions";
import { quoteRemotePath } from "./remote-workspace";
import { runSsh, summarizeSshError } from "./ssh-exec";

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

/** 缓存条目上限：与本地补全的 `MAX_CACHED_WORKSPACES` 同量级。 */
const MAX_CACHED_WORKSPACES = 8;

/** 失败结果的缓存时间：够挡住「每敲一个字符就重连一次」，又不至于长期误报。 */
const FAILURE_TTL_MS = 5000;

/** 缓存：`host\u0000workspace` → 列表（或失败标记）与时间戳。 */
const listCache = new Map<string, { at: number; files: string[]; failed: boolean }>();

/**
 * 写入缓存，超过上限时按插入顺序淘汰最早的一条。
 *
 * @param key 缓存键。
 * @param files 文件列表（失败时为空数组）。
 * @param failed 是否是一次失败。
 */
function store(key: string, files: string[], failed: boolean): void {
  if (listCache.size >= MAX_CACHED_WORKSPACES && !listCache.has(key)) {
    const oldest = listCache.keys().next().value;
    if (oldest !== undefined) listCache.delete(oldest);
  }
  listCache.set(key, { at: Date.now(), files, failed });
}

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
  const ttl = cached?.failed ? FAILURE_TTL_MS : CACHE_TTL_MS;
  if (cached && Date.now() - cached.at < ttl) return Promise.resolve(cached.files);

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
        // 失败也进缓存（短 TTL）：否则补全面板每敲一个字符都会重连一次。
        store(key, [], result.code !== EXIT_NO_DIR);
        return [];
      }
      const files = parseRemoteFileList(result.stdout);
      store(key, files, false);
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
    const child = spawn(
      "ssh",
      ["-o", "BatchMode=yes", "-o", "ConnectTimeout=8", host, `cat -- ${quoteRemotePath(remotePath)}`],
      { stdio: ["ignore", "pipe", "pipe"] },
    );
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
      child.kill("SIGKILL");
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

/**
 * 把 `@路径` 引用换成 `<file name="…">内容</file>`（远端版本）。
 *
 * 为什么必须自己做：RPC 模式不接受 `@file` 命令行参数，展开是本应用的职责；
 * 而本机版本依赖 `stat` / `readFile`，对远端 workspace 必然失败，结果就是
 * `@a.ts` 被原样发给模型、静默失效（评审发现）。
 *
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

  /*
   * 按原文顺序收集「片段」：raw 是普通文本，job 是要远程读取的引用。
   * 之前是边遍历边往 pieces 里塞，遇到需要并发的引用就得 pop 回来，
   * 结果非引用的片段会被挤到最后（顺序错乱）。改成有序 segments 后再拼。
   */
  type Segment =
    | { kind: "raw"; text: string }
    | {
        kind: "job";
        token: string;
        reference: string;
        remotePath: string;
      };
  const segments: Segment[] = [];
  let lastIndex = 0;
  let expanded = 0;
  let total = 0;
  let attempted = 0;
  const deadline = Date.now() + 30_000;
  const jobs: Array<Extract<Segment, { kind: "job" }>> = [];

  for (const match of text.matchAll(MENTION_PATTERN)) {
    const [whole, lead, quoted, bare] = match;
    const reference = quoted ?? bare ?? "";
    const start = (match.index ?? 0) + lead.length;

    segments.push({ kind: "raw", text: text.slice(lastIndex, start) });
    lastIndex = start + whole.length - lead.length;

    // 越界判定只看字符串：远端路径不做本机 realpath。
    if (reference === "" || reference.startsWith("/") || reference.split("/").includes("..")) {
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
      remotePath: `${workspace.replace(/\/+$/u, "")}/${reference}`,
    };
    jobs.push(job);
    segments.push(job);
  }

  segments.push({ kind: "raw", text: text.slice(lastIndex) });

  /**
   * 读取一个引用（越界校验 + 体积上限 + 二进制检测都在远端脚本里）。
   *
   * @param job 引用信息。
   * @returns 展开结果；失败时给出跳过原因。
   */
  const readJob = async (
    job: (typeof jobs)[number],
  ): Promise<{ markdown?: string; skipped?: ExpandResult["skipped"][number]; total: number }> => {
    const script = [
      `root=$(readlink -f -- ${quoteRemotePath(workspace)} 2>/dev/null) || exit 4`,
      `real=$(readlink -f -- ${quoteRemotePath(job.remotePath)} 2>/dev/null) || exit 4`,
      `case "$real" in "$root"/*) head -c ${MAX_FILE_BYTES + 1} -- "$real" ;; *) exit 5 ;; esac`,
    ].join("\n");
    const result = await runSsh(host, script, { timeoutMs: 20_000 });
    if (result.spawnError !== undefined || result.timedOut) {
      return { skipped: { token: job.token, reason: "missing" }, total: 0 };
    }
    if (result.code === 5) {
      return { skipped: { token: job.token, reason: "outside" }, total: 0 };
    }
    if (result.code !== 0) {
      return { skipped: { token: job.token, reason: "missing" }, total: 0 };
    }
    const buffer = Buffer.from(result.stdout, "utf8");
    if (buffer.length === 0) {
      return { skipped: { token: job.token, reason: "missing" }, total: 0 };
    }
    if (buffer.length > MAX_FILE_BYTES) {
      return { skipped: { token: job.token, reason: "tooLarge" }, total: 0 };
    }
    if (looksBinary(buffer)) {
      return { skipped: { token: job.token, reason: "binary" }, total: 0 };
    }
    return {
      markdown: `<file name="${job.remotePath}">\n${buffer.toString("utf-8").replace(/^\uFEFF/u, "")}\n</file>`,
      total: buffer.length,
    };
  };

  // 并发上限 3：再多会同时开太多 ssh，收益也不大；结果按登记顺序拼接。
  const CONCURRENCY = 3;
  const results: Array<Awaited<ReturnType<typeof readJob>> | null> = new Array(jobs.length).fill(null);
  for (let index = 0; index < jobs.length; index += CONCURRENCY) {
    const batch = jobs.slice(index, index + CONCURRENCY);
    const batchResults = await Promise.all(batch.map((job) => readJob(job)));
    batchResults.forEach((value, offset) => {
      results[index + offset] = value;
    });
  }

  const rendered = new Map<string, { markdown?: string; token: string }>();
  results.forEach((outcome, index) => {
    const job = jobs[index];
    if (!job) return;
    rendered.set(job.token, { markdown: outcome?.markdown, token: job.token });
  });

  // 按原文顺序拼接：job 用读取结果（失败则保留原 token）。
  const pieces: string[] = [];
  for (const segment of segments) {
    if (segment.kind === "raw") {
      pieces.push(segment.text);
      continue;
    }
    const outcome = rendered.get(segment.token);
    const markdown = outcome?.markdown;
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

