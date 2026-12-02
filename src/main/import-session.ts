/**
 * 导入外部会话文件（AGENTS.md §7.13，对齐 TUI 的 `/import <path>`）。
 *
 * RPC 没有「导入」命令，但 `switch_session` 就是「加载某个会话文件」。
 * 因此导入 = 把文件**复制进会话目录**再 `switch_session`：直接切到外部路径会让
 * 之后的对话写回用户的原始文件。
 *
 * 这里放「校验 → 生成唯一落点 → 建目录 → 复制」这一整段（依赖可注入），
 * 因为它全是会出错的文件操作：同名覆盖、同文件自拷贝、目录不存在、
 * 超大文件、非会话文件，每一条都需要能单测。
 */

import { copyFile, mkdir, open, stat } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { tm } from "./i18n";

/** 导入允许的最大文件字节数（64MB）：超过它的多数是误选的文件。 */
export const MAX_IMPORT_BYTES = 64 * 1024 * 1024;

/** 在第一行找不到 header 时最多再看几行（BOM、空行、早期格式）。 */
const HEADER_SEARCH_LINES = 5;

/** 会话 header 的解析结果。 */
export interface SessionHeader {
  /** 会话文件里记录的工作目录。 */
  cwd: string;
  /** 会话 id。 */
  id: string;
}

/**
 * 从文件开头若干行里找 session header。
 *
 * 不要求「必须在第一行」：本应用自己的 `SessionIndex` 允许 header 出现在任意行，
 * 校验若更严格会出现「侧边栏能列出来、导入却报不是会话文件」的矛盾。
 * 同时容忍 UTF-8 BOM 与空行。
 *
 * @param head 文件开头的一段文本（几 KB 足够）。
 * @returns header；找不到时返回 null。
 */
export function parseSessionHeader(head: string): SessionHeader | null {
  const text = head.replace(/^\uFEFF/u, "");
  const lines = text.split("\n").slice(0, HEADER_SEARCH_LINES);

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed === "") continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      // 第一行不是 JSON 就说明多半不是会话文件，继续看后面几行没有意义。
      continue;
    }
    if (!parsed || typeof parsed !== "object") continue;
    const record = parsed as Record<string, unknown>;
    if (record.type !== "session") continue;

    const id = typeof record.id === "string" ? record.id : "";
    if (id === "") continue;
    // `cwd` 缺失可以降级（用当前 workspace），但至少要有 id。
    return { id, cwd: typeof record.cwd === "string" ? record.cwd : "" };
  }
  return null;
}

/**
 * 生成导入后的目标文件名。
 *
 * 一律带时间戳后缀：目标必须**唯一**，否则会覆盖用户已有的同名声话。
 * 文件名本身不参与任何解析（`SessionIndex` 读的是 header），因此不需要保留原形状。
 *
 * @param sourcePath 源文件路径（用于取一个可读的基名）。
 * @param now 当前时间（测试注入）。
 * @returns 安全的文件名。
 */
export function importFileName(sourcePath: string, now: Date): string {
  // `path.basename` 在 POSIX 上不认 `\`：Windows 上复制别人的会话很常见，
  // 先统一分隔符再取基名，否则整条路径会被当成一个文件名。
  const base = basename(sourcePath.replace(/\\/gu, "/")).replace(/\.jsonl$/iu, "");
  const safe = base.replace(/[^A-Za-z0-9._-]/gu, "-").replace(/^\.+/u, "");
  const stamp = now.getTime();
  const name = safe === "" ? "imported" : `${safe}-imported`;
  return `${name}-${stamp}.jsonl`;
}

/** 导入的依赖（都可注入，便于测试）。 */
export interface ImportDeps {
  /** 会话目录（落点）。 */
  sessionRoot: string;
  /** 读文件开头若干字节（默认只读 8KB，避免把几 GB 文件读进内存）。 */
  readHead?: (path: string, bytes: number) => Promise<string>;
  /** 文件大小（默认 `fs.stat`）。 */
  sizeOf?: (path: string) => Promise<number>;
  /** 建目录（默认 `fs.mkdir`）。 */
  ensureDir?: (path: string) => Promise<void>;
  /** 复制文件（默认 `fs.copyFile`）。 */
  copy?: (from: string, to: string) => Promise<void>;
  /** 当前时间（测试注入）。 */
  now?: Date;
}

/** 导入准备结果：要么给出目标路径，要么给出可读原因。 */
export type ImportPlan =
  | { ok: true; target: string; cwd: string }
  | { ok: false; error: string };

/**
 * 校验并复制一个会话文件到会话目录。
 *
 * @param deps 依赖。
 * @param source 源文件绝对路径（由主进程对话框给出）。
 * @returns 目标路径与文件里记录的 cwd，或可读错误。
 */
export async function performImport(deps: ImportDeps, source: string): Promise<ImportPlan> {
  try {
    const size = deps.sizeOf
      ? await deps.sizeOf(source)
      : (await stat(source)).size;
    if (size > MAX_IMPORT_BYTES) return { ok: false, error: tm("main.importTooLarge") };

    const head = deps.readHead
      ? await deps.readHead(source, 8192)
      : await readHeadBytes(source, 8192);
    const header = parseSessionHeader(head);
    if (!header) return { ok: false, error: tm("main.importInvalid") };

    // 目标必须唯一：同名覆盖等于删掉用户已有的那条会话。
    const target = join(deps.sessionRoot, importFileName(source, deps.now ?? new Date()));
    // 极端情况：源文件就是即将写入的目标（时间戳撞车 / 重复导入同一份）。
    // `copyFile` 对同一文件的行为未定义，直接拒绝。
    if (resolve(source) === resolve(target)) return { ok: false, error: tm("main.importInvalid") };

    if (deps.ensureDir) await deps.ensureDir(deps.sessionRoot);
    else await mkdir(deps.sessionRoot, { recursive: true });

    if (deps.copy) await deps.copy(source, target);
    else await copyFile(source, target);

    return { ok: true, target, cwd: header.cwd };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    // Node 的原始文案对用户没有意义：映射成可读原因（其余原样透传便于排障）。
    if (/ENOENT/u.test(message)) return { ok: false, error: tm("main.importMissing") };
    if (/EACCES|EPERM/u.test(message)) return { ok: false, error: tm("main.importDenied") };
    return { ok: false, error: message };
  }
}

/**
 * 只读取文件开头若干字节。
 *
 * 用 `open` + `read` 而不是 `readFile`：一个几 GB 的 `.jsonl` 会让 `readFile`
 * 先撞上字符串长度上限，校验还没开始就报错。
 *
 * @param path 文件路径。
 * @param bytes 读取字节数。
 * @returns 文本（可能因多字节字符截断而含替换符，header 是 ASCII 不受影响）。
 */
async function readHeadBytes(path: string, bytes: number): Promise<string> {
  const handle = await open(path, "r");
  try {
    const buffer = Buffer.alloc(bytes);
    const { bytesRead } = await handle.read(buffer, 0, bytes, 0);
    return buffer.subarray(0, bytesRead).toString("utf8");
  } finally {
    await handle.close();
  }
}
