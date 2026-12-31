/**
 * `@路径` 引用的解析与展开（AGENTS.md §7.1）。
 *
 * Pi 的 TUI 有 `@` 文件补全：把文件内容以
 * `<file name="/绝对路径">\n内容\n</file>` 的形式附进首条消息
 * （见 Pi 的 `cli/file-processor.js`）。**RPC 模式不接受 `@file` 命令行参数**，
 * 所以这部分只能在 GUI 侧实现，并且必须自己读文件。
 *
 * 三条纪律（§10：渲染层不可信）：
 * 1. 只在当前 workspace 内解析，`..` 或绝对路径越界一律拒绝；
 * 2. 单文件与总量都有上限，避免把上下文一次性撑爆；
 * 3. 读不到 / 是二进制 / 超大时**保留原文 token**，不静默吞掉用户写的东西。
 */

import { readdir, readFile, realpath, stat } from "node:fs/promises";
import { isAbsolute, join, relative, resolve, sep } from "node:path";

/** 补全列表里要跳过的目录名（体积大且与提示无关）。 */
const IGNORED_DIRS = new Set([
  "node_modules",
  ".git",
  ".hg",
  ".svn",
  "dist",
  "out",
  "build",
  ".vite",
  ".next",
  ".turbo",
  ".cache",
  "__pycache__",
  ".venv",
  "venv",
  "target",
  "vendor",
]);

/** 补全列表里要跳过的扩展名（二进制/媒体，读进上下文没有意义）。 */
export const IGNORED_EXTENSIONS = new Set([
  ".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".pdf", ".zip", ".gz", ".tar",
  ".mp4", ".mov", ".mp3", ".wav", ".woff", ".woff2", ".ttf", ".otf", ".so", ".dylib",
  ".dll", ".exe", ".bin", ".sqlite", ".db", ".lock",
]);

/** 单个文件允许展开的最大字节数。 */
export const MAX_FILE_BYTES = 256 * 1024;

/** 一次展开所有文件的累计上限（防止用 20 个 @ 把上下文塞满）。 */
export const MAX_TOTAL_BYTES = 512 * 1024;

/** 补全列表的默认条数上限。 */
export const DEFAULT_LIST_LIMIT = 4000;

/** 补全列表的一行。 */
export interface WorkspaceFileEntry {
  /** 相对 workspace 的路径，始终用 `/` 分隔，便于展示与写回文本。 */
  path: string;
  /** 是否为目录（目录只用于继续下钻，不可直接引用）。 */
  isDirectory: boolean;
}

/**
 * 判断某个相对路径是否应出现在补全里。
 *
 * @param relativePath 相对路径（`/` 分隔）。
 * @returns 需要跳过时返回 true。
 */
function shouldSkip(relativePath: string): boolean {
  const segments = relativePath.split("/");
  if (segments.some((segment) => IGNORED_DIRS.has(segment))) return true;
  const lower = relativePath.toLowerCase();
  const dot = lower.lastIndexOf(".");
  if (dot === -1) return false;
  return IGNORED_EXTENSIONS.has(lower.slice(dot));
}

/**
 * 列出 workspace 内的文件与目录（广度优先，带条数上限）。
 *
 * 只读、无副作用；用于 `@` 补全。符号链接不跟随，避免走出 workspace
 * 或者在环路上打转。
 *
 * @param root workspace 绝对路径。
 * @param limit 最多返回多少条。
 * @returns 相对路径列表；root 不存在时返回空数组。
 */
export async function listWorkspaceFiles(
  root: string,
  limit: number = DEFAULT_LIST_LIMIT,
): Promise<WorkspaceFileEntry[]> {
  const result: WorkspaceFileEntry[] = [];
  const queue: string[] = [""];

  while (queue.length > 0 && result.length < limit) {
    const prefix = queue.shift() as string;
    const directory = prefix === "" ? root : join(root, prefix);

    let entries;
    try {
      entries = await readdir(directory, { withFileTypes: true });
    } catch {
      // 权限不足或目录被删：跳过这一支，不影响其它目录。
      continue;
    }

    for (const entry of entries) {
      if (result.length >= limit) break;
      if (entry.isSymbolicLink()) continue;

      const relPath = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
      if (shouldSkip(relPath)) continue;

      if (entry.isDirectory()) {
        result.push({ path: relPath, isDirectory: true });
        queue.push(relPath);
      } else if (entry.isFile()) {
        result.push({ path: relPath, isDirectory: false });
      }
    }
  }

  return result;
}

/**
 * `@` 补全数据源的缓存时长。
 *
 * 目录遍历在大型仓库里是一次真实的磁盘 IO（上限 4000 条，最深可达几千个目录项），
 * 而它在每次「载入会话 / 新建会话 / 切会话」时都会被拉一次。多会话并行下
 * 用户在两个会话之间来回点，就等于反复走同一棵树 —— 其实什么都没变。
 * 5 秒足够把「来回切」合并掉，又不至于让用户看不到刚创建的文件。
 */
export const WORKSPACE_FILES_TTL_MS = 5_000;

/** 缓存条目：时间戳 + 结果（结果只读，不得被调用方就地修改）。 */
interface FileListCacheEntry {
  /** 写入缓存的时间戳。 */
  at: number;
  /** 那一轮扫描得到的列表。 */
  files: WorkspaceFileEntry[];
}

/** workspace 路径 → 缓存。上限见 `MAX_CACHED_WORKSPACES`。 */
const fileListCache = new Map<string, FileListCacheEntry>();

/** workspace 路径 → 正在进行的扫描（同一目录不并行走两遍）。 */
const fileListInflight = new Map<string, Promise<WorkspaceFileEntry[]>>();
/** 每个 workspace 的作废版本（按 root），阻止旧扫描写回过期快照且不误伤其它 workspace。 */
const fileListGenerations = new Map<string, number>();
/** 全局作废版本（清空全部缓存时递增）。 */
let globalFileListGeneration = 0;

/** 最多缓存几个 workspace：用户很少同时活跃在更多项目里，下限留一点余量。 */
const MAX_CACHED_WORKSPACES = 8;

/**
 * 带缓存与并发合并的 `listWorkspaceFiles`。
 *
 * - 命中缓存（TTL 内）直接返回上一轮结果；
 * - 同一 workspace 已有扫描在进行时复用同一个 Promise，不重复走目录；
 * - 扫描失败（root 不存在）按空数组缓存同样时长，避免坏路径把每次都拖慢。
 *
 * @param root workspace 绝对路径。
 * @param ttlMs 缓存时长，默认 `WORKSPACE_FILES_TTL_MS`。
 * @param force 为 true 时绕过 TTL 与在途旧扫描，强制重新遍历（`@` 面板打开时用）。
 * @returns 相对路径列表。
 */
export async function listWorkspaceFilesCached(
  root: string,
  ttlMs: number = WORKSPACE_FILES_TTL_MS,
  force = false,
): Promise<WorkspaceFileEntry[]> {
  if (force) invalidateWorkspaceFiles(root);

  const cached = fileListCache.get(root);
  if (cached && Date.now() - cached.at < ttlMs) return cached.files;

  const inflight = fileListInflight.get(root);
  if (inflight) return inflight;

  const rootGeneration = fileListGenerations.get(root) ?? 0;
  const globalGeneration = globalFileListGeneration;
  const task = listWorkspaceFiles(root)
    .then((files) => {
      // 作废前启动的旧扫描不能把过期快照写回缓存（尤其会覆盖新一次 force 的结果）。
      if (
        (fileListGenerations.get(root) ?? 0) !== rootGeneration ||
        globalFileListGeneration !== globalGeneration
      ) {
        return files;
      }
      // 简单 FIFO 淘汰：超过上限时丢掉最早插入的那一个（Map 保持插入顺序）。
      if (fileListCache.size >= MAX_CACHED_WORKSPACES) {
        const oldest = fileListCache.keys().next().value;
        if (oldest !== undefined) fileListCache.delete(oldest);
      }
      fileListCache.set(root, { at: Date.now(), files });
      return files;
    })
    .finally(() => {
      if (fileListInflight.get(root) === task) fileListInflight.delete(root);
    });

  fileListInflight.set(root, task);
  return task;
}

/**
 * 作废某个（或全部）workspace 的补全缓存。
 *
 * @param root workspace 绝对路径；省略时清空全部。
 */
export function invalidateWorkspaceFiles(root?: string): void {
  if (root === undefined) {
    globalFileListGeneration += 1;
    fileListCache.clear();
    fileListInflight.clear();
    return;
  }
  fileListGenerations.set(root, (fileListGenerations.get(root) ?? 0) + 1);
  fileListCache.delete(root);
  fileListInflight.delete(root);
}

/** 展开结果。 */
export interface ExpandResult {
  /** 展开后的文本（未命中的 token 原样保留）。 */
  text: string;
  /** 成功展开的文件数。 */
  expanded: number;
  /** 被跳过的 token 及原因，用于界面提示。 */
  skipped: Array<{
    token: string;
    reason: "outside" | "missing" | "tooLarge" | "binary" | "tooMany";
  }>;
}

/** 匹配 `@path` 或 `@"path with spaces"`；只认行首或空白之后的 token。 */
export const MENTION_PATTERN = /(^|\s)@(?:"([^"]+)"|([^\s@]+))/gu;

/**
 * 把相对路径解析成 workspace 内的绝对路径。
 *
 * @param root workspace 绝对路径。
 * @param reference 用户写的路径（可能是绝对路径，也可能带 `..`）。
 * @returns 绝对路径；越界时返回 null。
 */
async function resolveInside(root: string, reference: string): Promise<string | null> {
  const absolute = isAbsolute(reference) ? resolve(reference) : resolve(root, reference);
  const rel = relative(root, absolute);
  // 越界（`..` 逃逸）或落到 root 之外：拒绝。
  if (rel === "" || rel.startsWith(`..${sep}`) || rel === ".." || isAbsolute(rel)) return null;

  // 再按真实路径校验一次，挡住「目录内的符号链接指向外部」。
  // realpath 失败通常意味着文件不存在：此时保留字面路径，
  // 让后面的 stat 报出「missing」，而不是被误分类成「越界」。
  try {
    const realRoot = await realpath(root);
    const realTarget = await realpath(absolute);
    const realRel = relative(realRoot, realTarget);
    if (realRel === "" || realRel.startsWith(`..${sep}`) || realRel === "..") return null;
    return realTarget;
  } catch {
    return absolute;
  }
}

/**
 * 判断一段内容是否像二进制（前 8KB 内出现 NUL）。
 *
 * @param buffer 文件内容。
 * @returns 像二进制时返回 true。
 */
export function looksBinary(buffer: Buffer): boolean {
  const head = buffer.subarray(0, 8192);
  return head.includes(0);
}

/**
 * 展开文本里的 `@路径` 引用。
 *
 * 展开格式与 Pi 的 TUI 一致（`<file name="…">`），这样模型看到的形状不变。
 * 未命中或越界的 token 原样保留，并把原因回报给调用方。
 *
 * @param text 用户输入（prompt / steer / followUp 的文本）。
 * @param root workspace 绝对路径；为空时直接原样返回。
 * @returns 展开结果。
 */
export async function expandFileMentions(text: string, root: string | undefined): Promise<ExpandResult> {
  const skipped: ExpandResult["skipped"] = [];
  if (!root || !text.includes("@")) return { text, expanded: 0, skipped };

  /** 逐个 token 处理；串行读取，保证输出顺序与输入一致。 */
  const pieces: string[] = [];
  let lastIndex = 0;
  let expanded = 0;
  let total = 0;

  for (const match of text.matchAll(MENTION_PATTERN)) {
    const [whole, lead, quoted, bare] = match;
    const reference = quoted ?? bare ?? "";
    const start = (match.index ?? 0) + lead.length;

    pieces.push(text.slice(lastIndex, start));
    lastIndex = start + whole.length - lead.length;

    const absolute = await resolveInside(root, reference);
    if (!absolute) {
      skipped.push({ token: `@${reference}`, reason: "outside" });
      pieces.push(`@${reference}`);
      continue;
    }

    let info;
    try {
      info = await stat(absolute);
    } catch {
      skipped.push({ token: `@${reference}`, reason: "missing" });
      pieces.push(`@${reference}`);
      continue;
    }
    if (!info.isFile()) {
      skipped.push({ token: `@${reference}`, reason: "missing" });
      pieces.push(`@${reference}`);
      continue;
    }
    if (info.size > MAX_FILE_BYTES || total + info.size > MAX_TOTAL_BYTES) {
      skipped.push({ token: `@${reference}`, reason: "tooLarge" });
      pieces.push(`@${reference}`);
      continue;
    }

    const buffer = await readFile(absolute);
    if (looksBinary(buffer)) {
      skipped.push({ token: `@${reference}`, reason: "binary" });
      pieces.push(`@${reference}`);
      continue;
    }

    total += info.size;
    expanded += 1;
    // 与 Pi 的 TUI 完全一致：绝对路径 + 内容 + 结束标签。
    pieces.push(`<file name="${absolute}">\n${buffer.toString("utf-8").replace(/^\uFEFF/u, "")}\n</file>`);
  }

  pieces.push(text.slice(lastIndex));
  return { text: pieces.join(""), expanded, skipped };
}
